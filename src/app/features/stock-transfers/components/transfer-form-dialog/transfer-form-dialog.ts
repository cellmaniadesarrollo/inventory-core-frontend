import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Autocomplete } from '../../../../shared/components/autocomplete/autocomplete';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { CreateTransferRequest, CreateTransferResponse, TransferLot, TransferNewDataResponse } from '../../types/stock-transfer.types';
import { ProductOption } from '../../../receipts/types/receipt.types';
import { DialogRef } from '@angular/cdk/dialog';
import { StockTransfersService } from '../../services/stock-transfers.service';
import { map, Observable } from 'rxjs';
interface Pick { lot: TransferLot; quantity: number | null; unitIds: string[] }
interface FormLine {
  product: ProductOption;
  lots: TransferLot[] | null;
  loadError: string | null;
  picks: Pick[];
  images: File[];
}
@Component({
  imports: [ReactiveFormsModule, DatePipe, Autocomplete, ImageUpload],
  selector: 'app-transfer-form-dialog',
  styleUrl: './transfer-form-dialog.css',
  templateUrl: './transfer-form-dialog.html',
})
export class TransferFormDialog {
  private readonly dialogRef = inject(DialogRef<CreateTransferResponse>);
  private readonly api = inject(StockTransfersService);

  /** Una vez al abrir; se reutiliza en reintentos */
  private readonly clientRequestId = crypto.randomUUID();

  readonly options = signal<TransferNewDataResponse | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly showProductSearch = signal(true);

  readonly destination = new FormControl('', { nonNullable: true });
  readonly note = new FormControl('', { nonNullable: true });
  readonly lines = signal<FormLine[]>([]);

  readonly searchProducts = (term: string): Observable<ProductOption[]> =>
    this.api.searchProducts(term).pipe(map(r => r.items));
  readonly productLabel = (p: ProductOption) => p.name;
  readonly productSub = (p: ProductOption) =>
    [p.sku, p.quality, ...p.models.slice(0, 3).map(m => `${m.brand} ${m.name}`)].filter(Boolean).join(' · ');

  constructor() {
    this.api.getNewData().subscribe({
      next: d => { this.options.set(d); this.loading.set(false); },
      error: err => { this.loading.set(false); this.error.set(this.message(err, 'No se pudieron cargar los datos iniciales')); },
    });
  }

  cancel() { if (!this.saving()) this.dialogRef.close(); }

  private patchLine(i: number, fn: (l: FormLine) => FormLine) {
    this.lines.update(list => list.map((l, k) => (k === i ? fn(l) : l)));
  }

  // ===== Productos y lotes =====
  addProduct(p: ProductOption) {
    this.showProductSearch.set(false);
    if (this.lines().some(l => l.product.id === p.id)) {
      this.error.set('Ese producto ya está en la transferencia');
      return;
    }
    this.error.set(null);
    this.lines.update(list => [...list, { product: p, lots: null, loadError: null, picks: [], images: [] }]);
    this.loadLots(p.id);
  }

  loadLots(productId: string) {
    const idx = () => this.lines().findIndex(l => l.product.id === productId);
    this.patchLine(idx(), l => ({ ...l, lots: null, loadError: null }));
    this.api.getLots(productId).subscribe({
      next: lots => {
        this.patchLine(idx(), l => {
          const usable = lots.filter(x => x.available > 0);
          const picks = usable.length === 1 && !l.picks.length && l.product.trackingMode !== 'SERIAL'
            ? [{ lot: usable[0], quantity: 1, unitIds: [] }]
            : usable.length === 1 && !l.picks.length
              ? [{ lot: usable[0], quantity: null, unitIds: [] }]
              : l.picks;
          return { ...l, lots, picks };
        });
      },
      error: err => this.patchLine(idx(), l => ({
        ...l, lots: [], loadError: this.message(err, 'No se pudieron cargar los lotes'),
      })),
    });
  }

  removeLine(i: number) { this.lines.update(list => list.filter((_, k) => k !== i)); }
  isSerial(l: FormLine) { return l.product.trackingMode === 'SERIAL'; }
  pickOf(l: FormLine, lot: TransferLot) { return l.picks.find(p => p.lot.lotId === lot.lotId); }

  toggleLot(i: number, lot: TransferLot) {
    this.patchLine(i, l => {
      if (this.pickOf(l, lot)) return { ...l, picks: l.picks.filter(p => p.lot.lotId !== lot.lotId) };
      if (lot.available <= 0) return l;
      return { ...l, picks: [...l.picks, { lot, quantity: this.isSerial(l) ? null : 1, unitIds: [] }] };
    });
  }

  setQuantity(i: number, lotId: string, raw: string) {
    const n = raw === '' ? null : Number(raw);
    this.patchLine(i, l => ({ ...l, picks: l.picks.map(p => (p.lot.lotId === lotId ? { ...p, quantity: n } : p)) }));
  }

  isUnitPicked(p: Pick, unitId: string) { return p.unitIds.includes(unitId); }

  toggleUnit(i: number, lotId: string, unitId: string) {
    this.patchLine(i, l => ({
      ...l,
      picks: l.picks.map(p => p.lot.lotId !== lotId ? p : {
        ...p,
        unitIds: p.unitIds.includes(unitId) ? p.unitIds.filter(x => x !== unitId) : [...p.unitIds, unitId],
      }),
    }));
  }

  setImages(i: number, files: File[]) { this.patchLine(i, l => ({ ...l, images: files })); }

  pickQty(l: FormLine, p: Pick) { return this.isSerial(l) ? p.unitIds.length : (p.quantity ?? 0); }
  lineTotal(l: FormLine) { return l.picks.reduce((s, p) => s + this.pickQty(l, p), 0); }

  // ===== Guardado =====
  submit() {
    if (this.saving()) return;
    this.submitted.set(true);
    const err = this.validate();
    this.error.set(err);
    if (err) return;

    const lines: CreateTransferRequest['lines'] = [];
    const lineImages: File[][] = [];
    for (const l of this.lines()) {
      const serial = this.isSerial(l);
      l.picks.forEach((p, k) => {
        lines.push({
          lotId: p.lot.lotId,
          quantity: this.pickQty(l, p),
          ...(serial ? { unitIds: p.unitIds } : {}),
        });
        lineImages.push(k === 0 ? l.images : []); // fotos del producto en su primera línea
      });
    }
    const note = this.note.value.trim();
    const body: CreateTransferRequest = {
      clientRequestId: this.clientRequestId,
      destinationBranchId: this.destination.value,
      ...(note ? { note } : {}),
      lines,
    };

    this.saving.set(true);
    this.api.create(body, lineImages).subscribe({
      next: t => this.dialogRef.close(t), // replayed: true también es éxito
      error: e => { this.saving.set(false); this.error.set(this.message(e, 'No se pudo registrar la transferencia')); },
    });
  }

  private validate(): string | null {
    if (!this.destination.value) return 'Selecciona la sucursal de destino';
    if (this.note.value.length > 500) return 'La nota admite máximo 500 caracteres';
    const lines = this.lines();
    if (!lines.length) return 'Agrega al menos un producto';
    let total = 0;
    for (const [i, l] of lines.entries()) {
      const n = `Producto ${i + 1} (${l.product.name}): `;
      if (l.lots === null) return n + 'espera a que carguen los lotes';
      if (!l.picks.length) return n + 'elige al menos un lote';
      total += l.picks.length;
      for (const p of l.picks) {
        const code = `lote #${p.lot.code}`;
        if (this.isSerial(l)) {
          if (!p.unitIds.length) return `${n}marca al menos un equipo del ${code}`;
          if (p.unitIds.length > p.lot.available) return `${n}el ${code} solo tiene ${p.lot.available} disponible(s)`;
        } else {
          const q = p.quantity;
          if (q === null || !Number.isInteger(q) || q < 1) return `${n}la cantidad del ${code} debe ser un entero mayor o igual a 1`;
          if (q > p.lot.available) return `${n}el ${code} solo tiene ${p.lot.available} disponible(s)`;
        }
      }
    }
    if (total > 100) return 'Una transferencia admite hasta 100 líneas';
    return null;
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}
