// Batch 1 & Batch 2 System Roles & Granular Permission Matrix (Batch 2 PDF Page 43)

export const PERMISSION_KEYS = {
  // Batch 1 Foundation Permissions
  BUSINESS_VIEW: 'business.view',
  BUSINESS_MANAGE: 'business.manage',
  STORES_VIEW: 'stores.view',
  STORES_MANAGE: 'stores.manage',
  PRODUCTS_VIEW: 'products.view',
  PRODUCTS_MANAGE: 'products.manage',
  INVENTORY_VIEW: 'inventory.view',
  INVENTORY_ADJUST: 'inventory.adjust',
  SALES_CREATE: 'sales.create',
  SALES_VIEW: 'sales.view',
  SALES_VOID: 'sales.void',
  PURCHASES_MANAGE: 'purchases.manage',
  EXPENSES_MANAGE: 'expenses.manage',
  SUPPLIERS_MANAGE: 'suppliers.manage',
  STOCKTAKE_MANAGE: 'stocktake.manage',
  CLOSEOUT_MANAGE: 'closeout.manage',
  REPORTS_VIEW: 'reports.view',
  AI_USE: 'ai.use',
  STAFF_VIEW: 'staff.view',
  STAFF_MANAGE: 'staff.manage',
  AUDIT_VIEW: 'audit.view',
  BILLING_MANAGE: 'billing.manage',

  // Batch 2 Catalogue Permissions
  PRODUCT_VIEW: 'product.view',
  PRODUCT_CREATE: 'product.create',
  PRODUCT_EDIT: 'product.edit',
  PRODUCT_PRICE_CHANGE: 'product.price.change',
  PRODUCT_ARCHIVE: 'product.archive',
  PRODUCT_DELETE: 'product.delete',
  PRODUCT_MANAGE: 'product.manage',

  // Batch 2 Inventory Permissions
  STOCK_VIEW: 'stock.view',
  STOCK_OPENING: 'stock.opening',
  STOCK_ADJUST: 'stock.adjust',
  STOCK_ADJUST_APPROVE: 'stock.adjust.approve',
  STOCK_COUNT: 'stock.count',
  STOCK_COUNT_COMPLETE: 'stock.count.complete',
  STOCK_RECONCILE: 'stock.reconcile',

  // Batch 2 Sales & Returns Permissions
  SALE_VIEW: 'sale.view',
  SALE_CREATE: 'sale.create',
  SALE_DISCOUNT: 'sale.discount',
  SALE_PRICE_OVERRIDE: 'sale.price.override',
  SALE_BACKDATE: 'sale.backdate',
  SALE_CATCHUP: 'sale.catchup',
  SALE_RETURN: 'sale.return',
  SALE_RETURN_APPROVE: 'sale.return.approve',
  SALE_VOID: 'sale.void',

  // Batch 2 Payments Permissions
  PAYMENT_VIEW: 'payment.view',
  PAYMENT_CREATE: 'payment.create',
  PAYMENT_RECONCILE: 'payment.reconcile',

  // Batch 2 Purchasing & Supplier Permissions
  PURCHASE_VIEW: 'purchase.view',
  PURCHASE_CREATE: 'purchase.create',
  PURCHASE_RECEIVE: 'purchase.receive',
  PURCHASE_RECEIVE_REVERSE: 'purchase.receive.reverse',
  PURCHASE_MANAGE: 'purchase.manage',
  PURCHASE_RETURN: 'purchase.return',
  SUPPLIER_VIEW: 'supplier.view',
  SUPPLIER_MANAGE: 'supplier.manage',
  SUPPLIER_PAY: 'supplier.pay',

  // Batch 2 Expenses Permissions
  EXPENSE_VIEW: 'expense.view',
  EXPENSE_CREATE: 'expense.create',
  EXPENSE_EDIT: 'expense.edit',
  EXPENSE_MANAGE: 'expense.manage',

  // Batch 2 Transfers Permissions
  TRANSFER_VIEW: 'transfer.view',
  TRANSFER_CREATE: 'transfer.create',
  TRANSFER_DISPATCH: 'transfer.dispatch',
  TRANSFER_RECEIVE: 'transfer.receive',

  // Batch 2 Finance, Settings & Owner Safeguards
  FINANCE_VIEW: 'finance.view',
  FINANCE_MANAGE: 'finance.manage',
  SETTINGS_MANAGE: 'settings.manage',
  PERIOD_LOCK: 'period.lock',
  BALANCE_REBUILD: 'balance.rebuild',
} as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[keyof typeof PERMISSION_KEYS];

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = Object.values(PERMISSION_KEYS);

export type SystemRoleId =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'inventory_staff'
  | 'viewer';

export type MembershipRoleId = SystemRoleId | 'custom';

export const ROLE_RANK: Record<SystemRoleId, number> = {
  owner: 6,
  administrator: 5,
  manager: 4,
  cashier: 2,
  inventory_staff: 2,
  viewer: 1,
};

export const ROLE_DISPLAY_NAMES: Record<MembershipRoleId, string> = {
  owner: 'Owner',
  administrator: 'Administrator',
  manager: 'Manager',
  cashier: 'Cashier',
  inventory_staff: 'Inventory Staff',
  viewer: 'Viewer',
  custom: 'Custom Role',
};

const OWNER_ONLY_PERMISSIONS = new Set<PermissionKey>([
  PERMISSION_KEYS.BILLING_MANAGE,
  PERMISSION_KEYS.SETTINGS_MANAGE,
  PERMISSION_KEYS.PERIOD_LOCK,
  PERMISSION_KEYS.BALANCE_REBUILD,
  PERMISSION_KEYS.FINANCE_MANAGE,
]);

export const SYSTEM_ROLE_PERMISSIONS: Record<SystemRoleId, readonly PermissionKey[]> = {
  owner: [...ALL_PERMISSION_KEYS],
  administrator: ALL_PERMISSION_KEYS.filter((perm) => !OWNER_ONLY_PERMISSIONS.has(perm)),
  manager: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.STORES_MANAGE,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCTS_MANAGE,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.INVENTORY_ADJUST,
    PERMISSION_KEYS.SALES_CREATE,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.SALES_VOID,
    PERMISSION_KEYS.PURCHASES_MANAGE,
    PERMISSION_KEYS.EXPENSES_MANAGE,
    PERMISSION_KEYS.SUPPLIERS_MANAGE,
    PERMISSION_KEYS.STOCKTAKE_MANAGE,
    PERMISSION_KEYS.CLOSEOUT_MANAGE,
    PERMISSION_KEYS.REPORTS_VIEW,
    PERMISSION_KEYS.AI_USE,
    PERMISSION_KEYS.STAFF_VIEW,
    PERMISSION_KEYS.AUDIT_VIEW,

    // Batch 2 Manager defaults (finance.view & owner settings excluded by default per PDF p.43)
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.PRODUCT_CREATE,
    PERMISSION_KEYS.PRODUCT_EDIT,
    PERMISSION_KEYS.PRODUCT_PRICE_CHANGE,
    PERMISSION_KEYS.PRODUCT_ARCHIVE,
    PERMISSION_KEYS.PRODUCT_MANAGE,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_OPENING,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_ADJUST_APPROVE,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.STOCK_COUNT_COMPLETE,
    PERMISSION_KEYS.STOCK_RECONCILE,
    PERMISSION_KEYS.SALE_VIEW,
    PERMISSION_KEYS.SALE_CREATE,
    PERMISSION_KEYS.SALE_DISCOUNT,
    PERMISSION_KEYS.SALE_PRICE_OVERRIDE,
    PERMISSION_KEYS.SALE_BACKDATE,
    PERMISSION_KEYS.SALE_CATCHUP,
    PERMISSION_KEYS.SALE_RETURN,
    PERMISSION_KEYS.SALE_RETURN_APPROVE,
    PERMISSION_KEYS.SALE_VOID,
    PERMISSION_KEYS.PAYMENT_VIEW,
    PERMISSION_KEYS.PAYMENT_CREATE,
    PERMISSION_KEYS.PAYMENT_RECONCILE,
    PERMISSION_KEYS.PURCHASE_VIEW,
    PERMISSION_KEYS.PURCHASE_CREATE,
    PERMISSION_KEYS.PURCHASE_RECEIVE,
    PERMISSION_KEYS.PURCHASE_RECEIVE_REVERSE,
    PERMISSION_KEYS.PURCHASE_MANAGE,
    PERMISSION_KEYS.PURCHASE_RETURN,
    PERMISSION_KEYS.SUPPLIER_VIEW,
    PERMISSION_KEYS.SUPPLIER_MANAGE,
    PERMISSION_KEYS.SUPPLIER_PAY,
    PERMISSION_KEYS.EXPENSE_VIEW,
    PERMISSION_KEYS.EXPENSE_CREATE,
    PERMISSION_KEYS.EXPENSE_EDIT,
    PERMISSION_KEYS.EXPENSE_MANAGE,
    PERMISSION_KEYS.TRANSFER_VIEW,
    PERMISSION_KEYS.TRANSFER_CREATE,
    PERMISSION_KEYS.TRANSFER_DISPATCH,
    PERMISSION_KEYS.TRANSFER_RECEIVE,
  ],
  cashier: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.SALES_CREATE,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.AI_USE,
    // Batch 2 Cashier defaults (no void, no price change, no approval, no finance.view per PDF p.43)
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.SALE_VIEW,
    PERMISSION_KEYS.SALE_CREATE,
    PERMISSION_KEYS.SALE_DISCOUNT,
    PERMISSION_KEYS.SALE_RETURN,
    PERMISSION_KEYS.PAYMENT_VIEW,
    PERMISSION_KEYS.PAYMENT_CREATE,
    PERMISSION_KEYS.TRANSFER_VIEW,
  ],
  inventory_staff: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCTS_MANAGE,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.INVENTORY_ADJUST,
    PERMISSION_KEYS.PURCHASES_MANAGE,
    PERMISSION_KEYS.STOCKTAKE_MANAGE,
    PERMISSION_KEYS.AI_USE,
    // Batch 2 Inventory Staff defaults
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.PRODUCT_CREATE,
    PERMISSION_KEYS.PRODUCT_EDIT,
    PERMISSION_KEYS.PRODUCT_MANAGE,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_OPENING,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.STOCK_COUNT_COMPLETE,
    PERMISSION_KEYS.PURCHASE_VIEW,
    PERMISSION_KEYS.PURCHASE_CREATE,
    PERMISSION_KEYS.PURCHASE_RECEIVE,
    PERMISSION_KEYS.SUPPLIER_VIEW,
    PERMISSION_KEYS.TRANSFER_VIEW,
    PERMISSION_KEYS.TRANSFER_CREATE,
    PERMISSION_KEYS.TRANSFER_DISPATCH,
    PERMISSION_KEYS.TRANSFER_RECEIVE,
  ],
  viewer: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.SALE_VIEW,
  ],
};

export interface PermissionOverrides {
  grant?: string[];
  revoke?: string[];
}

export function isValidPermissionKey(key: string): key is PermissionKey {
  return (ALL_PERMISSION_KEYS as readonly string[]).includes(key);
}

export function resolvePermissions(
  roleId: MembershipRoleId,
  basePermissions?: readonly string[],
  overrides?: PermissionOverrides
): PermissionKey[] {
  if (roleId === 'owner') {
    return [...SYSTEM_ROLE_PERMISSIONS.owner];
  }

  const base =
    roleId === 'custom'
      ? (basePermissions ?? []).filter(isValidPermissionKey)
      : SYSTEM_ROLE_PERMISSIONS[roleId];

  const set = new Set<PermissionKey>(base);
  for (const g of overrides?.grant ?? []) {
    if (isValidPermissionKey(g)) set.add(g);
  }
  for (const r of overrides?.revoke ?? []) {
    if (isValidPermissionKey(r)) set.delete(r);
  }
  return Array.from(set);
}

export function canAssignRole(
  actorRoleId: MembershipRoleId,
  targetRoleId: SystemRoleId,
  actorEffectivePermissions?: readonly PermissionKey[]
): { allowed: boolean; reason?: string } {
  if (targetRoleId === 'owner') {
    return {
      allowed: false,
      reason: 'The Owner role can only be granted via explicit ownership transfer.',
    };
  }

  const actorPerms = new Set(actorEffectivePermissions ?? []);
  const targetPerms = SYSTEM_ROLE_PERMISSIONS[targetRoleId];

  if (actorRoleId === 'owner') {
    return { allowed: true };
  }

  if (actorRoleId === 'administrator') {
    if (targetRoleId === 'administrator') {
      return {
        allowed: false,
        reason: 'Only the business Owner can assign the Administrator role.',
      };
    }
    return { allowed: true };
  }

  if (actorRoleId === 'custom' && actorEffectivePermissions) {
    const missing = targetPerms.filter((p) => !actorPerms.has(p));
    if (missing.length > 0) {
      return {
        allowed: false,
        reason: 'You cannot assign a role with permissions above your own.',
      };
    }
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Your role cannot assign or modify staff roles.',
  };
}

export function hasEffectivePermission(
  roleId: MembershipRoleId | undefined,
  permissions: readonly string[] | undefined,
  required: PermissionKey
): boolean {
  if (!roleId) return false;
  if (roleId === 'owner') return true;
  return Array.isArray(permissions) && permissions.includes(required);
}

export function hasAnyEffectivePermission(
  roleId: MembershipRoleId | undefined,
  permissions: readonly string[] | undefined,
  requiredAny: readonly PermissionKey[]
): boolean {
  if (!roleId) return false;
  if (roleId === 'owner') return true;
  if (!Array.isArray(permissions)) return false;
  return requiredAny.some((p) => permissions.includes(p));
}

export function mapSystemRoleToUiRole(roleId: MembershipRoleId): 'Owner' | 'Manager' | 'Staff' {
  if (roleId === 'owner' || roleId === 'administrator') return 'Owner';
  if (roleId === 'manager') return 'Manager';
  return 'Staff';
}

export function mapUiRoleToSystemRole(uiRole: 'Owner' | 'Manager' | 'Staff'): SystemRoleId {
  if (uiRole === 'Owner') return 'administrator';
  if (uiRole === 'Manager') return 'manager';
  return 'cashier';
}
