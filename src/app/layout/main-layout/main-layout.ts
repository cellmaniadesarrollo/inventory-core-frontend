import { Component, computed, effect, HostListener, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ACCESS } from '../../core/constants/groups';
import { ThemeToggle } from '../../shared/components/theme-toggle/theme-toggle/theme-toggle';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { NgTemplateOutlet } from '@angular/common';
import { environment } from '../../../environments/environment';
import { ReviewBell } from '../../shared/components/review-bell/review-bell';
import { AppPrintPanel } from '../../shared/components/app-print-panel/app-print-panel';
import { PendingPaymentsBadge } from '../../features/suppliers/services/pending-payments-badge';

const COLLAPSED_KEY = 'inventario-sidebar-collapsed';

// Paths de iconos (Heroicons outline, 24x24)
const ICONS = {
  dashboard:
    'M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z',
  products: 'M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9',
  suppliers: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.25v11.25m0-11.25h-6.75m0 0V4.5A2.25 2.25 0 018.25 2.25h5.25a2.25 2.25 0 012.25 2.25v3.75',
  movements: 'M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5',
  logout:
    'M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9',
  menu: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5',
  close: 'M6 18L18 6M6 6l12 12',
  receipts:
    'M9 3.75H6.912a2.25 2.25 0 00-2.15 1.588L2.35 13.177a2.25 2.25 0 00-.1.661V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 00-2.15-1.588H15M2.25 13.5h3.86a2.25 2.25 0 012.012 1.244l.256.512a2.25 2.25 0 002.013 1.244h3.218a2.25 2.25 0 002.013-1.244l.256-.512a2.25 2.25 0 012.013-1.244h3.859M12 3v8.25m0 0l-3-3m3 3l3-3',
  signature:
    'M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z',
  cancellations: 'M9.75 9.75l4.5 4.5m0-4.5l-4.5 4.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  clients:
    'M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z',
  invoices:
    'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  shopify:
    'M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007z',
  chevron: 'M19.5 8.25l-7.5 7.5-7.5-7.5',
  transfers:
    'M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72M6.75 18h3.75a.75.75 0 0 0 .75-.75V13.5a.75.75 0 0 0-.75-.75H6.75a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75Z',
  paymentChecks:
    'M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  banknotes:
    'M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 0 1 3 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 0 0-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 0 1-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 0 0 3 15h-.75M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3 0h.008v.008H18V10.5Zm-12 0h.008v.008H6V10.5Z',
};

interface MenuChild {
  label: string;
  path: string;
  icon?: string;
  roles?: readonly string[];
  badge?: boolean;
}

interface MenuItem {
  label: string;
  icon: string;
  path?: string;
  roles?: readonly string[];
  children?: MenuChild[];
  badge?: boolean;
}

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NgTemplateOutlet, ThemeToggle, ReviewBell,
    AppPrintPanel,
  ],
  selector: 'app-main-layout',
  styleUrl: './main-layout.css',
  templateUrl: './main-layout.html',
})
export class MainLayout {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly pendingBadge = inject(PendingPaymentsBadge);
  readonly pendingCount = computed<number>(() => this.pendingBadge.count());
  readonly pendingLabel = computed<string>(() =>
    this.pendingCount() > 99 ? '99+' : String(this.pendingCount()),
  );

  private readonly canSeePayments = computed(() =>
    this.menu().some(i => i.children?.some(c => c.path === '/proveedores/pagos')),
  );

  readonly icons = ICONS;
  readonly collapsed = signal(this.readCollapsed());
  readonly mobileOpen = signal(false);

  // Agrega o ajusta `roles` si tu objeto `ACCESS` tiene claves específicas para cancelaciones o Shopify
  private readonly allMenu: MenuItem[] = [
    { label: 'Dashboard', path: '/dashboard', icon: ICONS.dashboard, roles: ACCESS.dashboard },
    { label: 'Clientes', path: '/clientes', icon: ICONS.clients, roles: ACCESS.clients },
    {
      label: 'Facturación',
      icon: ICONS.invoices,
      roles: ACCESS.invoices,
      children: [
        { label: 'Facturas', path: '/facturas' },
        { label: 'Pedidos de venta', path: '/pedidos' },
        { label: 'Revisión de pagos', path: '/revision-pagos', roles: ACCESS.paymentChecks },
      ],
    },
    { label: 'Productos', path: '/productos', icon: ICONS.products, roles: ACCESS.products },
    {
      label: 'Proveedores',
      icon: ICONS.suppliers,
      roles: ACCESS.suppliers,
      badge: true,
      children: [
        { label: 'Listado', path: '/proveedores', icon: ICONS.suppliers },
        { label: 'Pagos', path: '/proveedores/pagos', icon: ICONS.banknotes, badge: true },
      ],
    },
    { label: 'Ingresos', path: '/ingresos', icon: ICONS.receipts, roles: ACCESS.receipts },
    { label: 'Movimientos', path: '/movimientos', icon: ICONS.movements, roles: ACCESS.movements },
    {
      label: 'Transferencias',
      path: '/transferencias',
      icon: ICONS.transfers,
      // Mientras no exista ACCESS.transfers, hereda los roles de movimientos
      roles: (ACCESS as Record<string, readonly string[] | undefined>)['transfers'] ?? ACCESS.movements,
    },
    { label: 'Firmas', path: '/firmas', icon: ICONS.signature, roles: ACCESS.signature },
    // {
    //   label: 'Cancelaciones',
    //   path: '/movimientos/cancelaciones',
    //   icon: ICONS.cancellations,
    //   roles: (ACCESS as Record<string, readonly string[] | undefined>)['cancellations'] ?? ACCESS.movements,
    // },
    {
      label: 'Shopify',
      icon: ICONS.shopify,
      roles: ACCESS.shopify,
      children: [
        { label: 'Credenciales', path: '/shopify' },
        { label: 'Productos', path: '/shopify/productos' },
        { label: 'Pedidos', path: '/shopify/pedidos' },
      ],
    },
  ];

  readonly menu = computed<MenuItem[]>(() => {
    return this.allMenu
      .filter(item => !item.roles?.length || this.auth.hasAnyGroup(item.roles))
      .map(item => {
        if (!item.children) return item;
        const allowedChildren = item.children.filter(
          child => !child.roles?.length || this.auth.hasAnyGroup(child.roles)
        );
        return { ...item, children: allowedChildren };
      })
      .filter(item => !item.children || item.children.length > 0);
  });

  readonly currentUrl = signal(this.router.url);
  readonly openGroups = signal<Set<string>>(new Set());

  constructor() {
    // Recordar estado del sidebar de escritorio
    effect(() => {
      try {
        localStorage.setItem(COLLAPSED_KEY, String(this.collapsed()));
      } catch { }
    });

    // Habilitar/deshabilitar polling del badge según permisos del menú
    effect(() => {
      const allowed = this.canSeePayments();
      untracked(() => this.pendingBadge.setEnabled(allowed));
    });

    // Sincronizar grupo activo inicial y cerrar el panel móvil al navegar
    this.syncGroups(this.router.url);
    this.router.events
      .pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(e => {
        this.mobileOpen.set(false);
        this.currentUrl.set((e as NavigationEnd).urlAfterRedirects);
        this.syncGroups((e as NavigationEnd).urlAfterRedirects);
        this.pendingBadge.refresh();
      });
  }

  // Una sola hamburguesa: según el ancho, colapsa (escritorio) o abre el panel (móvil)
  toggleSidebar() {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      this.collapsed.update(v => !v);
    } else {
      this.mobileOpen.update(v => !v);
    }
  }

  closeMobile() {
    this.mobileOpen.set(false);
  }

  isOpen(item: MenuItem) {
    return this.openGroups().has(item.label);
  }

  isGroupActive(item: MenuItem) {
    const url = this.currentUrl();
    return !!item.children?.some(
      c => url === c.path || url.startsWith(c.path + '/') || url.startsWith(c.path + '?')
    );
  }

  // Con el sidebar colapsado, el clic expande el sidebar y abre el grupo
  onGroupClick(item: MenuItem, compact: boolean) {
    if (compact) this.collapsed.set(false);
    this.openGroups.update(s => {
      const next = new Set(s);
      if (compact || !next.has(item.label)) next.add(item.label);
      else next.delete(item.label);
      return next;
    });
  }

  private syncGroups(url: string) {
    const active = this.menu().filter(i =>
      i.children?.some(
        c => url === c.path || url.startsWith(c.path + '/') || url.startsWith(c.path + '?')
      )
    );
    if (!active.length) return;
    this.openGroups.update(s => {
      const next = new Set(s);
      active.forEach(i => next.add(i.label));
      return next;
    });
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.closeMobile();
  }

  // Si se agranda la ventana con el panel abierto, lo cerramos
  @HostListener('window:resize')
  onResize() {
    if (window.innerWidth >= 1024) this.closeMobile();
  }

  @HostListener('window:focus')
  onFocus() {
    this.pendingBadge.refresh();
  }

  private readCollapsed(): boolean {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  }
  readonly switching = signal(false);

  goToOrdenes() {
    if (this.switching()) return;
    this.switching.set(true); // dispara la animación
    setTimeout(() => {
      window.location.href = environment.ordenesUrl + "/login"; // misma pestaña
    }, 250);
  }
}