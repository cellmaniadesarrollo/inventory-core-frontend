import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';

export interface IncomingSpare {
  partRequestId: number;
  description: string;
  quantity: number;
  unitCost: string;
  supplierName: string;
  supplierIdentification: string | null;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class IncomingSparesService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/incoming-spares`;

  pending() {
    return this.http.get<IncomingSpare[]>(`${this.url}/pending`);
  }

  assign(partRequestId: number, receiptId: string, lotId: string) {
    return this.http.post(`${this.url}/${partRequestId}/assign`, { receiptId, lotId });
  }
}