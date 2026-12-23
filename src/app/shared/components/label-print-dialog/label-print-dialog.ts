import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';
import { PRINTERS, PrinterType } from '../../types/label.types';
import { PrintJobsStore } from '../../services/print-jobs.service';

export interface LabelPrintItem {
  lotId: string;
  cant: number;
  label?: string;          // nombre del producto
  sku?: string | null;
  models?: string;         // "Samsung A54, Apple iPhone 12"
  lotCode?: number | null;
}

export interface LabelPrintDialogData {
  items: LabelPrintItem[];
  printer: PrinterType;    // ya no se elige aquí
}

interface Row {
  lotId: string;
  label: string;
  sku: string | null;
  models: string;
  cant: number;
  selected: boolean;
  lotCode: number | null;
}

const MAX_ITEMS = 50;
const MAX_CANT = 999;

@Component({
  selector: 'app-label-print-dialog',
  styleUrl: './label-print-dialog.css',
  templateUrl: './label-print-dialog.html',
})
export class LabelPrintDialog {
  private readonly jobs = inject(PrintJobsStore);
  private readonly dialogRef = inject(DialogRef<void>);
  private readonly input = inject<LabelPrintDialogData>(DIALOG_DATA);

  readonly printer = signal<PrinterType>(this.input.printer ?? 'ZEBRA');
  readonly printerLabel = computed(
    () => PRINTERS.find(p => p.value === this.printer())?.label ?? this.printer(),
  );
  readonly printing = signal(false);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>(
    this.input.items.map(i => ({
      lotId: i.lotId,
      label: i.label ?? i.lotId,
      sku: i.sku ?? null,
      models: i.models ?? '',
      cant: i.cant,
      selected: true,
      lotCode: i.lotCode ?? null,
    })),
  );

  readonly toPrint = computed(() => this.rows().filter(r => r.selected));
  readonly allSelected = computed(() => {
    const list = this.rows();
    return list.length > 0 && list.every(r => r.selected);
  });

  toggle(index: number) {
    this.rows.update(list => list.map((r, i) => (i === index ? { ...r, selected: !r.selected } : r)));
  }

  toggleAll() {
    const value = !this.allSelected();
    this.rows.update(list => list.map(r => ({ ...r, selected: value })));
  }

  onCant(index: number, event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    this.rows.update(list => list.map((r, i) => (i === index ? { ...r, cant: value } : r)));
  }

  print() {
    if (this.printing()) return;
    const pending = this.toPrint();
    if (!pending.length) {
      this.error.set('Marca al menos una línea para imprimir');
      return;
    }
    if (pending.length > MAX_ITEMS) {
      this.error.set(`Máximo ${MAX_ITEMS} etiquetas por solicitud`);
      return;
    }
    const invalid = pending.find(r => !Number.isInteger(r.cant) || r.cant < 1 || r.cant > MAX_CANT);
    if (invalid) {
      this.error.set(`La cantidad de "${invalid.label}" debe ser un entero entre 1 y ${MAX_CANT}`);
      return;
    }

    this.error.set(null);
    this.printing.set(true);

    this.jobs
      .create({ printer: this.printer(), items: pending.map(r => ({ lotId: r.lotId, cant: r.cant })) })
      .subscribe({
        next: () => this.dialogRef.close(),
        error: err => {
          this.printing.set(false);
          this.error.set(this.message(err, 'No se pudo encolar la impresión'));
        },
      });
  }

  close() {
    if (this.printing()) return;
    this.dialogRef.close();
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}