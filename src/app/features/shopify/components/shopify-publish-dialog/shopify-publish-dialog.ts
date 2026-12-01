import { Component, inject, signal } from '@angular/core';
import { ShopifyPublishDialogData, ShopifyPublishResult } from '../../types/shopify.types';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ShopifyProductsService } from '../../services/shopify-products.service';

@Component({
  imports: [],
  selector: 'app-shopify-publish-dialog',
  styleUrl: './shopify-publish-dialog.css',
  templateUrl: './shopify-publish-dialog.html',
})
export class ShopifyPublishDialog {
  private readonly dialogRef = inject<DialogRef<ShopifyPublishResult | undefined>>(DialogRef);
  private readonly api = inject(ShopifyProductsService);
  readonly data = inject<ShopifyPublishDialogData>(DIALOG_DATA);

  readonly maxImages = 10;
  readonly files = signal<File[]>([]);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly envLabel = this.data.environment === 'production' ? 'Producción' : 'Desarrollo';
  readonly isUpdate = this.data.product.publishStatus !== 'NOT_PUBLISHED';

  onFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []).filter(f => f.type.startsWith('image/'));
    input.value = ''; // permite volver a elegir el mismo archivo
    if (!picked.length) return;

    const next = [...this.files(), ...picked];
    this.files.set(next.slice(0, this.maxImages));
    this.error.set(next.length > this.maxImages ? `Máximo ${this.maxImages} imágenes.` : null);
  }

  remove(index: number) {
    this.files.update(list => list.filter((_, i) => i !== index));
    this.error.set(null);
  }

  sizeLabel(file: File) {
    const kb = file.size / 1024;
    return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
  }

  save() {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    this.api.publish(this.data.product.id, this.data.environment, this.files()).subscribe({
      next: res => this.dialogRef.close(res),
      error: err => {
        const msg = err?.error?.message;
        this.error.set(Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo publicar el producto.'));
        this.saving.set(false);
      },
    });
  }

  close() {
    if (this.saving()) return;
    this.dialogRef.close(undefined);
  }
}
