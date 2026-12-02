import {
  DEMO_AUTH_USER,
  INITIAL_CLOSEOUTS,
  INITIAL_DAILY_SUMMARIES,
  INITIAL_EXPENSES,
  INITIAL_MERCHANTS,
  INITIAL_MOVEMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_PAYMENTS,
  INITIAL_PRODUCTS,
  INITIAL_PURCHASES,
  INITIAL_RECONCILIATIONS,
  INITIAL_REFUNDS,
  INITIAL_SALES,
  INITIAL_STOCKTAKES,
  INITIAL_STOCK_LOSSES,
  INITIAL_SUPPLIERS,
  INITIAL_SUPPLIER_DISCREPANCIES,
  INITIAL_SUPPLIER_RETURNS,
  INITIAL_TEAM,
  INITIAL_UNALLOCATED_SALES,
} from '../data/mockData';
import type {
  AuditLogDoc,
  InvitationDoc,
  MembershipDoc,
  StoreDoc,
  UserProfileDoc,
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

const RANGE_STORAGE_KEY = 'sticksmart_calculator_range_v1';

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
  calculatorRange: CalculatorDateRange;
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
    calculatorRange: loadSessionCalculatorRange(),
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

/**
 * Explicit local sandbox preview ONLY when invoked manually from demo preview mode.
 * Never loaded automatically and never mixed into authenticated Firebase workspaces.
 */
export function activateDemoSandboxSession(): void {
  const now = new Date().toISOString();
  const demoStores: StoreDoc[] = INITIAL_MERCHANTS.map((m, idx) => ({
    storeId: `str_demo_${idx + 1}`,
    merchantId: m.id,
    name: `${m.name} — Main Store`,
    nameNormalized: `${m.name.toLowerCase()} — main store`,
    code: idx === 0 ? 'MAIN-01' : 'MAIN-02',
    address: m.location,
    isPrimary: true,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    createdByUid: DEMO_AUTH_USER.id,
    updatedByUid: DEMO_AUTH_USER.id,
  }));

  state = {
    ...createCleanInitialState(true),
    isDemoMode: true,
    user: {
      ...DEMO_AUTH_USER,
      systemRoleId: 'owner',
      emailVerified: true,
      accountStatus: 'active',
    },
    merchants: INITIAL_MERCHANTS,
    activeMerchantId: INITIAL_MERCHANTS[0].id,
    stores: demoStores,
    activeStoreId: demoStores[0].storeId,
    products: INITIAL_PRODUCTS,
    sales: INITIAL_SALES,
    unallocatedSales: INITIAL_UNALLOCATED_SALES,
    customerPayments: INITIAL_PAYMENTS,
    purchases: INITIAL_PURCHASES,
    expenses: INITIAL_EXPENSES,
    refunds: INITIAL_REFUNDS,
    stockLosses: INITIAL_STOCK_LOSSES,
    supplierDiscrepancies: INITIAL_SUPPLIER_DISCREPANCIES,
    supplierReturns: INITIAL_SUPPLIER_RETURNS,
    movements: INITIAL_MOVEMENTS,
    stocktakes: INITIAL_STOCKTAKES,
    reconciliations: INITIAL_RECONCILIATIONS,
    closeouts: INITIAL_CLOSEOUTS,
    dailySummaries: INITIAL_DAILY_SUMMARIES,
    suppliers: INITIAL_SUPPLIERS,
    notifications: INITIAL_NOTIFICATIONS,
    team: INITIAL_TEAM.map((t) => ({
      ...t,
      systemRoleId: t.role === 'Owner' ? 'owner' : t.role === 'Manager' ? 'manager' : 'cashier',
      storeAccess: 'all',
      storeIds: [],
    })),
  };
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

export { DEMO_AUTH_USER };
