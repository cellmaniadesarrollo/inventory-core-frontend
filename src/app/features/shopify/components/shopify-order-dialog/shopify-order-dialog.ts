import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ShopifyOrdersService } from '../../services/shopify-orders.service';
import { FulfillBody, OrderDetail, PaymentState, ShopifyOrderDialogData } from '../../types/shopify.types';

@Component({
  imports: [ReactiveFormsModule, CurrencyPipe, DatePipe],
  selector: 'app-shopify-order-dialog',
  styleUrl: './shopify-order-dialog.css',
  templateUrl: './shopify-order-dialog.html',
})
export class ShopifyOrderDialog {
  private readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  private readonly api = inject(ShopifyOrdersService);
  readonly data = inject<ShopifyOrderDialogData>(DIALOG_DATA);

  readonly order = signal<OrderDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly busy = signal<'pay' | 'fulfill' | null>(null);
  readonly confirmingPay = signal(false);
  readonly showFulfill = signal(false);

  /** true si se ejecutó alguna acción: la lista se recarga al cerrar */
  private changed = false;

  readonly fulfillForm = new FormGroup({
    trackingNumber: new FormControl('', { nonNullable: true }),
    trackingCompany: new FormControl('', { nonNullable: true }),
    trackingUrl: new FormControl('', { nonNullable: true }),
    notifyCustomer: new FormControl(true, { nonNullable: true }),
  });

  private readonly stateView: Record<PaymentState, { label: string; cls: string }> = {
    AWAITING_PAYMENT: { label: 'Pendiente de pago', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
    PAID: { label: 'Pagada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
    CANCELLED: { label: 'Cancelada', cls: 'bg-red-500/15 text-red-600 dark:text-red-400' },
    REFUNDED: { label: 'Reembolsada', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
    OTHER: { label: 'Otro', cls: 'bg-surface-hover text-text-subtle' },
  };

  readonly state = computed(() => {
    const o = this.order();
    if (!o) return null;
    const v = this.stateView[o.paymentState];
    return o.paymentState === 'OTHER' ? { ...v, label: o.financialStatus } : v;
  });

  readonly fulfillmentLabel = computed(() => {
    const s = this.order()?.fulfillmentStatus;
    return s === 'fulfilled' ? 'Despachada' : s === 'partial' ? 'Despacho parcial' : 'Sin despachar';
  });

  readonly hasActions = computed(() => {
    const a = this.order()?.actions;
    return !!a && (a.canConfirmPayment || a.canFulfill);
  });

  constructor() {
    this.load();
  }

  private load() {
    this.loading.set(true);
    this.api.orderDetail(this.data.orderId, this.data.environment).subscribe({
      next: o => { this.order.set(o); this.loading.set(false); },
      error: e => { this.loading.set(false); this.error.set(this.message(e, 'No se pudo cargar el pedido.')); },
    });
  }

  // ===== Confirmar pago =====
  confirmPayment() {
    const o = this.order();
    if (!o || this.busy()) return;
    this.busy.set('pay');
    this.error.set(null);
    this.api.confirmPayment(o.id, this.data.environment).subscribe({
      next: updated => this.done(updated, 'Pago confirmado.'),
      error: e => this.fail(e, 'No se pudo confirmar el pago.'),
    });
  }

  // ===== Despachar =====
  private validateFulfill(): string | null {
    const v = this.fulfillForm.getRawValue();
    if (v.trackingNumber.length > 100) return 'La guía admite máximo 100 caracteres.';
    if (v.trackingCompany.length > 100) return 'El transportista admite máximo 100 caracteres.';
    if (v.trackingUrl.trim() && !/^https:\/\/\S+$/i.test(v.trackingUrl.trim())) {
      return 'El enlace de rastreo debe empezar con https://';
    }
    return null;
  }

  fulfill() {
    const o = this.order();
    if (!o || this.busy()) return;

    const err = this.validateFulfill();
    this.error.set(err);
    if (err) return;

    const v = this.fulfillForm.getRawValue();
    const body: FulfillBody = {
      ...(v.trackingNumber.trim() ? { trackingNumber: v.trackingNumber.trim() } : {}),
      ...(v.trackingCompany.trim() ? { trackingCompany: v.trackingCompany.trim() } : {}),
      ...(v.trackingUrl.trim() ? { trackingUrl: v.trackingUrl.trim() } : {}),
      notifyCustomer: v.notifyCustomer,
    };

    this.busy.set('fulfill');
    this.api.fulfill(o.id, this.data.environment, body).subscribe({
      next: updated => this.done(updated, 'Pedido despachado.'),
      error: e => this.fail(e, 'No se pudo despachar el pedido.'),
    });
  }

  private done(updated: OrderDetail, text: string) {
    this.order.set(updated);
    this.busy.set(null);
    this.confirmingPay.set(false);
    this.showFulfill.set(false);
    this.changed = true;
    this.notice.set(text);
    setTimeout(() => this.notice.set(null), 4000);
  }

  private fail(e: any, fallback: string) {
    this.busy.set(null);
    this.confirmingPay.set(false);
    // 409: el estado cambió (p. ej. se pagó desde Shopify). Se recarga para mostrar lo real.
    if (e?.status === 409) this.load();
    this.error.set(this.message(e, fallback));
  }

  close() {
    if (this.busy()) return;
    this.dialogRef.close(this.changed);
  }

  private message(err: any, fallback: string) {
    if (err?.status === 0) return 'No se pudo conectar con el servidor.';
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}
