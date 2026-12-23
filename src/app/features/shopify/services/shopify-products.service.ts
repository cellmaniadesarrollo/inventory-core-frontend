import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    ListShopifyProductsQuery,
    ProductSearchOption,
    ProductSearchResponse,
    PublishFormResponse,
    PublishPayload,
    ShopifyEnvironment,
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
            .set('environment', q.environment)
            .set('limit', q.limit)
            .set('offset', q.offset);

        if (q.search) params = params.set('search', q.search);
        if (q.status) params = params.set('status', q.status);
        if (q.productTypeId) params = params.set('productTypeId', q.productTypeId);

        return this.http.get<ShopifyProductsResponse>(`${environment.apiUrl}/shopify/products`, { params });
    }


    unpublish(productId: string, env: ShopifyEnvironment) {
        return this.http.post<ShopifyUnpublishResult>(
            `${this.base}/${productId}/unpublish`,
            null,
            { params: new HttpParams().set('environment', env) },
        );
    }
    statuses(env: ShopifyEnvironment, productIds: string[]) {
        const body: ShopifyProductsStatusRequest = { environment: env, productIds };
        return this.http.post<ShopifyProductStatus[]>(`${environment.apiUrl}/shopify/products/status`, body);
    }
    search(env: ShopifyEnvironment, term: string, limit = 20) {
        let params = new HttpParams().set('environment', env).set('limit', limit);
        const s = term.trim().slice(0, 100);
        if (s) params = params.set('search', s); // vacío = últimos creados
        return this.http
            .get<ProductSearchResponse>(`${environment.apiUrl}/shopify/products/search`, { params })
            .pipe(map(r => r.items.map((i): ProductSearchOption => ({ ...i, id: i.productId }))));
    }
    publishForm(productId: string, env: ShopifyEnvironment) {
        return this.http.get<PublishFormResponse>(
            `${environment.apiUrl}/shopify/products/${productId}/publish-form`,
            { params: new HttpParams().set('environment', env) },
        );
    }

    publish(productId: string, payload: PublishPayload, files: File[]) {
        const fd = new FormData();
        fd.append('payload', JSON.stringify(payload));
        files.forEach(f => fd.append('files', f)); // mantén el nombre de campo que ya usaba tu publish anterior
        // sin Content-Type manual: el navegador agrega el boundary
        return this.http.post<ShopifyPublishResult>(
            `${environment.apiUrl}/shopify/products/${productId}/publish`, fd,
        );
    }
}