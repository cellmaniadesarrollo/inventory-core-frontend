export const GROUPS = {
  COMPANY_ADMIN: 'COMPANY_ADMIN',
  ADMINS: 'ADMINS',
  CASHIERS: 'CASHIERS',
  BOSS: 'BOSS',
  CONTADOR: 'CONTADOR',
  VENDEDOR: 'VENDEDOR',
  CATALOG_MANAGER: 'CATALOG_MANAGER',
  IFE: 'IFE',
  ECOMMERCE_MANAGER: 'ECOMMERCE_MANAGER',
} as const;

export const ADMIN_GROUPS: readonly string[] = [GROUPS.COMPANY_ADMIN, GROUPS.ADMINS];
export const PAYMENT_CHECK_GROUPS: readonly string[] = [...ADMIN_GROUPS, GROUPS.BOSS];

// Exclusivo para crear/eliminar catálogos
export const CATALOG_GROUPS: readonly string[] = [
  ...ADMIN_GROUPS,
  GROUPS.CATALOG_MANAGER,
];

export const MANAGEMENT_GROUPS: readonly string[] = [
  ...ADMIN_GROUPS,
  GROUPS.BOSS,
  GROUPS.CONTADOR,
  GROUPS.IFE,
];

export const ALL_ACCESS_GROUPS: readonly string[] = [
  ...MANAGEMENT_GROUPS,
  GROUPS.VENDEDOR,
];
export const ECOMMERCE_GROUPS: readonly string[] = [...ADMIN_GROUPS, GROUPS.ECOMMERCE_MANAGER];
export const ACCESS = {
  dashboard: ALL_ACCESS_GROUPS,
  clients: ALL_ACCESS_GROUPS,
  invoices: ALL_ACCESS_GROUPS,
  products: MANAGEMENT_GROUPS,
  suppliers: MANAGEMENT_GROUPS,
  receipts: MANAGEMENT_GROUPS,
  movements: MANAGEMENT_GROUPS,
  signature: ADMIN_GROUPS,
  catalogs: CATALOG_GROUPS,
  paymentChecks: PAYMENT_CHECK_GROUPS,
  shopify: ECOMMERCE_GROUPS,
} as const;

// Notas de crédito y devoluciones
export const CREDIT_RETURN_GROUPS: readonly string[] = [...ADMIN_GROUPS, GROUPS.CONTADOR];