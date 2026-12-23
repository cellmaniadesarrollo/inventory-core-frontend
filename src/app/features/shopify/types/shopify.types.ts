export type ShopifyEnvironment = 'development' | 'production';

export type ShopifyPublishStatus =
    | 'PUBLISHED'
    | 'DRAFT'
    | 'NOT_PUBLISHED'
    | 'UNPUBLISHED'
    | 'INCOMPLETE';

export type ShopifyListStatus = 'PUBLISHED' | 'DRAFT' | 'UNPUBLISHED';

export type ShopifyRequestState = 'PENDING' | 'FAILED' | null;

export type ShopifyListingStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
export type WeightUnit = 'GRAMS' | 'KILOGRAMS';
export type InventoryPolicy = 'DENY' | 'CONTINUE';

// TODO: ajusta a la forma real que devuelve el backend
export type ImageRef = { kind: 'erp' | 'shopify'; id: string };
export type UploadRef = { kind: 'upload'; fileIndex: number };

export interface GalleryEntry {
    ref: ImageRef;
    erpImageId: string | null; // null = imagen que solo existe en Shopify
    url: string | null;        // Shopify CDN (existente) o S3 firmada (nuevo)
}

// GET /shopify/products/search
export type SearchPublishStatus = 'NOT_PUBLISHED' | 'DRAFT' | 'UNPUBLISHED' | 'INCOMPLETE';

export interface ProductSearchItem {
    productId: string;
    sku: string;
    name: string;
    productTypeName: string;
    colorName: string | null;
    qualityName: string | null;
    models: { name: string; brand: string | null }[];
    basePrice: string | null;
    hasDescription: boolean;
    hasImage: boolean;
    imageUrl: string | null; // URL firmada, vence en 30 min
    publishStatus: SearchPublishStatus;
}

export interface ProductSearchResponse {
    items: ProductSearchItem[];
}

// El autocomplete exige `id`; se agrega a partir de productId
export type ProductSearchOption = ProductSearchItem & { id: string };

// Respuesta de PUT, GET y PATCH /shopify/credentials. Los secretos nunca se devuelven: solo flags has*.
export interface ShopifyCredentialsData {
    id: string;
    companyId: string;
    environment: ShopifyEnvironment;
    shopDomain: string;
    apiVersion: string;
    hasAdminAccessToken: boolean;
    hasWebhookSecret: boolean;
    hasStorefrontToken: boolean;
    manualGatewayNames: string[];
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}

// GET /shopify/credentials, con credenciales (configured: true)
export interface ShopifyCredentialsConfigured extends ShopifyCredentialsData {
    configured: true;
}

// GET /shopify/credentials, sin credenciales (configured: false). Llega con 200
export interface ShopifyCredentialsEmpty {
    configured: false;
    companyId: string;
    environment: ShopifyEnvironment;
    isActive: false;
    hasAdminAccessToken: false;
    hasWebhookSecret: false;
    hasStorefrontToken: false;
}

export type ShopifyCredentialsStatus = ShopifyCredentialsConfigured | ShopifyCredentialsEmpty;

// PUT /shopify/credentials. Al crear, adminAccessToken y webhookSecret son obligatorios.
// Al actualizar, los secretos son opcionales: si no se envían, se conservan.
export interface UpsertShopifyCredentialsRequest {
    environment: ShopifyEnvironment;
    shopDomain: string;
    apiVersion: string;
    adminAccessToken?: string;
    webhookSecret?: string;
    storefrontToken?: string;
    manualGatewayNames?: string[];
    isActive: boolean;
}

export interface ShopifyCredentialsDialogData {
    environment: ShopifyEnvironment;
    /** null = aún no existen credenciales (el modal abre en modo alta) */
    credentials: ShopifyCredentialsData | null;
}

// Conservado para el diálogo de publicar / despublicar
export interface ShopifyProductItem {
    id: string;
    sku: string;
    name: string;
    basePrice: string | null; // (asumido) puede venir null si el producto no tiene precio
    published: boolean;
    publishStatus: ShopifyPublishStatus;
    shopifyProductId: string | null; // (asumido) null si nunca se publicó
    lastSyncedAt: string | null;     // (asumido) null si nunca se sincronizó
}

export interface ShopifyMissingItem {
    code: 'description' | 'images' | string;
    label: string; // se muestra tal cual
}

// GET /shopify/products
export interface ShopifyListedProduct {
    productId: string;
    sku: string;
    name: string;
    basePrice: string | null;
    inventoryActive: boolean; // false = dado de baja en inventario
    productTypeId: string;
    productTypeName: string;
    publishStatus: ShopifyListStatus;
    shopifyProductId: string;
    lastSyncedAt: string | null;
    imageUrl: string | null; // URL firmada, válida 30 min
    missing: ShopifyMissingItem[]; // solo con datos si es DRAFT
}

export interface ShopifyProductsFilters {
    statuses: { value: ShopifyListStatus; label: string; count: number }[];
    productTypes: { id: string; name: string; count: number }[];
}

export interface ShopifyProductsResponse {
    total: number;
    items: ShopifyListedProduct[];
    filters: ShopifyProductsFilters;
}

export interface ListShopifyProductsQuery {
    environment: ShopifyEnvironment;
    search: string;
    status?: ShopifyListStatus;
    productTypeId?: string;
    limit: number;
    offset: number;
}

// POST /shopify/products/status
export interface ShopifyProductsStatusRequest {
    environment: ShopifyEnvironment;
    productIds: string[]; // 1 a 200 UUID
}

export interface ShopifyProductStatus {
    productId: string;
    publishStatus: ShopifyPublishStatus;
    requestState: ShopifyRequestState;
    shopifyProductId: string | null; // gid://shopify/Product/...
    lastSyncedAt: string | null;     // ISO
}

// GET /shopify/products/:id/publish-form → form
export interface PublishFormValues {
    title: string;
    descriptionHtml: string;
    vendor: string;
    productType: string;
    tags: string[];
    handle: string;
    status: ShopifyListingStatus;
    publicationIds: string[];
    locationId: string;            // '' = sin elegir
    price: string;
    compareAtPrice: string | null;
    cost: string | null;
    taxable: boolean;
    barcode: string | null;
    tracked: boolean;
    inventoryPolicy: InventoryPolicy;
    quantity: number;
    weight: { value: number; unit: WeightUnit } | null;
    requiresShipping: boolean;
    collectionIds: string[];
    images: ImageRef[];
}

export interface PublishFormResponse {
    product: { productId: string; sku: string; name: string; active: boolean };
    erp: {
        stock: number;
        basePrice: string | null;
        images: {
            id: string;
            fileName: string;
            isPrimary: boolean;
            sortOrder: number;
            url: string | null;
            inGallery: boolean;
        }[];
    };
    published: null | {
        publishStatus: 'PUBLISHED' | 'DRAFT' | 'UNPUBLISHED' | 'INCOMPLETE';
        shopifyProductId: string;
        handle: string | null;
        missing: ('description' | 'images')[];
        lastSyncedAt: string | null;
    };
    gallery: GalleryEntry[]; // mismo orden que form.images
    form: PublishFormValues;
    options: {
        locations: { id: string; name: string; fulfillsOnlineOrders: boolean }[];
        publications: { id: string; name: string }[];
        collections: { id: string; title: string }[];
        statuses: ShopifyListingStatus[];
        inventoryPolicies: InventoryPolicy[];
        weightUnits: WeightUnit[];
    };
}

// payload del POST: el backend rechaza cualquier campo extra (sin sku)
export interface PublishPayload
    extends Omit<PublishFormValues, 'handle' | 'descriptionHtml' | 'vendor' | 'productType' | 'images'> {
    environment: ShopifyEnvironment;
    handle?: string;          // omitir si está vacío ('' falla la validación)
    descriptionHtml?: string; // omitir si está vacío (no borra la de Shopify)
    vendor?: string;
    productType?: string;
    images: (ImageRef | UploadRef)[];
}

// POST /shopify/products/:id/publish
export interface ShopifyPublishResult {
    productId: string;
    shopifyProductId: string;
    handle: string;
    publishStatus: 'PUBLISHED' | 'DRAFT' | 'UNPUBLISHED';
    stockSent: number | null; // null si tracked = false
    priceSent: string;
    images: { total: number; added: number; removed: number };
}

// POST /shopify/products/:productId/unpublish
export interface ShopifyUnpublishResult {
    productId: string;
    publishStatus: ShopifyPublishStatus;
}

// Ahora el producto es opcional: sin producto, el diálogo muestra el buscador
export interface ShopifyPublishDialogData {
    environment: ShopifyEnvironment;
    product?: ShopifyProductItem;
}

export const publishSummary = (r: ShopifyPublishResult) =>
    `Stock ${r.stockSent ?? 'sin control'}, precio $${r.priceSent}, imágenes: ${r.images.total} (${r.images.added} nuevas, ${r.images.removed} quitadas).`;


// ── Webhooks ──
export type WebhookTopic = 'ORDERS_CREATE' | 'ORDERS_PAID' | 'ORDERS_UPDATED' | 'ORDERS_CANCELLED';
export type WebhookState = 'ACTIVE' | 'INCOMPLETE' | 'INACTIVE';

export interface WebhookRegisterResponse {
    callbackUrl: string;
    results: { topic: WebhookTopic; action: 'CREATED' | 'UPDATED' | 'UNCHANGED' }[];
}

export interface WebhookStatusResponse {
    expectedUrl: string;
    state: WebhookState;
    topics: { topic: WebhookTopic; registered: boolean; callbackUrl: string | null; upToDate: boolean }[];
}

// ── Órdenes ──
export type OrderFilter = 'AWAITING_PAYMENT' | 'PAID' | 'TO_FULFILL' | 'CANCELLED' | 'REFUNDED';
export type PaymentState = 'AWAITING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'OTHER';

export interface ShopifyOrderLine {
    title: string;
    variantTitle: string | null;
    sku: string | null;
    quantity: number;
    price: string;
    productId: string | null; // null = no está en el ERP
}

export interface ShopifyOrder {
    id: string;
    shopifyOrderId: string;
    name: string;
    customerName: string | null;
    email: string | null;
    phone: string | null;
    currency: string;
    totalPrice: string;
    financialStatus: string;
    fulfillmentStatus: 'partial' | 'fulfilled' | null;
    paymentState: PaymentState;
    paymentGateways: string[];
    isManualPayment: boolean;
    cancelledAt: string | null;
    createdAt: string;
    itemsCount: number;
    hasUnlinkedLines: boolean;
    lines: ShopifyOrderLine[];
}

export interface ShopifyOrdersResponse {
    total: number;
    counts: { awaitingPayment: number; paid: number; toFulfill: number; cancelled: number; refunded: number; all: number };
    items: ShopifyOrder[];
}

export interface ListShopifyOrdersQuery {
    environment: ShopifyEnvironment;
    filter?: OrderFilter;
    search: string;
    limit: number;
    offset: number;
}


export interface OrdersSyncResult {
    alreadyRunning: boolean;
    from?: string;
    fetched?: number;
    upserted?: number;
    skipped?: number;
    failed?: number;
    truncated?: boolean;
    protectedFields?: 'OK' | 'BLOCKED';
}

export interface OrdersSyncStatus {
    lastRunAt: string | null;
    lastRunStatus: 'OK' | 'FAILED' | null;
    lastError: string | null;
    cursor: string | null;
    protectedFields: 'OK' | 'BLOCKED' | null;
    running: boolean;
}

export interface OrderDetail {
    id: string;
    shopifyOrderId: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    customer: { name: string | null; email: string | null; phone: string | null };
    shippingAddress: {
        name?: string; phone?: string; address1?: string; address2?: string | null;
        city?: string; province?: string; country?: string; zip?: string;
    } | null;
    note: string | null;
    currency: string;
    totals: { subtotal: string; shipping: string; tax: string; total: string };
    financialStatus: string;
    fulfillmentStatus: 'partial' | 'fulfilled' | null;
    paymentState: PaymentState;
    paymentGateways: string[];
    isManualPayment: boolean;
    cancelledAt: string | null;
    cancelReason: string | null;
    paymentConfirmation: { at: string; byUserId: string | null } | null;
    shipment: {
        at: string; byUserId: string | null;
        trackingNumber: string | null; trackingCompany: string | null; trackingUrl: string | null;
    } | null;
    actions: { canConfirmPayment: boolean; canFulfill: boolean };
    lines: {
        title: string; variantTitle: string | null; sku: string | null;
        quantity: number; price: string; lineTotal: string;
        productId: string | null; erpName: string | null;
    }[];
}

export interface FulfillBody {
    trackingNumber?: string;
    trackingCompany?: string;
    trackingUrl?: string;
    notifyCustomer?: boolean;
}

export interface ShopifyOrderDialogData {
    environment: ShopifyEnvironment;
    orderId: string; // id interno (uuid), no el shopifyOrderId
}