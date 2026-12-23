import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ShopifyService } from '../../services/shopify.service';
import {
  ShopifyCredentialsData,
  ShopifyCredentialsDialogData,
  ShopifyEnvironment,
} from '../../types/shopify.types';
import { ShopifyCredentialsDialog } from '../../components/shopify-credentials-dialog/shopify-credentials-dialog';
import { WebhookStatus } from '../../components/webhook-status/webhook-status';
interface CardState {
  loading: boolean;
  data: ShopifyCredentialsData | null;
  error: string | null;
}
const EMPTY: CardState = { loading: true, data: null, error: null };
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
  readonly environments: { value: ShopifyEnvironment; label: string; hint: string }[] = [
    { value: 'development', label: 'Desarrollo', hint: 'Tienda de pruebas' },
    { value: 'production', label: 'Producción', hint: 'Tienda real' },
  ];

  readonly states = signal<Record<ShopifyEnvironment, CardState>>({
    development: { ...EMPTY },
    production: { ...EMPTY },
  });

  constructor() {
    this.load('development');
    this.load('production');
  }

  private patch(env: ShopifyEnvironment, changes: Partial<CardState>) {
    this.states.update(s => ({ ...s, [env]: { ...s[env], ...changes } }));
  }

  load(env: ShopifyEnvironment) {
    this.patch(env, { loading: true, error: null });
    this.api.get(env).subscribe({
      next: res => this.patch(env, { data: res.configured ? res : null, loading: false }),
      error: err => {
        const msg = err?.error?.message;
        this.patch(env, {
          loading: false,
          error: Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo cargar la configuración.'),
        });
      },
    });
  }
  openDialog(env: ShopifyEnvironment) {
    const credentials = this.states()[env].data;
    const ref = this.dialog.open<ShopifyCredentialsData | undefined, ShopifyCredentialsDialogData>(
      ShopifyCredentialsDialog,
      {
        data: { environment: env, credentials } satisfies ShopifyCredentialsDialogData,
        width: '40rem',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
        disableClose: true,
      },
    );

    ref.closed.subscribe(updated => {
      if (!updated) return;
      this.patch(env, { data: updated, error: null });
      this.notice.set('Credenciales de Shopify guardadas.');
      setTimeout(() => this.notice.set(null), 4000);
    });
  }

  dismissNotice() { this.notice.set(null); }

}
