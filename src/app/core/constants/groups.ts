export const GROUPS = {
  COMPANY_ADMIN: 'COMPANY_ADMIN',
  ADMINS: 'ADMINS',
  CASHIERS: 'CASHIERS',
  BOSS: 'BOSS',
  CONTADOR: 'CONTADOR',
  VENDEDOR: 'VENDEDOR',
} as const;

// Se mantiene igual: lo siguen usando admin.guard y otros
export const ADMIN_GROUPS: readonly string[] = [GROUPS.COMPANY_ADMIN, GROUPS.ADMINS];

// Todo menos firmas
export const MANAGEMENT_GROUPS: readonly string[] = [
  ...ADMIN_GROUPS,
  GROUPS.BOSS,
  GROUPS.CONTADOR,
];

// Todos los que pueden entrar al sistema
export const ALL_ACCESS_GROUPS: readonly string[] = [
  ...MANAGEMENT_GROUPS,
  GROUPS.VENDEDOR,
];

export const ACCESS = {
  dashboard: ALL_ACCESS_GROUPS,
  clients: ALL_ACCESS_GROUPS,
  invoices: ALL_ACCESS_GROUPS,
  products: MANAGEMENT_GROUPS,
  suppliers: MANAGEMENT_GROUPS,
  receipts: MANAGEMENT_GROUPS,
  movements: MANAGEMENT_GROUPS,
  signature: ADMIN_GROUPS,
} as const;