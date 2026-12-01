import { Dialog } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';
import { ShopifyProductsService } from '../../services/shopify-products.service';
import { ListShopifyProductsQuery, ShopifyEnvironment, ShopifyProductItem, ShopifyPublishDialogData, ShopifyPublishResult, ShopifyPublishStatus } from '../../types/shopify.types';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, switchMap, tap } from 'rxjs';
import { ShopifyPublishDialog } from '../../components/shopify-publish-dialog/shopify-publish-dialog';
import { DatePipe } from '@angular/common';

@Component({
  imports: [ReactiveFormsModule, DatePipe],
  selector: 'app-shopify-products',
  styleUrl: './shopify-products.css',
  templateUrl: './shopify-products.html',
})
export class ShopifyProducts {
  private readonly dialog = inject(Dialog);
  private readonly api = inject(ShopifyProductsService);

  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  readonly items = signal<ShopifyProductItem[]>([]);
  readonly total = signal(0);

  /** Producto con la confirmación "¿Despublicar?" abierta */
  readonly confirmId = signal<string | null>(null);
  /** Producto con una petición de despublicar en curso */
  readonly busyId = signal<string | null>(null);

  readonly limits = [10, 20, 50, 100];
  readonly environments: { value: ShopifyEnvironment; label: string }[] = [
    { value: 'development', label: 'Desarrollo' },
    { value: 'production', label: 'Producción' },
  ];

  readonly query = signal<ListShopifyProductsQuery>({
    environment: 'development', search: '', limit: 20, offset: 0,
  });
  private readonly reloadTick = signal(0);

  readonly search = new FormControl('', { nonNullable: true });
  readonly hasSearch = computed(() => !!this.query().search);

  readonly page = computed(() => Math.floor(this.query().offset / this.query().limit) + 1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.query().limit)));
  readonly from = computed(() => (this.total() === 0 ? 0 : this.query().offset + 1));
  readonly to = computed(() => Math.min(this.query().offset + this.query().limit, this.total()));

  private readonly statusLabels: Record<ShopifyPublishStatus, string> = {
    PUBLISHED: 'Publicado',
    UNPUBLISHED: 'Despublicado',
    NOT_PUBLISHED: 'Sin publicar',
  };
  private readonly statusClasses: Record<ShopifyPublishStatus, string> = {
    PUBLISHED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    UNPUBLISHED: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    NOT_PUBLISHED: 'bg-surface-hover text-text-subtle',
  };

  constructor() {
    toObservable(computed(() => ({ q: this.query(), t: this.reloadTick() })))
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(({ q }) =>
          this.api.list(q).pipe(
            catchError(err => {
              this.error.set(this.errorMessage(err, 'No se pudo cargar el listado de productos.'));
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
        this.error.set(null);
        this.loading.set(false);
      });

    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(v => this.patch({ search: v.trim(), offset: 0 }));
  }

  // ---------- Consulta ----------
  private patch(changes: Partial<ListShopifyProductsQuery>) {
    this.confirmId.set(null);
    this.query.update(q => ({ ...q, ...changes }));
  }
  reload() { this.reloadTick.update(n => n + 1); }

  setEnvironment(v: string) { this.patch({ environment: v as ShopifyEnvironment, offset: 0 }); }
  setLimit(v: string) { this.patch({ limit: Number(v), offset: 0 }); }
  clearSearch() { this.search.setValue(''); }
  goTo(page: number) {
    if (page < 1 || page > this.totalPages()) return;
    this.patch({ offset: (page - 1) * this.query().limit });
  }
  dismissError() { this.error.set(null); }

  // ---------- Presentación ----------
  statusLabel(s: ShopifyPublishStatus) { return this.statusLabels[s] ?? s; }
  statusClass(s: ShopifyPublishStatus) {
    return 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ' + (this.statusClasses[s] ?? '');
  }
  publishLabel(s: ShopifyPublishStatus) {
    return s === 'NOT_PUBLISHED' ? 'Publicar' : s === 'UNPUBLISHED' ? 'Volver a publicar' : 'Actualizar';
  }

  // ---------- Acciones ----------
  openPublish(product: ShopifyProductItem) {
    const ref = this.dialog.open<ShopifyPublishResult | undefined, ShopifyPublishDialogData>(ShopifyPublishDialog, {
      data: { environment: this.query().environment, product } satisfies ShopifyPublishDialogData,
      width: '36rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      disableClose: true,
    });

    ref.closed.subscribe(res => {
      if (!res) return;
      this.flash(
        `${product.name}: stock ${res.stockSent}, precio $${res.priceSent}, ${res.imagesUploaded} ${res.imagesUploaded === 1 ? 'imagen' : 'imágenes'}.`,
      );
      this.reload();
    });
  }

  askUnpublish(id: string) {
    if (this.busyId()) return;
    this.confirmId.set(id);
  }
  cancelUnpublish() { this.confirmId.set(null); }

  confirmUnpublish(product: ShopifyProductItem) {
    if (this.busyId()) return;
    this.busyId.set(product.id);
    this.api.unpublish(product.id, this.query().environment).subscribe({
      next: () => {
        this.busyId.set(null);
        this.confirmId.set(null);
        this.flash(`${product.name} fue despublicado.`);
        this.reload();
      },
      error: err => {
        this.busyId.set(null);
        this.confirmId.set(null);
        this.error.set(this.errorMessage(err, 'No se pudo despublicar el producto.'));
      },
    });
  }

  private flash(text: string) {
    this.notice.set(text);
    setTimeout(() => this.notice.set(null), 5000);
  }

  private errorMessage(err: any, fallback: string) {
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}
