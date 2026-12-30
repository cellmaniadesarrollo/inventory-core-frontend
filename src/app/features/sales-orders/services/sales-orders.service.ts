import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { AddOrderPaymentPayload, CreateSalesOrderPayload } from '../types/sales-order.types';

@Injectable({ providedIn: 'root' })
export class SalesOrdersService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/sales-orders`;

  /** Sucursal donde imprime esta PC (001 o 002). */
  readonly establishment = signal(localStorage.getItem('printEstablishment') ?? '');

  setEstablishment(code: string) {
    this.establishment.set(code);
    localStorage.setItem('printEstablishment', code);
  }

  list() {
    return this.http.get<{ items: any[] }>(this.url);
  }

  create(body: CreateSalesOrderPayload) {
    return this.http.post<any>(this.url, body);
  }

  addPayment(id: string, body: AddOrderPaymentPayload, proof?: File) {
    const form = new FormData();
    form.append('data', JSON.stringify(body));
    if (proof) form.append('proof', proof);
    return this.http.post<any>(`${this.url}/${id}/payments`, form);
  }

  findOne(id: string) {
    return this.http.get<any>(`${this.url}/${id}`);
  }

  linkProduct(id: string, lineId: string, p: { id: string; sku: string; name: string }, lotId?: string) {
    return this.http.post<any>(`${this.url}/${id}/lines/${lineId}/link-product`, {
      productId: p.id, productSku: p.sku, productName: p.name, lotId,
    });
  }

  invoice(id: string, dto: {
    branchId: string; emissionPointId?: string;
    buyerIdTypeCode: string; buyerIdNumber: string; buyerName: string;
    buyerAddress?: string; buyerEmail?: string;
  }) {
    return this.http.post<any>(`${this.url}/${id}/invoice`, dto);
  }

  print(id: string, body: { type: 'PEDIDO' | 'ABONO'; paymentId?: string; copy?: boolean }) {
    return this.http.post<{ queued: boolean }>(`${this.url}/${id}/print`, body);
  }
}