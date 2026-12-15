import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { PaymentChecksService } from '../../services/payment-checks.service';
import { PaymentCheckDocType } from '../../types/payment-check.types';

export interface PaymentCheckDialogData {
  documentId: string;
  documentType: PaymentCheckDocType;
  number: string;
  buyerName: string;
  total: string;
  methods: string; // texto ya formateado, ej. "Efectivo, Transferencia"
}

@Component({
  selector: 'app-payment-check-dialog',
  imports: [ReactiveFormsModule],
  templateUrl: './payment-check-dialog.html',
  styleUrl: './payment-check-dialog.css',
})
export class PaymentCheckDialog {
  private readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly api = inject(PaymentChecksService);
  readonly data = inject<PaymentCheckDialogData>(DIALOG_DATA);

  readonly notes = new FormControl('', { nonNullable: true });
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  confirm() {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(null);

    this.api
      .check({
        documentType: this.data.documentType,
        documentId: this.data.documentId,
        notes: this.notes.value.trim() || undefined,
      })
      .subscribe({
        next: () => this.ref.close(true),
        error: (e) => {
          this.saving.set(false);
          const msg = e?.error?.message;
          this.error.set(Array.isArray(msg) ? msg.join(' ') : (msg ?? 'No se pudo registrar la revisión.'));
        },
      });
  }

  cancel() {
    if (!this.saving()) this.ref.close(false);
  }
}