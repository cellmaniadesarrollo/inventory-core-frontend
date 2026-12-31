import { RouterLink } from '@angular/router';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import { catchError, debounceTime, merge, Observable, of, switchMap, tap } from 'rxjs';
import { InvoicesService } from '../../services/invoice.service';
import { SalesService, ReceiptPrintFormat } from '../../services/sales.service';
import {
  DocKind, DocumentFilters, DocumentItem, DocumentListQuery, DocumentListResponse,
} from '../../types/invoice.type';
import { RealtimeService } from '../../../../core/services/realtime.service';
import { AuthService } from '../../../../core/services/auth.service';
import { CREDIT_RETURN_GROUPS, MANAGEMENT_GROUPS } from '../../../../core/constants/groups';
import { PdfPreviewDialog } from '../../components/pdf-preview-dialog/pdf-preview-dialog';
import { DateRangePicker } from '../../../../shared/components/date-range-picker/date-range-picker';
import { QrScannerDialog } from '../../../../shared/components/qr-scanner-dialog/qr-scanner-dialog';
import { parseLabelQr, ScannedLabel } from '../../../../shared/utils/qr-label';

const DEFAULT_QUERY: DocumentListQuery = { page: 1, limit: 20, sortBy: 'createdAt', sortDir: 'DESC' };

const KIND_LABEL: Record<DocKind, string> = {
  FACTURA: 'Factura', NOTA_CREDITO: 'Nota de crédito', NOTA_DEBITO: 'Nota de débito',
  RECIBO: 'Recibo', RETORNO: 'Retorno',
};

const STATUS_LABEL: Record<string, string> = {
  BORRADOR: 'Borrador', FIRMADO: 'Firmada', RECIBIDO: 'Recibida', PPR: 'En proceso',
  AUT: 'Autorizada', NAT: 'No autorizada', DEVUELTO: 'Devuelta',
  EMITIDO: 'Emitido', ANULADO: 'Anulado',
};

const GREEN = 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
const RED = 'bg-red-500/10 text-red-700 dark:text-red-300';
const STATUS_CLASS: Record<string, string> = {
  BORRADOR: 'bg-surface-hover text-text-muted',
  FIRMADO: 'bg-primary-soft text-primary',
  RECIBIDO: 'bg-primary-soft text-primary',
  PPR: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  AUT: GREEN, NAT: RED, DEVUELTO: RED, EMITIDO: GREEN, ANULADO: RED,
};

const FILTER_KEYS = ['search', 'kinds', 'statusCode', 'source', 'dateFrom', 'dateTo', 'branchId', 'createdById'] as const;

/** Forma común del modal, venga de factura o de recibo. */
interface DetailView {
  title: string;
  lines: { id: string; mainCode: string; description: string; quantity: string; unitPrice: string; discount: string; lineTotal: string }[];
  subtotal: string | null;
  discount: string | null;
  vat: string | null;
  total: string;
}

@Component({
  selector: 'app-invoice-list',
  imports: [RouterLink, ReactiveFormsModule, PdfPreviewDialog, DateRangePicker],
  templateUrl: './invoice-list.html',
  styleUrl: './invoice-list.css',
  host: { '(document:keydown.escape)': 'closeDetail(); closePrintDialog()' },
})
export class InvoiceList {
  private readonly api = inject(InvoicesService);
  private readonly sales = inject(SalesService);
  private readonly realtime = inject(RealtimeService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly dialog = inject(Dialog);
  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  private wasConnected = false;

  readonly isAdmin = this.auth.isAdmin;
  readonly canManage = computed(() => this.auth.hasAnyGroup(MANAGEMENT_GROUPS));
  readonly canCreditOrReturn = computed(() => this.auth.hasAnyGroup(CREDIT_RETURN_GROUPS));
  readonly limits = [10, 20, 50, 100];

  // ── Estado ──
  readonly query = signal<DocumentListQuery>({ ...DEFAULT_QUERY });
  readonly result = signal<DocumentListResponse | null>(null);
  readonly filters = signal<DocumentFilters | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly items = computed(() => this.result()?.items ?? []);
  readonly meta = computed(() => this.result()?.meta ?? null);
  readonly from = computed(() => {
    const m = this.meta();
    return !m || m.total === 0 ? 0 : (m.page - 1) * m.limit + 1;
  });
  readonly to = computed(() => {
    const m = this.meta();
    return m ? Math.min(m.page * m.limit, m.total) : 0;
  });

  // ── Controles ──
  readonly search = new FormControl('', { nonNullable: true });
  readonly searchText = signal('');
  readonly form = this.fb.group({
    statusCode: [''], source: [''], createdById: [''], branchId: [''],
    range: [null as { dateFrom: string; dateTo: string } | null],
  });

  readonly sortOptions = computed(() => this.filters()?.sortOptions ?? []);

  /** Chips de tipo (selección múltiple). Los que están vacíos se ocultan, salvo que estén activos. */
  readonly kindChips = computed(() => {
    const sel = this.query().kinds ?? [];
    return (this.filters()?.kinds ?? []).filter((k) => (k.count ?? 0) > 0 || sel.includes(k.value));
  });
  readonly selectedKinds = computed(() => this.query().kinds ?? []);

  /** Selects con datos del backend. */
  readonly fields = computed(() => {
    const f = this.filters();
    if (!f) return [];
    return [
      {
        key: 'statusCode', label: 'Estado', empty: 'Todos',
        options: f.statuses.filter((s) => (s.count ?? 0) > 0)
          .map((o) => ({ id: o.value, name: `${o.label} (${o.count})` }))
      },
      {
        key: 'source', label: 'Origen', empty: 'Todos',
        options: f.sources.map((o) => ({ id: o.value, name: o.label }))
      },
      {
        key: 'createdById', label: 'Emitido por', empty: 'Todos',
        options: f.createdBy.map((o) => ({ id: o.id, name: o.name }))
      },
      {
        key: 'branchId', label: 'Sucursal', empty: 'Todas',
        options: f.branches.map((o) => ({ id: o.id, name: o.name }))
      },
    ];
  });

  readonly hasActive = computed(() => {
    const q = this.query() as Record<string, unknown>;
    return FILTER_KEYS.some((k) => (Array.isArray(q[k]) ? (q[k] as unknown[]).length > 0 : !!q[k]));
  });

  // ── Detalle / acciones ──
  readonly detail = signal<DetailView | null>(null);
  readonly detailLoading = signal(false);
  readonly detailTitle = signal('');
  readonly retrying = signal<string | null>(null);
  readonly retryError = signal<string | null>(null);
  readonly printing = signal<string | null>(null);
  readonly printMsg = signal<{ ok: boolean; text: string } | null>(null);
  readonly pdfDoc = signal<DocumentItem | null>(null);
  readonly printDialog = signal<{ doc: DocumentItem; hasOpenBox: boolean | null } | null>(null);

  constructor() {
    // Carga reactiva: cada cambio de query cancela la petición anterior.
    toObservable(this.query)
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap((q) =>
          this.api.list({ ...q, includeFilters: !this.filters() }).pipe(
            catchError(() => {
              this.error.set('No se pudieron cargar los documentos.');
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (!res) return;
        this.error.set(null);
        this.result.set(res);
        if (res.filters) this.filters.set(res.filters);
      });

    this.search.valueChanges
      .pipe(debounceTime(350), takeUntilDestroyed())
      .subscribe((v) => {
        const label = parseLabelQr(v);
        if (label) this.applyLabel(label);
        else {
          this.searchText.set(v);
          this.patch({ search: v.trim() || undefined, lotCode: undefined });
        }
      });

    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => {
      const { range, ...rest } = v;
      const clean: Record<string, string | undefined> = {};
      for (const [k, val] of Object.entries(rest)) clean[k] = (val as string) || undefined;
      clean['dateFrom'] = range?.dateFrom || undefined;
      clean['dateTo'] = range?.dateTo || undefined;
      this.patch(clean as Partial<DocumentListQuery>);
    });

    // Tiempo real: facturas y recibos. Con debounce para no recargar por cada evento.
    merge(this.realtime.on<any>('invoice.updated'), this.realtime.on<any>('receipt.updated'))
      .pipe(debounceTime(400), takeUntilDestroyed())
      .subscribe(() => this.reload());

    effect(() => {
      const up = this.realtime.connected();
      if (up && this.wasConnected) untracked(() => this.reload());
      if (up) this.wasConnected = true;
    });
  }

  // ── Lote / QR / expansión ──
  private applyLabel(label: ScannedLabel) {
    this.search.setValue(label.sku, { emitEvent: false });
    this.searchText.set(label.sku);
    this.patch({ search: label.sku, lotCode: Number(label.batch) || undefined });
  }

  openScanner() {
    this.dialog
      .open<ScannedLabel>(QrScannerDialog, { width: '24rem', maxWidth: '95vw', autoFocus: 'dialog' })
      .closed.subscribe((label) => { if (label) this.applyLabel(label); });
  }

  clearLot() { this.patch({ lotCode: undefined }); }

  isLotMatch(p: DocumentItem['products'][number]) {
    const q = this.query();
    return !!q.lotCode && p.lotCode === q.lotCode && p.sku.toUpperCase() === q.search?.toUpperCase();
  }

  isExpanded(id: string) { return this.expanded().has(id); }

  toggleExpanded(id: string) {
    this.expanded.update((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  visibleProducts(d: DocumentItem) {
    const list = [...d.products].sort((a, b) => Number(this.isLotMatch(b)) - Number(this.isLotMatch(a)));
    return this.isExpanded(d.id) ? list : list.slice(0, 3);
  }

  // ── Query helpers ──
  private patch(p: Partial<DocumentListQuery>, resetPage = true) {
    this.query.update((q) => ({ ...q, ...p, ...(resetPage ? { page: 1 } : {}) }));
  }

  reload() { this.query.update((q) => ({ ...q })); }
  clearSearch() { this.search.setValue(''); }

  clear() {
    this.search.setValue('', { emitEvent: false });
    this.searchText.set('');
    this.form.reset({}, { emitEvent: false });
    this.query.update((q) => ({ ...DEFAULT_QUERY, limit: q.limit }));
  }

  toggleKind(k: DocKind) {
    const cur = this.selectedKinds();
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    this.patch({ kinds: next.length ? next : undefined });
  }

  clearKinds() { this.patch({ kinds: undefined }); }
  setSortBy(v: string) { this.patch({ sortBy: v as DocumentListQuery['sortBy'] }); }
  toggleDir() { this.patch({ sortDir: this.query().sortDir === 'ASC' ? 'DESC' : 'ASC' }, false); }
  setLimit(v: string) { this.patch({ limit: Number(v) }); }
  goTo(page: number) {
    const m = this.meta();
    if (!m || page < 1 || page > m.totalPages) return;
    this.patch({ page }, false);
  }

  // ── Presentación ──
  isReceipt(d: DocumentItem) { return d.kind === 'RECIBO' || d.kind === 'RETORNO'; }
  kindLabel(d: DocumentItem) { return KIND_LABEL[d.kind] ?? 'Documento'; }
  kindClass(d: DocumentItem) {
    return this.isReceipt(d)
      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
  }
  statusLabel(d: DocumentItem) { return STATUS_LABEL[d.statusCode] ?? d.statusCode; }
  statusClass(d: DocumentItem) { return STATUS_CLASS[d.statusCode] ?? STATUS_CLASS['BORRADOR']; }
  sourceLabel(d: DocumentItem) {
    return this.filters()?.sources.find((s) => s.value === d.source)?.label ?? d.source;
  }

  date(iso: string): string {
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  time(value: string): string {
    const t = new Date(value);
    return isNaN(t.getTime())
      ? '' : t.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  // ── Permisos ──
  private isSriSigned(d: DocumentItem) { return d.kind === 'FACTURA' || d.kind === 'NOTA_CREDITO'; }
  canRetry(d: DocumentItem) {
    return this.isSriSigned(d) && ['BORRADOR', 'FIRMADO', 'RECIBIDO', 'PPR'].includes(d.statusCode);
  }
  canPrint(d: DocumentItem) {
    return (d.kind === 'FACTURA' && d.statusCode === 'AUT') || (d.kind === 'RECIBO' && d.statusCode === 'EMITIDO');
  }
  canPdf(d: DocumentItem) { return d.kind === 'FACTURA' && d.statusCode === 'AUT'; }
  canFix(d: DocumentItem) {
    return this.isAdmin() && d.kind === 'FACTURA' && ['DEVUELTO', 'NAT'].includes(d.statusCode);
  }
  
  canCredit(d: DocumentItem) {
    return this.canCreditOrReturn() && d.kind === 'FACTURA' && d.statusCode === 'AUT';
  }

  canReturn(d: DocumentItem) {
    return this.canCreditOrReturn() && d.kind === 'RECIBO' && d.statusCode === 'EMITIDO';
  }

  // ── Acciones ──
  retry(d: DocumentItem) {
    if (this.retrying()) return;
    this.retrying.set(d.id);
    this.retryError.set(null);
    this.api.retry(d.id).subscribe({
      next: () => { this.retrying.set(null); this.reload(); },
      error: (e) => {
        this.retrying.set(null);
        const msg = e?.error?.message;
        this.retryError.set(Array.isArray(msg) ? msg.join(' ') : (msg ?? 'No se pudo reintentar.'));
        this.reload();
      },
    });
  }

  print(d: DocumentItem) {
    if (this.printing()) return;

    // Factura: sin Open Box, el diálogo solo ofrece Full y Minimalista
    if (d.kind === 'FACTURA') {
      this.printDialog.set({ doc: d, hasOpenBox: false });
      return;
    }

    this.printDialog.set({ doc: d, hasOpenBox: null });
    this.sales.receiptPrintOptions(d.id).subscribe({
      next: (r) => this.printDialog.update((s) => s && { ...s, hasOpenBox: r.hasOpenBox }),
      error: () => this.printDialog.update((s) => s && { ...s, hasOpenBox: false }),
    });
  }

  printAs(format: ReceiptPrintFormat) {
    const d = this.printDialog()?.doc;
    if (!d) return;
    this.printDialog.set(null);
    this.send(
      d,
      d.kind === 'FACTURA'
        ? this.api.print(d.id, format === 'MINIMAL' ? 'MINIMAL' : 'FULL')
        : this.sales.printReceipt(d.id, format),
    );
  }

  closePrintDialog() { this.printDialog.set(null); }

  private send(d: DocumentItem, req: Observable<unknown>) {
    this.printing.set(d.id);
    this.printMsg.set(null);
    req.subscribe({
      next: () => {
        this.printing.set(null);
        this.printMsg.set({ ok: true, text: `${d.number} enviado a la impresora.` });
        setTimeout(() => this.printMsg.set(null), 4000);
      },
      error: (e) => {
        this.printing.set(null);
        const msg = e?.error?.message;
        this.printMsg.set({ ok: false, text: Array.isArray(msg) ? msg.join(' ') : (msg ?? 'No se pudo imprimir.') });
      },
    });
  }

  openDetail(d: DocumentItem) {
    const title = `${this.kindLabel(d)} ${d.number}`;
    this.detailTitle.set(title);
    this.detail.set(null);
    this.detailLoading.set(true);

    const fail = () => {
      this.detailLoading.set(false);
      this.detailTitle.set('');
      this.error.set('No se pudo cargar el detalle.');
    };

    if (this.isReceipt(d)) {
      // Supuesto: SalesService.getReceipt(id) → GET sales/receipts/:id
      this.sales.getReceipt(d.id).subscribe({
        next: (r) => {
          this.detail.set({
            title, lines: r.lines, subtotal: null, discount: null, vat: null, total: r.total,
          });
          this.detailLoading.set(false);
        },
        error: fail,
      });
    } else {
      this.api.get(d.id).subscribe({
        next: (r) => {
          this.detail.set({
            title, lines: r.lines, subtotal: r.subtotal, discount: r.totalDiscount, vat: r.vatValue, total: r.total,
          });
          this.detailLoading.set(false);
        },
        error: fail,
      });
    }
  }

  closeDetail() { this.detail.set(null); this.detailLoading.set(false); this.detailTitle.set(''); }
  dismissError() { this.error.set(null); }
  isFromOrder(d: DocumentItem) { return /^ORD/i.test(d.source ?? ''); }

  cardClass(d: DocumentItem) {
    return this.isFromOrder(d)
      ? 'border-orange-500/40 border-l-4 border-l-orange-500 bg-orange-500/10 hover:bg-orange-500/15'
      : 'border-border/80 bg-surface/80 hover:border-primary/40 hover:bg-surface';
  }
}