import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    FulfillBody,
    ListShopifyOrdersQuery, OrderDetail, OrdersSyncResult, OrdersSyncStatus, ShopifyEnvironment, ShopifyOrdersResponse,
    WebhookRegisterResponse, WebhookStatusResponse,
} from '../types/shopify.types';

@Injectable({ providedIn: 'root' })
export class ShopifyOrdersService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify`;

    private env(e: ShopifyEnvironment) { return new HttpParams().set('environment', e); }

    webhookStatus(e: ShopifyEnvironment) {
        return this.http.get<WebhookStatusResponse>(`${this.base}/webhooks/status`, { params: this.env(e) });
    }

    registerWebhooks(e: ShopifyEnvironment) {
        return this.http.post<WebhookRegisterResponse>(`${this.base}/webhooks/register`, null, { params: this.env(e) });
    }

    listOrders(q: ListShopifyOrdersQuery) {
        let params = this.env(q.environment).set('limit', q.limit).set('offset', q.offset);
        if (q.filter) params = params.set('filter', q.filter);
        if (q.search) params = params.set('search', q.search);
        return this.http.get<ShopifyOrdersResponse>(`${this.base}/orders`, { params });
    }
    syncOrders(e: ShopifyEnvironment) {
        return this.http.post<OrdersSyncResult>(`${this.base}/orders/sync`, null, { params: this.env(e) });
    }

    syncStatus(e: ShopifyEnvironment) {
        return this.http.get<OrdersSyncStatus>(`${this.base}/orders/sync-status`, { params: this.env(e) });
    }
    orderDetail(id: string, e: ShopifyEnvironment) {
        return this.http.get<OrderDetail>(`${this.base}/orders/${id}`, { params: this.env(e) });
    }

    confirmPayment(id: string, e: ShopifyEnvironment) {
        return this.http.post<OrderDetail>(`${this.base}/orders/${id}/confirm-payment`, null, { params: this.env(e) });
    }

    fulfill(id: string, e: ShopifyEnvironment, body: FulfillBody) {
        return this.http.post<OrderDetail>(`${this.base}/orders/${id}/fulfill`, body, { params: this.env(e) });
    }
}