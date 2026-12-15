import { Routes } from '@angular/router';

export const PAYMENT_CHECKS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/payment-check-list/payment-check-list').then((m) => m.PaymentCheckList),
  },
];