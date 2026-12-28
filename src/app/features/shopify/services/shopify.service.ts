import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { ShopifyCredentialsData, ShopifyCredentialsStatus, UpsertShopifyCredentialsRequest } from '../types/shopify.types';

@Injectable({ providedIn: 'root' })
export class ShopifyService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify/credentials`;

    get() {
        return this.http.get<ShopifyCredentialsStatus>(this.base);
    }

    upsert(body: UpsertShopifyCredentialsRequest) {
        return this.http.put<ShopifyCredentialsData>(this.base, body);
    }

    setActive(isActive: boolean) {
        return this.http.patch<ShopifyCredentialsData>(`${this.base}/active`, { isActive });
    }
}