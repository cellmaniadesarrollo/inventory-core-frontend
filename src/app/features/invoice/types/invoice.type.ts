export type DocKind = 'FACTURA' | 'NOTA_CREDITO' | 'NOTA_DEBITO' | 'RECIBO' | 'RETORNO';

export type InvoiceStatus =
  | 'BORRADOR'
  | 'FIRMADO'
  | 'RECIBIDO'
  | 'PPR'
  | 'AUT'
  | 'NAT'
  | 'DEVUELTO';
export interface DocumentProduct {
  id: string; sku: string; name: string; quantity: number; lotCode: number | null;
}
export interface DocumentItem {
  id: string;
  kind: DocKind;
  number: string;
  statusCode: string;
  issueDate: string;
  createdAt: string;
  buyerName: string;
  buyerIdNumber: string | null;
  buyerEmail: string | null;
  total: string;
  createdById: string | null;
  createdByName: string | null;
  branchId: string | null;
  branchName: string | null;
  reason: string | null;
  refId: string | null; // NC/ND: factura modificada · RETORNO: recibo devuelto
  refNumber: string | null;
  errorMessage: string | null;
  attempts: number | null;
  authorizationNumber: string | null;
  source: string;
  sourceId: string | null;
  linesCount: number;
  itemsCount: number;
  isChecked: boolean;
  checkedByName: string | null;
  checkedAt: string | null;
  checkNotes: string | null;
  canCheck: boolean;
  paymentMethods: string[];
  products: DocumentProduct[];
}

export interface DocumentListQuery {
  page?: number;
  limit?: number;
  search?: string;
  kinds?: DocKind[];
  statusCode?: string;
  source?: string;
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  createdById?: string;
  sortBy?: 'issueDate' | 'createdAt' | 'sequence' | 'total' | 'buyerName' | 'statusCode';
  sortDir?: 'ASC' | 'DESC';
  includeFilters?: boolean;
  checkStatus?: 'PENDING' | 'CHECKED';
  lotCode?: number;
}

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

export interface DocumentFilters {
  kinds: (FilterOption & { value: DocKind })[];
  statuses: FilterOption[];
  sources: FilterOption[];
  sortOptions: FilterOption[];
  createdBy: { id: string; name: string }[];
  branches: { id: string; name: string; count: number }[];
  ranges: { dateMin: string | null; dateMax: string | null };
}

export interface DocumentListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DocumentListResponse {
  items: DocumentItem[];
  meta: DocumentListMeta;
  filters?: DocumentFilters;
}

export interface InvoiceLineRequest {
  productId?: string; // producto de inventario (vacío en línea manual)
  lotId?: string;
  unitId?: string;
  mainCode: string;
  description: string;
  quantity: number;
  unitPrice: number; // SIN IVA
  discount?: number;
  vatRateCode: string; // código de sri_vat_rates
}

export interface InvoicePaymentRequest {
  methodCode: '01' | '15' | '16' | '17' | '18' | '19' | '20' | '21';
  amount: number;
  term?: number;
  timeUnit?: string;
}

export interface CreateInvoiceRequest {
  clientRequestId: string;
  branchId: string;
  emissionPointId?: string; // opcional: si no se envía, el backend usa el punto por defecto
  issueDate: string; // YYYY-MM-DD
  orderId?: string;
  buyerIdTypeCode: '04' | '05' | '06' | '07' | '08';
  buyerIdNumber: string;
  buyerName: string;
  buyerAddress?: string;
  buyerEmail?: string;
  lines: InvoiceLineRequest[];
  payments: InvoicePaymentRequest[];
  tip?: number;
  autoPrint?: boolean;
}

export interface Invoice {
  id: string;
  series: string;
  sequence: string;
  number: string; // 001-001-000000123
  accessKey: string | null;
  statusCode: InvoiceStatus;
  environmentCode: string;
  issueDate: string;
  buyerName: string;
  buyerIdNumber: string;
  buyerEmail: string | null;
  subtotal: string;
  totalDiscount: string;
  vatValue: string;
  total: string;
  authorizationNumber: string | null;
  lastErrorMessage: string | null;
  attempts: number;
  createdAt: string;
  createdByName: string | null;
  documentTypeCode: string; // '01' factura, '04' NC, '05' ND, etc.
  reason: string | null; // motivo (NC)
  modifiedDocumentId: string | null; // factura que modifica (NC)
  modifiedNumber?: string | null; // ver nota final
  source: string; // 'DIRECT' | 'ORDERS' ...
  sourceId: string | null;
  linesCount: number;
  itemsCount: number;
}

export interface DiscountOption {
  id: string;
  name: string;
  type: 'NORMAL' | 'CREDITO';
  valueKind: 'PERCENT' | 'AMOUNT';
  value: string; // decimal como string, igual que la entidad
}

export interface CreateDiscountRequest {
  name: string;
  type: 'NORMAL' | 'CREDITO';
  valueKind: 'PERCENT' | 'AMOUNT';
  value: number;
}

export interface InvoiceDetailLine {
  id: string;
  position: number;
  mainCode: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  lineTotal: string;
  vatRateCode?: string;
  creditedQuantity?: string; // ya devuelto por NC
  pendingQuantity?: string; // pendiente de devolver
}

export interface InvoiceDetail {
  id: string;
  series: string;
  sequence: string;
  statusCode: string;
  documentTypeCode?: string;
  issueDate?: string;
  buyerIdTypeCode: string | null;
  buyerIdNumber: string | null;
  buyerName: string;
  buyerAddress: string | null;
  buyerEmail: string | null;
  subtotal: string;
  totalDiscount: string;
  vatValue: string;
  total: string;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  sriMessages: unknown[] | null;
  lines: InvoiceDetailLine[];
}

export interface CorrectLineRequest {
  id: string;
  mainCode: string;
  description: string;
  unitPrice: number;
  vatRateCode: string;
}

export interface CorrectInvoiceRequest {
  buyerIdTypeCode: string;
  buyerIdNumber: string;
  buyerName: string;
  buyerAddress?: string;
  buyerEmail?: string;
  lines?: CorrectLineRequest[];
}

// Nota de crédito
export interface CreditNoteLineRequest {
  sourceLineId: string;
  quantity: number;
}

export interface CreateCreditNoteRequest {
  clientRequestId: string;
  modifiedDocumentId: string;
  issueDate: string; // YYYY-MM-DD
  reason: string;
  lines: CreditNoteLineRequest[];
  returnStock?: boolean;
}

export interface CorrectInvoiceResponse {
  id: string;
  signed: boolean;
}

export interface InvoiceCreated extends Invoice {
  replayed: boolean;
}

export interface VatRateOption {
  code: string;
  name: string;
  percentage: number;
}

export interface VatRateListResponse {
  items: VatRateOption[];
}

export interface PaymentMethodOption {
  code: string;
  name: string;
}

export interface PaymentMethodListResponse {
  items: PaymentMethodOption[];
}

export type PaymentCheckDocType = 'INVOICE' | 'RECEIPT';
export interface CheckPaymentRequest {
  documentType: PaymentCheckDocType;
  documentId: string;
  notes?: string;
}