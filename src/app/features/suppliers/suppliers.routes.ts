import { Routes } from '@angular/router';
import { SupplierPayments } from './pages/supplier-payments/supplier-payments';

export const SUPPLIERS_ROUTES: Routes = [
    {
        path: '',
        loadComponent: () =>
            import('./pages/supplier-list/supplier-list').then(m => m.SupplierList),
    },
    { path: 'pagos', component: SupplierPayments },
];