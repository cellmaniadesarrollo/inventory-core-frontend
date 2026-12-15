export type PaymentCheckDocType = 'INVOICE' | 'RECEIPT';

export interface CheckPaymentRequest {
  documentType: PaymentCheckDocType;
  documentId: string;
  notes?: string;
}