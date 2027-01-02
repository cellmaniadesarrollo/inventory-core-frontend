import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectorRef, Component, computed, inject, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, catchError, concatMap, from, map, of, switchMap, toArray } from 'rxjs';
import { Autocomplete } from '../../../../shared/components/autocomplete/autocomplete';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { SupplierFormDialog } from '../../../suppliers/components/supplier-form-dialog/supplier-form-dialog';
import { Supplier } from '../../../suppliers/types/supplier.types';
import { ReceiptsService } from '../../services/receipts.service';
import {
  MAX_RECEIPT_DOCUMENTS,
  CreateReceiptRequest, ProductOption, Receipt, ReceiptNewDataResponse, SupplierOption, PaymentMethod,
  AccessKeyPreview, AccessKeyLine, AccessKeyLineSuggestion, CreateReceiptLine,
} from '../../types/receipt.types';
import { CreateProductResponse } from '../../../products/types/product.types';
import { ProductFormDialog } from '../../../products/components/product-form-dialog/product-form-dialog';
import { AccessKeyDialog } from '../access-key-dialog/access-key-dialog';
import { PRINTERS, PrinterType } from '../../../../shared/types/label.types';
import { PrintJobsStore } from '../../../../shared/services/print-jobs.service';
import { ShopifyProductsService } from '../../../shopify/services/shopify-products.service';
import { ShopifyProductStatus } from '../../../shopify/types/shopify.types';
import { ConfirmDialog, ConfirmDialogData } from '../confirm-dialog/confirm-dialog';
import { SalesOrdersService } from '../../../sales-orders/services/sales-orders.service';
import { IncomingSpare, IncomingSparesService } from '../../services/incoming-spares.service';

type UnitGroup = FormArray<FormControl<string>>; // un equipo = 1 a 4 seriales

const newUnit = (): UnitGroup => new FormArray([new FormControl('', { nonNullable: true })]);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const newLine = () =>
  new FormGroup({
    affectsInventory: new FormControl(true, { nonNullable: true }),
    description: new FormControl('', { nonNullable: true }),
    product: new FormControl<ProductOption | null>(null),
    quantity: new FormControl<number | null>(1),
    unitCost: new FormControl<number | null>(null),
    discount: new FormControl(0, { nonNullable: true }),
    purchaseTaxCode: new FormControl('', { nonNullable: true }),
    purchaseTaxRate: new FormControl<number | null>(null),
    salePrice: new FormControl<number | null>(null),
    warrantyDays: new FormControl(0, { nonNullable: true }),
    installationPrice: new FormControl<number | null>(null),
    publishToShopify: new FormControl(false, { nonNullable: true }),
    hasTax: new FormControl(false, { nonNullable: true }),
    priceIncludesTax: new FormControl(false, { nonNullable: true }),
    billableInSales: new FormControl(true, { nonNullable: true }),
    billableInRepairOrders: new FormControl(false, { nonNullable: true }),
    units: new FormArray<UnitGroup>([]),
    images: new FormControl<File[]>([], { nonNullable: true }),
    source: new FormControl<AccessKeyLine | null>(null),
    printLabels: new FormControl(false, { nonNullable: true }),
    printCant: new FormControl<number | null>(null),
    isSplit: new FormControl(false, { nonNullable: true }), // lote adicional de una línea de factura
  });

const newPayment = () =>
  new FormGroup({
    amount: new FormControl<number | null>(null),
    paidAt: new FormControl(today(), { nonNullable: true }),
    method: new FormControl<PaymentMethod | ''>('', { nonNullable: true }),
    reference: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
    proof: new FormControl<File[]>([], { nonNullable: true }), // máx. 1 archivo
  });

type LineGroup = ReturnType<typeof newLine>;
type PaymentGroup = ReturnType<typeof newPayment>;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

@Component({
  imports: [ReactiveFormsModule, DecimalPipe, Autocomplete, ImageUpload],
  selector: 'app-receipt-form-dialog',
  styleUrl: './receipt-form-dialog.css',
  templateUrl: './receipt-form-dialog.html',
})
export class ReceiptFormDialog {
  private readonly dialogRef = inject(DialogRef<Receipt>);
  private readonly dialog = inject(Dialog);
  private readonly api = inject(ReceiptsService);
  private readonly shopify = inject(ShopifyProductsService);
  private readonly printJobs = inject(PrintJobsStore);

  private readonly cdr = inject(ChangeDetectorRef);
  /** Se genera al abrir: si el guardado se reintenta, el backend lo trata como el mismo ingreso */
  private readonly clientRequestId = crypto.randomUUID();

  readonly options = signal<ReceiptNewDataResponse | null>(null);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly submitted = signal(false);
  // junto a las demás señales
  readonly accessKeyData = signal<AccessKeyPreview | null>(null);
  // Documentos (factura, proforma...): hasta MAX_RECEIPT_DOCUMENTS archivos, imagen o PDF
  readonly documentFiles = signal<File[]>([]);
  readonly maxDocs = MAX_RECEIPT_DOCUMENTS;
  readonly docAccept = 'image/jpeg,image/png,image/webp,application/pdf';
  readonly proofAccept = 'image/jpeg,image/png,image/webp,application/pdf';

  readonly printers = PRINTERS;
  readonly printer = signal<PrinterType>('ZEBRA');

  readonly shopifyStatuses = signal<Map<string, ShopifyProductStatus>>(new Map());

  private readonly statusRequested = new Set<string>();
  private statusQueue = new Set<string>();
  private flushScheduled = false;

  readonly form = new FormGroup({
    supplier: new FormControl<SupplierOption | null>(null),
    documentTypeId: new FormControl('', { nonNullable: true }),
    documentNumber: new FormControl('', { nonNullable: true }),
    issueDate: new FormControl(today(), { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    lines: new FormArray<LineGroup>([]),
    payments: new FormArray<PaymentGroup>([]),
  });

  get lines() { return this.form.controls.lines; }
  get payments() { return this.form.controls.payments; }

  // ===== Funciones para los buscadores =====
  readonly searchSuppliers = (term: string): Observable<SupplierOption[]> =>
    this.api.searchSuppliers(term);

  readonly searchProducts = (term: string): Observable<ProductOption[]> =>
    this.api.searchProducts(term).pipe(map(r => r.items));

  readonly supplierLabel = (s: SupplierOption) => s.businessName;
  readonly supplierSub = (s: SupplierOption) =>
    `${s.identificationNumber} · #${s.code}${s.tradeName ? ' · ' + s.tradeName : ''}`;

  readonly productLabel = (p: ProductOption) => p.name;
  readonly productSub = (p: ProductOption) =>
    [p.sku, p.quality, ...p.models.slice(0, 3).map(m => `${m.brand} ${m.name}`)]
      .filter(Boolean)
      .join(' · ');

  // ===== Pedidos de venta (orders) =====
  private readonly salesOrders = inject(SalesOrdersService);
  readonly pendingOrders = signal<
    { orderId: string; lineId: string; number: number; customerName: string; description: string; quantity: number }[]
  >([]);
  readonly orderLinks = signal<Record<string, LineGroup>>({});

  // ===== Repuestos solicitados (aparte de los pedidos) =====
  private readonly incoming = inject(IncomingSparesService);
  readonly pendingSpares = signal<IncomingSpare[]>([]);
  readonly spareLinks = signal<Record<number, LineGroup>>({});

  readonly createdReceipt = signal<Receipt | null>(null);
  private readonly hueSeed = Math.random() * 360;
  private hueCount = 0;
  private readonly hues = new WeakMap<LineGroup, number>();

  lineHue(line: LineGroup): number {
    let h = this.hues.get(line);
    if (h === undefined) {
      // 137.5° (ángulo áureo) separa bien los colores consecutivos
      h = Math.round((this.hueSeed + this.hueCount++ * 137.5) % 360);
      this.hues.set(line, h);
    }
    return h;
  }
  constructor() {
    this.api.getNewData().subscribe({
      next: d => {
        this.options.set(d);
        // Preseleccionar fecha de emisión si viene en defaults
        if (d.defaults?.issueDate) {
          this.form.controls.issueDate.setValue(d.defaults.issueDate);
        }
      },
      error: err => this.error.set(this.message(err, 'No se pudieron cargar los datos iniciales')),
    });

    this.salesOrders.list().subscribe({
      next: (r) =>
        this.pendingOrders.set(
          r.items.flatMap((o) =>
            (o.pendingLines ?? []).map((l: any) => ({
              ...l, orderId: o.id, number: o.number, customerName: o.customerName,
            })),
          ),
        ),
      error: () => this.error.set('No se pudieron cargar los pedidos pendientes'),
    });

    this.incoming.pending().subscribe({
      next: (items) => this.pendingSpares.set(items),
      error: () => this.error.set('No se pudieron cargar los repuestos pendientes'),
    });
  }

  // ===== Estado en Shopify =====
  private ensureShopifyStatus(id: string) {
    if (this.statusRequested.has(id)) return;
    this.statusRequested.add(id);
    this.statusQueue.add(id);

    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      const ids = [...this.statusQueue];
      this.statusQueue = new Set();
      for (let i = 0; i < ids.length; i += 200) this.fetchStatuses(ids.slice(i, i + 200));
    });
  }

  private fetchStatuses(ids: string[]) {
    this.shopify.statuses(ids).subscribe({
      next: list => {
        this.shopifyStatuses.update(m => {
          const next = new Map(m);
          list.forEach(s => next.set(s.productId, s));
          return next;
        });
        // Si ya está en Shopify, la marca queda en false
        for (const line of this.lines.controls) {
          const pid = line.controls.product.value?.id;
          if (pid && !this.canPublishShopify(pid)) line.controls.publishToShopify.setValue(false);
        }
      },
      error: () => ids.forEach(id => this.statusRequested.delete(id)), // permite reintentar
    });
  }

  /** true solo si el estado ya llegó y el producto no está en Shopify */
  canPublishShopify(id: string): boolean {
    const s = this.shopifyStatuses().get(id);
    if (!s) return false; // sin estado aún: no se ofrece, evita publicar por error
    const inShopify =
      s.publishStatus === 'PUBLISHED' || s.publishStatus === 'DRAFT' || s.requestState === 'PENDING';
    return !inShopify;
  }

  /** Texto cuando ya está en Shopify; null si aún no hay estado o puede publicarse */
  shopifyLabel(id: string): string | null {
    const s = this.shopifyStatuses().get(id);
    if (!s || this.canPublishShopify(id)) return null;
    if (s.requestState === 'PENDING') return 'publicándose';
    return s.publishStatus === 'DRAFT' ? 'borrador' : 'publicado';
  }

  setPrinter(v: string) { this.printer.set(v as PrinterType); }

  /** Marca la línea y precarga la cantidad de etiquetas con la de la línea */
  toggleLabel(line: LineGroup, checked: boolean) {
    const c = line.controls;
    c.printLabels.setValue(checked);
    if (checked && !c.printCant.value) {
      c.printCant.setValue(c.quantity.value && c.quantity.value >= 1 ? c.quantity.value : 1);
    }
  }

  /** Líneas con inventario y producto marcadas para imprimir */
  private labeledLines(): { index: number; line: LineGroup }[] {
    return this.lines.controls
      .map((line, index) => ({ index, line }))
      .filter(({ line }) =>
        line.controls.printLabels.value && line.controls.affectsInventory.value && !!line.controls.product.value);
  }

  labelCount() { return this.labeledLines().length; }

  // ===== Crear proveedor / producto desde el buscador =====
  createSupplier() {
    this.dialog
      .open<Supplier>(SupplierFormDialog, { width: '40rem', maxWidth: '95vw', autoFocus: 'first-tabbable', disableClose: true })
      .closed.subscribe(s => { if (s) this.form.controls.supplier.setValue(s); });
  }

  createProduct() {
    this.dialog
      .open<CreateProductResponse>(ProductFormDialog, {
        width: '48rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
        disableClose: true,
      })
      .closed.subscribe(created => {
        if (!created) return;
        if (created.option) this.addProduct(created.option);
        else this.error.set('Producto creado, pero no se pudo agregar. Búscalo en el buscador.');
      });
  }

  // ===== Confirmaciones =====
  private askConfirm(data: ConfirmDialogData, accept: () => void) {
    this.dialog
      .open<boolean, ConfirmDialogData>(ConfirmDialog, {
        data,
        width: '28rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .closed.subscribe(ok => {
        if (ok) {
          accept();
          this.cdr.markForCheck(); // repinta tras modificar el FormArray
        }
      });
  }

  /** Si el producto ya está en otra línea, avisa antes de continuar */
  private confirmRepeated(p: ProductOption, accept: () => void, current?: LineGroup) {
    const found = this.lines.controls.flatMap((l, i) =>
      l !== current && l.controls.product.value?.id === p.id ? [i + 1] : []
    );
    if (!found.length) return accept();

    this.askConfirm(
      {
        title: 'Producto repetido',
        message: `"${p.name}" ya está en este ingreso (línea ${found.join(', ')}). Si continúas, se creará como un nuevo lote.`,
        confirmText: 'Crear nuevo lote',
      },
      accept
    );
  }

  private zeroCostLines(): string[] {
    return this.lines.getRawValue().flatMap((l, i) =>
      l.affectsInventory && l.product && l.unitCost === 0
        ? [`Línea ${i + 1}: ${l.product.name}`]
        : []
    );
  }

  // ===== Líneas =====
  removeLine(i: number) {
    this.lines.removeAt(i);
  }

  isSerial(line: LineGroup) {
    return line.controls.product.value?.trackingMode === 'SERIAL';
  }

  /** Se llama al elegir un producto en el buscador */
  /** Cada selección crea una línea nueva = un lote nuevo */
  addProduct(p: ProductOption) {
    this.confirmRepeated(p, () => {
      const line = newLine();
      this.applyProduct(line, p);
      this.lines.insert(0, line);
      this.error.set(null);
    });
  }

  private applyProduct(line: LineGroup, p: ProductOption) {
    const c = line.controls;
    const last = p.lastReceipt;
    const d = p.defaults;

    c.product.setValue(p);
    c.salePrice.setValue(Number(last?.salePrice ?? d.salePrice));
    c.warrantyDays.setValue(last?.warrantyDays ?? d.warrantyDays);

    // Si el producto ya está en otra línea, hereda su precio de instalación
    const sibling = this.lines.controls.find(l => l !== line && l.controls.product.value?.id === p.id);
    c.installationPrice.setValue(
      sibling ? sibling.controls.installationPrice.value
        : p.installationPrice != null ? Number(p.installationPrice) : null
    );

    c.publishToShopify.setValue(false);
    this.ensureShopifyStatus(p.id);
    c.hasTax.setValue(d.hasTax);
    c.priceIncludesTax.setValue(d.priceIncludesTax);
    c.billableInSales.setValue(last?.billableInSales ?? d.billableInSales);
    c.billableInRepairOrders.setValue(last?.billableInRepairOrders ?? d.billableInRepairOrders);

    if (last) {
      c.unitCost.setValue(Number(last.documentUnitCost));
      c.purchaseTaxCode.setValue(last.purchaseTaxCode ?? '');
      c.purchaseTaxRate.setValue(last.purchaseTaxRate !== null ? Number(last.purchaseTaxRate) : null);
    }

    if (p.trackingMode === 'SERIAL') {
      c.units.push(newUnit());
      c.quantity.setValue(1);
    }
  }

  private syncQty(line: LineGroup) {
    line.controls.quantity.setValue(line.controls.units.length);
  }

  addUnit(line: LineGroup) {
    line.controls.units.push(newUnit());
    this.syncQty(line);
  }

  removeUnit(line: LineGroup, i: number) {
    if (line.controls.units.length <= 1) return;
    line.controls.units.removeAt(i);
    this.syncQty(line);
  }

  addSerial(unit: UnitGroup) {
    if (unit.length < 4) unit.push(new FormControl('', { nonNullable: true }));
  }

  removeSerial(unit: UnitGroup, i: number) {
    if (unit.length > 1) unit.removeAt(i);
  }

  // ===== Pagos =====
  addPayment() {
    if (this.payments.length >= 50) return;
    this.payments.push(newPayment());
  }

  removePayment(i: number) {
    this.payments.removeAt(i);
  }

  paymentsTotal(): number {
    return round2(
      this.payments.controls.reduce((sum, p) => sum + (Number(p.controls.amount.value) || 0), 0)
    );
  }

  /** true si los pagos superan el total (comparación en centavos) */
  paymentsExceed(): boolean {
    return Math.round(this.paymentsTotal() * 100) > Math.round(this.totals().total * 100);
  }

  // ===== Totales =====
  lineSubtotal(line: LineGroup) {
    const v = line.getRawValue();
    return round2(Math.max((v.quantity || 0) * (v.unitCost || 0) - (v.discount || 0), 0));
  }

  totals() {
    let subtotal = 0;
    const baseByRate = new Map<number, number>();

    for (const line of this.lines.controls) {
      const s = this.lineSubtotal(line); // ya redondeado a 2 decimales
      const rate = line.getRawValue().purchaseTaxRate || 0;
      subtotal += s;
      baseByRate.set(rate, (baseByRate.get(rate) ?? 0) + s);
    }

    // IVA = base acumulada por tarifa × tarifa, redondeado una sola vez
    let tax = 0;
    for (const [rate, base] of baseByRate) {
      tax += round2((base * rate) / 100);
    }

    subtotal = round2(subtotal);
    tax = round2(tax);
    return { subtotal, tax, total: round2(subtotal + tax) };
  }

  // ===== Guardado =====
  submit() {
    if (this.saving()) return;
    this.submitted.set(true);
    const err = this.validate() ?? this.validateOrderLinks() ?? this.validateSpareLinks();
    this.error.set(err);
    if (err) return;

    const zero = this.zeroCostLines();
    if (!zero.length) return this.save();

    this.askConfirm(
      {
        title: 'Productos con valor de compra en 0',
        message: 'Revisa estas líneas y confirma que el costo 0 es correcto.',
        items: zero,
        confirmText: 'Registrar con costo 0',
        cancelText: 'Revisar',
      },
      () => this.save()
    );
  }

  private save() {
    this.saving.set(true);

    const proofFiles = this.payments.controls.map(p => p.controls.proof.value[0] ?? null);

    this.api
      .create(this.buildRequest(), {
        documents: this.documentFiles(),
        lineImages: this.lines.controls.map(l => l.controls.images.value),
        proofs: proofFiles,
      })
      .subscribe({
        next: r => {
          if (this.labeledLines().length) this.printJobs.refresh();
          this.createdReceipt.set(r);
          this.dialogRef.disableClose = true;

          const chosen =
            this.pendingOrders().some(p => this.linkedLine(p.lineId)) ||
            this.pendingSpares().some(s => this.linkedSpareLine(s.partRequestId));
          const nothingPending = !this.pendingOrders().length && !this.pendingSpares().length;
          if (chosen || nothingPending || !this.productLines().length) return this.finish();

          this.saving.set(false); // muestra el paso para vincular
        },
        error: e => {
          this.saving.set(false);
          this.error.set(this.message(e, 'No se pudo registrar el ingreso'));
        },
      });
  }

  /** Vincula los pedidos y repuestos elegidos, y cierra */
  finish() {
    const err = this.validateOrderLinks() ?? this.validateSpareLinks();
    this.error.set(err);
    if (err) return this.saving.set(false);

    this.saving.set(true);
    this.linkOrders()
      .pipe(concatMap(orders => this.linkSpares().pipe(map(spares => [...orders, ...spares]))))
      .subscribe(failed => {
        const close = () => this.dialogRef.close(this.createdReceipt()!);
        if (!failed.length) return close();

        this.dialog
          .open<boolean, ConfirmDialogData>(ConfirmDialog, {
            data: {
              title: 'Ingreso guardado',
              message: 'Esto no se vinculó. Los pedidos se vinculan desde su detalle y los repuestos con el botón "Pedido" del ingreso.',
              items: failed,
              confirmText: 'Entendido',
            },
            width: '28rem',
            maxWidth: '95vw',
          })
          .closed.subscribe(close);
      });
  }

  cancel() { this.dialogRef.close(this.createdReceipt() ?? undefined); }

  private validate(): string | null {
    const v = this.form.getRawValue();
    if (!v.supplier) return 'Selecciona un proveedor';
    if (!v.documentTypeId) return 'Selecciona el tipo de documento';
    if (!v.issueDate) return 'Ingresa la fecha de emisión';
    if (v.documentNumber.length > 50) return 'El número de documento admite máximo 50 caracteres';
    if (v.notes.length > 2000) return 'Las notas admiten máximo 2000 caracteres';
    if (this.documentFiles().length > MAX_RECEIPT_DOCUMENTS) return `Máximo ${MAX_RECEIPT_DOCUMENTS} documentos por ingreso`;
    if (!v.lines.length) return 'Agrega al menos un producto';

    const seen = new Set<string>();
    const codeTarget = new Map<string, string>();
    const installByProduct = new Map<string, number | null>();

    for (const [i, l] of v.lines.entries()) {
      const n = `Línea ${i + 1}: `;

      if (l.affectsInventory) {
        if (!l.product) return n + 'selecciona un producto';
      } else if (!l.description.trim()) {
        return n + 'ingresa la descripción';
      }

      // Un mismo código del proveedor no puede apuntar a destinos distintos
      const code = l.source?.supplierCode;
      if (code) {
        const target = l.affectsInventory ? l.product!.id : 'NON_INVENTORY';
        const prev = codeTarget.get(code);
        if (prev !== undefined && prev !== target) {
          return n + `el código ${code} apunta a destinos distintos dentro del ingreso`;
        }
        codeTarget.set(code, target);
      }

      if (l.affectsInventory && l.product!.trackingMode === 'SERIAL') {
        if (!l.units.length) return n + 'agrega al menos un equipo';
        for (const unit of l.units) {
          for (const raw of unit) {
            const s = raw.trim().toUpperCase();
            if (!s) return n + 'hay un IMEI/serial vacío';
            if (seen.has(s)) return `${n}el IMEI/serial ${raw.trim()} está repetido`;
            seen.add(s);
          }
        }
      } else if (l.quantity === null || !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 100000) {
        return n + 'la cantidad debe ser un entero entre 1 y 100000';
      }

      if (l.unitCost === null || l.unitCost < 0 || l.unitCost > 1000000) return n + 'costo unitario no válido';
      if ((l.discount ?? 0) < 0 || (l.discount ?? 0) > (l.quantity ?? 0) * l.unitCost) return n + 'descuento no válido';
      if (l.purchaseTaxCode.length > 10) return n + 'el código de impuesto admite máximo 10 caracteres';
      if (l.purchaseTaxRate !== null && (l.purchaseTaxRate < 0 || l.purchaseTaxRate > 100)) return n + 'el IVA debe estar entre 0 y 100';

      if (l.affectsInventory) {
        if (l.salePrice === null || l.salePrice < 0) return n + 'precio de venta no válido';
        if (!Number.isInteger(l.warrantyDays) || l.warrantyDays < 0) return n + 'la garantía debe ser un entero mayor o igual a 0';

        if (l.installationPrice !== null && (!Number.isFinite(l.installationPrice) || l.installationPrice < 0)) {
          return n + 'el precio de instalación debe ser mayor o igual a 0';
        }
        // El mismo producto en varias líneas debe llevar el mismo precio de instalación
        const inst = l.installationPrice === null ? null : Math.round(l.installationPrice * 100) / 100;
        const pid = l.product!.id;
        if (installByProduct.has(pid) && installByProduct.get(pid) !== inst) {
          return n + `el producto ${l.product!.name} tiene precios de instalación distintos en el ingreso`;
        }

        installByProduct.set(pid, inst);
      }
    }

    // Pagos
    if (v.payments.length > 50) return 'Un ingreso admite hasta 50 pagos iniciales';

    const invoiceTotal = this.totals().total;
    let paidSum = 0;

    for (const [i, p] of v.payments.entries()) {
      const n = `Pago ${i + 1}: `;
      if (p.amount === null || !Number.isFinite(p.amount) || p.amount <= 0) {
        return n + 'el monto debe ser mayor a 0';
      }
      // hasta 2 decimales
      if (Math.abs(p.amount * 100 - Math.round(p.amount * 100)) > 1e-6) {
        return n + 'el monto admite hasta 2 decimales';
      }
      if (!p.paidAt) return n + 'ingresa la fecha de pago';
      if (p.paidAt > today()) return n + 'la fecha de pago no puede ser futura';
      if (!p.method) return n + 'selecciona el método de pago';
      if (p.reference.length > 100) return n + 'la referencia admite máximo 100 caracteres';
      if (p.note.length > 500) return n + 'la nota admite máximo 500 caracteres';

      paidSum += p.amount;
    }

    // Comparación en centavos enteros (igual que el SRI)
    if (Math.round(paidSum * 100) > Math.round(invoiceTotal * 100)) {
      return `Los pagos (${paidSum.toFixed(2)}) superan el total del ingreso (${invoiceTotal.toFixed(2)})`;
    }

    const labeled = this.labeledLines();
    if (labeled.length > 50) return 'Máximo 50 líneas con etiquetas por ingreso';
    for (const { index, line } of labeled) {
      const cant = line.controls.printCant.value;
      if (cant === null || !Number.isInteger(cant) || cant < 1 || cant > 999) {
        return `Línea ${index + 1}: la cantidad de etiquetas debe ser un entero entre 1 y 999`;
      }
    }

    return null;
  }

  private buildRequest(): CreateReceiptRequest {
    const v = this.form.getRawValue();
    const docNumber = v.documentNumber.trim();
    const notes = v.notes.trim();
    const accessKey = this.accessKeyData()?.key.accessKey;

    return {
      clientRequestId: this.clientRequestId,
      supplierId: v.supplier!.id,
      documentTypeId: v.documentTypeId,
      ...(docNumber ? { documentNumber: docNumber } : {}),
      issueDate: v.issueDate,
      ...(notes ? { notes } : {}),
      ...(accessKey ? { accessKey } : {}),
      lines: v.lines.map((l): CreateReceiptLine => {
        const src = l.source;
        const discount = l.discount ?? 0;
        const taxCode = l.purchaseTaxCode.trim();
        const common = {
          unitCost: l.unitCost!,
          ...(discount > 0 ? { discount } : {}),
          ...(taxCode ? { purchaseTaxCode: taxCode } : {}),
          ...(l.purchaseTaxRate !== null ? { purchaseTaxRate: l.purchaseTaxRate } : {}),
          ...(src?.supplierCode ? { supplierCode: src.supplierCode } : {}),
        };
        if (!l.affectsInventory) {
          return {
            affectsInventory: false,
            description: l.description.trim(),
            quantity: l.quantity!,
            ...common,
          };
        }

        const serial = l.product!.trackingMode === 'SERIAL';
        const original = l.product!.installationPrice != null ? Number(l.product!.installationPrice) : null;
        const install = l.installationPrice === null ? null : Math.round(l.installationPrice * 100) / 100;

        return {
          productId: l.product!.id,
          quantity: serial ? l.units.length : l.quantity!,
          salePrice: l.salePrice!,
          warrantyDays: l.warrantyDays,
          hasTax: l.hasTax,
          priceIncludesTax: l.priceIncludesTax,
          billableInSales: l.billableInSales,
          billableInRepairOrders: l.billableInRepairOrders,
          // Solo se envía si cambió: así no se pisa el producto con un valor viejo
          ...(install !== original ? { installationPrice: install } : {}),
          ...(l.publishToShopify && this.canPublishShopify(l.product!.id) ? { publishToShopify: true } : {}),
          ...(serial ? { units: l.units.map(u => ({ serials: u.map(s => s.trim()) })) } : {}),
          ...(src ? { supplierDescription: src.description, ...(l.isSplit ? {} : { supplierQuantity: src.quantity }) } : {}),
          ...common,
        };
      }),
      ...(v.payments.length
        ? {
          payments: v.payments.map(p => {
            const reference = p.reference.trim();
            const note = p.note.trim();
            return {
              amount: p.amount!,
              paidAt: p.paidAt,
              method: p.method as PaymentMethod,
              ...(reference ? { reference } : {}),
              ...(note ? { note } : {}),
            };
          }),
        }
        : {}),
      ...(this.labeledLines().length
        ? {
          labels: {
            printer: this.printer(),
            items: this.labeledLines().map(({ index, line }) => ({
              lineIndex: index,
              cant: line.controls.printCant.value!,
            })),
          },
        }
        : {}),
    };
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }

  // ===== Importar por clave de acceso =====
  readonly invoiceTotal = computed(() => {
    const t = this.accessKeyData()?.documentTotals;
    return t ? Number(t.total) : null;
  });

  /** Diferencia contra la factura; null si no hay factura o cuadra (±0.01) */
  totalsDiff(): number | null {
    const it = this.invoiceTotal();
    if (it === null) return null;
    const d = this.totals().total - it;
    return Math.abs(d) > 0.01 ? d : null;
  }

  readonly reasonLabel = (r: string | null) =>
    ({
      NO_MAPPING: 'Sin relación con un producto',
      NO_CODE: 'La factura no trae código',
      PRODUCT_INACTIVE: 'El producto relacionado está inactivo',
    } as Record<string, string>)[r ?? ''] ?? 'Sin producto';

  openAccessKeyLookup() {
    this.dialog
      .open<AccessKeyPreview>(AccessKeyDialog, {
        width: '36rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .closed.subscribe(p => {
        if (!p) return;
        this.accessKeyData.set(p);
        this.applyAccessKey(p);
      });
  }

  private applyAccessKey(p: AccessKeyPreview) {
    const f = this.form.controls;
    let notice: string | null = null;

    if (p.supplier) f.supplier.setValue(p.supplier);
    f.issueDate.setValue(p.key.issueDate);
    f.documentNumber.setValue(p.key.documentNumber);

    const type = this.matchDocumentType(p.key.documentType);
    if (type) f.documentTypeId.setValue(type.id);
    else notice = `No se encontró el tipo de documento "${p.key.documentType}" en el catálogo. Selecciónalo manualmente.`;

    this.error.set(notice);
    if (!p.lines.length) return;

    const load = () => {
      this.lines.clear();
      for (const line of p.lines) this.lines.push(this.buildImportedLine(line));
    };
    if (!this.lines.length) return load();

    this.askConfirm(
      {
        title: 'Reemplazar productos',
        message: 'Ya hay productos cargados. ¿Reemplazarlos por las líneas de la factura?',
        confirmText: 'Reemplazar',
      },
      load
    );
  }

  private matchDocumentType(label: string) {
    const norm = (s?: string) => (s ?? '').trim().toUpperCase();
    const target = norm(label);
    return this.options()?.documentTypes.find(t => norm(t.code) === target || norm(t.name) === target) ?? null;
  }

  private buildImportedLine(s: AccessKeyLine): LineGroup {
    const line = newLine();
    line.controls.source.setValue(s);
    const { status, product, suggestion } = s.match;
    if (status === 'NON_INVENTORY') {
      this.applyNonInventory(line, s);
    } else if (status === 'MAPPED' && product) {
      this.applyProduct(line, product);
      this.applyInvoiceValues(line, s, suggestion);
    } else {
      this.applyInvoiceValues(line, s, null); // UNMAPPED
    }
    return line;
  }

  private applyNonInventory(line: LineGroup, s: AccessKeyLine) {
    const c = line.controls;
    c.affectsInventory.setValue(false);
    c.product.setValue(null);
    c.units.clear();
    c.description.setValue(s.description);
    c.quantity.setValue(s.quantity);
    c.unitCost.setValue(s.unitPrice);
    c.discount.setValue(s.discount ?? 0);
    c.purchaseTaxCode.setValue(s.tax?.code ?? '');
    c.purchaseTaxRate.setValue(s.tax?.rate ?? null);
  }

  /** Una línea UNMAPPED que en realidad es gasto (transporte, etc.) */
  markNonInventory(line: LineGroup) {
    const src = line.controls.source.value;
    if (src) this.applyNonInventory(line, src);
  }

  /** Línea manual sin inventario */
  addNonInventoryLine() {
    const line = newLine();
    line.controls.affectsInventory.setValue(false);
    this.lines.insert(0, line);
    this.error.set(null);
  }

  /** Asigna producto a una línea UNMAPPED, conservando los valores de la factura */
  assignProduct(line: LineGroup, p: ProductOption) {
    this.confirmRepeated(p, () => {
      const src = line.controls.source.value;
      line.controls.affectsInventory.setValue(true);
      line.controls.units.clear();
      this.applyProduct(line, p);
      if (src) this.applyInvoiceValues(line, src, null);
      this.error.set(null);
    }, line);
  }

  /** Vuelve una línea (gasto o relacionada) al estado "por relacionar", conservando los valores de la factura */
  unassign(line: LineGroup) {
    const src = line.controls.source.value;
    const c = line.controls;
    c.affectsInventory.setValue(true);
    c.product.setValue(null);
    c.units.clear();
    c.images.setValue([]);
    if (src) {
      this.applyInvoiceValues(line, src, null);
    } else {
      c.quantity.setValue(1);
    }
    this.error.set(null);
  }

  /** Cambia el producto relacionado por otro, conservando los valores de la factura */
  reassignProduct(line: LineGroup, p: ProductOption) {
    this.confirmRepeated(p, () => {
      const src = line.controls.source.value;
      line.controls.units.clear();
      this.applyProduct(line, p);
      if (src) this.applyInvoiceValues(line, src, null);
      this.error.set(null);
    }, line);
  }

  /** Marca como gasto una línea ya relacionada */
  markNonInventoryFromMapped(line: LineGroup) {
    const src = line.controls.source.value;
    if (src) {
      this.applyNonInventory(line, src);
    } else {
      const c = line.controls;
      c.affectsInventory.setValue(false);
      c.product.setValue(null);
      c.units.clear();
    }
  }

  /** La factura (y la suggestion, si existe) ganan sobre el último ingreso */
  private applyInvoiceValues(line: LineGroup, s: AccessKeyLine, sg: AccessKeyLineSuggestion | null) {
    const c = line.controls;
    const serial = c.product.value?.trackingMode === 'SERIAL';

    c.discount.setValue(s.discount ?? 0);
    c.purchaseTaxCode.setValue(s.tax?.code ?? '');
    c.purchaseTaxRate.setValue(s.tax?.rate ?? null);
    c.unitCost.setValue(sg ? sg.unitCost : s.unitPrice);

    // Cantidad: suggestion (ya convertida) o la de la factura; null = la escribe el usuario
    const qty = sg ? sg.quantity : s.quantity;

    if (serial) {
      // El XML no trae IMEI: un equipo vacío por unidad
      c.units.clear();
      const n = Math.max(1, Math.round(qty ?? 1));
      for (let i = 0; i < n; i++) c.units.push(newUnit());
      this.syncQty(line);
    } else {
      c.quantity.setValue(qty);
    }
  }

  duplicateLine(i: number) {
    const original = this.lines.at(i);
    const p = original.controls.product.value;
    if (!p) return;

    this.askConfirm(
      {
        title: 'Agregar otro lote',
        message: `Vas a repetir "${p.name}" (línea ${i + 1}). Se creará como un nuevo lote.`,
        confirmText: 'Crear nuevo lote',
      },
      () => this.copyLine(original)
    );
  }

  private copyLine(original: LineGroup) {
    const o = original.controls;
    const copy = newLine();
    const { units, images, printLabels, printCant, quantity, discount, ...same } = original.getRawValue();
    copy.patchValue(same);
    copy.controls.publishToShopify.setValue(false); // evita publicar dos veces
    copy.controls.isSplit.setValue(!!o.source.value);
    if (this.isSerial(original)) copy.controls.units.push(newUnit());

    // Si viene de factura, se mueve 1 unidad para no inflar el total
    if (o.source.value) {
      if (this.isSerial(original)) {
        const last = o.units.length - 1;
        if (last > 0 && o.units.at(last).getRawValue().every(s => !s.trim())) {
          this.removeUnit(original, last);
        }
      } else if ((o.quantity.value ?? 0) > 1) {
        o.quantity.setValue(o.quantity.value! - 1);
      }
    }

    this.lines.insert(this.lines.controls.indexOf(original) + 1, copy);
  }

  /** La instalación es del producto: se replica en todos sus lotes */
  syncInstallation(line: LineGroup) {
    const id = line.controls.product.value?.id;
    if (!id) return;
    for (const other of this.lines.controls) {
      if (other !== line && other.controls.product.value?.id === id) {
        other.controls.installationPrice.setValue(line.controls.installationPrice.value);
      }
    }
  }

  // ===== Pedidos pendientes =====
  productLines(): LineGroup[] {
    return this.lines.controls.filter(
      (l) => l.controls.affectsInventory.value && !!l.controls.product.value,
    );
  }

  private lineQty(line: LineGroup): number {
    return this.isSerial(line) ? line.controls.units.length : line.controls.quantity.value ?? 0;
  }

  linkedLine(orderLineId: string): LineGroup | null {
    const line = this.orderLinks()[orderLineId];
    return line && this.productLines().includes(line) ? line : null;
  }

  setOrderLink(orderLineId: string, index: string) {
    this.orderLinks.update((links) => {
      const next = { ...links };
      if (index === '') delete next[orderLineId];
      else next[orderLineId] = this.lines.at(Number(index));
      return next;
    });
  }

  private validateOrderLinks(): string | null {
    const requested = new Map<string, number>();

    for (const p of this.pendingOrders()) {
      const product = this.linkedLine(p.lineId)?.controls.product.value;
      if (!product) continue;
      const total = (requested.get(product.id) ?? 0) + p.quantity;
      requested.set(product.id, total);

      const received = this.productLines()
        .filter((l) => l.controls.product.value!.id === product.id)
        .reduce((s, l) => s + this.lineQty(l), 0);
      if (total > received) return `Los pedidos elegidos necesitan ${total} de "${product.name}" y solo ingresan ${received}`;
    }
    return null;
  }

  /** Vincula uno por uno, con el lote de la línea elegida, y devuelve los que fallaron */
  private linkOrders(): Observable<string[]> {
    const selected = this.pendingOrders().flatMap((p) => {
      const line = this.linkedLine(p.lineId);
      const product = line?.controls.product.value;
      return line && product ? [{ ...p, product, lineNo: this.lines.controls.indexOf(line) + 1 }] : [];
    });
    if (!selected.length) return of([]);

    // El lote se crea al guardar: se lee del ingreso recién registrado
    return this.api.getOne(this.createdReceipt()!.id).pipe(
      switchMap((receipt) =>
        from(selected).pipe(
          concatMap((p) => {
            const lotId = receipt.lines.find((l) => l.lineNo === p.lineNo && l.product?.id === p.product.id)?.lot?.id;
            if (!lotId) return of(`Pedido ${p.number}: no se encontró el lote`);
            return this.salesOrders.linkProduct(p.orderId, p.lineId, p.product, lotId).pipe(
              map(() => ''),
              catchError((e) => of(`Pedido ${p.number}: ${this.message(e, 'no se pudo vincular')}`)),
            );
          }),
          toArray(),
        ),
      ),
      map((results) => results.filter(Boolean)),
      catchError((e) => of([this.message(e, 'No se pudieron vincular los pedidos')])),
    );
  }
  lotInfo(line: LineGroup): { n: number; total: number } | null {
    const id = line.controls.product.value?.id;
    if (!id) return null;
    const same = this.lines.controls.filter(l => l.controls.product.value?.id === id);
    return same.length > 1 ? { n: same.indexOf(line) + 1, total: same.length } : null;
  }
  // ===== Repuestos pendientes =====
  linkedSpareLine(partRequestId: number): LineGroup | null {
    const line = this.spareLinks()[partRequestId];
    return line && this.productLines().includes(line) ? line : null;
  }

  setSpareLink(partRequestId: number, index: string) {
    this.spareLinks.update((links) => {
      const next = { ...links };
      if (index === '') delete next[partRequestId];
      else next[partRequestId] = this.lines.at(Number(index));
      return next;
    });
  }

  /** Cada línea debe alcanzar para sus repuestos, contando los pedidos que ya usan esa línea */
  private validateSpareLinks(): string | null {
    for (const line of this.productLines()) {
      const spares = this.pendingSpares()
        .filter((s) => this.linkedSpareLine(s.partRequestId) === line)
        .reduce((sum, s) => sum + s.quantity, 0);
      if (!spares) continue;

      const orders = this.pendingOrders()
        .filter((p) => this.linkedLine(p.lineId) === line)
        .reduce((sum, p) => sum + p.quantity, 0);

      if (spares + orders > this.lineQty(line)) {
        return `"${line.controls.product.value!.name}": se necesitan ${spares + orders} y esa línea solo ingresa ${this.lineQty(line)}`;
      }
    }
    return null;
  }

  private linkSpares(): Observable<string[]> {
    const selected = this.pendingSpares().flatMap((s) => {
      const line = this.linkedSpareLine(s.partRequestId);
      return line
        ? [{ ...s, productId: line.controls.product.value!.id, lineNo: this.lines.controls.indexOf(line) + 1 }]
        : [];
    });
    if (!selected.length) return of([]);

    const receiptId = this.createdReceipt()!.id;
    return this.api.getOne(receiptId).pipe(
      switchMap((receipt) =>
        from(selected).pipe(
          concatMap((s) => {
            const lotId = receipt.lines.find((l) => l.lineNo === s.lineNo && l.product?.id === s.productId)?.lot?.id;
            if (!lotId) return of(`Repuesto "${s.description}": no se encontró el lote`);
            return this.incoming.assign(s.partRequestId, receiptId, lotId).pipe(
              map(() => ''),
              catchError((e) => of(`Repuesto "${s.description}": ${this.message(e, 'no se pudo vincular')}`)),
            );
          }),
          toArray(),
        ),
      ),
      map((results) => results.filter(Boolean)),
      catchError((e) => of([this.message(e, 'No se pudieron vincular los repuestos')])),
    );
  }
}