import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { ShopifyCredentialsData, ShopifyCredentialsStatus, ShopifyEnvironment, UpsertShopifyCredentialsRequest } from '../types/shopify.types';

@Injectable({ providedIn: 'root' })
export class ShopifyService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/shopify/credentials`;

    private params(env: ShopifyEnvironment) {
        return new HttpParams().set('environment', env);
    }

    get(env: ShopifyEnvironment) {
        return this.http.get<ShopifyCredentialsStatus>(this.base, { params: this.params(env) });
    }

    upsert(body: UpsertShopifyCredentialsRequest) {
        return this.http.put<ShopifyCredentialsData>(this.base, body);
    }

    setActive(env: ShopifyEnvironment, isActive: boolean) {
        return this.http.patch<ShopifyCredentialsData>(`${this.base}/active`, { isActive }, { params: this.params(env) });
    }
}