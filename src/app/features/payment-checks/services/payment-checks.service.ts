import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { CheckPaymentRequest } from '../types/payment-check.types';

@Injectable({ providedIn: 'root' })
export class PaymentChecksService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/billing/payment-checks`;

  /** Marca un documento como revisado. Es definitivo: no existe endpoint para revertir. */
  check(body: CheckPaymentRequest) {
    return this.http.post<{ ok: boolean }>(this.base, body);
  }
}