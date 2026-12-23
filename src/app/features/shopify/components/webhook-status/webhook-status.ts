import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { ShopifyOrdersService } from '../../services/shopify-orders.service';
import { ShopifyEnvironment, WebhookStatusResponse } from '../../types/shopify.types';

@Component({
  imports: [],
  selector: 'app-webhook-status',
  styleUrl: './webhook-status.css',
  templateUrl: './webhook-status.html',
})
export class WebhookStatus {
  private readonly api = inject(ShopifyOrdersService);

  readonly environment = input.required<ShopifyEnvironment>();
  readonly status = signal<WebhookStatusResponse | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly view = computed(() => {
    switch (this.status()?.state) {
      case 'ACTIVE': return { label: 'Activo', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', action: null };
      case 'INCOMPLETE': return { label: 'Incompleto o desactualizado', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', action: 'Registrar' };
      case 'INACTIVE': return { label: 'Inactivo', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300', action: 'Activar' };
      default: return null;
    }
  });

  constructor() {
    // Se consulta al abrir y cada vez que cambia el entorno
    effect(() => { this.environment(); this.load(); });
  }

  load() {
    this.loading.set(true);
    this.error.set(null);
    this.api.webhookStatus(this.environment()).subscribe({
      next: s => { this.status.set(s); this.loading.set(false); },
      error: e => { this.status.set(null); this.loading.set(false); this.error.set(this.message(e)); },
    });
  }

  register() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.registerWebhooks(this.environment()).subscribe({
      next: r => {
        this.busy.set(false);
        const n = r.results.filter(x => x.action !== 'UNCHANGED').length;
        this.notice.set(n ? `Webhooks registrados (${n} cambios).` : 'Todo estaba al día.');
        setTimeout(() => this.notice.set(null), 5000);
        this.load();
      },
      error: e => { this.busy.set(false); this.error.set(this.message(e)); },
    });
  }

  topicLabel(t: string) {
    return ({ ORDERS_CREATE: 'Orden creada', ORDERS_PAID: 'Orden pagada', ORDERS_UPDATED: 'Orden actualizada', ORDERS_CANCELLED: 'Orden cancelada' } as Record<string, string>)[t] ?? t;
  }

  private message(err: any) {
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo consultar los webhooks.');
  }
}
