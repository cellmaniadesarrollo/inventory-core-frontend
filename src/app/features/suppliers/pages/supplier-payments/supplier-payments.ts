import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, debounceTime, EMPTY, switchMap, tap } from 'rxjs';
import { ReceiptDetailDialog } from '../../../receipts/components/receipt-detail-dialog/receipt-detail-dialog';
import { DateRangePicker } from '../../../../shared/components/date-range-picker/date-range-picker';


import { SuppliersService } from '../../services/suppliers.service';
import { ListSupplierPaymentsQuery, PaginationMeta, SupplierPaymentFilters, SupplierPaymentItem, SupplierPaymentsResponse, SupplierPendingItem } from '../../types/supplier.types';
import { SupplierPendingDialog, SupplierPendingDialogData } from '../../components/supplier-pending-dialog/supplier-pending-dialog';

const DEFAULT_QUERY: ListSupplierPaymentsQuery = {
  page: 1, limit: 20, search: '', supplierId: '', method: '', status: 'ACTIVE', dateFrom: '', dateTo: '',
};

@Component({
  imports: [ReactiveFormsModule, DatePipe, DateRangePicker],
  selector: 'app-supplier-payments',
  styleUrl: './supplier-payments.css',
  templateUrl: './supplier-payments.html',
})
export class SupplierPayments {
  private readonly api = inject(SuppliersService);
  private readonly dialog = inject(Dialog);

  readonly limits = [10, 20, 50];
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly filters = signal<SupplierPaymentFilters | null>(null);
  readonly items = signal<SupplierPaymentsResponse['items']>([]);
  readonly summary = signal<SupplierPaymentsResponse['summary'] | null>(null);
  readonly meta = signal<PaginationMeta | null>(null);
  readonly query = signal<ListSupplierPaymentsQuery>({ ...DEFAULT_QUERY });
  private readonly reloadTick = signal(0);

  readonly search = new FormControl('', { nonNullable: true });
  readonly dateRangeControl = new FormControl<any>(null);

  readonly pending = computed(() => this.items().filter((i): i is SupplierPendingItem => i.type === 'PENDING'));
  readonly payments = computed(() => this.items().filter((i): i is SupplierPaymentItem => i.type === 'PAYMENT'));
  readonly hasActive = computed(() => {
    const q = this.query();
    return !!(q.search || q.supplierId || q.method || q.dateFrom || q.dateTo || q.status !== 'ACTIVE');
  });

  constructor() {
    this.api.getPaymentFilters().pipe(takeUntilDestroyed()).subscribe({
      next: f => this.filters.set(f),
      error: err => this.showError(err, 'No se pudieron cargar los filtros.'),
    });

    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(v => this.patch({ search: v.trim() }));

    this.dateRangeControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(r => {
        const complete = r?.dateFrom && r?.dateTo;
        this.patch({ dateFrom: complete ? r.dateFrom : '', dateTo: complete ? r.dateTo : '' });
      });

    toObservable(computed(() => ({ q: this.query(), t: this.reloadTick() })))
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(({ q }) => this.api.listPayments(q).pipe(
          catchError(err => {
            this.showError(err, 'No se pudo cargar el listado de pagos.');
            this.loading.set(false);
            return EMPTY;
          }),
        )),
        takeUntilDestroyed(),
      )
      .subscribe(res => {
        this.items.set(res.items);
        this.summary.set(res.summary);
        this.meta.set(res.meta);
        this.error.set(null);
        this.loading.set(false);
      });
  }

  /** Todo cambio de filtro vuelve a la página 1, salvo que se indique otra. */
  patch(changes: Partial<ListSupplierPaymentsQuery>) {
    this.query.update(q => ({ ...q, page: 1, ...changes }));
  }

  setStatus(v: string) { this.patch({ status: v as ListSupplierPaymentsQuery['status'] }); }
  setLimit(v: string) { this.patch({ limit: Number(v) }); }

  clear() {
    this.search.setValue('', { emitEvent: false });
    this.dateRangeControl.setValue(null, { emitEvent: false });
    this.query.set({ ...DEFAULT_QUERY, limit: this.query().limit });
  }

  openPending(p: SupplierPendingItem) {
    this.dialog
      .open<void, SupplierPendingDialogData>(SupplierPendingDialog, {
        data: { supplier: p.supplier, balance: p.balance },
        width: '52rem', maxWidth: '95vw', autoFocus: 'dialog',
      })
      // Siempre recarga: dentro del modal pudieron registrarse pagos
      .closed.subscribe(() => this.reloadTick.update(n => n + 1));
  }

  openReceipt(id: string) {
    this.dialog
      .open<boolean>(ReceiptDetailDialog, { data: { id }, width: '60rem', maxWidth: '95vw', autoFocus: false })
      .closed.subscribe(changed => {
        if (changed) this.reloadTick.update(n => n + 1);
      });
  }

  fmtDate(d: string) {
    const [y, m, day] = (d ?? '').slice(0, 10).split('-');
    return `${day}/${m}/${y}`;
  }

  private showError(err: any, fallback: string) {
    const msg = err?.error?.message;
    this.error.set(Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback));
  }
}