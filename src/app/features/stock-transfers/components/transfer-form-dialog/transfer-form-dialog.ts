import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { map, Observable } from 'rxjs';
import { Autocomplete } from '../../../../shared/components/autocomplete/autocomplete';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { QrScannerDialog } from '../../../../shared/components/qr-scanner-dialog/qr-scanner-dialog';
import { ScannedLabel } from '../../../../shared/utils/qr-label';
import { CreateTransferRequest, CreateTransferResponse, TransferLot, TransferNewDataResponse } from '../../types/stock-transfer.types';
import { ProductOption } from '../../../receipts/types/receipt.types';
import { StockTransfersService } from '../../services/stock-transfers.service';

interface Pick { lot: TransferLot; quantity: number | null; unitIds: string[] }
interface FormLine {
  product: ProductOption;
  lots: TransferLot[] | null;
  loadError: string | null;
  picks: Pick[];
  images: File[];
  lockedCodes: number[];      // números de lote fijados por QR; vacío = sin bloqueo
  lockWarning: string | null; // aviso si el lote escaneado no tiene stock / no existe
}

@Component({
  imports: [ReactiveFormsModule, DatePipe, Autocomplete, ImageUpload],
  selector: 'app-transfer-form-dialog',
  styleUrl: './transfer-form-dialog.css',
  templateUrl: './transfer-form-dialog.html',
})
export class TransferFormDialog {
  private readonly dialogRef = inject(DialogRef<CreateTransferResponse>);
  private readonly dialog = inject(Dialog);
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
      next: d => {
        this.options.set(d);
        this.loading.set(false);
        // Una sola sucursal de destino: se selecciona sola
        if (d.destinationBranches.length === 1) {
          this.destination.setValue(d.destinationBranches[0].id);
        }
      },
      error: err => { this.loading.set(false); this.error.set(this.message(err, 'No se pudieron cargar los datos iniciales')); },
    });
  }

  cancel() { if (!this.saving()) this.dialogRef.close(); }

  private patchLine(i: number, fn: (l: FormLine) => FormLine) {
    this.lines.update(list => list.map((l, k) => (k === i ? fn(l) : l)));
  }

  private newPick(l: FormLine, lot: TransferLot): Pick {
    if (this.isSerial(l)) {
      // Si el lote tiene un único equipo, se marca solo
      return { lot, quantity: null, unitIds: lot.units.length === 1 ? [lot.units[0].id] : [] };
    }
    return { lot, quantity: 1, unitIds: [] };
  }

  // ===== Escáner QR =====
  scan() {
    this.dialog.open<ScannedLabel>(QrScannerDialog).closed.subscribe(r => {
      if (r) this.onScanned(r);
    });
  }

  private onScanned(label: ScannedLabel) {
    this.error.set(null);

    const lotCode = Number(label.batch);
    if (!Number.isInteger(lotCode) || lotCode < 1) {
      this.error.set(`El número de lote del QR no es válido: "${label.batch}"`);
      return;
    }

    const sku = label.sku.trim().toUpperCase();
    this.api.searchProducts(sku).pipe(map(r => r.items)).subscribe({
      next: items => {
        const p = items.find(x => x.sku.trim().toUpperCase() === sku);
        if (!p) { this.error.set(`No se encontró el producto ${label.sku}`); return; }
        this.addProduct(p, lotCode);
      },
      error: e => this.error.set(this.message(e, 'No se pudo buscar el producto')),
    });
  }

  // ===== Productos y lotes =====
  addProduct(p: ProductOption, lotCode?: number) {
    this.showProductSearch.set(false);
    const idx = this.lines().findIndex(l => l.product.id === p.id);

    if (idx >= 0) {
      if (lotCode === undefined) {
        this.error.set('Ese producto ya está en la transferencia');
        return;
      }
      // mismo producto, otro lote escaneado: se agrega a los bloqueados
      this.error.set(null);
      this.patchLine(idx, l => ({
        ...l,
        lockedCodes: l.lockedCodes.includes(lotCode) ? l.lockedCodes : [...l.lockedCodes, lotCode],
      }));
      this.loadLots(p.id);
      return;
    }

    this.error.set(null);
    this.lines.update(list => [...list, {
      product: p, lots: null, loadError: null, picks: [], images: [],
      lockedCodes: lotCode === undefined ? [] : [lotCode],
      lockWarning: null,
    }]);
    this.loadLots(p.id);
  }

  loadLots(productId: string) {
    const idx = () => this.lines().findIndex(l => l.product.id === productId);
    this.patchLine(idx(), l => ({ ...l, lots: null, loadError: null }));
    this.api.getLots(productId).subscribe({
      next: lots => {
        this.patchLine(idx(), l => {
          const usable = lots.filter(x => x.available > 0);

          // Lotes escaneados: seleccionarlos automáticamente
          if (l.lockedCodes.length) {
            const missing = l.lockedCodes.filter(c => !usable.some(x => x.code === c));
            const picks = [...l.picks];
            for (const lot of usable.filter(x => l.lockedCodes.includes(x.code))) {
              if (!picks.some(p => p.lot.lotId === lot.lotId)) {
                picks.push(this.newPick(l, lot));
              }
            }
            return {
              ...l, lots, picks,
              lockWarning: missing.length
                ? `El lote #${missing.join(', #')} no tiene stock disponible en tu sucursal`
                : null,
            };
          }

          // Sin QR: autoselección si hay un solo lote usable
          const picks = usable.length === 1 && !l.picks.length
            ? [this.newPick(l, usable[0])]
            : l.picks;
          return { ...l, lots, picks, lockWarning: null };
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

  unlock(i: number) { this.patchLine(i, l => ({ ...l, lockedCodes: [], lockWarning: null })); }
  isVisibleLot(l: FormLine, lot: TransferLot) {
    return !l.lockedCodes.length || l.lockedCodes.includes(lot.code);
  }
  isLocked(l: FormLine, lot: TransferLot) { return l.lockedCodes.includes(lot.code); }

  toggleLot(i: number, lot: TransferLot) {
    this.patchLine(i, l => {
      if (this.pickOf(l, lot)) return { ...l, picks: l.picks.filter(p => p.lot.lotId !== lot.lotId) };
      if (lot.available <= 0) return l;
      return { ...l, picks: [...l.picks, this.newPick(l, lot)] };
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