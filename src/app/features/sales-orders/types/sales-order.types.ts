export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CARD' | 'CHECK' | 'OTHER';

export interface OrderLinePayload {
  brandId?: number;
  brandName?: string;
  modelId?: number;
  modelName?: string;
  productId?: string;
  description: string;
  quantity: number;
  /** IVA incluido, máximo 2 decimales */
  unitPrice: number;
}

export interface CreateSalesOrderPayload {
  clientRequestId: string;
  customerId: string;
  customerName: string;
  notes?: string;
  lines: OrderLinePayload[];
}

export interface AddOrderPaymentPayload {
  clientRequestId: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
}