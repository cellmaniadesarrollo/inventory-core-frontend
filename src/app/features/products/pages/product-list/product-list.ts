import { Dialog } from '@angular/cdk/dialog';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { EMPTY, catchError, debounceTime, switchMap, tap } from 'rxjs';
import { ProductFormDialog } from '../../components/product-form-dialog/product-form-dialog';
import { ProductsService } from '../../services/products.service';
import {
  BranchStock,
  CreateProductResponse,
  ListFilters,
  ListOption,
  ProductFiltersResponse,
  ProductListQuery,
  ProductListResponse,
  ProductSortBy,
  ProductStock,
  StockStatus,
} from '../../types/product.types';
import { ProductDetailDialog } from '../../components/product-detail-dialog/product-detail-dialog';
import { ImageLightboxDialog, LightboxData } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
import { StockVoucherCreated, StockVoucherFormDialogData } from '../../../stock-vouchers/types/stock-voucher.types';
import { StockVoucherFormDialog } from '../../../stock-vouchers/components/stock-voucher-form-dialog/stock-voucher-form-dialog';
import { ShopifyProductsService } from '../../../shopify/services/shopify-products.service';
import { ShopifyPublishDialog } from '../../../shopify/components/shopify-publish-dialog/shopify-publish-dialog';
import {
  ShopifyProductItem,
  ShopifyProductStatus,
  ShopifyPublishDialogData,
  ShopifyPublishResult,
} from '../../../shopify/types/shopify.types';
import { parseLabelQr, ScannedLabel } from '../../../../shared/utils/qr-label';
import { QrScannerDialog } from '../../../../shared/components/qr-scanner-dialog/qr-scanner-dialog';

const FILTER_KEYS = ['productTypeId', 'kind', 'usageId', 'qualityId', 'conditionId', 'trackingMode', 'stockStatus'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

interface FilterField {
  key: FilterKey;
  label: string;
  empty: string;
  options: { id: string; name: string }[];
}

// includeFilters NO va aquí: se agrega solo en la primera carga (ver constructor)
const DEFAULT_QUERY: ProductListQuery = { page: 1, limit: 20, sortBy: 'createdAt', sortDir: 'DESC' };

const TRACKING_LABELS: Record<string, string> = {
  QUANTITY: 'Por cantidad',
  SERIAL: 'Por serial/IMEI',
};

// Respaldo mientras llegan los filtros del backend
const FALLBACK_TRACKING: ListOption[] = [
  { value: 'QUANTITY', label: 'Por cantidad' },
  { value: 'SERIAL', label: 'Por serial/IMEI' },
];
const FALLBACK_STOCK: ListOption[] = [
  { value: 'OUT', label: 'Sin stock' },
  { value: 'LOW', label: 'Stock bajo' },
  { value: 'OK', label: 'Con stock' },
];

// ===== Colores pastel para chips de calidad / condición =====
// Clases completas (literales) para que Tailwind las detecte.
const TONES = {
  sky: 'bg-sky-100 text-sky-700 ring-1 ring-sky-300/60 dark:bg-sky-500/20 dark:text-sky-200 dark:ring-sky-400/30',
  slate: 'bg-slate-100 text-slate-700 ring-1 ring-slate-300/60 dark:bg-slate-500/20 dark:text-slate-200 dark:ring-slate-400/30',
  violet: 'bg-violet-100 text-violet-700 ring-1 ring-violet-300/60 dark:bg-violet-500/20 dark:text-violet-200 dark:ring-violet-400/30',
  orange: 'bg-orange-100 text-orange-700 ring-1 ring-orange-300/60 dark:bg-orange-500/20 dark:text-orange-200 dark:ring-orange-400/30',
  indigo: 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300/60 dark:bg-indigo-500/20 dark:text-indigo-200 dark:ring-indigo-400/30',
  lime: 'bg-lime-100 text-lime-700 ring-1 ring-lime-300/60 dark:bg-lime-500/20 dark:text-lime-200 dark:ring-lime-400/30',
  fuchsia: 'bg-fuchsia-100 text-fuchsia-700 ring-1 ring-fuchsia-300/60 dark:bg-fuchsia-500/20 dark:text-fuchsia-200 dark:ring-fuchsia-400/30',
  pink: 'bg-pink-100 text-pink-700 ring-1 ring-pink-300/60 dark:bg-pink-500/20 dark:text-pink-200 dark:ring-pink-400/30',
  teal: 'bg-teal-100 text-teal-700 ring-1 ring-teal-300/60 dark:bg-teal-500/20 dark:text-teal-200 dark:ring-teal-400/30',
  amber: 'bg-amber-100 text-amber-700 ring-1 ring-amber-300/60 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/30',
  cyan: 'bg-cyan-100 text-cyan-700 ring-1 ring-cyan-300/60 dark:bg-cyan-500/20 dark:text-cyan-200 dark:ring-cyan-400/30',
  emerald: 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300/60 dark:bg-emerald-500/20 dark:text-emerald-200 dark:ring-emerald-400/30',
  yellow: 'bg-yellow-100 text-yellow-700 ring-1 ring-yellow-300/60 dark:bg-yellow-500/20 dark:text-yellow-200 dark:ring-yellow-400/30',
  rose: 'bg-rose-100 text-rose-700 ring-1 ring-rose-300/60 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-400/30',
  blue: 'bg-blue-100 text-blue-700 ring-1 ring-blue-300/60 dark:bg-blue-500/20 dark:text-blue-200 dark:ring-blue-400/30',
} as const;
type Tone = keyof typeof TONES;
const TONE_NAMES = Object.keys(TONES) as Tone[];

// Colores FIJOS de lo que ya existe en la base de datos
const QUALITY_TONES: Record<string, Tone> = {
  INCELL: 'sky',
  GENERICO: 'slate',
  OLED: 'violet',
  COPIA: 'orange',
  OLED_ORIGINAL: 'indigo',
  BUENA: 'lime',
  AAA: 'fuchsia',
  AMOLED: 'pink',
  ORIGINAL_CELL: 'teal',
  ECONOMICO: 'amber',
  ORIGINAL_EQUIPO: 'cyan',
  ORIGINAL: 'emerald',
  OPEN_BOX: 'yellow',
  REFORZADO_ANTI_GOLPE: 'rose',
  REFURBISHED: 'blue',
};

const CONDITION_TONES: Record<string, Tone> = {
  NEW: 'emerald',
  NUEVO: 'emerald',
  REMANUFACTURED: 'sky',
  REMANUFACTURADO: 'sky',
  USED: 'amber',
  USADO: 'amber',
  RECOVERED: 'violet',
  RECUPERADO: 'violet',
};

// "OLED - ORIGINAL" → "OLED_ORIGINAL", "GENÉRICO" → "GENERICO"
const normalizeKey = (v: string): string =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

// Hash estable: un valor nuevo siempre cae en el mismo color
function toneFor(item: { code?: string | null; name: string }, fixed: Record<string, Tone>): string {
  const byName = normalizeKey(item.name);
  const byCode = item.code ? normalizeKey(item.code) : '';
  const known = fixed[byName] ?? fixed[byCode];
  if (known) return TONES[known];

  let hash = 0;
  for (const ch of byName) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[TONE_NAMES[hash % TONE_NAMES.length]];
}

@Component({
  selector: 'app-product-list',
  imports: [ReactiveFormsModule],
  templateUrl: './product-list.html',
  styleUrl: './product-list.css',
})
export class ProductList {
  private readonly dialog = inject(Dialog);
  private readonly service = inject(ProductsService);
  private readonly fb = inject(FormBuilder);

  private readonly shopify = inject(ShopifyProductsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly shopifyStatus = signal<Map<string, ShopifyProductStatus>>(new Map());

  private readonly statusTick = signal(0);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  // ===== Estado =====
  readonly filters = signal<ProductFiltersResponse | null>(null); // new-data: tipos, clases, usos, calidades
  readonly listFilters = signal<ListFilters | null>(null); // includeFilters: stock, seguimiento, orden
  readonly query = signal<ProductListQuery>({ ...DEFAULT_QUERY });
  readonly result = signal<ProductListResponse | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly limits = [10, 20, 50, 100];
  readonly sortOptions: { value: ProductSortBy; label: string }[] = [
    { value: 'createdAt', label: 'Fecha de creación' },
    { value: 'code', label: 'Código' },
    { value: 'sku', label: 'SKU' },
    { value: 'name', label: 'Nombre' },
    { value: 'basePrice', label: 'Precio base' },
    { value: 'stock', label: 'Stock disponible' },
  ];
  private readonly broken = signal<Set<string>>(new Set());

  // ===== Formularios =====
  readonly search = new FormControl('', { nonNullable: true });
  readonly form = this.fb.nonNullable.group({
    productTypeId: [''],
    kind: [''],
    usageId: [''],
    qualityId: [''],
    trackingMode: [''],
    stockStatus: [''],
    specDefinitionId: [''],
    specValue: [''],
    conditionId: [''],
  });

  readonly searchText = toSignal(this.search.valueChanges, { initialValue: '' });
  private readonly specDefId = toSignal(this.form.controls.specDefinitionId.valueChanges, { initialValue: '' });

  // ===== Derivados =====
  readonly items = computed(() => this.result()?.items ?? []);
  readonly meta = computed(() => this.result()?.meta ?? null);
  readonly from = computed(() => {
    const m = this.meta();
    return m && m.total ? (m.page - 1) * m.limit + 1 : 0;
  });
  readonly to = computed(() => {
    const m = this.meta();
    return m ? Math.min(m.page * m.limit, m.total) : 0;
  });
  readonly activeCount = computed(() => {
    const q = this.query();
    return FILTER_KEYS.filter(k => !!q[k]).length + (q.specDefinitionId ? 1 : 0);
  });
  readonly hasActive = computed(() => this.activeCount() > 0 || !!this.query().search);

  readonly specOptions = computed(() =>
    ((this.listFilters() as any)?.specs ?? []).map((s: { id: string; name: string }) => ({ id: s.id, name: s.name })),
  );

  readonly specValueOptions = computed(() => {
    const id = this.specDefId();
    if (!id) return [];
    return (((this.listFilters() as any)?.specValues ?? []) as { specId: string; value: string }[])
      .filter(v => v.specId === id)
      .map(v => ({ id: v.value, name: v.value }));
  });

  readonly fields = computed<FilterField[]>(() => {
    const f = this.filters();
    const lf = this.listFilters();
    const toOpts = (o: ListOption[]) => o.map(x => ({ id: x.value, name: x.label }));
    return [
      { key: 'productTypeId', label: 'Tipo', empty: 'Todos', options: f?.types ?? [] },
      { key: 'kind', label: 'Clase', empty: 'Todas', options: f?.kinds ?? [] },
      { key: 'usageId', label: 'Uso', empty: 'Todos', options: f?.usages ?? [] },
      { key: 'qualityId', label: 'Calidad', empty: 'Todas', options: f?.qualities ?? [] },
      {
        key: 'trackingMode',
        label: 'Seguimiento',
        empty: 'Todos',
        options: toOpts(lf?.trackingModes ?? FALLBACK_TRACKING),
      },
      {
        key: 'stockStatus',
        label: 'Stock',
        empty: 'Todos',
        options: toOpts(lf?.stockStatuses ?? FALLBACK_STOCK),
      },
      { key: 'conditionId', label: 'Condición', empty: 'Todas', options: lf?.conditions ?? [] },
    ];
  });

  constructor() {
    this.service.getFilters().subscribe({
      next: f => this.filters.set(f),
      error: err => this.error.set(this.message(err, 'No se pudieron cargar los filtros')),
    });

    // Cada cambio del query dispara una carga; switchMap cancela la anterior.
    // includeFilters se pide hasta que los filtros lleguen una vez.
    toObservable(this.query)
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(q => {
          const req: ProductListQuery = this.listFilters() ? q : { ...q, includeFilters: true };
          return this.service.list(req).pipe(
            catchError(err => {
              this.loading.set(false);
              this.error.set(this.message(err, 'No se pudo cargar el listado'));
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(res => {
        this.result.set(res);
        if (res.filters) this.listFilters.set(res.filters);
        this.broken.set(new Set()); // las URLs firmadas cambian en cada respuesta
        this.loading.set(false);
      });

    // Limpia specValue antes de que form.valueChanges dispare applyFilters
    this.form.controls.specDefinitionId.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.form.controls.specValue.setValue('', { emitEvent: false }));

    // Los selects aplican al instante; la búsqueda con debounce de 300 ms
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.applyFilters());
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.applyFilters());

    // ===== Shopify: consulta y actualización de estados =====
    toObservable(
      computed(() => ({
        ids: this.items().map(p => p.id),
        tick: this.statusTick(),
      })),
    )
      .pipe(
        switchMap(({ ids }) =>
          ids.length
            ? this.shopify.statuses(ids).pipe(catchError(() => EMPTY))
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(list => {
        this.shopifyStatus.set(
          new Map(list.map(s => [s.productId, s])),
        );

        if (this.pollTimer) {
          clearTimeout(this.pollTimer);
          this.pollTimer = null;
        }

        if (list.some(s => s.requestState === 'PENDING')) {
          this.pollTimer = setTimeout(
            () => this.statusTick.update(n => n + 1),
            4000,
          );
        }
      });

    this.destroyRef.onDestroy(() => {
      if (this.pollTimer) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
    });
  }

  // ===== Filtros =====
  // Cualquier cambio de filtro o búsqueda vuelve a la página 1.
  // Los filtros vacíos no se incluyen en el query (no se envían).
  private applyFilters() {
    const v = this.form.getRawValue();
    const raw = this.search.value.trim();

    const label = parseLabelQr(raw);
    const search = label ? label.sku : raw;

    // Si vino de un escáner, dejamos solo el SKU visible en el input
    if (label && raw !== label.sku) {
      this.search.setValue(label.sku, { emitEvent: false });
    }

    this.query.update(q => {
      const next: ProductListQuery = {
        page: 1,
        limit: q.limit,
        sortBy: q.sortBy,
        sortDir: q.sortDir,
      };

      if (search) next.search = search;

      for (const key of FILTER_KEYS) {
        if (v[key]) next[key] = v[key];
      }

      if (v.specDefinitionId) {
        next.specDefinitionId = v.specDefinitionId;
        if (v.specValue) next.specValue = v.specValue;
      }

      return JSON.stringify(next) === JSON.stringify(q) ? q : next;
    });
  }

  clear() {
    this.search.setValue('', { emitEvent: false });
    this.form.reset();
  }

  clearSearch() {
    this.search.setValue('');
  }

  openScanner() {
    this.dialog
      .open<ScannedLabel>(QrScannerDialog, {
        width: '24rem',
        maxWidth: '95vw',
        autoFocus: 'dialog',
      })
      .closed.subscribe(label => {
        if (!label) return;
        this.search.setValue(label.sku); // muestra el SKU en el input
        this.applyFilters();             // busca sin esperar el debounce
      });
  }

  // ===== Orden y paginación =====
  setSortBy(value: string) {
    const col = value as ProductSortBy;
    // Fecha y stock: lo más reciente / con más stock primero
    const desc = col === 'createdAt' || col === 'stock';
    this.query.update(q => ({ ...q, sortBy: col, sortDir: desc ? 'DESC' : 'ASC', page: 1 }));
  }

  toggleDir() {
    this.query.update(q => ({ ...q, sortDir: q.sortDir === 'ASC' ? 'DESC' : 'ASC', page: 1 }));
  }

  goTo(page: number) {
    const m = this.meta();
    if (!m || page < 1 || page > m.totalPages || page === m.page) return;
    this.query.update(q => ({ ...q, page }));
  }

  setLimit(value: string) {
    this.query.update(q => ({ ...q, limit: Number(value), page: 1 }));
  }

  // ===== Crear =====
  openNew() {
    const ref = this.dialog.open<CreateProductResponse>(ProductFormDialog, {
      width: '48rem',
      maxWidth: '95vw',
      autoFocus: 'dialog',
      disableClose: true,
    });

    ref.closed.subscribe(product => {
      if (!product) return;
      this.notice.set(`Producto creado: ${product.sku}`);
      setTimeout(() => this.notice.set(null), 5000);
      this.query.update(q => ({ ...q })); // recarga con los mismos filtros
    });
  }

  // ===== Utilidades de vista =====
  price(value: string): string {
    const n = Number(value);
    return Number.isNaN(n) ? value : n.toFixed(2);
  }

  kindLabel(id: string): string {
    return this.filters()?.kinds.find(k => k.id === id)?.name ?? id;
  }

  trackingLabel(id: string): string {
    return TRACKING_LABELS[id] ?? id;
  }

  specLabel(s: { name: string; value: string | null; unit: string | null }): string {
    if (!s.value) return s.name;
    return `${s.name}: ${s.value}${s.unit ? ' ' + s.unit : ''}`;
  }

  allSpecs(list: { name: string; value: string | null; unit: string | null }[]): string {
    return list.map(s => this.specLabel(s)).join(', ');
  }

  // ===== Stock =====
  stockLabel(s: StockStatus): string {
    return s === 'OUT' ? 'Sin stock' : s === 'LOW' ? 'Stock bajo' : 'Con stock';
  }

  stockClass(s: StockStatus): string {
    switch (s) {
      case 'OUT':
        return 'bg-red-500/15 text-red-600 dark:text-red-400';
      case 'LOW':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
      default:
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    }
  }

  // Un solo precio si min = max; "—" si no hay existencias
  salePriceRange(s: ProductStock): string {
    if (s.salePriceMin === null || s.salePriceMax === null) return '—';
    return s.salePriceMin === s.salePriceMax
      ? this.price(s.salePriceMin)
      : `${this.price(s.salePriceMin)} – ${this.price(s.salePriceMax)}`;
  }

  // Primeros `max` nombres separados por coma (el resto se resume como "+N")
  names(list: { name: string }[], max = 2): string {
    return list
      .slice(0, max)
      .map(i => i.name)
      .join(', ');
  }

  allNames(list: { name: string }[]): string {
    return list.map(i => i.name).join(', ');
  }

  isBroken(id: string): boolean {
    return this.broken().has(id);
  }

  markBroken(id: string) {
    this.broken.update(s => new Set(s).add(id));
  }

  dismissError() {
    this.error.set(null);
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }

  private readonly USAGE_CLASSES: Record<string, string> = {
    SELLABLE: 'bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/30 dark:text-sky-300',
    REPAIR_PART: 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300',
    CUSTOMIZABLE: 'bg-fuchsia-500/15 text-fuchsia-700 ring-1 ring-fuchsia-500/30 dark:text-fuchsia-300',
  };

  usageClass(code: string): string {
    return this.USAGE_CLASSES[code] ?? 'bg-cyan-500/15 text-cyan-700 ring-1 ring-cyan-500/30 dark:text-cyan-300';
  }

  qualityClass(q: { code?: string | null; name: string }): string {
    return toneFor(q, QUALITY_TONES);
  }

  conditionClass(c: { code?: string | null; name: string }): string {
    return toneFor(c, CONDITION_TONES);
  }

  openDetail(id: string) {
    const ref = this.dialog.open<boolean>(ProductDetailDialog, {
      width: '48rem',
      maxWidth: '95vw',
      data: { id },
    });
    ref.closed.subscribe(changed => {
      if (changed) this.query.update(q => ({ ...q })); // recarga el listado
    });
  }

  openProductImage(url: string, fileName = 'imagen') {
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

  openMovement(p: { id: string; name: string; sku: string; trackingMode: string }) {
    const data: StockVoucherFormDialogData = {
      product: { id: p.id, name: p.name, sku: p.sku, trackingMode: p.trackingMode },
    };
    this.dialog
      .open<StockVoucherCreated>(StockVoucherFormDialog, {
        width: '44rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
        disableClose: true,
        data,
      })
      .closed.subscribe(voucher => {
        if (!voucher) return;
        this.notice.set(`Movimiento registrado: #${voucher.code}`);
        setTimeout(() => this.notice.set(null), 5000);
        this.query.update(q => ({ ...q })); // el stock cambió: recarga el listado
      });
  }

  // Texto plano para tooltip: "Matriz: 5 · Norte: 2"
  branchSummary(list: BranchStock[]): string {
    return list.map(b => `${b.name}: ${b.available}`).join(' · ');
  }

  // Venta + instalación. Si hay rango (min–max), la instalación se suma a ambos extremos
  totalPriceRange(s: ProductStock, installation: string | null): string {
    if (s.salePriceMin === null || s.salePriceMax === null) return '—';
    const extra = Number(installation ?? 0) || 0;
    const min = Number(s.salePriceMin) + extra;
    const max = Number(s.salePriceMax) + extra;
    return min === max
      ? min.toFixed(2)
      : `${min.toFixed(2)} – ${max.toFixed(2)}`;
  }

  // Muestra la clase solo si dice algo distinto al nombre del tipo
  showKind(p: { kind: string; type: { name: string } }): boolean {
    return normalizeKey(this.kindLabel(p.kind)) !== normalizeKey(p.type.name);
  }

  // ===== Shopify =====
  shopifyInfo(id: string): { label: string; cls: string; failed: boolean; pending: boolean } | null {
    const s = this.shopifyStatus().get(id);
    if (!s) return null;

    const base = (label: string, cls: string, extra: Partial<{ failed: boolean; pending: boolean }> = {}) =>
      ({ label, cls, failed: false, pending: false, ...extra });

    switch (s.publishStatus) {
      case 'PUBLISHED':
        return base('Publicado', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300');
      case 'DRAFT':
        return base('Borrador, falta completar', 'bg-amber-500/15 text-amber-700 dark:text-amber-300');
      case 'UNPUBLISHED':
        return base('Despublicado', 'bg-slate-500/15 text-slate-600 dark:text-slate-300');
      case 'INCOMPLETE':
        return base('En proceso, o con error', 'bg-orange-500/15 text-orange-700 dark:text-orange-300');
      case 'NOT_PUBLISHED':
        if (s.requestState === 'PENDING')
          return base('Publicándose…', 'bg-sky-500/15 text-sky-700 dark:text-sky-300', { pending: true });
        if (s.requestState === 'FAILED')
          return base('Falló la publicación', 'bg-red-500/15 text-red-600 dark:text-red-400', { failed: true });
        return base('Sin publicar', 'bg-surface-hover text-text-subtle');
    }
  }

  shopifyBtnClass(id: string): string {
    const s = this.shopifyStatus().get(id)?.publishStatus;
    switch (s) {
      case 'PUBLISHED':
        return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
      case 'DRAFT':
        return 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300';
      default:
        return 'border-border bg-surface text-heading';
    }
  }

  shopifyBtnTitle(id: string): string {
    const i = this.shopifyInfo(id);
    if (!i) return 'Publicar en Shopify';
    if (i.failed) return 'Reintentar publicación en Shopify';
    return `Shopify: ${i.label}`;
  }

  openShopify(p: {
    id: string;
    name: string;
    sku: string;
    basePrice: string;
  }) {
    const s = this.shopifyStatus().get(p.id);

    const product: ShopifyProductItem = {
      id: p.id,
      sku: p.sku,
      name: p.name,
      basePrice: p.basePrice,
      published: s?.publishStatus === 'PUBLISHED',
      publishStatus: s?.publishStatus ?? 'NOT_PUBLISHED',
      shopifyProductId: s?.shopifyProductId ?? null,
      lastSyncedAt: s?.lastSyncedAt ?? null,
    };

    this.dialog
      .open<ShopifyPublishResult, ShopifyPublishDialogData>(
        ShopifyPublishDialog,
        {
          width: '36rem',
          maxWidth: '95vw',
          autoFocus: 'first-tabbable',
          disableClose: true,
          data: { product },
        },
      )
      .closed.subscribe(res => {
        if (!res) return;

        this.notice.set(`Enviado a Shopify: ${p.sku}`);
        setTimeout(() => this.notice.set(null), 5000);

        // Refresca los estados; queda PENDING hasta que termine.
        this.statusTick.update(n => n + 1);
      });
  }
}