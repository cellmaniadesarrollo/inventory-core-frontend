import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class PendingPaymentsBadge {
  private readonly http = inject(HttpClient);
  private request?: Subscription;
  private enabled = false;

  /** Proveedores con saldo pendiente */
  readonly count = signal(0);

  /** Lo llama el layout según el usuario vea o no el menú */
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled) return this.refresh();
    this.request?.unsubscribe();
    this.count.set(0);
  }

  refresh() {
    if (!this.enabled) return;
    this.request?.unsubscribe();
    this.request = this.http
      .get<{ receipts: number; suppliers: number }>(`${environment.apiUrl}/suppliers/payments/pending-count`)
      .subscribe({
        next: r => this.count.set(r.suppliers),
        error: () => { }, // el numerito nunca debe interrumpir al usuario
      });
  }
}
