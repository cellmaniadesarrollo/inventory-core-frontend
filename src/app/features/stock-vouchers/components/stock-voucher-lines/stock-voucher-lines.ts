import { Component, computed, inject, input, output, signal } from '@angular/core';
import { StockVouchersService } from '../../services/stock-vouchers.service';
import { Dialog } from '@angular/cdk/dialog';
import { VoucherListItem } from '../../types/stock-voucher.types';
import { ImageLightboxDialog } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
const PREVIEW = 2;
@Component({
  imports: [],
  selector: 'app-stock-voucher-lines',
  styleUrl: './stock-voucher-lines.css',
  templateUrl: './stock-voucher-lines.html',
})
export class StockVoucherLines {
  private readonly dialog = inject(Dialog);
  private readonly api = inject(StockVouchersService);

  readonly voucher = input.required<VoucherListItem>();
  readonly failed = output<string>();

  readonly preview = PREVIEW;
  readonly expanded = signal(false);
  readonly loading = signal(false);
  readonly visible = computed(() =>
    this.expanded() ? this.voucher().lines : this.voucher().lines.slice(0, PREVIEW),
  );

  modelsText(models: VoucherListItem['lines'][number]['models']) {
    return models.map(m => [m.brand, m.name].filter(Boolean).join(' ')).join(', ');
  }

  modelsShort(models: VoucherListItem['lines'][number]['models']) {
    const rest = models.length - 2;
    return this.modelsText(models.slice(0, 2)) + (rest > 0 ? ` +${rest}` : '');
  }

  openPhotos() {
    if (this.loading()) return;
    this.loading.set(true);

    // El detalle trae todas las fotos, cada una con su URL firmada
    this.api.getOne(this.voucher().id).subscribe({
      next: detail => {
        this.loading.set(false);
        const images = [...detail.lines]
          .sort((a, b) => a.lineNo - b.lineNo)
          .flatMap(l => l.attachments.map(a => ({ url: a.url, fileName: a.originalName })));
        if (!images.length) return;
        this.dialog.open(ImageLightboxDialog, {
          data: { images, startIndex: 0 }, maxWidth: '95vw', autoFocus: false,
        });
      },
      error: () => {
        this.loading.set(false);
        this.failed.emit('No se pudieron cargar las fotos del movimiento.');
      },
    });
  }
}
