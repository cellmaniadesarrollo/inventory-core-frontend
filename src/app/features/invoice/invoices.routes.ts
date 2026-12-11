import { Routes } from '@angular/router';
import { adminGuard } from '../../core/guards/admin.guard';
import { roleGuard } from '../../core/guards/role.guard';
import { ACCESS, MANAGEMENT_GROUPS } from '../../core/constants/groups';

export const INVOICES_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./page/invoice-list/invoice-list').then((m) => m.InvoiceList) },
  { path: 'nueva', loadComponent: () => import('./page/invoice-form/invoice-form').then((m) => m.InvoiceForm) },
  {
    path: 'servicios',
    canActivate: [roleGuard],
    data: { roles: ACCESS.invoices },
    loadComponent: () => import('./page/service-catalog/service-catalog').then((m) => m.ServiceCatalog),
  },
  {
    path: 'corregir/:id',
    canActivate: [adminGuard],
    loadComponent: () => import('./page/invoice-fix/invoice-fix').then((m) => m.InvoiceFix),
  },
  {
    path: 'notas-credito/nueva',
    canActivate: [adminGuard],
    loadComponent: () => import('./page/credit-note-form/credit-note-form').then((m) => m.CreditNoteForm),
  },
  {
    path: 'notas-credito/nueva/:id',
    canActivate: [adminGuard],
    loadComponent: () => import('./page/credit-note-form/credit-note-form').then((m) => m.CreditNoteForm),
  },
  {
    path: 'retornos/nuevo',
    canActivate: [roleGuard],
    data: { roles: MANAGEMENT_GROUPS },
    loadComponent: () => import('./page/return-form/return-form').then((m) => m.ReturnForm),
  },
  {
    path: 'retornos/nuevo/:id',
    canActivate: [roleGuard],
    data: { roles: MANAGEMENT_GROUPS },
    loadComponent: () => import('./page/return-form/return-form').then((m) => m.ReturnForm),
  },
];