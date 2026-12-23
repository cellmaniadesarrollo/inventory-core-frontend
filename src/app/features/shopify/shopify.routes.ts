import { Routes } from '@angular/router';

export const SHOPIFY_ROUTES: Routes = [
    {
        path: '',
        loadComponent: () =>
            import('./pages/shopify-credentials/shopify-credentials').then(m => m.ShopifyCredentials),
    },
    {
        path: 'productos',
        loadComponent: () =>
            import('./pages/shopify-products/shopify-products').then(m => m.ShopifyProducts),
    },
    {
        path: 'pedidos',
        loadComponent: () =>
            import('./pages/shopify-orders/shopify-orders').then(m => m.ShopifyOrders),
    },
];