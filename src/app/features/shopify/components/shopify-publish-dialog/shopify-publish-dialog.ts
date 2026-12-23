import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY, catchError, switchMap, tap } from 'rxjs';
import { Autocomplete } from '../../../../shared/components/autocomplete/autocomplete';
import { ShopifyProductsService } from '../../services/shopify-products.service';
import {
  GalleryEntry, ImageRef, InventoryPolicy, ProductSearchOption, PublishFormResponse, PublishPayload,
  SearchPublishStatus, ShopifyListingStatus, ShopifyProductItem, ShopifyPublishDialogData,
  ShopifyPublishResult, UploadRef, WeightUnit,
} from '../../types/shopify.types';
import { RichText } from '../../../../shared/components/rich-text/rich-text';

const PRICE_RE = /^\d{1,9}(\.\d{1,2})?$/;
const HANDLE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

interface GalleryItem {
  key: string;
  url: string | null;
  erpImageId: string | null;
  ref?: ImageRef;   // imagen existente (ERP o Shopify)
  file?: File;      // imagen nueva subida
}

// TODO: ajusta si el backend espera otra forma para imágenes del ERP que no están en la galería
const erpRef = (id: string): ImageRef => ({ kind: 'erp', id });

@Component({
  imports: [Autocomplete, ReactiveFormsModule, RichText],
  selector: 'app-shopify-publish-dialog',
  styleUrl: './shopify-publish-dialog.css',
  templateUrl: './shopify-publish-dialog.html',
})
export class ShopifyPublishDialog {
  private readonly dialogRef = inject<DialogRef<ShopifyPublishResult | undefined>>(DialogRef);
  private readonly api = inject(ShopifyProductsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly data = inject<ShopifyPublishDialogData>(DIALOG_DATA);

  readonly maxImages = 10;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly envLabel = this.data.environment === 'production' ? 'Producción' : 'Desarrollo';

  // ===== Buscador (igual que antes) =====
  readonly canSearch = !this.data.product;
  readonly picked = signal<ProductSearchOption | null>(null);
  readonly searchProducts = (term: string) => this.api.search(this.data.environment, term);
  readonly productLabel = (p: ProductSearchOption) => p.name;
  readonly productSub = (p: ProductSearchOption) =>
    [p.sku, p.productTypeName, p.colorName, p.qualityName].filter(Boolean).join(' · ');
  readonly productModels = (p: ProductSearchOption) =>
    p.models.map(m => (m.brand ? `${m.brand} · ${m.name}` : m.name));
  readonly productImage = (p: ProductSearchOption) => p.imageUrl;

  private readonly statusText: Record<SearchPublishStatus, string> = {
    NOT_PUBLISHED: 'Sin publicar', DRAFT: 'Borrador', UNPUBLISHED: 'Dado de baja', INCOMPLETE: 'Incompleto',
  };
  statusLabel(s: SearchPublishStatus) { return this.statusText[s]; }

  readonly product = computed<ShopifyProductItem | null>(() => {
    if (this.data.product) return this.data.product;
    const p = this.picked();
    if (!p) return null;
    return {
      id: p.productId, sku: p.sku, name: p.name, basePrice: p.basePrice, published: false,
      publishStatus: p.publishStatus, shopifyProductId: null, lastSyncedAt: null,
    };
  });

  // ===== Formulario =====
  readonly prefill = signal<PublishFormResponse | null>(null);
  readonly loadingForm = signal(false);

  readonly form = new FormGroup({
    title: new FormControl('', { nonNullable: true }),
    descriptionHtml: new FormControl('', { nonNullable: true }),
    vendor: new FormControl('', { nonNullable: true }),
    productType: new FormControl('', { nonNullable: true }),
    handle: new FormControl('', { nonNullable: true }),
    status: new FormControl<ShopifyListingStatus>('ACTIVE', { nonNullable: true }),
    locationId: new FormControl('', { nonNullable: true }),
    price: new FormControl('', { nonNullable: true }),
    compareAtPrice: new FormControl('', { nonNullable: true }),
    cost: new FormControl('', { nonNullable: true }),
    barcode: new FormControl('', { nonNullable: true }),
    taxable: new FormControl(true, { nonNullable: true }),
    tracked: new FormControl(true, { nonNullable: true }),
    inventoryPolicy: new FormControl<InventoryPolicy>('DENY', { nonNullable: true }),
    quantity: new FormControl<number | null>(0),
    weightValue: new FormControl('', { nonNullable: true }),
    weightUnit: new FormControl<WeightUnit>('GRAMS', { nonNullable: true }),
    requiresShipping: new FormControl(true, { nonNullable: true }),
  });

  // Listas con selección múltiple
  readonly tags = signal<string[]>([]);
  readonly publicationIds = signal<Set<string>>(new Set());
  readonly collectionIds = signal<Set<string>>(new Set());

  readonly gallery = signal<GalleryItem[]>([]);
  readonly totalImages = computed(() => this.gallery().length);

  /** Imágenes del ERP que no están (o ya se quitaron) en la galería actual */
  readonly erpAvailable = computed(() => {
    const inGallery = new Set(this.gallery().map(g => g.erpImageId).filter(Boolean));
    return (this.prefill()?.erp.images ?? []).filter(i => !inGallery.has(i.id));
  });

  readonly isUpdate = computed(() => {
    const p = this.prefill();
    return p ? p.published !== null : (this.product()?.publishStatus ?? 'NOT_PUBLISHED') !== 'NOT_PUBLISHED';
  });
  readonly inactive = computed(() => this.prefill()?.product.active === false);

  constructor() {
    this.destroyRef.onDestroy(() => this.clearGallery());

    // Al tener producto (recibido o elegido) se carga el prefill
    toObservable(computed(() => this.product()?.id ?? null))
      .pipe(
        tap(() => { this.prefill.set(null); this.clearGallery(); this.error.set(null); }),
        switchMap(id => {
          if (!id) return EMPTY;
          this.loadingForm.set(true);
          return this.api.publishForm(id, this.data.environment).pipe(
            catchError(err => {
              this.loadingForm.set(false);
              this.error.set(this.message(err, 'No se pudo cargar el formulario de publicación.'));
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(r => { this.applyPrefill(r); this.loadingForm.set(false); });
  }

  private applyPrefill(r: PublishFormResponse) {
    const f = r.form;
    this.form.reset({
      title: f.title,
      descriptionHtml: f.descriptionHtml ?? '',
      vendor: f.vendor,
      productType: f.productType,
      handle: f.handle ?? '',
      status: f.status,
      locationId: f.locationId,
      price: f.price,
      compareAtPrice: f.compareAtPrice ?? '',
      cost: f.cost ?? '',
      barcode: f.barcode ?? '',
      taxable: f.taxable,
      tracked: f.tracked,
      inventoryPolicy: f.inventoryPolicy,
      quantity: Math.min(f.quantity, r.erp.stock),
      weightValue: f.weight ? String(f.weight.value) : '',
      weightUnit: f.weight?.unit ?? 'GRAMS',
      requiresShipping: f.requiresShipping,
    });
    this.tags.set([...f.tags]);
    this.publicationIds.set(new Set(f.publicationIds));
    this.collectionIds.set(new Set(f.collectionIds));
    this.clearGallery();
    this.gallery.set(
      r.gallery.map((g: GalleryEntry) => ({
        key: crypto.randomUUID(),
        url: g.url,
        erpImageId: g.erpImageId,
        ref: g.ref,
      })),
    );
    this.prefill.set(r);
  }

  // ===== Etiquetas, canales, colecciones =====
  addTag(input: HTMLInputElement) {
    const t = input.value.replace(/,/g, '').trim();
    input.value = '';
    if (!t || t.length > 255 || this.tags().includes(t) || this.tags().length >= 250) return;
    this.tags.update(l => [...l, t]);
  }
  removeTag(i: number) { this.tags.update(l => l.filter((_, x) => x !== i)); }

  toggle(sig: typeof this.publicationIds, id: string) {
    sig.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  // ===== Galería =====
  private clearGallery() {
    this.gallery().forEach(g => g.file && g.url && URL.revokeObjectURL(g.url));
    this.gallery.set([]);
  }

  onFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []).filter(f => f.type.startsWith('image/'));
    input.value = '';
    if (!picked.length) return;

    const valid = picked.filter(f => f.size <= MAX_FILE_BYTES);
    const tooBig = picked.length - valid.length;
    const room = Math.max(0, this.maxImages - this.gallery().length);

    this.gallery.update(l => [
      ...l,
      ...valid.slice(0, room).map(file => ({
        key: crypto.randomUUID(), url: URL.createObjectURL(file), erpImageId: null, file,
      })),
    ]);

    this.error.set(
      tooBig ? `${tooBig} imagen(es) superan los 5 MB.`
        : valid.length > room ? `Máximo ${this.maxImages} imágenes en total.` : null,
    );
  }

  addErpImage(img: { id: string; url: string | null }) {
    if (this.gallery().length >= this.maxImages) return;
    this.gallery.update(l => [
      ...l,
      { key: crypto.randomUUID(), url: img.url, erpImageId: img.id, ref: erpRef(img.id) },
    ]);
  }

  removeImage(i: number) {
    const item = this.gallery()[i];
    if (item?.file && item.url) URL.revokeObjectURL(item.url);
    this.gallery.update(l => l.filter((_, x) => x !== i));
    this.error.set(null);
  }

  moveImage(i: number, dir: -1 | 1) {
    const j = i + dir;
    this.gallery.update(l => {
      if (j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  /** Recarga el formulario (p. ej. si una imagen ya no existe en Shopify) */
  reloadForm() {
    const id = this.product()?.id;
    if (!id || this.loadingForm()) return;
    this.loadingForm.set(true);
    this.error.set(null);
    this.api.publishForm(id, this.data.environment).subscribe({
      next: r => { this.applyPrefill(r); this.loadingForm.set(false); },
      error: e => { this.loadingForm.set(false); this.error.set(this.message(e, 'No se pudo recargar el formulario.')); },
    });
  }

  sizeLabel(file: File) {
    const kb = file.size / 1024;
    return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
  }

  // ===== Validación y envío =====
  private validate(): string | null {
    const v = this.form.getRawValue();
    const stock = this.prefill()!.erp.stock;
    const title = v.title.trim();
    const handle = v.handle.trim();
    const price = v.price.trim();
    const compare = v.compareAtPrice.trim();
    const cost = v.cost.trim();

    if (!title || title.length > 255) return 'El título es obligatorio (máx. 255 caracteres).';
    if (v.descriptionHtml.length > 50000) return 'La descripción es demasiado larga.';
    if (handle && !HANDLE_RE.test(handle)) return 'El handle solo admite minúsculas, números y guiones.';
    if (!PRICE_RE.test(price)) return 'El precio debe tener el formato 25.00 (máx. 2 decimales).';
    if (compare && !PRICE_RE.test(compare)) return 'El precio de comparación no es válido.';
    if (compare && Number(compare) <= Number(price)) return 'El precio de comparación debe ser mayor al precio de venta.';
    if (cost && !PRICE_RE.test(cost)) return 'El costo no es válido.';
    if (v.barcode.length > 100) return 'El código de barras admite máximo 100 caracteres.';
    if (!v.locationId) return 'Elige una ubicación de inventario.';
    if (v.tracked) {
      const q = v.quantity;
      if (q === null || !Number.isInteger(q) || q < 0) return 'La cantidad debe ser un entero mayor o igual a 0.';
      if (q > stock) return `La cantidad no puede superar el stock del sistema (${stock}).`;
    }
    if (v.weightValue.trim() && !(Number(v.weightValue) >= 0)) return 'El peso debe ser mayor o igual a 0.';
    if (this.totalImages() > this.maxImages) return `Máximo ${this.maxImages} imágenes en total.`;
    return null;
  }

  private buildPayload(): { payload: PublishPayload; files: File[] } {
    const v = this.form.getRawValue();
    const desc = v.descriptionHtml.trim();
    const handle = v.handle.trim();
    const weight = v.weightValue.trim();

    const files: File[] = [];
    const images = this.gallery().map((g): ImageRef | UploadRef =>
      g.file ? (files.push(g.file), { kind: 'upload', fileIndex: files.length - 1 }) : g.ref!,
    );

    const payload: PublishPayload = {
      environment: this.data.environment,
      title: v.title.trim(),
      ...(desc ? { descriptionHtml: desc } : {}),
      ...(v.vendor.trim() ? { vendor: v.vendor.trim() } : {}),
      ...(v.productType.trim() ? { productType: v.productType.trim() } : {}),
      tags: this.tags(),
      ...(handle ? { handle } : {}),
      status: v.status,
      publicationIds: v.status === 'ARCHIVED' ? [] : [...this.publicationIds()],
      locationId: v.locationId,
      price: v.price.trim(),
      compareAtPrice: v.compareAtPrice.trim() || null,
      cost: v.cost.trim() || null,
      taxable: v.taxable,
      barcode: v.barcode.trim() || null,
      tracked: v.tracked,
      inventoryPolicy: v.inventoryPolicy,
      quantity: v.tracked ? (v.quantity ?? 0) : 0,
      weight: weight ? { value: Number(weight), unit: v.weightUnit } : null,
      requiresShipping: v.requiresShipping,
      collectionIds: [...this.collectionIds()],
      images,
    };
    return { payload, files };
  }

  save() {
    const p = this.product();
    if (!p || !this.prefill() || this.saving() || this.inactive()) return;

    const err = this.validate();
    this.error.set(err);
    if (err) return;

    this.saving.set(true);
    const { payload, files } = this.buildPayload();
    this.api.publish(p.id, payload, files).subscribe({
      next: res => this.dialogRef.close(res),
      error: e => {
        this.error.set(this.message(e, 'No se pudo publicar el producto.'));
        this.saving.set(false);
      },
    });
  }

  close() {
    if (this.saving()) return;
    this.dialogRef.close(undefined);
  }

  private message(err: any, fallback: string) {
    if (err?.status === 0 || err?.status === 504) return 'Shopify tardó demasiado en responder. Revisa el estado del producto antes de reintentar.';
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}