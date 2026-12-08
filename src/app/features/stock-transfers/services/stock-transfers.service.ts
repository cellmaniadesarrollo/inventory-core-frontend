import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { SearchProductsResponse } from '../../receipts/types/receipt.types';
import {
    CreateTransferRequest, CreateTransferResponse, ListTransfersQuery, ReceiveTransferRequest,
    ReceiveTransferResponse, STOCK_TRANSFER_FIELDS, TransferDetail, TransferListResponse,
    TransferLot, TransferNewDataResponse,
} from '../types/stock-transfer.types';

@Injectable({ providedIn: 'root' })
export class StockTransfersService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/stock-transfers`; // prefijo sin confirmar

    list(query: ListTransfersQuery) {
        let params = new HttpParams();
        for (const [key, value] of Object.entries(query)) {
            const v = typeof value === 'string' ? value.trim() : value;
            if (v !== '' && v !== null && v !== undefined) params = params.set(key, String(v));
        }
        return this.http.get<TransferListResponse>(this.base, { params });
    }

    getOne(id: string) { return this.http.get<TransferDetail>(`${this.base}/${id}`); }
    getNewData() { return this.http.get<TransferNewDataResponse>(`${this.base}/new-data`); }
    getLots(productId: string) { return this.http.get<TransferLot[]>(`${this.base}/products/${productId}/lots`); }

    searchProducts(search: string, limit = 20) {
        let params = new HttpParams().set('limit', limit);
        const term = search.trim();
        if (term) params = params.set('search', term);
        return this.http.get<SearchProductsResponse>(`${environment.apiUrl}/receipts/products/search`, { params });
    }

    private multipart(body: unknown, images: File[][]) {
        const fd = new FormData();
        fd.append(STOCK_TRANSFER_FIELDS.data, JSON.stringify(body));
        images.forEach((files, i) => { for (const f of files) fd.append(STOCK_TRANSFER_FIELDS.photos(i), f, f.name); });
        return fd;
    }

    create(body: CreateTransferRequest, lineImages: File[][] = []) {
        return this.http.post<CreateTransferResponse>(this.base, this.multipart(body, lineImages));
    }

    receive(id: string, body: ReceiveTransferRequest, lineImages: File[][] = []) {
        return this.http.post<ReceiveTransferResponse>(`${this.base}/${id}/receive`, this.multipart(body, lineImages));
    }
}