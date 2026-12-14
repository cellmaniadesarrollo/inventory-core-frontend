import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
    CreateManualBrandRequest, CreateManualBrandResponse,
    CreateManualModelRequest, CreateManualModelResponse,
} from '../types/manual-catalog.types';

@Injectable({ providedIn: 'root' })
export class ManualCatalogService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/catalog-scraper`;

    createBrand(body: CreateManualBrandRequest) {
        return this.http.post<CreateManualBrandResponse>(`${this.base}/brands`, body);
    }

    createModel(body: CreateManualModelRequest) {
        return this.http.post<CreateManualModelResponse>(`${this.base}/models`, body);
    }
}