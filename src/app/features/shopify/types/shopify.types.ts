export type ShopifyEnvironment = 'development' | 'production';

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
    isActive: boolean;
}

export interface ShopifyCredentialsDialogData {
    environment: ShopifyEnvironment;
    /** null = aún no existen credenciales (el modal abre en modo alta) */
    credentials: ShopifyCredentialsData | null;
}
export type ShopifyPublishStatus = 'PUBLISHED' | 'UNPUBLISHED' | 'NOT_PUBLISHED';

// GET /shopify/products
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

export interface ShopifyProductsResponse {
    total: number;
    items: ShopifyProductItem[];
}

export interface ListShopifyProductsQuery {
    environment: ShopifyEnvironment;
    search: string;
    limit: number;
    offset: number;
}

// POST /shopify/products/:productId/publish
export interface ShopifyPublishResult {
    productId: string;
    shopifyProductId: string;
    publishStatus: ShopifyPublishStatus;
    stockSent: number;
    priceSent: string;
    imagesUploaded: number;
}

// POST /shopify/products/:productId/unpublish
export interface ShopifyUnpublishResult {
    productId: string;
    publishStatus: ShopifyPublishStatus;
}

export interface ShopifyPublishDialogData {
    environment: ShopifyEnvironment;
    product: ShopifyProductItem;
}