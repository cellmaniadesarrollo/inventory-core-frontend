import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ShopifyService } from '../../services/shopify.service';
import {
  ShopifyCredentialsData,
  ShopifyCredentialsDialogData,
} from '../../types/shopify.types';
import { ShopifyCredentialsDialog } from '../../components/shopify-credentials-dialog/shopify-credentials-dialog';
import { WebhookStatus } from '../../components/webhook-status/webhook-status';

interface CardState {
  loading: boolean;
  data: ShopifyCredentialsData | null;
  error: string | null;
}

@Component({
  imports: [DatePipe, WebhookStatus],
  selector: 'app-shopify-credentials',
  styleUrl: './shopify-credentials.css',
  templateUrl: './shopify-credentials.html',
})
export class ShopifyCredentials {
  private readonly dialog = inject(Dialog);
  private readonly api = inject(ShopifyService);

  readonly notice = signal<string | null>(null);
  readonly state = signal<CardState>({ loading: true, data: null, error: null });

  constructor() {
    this.load();
  }

  private patch(changes: Partial<CardState>) {
    this.state.update(s => ({ ...s, ...changes }));
  }

  load() {
    this.patch({ loading: true, error: null });
    this.api.get().subscribe({
      next: res => this.patch({ data: res.configured ? res : null, loading: false }),
      error: err => {
        const msg = err?.error?.message;
        this.patch({
          loading: false,
          error: Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo cargar la configuración.'),
        });
      },
    });
  }

  openDialog() {
    const ref = this.dialog.open<ShopifyCredentialsData | undefined, ShopifyCredentialsDialogData>(
      ShopifyCredentialsDialog,
      {
        data: { credentials: this.state().data } satisfies ShopifyCredentialsDialogData,
        width: '40rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
        disableClose: true,
      },
    );

    ref.closed.subscribe(updated => {
      if (!updated) return;
      this.patch({ data: updated, error: null });
      this.notice.set('Credenciales de Shopify guardadas.');
      setTimeout(() => this.notice.set(null), 4000);
    });
  }

  dismissNotice() { this.notice.set(null); }
}