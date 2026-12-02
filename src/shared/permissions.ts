// Batch 1 System Roles & Granular Permission Matrix (PDF Pages 25 & 35)

export const PERMISSION_KEYS = {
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
} as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[keyof typeof PERMISSION_KEYS];

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = Object.values(PERMISSION_KEYS);

export type SystemRoleId =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'inventory_staff';

export type MembershipRoleId = SystemRoleId | 'custom';

export const ROLE_RANK: Record<SystemRoleId, number> = {
  owner: 5,
  administrator: 4,
  manager: 3,
  cashier: 2,
  inventory_staff: 2,
};

export const ROLE_DISPLAY_NAMES: Record<MembershipRoleId, string> = {
  owner: 'Owner',
  administrator: 'Administrator',
  manager: 'Manager',
  cashier: 'Cashier',
  inventory_staff: 'Inventory Staff',
  custom: 'Custom Role',
};

export const SYSTEM_ROLE_PERMISSIONS: Record<SystemRoleId, readonly PermissionKey[]> = {
  owner: [...ALL_PERMISSION_KEYS],
  administrator: ALL_PERMISSION_KEYS.filter(
    (perm) => perm !== PERMISSION_KEYS.BILLING_MANAGE
  ),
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
  ],
  cashier: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.SALES_CREATE,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.EXPENSES_MANAGE,
    PERMISSION_KEYS.AI_USE,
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
  ],
};

export interface PermissionOverrides {
  grant?: string[];
  revoke?: string[];
}

export function isValidPermissionKey(key: string): key is PermissionKey {
  return (ALL_PERMISSION_KEYS as readonly string[]).includes(key);
}

/**
 * Resolves effective permission keys server-side or in deterministic shared logic.
 * Owner always receives full permissions.
 */
export function resolvePermissions(
  roleId: MembershipRoleId,
  basePermissions?: readonly string[],
  overrides?: PermissionOverrides
): PermissionKey[] {
  const base =
    roleId === 'owner'
      ? SYSTEM_ROLE_PERMISSIONS.owner
      : roleId === 'custom'
      ? (basePermissions ?? []).filter(isValidPermissionKey)
      : SYSTEM_ROLE_PERMISSIONS[roleId];

  if (roleId === 'owner') {
    return [...SYSTEM_ROLE_PERMISSIONS.owner];
  }

  const set = new Set<PermissionKey>(base);
  for (const g of overrides?.grant ?? []) {
    if (isValidPermissionKey(g)) set.add(g);
  }
  for (const r of overrides?.revoke ?? []) {
    if (isValidPermissionKey(r)) set.delete(r);
  }
  return Array.from(set);
}

/**
 * Enforces privilege-escalation ceiling:
 * - No one can invite/assign `owner` directly (must use explicit transferOwnership)
 * - Actor must have `staff.manage` (checked separately) and strictly higher rank than target role,
 *   except owners who can assign `administrator`.
 */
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

  // Custom / other roles holding staff.manage cannot grant permissions they do not themselves hold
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

/**
 * Compatibility bridge between Batch 1 5-role system and existing 3-tier UI shell ('Owner' | 'Manager' | 'Staff').
 */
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
