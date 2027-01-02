import { Dialog } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, map, of, switchMap } from 'rxjs';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { ClientBillingDialog } from '../../../clients/components/client-billing-dialog/client-billing-dialog';
import { ClientsService } from '../../../clients/services/clients.service';
import { BillingClient, BillingDialogResult } from '../../../clients/types/clients.types';
import { InvoicesService } from '../../../invoice/services/invoice.service';
import { PaymentMethodOption } from '../../../invoice/types/invoice.type';
import { StockVouchersService } from '../../../stock-vouchers/services/stock-vouchers.service';
import { SalesOrdersService } from '../../services/sales-orders.service';

// Igual que el backend (IVA_RATE)
const IVA = 15;
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

interface FoundProduct {
  id: string;
  name: string;
  sku?: string;
}

interface SaleLot {
  code: number | string;
  createdAt: string;
  available: number;
  salePrice: string;
  billableInSales?: boolean;
  hasTax?: boolean;
  priceIncludesTax?: boolean;
}

interface SaleLine {
  product: FoundProduct;
  lots: SaleLot[];
  stock: number;
  quantity: number;
}

@Component({
  selector: 'app-sales-order-stock-form',
  imports: [ReactiveFormsModule, RouterLink, ImageUpload],
  templateUrl: './sales-order-stock-form.html',
})
export class SalesOrderStockForm {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly orders = inject(SalesOrdersService);
  private readonly inventory = inject(StockVouchersService);
  private readonly clients = inject(ClientsService);
  private readonly invoices = inject(InvoicesService);
  private readonly router = inject(Router);
  private readonly dialog = inject(Dialog);

  private readonly orderRequestId = crypto.randomUUID();
  private readonly paymentRequestId = crypto.randomUUID();
  private readonly clientTerm$ = new Subject<string>();
  private readonly productTerm$ = new Subject<string>();

  readonly client = signal<BillingClient | null>(null);
  readonly results = signal<BillingClient[]>([]);
  readonly found = signal<FoundProduct[]>([]);
  readonly lines = signal<SaleLine[]>([]);
  readonly adding = signal(false);
  readonly methods = signal<PaymentMethodOption[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly orderId = signal('');
  readonly voucher = signal<File[]>([]);

  readonly form = this.fb.group({
    notes: ['', Validators.maxLength(500)],
    deposit: [0, Validators.min(0)],
    method: ['01'],
    reference: ['', Validators.maxLength(100)],
  });

  constructor() {
    this.invoices.paymentMethods().subscribe({
      next: (r) => this.methods.set(r.items),
      error: () => this.error.set('No se pudieron cargar las formas de pago.'),
    });

    this.clientTerm$
      .pipe(
        debounceTime(300),
        switchMap((t) =>
          t.trim().length < 2
            ? of(null)
            : this.clients.searchByText(t.trim()).pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((r) => this.results.set(r?.items ?? []));

    this.productTerm$
      .pipe(
        debounceTime(300),
        switchMap((t) =>
          t.trim().length < 2
            ? of([] as FoundProduct[])
            : this.inventory.searchProducts(t.trim(), 15).pipe(
                map((r: any) => (r?.items ?? r ?? []) as FoundProduct[]),
                catchError(() => {
                  this.error.set('No se pudo consultar el inventario.');
                  return of([] as FoundProduct[]);
                }),
              ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.found.set(list));

    this.form.controls.method.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.voucher.set([]));
  }

  searchProduct(term: string) {
    this.productTerm$.next(term);
  }

  addProduct(product: FoundProduct) {
    const existing = this.lines().findIndex((l) => l.product.id === product.id);
    if (existing >= 0) return this.setQuantity(existing, this.lines()[existing].quantity + 1);
    if (this.adding()) return;

    this.adding.set(true);
    this.error.set('');
    this.inventory.getLots(product.id).subscribe({
      next: (res: any) => {
        this.adding.set(false);
        // Mismo orden con el que el backend aparta: facturables, del más antiguo al más nuevo
        const lots = (res as SaleLot[])
          .filter((l) => l.billableInSales && l.available > 0)
          .sort(
            (a, b) => a.createdAt.localeCompare(b.createdAt) || Number(a.code) - Number(b.code),
          );
        const stock = lots.reduce((s, l) => s + l.available, 0);
        if (!stock) return this.error.set(`"${product.name}" no tiene stock para vender.`);
        this.lines.update((all) => [...all, { product, lots, stock, quantity: 1 }]);
      },
      error: () => {
        this.adding.set(false);
        this.error.set('No se pudo consultar el stock del producto.');
      },
    });
  }

  setQuantity(index: number, value: number) {
    this.lines.update((all) =>
      all.map((l, i) =>
        i === index
          ? { ...l, quantity: Math.min(Math.max(Math.trunc(value) || 1, 1), l.stock) }
          : l,
      ),
    );
  }

  removeLine(index: number) {
    this.lines.update((all) => all.filter((_, i) => i !== index));
  }

  /** Mismo cálculo que hace el backend al reservar: precio de cada lote, con IVA. */
  lineTotal(line: SaleLine) {
    let missing = line.quantity;
    let cents = 0;
    for (const lot of line.lots) {
      const take = Math.min(missing, lot.available);
      const price = Math.round(Number(lot.salePrice) * 100);
      const unit =
        lot.hasTax && !lot.priceIncludesTax ? Math.round((price * (100 + IVA)) / 100) : price;
      cents += unit * take;
      missing -= take;
      if (!missing) break;
    }
    return cents / 100;
  }

  search(term: string) {
    this.clientTerm$.next(term);
  }

  pick(c: BillingClient) {
    this.client.set(c);
    this.results.set([]);
  }

  newClient() {
    this.dialog.open<BillingDialogResult>(ClientBillingDialog).closed.subscribe((r) => {
      if (r?.client) this.pick(r.client);
    });
  }

  name(c: BillingClient) {
    return [c.firstName, c.lastName].filter(Boolean).join(' ');
  }

  total() {
    return round2(this.lines().reduce((s, l) => s + this.lineTotal(l), 0));
  }

  balance() {
    return round2(this.total() - Number(this.form.controls.deposit.value));
  }

  save() {
    if (this.saving() || this.adding()) return;
    const c = this.client();
    const v = this.form.getRawValue();

    if (!c) return this.error.set('Elige un cliente.');
    if (!this.lines().length) return this.error.set('Agrega al menos un producto del inventario.');
    if (Number(v.deposit) < 0 || this.balance() < 0) {
      return this.error.set('El abono no puede ser negativo ni superar el total.');
    }
    if (Number(v.deposit) > 0 && v.method === '20' && !v.reference.trim()) {
      return this.error.set('Ingresa el número de transferencia o referencia.');
    }

    this.error.set('');
    this.saving.set(true);
    if (this.orderId()) return this.pay(this.orderId());

    this.orders
      .create({
        clientRequestId: this.orderRequestId,
        customerId: c.id,
        customerName: this.name(c),
        notes: v.notes.trim() || undefined,
        lines: this.lines().map((l) => ({
          productId: l.product.id,
          description: l.product.name.slice(0, 300),
          quantity: l.quantity,
          unitPrice: round2(this.lineTotal(l) / l.quantity),
        })),
      })
      .subscribe({
        next: (res) => {
          const id = res?.id;
          if (Number(v.deposit) <= 0) return this.done(id);
          if (!id) return this.fail('El pedido se creó, pero no llegó su id. No se registró el abono.');
          this.orderId.set(id);
          this.form.controls.notes.disable();
          this.pay(id);
        },
        error: (e) => this.fail(e.error?.message ?? 'No se pudo crear el pedido.'),
      });
  }

  private pay(id: string) {
    const v = this.form.getRawValue();
    if (Number(v.deposit) <= 0) return this.done(id);

    this.orders
      .addPayment(
        id,
        {
          clientRequestId: this.paymentRequestId,
          amount: round2(Number(v.deposit)),
          method: v.method as any,
          reference: v.method === '20' ? v.reference.trim() : undefined,
        },
        v.method === '20' ? this.voucher()[0] : undefined,
      )
      .subscribe({
        next: () => this.done(id),
        error: (e) =>
          this.fail(`El pedido se creó, pero el abono falló: ${e.error?.message ?? 'error'}`),
      });
  }

  private done(id?: string) {
    const leave = () => this.router.navigate(['/pedidos']);
    if (!id) return void leave();

    this.orders.print(id, { type: 'PEDIDO' }).subscribe({
      next: leave,
      error: () => {
        alert('El pedido se guardó, pero no se pudo imprimir. Reimprímelo desde el detalle.');
        leave();
      },
    });
  }

  private fail(message: string | string[]) {
    this.error.set(Array.isArray(message) ? message.join(', ') : message);
    this.saving.set(false);
  }
}