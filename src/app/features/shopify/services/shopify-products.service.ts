import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    ListShopifyProductsQuery,
    ShopifyEnvironment,
    ShopifyProductsResponse,
    ShopifyPublishResult,
    ShopifyUnpublishResult,
} from '../types/shopify.types';

@Injectable({ providedIn: 'root' })
export class ShopifyProductsService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify/products`;

    list(query: ListShopifyProductsQuery) {
        let params = new HttpParams();
        for (const [key, value] of Object.entries(query)) {
            const v = typeof value === 'string' ? value.trim() : value;
            if (v !== '' && v !== null && v !== undefined) params = params.set(key, String(v));
        }
        return this.http.get<ShopifyProductsResponse>(this.base, { params });
    }

    /** Publica o actualiza precio/stock. Sin imágenes = solo actualiza. */
    publish(productId: string, env: ShopifyEnvironment, images: File[]) {
        const fd = new FormData();
        fd.append('environment', env); // campos de texto antes que los archivos
        for (const file of images) fd.append('images', file);
        return this.http.post<ShopifyPublishResult>(`${this.base}/${productId}/publish`, fd);
    }

    unpublish(productId: string, env: ShopifyEnvironment) {
        return this.http.post<ShopifyUnpublishResult>(
            `${this.base}/${productId}/unpublish`,
            null,
            { params: new HttpParams().set('environment', env) },
        );
    }
}