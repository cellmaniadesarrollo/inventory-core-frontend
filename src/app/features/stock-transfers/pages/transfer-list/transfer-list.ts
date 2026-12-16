import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DateRangePicker } from '../../../../shared/components/date-range-picker/date-range-picker';
import { ImageLightboxDialog, LightboxData } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
import { TransferDetailDialog } from '../../components/transfer-detail-dialog/transfer-detail-dialog';
import { CreateTransferResponse, ListTransfersQuery, TransferDetailDialogData, TransferListItem, TransferStatus } from '../../types/stock-transfer.types';
import { StockTransfersService } from '../../services/stock-transfers.service';
import { Dialog } from '@angular/cdk/dialog';
import { PaginationMeta } from '../../../suppliers/types/supplier.types';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, switchMap, tap } from 'rxjs';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { TransferFormDialog } from '../../components/transfer-form-dialog/transfer-form-dialog';
const STATUS_LABEL: Record<string, string> = {
  SENT: 'Enviada', RECEIVED_OK: 'Recibida', RECEIVED_WITH_ISSUES: 'Recibida con novedades',
};
const STATUS_CLASS: Record<string, string> = {
  SENT: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  RECEIVED_OK: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  RECEIVED_WITH_ISSUES: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
};
@Component({
  imports: [ReactiveFormsModule, DatePipe, DateRangePicker],
  selector: 'app-transfer-list',
  styleUrl: './transfer-list.css',
  templateUrl: './transfer-list.html',
})
export class TransferList {
  private readonly dialog = inject(Dialog);
  private readonly api = inject(StockTransfersService);

  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  readonly items = signal<TransferListItem[]>([]);
  readonly meta = signal<PaginationMeta | null>(null);
  readonly limits = [10, 20, 50, 100];

  readonly query = signal<ListTransfersQuery>({
    page: 1, limit: 20, sortBy: 'createdAt', sortDir: 'DESC', box: '', status: '', from: '', to: '', search: '',
  });
  private readonly reloadTick = signal(0);

  readonly search = new FormControl('', { nonNullable: true });
  readonly searchText = signal('');
  readonly dateRangeControl = new FormControl<any>(null);

  readonly maxProducts = 3;
  private readonly expanded = signal<ReadonlySet<string>>(new Set());

  readonly hasActive = computed(() => {
    const q = this.query();
    return !!(q.search || q.box || q.status || q.from || q.to);
  });
  readonly from = computed(() => {
    const m = this.meta();
    return !m || m.total === 0 ? 0 : (m.page - 1) * m.limit + 1;
  });
  readonly to = computed(() => {
    const m = this.meta();
    return m ? Math.min(m.page * m.limit, m.total) : 0;
  });

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(v => {
        this.searchText.set(v);
        this.patch({ search: v.trim(), page: 1 });
      });

    toObservable(computed(() => ({ q: this.query(), t: this.reloadTick() })))
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(({ q }) =>
          this.api.list(q).pipe(
            catchError(err => {
              this.error.set(this.message(err, 'No se pudo cargar el listado de transferencias.'));
              this.loading.set(false);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(res => {
        this.items.set(res.items);
        this.meta.set(res.meta);
        this.error.set(null);
        this.loading.set(false);
      });

    this.dateRangeControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(r => {
      if (r?.dateFrom && r?.dateTo) this.patch({ from: r.dateFrom, to: r.dateTo, page: 1 });
      else this.patch({ from: '', to: '', page: 1 });
    });
  }

  private patch(c: Partial<ListTransfersQuery>) { this.query.update(q => ({ ...q, ...c })); }
  reload() { this.reloadTick.update(n => n + 1); }

  setBox(v: ListTransfersQuery['box']) { this.patch({ box: v, page: 1 }); }
  setStatus(v: string) { this.patch({ status: v as ListTransfersQuery['status'], page: 1 }); }
  clearSearch() { this.search.setValue(''); }
  clear() {
    this.search.setValue('', { emitEvent: false });
    this.searchText.set('');
    this.dateRangeControl.setValue(null, { emitEvent: false });
    this.patch({ search: '', box: '', status: '', from: '', to: '', page: 1 });
  }
  toggleDir() { this.patch({ sortDir: this.query().sortDir === 'ASC' ? 'DESC' : 'ASC', page: 1 }); }
  setSortBy(v: string) { this.patch({ sortBy: v as ListTransfersQuery['sortBy'], page: 1 }); }
  setLimit(v: string) { this.patch({ limit: Number(v), page: 1 }); }
  goTo(page: number) {
    const m = this.meta();
    if (!m || page < 1 || page > m.totalPages) return;
    this.patch({ page });
  }
  dismissError() { this.error.set(null); }

  statusLabel(s: TransferStatus) { return STATUS_LABEL[s] ?? s; }
  statusClass(s: TransferStatus) { return STATUS_CLASS[s] ?? 'bg-surface-hover text-text-subtle'; }

  isExpanded(id: string) {
    return this.expanded().has(id);
  }

  toggleProducts(id: string) {
    this.expanded.update(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  visibleProducts(t: TransferListItem) {
    return this.isExpanded(t.id) ? t.products : t.products.slice(0, this.maxProducts);
  }

  openPhoto(t: TransferListItem, productId: string) {
    const withPhoto = t.products.filter(p => p.photo);
    const startIndex = withPhoto.findIndex(p => p.productId === productId);
    if (startIndex < 0) return;

    this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
      data: {
        startIndex,
        images: withPhoto.map(p => ({ url: p.photo!.url, fileName: p.sku ?? 'evidencia' })),
      },
      maxWidth: '95vw',
      autoFocus: false,
    });
  }

  openNew() {
    this.dialog
      .open<CreateTransferResponse>(TransferFormDialog, {
        width: '44rem', maxWidth: '95vw', autoFocus: 'first-tabbable', disableClose: true,
      })
      .closed.subscribe(t => {
        if (!t) return;
        this.flash(`Transferencia enviada: #${t.code}`);
        this.reload();
      });
  }

  openDetail(id: string, receive = false) {
    this.dialog
      .open<boolean>(TransferDetailDialog, {
        data: { id, receive } satisfies TransferDetailDialogData,
        width: '48rem', maxWidth: '95vw', autoFocus: false,
      })
      .closed.subscribe(changed => { if (changed) this.reload(); });
  }

  private flash(text: string) {
    this.notice.set(text);
    setTimeout(() => this.notice.set(null), 5000);
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}