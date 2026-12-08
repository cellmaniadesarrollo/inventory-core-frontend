import { Routes } from '@angular/router';

export const STOCK_TRANSFERS_ROUTES: Routes = [
    {
        path: '',
        loadComponent: () => import('./pages/transfer-list/transfer-list').then(m => m.TransferList),
    },
];