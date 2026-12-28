import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    FulfillBody,
    ListShopifyOrdersQuery, OrderDetail, OrdersSyncResult, OrdersSyncStatus, ShopifyOrdersResponse,
    WebhookRegisterResponse, WebhookStatusResponse,
} from '../types/shopify.types';

@Injectable({ providedIn: 'root' })
export class ShopifyOrdersService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify`;

    webhookStatus() {
        return this.http.get<WebhookStatusResponse>(`${this.base}/webhooks/status`);
    }

    registerWebhooks() {
        return this.http.post<WebhookRegisterResponse>(`${this.base}/webhooks/register`, null);
    }

    listOrders(q: ListShopifyOrdersQuery) {
        let params = new HttpParams().set('limit', q.limit).set('offset', q.offset);
        if (q.filter) params = params.set('filter', q.filter);
        if (q.search) params = params.set('search', q.search);
        return this.http.get<ShopifyOrdersResponse>(`${this.base}/orders`, { params });
    }

    syncOrders() {
        return this.http.post<OrdersSyncResult>(`${this.base}/orders/sync`, null);
    }

    syncStatus() {
        return this.http.get<OrdersSyncStatus>(`${this.base}/orders/sync-status`);
    }

    orderDetail(id: string) {
        return this.http.get<OrderDetail>(`${this.base}/orders/${id}`);
    }

    confirmPayment(id: string) {
        return this.http.post<OrderDetail>(`${this.base}/orders/${id}/confirm-payment`, null);
    }

    fulfill(id: string, body: FulfillBody) {
        return this.http.post<OrderDetail>(`${this.base}/orders/${id}/fulfill`, body);
    }
}