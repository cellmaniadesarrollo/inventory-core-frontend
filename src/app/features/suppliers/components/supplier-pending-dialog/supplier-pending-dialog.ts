import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { PaymentDialogData, PaymentStatusDialog } from '../../../receipts/components/payment-status-dialog/payment-status-dialog';
import { ReceiptDetailDialog } from '../../../receipts/components/receipt-detail-dialog/receipt-detail-dialog';
import { ReceiptListDocument, RegisterPaymentResponse } from '../../../receipts/types/receipt.types';
import { ImageLightboxDialog, LightboxData } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
import { PdfPreviewDialog, PreviewDialogData } from '../../../../shared/components/pdf-preview-dialog/pdf-preview-dialog';
import { SuppliersService } from '../../services/suppliers.service';
import { PaginationMeta, PaymentSupplier, SupplierReceiptItem } from '../../types/supplier.types';

export interface SupplierPendingDialogData {
  supplier: PaymentSupplier;
  balance: string;
}
@Component({
  imports: [],
  selector: 'app-supplier-pending-dialog',
  styleUrl: './supplier-pending-dialog.css',
  templateUrl: './supplier-pending-dialog.html',
})
export class SupplierPendingDialog {
  readonly data = inject<SupplierPendingDialogData>(DIALOG_DATA);
  readonly ref = inject(DialogRef);
  private readonly api = inject(SuppliersService);
  private readonly dialog = inject(Dialog);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);

  readonly items = signal<SupplierReceiptItem[]>([]);
  readonly meta = signal<PaginationMeta | null>(null);
  readonly balance = signal(this.data.balance);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    this.load(1);
  }

  load(page: number) {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .listReceipts(this.data.supplier.id, page, 10, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: res => {
          // Si se pagó lo último de una página, retrocede
          if (!res.items.length && page > 1) return this.load(page - 1);
          this.items.set(res.items);
          this.meta.set(res.meta);
          this.loading.set(false);
        },
        error: err => {
          const msg = err?.error?.message;
          this.error.set(Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudieron cargar los ingresos.'));
          this.loading.set(false);
        },
      });
  }

  pay(r: SupplierReceiptItem) {
    this.dialog
      .open<RegisterPaymentResponse, PaymentDialogData>(PaymentStatusDialog, {
        data: { id: r.id, code: r.code, total: r.total, paidTotal: r.paidTotal, balance: r.balance },
        width: '36rem', maxWidth: '95vw', autoFocus: 'first-tabbable', disableClose: true,
      })
      .closed.subscribe(res => {
        if (!res) return;
        const paidCents = Math.round(Number(r.balance) * 100) - Math.round(Number(res.receipt.balance) * 100);
        this.balance.update(b => ((Math.round(Number(b) * 100) - paidCents) / 100).toFixed(2));
        this.load(this.meta()?.page ?? 1);
      });
  }

  openDetail(id: string) {
    this.dialog
      .open<boolean>(ReceiptDetailDialog, { data: { id }, width: '60rem', maxWidth: '95vw', autoFocus: false })
      .closed.subscribe(changed => {
        if (changed) this.load(this.meta()?.page ?? 1);
      });
  }

  isPdf(doc: ReceiptListDocument) {
    return doc.mimeType === 'application/pdf' || /\.pdf$/i.test(doc.originalName);
  }

  openDocument(doc: ReceiptListDocument) {
    if (this.isPdf(doc)) {
      this.dialog.open<void, PreviewDialogData>(PdfPreviewDialog, {
        data: { name: doc.originalName, url: doc.url, safeUrl: this.sanitizer.bypassSecurityTrustUrl(doc.url), isPdf: true },
        autoFocus: false, maxWidth: '95vw',
      });
    } else {
      this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
        data: { images: [{ url: doc.url, fileName: doc.originalName }], startIndex: 0 },
        autoFocus: false, maxWidth: '95vw',
      });
    }
  }

  fmtDate(d: string) {
    const [y, m, day] = (d ?? '').slice(0, 10).split('-');
    return `${day}/${m}/${y}`;
  }

  protected readonly previewLimit = 3;
  protected readonly expanded = signal<string | null>(null);

  protected toggle(id: string): void {
    this.expanded.update((current) => (current === id ? null : id));
  }
}
