import { Dialog } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, of, startWith, switchMap, tap } from 'rxjs';
import { SearchSelect } from '../../../../shared/components/search-select/search-select';
import { ClientBillingDialog } from '../../../clients/components/client-billing-dialog/client-billing-dialog';
import { ClientsService } from '../../../clients/services/clients.service';
import { BillingClient, BillingDialogResult } from '../../../clients/types/clients.types';
import { InvoicesService } from '../../../invoice/services/invoice.service';
import { PaymentMethodOption } from '../../../invoice/types/invoice.type';
import { ProductsService } from '../../../products/services/products.service';
import { Brand, NewDataResponse, ProductModel } from '../../../products/types/product.types';
import { SalesOrdersService } from '../../services/sales-orders.service';

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

@Component({
  selector: 'app-sales-order-form',
  imports: [ReactiveFormsModule, RouterLink, SearchSelect],
  templateUrl: './sales-order-form.html',
  styleUrl: './sales-order-form.css',
})
export class SalesOrderForm {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly orders = inject(SalesOrdersService);
  private readonly clients = inject(ClientsService);
  private readonly invoices = inject(InvoicesService);
  private readonly products = inject(ProductsService);
  private readonly router = inject(Router);
  private readonly dialog = inject(Dialog);

  /** Se reutilizan en los reintentos para no duplicar. */
  private readonly orderRequestId = crypto.randomUUID();
  private readonly paymentRequestId = crypto.randomUUID();
  private readonly term$ = new Subject<string>();

  readonly client = signal<BillingClient | null>(null);
  readonly results = signal<BillingClient[]>([]);
  readonly methods = signal<PaymentMethodOption[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');
  /** Con valor: el pedido ya se creó y solo falta el abono. */
  readonly orderId = signal('');

  // Selección rápida: escribe el texto en el producto activo
  readonly brands = signal<Brand[]>([]);
  readonly models = signal<ProductModel[]>([]);
  readonly brandControl = new FormControl<string | number | null>(null);
  readonly modelSearch = new FormControl('', { nonNullable: true });
  readonly activeLine = signal(0);
  readonly types = signal<NewDataResponse['types']>([]);
  readonly typeControl = new FormControl<string | number | null>(null);

  readonly form = this.fb.group({
    lines: this.fb.array([this.newLine()]),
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

    this.products.getNewData().subscribe({
      next: (d) => {
        this.brands.set(d.brands);
        this.types.set(d.types);
      },
      error: () => this.error.set('No se cargaron tipos ni marcas. Puedes escribir el producto a mano.'),
    });

    // Al elegir el tipo, se escribe si el producto activo está vacío
    this.typeControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const description = this.lines.at(this.activeLine()).controls.description;
      if (!description.value.trim()) description.setValue(this.typeName());
    });

    this.term$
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

    this.brandControl.valueChanges
      .pipe(
        tap(() => this.modelSearch.setValue('', { emitEvent: false })),
        switchMap((brand) =>
          brand === null || brand === ''
            ? of([] as ProductModel[])
            : this.modelSearch.valueChanges.pipe(
                startWith(''),
                debounceTime(300),
                switchMap((q) =>
                  this.products
                    .getModels(Number(brand), q.trim() || undefined)
                    .pipe(catchError(() => of([] as ProductModel[]))),
                ),
              ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.models.set(list));
  }

  get lines() {
    return this.form.controls.lines;
  }

  private newLine() {
    return this.fb.group({
      description: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(300)]],
      quantity: [1, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
      unitPrice: [0, [Validators.required, Validators.min(0.01)]],
    });
  }

  addLine() {
    this.lines.push(this.newLine());
    this.activeLine.set(this.lines.length - 1);
    this.clearPicker();
  }

  removeLine(i: number) {
    this.lines.removeAt(i);
    this.activeLine.set(this.lines.length - 1);
    this.clearPicker();
  }

  private clearPicker() {
    this.typeControl.setValue(null);
    this.brandControl.setValue(null);
  }

  search(term: string) {
    this.term$.next(term);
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

  initials(c: BillingClient) {
    return [c.firstName, c.lastName].map((p) => p?.trim().charAt(0) ?? '').join('').toUpperCase();
  }

  private typeName() {
    return this.types().find((t) => t.id === this.typeControl.value)?.name ?? '';
  }

  useModel(m: ProductModel) {
    const brand = this.brands().find((b) => b.id === Number(this.brandControl.value))?.name ?? '';
    const text = [this.typeName(), brand, m.name].filter(Boolean).join(' ');
    this.lines.at(this.activeLine()).controls.description.setValue(text);
  }

  total() {
    return round2(
      this.lines
        .getRawValue()
        .reduce((s, l) => s + round2(Number(l.quantity) * Number(l.unitPrice)), 0),
    );
  }

  balance() {
    return round2(this.total() - Number(this.form.controls.deposit.value));
  }

  save() {
    if (this.saving()) return;
    const c = this.client();
    const v = this.form.getRawValue();

    if (!c) return this.error.set('Elige un cliente.');
    if (this.form.invalid) return this.error.set('Revisa los productos, las cantidades y los precios.');
    if (this.balance() < 0) return this.error.set('El abono no puede superar el total.');

    this.error.set('');
    this.saving.set(true);
    if (this.orderId()) return this.pay(this.orderId());

    this.orders
      .create({
        clientRequestId: this.orderRequestId,
        customerId: c.id,
        customerName: this.name(c),
        notes: v.notes.trim() || undefined,
        lines: v.lines.map((l) => ({
          description: l.description.trim(),
          quantity: Number(l.quantity),
          unitPrice: round2(Number(l.unitPrice)),
        })),
      })
      .subscribe({
        next: (res) => {
          const id = res?.id;
          if (Number(v.deposit) <= 0) return this.done();
          if (!id) return this.fail('El pedido se creó, pero no llegó su id. No se registró el abono.');
          this.orderId.set(id);
          this.lines.disable();
          this.form.controls.notes.disable();
          this.pay(id);
        },
        error: (e) => this.fail(e.error?.message ?? 'No se pudo crear el pedido.'),
      });
  }

  private pay(id: string) {
    const v = this.form.getRawValue();
    if (Number(v.deposit) <= 0) return this.done();

    this.orders
      .addPayment(id, {
        clientRequestId: this.paymentRequestId,
        amount: round2(Number(v.deposit)),
        method: v.method as any,
        reference: v.reference.trim() || undefined,
      })
      .subscribe({
        next: () => this.done(),
        error: (e) =>
          this.fail(`El pedido se creó, pero el abono falló: ${e.error?.message ?? 'error'}`),
      });
  }

  private done() {
    this.router.navigate(['/pedidos']);
  }

  private fail(message: string | string[]) {
    this.error.set(Array.isArray(message) ? message.join(', ') : message);
    this.saving.set(false);
  }
}