import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { roleGuard } from './core/guards/role.guard';
import { ACCESS } from './core/constants/groups';

export const routes: Routes = [
    {
        path: 'login',
        loadComponent: () => import('./features/auth/login/login').then(m => m.Login),
    },
    {
        path: '',
        loadComponent: () => import('./layout/main-layout/main-layout').then(m => m.MainLayout),
        canActivate: [authGuard],
        children: [
            { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
            {
                path: 'dashboard',
                canActivate: [roleGuard],
                data: { roles: ACCESS.dashboard },
                loadComponent: () => import('./features/dashboard/dashboard').then(m => m.Dashboard),
            },
            {
                path: 'facturas',
                canActivate: [roleGuard],
                data: { roles: ACCESS.invoices },
                loadChildren: () => import('./features/invoice/invoices.routes').then((m) => m.INVOICES_ROUTES),
            },
            {
                path: 'revision-pagos',
                canActivate: [roleGuard],
                data: { roles: ACCESS.paymentChecks },
                loadChildren: () =>
                    import('./features/payment-checks/payment-checks.routes').then(m => m.PAYMENT_CHECKS_ROUTES),
            },
            {
                path: 'productos',
                canActivate: [roleGuard],
                data: { roles: ACCESS.products },
                loadChildren: () =>
                    import('./features/products/products.routes').then(m => m.PRODUCTS_ROUTES),
            },
            {
                path: 'proveedores',
                canActivate: [roleGuard],
                data: { roles: ACCESS.suppliers },
                loadChildren: () =>
                    import('./features/suppliers/suppliers.routes').then(m => m.SUPPLIERS_ROUTES),
            },
            {
                path: 'ingresos',
                canActivate: [roleGuard],
                data: { roles: ACCESS.receipts },
                loadChildren: () =>
                    import('./features/receipts/receipts.routes').then(m => m.RECEIPTS_ROUTES),
            },
            {
                path: 'movimientos',
                canActivate: [roleGuard],
                data: { roles: ACCESS.movements },
                loadChildren: () =>
                    import('./features/stock-vouchers/stock-vouchers.routes').then(m => m.STOCK_VOUCHERS_ROUTES),
            },
            {
                path: 'firmas',
                canActivate: [roleGuard],
                data: { roles: ACCESS.signature },
                loadChildren: () =>
                    import('./features/signature/signature.routes').then((m) => m.SIGNATURE_ROUTES),
            },
            {
                path: 'clientes',
                canActivate: [roleGuard],
                data: { roles: ACCESS.clients },
                loadChildren: () =>
                    import('./features/clients/clients.routes').then((m) => m.CLIENTS_ROUTES),
            },
            {
                path: 'shopify',
                canActivate: [roleGuard],
                data: { roles: ACCESS.shopify },
                loadChildren: () => import('./features/shopify/shopify.routes').then(m => m.SHOPIFY_ROUTES),
            },
            {
                path: 'transferencias',
                // canActivate: [roleGuard],
                // data: { roles: ACCESS.transfers }, // agregar `transfers` en core/constants/groups.ts (no vi ese archivo)
                loadChildren: () =>
                    import('./features/stock-transfers/stock-transfers.routes').then(m => m.STOCK_TRANSFERS_ROUTES),
            },
            {
                path: 'pedidos',
                canActivate: [roleGuard],
                data: { roles: ACCESS.invoices }, // por ahora, los mismos roles de facturas
                loadChildren: () =>
                    import('./features/sales-orders/sales-orders.routes').then(m => m.SALES_ORDERS_ROUTES),
            },
        ],
    },
    { path: '**', redirectTo: 'login' },
];