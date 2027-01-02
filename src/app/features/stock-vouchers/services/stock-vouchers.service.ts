import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { CreateStockVoucherRequest, Employee, ListVouchersQuery, OrderSearchItem, STOCK_VOUCHER_FIELDS, StockLot, StockVoucherCreated, StockVoucherNewDataResponse, VoucherDetail, VoucherListItem, VoucherListResponse } from '../types/stock-voucher.types';
import { SearchProductsResponse } from '../../receipts/types/receipt.types';
import { map } from 'rxjs';

export interface SpareReturnItem {
    id: string;
    originVoucherId: string;
    quantity: number;
    reason: string | null;
    order: { number: number | null };
    product: { name: string; sku: string };
}

@Injectable({ providedIn: 'root' })
export class StockVouchersService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/stock-vouchers`;

    getNewData() {
        return this.http.get<StockVoucherNewDataResponse>(`${this.base}/new-data`);
    }
    /**
     * Multipart: `data` primero, luego los archivos.
     * `lineImages[i]` = fotos de la línea i del JSON (máx. 5 c/u). Sin Content-Type manual.
     */
    create(body: CreateStockVoucherRequest, lineImages: File[][] = []) {
        const fd = new FormData();
        fd.append(STOCK_VOUCHER_FIELDS.data, JSON.stringify(body));
        lineImages.forEach((files, i) => {
            for (const f of files) fd.append(STOCK_VOUCHER_FIELDS.photos(i), f, f.name);
        });
        return this.http.post<StockVoucherCreated>(this.base, fd);
    }

    getEmployees() {
        return this.http.get<Employee[]>(`${environment.apiUrl}/employees/basic`);
    }

    searchOrders(search: string, reasonId?: string) {
        let params = new HttpParams();
        const term = search.trim().slice(0, 100);
        if (term) params = params.set('search', term);
        if (reasonId) params = params.set('reasonId', reasonId);
        return this.http.get<OrderSearchItem[]>(`${environment.apiUrl}/inventory-orders/search`, { params });
    }


    getLots(productId: string) {
        return this.http.get<StockLot[]>(`${this.base}/products/${productId}/lots`);
    }
    // dentro de la clase:
    searchProducts(search: string, limit = 20) {
        let params = new HttpParams().set('limit', limit);
        const term = search.trim();
        if (term) params = params.set('search', term);
        return this.http.get<SearchProductsResponse>(`${environment.apiUrl}/receipts/products/search`, { params });
    }

    list(query: ListVouchersQuery, includeFilters = false) {
        let params = new HttpParams();
        for (const [key, value] of Object.entries(query)) {
            const v = typeof value === 'string' ? value.trim() : value;
            if (v !== '' && v !== null && v !== undefined) params = params.set(key, String(v));
        }
        if (includeFilters) params = params.set('includeFilters', 'true');
        return this.http.get<VoucherListResponse>(this.base, { params });
    }

    getOne(id: string) {
        return this.http.get<VoucherDetail>(`${this.base}/${id}`);
    }

    pendingReviewCount() {
        return this.http
            .get<{ meta: { total: number } }>(this.base, {
                params: { reviewStatus: 'PENDING', limit: 1 },
            })
            .pipe(map((r) => r.meta.total));
    }

    pendingReviewList() {
        return this.http.get<{ items: VoucherListItem[]; meta: { total: number } }>(this.base, {
            params: { reviewStatus: 'PENDING', limit: 20, sortBy: 'createdAt', sortDir: 'DESC' },
        });
    }

    review(
        id: string,
        body: { decision: 'ACCEPT' | 'REJECT'; note?: string },
        photos: File[] = [],
    ) {
        const fd = new FormData();
        fd.append('data', JSON.stringify(body));
        for (const f of photos) fd.append('photos_0', f, f.name);
        return this.http.patch<{ voucherId: string; status: string; returnVoucherId: string | null }>(
            `${this.base}/${id}/review`, fd,
        );
    }

    autoAcceptedList() {
        return this.http.get<{ items: VoucherListItem[]; meta: { total: number } }>(this.base, {
            params: { autoUnseen: 'true', limit: 20, sortBy: 'createdAt', sortDir: 'DESC' },
        });
    }

    markAutoSeen(ids: string[]) {
        return this.http.post<{ updated: number }>(`${this.base}/auto-seen`, { ids });
    }

    /** Repuestos quitados de una orden que esperan confirmación de retorno. */
    pendingReturns() {
        return this.http.get<{ items: SpareReturnItem[] }>(
            `${environment.apiUrl}/inventory-core/spare-cancellations`,
            { params: { status: 'PENDING', limit: 100 } },
        );
    }

    approveReturn(id: string, body: { reasonId: string; note?: string }) {
        return this.http.post(`${environment.apiUrl}/inventory-core/spare-cancellations/${id}/approve`, body);
    }

    rejectReturn(id: string, reason: string) {
        return this.http.post(`${environment.apiUrl}/inventory-core/spare-cancellations/${id}/reject`, { reason });
    }
}