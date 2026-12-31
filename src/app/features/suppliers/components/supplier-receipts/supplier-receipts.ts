import { Dialog } from '@angular/cdk/dialog';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { catchError, EMPTY, switchMap, tap } from 'rxjs';
import { SuppliersService } from '../../services/suppliers.service';
import { PaginationMeta, SupplierReceiptItem } from '../../types/supplier.types';
import { ReceiptDetailDialog } from '../../../receipts/components/receipt-detail-dialog/receipt-detail-dialog';
import { PaymentStatus, ReceiptListDocument, ReceiptStatus } from '../../../receipts/types/receipt.types';
import { PdfPreviewDialog } from '../../../../shared/components/pdf-preview-dialog/pdf-preview-dialog';
import { ImageLightboxDialog } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';

const STATUS: Record<ReceiptStatus, { label: string; css: string }> = {
  REGISTERED: { label: 'Registrado', css: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  VERIFIED: { label: 'Verificado', css: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  VOIDED: { label: 'Anulado', css: 'bg-red-500/15 text-red-600 dark:text-red-400' },
};
const PAYMENT: Record<PaymentStatus, { label: string; css: string }> = {
  UNPAID: { label: 'No pagado', css: 'bg-red-500/15 text-red-600 dark:text-red-400' },
  PARTIAL: { label: 'Pago parcial', css: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  PAID: { label: 'Pagado', css: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
};


@Component({
  imports: [],
  selector: 'app-supplier-receipts',
  styleUrl: './supplier-receipts.css',
  templateUrl: './supplier-receipts.html',
})
export class SupplierReceipts {
  readonly supplierId = input.required<string>();

  private readonly api = inject(SuppliersService);
  private readonly dialog = inject(Dialog);
  private readonly sanitizer = inject(DomSanitizer);

  readonly status = STATUS;
  readonly payment = PAYMENT;
  readonly previewLimit = 3;

  readonly items = signal<SupplierReceiptItem[]>([]);
  readonly meta = signal<PaginationMeta | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly expanded = signal<string | null>(null);
  private readonly query = signal({ page: 1, tick: 0 });

  constructor() {
    toObservable(computed(() => ({ id: this.supplierId(), ...this.query() })))
      .pipe(
        tap(() => { this.loading.set(true); this.error.set(null); }),
        switchMap(q => this.api.listReceipts(q.id, q.page, 10).pipe(
          catchError(err => {
            this.error.set(err?.error?.message ?? 'No se pudo cargar el historial.');
            this.loading.set(false);
            return EMPTY;
          }),
        )),
        takeUntilDestroyed(),
      )
      .subscribe(res => {
        this.items.set(res.items);
        this.meta.set(res.meta);
        this.loading.set(false);
      });
  }

  goTo(page: number) { this.query.update(q => ({ ...q, page })); }
  reload() { this.query.update(q => ({ ...q, tick: q.tick + 1 })); }
  toggle(id: string) { this.expanded.update(v => (v === id ? null : id)); }

  fmtDate(d: string) {
    const [y, m, day] = (d ?? '').slice(0, 10).split('-');
    return `${day}/${m}/${y}`;
  }

  openDetail(id: string) {
    this.dialog
      .open<boolean>(ReceiptDetailDialog, { data: { id }, width: '60rem', maxWidth: '95vw', autoFocus: false })
      .closed.subscribe(changed => { if (changed) this.reload(); });
  }

  isPdfDocument(d: ReceiptListDocument) {
    return d.mimeType === 'application/pdf' || /\.pdf$/i.test(d.originalName);
  }

  openDocument(d: ReceiptListDocument) {
    if (this.isPdfDocument(d)) {
      this.dialog.open(PdfPreviewDialog, {
        data: { name: d.originalName, url: d.url, safeUrl: this.sanitizer.bypassSecurityTrustUrl(d.url), isPdf: true },
        autoFocus: false, maxWidth: '95vw',
      });
    } else {
      this.dialog.open(ImageLightboxDialog, {
        data: { images: [{ url: d.url, fileName: d.originalName }], startIndex: 0 },
        autoFocus: false, maxWidth: '95vw',
      });
    }
  }
}