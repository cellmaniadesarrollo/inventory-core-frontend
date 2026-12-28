import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    ListShopifyProductsQuery,
    ProductSearchOption,
    ProductSearchResponse,
    PublishFormResponse,
    PublishPayload,
    ShopifyProductsResponse,
    ShopifyProductsStatusRequest,
    ShopifyProductStatus,
    ShopifyPublishResult,
    ShopifyUnpublishResult,
} from '../types/shopify.types';
import { map } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ShopifyProductsService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify/products`;

    list(q: ListShopifyProductsQuery) {
        let params = new HttpParams()
            .set('limit', q.limit)
            .set('offset', q.offset);

        if (q.search) params = params.set('search', q.search);
        if (q.status) params = params.set('status', q.status);
        if (q.productTypeId) params = params.set('productTypeId', q.productTypeId);

        return this.http.get<ShopifyProductsResponse>(this.base, { params });
    }

    unpublish(productId: string) {
        return this.http.post<ShopifyUnpublishResult>(`${this.base}/${productId}/unpublish`, null);
    }

    statuses(productIds: string[]) {
        const body: ShopifyProductsStatusRequest = { productIds };
        return this.http.post<ShopifyProductStatus[]>(`${this.base}/status`, body);
    }

    search(term: string, limit = 20) {
        let params = new HttpParams().set('limit', limit);
        const s = term.trim().slice(0, 100);
        if (s) params = params.set('search', s); // vacío = últimos creados
        return this.http
            .get<ProductSearchResponse>(`${this.base}/search`, { params })
            .pipe(map(r => r.items.map((i): ProductSearchOption => ({ ...i, id: i.productId }))));
    }

    publishForm(productId: string) {
        return this.http.get<PublishFormResponse>(`${this.base}/${productId}/publish-form`);
    }

    publish(productId: string, payload: PublishPayload, files: File[]) {
        const fd = new FormData();
        fd.append('payload', JSON.stringify(payload));
        files.forEach(f => fd.append('files', f)); // mantén el nombre de campo que ya usaba tu publish anterior
        // sin Content-Type manual: el navegador agrega el boundary
        return this.http.post<ShopifyPublishResult>(`${this.base}/${productId}/publish`, fd);
    }
}