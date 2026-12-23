import { Dialog } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';
import { ShopifyProductsService } from '../../services/shopify-products.service';
import {
  ListShopifyProductsQuery,
  publishSummary,
  ShopifyEnvironment,
  ShopifyListedProduct,
  ShopifyListStatus,
  ShopifyProductItem,
  ShopifyProductsFilters,
  ShopifyPublishDialogData,
  ShopifyPublishResult,
  ShopifyPublishStatus,
} from '../../types/shopify.types';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, switchMap, tap } from 'rxjs';
import { ShopifyPublishDialog } from '../../components/shopify-publish-dialog/shopify-publish-dialog';
import { DatePipe } from '@angular/common';
import { ImageLightboxDialog, LightboxData } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';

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
  readonly items = signal<ShopifyListedProduct[]>([]);
  readonly total = signal(0);
  readonly filters = signal<ShopifyProductsFilters | null>(null);

  private readonly broken = signal<Set<string>>(new Set());
  private imageRetried = false; // solo se recarga una vez por la miniatura caducada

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
    environment: 'development',
    search: '',
    limit: 20,
    offset: 0,
  });
  private readonly reloadTick = signal(0);

  readonly search = new FormControl('', { nonNullable: true });
  readonly hasFilters = computed(() => {
    const q = this.query();
    return !!(q.search || q.status || q.productTypeId);
  });

  readonly page = computed(() => Math.floor(this.query().offset / this.query().limit) + 1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.query().limit)));
  readonly from = computed(() => (this.total() === 0 ? 0 : this.query().offset + 1));
  readonly to = computed(() => Math.min(this.query().offset + this.query().limit, this.total()));

  private readonly statusLabels: Record<ShopifyPublishStatus, string> = {
    PUBLISHED: 'Publicado',
    DRAFT: 'Borrador, falta completar',
    UNPUBLISHED: 'Despublicado',
    INCOMPLETE: 'En proceso o con error',
    NOT_PUBLISHED: 'Sin publicar',
  };

  private readonly statusClasses: Record<ShopifyPublishStatus, string> = {
    PUBLISHED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    DRAFT: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    UNPUBLISHED: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    INCOMPLETE: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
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
        this.filters.set(res.filters);
        this.broken.set(new Set()); // las URLs firmadas cambian en cada respuesta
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
    this.imageRetried = false;
    this.query.update(q => ({ ...q, ...changes }));
  }

  reload() { this.reloadTick.update(n => n + 1); }

  setEnvironment(v: string) { this.patch({ environment: v as ShopifyEnvironment, offset: 0 }); }
  setStatus(v: string) { this.patch({ status: (v || undefined) as ShopifyListStatus | undefined, offset: 0 }); }
  setProductType(v: string) { this.patch({ productTypeId: v || undefined, offset: 0 }); }
  setLimit(v: string) { this.patch({ limit: Number(v), offset: 0 }); }

  clearFilters() {
    this.search.setValue('', { emitEvent: false });
    this.patch({ search: '', status: undefined, productTypeId: undefined, offset: 0 });
  }

  goTo(page: number) {
    if (page < 1 || page > this.totalPages()) return;
    this.patch({ offset: (page - 1) * this.query().limit });
  }

  dismissError() { this.error.set(null); }

  // ---------- Imágenes ----------
  isBroken(id: string) { return this.broken().has(id); }

  // URL caducada (403): recarga el listado una sola vez para obtener URLs nuevas
  onImageError(id: string) {
    this.broken.update(s => new Set(s).add(id));
    if (!this.imageRetried) {
      this.imageRetried = true;
      this.reload();
    }
  }

  // ---------- Presentación ----------
  statusLabel(s: ShopifyPublishStatus) { return this.statusLabels[s] ?? s; }
  statusClass(s: ShopifyPublishStatus) {
    return 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ' + (this.statusClasses[s] ?? '');
  }
  publishLabel(s: ShopifyPublishStatus) {
    return s === 'UNPUBLISHED' ? 'Volver a publicar' : 'Actualizar';
  }

  // ---------- Acciones ----------
  openPublish(p: ShopifyListedProduct) {
    const product: ShopifyProductItem = {
      id: p.productId,
      sku: p.sku,
      name: p.name,
      basePrice: p.basePrice,
      published: p.publishStatus === 'PUBLISHED',
      publishStatus: p.publishStatus,
      shopifyProductId: p.shopifyProductId,
      lastSyncedAt: p.lastSyncedAt,
    };

    const ref = this.dialog.open<ShopifyPublishResult | undefined, ShopifyPublishDialogData>(ShopifyPublishDialog, {
      data: { environment: this.query().environment, product } satisfies ShopifyPublishDialogData,
      width: '36rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      disableClose: true,
    });

    ref.closed.subscribe(res => {
      if (!res) return;
      ref.closed.subscribe(res => {
        if (!res) return;
        this.flash(`${p.name}: ${publishSummary(res)}`);
        this.reload();
      });
      this.reload();
    });
  }

  askUnpublish(id: string) {
    if (this.busyId()) return;
    this.confirmId.set(id);
  }

  cancelUnpublish() { this.confirmId.set(null); }

  confirmUnpublish(p: ShopifyListedProduct) {
    if (this.busyId()) return;
    this.busyId.set(p.productId);
    this.api.unpublish(p.productId, this.query().environment).subscribe({
      next: () => {
        this.busyId.set(null);
        this.confirmId.set(null);
        this.flash(`${p.name} fue despublicado.`);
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
  openImage(url: string, fileName = 'imagen') {
    if (!url) return;

    this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
      data: {
        images: [{ url, fileName }],
        startIndex: 0,
      },
      backdropClass: 'bg-black/80',
      panelClass: 'max-w-full',
      autoFocus: false,
    });
  }
  openNew() {
    const ref = this.dialog.open<ShopifyPublishResult | undefined, ShopifyPublishDialogData>(ShopifyPublishDialog, {
      data: { environment: this.query().environment } satisfies ShopifyPublishDialogData,
      width: '36rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      disableClose: true,
    });

    ref.closed.subscribe(res => {
      if (!res) return;
      ref.closed.subscribe(res => {
        if (!res) return;
        this.flash(`Publicado: ${publishSummary(res)}`);
        this.reload();
      });
      this.reload();
    });
  }
}