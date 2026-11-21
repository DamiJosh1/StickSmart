import type { UserRole } from '../types';

export const ROUTES = {
  LOGIN: '/login',
  REGISTER: '/register',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  ONBOARDING: '/onboarding',
  DASHBOARD: '/dashboard',
  INVENTORY: '/inventory',
  INVENTORY_NEW: '/inventory/new',
  INVENTORY_DETAIL: '/inventory/:productId',
  INVENTORY_EDIT: '/inventory/:productId/edit',
  SALES: '/sales',
  SALES_NEW: '/sales/new',
  SALES_QUICK_ENTRY: '/sales/quick-entry',
  SALES_DETAIL: '/sales/:saleId',
  PURCHASES: '/purchases',
  PURCHASES_NEW: '/purchases/new',
  PURCHASES_DETAIL: '/purchases/:purchaseId',
  STOCK_MOVEMENTS: '/stock-movements',
  STOCKTAKE: '/stocktake',
  STOCKTAKE_NEW: '/stocktake/new',
  RECONCILIATION: '/reconciliation',
  AI_SHELF_REVIEW: '/ai/shelf-review',
  AI_INVOICE_SCAN: '/ai/invoice-scan',
  ASSISTANT: '/assistant',
  REPORTS: '/reports',
  SUPPLIERS: '/suppliers',
  SUPPLIERS_DETAIL: '/suppliers/:supplierId',
  NOTIFICATIONS: '/notifications',
  TEAM: '/team',
  TEAM_INVITE: '/team/invite',
  SETTINGS: '/settings',
} as const;

export function buildInventoryDetailRoute(productId: string): string {
  return `/inventory/${productId}`;
}

export function buildInventoryEditRoute(productId: string): string {
  return `/inventory/${productId}/edit`;
}

export function buildSaleDetailRoute(saleId: string): string {
  return `/sales/${saleId}`;
}

export function buildPurchaseDetailRoute(purchaseId: string): string {
  return `/purchases/${purchaseId}`;
}

export function buildSupplierDetailRoute(supplierId: string): string {
  return `/suppliers/${supplierId}`;
}

export type NavGroupKey = 'main' | 'workspace' | 'admin';

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  group: NavGroupKey;
  iconName:
    | 'LayoutDashboard'
    | 'Package'
    | 'ShoppingBag'
    | 'Truck'
    | 'ArrowLeftRight'
    | 'ClipboardCheck'
    | 'MessageSquareText'
    | 'BarChart3'
    | 'Building2'
    | 'Users'
    | 'Settings';
  allowedRoles: UserRole[];
}

export const SIDEBAR_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    path: ROUTES.DASHBOARD,
    group: 'main',
    iconName: 'LayoutDashboard',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    path: ROUTES.INVENTORY,
    group: 'main',
    iconName: 'Package',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'sales',
    label: 'Sales',
    path: ROUTES.SALES,
    group: 'main',
    iconName: 'ShoppingBag',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'purchases',
    label: 'Purchases',
    path: ROUTES.PURCHASES,
    group: 'main',
    iconName: 'Truck',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'stock-movements',
    label: 'Stock movements',
    path: ROUTES.STOCK_MOVEMENTS,
    group: 'main',
    iconName: 'ArrowLeftRight',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'stocktake',
    label: 'Stocktake',
    path: ROUTES.STOCKTAKE,
    group: 'main',
    iconName: 'ClipboardCheck',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'assistant',
    label: 'Stick Smart assistant',
    path: ROUTES.ASSISTANT,
    group: 'workspace',
    iconName: 'MessageSquareText',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'reports',
    label: 'Reports',
    path: ROUTES.REPORTS,
    group: 'workspace',
    iconName: 'BarChart3',
    allowedRoles: ['Owner', 'Manager'],
  },
  {
    id: 'suppliers',
    label: 'Suppliers',
    path: ROUTES.SUPPLIERS,
    group: 'workspace',
    iconName: 'Building2',
    allowedRoles: ['Owner', 'Manager'],
  },
  {
    id: 'team',
    label: 'Team and access',
    path: ROUTES.TEAM,
    group: 'admin',
    iconName: 'Users',
    allowedRoles: ['Owner', 'Manager'],
  },
  {
    id: 'settings',
    label: 'Settings',
    path: ROUTES.SETTINGS,
    group: 'admin',
    iconName: 'Settings',
    allowedRoles: ['Owner'],
  },
];

export const ROUTE_TITLES: Record<string, string> = {
  [ROUTES.DASHBOARD]: 'Overview',
  [ROUTES.INVENTORY]: 'Inventory',
  [ROUTES.INVENTORY_NEW]: 'Add product',
  [ROUTES.SALES]: 'Sales',
  [ROUTES.SALES_NEW]: 'Record a sale',
  [ROUTES.SALES_QUICK_ENTRY]: 'Quick sale entry',
  [ROUTES.PURCHASES]: 'Purchases',
  [ROUTES.PURCHASES_NEW]: 'Receive stock',
  [ROUTES.STOCK_MOVEMENTS]: 'Stock movements',
  [ROUTES.STOCKTAKE]: 'Stocktake',
  [ROUTES.STOCKTAKE_NEW]: 'New stocktake',
  [ROUTES.RECONCILIATION]: 'End-of-day reconciliation',
  [ROUTES.AI_SHELF_REVIEW]: 'AI shelf photo review',
  [ROUTES.AI_INVOICE_SCAN]: 'AI invoice scanning',
  [ROUTES.ASSISTANT]: 'Stick Smart assistant',
  [ROUTES.REPORTS]: 'Reports',
  [ROUTES.SUPPLIERS]: 'Suppliers',
  [ROUTES.NOTIFICATIONS]: 'Notifications',
  [ROUTES.TEAM]: 'Team and access',
  [ROUTES.TEAM_INVITE]: 'Invite team member',
  [ROUTES.SETTINGS]: 'Settings',
};
