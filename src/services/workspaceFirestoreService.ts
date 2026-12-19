import {
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { AppDomainError } from '../shared';
import type {
  AppNotification,
  CustomerPayment,
  DailyCloseoutRecord,
  DailySummarySnapshot,
  Expense,
  MerchantPreferences,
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
  UnallocatedSaleRecord,
} from '../types';
import { getStoreState, setStoreState } from './dataStore';

export type AppOperationalCollection =
  | 'app_products'
  | 'app_sales'
  | 'app_unallocated_sales'
  | 'app_customer_payments'
  | 'app_purchases'
  | 'app_expenses'
  | 'app_refunds'
  | 'app_stock_losses'
  | 'app_supplier_discrepancies'
  | 'app_supplier_returns'
  | 'app_movements'
  | 'app_stocktakes'
  | 'app_reconciliations'
  | 'app_closeouts'
  | 'app_suppliers'
  | 'app_notifications'
  | 'app_preferences';

export interface WorkspaceWriteOp {
  collectionName: AppOperationalCollection;
  docId: string;
  data: Record<string, unknown>;
}

const MAX_INLINE_DATA_URI_CHARS = 240_000;

export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val === undefined) continue;
      if (
        (key === 'photoPreviewUrl' || key === 'receiptPreviewUrl' || key === 'photoUrl') &&
        typeof val === 'string' &&
        val.startsWith('data:') &&
        val.length > MAX_INLINE_DATA_URI_CHARS
      ) {
        continue;
      }
      out[key] = sanitizeForFirestore(val);
    }
    return out as T;
  }
  return value;
}

export async function persistWorkspaceDocs(
  merchantId: string,
  writes: WorkspaceWriteOp[]
): Promise<void> {
  const state = getStoreState();
  if (state.isDemoMode || !auth.currentUser || writes.length === 0) return;

  const chunkSize = 400;
  try {
    for (let i = 0; i < writes.length; i += chunkSize) {
      const slice = writes.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = doc(db, `merchants/${merchantId}/${op.collectionName}`, op.docId);
        const sanitized = sanitizeForFirestore({
          ...op.data,
          id: op.docId,
          merchantId,
        });
        batch.set(ref, sanitized, { merge: true });
      }
      await batch.commit();
    }
  } catch (error) {
    if (error instanceof AppDomainError) throw error;
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `merchants/${merchantId}/${writes[0]?.collectionName ?? 'app_products'}`,
      auth
    );
  }
}

export async function persistWorkspaceDoc(
  merchantId: string,
  collectionName: AppOperationalCollection,
  docId: string,
  data: Record<string, unknown>
): Promise<void> {
  const state = getStoreState();
  if (state.isDemoMode || !auth.currentUser) return;
  const path = `merchants/${merchantId}/${collectionName}/${docId}`;
  try {
    await setDoc(
      doc(db, path),
      sanitizeForFirestore({
        ...data,
        id: docId,
        merchantId,
      }),
      { merge: true }
    );
  } catch (error) {
    if (error instanceof AppDomainError) throw error;
    handleFirestoreError(error, OperationType.WRITE, path, auth);
  }
}

interface CloseoutStoredDoc extends DailyCloseoutRecord {
  summarySnapshot?: DailySummarySnapshot;
}

interface PreferencesStoredDoc {
  id: string;
  merchantId: string;
  preferences: MerchantPreferences;
  updatedAt: string;
}

let activeOpsMerchantId = '';
let opsUnsubs: Unsubscribe[] = [];

export function clearWorkspaceOperationsSubscriptions(): void {
  for (const unsub of opsUnsubs) {
    unsub();
  }
  opsUnsubs = [];
  activeOpsMerchantId = '';
}

export function subscribeWorkspaceOperations(merchantId: string): void {
  if (!merchantId || getStoreState().isDemoMode || activeOpsMerchantId === merchantId) return;
  clearWorkspaceOperationsSubscriptions();
  activeOpsMerchantId = merchantId;

  const listen = <T>(
    collectionName: AppOperationalCollection,
    apply: (items: T[]) => void
  ) => {
    const colPath = `merchants/${merchantId}/${collectionName}`;
    const unsub = onSnapshot(
      query(collection(db, colPath), where('merchantId', '==', merchantId)),
      (snap) => {
        const docs = snap.docs.map((d) => d.data() as T);
        apply(docs);
      },
      () => {
        // Ignore subcollection read errors when actor's RBAC role omits a domain (e.g. cashier vs expenses)
      }
    );
    opsUnsubs.push(unsub);
  };

  listen<Product>('app_products', (items) => {
    setStoreState((prev) => ({
      ...prev,
      products: items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }));
  });

  listen<Sale>('app_sales', (items) => {
    setStoreState((prev) => ({
      ...prev,
      sales: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<UnallocatedSaleRecord>('app_unallocated_sales', (items) => {
    setStoreState((prev) => ({
      ...prev,
      unallocatedSales: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<CustomerPayment>('app_customer_payments', (items) => {
    setStoreState((prev) => ({
      ...prev,
      customerPayments: items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    }));
  });

  listen<Purchase>('app_purchases', (items) => {
    setStoreState((prev) => ({
      ...prev,
      purchases: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<Expense>('app_expenses', (items) => {
    setStoreState((prev) => ({
      ...prev,
      expenses: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<RefundRecord>('app_refunds', (items) => {
    setStoreState((prev) => ({
      ...prev,
      refunds: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<StockLossRecord>('app_stock_losses', (items) => {
    setStoreState((prev) => ({
      ...prev,
      stockLosses: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<SupplierDiscrepancy>('app_supplier_discrepancies', (items) => {
    setStoreState((prev) => ({
      ...prev,
      supplierDiscrepancies: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<SupplierReturnRecord>('app_supplier_returns', (items) => {
    setStoreState((prev) => ({
      ...prev,
      supplierReturns: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<StockMovement>('app_movements', (items) => {
    setStoreState((prev) => ({
      ...prev,
      movements: items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    }));
  });

  listen<StocktakeSession>('app_stocktakes', (items) => {
    setStoreState((prev) => ({
      ...prev,
      stocktakes: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));
  });

  listen<ReconciliationRecord>('app_reconciliations', (items) => {
    setStoreState((prev) => ({
      ...prev,
      reconciliations: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));
  });

  listen<CloseoutStoredDoc>('app_closeouts', (items) => {
    const closeouts: DailyCloseoutRecord[] = [];
    const summaries: DailySummarySnapshot[] = [];
    for (const item of items) {
      const { summarySnapshot, ...rest } = item;
      closeouts.push(rest);
      if (summarySnapshot) {
        summaries.push(summarySnapshot);
      }
    }
    setStoreState((prev) => ({
      ...prev,
      closeouts: closeouts.sort((a, b) => b.businessDate.localeCompare(a.businessDate)),
      dailySummaries: summaries.sort((a, b) => b.businessDate.localeCompare(a.businessDate)),
    }));
  });

  listen<Supplier & { mergedIntoId?: string }>('app_suppliers', (items) => {
    setStoreState((prev) => ({
      ...prev,
      suppliers: items.filter((s) => !s.mergedIntoId),
    }));
  });

  listen<AppNotification>('app_notifications', (items) => {
    setStoreState((prev) => ({
      ...prev,
      notifications: items,
    }));
  });

  listen<PreferencesStoredDoc>('app_preferences', (items) => {
    const prefDoc = items.find((p) => p.id === 'default') ?? items[0];
    if (!prefDoc?.preferences) return;
    setStoreState((prev) => ({
      ...prev,
      merchants: prev.merchants.map((m) =>
        m.id === merchantId
          ? {
              ...m,
              preferences: {
                ...m.preferences,
                ...prefDoc.preferences,
              },
            }
          : m
      ),
    }));
  });
}
