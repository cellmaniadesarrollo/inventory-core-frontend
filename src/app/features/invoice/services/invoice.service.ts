import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { CorrectInvoiceRequest, CorrectInvoiceResponse, CreateCreditNoteRequest, CreateInvoiceRequest, DiscountOption, DocumentListQuery, DocumentListResponse, InvoiceCreated, InvoiceDetail, PaymentMethodListResponse, VatRateListResponse } from '../types/invoice.type';

@Injectable({ providedIn: 'root' })
export class InvoicesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/sri-invoices`;

  list(query: DocumentListQuery = {}) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) { if (v.length) params = params.set(k, v.join(',')); }
      else params = params.set(k, String(v));
    }
    return this.http.get<DocumentListResponse>(this.base, { params });
  }
  get(id: string) { return this.http.get<InvoiceDetail>(`${this.base}/${id}`); }
  create(body: CreateInvoiceRequest) { return this.http.post<InvoiceCreated>(this.base, body); }
  vatRates() { return this.http.get<VatRateListResponse>(`${this.base}/vat-rates`); }
  paymentMethods() { return this.http.get<PaymentMethodListResponse>(`${this.base}/payment-methods`); }
  discounts() { return this.http.get<DiscountOption[]>(`${this.base}/billing-discounts/available`); }
  correct(id: string, body: CorrectInvoiceRequest) { return this.http.post<CorrectInvoiceResponse>(`${this.base}/${id}/correct`, body); }
  createCreditNote(body: CreateCreditNoteRequest) { return this.http.post<InvoiceCreated>(`${this.base}/credit-notes`, body); }
  retry(id: string) { return this.http.post<{ id: string; statusCode: string }>(`${this.base}/${id}/retry`, {}); }
  print(id: string, format: 'FULL' | 'MINIMAL' = 'FULL') { return this.http.post<{ queued: boolean }>(`${this.base}/${id}/print`, { format });}
  pdf(id: string) { return this.http.get(`${this.base}/${id}/pdf`, { responseType: 'blob' }); }
}