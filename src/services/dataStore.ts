import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  type AuditLogDoc,
  type BillingNotificationDoc,
  type InvitationDoc,
  type MembershipDoc,
  type MerchantSubscriptionDoc,
  type PaymentTransactionDoc,
  type PlanDoc,
  type PlatformAdminDoc,
  type PlatformSettingDoc,
  type StoreDoc,
  type SubscriptionInvoiceDoc,
  type UserProfileDoc,
} from '../shared';
import type {
  AppNotification,
  AuthUser,
  CalculatorDateRange,
  CustomerPayment,
  DailyCloseoutRecord,
  DailySummarySnapshot,
  Expense,
  Merchant,
  MoneyEntry,
  Product,
  Purchase,
  ReconciliationRecord,
  RefundRecord,
  Sale,
  StockLossRecord,
  StockMovement,
  StocktakeSession,
  Supplier,
  SupplierDiscrepancy,
  SupplierReturnRecord,
  SyncConnectionStatus,
  TeamMember,
  UnallocatedSaleRecord,
} from '../types';

import {
  loadLanguagePreference,
  persistLanguagePreference,
  type AppLanguage,
} from '../i18n/language';

const RANGE_STORAGE_KEY = 'sticksmart_calculator_range_v1';
const HIDE_BALANCES_STORAGE_KEY = 'sticksmart_hide_balances_v1';

function loadBalancesHiddenPreference(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(HIDE_BALANCES_STORAGE_KEY) === 'true';
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function setBalancesHidden(hidden: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HIDE_BALANCES_STORAGE_KEY, hidden ? 'true' : 'false');
    }
  } catch {
    // Ignore storage access errors
  }
  setStoreState((prev) => (prev.balancesHidden === hidden ? prev : { ...prev, balancesHidden: hidden }));
}

export function toggleBalancesHidden(): void {
  setBalancesHidden(!getStoreState().balancesHidden);
}

export function setAppLanguage(language: AppLanguage): void {
  persistLanguagePreference(language);
  setStoreState((prev) => (prev.language === language ? prev : { ...prev, language }));
}

function loadSessionCalculatorRange(): CalculatorDateRange {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(RANGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CalculatorDateRange;
        if (parsed && parsed.preset) return parsed;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return { preset: 'today' };
}

export function persistSessionCalculatorRange(range: CalculatorDateRange): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(RANGE_STORAGE_KEY, JSON.stringify(range));
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface AppStateSnapshot {
  authReady: boolean;
  workspacesLoaded: boolean;
  workspaceDataLoaded: boolean;
  workspaceSyncError: string | null;
  authError: string | null;
  verificationEmailSent: boolean | null;
  verificationEmailError: string | null;
  isDemoMode: boolean;
  user: AuthUser | null;
  userProfile: UserProfileDoc | null;
  merchants: Merchant[];
  activeMerchantId: string;
  stores: StoreDoc[];
  activeStoreId: string;
  memberships: MembershipDoc[];
  invitations: InvitationDoc[];
  auditLogs: AuditLogDoc[];
  products: Product[];
  sales: Sale[];
  unallocatedSales: UnallocatedSaleRecord[];
  customerPayments: CustomerPayment[];
  purchases: Purchase[];
  expenses: Expense[];
  moneyEntries: MoneyEntry[];
  refunds: RefundRecord[];
  stockLosses: StockLossRecord[];
  supplierDiscrepancies: SupplierDiscrepancy[];
  supplierReturns: SupplierReturnRecord[];
  movements: StockMovement[];
  stocktakes: StocktakeSession[];
  reconciliations: ReconciliationRecord[];
  closeouts: DailyCloseoutRecord[];
  dailySummaries: DailySummarySnapshot[];
  suppliers: Supplier[];
  notifications: AppNotification[];
  team: TeamMember[];
  plans: PlanDoc[];
  platformSettings: PlatformSettingDoc;
  merchantSubscription: MerchantSubscriptionDoc | null;
  serverSubscriptionOverlay: MerchantSubscriptionDoc | null;
  paymentTransactions: PaymentTransactionDoc[];
  subscriptionInvoices: SubscriptionInvoiceDoc[];
  billingNotifications: BillingNotificationDoc[];
  platformAdminProfile: PlatformAdminDoc | null;
  isPlatformAdmin: boolean;
  serverTimeOffsetMs: number;
  calculatorRange: CalculatorDateRange;
  balancesHidden: boolean;
  language: AppLanguage;
  processedIdempotencyKeys: string[];
  connectionStatus: SyncConnectionStatus;
  simulateSyncFailure: boolean;
  inventoryFilterState: {
    search: string;
    category: string;
    status: string;
    sort: string;
  };
  draftShelfCount: { productId: string; countedQuantity: number; note?: string }[] | null;
  draftInvoicePurchase: {
    supplierName?: string;
    invoiceDate?: string;
    invoiceReference?: string;
    items: {
      extractedDescription: string;
      productId: string | null;
      orderedQuantity: number;
      receivedQuantity: number;
      unit: string;
      costPerUnit?: number;
      matchConfidence: 'High' | 'Medium' | 'Unmatched';
    }[];
  } | null;
  draftQuickSaleItems: {
    productId: string;
    quantity: number;
    unit: string;
    unitPrice?: number;
    isEstimated?: boolean;
  }[] | null;
}

/**
 * Clean-Start Initial State (Batch 1 PDF Pages 2, 43-45):
 * Never seeds demo merchants, stores, products, or sales automatically for real accounts.
 */
export function createCleanInitialState(authReady = false): AppStateSnapshot {
  return {
    authReady,
    workspacesLoaded: authReady,
    workspaceDataLoaded: false,
    workspaceSyncError: null,
    authError: null,
    verificationEmailSent: null,
    verificationEmailError: null,
    isDemoMode: false,
    user: null,
    userProfile: null,
    merchants: [],
    activeMerchantId: '',
    stores: [],
    activeStoreId: '',
    memberships: [],
    invitations: [],
    auditLogs: [],
    products: [],
    sales: [],
    unallocatedSales: [],
    customerPayments: [],
    purchases: [],
    expenses: [],
    moneyEntries: [],
    refunds: [],
    stockLosses: [],
    supplierDiscrepancies: [],
    supplierReturns: [],
    movements: [],
    stocktakes: [],
    reconciliations: [],
    closeouts: [],
    dailySummaries: [],
    suppliers: [],
    notifications: [],
    team: [],
    plans: DEFAULT_PLANS,
    platformSettings: DEFAULT_PLATFORM_SETTINGS,
    merchantSubscription: null,
    serverSubscriptionOverlay: null,
    paymentTransactions: [],
    subscriptionInvoices: [],
    billingNotifications: [],
    platformAdminProfile: null,
    isPlatformAdmin: false,
    serverTimeOffsetMs: 0,
    calculatorRange: loadSessionCalculatorRange(),
    balancesHidden: loadBalancesHiddenPreference(),
    language: loadLanguagePreference(),
    processedIdempotencyKeys: [],
    connectionStatus: typeof navigator !== 'undefined' && !navigator.onLine ? 'Offline' : 'Online',
    simulateSyncFailure: false,
    inventoryFilterState: {
      search: '',
      category: 'all',
      status: 'all',
      sort: 'name_asc',
    },
    draftShelfCount: null,
    draftInvoicePurchase: null,
    draftQuickSaleItems: null,
  };
}

let state: AppStateSnapshot = createCleanInitialState(false);
const listeners = new Set<() => void>();

export function getStoreState(): AppStateSnapshot {
  return state;
}

export function setStoreState(updater: (prev: AppStateSnapshot) => AppStateSnapshot): void {
  state = updater(state);
  listeners.forEach((listener) => listener());
}

export function resetToCleanState(authReady = true): void {
  state = createCleanInitialState(authReady);
  listeners.forEach((listener) => listener());
}

export function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function simulateDelay(ms = 120): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeQuantityState(
  qty: number | null,
  threshold: number
): 'In stock' | 'Low stock' | 'Out of stock' {
  if (qty === null) return 'In stock';
  if (qty <= 0) return 'Out of stock';
  if (qty <= threshold) return 'Low stock';
  return 'In stock';
}
