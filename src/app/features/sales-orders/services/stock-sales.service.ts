import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

// AJUSTAR: nombres de campos según lo que devuelva el inventario
export interface StockProduct {
  id: string;
  sku?: string;
  name: string;
  price: number;
  stock: number;
}

export interface StockOrderRequest {
  clientRequestId: string;
  customerId: BillingCustomerId;
  customerName: string;
  notes?: string;
  lines: { productId: string; description: string; quantity: number; unitPrice: number }[];
}

type BillingCustomerId = any; // mismo tipo que BillingClient['id']

@Injectable({ providedIn: 'root' })
export class StockSalesService {
  private readonly http = inject(HttpClient);

  // AJUSTAR: usar la misma URL base que SalesOrdersService
  private readonly productsUrl = '/products/stock';
  private readonly ordersUrl = '/sales-orders/from-stock';

  search(term: string): Observable<{ items: StockProduct[] }> {
    return this.http.get<{ items: StockProduct[] }>(this.productsUrl, { params: { search: term } });
  }

  /** El backend debe validar y descontar el stock en la misma transacción. */
  create(body: StockOrderRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(this.ordersUrl, body);
  }
}