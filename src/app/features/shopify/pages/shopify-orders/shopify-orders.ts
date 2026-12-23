import { DatePipe, CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { EMPTY, catchError, debounceTime, distinctUntilChanged, interval, switchMap, tap } from 'rxjs';
import { ShopifyOrdersService } from '../../services/shopify-orders.service';
import {
  ListShopifyOrdersQuery,
  OrderFilter,
  OrdersSyncResult,
  OrdersSyncStatus,
  PaymentState,
  ShopifyEnvironment,
  ShopifyOrder,
  ShopifyOrderDialogData,
  ShopifyOrdersResponse,
} from '../../types/shopify.types';
import { Dialog } from '@angular/cdk/dialog';
import { ShopifyOrderDialog } from '../../components/shopify-order-dialog/shopify-order-dialog';

type TabKey = OrderFilter | 'ALL';
@Component({
  imports: [ReactiveFormsModule, DatePipe, CurrencyPipe],
  selector: 'app-shopify-orders',
  styleUrl: './shopify-orders.css',
  templateUrl: './shopify-orders.html',
})
export class ShopifyOrders {
  private readonly api = inject(ShopifyOrdersService);

  private readonly dialog = inject(Dialog);
  readonly items = signal<ShopifyOrder[]>([]);
  readonly total = signal(0);
  readonly counts = signal<ShopifyOrdersResponse['counts'] | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly expanded = signal<string | null>(null);
  readonly lastUpdated = signal<Date | null>(null);

  readonly syncStatus = signal<OrdersSyncStatus | null>(null);
  readonly syncing = signal(false);
  readonly notice = signal<string | null>(null);
  private readonly now = signal(Date.now()); // para refrescar el "hace X min"

  readonly limits = [20, 50, 100];
  readonly environments: { value: ShopifyEnvironment; label: string }[] = [
    { value: 'development', label: 'Desarrollo' },
    { value: 'production', label: 'Producción' },
  ];

  readonly tabs: { key: TabKey; label: string; count: (c: ShopifyOrdersResponse['counts']) => number }[] = [
    { key: 'ALL', label: 'Todas', count: c => c.all },
    { key: 'AWAITING_PAYMENT', label: 'Pendientes de pago', count: c => c.awaitingPayment },
    { key: 'PAID', label: 'Pagadas', count: c => c.paid },
    { key: 'TO_FULFILL', label: 'Por despachar', count: c => c.toFulfill },
    { key: 'CANCELLED', label: 'Canceladas', count: c => c.cancelled },
    { key: 'REFUNDED', label: 'Reembolsadas', count: c => c.refunded },
  ];

  readonly query = signal<ListShopifyOrdersQuery>({
    environment: 'development', filter: 'AWAITING_PAYMENT', search: '', limit: 50, offset: 0,
  });
  private readonly reloadTick = signal(0);
  readonly search = new FormControl('', { nonNullable: true });

  readonly activeTab = computed<TabKey>(() => this.query().filter ?? 'ALL');
  readonly page = computed(() => Math.floor(this.query().offset / this.query().limit) + 1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.query().limit)));
  readonly from = computed(() => (this.total() === 0 ? 0 : this.query().offset + 1));
  readonly to = computed(() => Math.min(this.query().offset + this.query().limit, this.total()));

  /** "hace 3 min" a partir de lastRunAt */
  readonly lastRunLabel = computed(() => {
    const s = this.syncStatus();
    if (!s?.lastRunAt) return 'Aún no se ha sincronizado';
    const mins = Math.max(0, Math.floor((this.now() - new Date(s.lastRunAt).getTime()) / 60_000));
    if (mins < 1) return 'Última sincronización: hace un momento';
    if (mins < 60) return `Última sincronización: hace ${mins} min`;
    const h = Math.floor(mins / 60);
    return h < 24 ? `Última sincronización: hace ${h} h` : `Última sincronización: hace ${Math.floor(h / 24)} d`;
  });

  constructor() {
    toObservable(computed(() => ({ q: this.query(), t: this.reloadTick() })))
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(({ q }) =>
          this.api.listOrders(q).pipe(
            catchError(err => {
              this.error.set(this.message(err));
              this.loading.set(false);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(res => {
        this.items.set(res.items);
        this.total.set(res.total);
        this.counts.set(res.counts);
        this.lastUpdated.set(new Date());
        this.error.set(null);
        this.loading.set(false);
      });

    toObservable(computed(() => this.query().environment))
      .pipe(
        switchMap(env => this.api.syncStatus(env).pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(),
      )
      .subscribe(s => this.syncStatus.set(s));

    interval(30_000).pipe(takeUntilDestroyed()).subscribe(() => this.now.set(Date.now()));

    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(v => this.patch({ search: v.trim(), offset: 0 }));

    // Sondeo cada 45 s solo en "Pendientes de pago", con la pestaña visible
    interval(45_000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (this.activeTab() === 'AWAITING_PAYMENT' && !document.hidden && !this.loading()) this.reload();
      });
  }

  private patch(changes: Partial<ListShopifyOrdersQuery>) {
    this.expanded.set(null);
    this.query.update(q => ({ ...q, ...changes }));
  }

  reload() { this.reloadTick.update(n => n + 1); }
  setEnvironment(v: string) { this.patch({ environment: v as ShopifyEnvironment, offset: 0 }); }
  setTab(k: TabKey) { this.patch({ filter: k === 'ALL' ? undefined : k, offset: 0 }); }
  setLimit(v: string) { this.patch({ limit: Number(v), offset: 0 }); }
  clearSearch() { this.search.setValue(''); }
  goTo(p: number) { if (p >= 1 && p <= this.totalPages()) this.patch({ offset: (p - 1) * this.query().limit }); }
  toggle(id: string) { this.expanded.update(c => (c === id ? null : id)); }
  dismissError() { this.error.set(null); }

  /** Botón "Actualizar ahora": sincroniza con Shopify y luego recarga la lista */
  syncNow() {
    if (this.syncing()) return;
    this.syncing.set(true);
    this.error.set(null);
    this.notice.set(null);

    this.api.syncOrders(this.query().environment).subscribe({
      next: r => {
        this.syncing.set(false);
        this.notice.set(this.syncMessage(r));
        setTimeout(() => this.notice.set(null), 6000);
        this.reload();
        this.refreshSyncStatus();
      },
      error: e => {
        this.syncing.set(false);
        this.error.set(this.message(e));
        this.refreshSyncStatus();
      },
    });
  }

  private refreshSyncStatus() {
    this.api.syncStatus(this.query().environment).subscribe({
      next: s => this.syncStatus.set(s),
      error: () => { },
    });
  }

  private syncMessage(r: OrdersSyncResult): string {
    if (r.alreadyRunning) return 'Ya hay una sincronización en curso. La lista se actualizará en unos segundos.';
    const parts = [`${r.fetched ?? 0} traídas`, `${r.upserted ?? 0} guardadas`];
    if (r.failed) parts.push(`${r.failed} con error (se reintentarán)`);
    if (r.truncated) parts.push('hay más pedidos: pulsa otra vez');
    return `Sincronizado: ${parts.join(', ')}.`;
  }

  // ----- Presentación -----
  private readonly stateView: Record<PaymentState, { label: string; cls: string }> = {
    AWAITING_PAYMENT: { label: 'Pendiente de pago', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
    PAID: { label: 'Pagada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
    CANCELLED: { label: 'Cancelada', cls: 'bg-red-500/15 text-red-600 dark:text-red-400' },
    REFUNDED: { label: 'Reembolsada', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
    OTHER: { label: 'Otro', cls: 'bg-surface-hover text-text-subtle' },
  };
  stateOf(o: ShopifyOrder) {
    const v = this.stateView[o.paymentState];
    return o.paymentState === 'OTHER' ? { ...v, label: o.financialStatus } : v;
  }
  fulfillmentLabel(s: ShopifyOrder['fulfillmentStatus']) {
    return s === 'fulfilled' ? 'Despachada' : s === 'partial' ? 'Despacho parcial' : 'Sin despachar';
  }

  private message(err: any) {
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo cargar las órdenes.');
  }
  openDetail(o: ShopifyOrder) {
    const ref = this.dialog.open<boolean, ShopifyOrderDialogData>(ShopifyOrderDialog, {
      data: { environment: this.query().environment, orderId: o.id },
      width: '48rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    });
    ref.closed.subscribe(changed => { if (changed) this.reload(); });
  }
}