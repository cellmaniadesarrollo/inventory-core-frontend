import { PaginationMeta } from '../../suppliers/types/supplier.types';

export type TransferStatus = 'SENT' | 'RECEIVED_OK' | 'RECEIVED_WITH_ISSUES';
export type TransferBox = 'OUTGOING' | 'INCOMING';
export type ReceiveBlock = 'ALREADY_RECEIVED' | 'NOT_DESTINATION';
export type ReceptionStatus = 'OK' | 'WITH_ISSUE';

export interface BranchRef { id: string; name: string }
export interface UserRef { id: string; name: string | null }

export const STOCK_TRANSFER_FIELDS = {
    data: 'data',
    photos: (i: number) => `photos_${i}`,
} as const;

// ===== Listado =====
export interface TransferListProduct {
    productId: string;
    sku: string | null;
    name: string | null;
    models: string[];
    quantity: number;
    photo: { id: string; url: string } | null; // firmada, caduca
}

export interface TransferListItem {
    id: string;
    code: number;
    status: TransferStatus;
    box: TransferBox;
    originBranch: BranchRef;
    destinationBranch: BranchRef;
    createdBy: UserRef | null;
    createdAt: string;
    receivedBy: UserRef | null;
    receivedAt: string | null;
    lineCount: number;
    totalQuantity: number;
    issueCount: number;
    products: TransferListProduct[];
    canReceive: boolean;
    receiveBlock: ReceiveBlock | null;
}

export interface ListTransfersQuery {
    page: number;
    limit: number;
    sortBy: 'createdAt' | 'code';
    sortDir: 'ASC' | 'DESC';
    box: '' | TransferBox;
    status: '' | TransferStatus;
    from: string;
    to: string;
    search: string;
}

export interface TransferListResponse { items: TransferListItem[]; meta: PaginationMeta }

// ===== Detalle =====
export interface TransferAttachment {
    id: string;
    stage: 'SEND' | 'RECEIVE';
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    url: string; // firmada, caduca
}

export interface TransferLine {
    id: string;
    lineNo: number;
    productId: string;
    productSku: string;
    lotId: string;
    lotCode: number;
    quantity: number;
    receptionStatus: ReceptionStatus | null;
    receptionNote: string | null;
    units: { unitId: string; serials: string[] }[];
    attachments: TransferAttachment[];
}

export interface TransferDetail {
    id: string;
    code: number;
    status: TransferStatus;
    originBranch: BranchRef;
    destinationBranch: BranchRef;
    note: string | null;
    createdById: string;
    createdBy: UserRef | null;
    createdAt: string;
    receivedBy: UserRef | null;
    receivedAt: string | null;
    receivedNote: string | null;
    canReceive: boolean;
    receiveBlock: ReceiveBlock | null;
    lines: TransferLine[];
}

export type ReceiveTransferResponse = TransferDetail & { replayed: boolean };

export interface ReceiveTransferRequest {
    clientRequestId: string;
    note?: string;
    lines: { lineId: string; status: ReceptionStatus; note?: string }[];
}

export interface TransferDetailDialogData { id: string; receive?: boolean }

// ===== Envío =====
export interface TransferNewDataResponse {
    originBranch: BranchRef;
    destinationBranches: BranchRef[];
}

export interface TransferLot {
    lotId: string;
    code: number;
    branchId: string;
    onHand: number;
    reserved: number;
    available: number;
    salePrice: string;
    warrantyDays: number;
    hasTax: boolean;
    priceIncludesTax: boolean;
    billableInSales: boolean;
    billableInRepairOrders: boolean;
    createdAt: string;
    units: { id: string; serials: string[] }[]; // vacío = por cantidad
}

export interface CreateTransferRequest {
    clientRequestId: string;
    destinationBranchId: string;
    note?: string;
    lines: { lotId: string; quantity: number; unitIds?: string[] }[];
}

export type CreateTransferResponse = Omit<TransferDetail, 'canReceive' | 'receiveBlock' | 'receivedBy' | 'receivedAt' | 'receivedNote' | 'createdBy'> & {
    replayed: boolean;
};