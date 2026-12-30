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
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

@Component({
  selector: 'app-sales-order-form',
  imports: [ReactiveFormsModule, RouterLink, SearchSelect, ImageUpload],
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

  private readonly orderRequestId = crypto.randomUUID();
  private readonly paymentRequestId = crypto.randomUUID();
  private readonly term$ = new Subject<string>();
  /** Evita que limpiar los selectores borre los datos de la línea */
  private clearingPicker = false;

  readonly client = signal<BillingClient | null>(null);
  readonly results = signal<BillingClient[]>([]);
  readonly methods = signal<PaymentMethodOption[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly orderId = signal('');

  readonly types = signal<NewDataResponse['types']>([]);
  readonly brands = signal<Brand[]>([]);
  readonly models = signal<ProductModel[]>([]);
  readonly typeControl = new FormControl<string | number | null>(null);
  readonly brandControl = new FormControl<string | number | null>(null);
  readonly modelSearch = new FormControl('', { nonNullable: true });
  readonly activeLine = signal(0);
  readonly voucher = signal<File[]>([]);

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

    this.typeControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.clearingPicker) return;
      const line = this.lines.at(this.activeLine()).controls;
      line.partType.setValue(this.typeName());
      if (!line.description.value.trim()) line.description.setValue(this.typeName());
    });

    this.brandControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.clearingPicker) return;
      // Al cambiar de marca, el modelo anterior deja de valer
      this.lines.at(this.activeLine()).patchValue({
        brandId: this.brandControl.value ? Number(this.brandControl.value) : null,
        brandName: this.brandName(),
        modelId: null,
        modelName: '',
      });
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

    this.form.controls.method.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.voucher.set([]));
  }

  get lines() {
    return this.form.controls.lines;
  }

  private newLine() {
    return this.fb.group({
      description: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(300)]],
      quantity: [1, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
      unitPrice: [0, [Validators.required, Validators.min(0.01)]],
      brandId: this.fb.control<number | null>(null),
      brandName: [''],
      modelId: this.fb.control<number | null>(null),
      modelName: [''],
      partType: [''],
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
    this.clearingPicker = true;
    this.typeControl.setValue(null);
    this.brandControl.setValue(null);
    this.clearingPicker = false;
  }

  private typeName() {
    return this.types().find((t) => t.id === this.typeControl.value)?.name ?? '';
  }

  private brandName() {
    return this.brands().find((b) => b.id === Number(this.brandControl.value))?.name ?? '';
  }

  useModel(m: ProductModel) {
    const brand = this.brandName();
    const text = [this.typeName(), brand, m.name].filter(Boolean).join(' ');
    const line = this.lines.at(this.activeLine());
    line.patchValue({
      description: text,
      brandId: Number(this.brandControl.value),
      brandName: brand,
      modelId: Number(m.id),
      modelName: m.name,
    });
    if (this.typeName()) line.controls.partType.setValue(this.typeName());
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
        lines: v.lines.map((l) => ({
          description: l.description.trim(),
          quantity: Number(l.quantity),
          unitPrice: round2(Number(l.unitPrice)),
          brandId: l.brandId || undefined,
          brandName: l.brandName || undefined,
          modelId: l.modelId || undefined,
          modelName: l.modelName || undefined,
          partType: l.partType || undefined,
        })),
      })
      .subscribe({
        next: (res) => {
          const id = res?.id;
          if (Number(v.deposit) <= 0) return this.done(id);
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
    if (Number(v.deposit) <= 0) return this.done(id);

    this.orders
      .addPayment(id, {
        clientRequestId: this.paymentRequestId,
        amount: round2(Number(v.deposit)),
        method: v.method as any,
        reference: v.method === '20' ? v.reference.trim() : undefined,
      }, v.method === '20' ? this.voucher()[0] : undefined)
      .subscribe({
        next: () => this.done(id),
        error: (e) =>
          this.fail(`El pedido se creó, pero el abono falló: ${e.error?.message ?? 'error'}`),
      });
  }

  /** Imprime el ticket del pedido (con el abono inicial, si hubo) y vuelve a la lista. */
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