import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InvoicesService } from '../../../invoice/services/invoice.service';
import { PaymentMethodOption } from '../../../invoice/types/invoice.type';
import { SalesOrdersService } from '../../services/sales-orders.service';

@Component({
  selector: 'app-sales-order-detail',
  imports: [CurrencyPipe, DatePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './sales-order-detail.html',
  styleUrl: './sales-order-detail.css',
})
export class SalesOrderDetail {
  private readonly service = inject(SalesOrdersService);
  private readonly invoices = inject(InvoicesService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  /** Se conserva al reintentar y cambia después de cada abono guardado. */
  private requestId = crypto.randomUUID();

  readonly order = signal<any>(null);
  readonly methods = signal<PaymentMethodOption[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');

  readonly form = this.fb.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    method: ['01'],
    reference: ['', Validators.maxLength(100)],
  });

  constructor() {
    this.service.findOne(this.id).subscribe({
      next: (o) => this.order.set(o),
      error: (e) => this.error.set(e.error?.message ?? 'No se pudo cargar el pedido'),
    });
    this.invoices.paymentMethods().subscribe({
      next: (r) => this.methods.set(r.items),
      error: () => this.error.set('No se pudieron cargar las formas de pago'),
    });
  }

  methodName(code: string) {
    return this.methods().find((m) => m.code === code)?.name ?? code;
  }

  stageLabel(stage: string) {
    const labels: Record<string, string> = {
      POR_IDENTIFICAR: 'Falta vincular a inventario',
      ESPERANDO_MERCADERIA: 'Esperando mercadería',
      SIN_CONEXION_INVENTARIO: 'Sin conexión con inventario',
      PENDIENTE_PAGO: 'Pendiente de pago',
      LISTO_PARA_FACTURAR: 'Listo para facturar',
      SALDO_A_FAVOR: 'Saldo a favor',
      CANCELLED: 'Cancelado',
      INVOICED: 'Facturado',
    };
    return labels[stage] ?? stage;
  }

  percent() {
    const o = this.order();
    const total = Number(o?.total);
    return total > 0 ? Math.min(100, Math.round((Number(o.paidTotal) / total) * 100)) : 0;
  }

  payAll() {
    this.form.controls.amount.setValue(Number(this.order().balance));
  }

  pay() {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const amount = Math.round(Number(v.amount) * 100) / 100;

    if (!(amount > 0)) return this.error.set('Escribe el monto del abono');
    if (amount > Number(this.order().balance)) return this.error.set('El abono supera el saldo');

    this.error.set('');
    this.saving.set(true);
    this.service
      .addPayment(this.id, {
        clientRequestId: this.requestId,
        amount,
        method: v.method as any,
        reference: v.reference.trim() || undefined,
      })
      .subscribe({
        next: (o) => {
          this.order.set(o);
          this.requestId = crypto.randomUUID();
          this.form.reset();
          this.saving.set(false);
        },
        error: (e) => {
          this.error.set(e.error?.message ?? 'No se pudo registrar el abono');
          this.saving.set(false);
        },
      });
  }
}