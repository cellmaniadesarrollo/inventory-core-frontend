import { Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Observable } from 'rxjs';

export interface ConfirmDialogData {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;   // "Sí, eliminar"
  loadingLabel?: string;   // "Eliminando..."
  successLabel?: string;   // "Eliminado"
  tone?: 'danger' | 'primary';
  /** Se ejecuta al confirmar; el modal espera su resultado. */
  action: () => Observable<unknown>;
}

type Phase = 'idle' | 'loading' | 'success';
@Component({
  imports: [],
  selector: 'app-confirm-dialog',
  styleUrl: './confirm-dialog.css',
  templateUrl: './confirm-dialog.html',
})
export class ConfirmDialog {
  private readonly ref = inject(DialogRef<boolean>);
  readonly data = inject<ConfirmDialogData>(DIALOG_DATA);

  readonly phase = signal<Phase>('idle');
  readonly error = signal<string | null>(null);
  readonly danger = (this.data.tone ?? 'danger') === 'danger';

  confirm() {
    if (this.phase() !== 'idle') return;
    this.phase.set('loading');
    this.error.set(null);
    this.ref.disableClose = true; // no se puede cerrar mientras se procesa

    this.data.action().subscribe({
      next: () => {
        this.phase.set('success');
        setTimeout(() => this.ref.close(true), 800);
      },
      error: err => {
        this.phase.set('idle');
        this.ref.disableClose = false;
        this.error.set(this.message(err));
      },
    });
  }

  cancel() {
    if (this.phase() === 'idle') this.ref.close(false);
  }

  private message(err: unknown): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    if (e?.status === 0) return 'No se pudo conectar con el servidor';
    const msg = e?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo completar la acción');
  }
}
