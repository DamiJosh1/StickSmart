import {
  DEMO_AUTH_USER,
  INITIAL_MERCHANTS,
  INITIAL_MOVEMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_PRODUCTS,
  INITIAL_PURCHASES,
  INITIAL_RECONCILIATIONS,
  INITIAL_SALES,
  INITIAL_STOCKTAKES,
  INITIAL_SUPPLIERS,
  INITIAL_TEAM,
} from '../data/mockData';
import type {
  AppNotification,
  AuthUser,
  Merchant,
  Product,
  Purchase,
  ReconciliationRecord,
  Sale,
  StockMovement,
  StocktakeSession,
  Supplier,
  SyncConnectionStatus,
  TeamMember,
} from '../types';

export interface AppStateSnapshot {
  user: AuthUser | null;
  merchants: Merchant[];
  activeMerchantId: string;
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  movements: StockMovement[];
  stocktakes: StocktakeSession[];
  reconciliations: ReconciliationRecord[];
  suppliers: Supplier[];
  notifications: AppNotification[];
  team: TeamMember[];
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
  }[] | null;
}

const initialState: AppStateSnapshot = {
  user: null,
  merchants: INITIAL_MERCHANTS,
  activeMerchantId: INITIAL_MERCHANTS[0].id,
  products: INITIAL_PRODUCTS,
  sales: INITIAL_SALES,
  purchases: INITIAL_PURCHASES,
  movements: INITIAL_MOVEMENTS,
  stocktakes: INITIAL_STOCKTAKES,
  reconciliations: INITIAL_RECONCILIATIONS,
  suppliers: INITIAL_SUPPLIERS,
  notifications: INITIAL_NOTIFICATIONS,
  team: INITIAL_TEAM,
  connectionStatus: 'Online',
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

let state: AppStateSnapshot = { ...initialState };
const listeners = new Set<() => void>();

export function getStoreState(): AppStateSnapshot {
  return state;
}

export function setStoreState(updater: (prev: AppStateSnapshot) => AppStateSnapshot): void {
  state = updater(state);
  listeners.forEach((listener) => listener());
}

export function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function simulateDelay(ms = 180): Promise<void> {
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
