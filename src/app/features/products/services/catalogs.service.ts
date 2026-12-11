import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment'; // ajusta la ruta
import { CatalogKey } from '../types/catalog.types';
import { CatalogItem } from '../types/product.types';

@Injectable({ providedIn: 'root' })
export class CatalogsService {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/inventory-core/catalogs`;

    create(catalog: CatalogKey, body: Record<string, unknown>): Observable<CatalogItem> {
        return this.http.post<CatalogItem>(`${this.base}/${catalog}`, body);
    }

    remove(catalog: CatalogKey, id: string): Observable<{ id: string; deleted: boolean }> {
        return this.http.delete<{ id: string; deleted: boolean }>(`${this.base}/${catalog}/${id}`);
    }
}