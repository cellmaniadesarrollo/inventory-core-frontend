import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { concatMap, forkJoin, from } from 'rxjs';
import { SalesOrdersService } from '../../../sales-orders/services/sales-orders.service';
import { ReceiptsService } from '../../services/receipts.service';

interface LotOption { lotId: string; lotCode: number; id: string; sku: string; name: string; available: number }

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
  readonly lots = signal<LotOption[]>([]);
  readonly pending = signal<any[]>([]);
  readonly choices = signal<Record<string, string>>({}); // lineId -> lotId
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  private changed = false;

  constructor() {
    forkJoin([this.receipts.getOne(this.data.id), this.orders.list()]).subscribe({
      next: ([receipt, list]) => {
        this.lots.set(
          receipt.lines.flatMap((l) =>
            l.product && l.lot
              ? [{
                  lotId: l.lot.id, lotCode: l.lot.code, available: l.lot.available,
                  id: l.product.id, sku: l.product.sku, name: l.product.name,
                }]
              : [],
          ),
        );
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

  choose(lineId: string, lotId: string) {
    this.choices.update((c) => ({ ...c, [lineId]: lotId }));
  }

  save() {
    if (this.saving()) return;
    const selected = this.pending().filter((p) => this.choices()[p.lineId]);
    if (!selected.length) return this.error.set('Elige al menos un pedido');

    for (const lot of this.lots()) {
      const needed = selected
        .filter((p) => this.choices()[p.lineId] === lot.lotId)
        .reduce((s, p) => s + p.quantity, 0);
      if (needed > lot.available) {
        return this.error.set(`El lote ${lot.lotCode} de "${lot.name}" tiene ${lot.available} disponible(s) y elegiste ${needed}`);
      }
    }

    this.error.set('');
    this.saving.set(true);
    from(selected)
      .pipe(
        concatMap((p) => {
          const lot = this.lots().find((x) => x.lotId === this.choices()[p.lineId])!;
          return this.orders.linkProduct(p.orderId, p.lineId, lot, lot.lotId);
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