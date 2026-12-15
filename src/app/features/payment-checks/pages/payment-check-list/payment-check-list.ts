import { Dialog } from '@angular/cdk/dialog';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, debounceTime, distinctUntilChanged, merge, of, switchMap, tap } from 'rxjs';
import { InvoicesService } from '../../../invoice/services/invoice.service';
import {
  DocKind, DocumentFilters, DocumentItem, DocumentListQuery, DocumentListResponse,
} from '../../../invoice/types/invoice.type';
import { PdfPreviewDialog } from '../../../invoice/components/pdf-preview-dialog/pdf-preview-dialog';
import { RealtimeService } from '../../../../core/services/realtime.service';
import { DateRangePicker } from '../../../../shared/components/date-range-picker/date-range-picker';
import { PaymentCheckDialog, PaymentCheckDialogData } from '../../components/payment-check-dialog/payment-check-dialog';

type Tab = 'PENDING' | 'CHECKED';
const ALL_KINDS: DocKind[] = ['FACTURA', 'RECIBO'];

const BASE: DocumentListQuery = {
  page: 1, limit: 20, kinds: ALL_KINDS, checkStatus: 'PENDING', sortBy: 'issueDate', sortDir: 'ASC',
};

@Component({
  selector: 'app-payment-check-list',
  imports: [ReactiveFormsModule, PdfPreviewDialog, DateRangePicker],
  templateUrl: './payment-check-list.html',
  styleUrl: './payment-check-list.css',
})
export class PaymentCheckList {
  private readonly api = inject(InvoicesService);
  private readonly dialog = inject(Dialog);
  private readonly realtime = inject(RealtimeService);
  private wasConnected = false;

  readonly limits = [10, 20, 50, 100];

  // ── Estado ──
  readonly query = signal<DocumentListQuery>({ ...BASE });
  readonly result = signal<DocumentListResponse | null>(null);
  readonly filters = signal<DocumentFilters | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly pdfDoc = signal<DocumentItem | null>(null);
  /** código Tabla 24 → nombre */
  readonly methodNames = signal<Map<string, string>>(new Map());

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

  readonly tab = computed<Tab>(() => (this.query().checkStatus as Tab) ?? 'PENDING');
  readonly kind = computed(() => {
    const k = this.query().kinds;
    return k?.length === 1 ? k[0] : '';
  });
  readonly branches = computed(() => this.filters()?.branches ?? []);

  // ── Controles ──
  readonly search = new FormControl('', { nonNullable: true });
  readonly searchText = signal('');
  readonly dateRange = new FormControl<{ dateFrom: string; dateTo: string } | null>(null);

  readonly hasActive = computed(() => {
    const q = this.query();
    return !!(q.search || q.dateFrom || q.dateTo || q.branchId || q.kinds?.length === 1);
  });

  constructor() {
    this.api.paymentMethods().pipe(takeUntilDestroyed()).subscribe({
      next: (r) => this.methodNames.set(new Map(r.items.map((i): [string, string] => [i.code, i.name]))),
      error: () => { /* se muestran los códigos si el catálogo falla */ },
    });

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
      .pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((v) => {
        this.searchText.set(v);
        this.patch({ search: v.trim() || undefined });
      });

    this.dateRange.valueChanges.pipe(takeUntilDestroyed()).subscribe((r) =>
      this.patch({ dateFrom: r?.dateFrom || undefined, dateTo: r?.dateTo || undefined }),
    );

    merge(this.realtime.on<any>('invoice.updated'), this.realtime.on<any>('receipt.updated'))
      .pipe(debounceTime(400), takeUntilDestroyed())
      .subscribe(() => this.reload());

    effect(() => {
      const up = this.realtime.connected();
      if (up && this.wasConnected) untracked(() => this.reload());
      if (up) this.wasConnected = true;
    });
  }

  // ── Query helpers ──
  private patch(p: Partial<DocumentListQuery>, resetPage = true) {
    this.query.update((q) => ({ ...q, ...p, ...(resetPage ? { page: 1 } : {}) }));
  }

  reload() { this.query.update((q) => ({ ...q })); }
  clearSearch() { this.search.setValue(''); }

  setTab(t: Tab) {
    if (t === this.tab()) return;
    // Pendientes: los más antiguos primero. Revisados: los más recientes primero.
    this.patch({ checkStatus: t, sortBy: 'issueDate', sortDir: t === 'PENDING' ? 'ASC' : 'DESC' });
  }

  setKind(v: string) { this.patch({ kinds: v ? [v as DocKind] : ALL_KINDS }); }
  setBranch(v: string) { this.patch({ branchId: v || undefined }); }
  toggleDir() { this.patch({ sortDir: this.query().sortDir === 'ASC' ? 'DESC' : 'ASC' }, false); }
  setLimit(v: string) { this.patch({ limit: Number(v) }); }
  goTo(page: number) {
    const m = this.meta();
    if (!m || page < 1 || page > m.totalPages) return;
    this.patch({ page }, false);
  }

  clear() {
    this.search.setValue('', { emitEvent: false });
    this.searchText.set('');
    this.dateRange.setValue(null, { emitEvent: false });
    this.query.update((q) => ({ ...BASE, limit: q.limit, checkStatus: q.checkStatus, sortDir: q.sortDir }));
  }

  dismissError() { this.error.set(null); }

  // ── Presentación ──
  isReceipt(d: DocumentItem) { return d.kind === 'RECIBO'; }
  kindLabel(d: DocumentItem) { return this.isReceipt(d) ? 'Recibo' : 'Factura'; }
  kindClass(d: DocumentItem) {
    return this.isReceipt(d)
      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
  }

  methodsLabel(d: DocumentItem): string {
    const names = this.methodNames();
    const list = (d.paymentMethods ?? []).map((c) => names.get(c) ?? c);
    return list.length ? list.join(', ') : 'Sin dato';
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

  canPdf(d: DocumentItem) { return d.kind === 'FACTURA' && d.statusCode === 'AUT'; }

  // ── Acción ──
  openCheck(d: DocumentItem) {
    if (!d.canCheck) return;
    const ref = this.dialog.open<boolean, PaymentCheckDialogData>(PaymentCheckDialog, {
      data: {
        documentId: d.id,
        documentType: this.isReceipt(d) ? 'RECEIPT' : 'INVOICE',
        number: d.number,
        buyerName: d.buyerName,
        total: d.total,
        methods: this.methodsLabel(d),
      },
      width: '28rem', maxWidth: '95vw', autoFocus: 'first-tabbable', disableClose: true,
    });

    ref.closed.subscribe((ok) => {
      if (!ok) return;
      this.notice.set(`${d.number} marcado como revisado.`);
      setTimeout(() => this.notice.set(null), 4000);
      this.reload();
    });
  }
}