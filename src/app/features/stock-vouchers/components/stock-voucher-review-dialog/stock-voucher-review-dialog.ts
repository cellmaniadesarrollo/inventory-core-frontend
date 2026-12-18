import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StockVouchersService } from '../../services/stock-vouchers.service';
import { VoucherDetail } from '../../types/stock-voucher.types';

@Component({
  selector: 'app-stock-voucher-review-dialog',
  imports: [DatePipe, FormsModule],
  templateUrl: './stock-voucher-review-dialog.html',
})
export class StockVoucherReviewDialog {
  private readonly api = inject(StockVouchersService);
  private readonly ref = inject(DialogRef<boolean>);
  readonly data = inject<{ id: string }>(DIALOG_DATA);

  readonly MAX_PHOTOS = 5;

  readonly voucher = signal<VoucherDetail | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly rejecting = signal(false);
  readonly photos = signal<{ file: File; url: string }[]>([]);
  note = '';

  constructor() {
    this.api.getOne(this.data.id).subscribe({
      next: (v) => { this.voucher.set(v); this.loading.set(false); },
      error: (e) => { this.error.set(this.msg(e, 'No se pudo cargar la solicitud')); this.loading.set(false); },
    });
  }

  accept() { this.send('ACCEPT'); }

  startReject() { this.rejecting.set(true); }

  confirmReject() {
    if (!this.note.trim()) { this.error.set('Indica el motivo del rechazo'); return; }
    this.send('REJECT', this.note.trim());
  }

  onPhotos(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const list = Array.from(input.files ?? []).filter((f) => f.type.startsWith('image/'));
    const room = this.MAX_PHOTOS - this.photos().length;
    const added = list.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }));
    this.photos.update((p) => [...p, ...added]);
    input.value = '';
  }

  removePhoto(i: number) {
    const p = this.photos()[i];
    if (p) URL.revokeObjectURL(p.url);
    this.photos.update((arr) => arr.filter((_, idx) => idx !== i));
  }

  close(changed = false) {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
    this.ref.close(changed);
  }

  private send(decision: 'ACCEPT' | 'REJECT', note?: string) {
    this.saving.set(true);
    this.error.set(null);
    this.api
      .review(this.data.id, { decision, note }, this.photos().map((p) => p.file))
      .subscribe({
        next: () => this.close(true),
        error: (e) => {
          this.error.set(this.msg(e, 'No se pudo registrar la decisión'));
          this.saving.set(false);
        },
      });
  }

  private msg(e: any, fallback: string) {
    const m = e?.error?.message;
    return Array.isArray(m) ? m.join(', ') : (m ?? fallback);
  }
}