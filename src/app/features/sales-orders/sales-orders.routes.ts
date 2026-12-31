import { Routes } from '@angular/router';
import { SalesOrderDetail } from './pages/sales-order-detail/sales-order-detail';
import { SalesOrderForm } from './pages/sales-order-form/sales-order-form';
import { SalesOrderList } from './pages/sales-order-list/sales-order-list';

export const SALES_ORDERS_ROUTES: Routes = [
  { path: '', component: SalesOrderList },
  { path: 'nuevo', component: SalesOrderForm },
  { path: ':id', component: SalesOrderDetail },
];