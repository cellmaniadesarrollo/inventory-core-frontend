import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { concatMap, forkJoin, from } from 'rxjs';
import { SalesOrdersService } from '../../../sales-orders/services/sales-orders.service';
import { ReceiptsService } from '../../services/receipts.service';

interface Product { id: string; sku: string; name: string; quantity: number }

@Component({
  selector: 'app-assign-order-dialog',
  templateUrl: './assign-order-dialog.html',
})
export class AssignOrderDialog {
  private readonly data = inject<{ id: string; code: number }>(DIALOG_DATA);
  private readonly ref = inject(DialogRef<boolean>);
  private readonly receipts = inject(ReceiptsService);
  private readonly orders = inject(SalesOrdersService);

  readonly code = this.data.code;
  readonly products = signal<Product[]>([]);
  readonly pending = signal<any[]>([]);
  readonly choices = signal<Record<string, string>>({}); // lineId -> productId
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  private changed = false;

  constructor() {
    forkJoin([this.receipts.getOne(this.data.id), this.orders.list()]).subscribe({
      next: ([receipt, list]) => {
        const map = new Map<string, Product>();
        for (const l of receipt.lines) {
          if (!l.product) continue;
          const p = map.get(l.product.id) ??
            { id: l.product.id, sku: l.product.sku, name: l.product.name, quantity: 0 };
          p.quantity += l.quantity;
          map.set(p.id, p);
        }
        this.products.set([...map.values()]);
        this.pending.set(
          list.items.flatMap((o) =>
            (o.pendingLines ?? []).map((l: any) => ({
              ...l, orderId: o.id, number: o.number, customerName: o.customerName,
            })),
          ),
        );
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(e.error?.message ?? 'No se pudieron cargar los datos');
        this.loading.set(false);
      },
    });
  }

  choose(lineId: string, productId: string) {
    this.choices.update((c) => ({ ...c, [lineId]: productId }));
  }

  save() {
    if (this.saving()) return;
    const selected = this.pending().filter((p) => this.choices()[p.lineId]);
    if (!selected.length) return this.error.set('Elige al menos un pedido');

    for (const product of this.products()) {
      const needed = selected
        .filter((p) => this.choices()[p.lineId] === product.id)
        .reduce((s, p) => s + p.quantity, 0);
      if (needed > product.quantity) {
        return this.error.set(`De "${product.name}" ingresaron ${product.quantity} y elegiste ${needed}`);
      }
    }

    this.error.set('');
    this.saving.set(true);
    from(selected)
      .pipe(
        concatMap((p) => {
          const product = this.products().find((x) => x.id === this.choices()[p.lineId])!;
          return this.orders.linkProduct(p.orderId, p.lineId, product);
        }),
      )
      .subscribe({
        next: () => (this.changed = true),
        error: (e) => {
          this.error.set(e.error?.message ?? 'No se pudo vincular. Cierra y revisa los pendientes.');
          this.saving.set(false);
        },
        complete: () => this.ref.close(true),
      });
  }

  close() {
    this.ref.close(this.changed);
  }
}