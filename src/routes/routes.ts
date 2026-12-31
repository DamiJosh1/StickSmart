import type { UserRole } from '../types';

export const ROUTES = {
  HOME: '/',
  HOME_PAGE: '/home',
  TERMS: '/terms',
  PRIVACY: '/privacy',
  LOGIN: '/login',
  REGISTER: '/register',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  ACCEPT_INVITE: '/accept-invite',
  ONBOARDING: '/onboarding',
  DASHBOARD: '/dashboard',
  TIMELINE: '/timeline',
  INVENTORY: '/inventory',
  INVENTORY_NEW: '/inventory/new',
  INVENTORY_DETAIL: '/inventory/:productId',
  INVENTORY_EDIT: '/inventory/:productId/edit',
  STOCK_LOSSES: '/stock-losses',
  RETURNS: '/returns',
  SALES: '/sales',
  SALES_NEW: '/sales/new',
  SALES_QUICK_ENTRY: '/sales/quick-entry',
  SALES_CATCH_UP: '/sales/catch-up',
  SALES_DETAIL: '/sales/:saleId',
  CUSTOMER_CREDIT: '/credit',
  EXPENSES: '/expenses',
  MONEY: '/money',
  PURCHASES: '/purchases',
  PURCHASES_NEW: '/purchases/new',
  PURCHASES_DETAIL: '/purchases/:purchaseId',
  STOCK_MOVEMENTS: '/stock-movements',
  STOCKTAKE: '/stocktake',
  STOCKTAKE_NEW: '/stocktake/new',
  RECONCILIATION: '/reconciliation',
  CLOSEOUT: '/closeout',
  AI_SHELF_REVIEW: '/ai/shelf-review',
  AI_INVOICE_SCAN: '/ai/invoice-scan',
  VOICE_NOTES: '/voice-notes',
  ASSISTANT: '/assistant',
  REPORTS: '/reports',
  SUPPLIERS: '/suppliers',
  SUPPLIERS_DETAIL: '/suppliers/:supplierId',
  NOTIFICATIONS: '/notifications',
  TEAM: '/team',
  TEAM_INVITE: '/team/invite',
  SETTINGS: '/settings',
  BILLING: '/billing',
  ADMIN: '/admin',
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
    | 'Receipt'
    | 'Truck'
    | 'ArrowLeftRight'
    | 'ClipboardCheck'
    | 'CalendarCheck2'
    | 'Mic'
    | 'MessageSquareText'
    | 'BarChart3'
    | 'Building2'
    | 'CreditCard'
    | 'Users'
    | 'Settings'
    | 'Wallet';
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
    id: 'voice-notes',
    label: 'Voice notes',
    path: ROUTES.VOICE_NOTES,
    group: 'main',
    iconName: 'Mic',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'expenses',
    label: 'Expenses',
    path: ROUTES.EXPENSES,
    group: 'main',
    iconName: 'Receipt',
    allowedRoles: ['Owner', 'Manager', 'Staff'],
  },
  {
    id: 'money',
    label: 'Money & Capital',
    path: ROUTES.MONEY,
    group: 'main',
    iconName: 'Wallet',
    allowedRoles: ['Owner', 'Manager'],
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
    id: 'closeout',
    label: 'Daily closeout',
    path: ROUTES.CLOSEOUT,
    group: 'workspace',
    iconName: 'CalendarCheck2',
    allowedRoles: ['Owner', 'Manager'],
  },
  {
    id: 'assistant',
    label: 'Sticksmartix assistant',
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
    id: 'billing',
    label: 'Billing & Plan',
    path: ROUTES.BILLING,
    group: 'admin',
    iconName: 'CreditCard',
    allowedRoles: ['Owner'],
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
  [ROUTES.TIMELINE]: 'Daily activity timeline',
  [ROUTES.INVENTORY]: 'Inventory',
  [ROUTES.INVENTORY_NEW]: 'Add product',
  [ROUTES.STOCK_LOSSES]: 'Stock losses & damage',
  [ROUTES.RETURNS]: 'Returns & refunds',
  [ROUTES.SALES]: 'Sales',
  [ROUTES.SALES_NEW]: 'Record a sale',
  [ROUTES.SALES_QUICK_ENTRY]: 'Quick sale entry',
  [ROUTES.SALES_CATCH_UP]: 'Catch up on sales',
  [ROUTES.CUSTOMER_CREDIT]: 'Customer credit',
  [ROUTES.EXPENSES]: 'Operating expenses',
  [ROUTES.MONEY]: 'Money & Capital',
  [ROUTES.PURCHASES]: 'Purchases',
  [ROUTES.PURCHASES_NEW]: 'Receive stock',
  [ROUTES.STOCK_MOVEMENTS]: 'Stock movements',
  [ROUTES.STOCKTAKE]: 'Stocktake',
  [ROUTES.STOCKTAKE_NEW]: 'New stocktake',
  [ROUTES.RECONCILIATION]: 'Cash & daily reconciliation',
  [ROUTES.CLOSEOUT]: 'End-of-day closeout',
  [ROUTES.AI_SHELF_REVIEW]: 'Sticksmartix shelf photo review',
  [ROUTES.AI_INVOICE_SCAN]: 'Sticksmartix invoice scanning',
  [ROUTES.VOICE_NOTES]: 'Voice notes',
  [ROUTES.ASSISTANT]: 'Sticksmartix assistant',
  [ROUTES.REPORTS]: 'Reports',
  [ROUTES.SUPPLIERS]: 'Suppliers',
  [ROUTES.NOTIFICATIONS]: 'Notifications',
  [ROUTES.TEAM]: 'Team and access',
  [ROUTES.TEAM_INVITE]: 'Invite team member',
  [ROUTES.SETTINGS]: 'Settings',
  [ROUTES.BILLING]: 'Billing & Subscription',
  [ROUTES.ADMIN]: 'Platform Super Admin',
  [ROUTES.ACCEPT_INVITE]: 'Accept invitation',
  [ROUTES.HOME_PAGE]: 'Home',
  [ROUTES.TERMS]: 'Terms & Conditions',
  [ROUTES.PRIVACY]: 'Privacy Policy',
};
