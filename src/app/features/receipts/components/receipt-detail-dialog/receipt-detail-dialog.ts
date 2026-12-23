import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { map, Observable } from 'rxjs';
import * as pdfjsLib from 'pdfjs-dist';

import {
  ImageLightboxDialog,
  LightboxData,
} from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
import {
  LabelPrintDialog,
  LabelPrintDialogData,
} from '../../../../shared/components/label-print-dialog/label-print-dialog';
import {
  PdfPreviewDialog,
  PreviewDialogData,
} from '../../../../shared/components/pdf-preview-dialog/pdf-preview-dialog';
import { Autocomplete } from '../../../../shared/components/autocomplete/autocomplete';
import { PrinterType } from '../../../../shared/types/label.types';

import { ReceiptsService } from '../../services/receipts.service';
import {
  MAX_RECEIPT_DOCUMENTS,
  DocumentTypeOption,
  PaymentMethod,
  PaymentStatus,
  ProductOption,
  ReceiptDetail,
  ReceiptDetailLine,
  ReceiptFile,
  ReceiptPayment,
  ReceiptStatus,
  RegisterPaymentResponse,
  SupplierOption,
  SupplierSearchItem,
} from '../../types/receipt.types';

import { buildLabelItems } from '../../utils/label-items';
import {
  PaymentDialogData,
  PaymentStatusDialog,
} from '../payment-status-dialog/payment-status-dialog';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

type TabId = 'summary' | 'products' | 'payments' | 'history';

interface Cell {
  key: string;
  label: string;
  value: string;
  raw: unknown;
  step: string;
  editable: boolean;
  locked: boolean;
  hint: string | null;
}

interface NewLine {
  product: ProductOption;
  quantity: number | null;
  unitCost: number | null;
  discount: number;
  purchaseTaxRate: number | null;
  salePrice: number | null;
  warrantyDays: number;
  serials: string; // uno por línea, solo productos SERIAL
}

const TABS: { id: TabId; label: string }[] = [
  { id: 'summary', label: 'Resumen' },
  { id: 'products', label: 'Productos' },
  { id: 'payments', label: 'Pagos' },
  { id: 'history', label: 'Historial' },
];

const STATUS: Record<ReceiptStatus, { label: string; cls: string }> = {
  REGISTERED: {
    label: 'Registrado',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  VERIFIED: {
    label: 'Verificado',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  VOIDED: {
    label: 'Anulado',
    cls: 'bg-red-500/15 text-red-600 dark:text-red-400',
  },
};

const PAYMENT: Record<PaymentStatus, { label: string; cls: string }> = {
  UNPAID: {
    label: 'No pagado',
    cls: 'bg-red-500/15 text-red-600 dark:text-red-400',
  },
  PARTIAL: {
    label: 'Pago parcial',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  PAID: {
    label: 'Pagado',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CHECK: 'Cheque',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};

const UNIT_STATUS: Record<string, { label: string; cls: string }> = {
  AVAILABLE: {
    label: 'Disponible',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  SOLD: {
    label: 'Vendido',
    cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  RESERVED: {
    label: 'Reservado',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
};

const KIND_LABELS: Record<string, string> = {
  DEVICE: 'Equipo',
  PART: 'Repuesto',
  ACCESSORY: 'Accesorio',
};

const SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Manual',
  ACCESS_KEY: 'Clave de acceso',
};

const ACTION: Record<string, { label: string; dot: string; badge: string }> = {
  CREATED: {
    label: 'Creado',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  UPDATED: {
    label: 'Modificado',
    dot: 'bg-primary',
    badge: 'bg-primary-soft text-primary',
  },
  VERIFIED: {
    label: 'Verificado',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  VOIDED: {
    label: 'Anulado',
    dot: 'bg-red-500',
    badge: 'bg-red-500/15 text-red-600 dark:text-red-400',
  },
};

const FIELD_LABELS: Record<string, string> = {
  paidTotal: 'Total pagado',
  paymentStatus: 'Estado de pago',
  status: 'Estado',
  notes: 'Notas',
  documentNumber: 'N° de documento',
  issueDate: 'Fecha de emisión',
  supplierId: 'Proveedor',
  documentTypeId: 'Tipo de documento',
  document: 'Documento adjunto',
  documents: 'Documentos adjuntos',
  subtotal: 'Subtotal',
  discountTotal: 'Descuento',
  taxTotal: 'Impuesto',
  total: 'Total',
  linesCount: 'N° de líneas',
};

@Component({
  imports: [DatePipe, NgTemplateOutlet, Autocomplete],
  selector: 'app-receipt-detail-dialog',
  styleUrl: './receipt-detail-dialog.css',
  templateUrl: './receipt-detail-dialog.html',
})
export class ReceiptDetailDialog {
  private readonly api = inject(ReceiptsService);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly dialog = inject(Dialog);
  private readonly input = inject<{ id: string }>(DIALOG_DATA);
  private readonly sanitizer = inject(DomSanitizer);

  readonly printerButtons: { v: PrinterType; l: string }[] = [
    { v: 'DYMO', l: 'Dymo' },
    { v: 'ZEBRA', l: 'Zebra' },
  ];

  readonly tabs = TABS;
  readonly detail = signal<ReceiptDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly tab = signal<TabId>('summary');

  readonly pdfThumbs = signal<Record<string, string>>({});
  private readonly pdfThumbPending = new Set<string>();

  private changed = false;

  readonly isPdf = (f: ReceiptFile) => f.mimeType === 'application/pdf';
  readonly voided = computed(() => this.detail()?.status === 'VOIDED');

  readonly isImageProof = (p: ReceiptPayment) =>
    p.hasProof && !!p.proofUrl && !!p.proofMime?.startsWith('image/');

  readonly isPdfProof = (p: ReceiptPayment) =>
    p.hasProof && !!p.proofUrl && !this.isImageProof(p);

  /** Líneas con lote: solo esas se pueden etiquetar (las sin inventario tienen lot null) */
  readonly printableLines = computed(() =>
    (this.detail()?.lines ?? []).filter(l => l.affectsInventory && l.lot),
  );

  // ===== Edición =====

  readonly pencil =
    'M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125';

  readonly lock =
    'M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z';

  readonly trash =
    'M14.74 9l-.35 9m-4.78 0L9.26 9m9.97-3.21c.34.05.68.11 1.02.17m-1.02-.17L18.16 19.67a2.25 2.25 0 01-2.24 2.08H8.08a2.25 2.25 0 01-2.24-2.08L4.77 5.79m14.46 0a48.11 48.11 0 00-3.48-.4m-12 .56c.34-.06.68-.12 1.02-.17m0 0a48.11 48.11 0 013.48-.4m7.5 0v-.92c0-1.18-.91-2.16-2.09-2.2a51.96 51.96 0 00-3.32 0c-1.18.04-2.09 1.02-2.09 2.2v.92m7.5 0a48.67 48.67 0 00-7.5 0';

  readonly editing = signal<string | null>(null);
  readonly draft = signal<any>('');
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly fieldError = signal<string | null>(null);
  readonly docTypes = signal<DocumentTypeOption[]>([]);
  readonly busy = signal<string | null>(null);
  readonly confirmingDelete = signal<string | null>(null);

  readonly canEdit = computed(() => {
    const d = this.detail();
    return !!d && d.canEdit && d.status === 'REGISTERED';
  });

  readonly maxDocs = MAX_RECEIPT_DOCUMENTS;

  readonly canAddDocs = computed(
    () => this.canEdit() && (this.detail()?.documents.length ?? 0) < MAX_RECEIPT_DOCUMENTS,
  );

  readonly searchSuppliers = (term: string) => this.api.searchSuppliers(term);

  readonly supplierLabel = (s: SupplierOption) => s.businessName;

  readonly supplierSub = (s: SupplierOption) =>
    `${s.identificationNumber} · #${s.code}${s.tradeName ? ' · ' + s.tradeName : ''}`;

  // ===== Agregar producto =====

  readonly newLine = signal<NewLine | null>(null);

  readonly searchProducts = (term: string) =>
    this.api.searchProducts(term).pipe(map(r => r.items));

  readonly productLabel = (p: ProductOption) => p.name;

  readonly productSub = (p: ProductOption) =>
    [p.sku, p.quality, ...p.models.slice(0, 3).map(m => `${m.brand} ${m.name}`)]
      .filter(Boolean)
      .join(' · ');

  constructor() {
    this.reload();
  }

  private reload() {
    this.api.getOne(this.input.id).subscribe({
      next: d => {
        this.detail.set(d);
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.error.set(this.message(err, 'No se pudo cargar el ingreso'));
      },
    });
  }

  startEdit(key: string, value: unknown) {
    this.editing.set(key);
    this.draft.set(value ?? '');
    this.confirming.set(false);
    this.fieldError.set(null);

    if (key === 'h.type' && !this.docTypes().length) {
      this.api.getNewData().subscribe({
        next: o => this.docTypes.set(o.documentTypes),
      });
    }
  }

  cancelEdit() {
    this.editing.set(null);
    this.confirming.set(false);
    this.fieldError.set(null);
  }

  setDraft(v: unknown) {
    this.draft.set(v);
    this.confirming.set(false);
  }

  setFlag(name: string, checked: boolean) {
    this.draft.update(v => ({ ...v, [name]: checked }));
    this.confirming.set(false);
  }

  askConfirm() {
    const err = this.validateDraft();
    this.fieldError.set(err);

    if (!err) {
      this.confirming.set(true);
    }
  }

  confirmSave() {
    const d = this.detail();
    const key = this.editing();

    if (!d || !key) return;

    this.saving.set(true);

    this.buildRequest(d, key).subscribe({
      next: () => {
        this.saving.set(false);
        this.cancelEdit();
        this.changed = true;
        this.flash('Cambios guardados');
        this.reload();
      },
      error: e => {
        this.saving.set(false);
        this.confirming.set(false);
        this.fieldError.set(this.message(e, 'No se pudo guardar'));
      },
    });
  }

  private today() {
    const t = new Date();

    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(
      t.getDate(),
    ).padStart(2, '0')}`;
  }

  private validateDraft(): string | null {
    const d = this.detail()!;
    const key = this.editing()!;
    const v = this.draft();

    if (key === 'supplier') {
      if (!v) return 'Selecciona un proveedor';
      return v.id === d.supplier.id ? 'Elige un proveedor distinto' : null;
    }

    if (key.startsWith('h.')) {
      switch (key) {
        case 'h.type':
          return v ? null : 'Selecciona el tipo de documento';

        case 'h.number':
          return String(v).length > 50 ? 'Máximo 50 caracteres' : null;

        case 'h.date':
          return !v
            ? 'Ingresa la fecha'
            : v > this.today()
              ? 'La fecha no puede ser futura'
              : null;

        case 'h.notes':
          return String(v).length > 2000 ? 'Máximo 2000 caracteres' : null;
      }

      return null;
    }

    const field = key.split(':')[2];

    if (field === 'flags') {
      return v.billableInRepairOrders && !v.billableInSales
        ? 'Facturable en órdenes exige facturable en ventas'
        : null;
    }

    if (v === '' && (field === 'purchaseTaxRate' || field === 'discount')) {
      return null;
    }

    if (v === '' || v === null) {
      return 'Ingresa un valor';
    }

    const n = Number(v);

    if (!Number.isFinite(n) || n < 0) {
      return 'Valor no válido';
    }

    if ((field === 'quantity' || field === 'warrantyDays') && !Number.isInteger(n)) {
      return 'Debe ser un número entero';
    }

    if (field === 'quantity' && n < 1) {
      return 'La cantidad mínima es 1';
    }

    if (field === 'purchaseTaxRate' && n > 100) {
      return 'El IVA debe estar entre 0 y 100';
    }

    return null;
  }

  private buildRequest(d: ReceiptDetail, key: string): Observable<unknown> {
    const v = this.draft();
    const body: Record<string, unknown> = {
      expectedUpdatedAt: d.updatedAt,
    };

    if (key === 'supplier') {
      return this.api.updateHeader(d.id, {
        ...body,
        supplierId: (v as SupplierOption).id,
      });
    }

    if (key.startsWith('h.')) {
      switch (key) {
        case 'h.type':
          body['documentTypeId'] = v;
          break;

        case 'h.number':
          body['documentNumber'] = String(v).trim() || null;
          break;

        case 'h.date':
          body['issueDate'] = v;
          break;

        case 'h.notes':
          body['notes'] = String(v).trim() || null;
          break;
      }

      return this.api.updateHeader(d.id, body);
    }

    const [, lineId, field] = key.split(':');

    if (field === 'flags') {
      Object.assign(body, v);
    } else if (field === 'purchaseTaxRate') {
      body[field] = v === '' ? null : Number(v);
    } else {
      body[field] = Number(v || 0);
    }

    return this.api.updateLine(d.id, lineId, body);
  }

  // ----- Celdas numéricas de una línea -----

  private lineCells(
    l: ReceiptDetailLine,
    defs: Array<Omit<Cell, 'editable' | 'locked' | 'hint'> & { serialBlocked?: boolean }>,
  ): Cell[] {
    const can = this.canEdit();
    const serial = l.product?.trackingMode === 'SERIAL';

    return defs.map(({ serialBlocked, ...c }) => ({
      ...c,
      editable: can && !l.edit.frozen && !(serialBlocked && serial),
      locked: can && l.edit.frozen,
      hint: serialBlocked && serial ? 'Se calcula según los equipos' : null,
    }));
  }

  purchaseCells(l: ReceiptDetailLine): Cell[] {
    const p = l.purchase;

    const readonly = (key: string, label: string, value: string): Cell => ({
      key,
      label,
      value,
      raw: null,
      step: '0',
      editable: false,
      locked: false,
      hint: null,
    });

    const editable = this.lineCells(l, [
      {
        key: 'quantity',
        label: 'Cantidad',
        value: '' + l.quantity,
        raw: l.quantity,
        step: '1',
        serialBlocked: true,
      },
      {
        key: 'unitCost',
        label: 'Costo unit.',
        value: p.unitCost,
        raw: p.unitCost,
        step: 'any',
      },
      {
        key: 'discount',
        label: 'Descuento',
        value: p.discount,
        raw: p.discount,
        step: 'any',
      },
      {
        key: 'purchaseTaxRate',
        label: 'IVA %',
        value: p.taxRate ?? '—',
        raw: p.taxRate ?? '',
        step: '0.01',
      },
    ]);

    return [
      ...editable,
      readonly('tax', 'Impuesto', p.taxAmount),
      readonly('code', 'Cód. imp.', p.taxCode ?? '—'),
    ];
  }

  saleCells(l: ReceiptDetailLine): Cell[] {
    if (!l.lotConfig) return [];

    return this.lineCells(l, [
      {
        key: 'salePrice',
        label: 'Precio de venta',
        value: l.lotConfig.salePrice,
        raw: l.lotConfig.salePrice,
        step: '0.01',
      },
      {
        key: 'warrantyDays',
        label: 'Garantía (d)',
        value: '' + l.lotConfig.warrantyDays,
        raw: l.lotConfig.warrantyDays,
        step: '1',
      },
    ]);
  }

  lineEditable(l: ReceiptDetailLine) {
    return this.canEdit() && !l.edit.frozen;
  }

  flagsOf(l: ReceiptDetailLine) {
    const c = l.lotConfig!;

    return {
      hasTax: c.hasTax,
      priceIncludesTax: c.priceIncludesTax,
      billableInSales: c.billableInSales,
      billableInRepairOrders: c.billableInRepairOrders,
    };
  }

  // ----- Acciones directas (documentos, fotos, quitar línea) -----

  private run(key: string, req: Observable<unknown>, ok: string) {
    this.busy.set(key);
    this.error.set(null);

    req.subscribe({
      next: () => {
        this.busy.set(null);
        this.confirmingDelete.set(null);
        this.changed = true;
        this.flash(ok);
        this.reload();
      },
      error: e => {
        this.busy.set(null);
        this.confirmingDelete.set(null);
        this.error.set(this.message(e, 'No se pudo completar la acción'));
      },
    });
  }

  onDocsSelected(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;

    const current = this.detail()!.documents.length;
    if (current + files.length > MAX_RECEIPT_DOCUMENTS) {
      this.error.set(`Máximo ${MAX_RECEIPT_DOCUMENTS} documentos (ya hay ${current})`);
      return;
    }
    this.run('doc', this.api.addDocuments(this.detail()!.id, files),
      files.length > 1 ? 'Documentos agregados' : 'Documento agregado');
  }

  removeDoc(f: ReceiptFile) {
    this.run('doc:' + f.id, this.api.removeDocument(this.detail()!.id, f.id), 'Documento quitado');
  }

  onPhotosSelected(l: ReceiptDetailLine, ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);

    input.value = '';

    if (files.length) {
      this.run(
        'photo:' + l.id,
        this.api.addLinePhotos(this.detail()!.id, l.id, files),
        'Fotos agregadas',
      );
    }
  }

  removePhoto(l: ReceiptDetailLine, photoId: string) {
    this.run(
      'photo:' + photoId,
      this.api.removeLinePhoto(this.detail()!.id, l.id, photoId),
      'Foto quitada',
    );
  }

  removeLine(l: ReceiptDetailLine) {
    this.run(
      'line:' + l.id,
      this.api.removeLine(this.detail()!.id, l.id),
      `Línea ${l.lineNo} quitada`,
    );
  }

  // ===== Agregar producto (líneas nuevas) =====

  pickProduct(p: ProductOption) {
    const last = p.lastReceipt;

    this.fieldError.set(null);
    this.newLine.set({
      product: p,
      quantity: 1,
      unitCost: last ? Number(last.documentUnitCost) : null,
      discount: 0,
      purchaseTaxRate: last?.purchaseTaxRate != null ? Number(last.purchaseTaxRate) : null,
      salePrice: Number(last?.salePrice ?? p.defaults.salePrice),
      warrantyDays: last?.warrantyDays ?? p.defaults.warrantyDays,
      serials: '',
    });
  }

  setNew<K extends keyof NewLine>(k: K, v: NewLine[K]) {
    this.newLine.update(n => (n ? { ...n, [k]: v } : n));
  }

  cancelNew() {
    this.newLine.set(null);
    this.fieldError.set(null);
  }

  private serialList(n: NewLine) {
    return n.serials
      .split('\n')
      .map(s => s.trim().toUpperCase())
      .filter(Boolean);
  }

  saveNew() {
    const n = this.newLine();
    const d = this.detail();

    if (!n || !d) return;

    const serial = n.product.trackingMode === 'SERIAL';
    const serials = this.serialList(n);

    if (serial) {
      if (!serials.length) return this.fieldError.set('Ingresa al menos un IMEI/serial');
      if (new Set(serials).size !== serials.length) {
        return this.fieldError.set('Hay seriales repetidos');
      }
    } else if (n.quantity === null || !Number.isInteger(n.quantity) || n.quantity < 1) {
      return this.fieldError.set('La cantidad debe ser un entero mayor o igual a 1');
    }

    if (n.unitCost === null || n.unitCost < 0) {
      return this.fieldError.set('Costo unitario no válido');
    }

    if (n.salePrice === null || n.salePrice < 0) {
      return this.fieldError.set('Precio de venta no válido');
    }

    if (!Number.isInteger(n.warrantyDays) || n.warrantyDays < 0) {
      return this.fieldError.set('Garantía no válida');
    }

    if (n.purchaseTaxRate !== null && (n.purchaseTaxRate < 0 || n.purchaseTaxRate > 100)) {
      return this.fieldError.set('El IVA debe estar entre 0 y 100');
    }

    const qty = serial ? serials.length : n.quantity!;

    // Los flags de facturación, impuesto y precio de instalación los toma
    // el servidor del producto, igual que en addLine del backend.
    const body: Record<string, unknown> = {
      expectedUpdatedAt: d.updatedAt,
      productId: n.product.id,
      quantity: qty,
      unitCost: n.unitCost,
      ...(n.discount > 0 ? { discount: n.discount } : {}),
      ...(n.purchaseTaxRate !== null ? { purchaseTaxRate: n.purchaseTaxRate } : {}),
      salePrice: n.salePrice,
      warrantyDays: n.warrantyDays,
      ...(serial ? { units: serials.map(s => ({ serials: [s] })) } : {}),
    };

    this.fieldError.set(null);
    this.saving.set(true);

    this.api.addLine(d.id, body).subscribe({
      next: () => {
        this.saving.set(false);
        this.newLine.set(null);
        this.changed = true;
        this.flash('Producto agregado');
        this.reload();
      },
      error: e => {
        this.saving.set(false);
        this.fieldError.set(this.message(e, 'No se pudo agregar el producto'));
      },
    });
  }

  // ===== Miniaturas PDF =====

  pdfThumb(url: string): string | null {
    const existing = this.pdfThumbs()[url];

    if (existing) return existing;

    if (!this.pdfThumbPending.has(url)) {
      this.pdfThumbPending.add(url);
      void this.generatePdfThumb(url);
    }

    return null;
  }

  private async generatePdfThumb(url: string): Promise<void> {
    if (typeof document === 'undefined') return;

    try {
      const res = await fetch(url);

      if (!res.ok) return;

      const buffer = await res.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
      const page = await doc.getPage(1);

      const desiredWidth = 280;
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: desiredWidth / baseViewport.width,
      });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const ctx = canvas.getContext('2d');

      if (!ctx) {
        doc.cleanup();
        await doc.loadingTask?.destroy();
        return;
      }

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);

      this.pdfThumbs.update(map => ({ ...map, [url]: dataUrl }));

      canvas.width = 0;
      canvas.height = 0;

      doc.cleanup();
      await doc.loadingTask?.destroy();
    } catch {
      // Mantiene el ícono de respaldo si falla la miniatura
    }
  }

  // ===== Textos =====

  statusLabel(s: ReceiptStatus) {
    return STATUS[s]?.label ?? s;
  }

  statusClass(s: ReceiptStatus) {
    return STATUS[s]?.cls ?? '';
  }

  paymentLabel(s: PaymentStatus) {
    return PAYMENT[s]?.label ?? s;
  }

  paymentClass(s: PaymentStatus) {
    return PAYMENT[s]?.cls ?? '';
  }

  methodLabel(m: PaymentMethod) {
    return METHOD_LABELS[m] ?? m;
  }

  unitLabel(s: string) {
    return UNIT_STATUS[s]?.label ?? s;
  }

  unitClass(s: string) {
    return UNIT_STATUS[s]?.cls ?? 'bg-surface-hover text-body';
  }

  kindLabel(k: string) {
    return KIND_LABELS[k] ?? k;
  }

  sourceLabel(s: string) {
    return SOURCE_LABELS[s] ?? s;
  }

  /** Clave de 49 dígitos en grupos de 7, más fácil de leer y comparar */
  fmtKey(k: string) {
    return k.replace(/(\d{7})(?=\d)/g, '$1 ');
  }

  /** Copia la clave al portapapeles */
  copyKey(k: string) {
    navigator.clipboard?.writeText(k).then(
      () => this.flash('Clave de acceso copiada'),
      () => this.error.set('No se pudo copiar la clave'),
    );
  }

  actionLabel(a: string) {
    return ACTION[a]?.label ?? a;
  }

  actionDot(a: string) {
    return ACTION[a]?.dot ?? 'bg-primary';
  }

  actionBadge(a: string) {
    return ACTION[a]?.badge ?? 'bg-primary-soft text-primary';
  }

  fieldLabel(k: string) {
    return FIELD_LABELS[k] ?? k;
  }

  /** AAAA-MM-DD → DD/MM/AAAA, sin pasar por Date (evita desfases de zona horaria) */
  fmtDate(d: string) {
    const [y, m, day] = d.split('-');
    return `${day}/${m}/${y}`;
  }

  size(bytes: number) {
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  changeKeys(e: { changes: Record<string, unknown> | null }) {
    return e.changes ? Object.keys(e.changes) : [];
  }

  formatValue(key: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'Sí' : 'No';
    if (key === 'paymentStatus') {
      return PAYMENT[v as PaymentStatus]?.label ?? String(v);
    }
    if (key === 'status') {
      return STATUS[v as ReceiptStatus]?.label ?? String(v);
    }

    return String(v);
  }

  // ===== Acciones =====

  openImages(files: ReceiptFile[], index: number) {
    const images = files.filter(f => !this.isPdf(f));
    const target = files[index];
    const start = Math.max(0, images.indexOf(target));

    if (!images.length) return;

    this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
      data: {
        images: images.map(i => ({
          url: i.url,
          fileName: i.originalName,
        })),
        startIndex: start,
      },
      backdropClass: 'bg-black/80',
      panelClass: 'max-w-full',
      autoFocus: false,
    });
  }

  /** Abre el comprobante en el lightbox; permite navegar entre todos los comprobantes de imagen */
  openProof(p: ReceiptPayment) {
    const d = this.detail();

    if (!d) return;

    const proofs = d.payment.items.filter(this.isImageProof);
    const start = proofs.indexOf(p);

    if (start < 0) return;

    this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
      data: {
        images: proofs.map(x => ({
          url: x.proofUrl!,
          fileName: x.proofName ?? 'Comprobante',
        })),
        startIndex: start,
      },
      backdropClass: 'bg-black/80',
      panelClass: 'max-w-full',
      autoFocus: false,
    });
  }

  /** Abre un PDF en el modal interno */
  openPdf(url: string, name: string) {
    this.dialog.open<void, PreviewDialogData>(PdfPreviewDialog, {
      data: {
        name,
        url,
        safeUrl: this.sanitizer.bypassSecurityTrustUrl(url),
        isPdf: true,
      },
      backdropClass: 'bg-black/80',
      panelClass: 'max-w-full',
      autoFocus: false,
    });
  }

  openLabels(printer: PrinterType) {
    const d = this.detail();

    if (!d || this.voided()) return;

    const items = buildLabelItems(d);

    if (!items.length) return;

    this.dialog.open<void, LabelPrintDialogData>(LabelPrintDialog, {
      data: { items, printer },
      width: '36rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      disableClose: true,
    });
  }

  openPayment() {
    const d = this.detail();

    if (!d || !d.payment.canRegisterPayment) return;

    const ref = this.dialog.open<
      RegisterPaymentResponse,
      PaymentDialogData
    >(PaymentStatusDialog, {
      data: {
        id: d.id,
        code: d.code,
        total: d.totals.total,
        paidTotal: d.payment.paidTotal,
        balance: d.payment.balance,
      },
      width: '36rem',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      disableClose: true,
    });

    ref.closed.subscribe(res => {
      if (!res) return;

      this.changed = true;

      this.flash(
        res.replayed
          ? 'Ese pago ya estaba registrado'
          : `Pago registrado. Saldo: ${res.receipt.balance}`,
      );

      this.reload();
    });
  }

  close() {
    this.dialogRef.close(this.changed);
  }

  private flash(text: string) {
    this.notice.set(text);
    setTimeout(() => this.notice.set(null), 4000);
  }

  private message(err: unknown, fallback: string): string {
    const e = err as {
      status?: number;
      error?: { message?: string | string[] };
    };

    if (e.status === 0) return 'No se pudo conectar con el servidor';
    if (e.status === 404) return 'El ingreso no existe';

    const msg = e.error?.message;

    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}