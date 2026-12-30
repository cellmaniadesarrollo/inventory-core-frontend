import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, distinctUntilChanged, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '../../../../core/services/auth.service';
import { ClientsService } from '../../../clients/services/clients.service';
import { BillingClient } from '../../../clients/types/clients.types';
import { EmissionPointService } from '../../../signature/services/emission-point.service';
import { EmissionPoint } from '../../../signature/types/emission-point.type';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { InvoicesService } from '../../../invoice/services/invoice.service';
import { PaymentMethodOption } from '../../../invoice/types/invoice.type';
import { SalesOrdersService } from '../../services/sales-orders.service';

interface Buyer {
  idTypeCode: string;
  idNumber: string;
  name: string;
  address: string;
  email: string;
}

function toBuyer(c: BillingClient): Buyer {
  return {
    idTypeCode: c.idType?.code ?? '05',
    idNumber: c.idNumber ?? '',
    name: [c.firstName, c.lastName].filter(Boolean).join(' ').trim(),
    address: c.address ?? '',
    email: c.mainEmail ?? '',
  };
}

@Component({
  selector: 'app-sales-order-detail',
  imports: [CurrencyPipe, DatePipe, ReactiveFormsModule, RouterLink, ImageUpload],
  templateUrl: './sales-order-detail.html',
  styleUrl: './sales-order-detail.css',
  host: { '(document:keydown.escape)': 'preview.set(null)' },
})
export class SalesOrderDetail {
  readonly service = inject(SalesOrdersService);
  private readonly invoices = inject(InvoicesService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  /** Se conserva al reintentar y cambia después de cada abono guardado. */
  private requestId = crypto.randomUUID();

  readonly order = signal<any>(null);
  readonly methods = signal<PaymentMethodOption[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly printMsg = signal('');
  readonly voucher = signal<File[]>([]);
  readonly preview = signal<{ url: string; pdf: SafeResourceUrl | null } | null>(null);

  // ---------- Facturación ----------
  private readonly clients = inject(ClientsService);
  private readonly emissionApi = inject(EmissionPointService);
  private readonly branchId = (inject(AuthService).user() as any)?.branchId as string | undefined;
  private readonly buyerTerm$ = new Subject<string>();

  readonly buyer = signal<Buyer | null>(null);
  readonly loadingBuyer = signal(true);
  readonly buyerResults = signal<Buyer[]>([]);
  readonly emissionPoints = signal<EmissionPoint[]>([]);
  readonly emissionPointId = signal('');
  readonly confirming = signal(false);
  readonly invoicing = signal(false);

  readonly form = this.fb.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    method: ['01'],
    reference: ['', Validators.maxLength(100)],
  });

  constructor() {
    this.service.findOne(this.id).subscribe({
      next: (o) => {
        this.order.set(o);
        this.loadOrderBuyer(o);
      },
      error: (e) => this.error.set(e.error?.message ?? 'No se pudo cargar el pedido'),
    });
    this.invoices.paymentMethods().subscribe({
      next: (r) => this.methods.set(r.items),
      error: () => this.error.set('No se pudieron cargar las formas de pago'),
    });
    this.form.controls.method.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.voucher.set([]);
      this.form.controls.reference.setValue('');
    });

    // Búsqueda manual: solo se usa si no se pudo cargar el cliente del pedido
    this.buyerTerm$
      .pipe(
        map((t) => t.trim()),
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((t) =>
          t.length < 2 ? of(null) : this.clients.searchByText(t).pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) =>
        this.buyerResults.set((res?.items ?? []).map(toBuyer).filter((b) => b.idNumber || b.name)),
      );

    if (this.branchId) {
      this.emissionApi.listMine(this.branchId).subscribe({
        next: (r) => {
          this.emissionPoints.set(r.items);
          this.emissionPointId.set((r.items.find((p) => p.isDefault) ?? r.items[0])?.id ?? '');
        },
        error: () => this.emissionPoints.set([]),
      });
    }
  }

  /** Deja como comprador al cliente con el que se hizo el pedido. */
  private loadOrderBuyer(o: { customerId: string; customerName: string }) {
    const terms = [...new Set([o.customerName, ...o.customerName.split(/\s+/)])].filter((t) => t.length >= 2);

    forkJoin(
      terms.map((t) => this.clients.searchByText(t).pipe(catchError(() => of(null)))),
    ).subscribe({
      next: (results) => {
        const client = results.flatMap((r) => r?.items ?? []).find((c) => c.id === o.customerId);
        if (client) this.buyer.set(toBuyer(client));
      },
      complete: () => this.loadingBuyer.set(false),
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

  isPdf(url: string) {
    return url.split('?')[0].toLowerCase().endsWith('.pdf');
  }

  openProof(url: string) {
    this.preview.set({
      url,
      pdf: this.isPdf(url) ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null,
    });
  }

  searchBuyer(term: string) {
    this.buyerTerm$.next(term);
  }

  selectBuyer(b: Buyer) {
    this.buyer.set(b);
    this.buyerResults.set([]);
    this.confirming.set(false);
  }

  /** Consumidor final: máximo $50 (el servidor también lo valida). */
  finalConsumerExceeded() {
    return this.buyer()?.idTypeCode === '07' && Number(this.order()?.total) > 50;
  }

  printTicket(type: 'PEDIDO' | 'ABONO', paymentId?: string, copy = false) {
    this.printMsg.set('');

    this.error.set('');
    this.service.print(this.id, { type, paymentId, copy }).subscribe({
      next: () => this.printMsg.set('Enviado a la impresora.'),
      error: (e) => this.error.set(e.error?.message ?? 'No se pudo imprimir'),
    });
  }

  invoice() {
    const b = this.buyer();
    if (this.invoicing() || !b || this.finalConsumerExceeded()) return;
    if (!this.branchId) return this.error.set('Tu sesión no tiene sucursal asignada.');
    if (!b.idNumber.trim() || !b.name.trim()) {
      return this.error.set('El cliente necesita identificación y nombre.');
    }

    this.error.set('');
    this.invoicing.set(true);
    this.service
      .invoice(this.id, {
        branchId: this.branchId,
        emissionPointId: this.emissionPointId() || undefined,
        buyerIdTypeCode: b.idTypeCode,
        buyerIdNumber: b.idNumber.trim(),
        buyerName: b.name.trim(),
        buyerAddress: b.address.trim() || undefined,
        buyerEmail: b.email.trim() || undefined,
      })
      .subscribe({
        next: (o) => {
          this.order.set(o);
          this.invoicing.set(false);
          this.confirming.set(false);
        },
        error: (e) => {
          const msg = e.error?.message;
          this.error.set((Array.isArray(msg) ? msg.join(', ') : msg) ?? 'No se pudo emitir el comprobante');
          this.invoicing.set(false);
          this.confirming.set(false);
        },
      });
  }

  pay() {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const amount = Math.round(Number(v.amount) * 100) / 100;
    const isTransfer = v.method === '20';

    if (!(amount > 0)) return this.error.set('Escribe el monto del abono');
    if (amount > Number(this.order().balance)) return this.error.set('El abono supera el saldo');
    if (isTransfer && !v.reference.trim()) {
      return this.error.set('Ingresa el número de transferencia o referencia');
    }

    this.error.set('');
    this.printMsg.set('');
    this.saving.set(true);
    this.service
      .addPayment(
        this.id,
        {
          clientRequestId: this.requestId,
          amount,
          method: v.method as any,
          reference: isTransfer ? v.reference.trim() : undefined,
        },
        isTransfer ? this.voucher()[0] : undefined,
      )
      .subscribe({
        next: (o) => {
          this.order.set(o);
          const saved = o.payments.find((p: any) => p.clientRequestId === this.requestId);
          this.requestId = crypto.randomUUID();
          this.form.reset();
          this.voucher.set([]);
          this.saving.set(false);
          if (saved) this.printTicket('ABONO', saved.id);
        },
        error: (e) => {
          this.error.set(e.error?.message ?? 'No se pudo registrar el abono');
          this.saving.set(false);
        },
      });
  }
}