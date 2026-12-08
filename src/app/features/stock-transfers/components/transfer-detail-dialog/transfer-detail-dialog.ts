import { Component, computed, inject, signal } from '@angular/core';
import { ReceiveTransferRequest, ReceptionStatus, TransferAttachment, TransferDetail, TransferDetailDialogData } from '../../types/stock-transfer.types';
import { DatePipe } from '@angular/common';
import { ImageUpload } from '../../../../shared/components/image-upload/image-upload';
import { StockTransfersService } from '../../services/stock-transfers.service';
import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, switchMap, tap } from 'rxjs';
import { ImageLightboxDialog, LightboxData } from '../../../../shared/components/image-lightbox-dialog/image-lightbox-dialog';
interface Reception { status: ReceptionStatus; note: string; images: File[] }

const STATUS_LABEL: Record<string, string> = {
  SENT: 'Enviada', RECEIVED_OK: 'Recibida', RECEIVED_WITH_ISSUES: 'Recibida con novedades',
};
const RECEPTION_LABEL: Record<string, string> = { OK: 'Conforme', WITH_ISSUE: 'Con novedad' };
const STAGE_LABEL: Record<string, string> = { SEND: 'Envío', RECEIVE: 'Recepción' };
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
@Component({
  imports: [DatePipe, ImageUpload],
  selector: 'app-transfer-detail-dialog',
  styleUrl: './transfer-detail-dialog.css',
  templateUrl: './transfer-detail-dialog.html',
})
export class TransferDetailDialog {
  private readonly api = inject(StockTransfersService);
  private readonly dialog = inject(Dialog);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly input = inject<TransferDetailDialogData>(DIALOG_DATA);

  readonly detail = signal<TransferDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  private readonly reloadTick = signal(0);
  private changed = false;

  // Recepción
  readonly receiving = signal(false);
  readonly saving = signal(false);
  readonly recv = signal<Record<string, Reception>>({});
  readonly recvNote = signal('');
  private clientRequestId = '';

  readonly canReceive = computed(() => !!this.detail()?.canReceive);

  constructor() {
    toObservable(computed(() => ({ t: this.reloadTick() })))
      .pipe(
        tap(() => { this.loading.set(true); this.error.set(null); }),
        switchMap(() =>
          this.api.getOne(this.input.id).pipe(
            catchError(err => {
              this.error.set(this.message(err, 'No se pudo cargar la transferencia.'));
              this.loading.set(false);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(d => {
        this.detail.set(d);
        this.loading.set(false);
        if (this.input.receive && d.canReceive && !this.receiving() && !this.changed) this.startReceive();
      });
  }

  reload() { this.reloadTick.update(n => n + 1); }
  close() { if (!this.saving()) this.dialogRef.close(this.changed); }

  statusLabel(s: string) { return STATUS_LABEL[s] ?? s; }
  receptionLabel(s: string | null) { return s ? (RECEPTION_LABEL[s] ?? s) : ''; }
  stageLabel(s: string) { return STAGE_LABEL[s] ?? s; }
  isUrl(u: string) { return u.startsWith('http'); }

  // ===== Fotos =====
  openPhoto(all: TransferAttachment[], a: TransferAttachment) {
    const valid = all.filter(x => this.isUrl(x.url));
    this.dialog.open<void, LightboxData>(ImageLightboxDialog, {
      data: {
        images: valid.map(x => ({ url: x.url, fileName: x.originalName })),
        startIndex: Math.max(0, valid.findIndex(x => x.id === a.id)),
      },
      backdropClass: 'bg-black/80', panelClass: 'max-w-full', maxWidth: '95vw', autoFocus: false,
    });
  }

  // ===== Recepción =====
  startReceive() {
    const d = this.detail();
    if (!d?.canReceive) return;
    this.clientRequestId = crypto.randomUUID(); // nuevo al abrir el formulario; se reutiliza en reintentos
    this.recv.set(Object.fromEntries(d.lines.map(l => [l.id, { status: 'OK' as ReceptionStatus, note: '', images: [] }])));
    this.recvNote.set('');
    this.error.set(null);
    this.receiving.set(true);
  }

  cancelReceive() { if (!this.saving()) { this.receiving.set(false); this.error.set(null); } }

  private patchRecv(lineId: string, c: Partial<Reception>) {
    this.recv.update(r => ({ ...r, [lineId]: { ...r[lineId], ...c } }));
  }
  setRecvStatus(lineId: string, s: ReceptionStatus) { this.patchRecv(lineId, { status: s }); }
  setRecvNote(lineId: string, v: string) { this.patchRecv(lineId, { note: v }); }
  setRecvImages(lineId: string, f: File[]) { this.patchRecv(lineId, { images: f }); }

  confirmReceive() {
    const d = this.detail();
    if (!d || this.saving()) return;
    const err = this.validateReceive(d);
    this.error.set(err);
    if (err) return;

    const r = this.recv();
    const note = this.recvNote().trim();
    const body: ReceiveTransferRequest = {
      clientRequestId: this.clientRequestId,
      ...(note ? { note } : {}),
      lines: d.lines.map(l => {
        const x = r[l.id];
        const n = x.note.trim();
        return { lineId: l.id, status: x.status, ...(n ? { note: n } : {}) };
      }),
    };
    const images = d.lines.map(l => r[l.id].images); // photos_<n> = posición en data.lines

    this.saving.set(true);
    this.api.receive(d.id, body, images).subscribe({
      next: res => {
        this.saving.set(false);
        this.receiving.set(false);
        this.changed = true;
        this.detail.set(res); // la respuesta es el detalle actualizado
        this.flash(res.replayed ? 'La recepción ya estaba registrada' : 'Recepción registrada');
      },
      error: e => {
        this.saving.set(false);
        this.error.set(this.message(e, 'No se pudo registrar la recepción'));
        if (e?.status === 409) { this.receiving.set(false); this.changed = true; this.reload(); } // ya recibida
      },
    });
  }

  private validateReceive(d: TransferDetail): string | null {
    const r = this.recv();
    if (this.recvNote().length > 500) return 'La nota admite máximo 500 caracteres';
    let bytes = 0;
    for (const l of d.lines) {
      const x = r[l.id];
      const n = `Línea ${l.lineNo}: `;
      if (x.status === 'WITH_ISSUE' && !x.note.trim()) return n + 'la novedad exige una nota';
      if (x.note.length > 500) return n + 'la nota admite máximo 500 caracteres';
      if (x.images.length > 5) return n + 'máximo 5 fotos';
      bytes += x.images.reduce((s, f) => s + f.size, 0);
    }
    if (bytes > MAX_TOTAL_BYTES) return 'Las fotos superan los 25 MB en total';
    return null;
  }

  private flash(text: string) {
    this.notice.set(text);
    setTimeout(() => this.notice.set(null), 5000);
  }

  private message(err: unknown, fallback: string): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}
