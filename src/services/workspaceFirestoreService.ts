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
  | 'app_money_entries'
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

export function getReadableFirestoreErrorMessage(error: unknown, fallback = 'Unable to save to the cloud right now. Please try again.'): string {
  if (!error) return fallback;
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      const inner = parsed.error || '';
      if (/permission-denied|insufficient permissions/i.test(inner)) {
        return 'Permission denied while syncing your shop data. Verify your email or retry signing in, your existing records are safe.';
      }
      if (/offline|unavailable|deadline-exceeded|network/i.test(inner)) {
        return 'Network connection interrupted before saving completed. Check your internet and try again.';
      }
      return inner || fallback;
    } catch {
      return fallback;
    }
  }
  if (/permission-denied|insufficient permissions/i.test(raw)) {
    return 'Permission denied while syncing your shop data. Verify your email or retry signing in, your existing records are safe.';
  }
  return raw || fallback;
}

export async function persistWorkspaceDocs(
  merchantId: string,
  writes: WorkspaceWriteOp[]
): Promise<void> {
  const state = getStoreState();
  if (state.isDemoMode || writes.length === 0) return;
  if (!auth.currentUser) {
    throw new Error('Your sign-in session expired. Please sign in again before saving.');
  }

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
  if (state.isDemoMode) return;
  if (!auth.currentUser) {
    throw new Error('Your sign-in session expired. Please sign in again before saving.');
  }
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
const failedSyncCollections = new Set<AppOperationalCollection>();

export function clearWorkspaceOperationsSubscriptions(): void {
  for (const unsub of opsUnsubs) {
    unsub();
  }
  opsUnsubs = [];
  activeOpsMerchantId = '';
  failedSyncCollections.clear();
}

function asSortableString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function compareDesc(a: unknown, b: unknown): number {
  return asSortableString(b).localeCompare(asSortableString(a));
}

const CRITICAL_SYNC_COLLECTIONS = new Set<AppOperationalCollection>([
  'app_products',
  'app_sales',
  'app_purchases',
  'app_expenses',
  'app_movements',
]);

const COLLECTION_LABELS: Partial<Record<AppOperationalCollection, string>> = {
  app_products: 'products',
  app_sales: 'sales',
  app_purchases: 'purchases',
  app_expenses: 'expenses',
  app_movements: 'stock history',
};

export function subscribeWorkspaceOperations(
  merchantId: string,
  options?: { force?: boolean }
): void {
  if (!merchantId || getStoreState().isDemoMode) return;
  if (!options?.force && activeOpsMerchantId === merchantId) return;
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
        if (CRITICAL_SYNC_COLLECTIONS.has(collectionName)) {
          failedSyncCollections.delete(collectionName);
        }
        const docs = snap.docs.map((d) => d.data() as T);
        apply(docs);
        if (CRITICAL_SYNC_COLLECTIONS.has(collectionName) && failedSyncCollections.size === 0) {
          setStoreState((prev) =>
            prev.workspaceSyncError ? { ...prev, workspaceSyncError: null } : prev
          );
        }
      },
      (error) => {
        const code = (error as { code?: string } | null)?.code;
        console.warn(`Workspace sync warning on ${collectionName}:`, code ?? '', error?.message ?? error);
        if (CRITICAL_SYNC_COLLECTIONS.has(collectionName)) {
          failedSyncCollections.add(collectionName);
          const names = Array.from(failedSyncCollections)
            .map((col) => COLLECTION_LABELS[col] ?? col)
            .join(', ');
          const message =
            code === 'permission-denied'
              ? `We could not load your saved ${names} right now (permissions check failed). Your data is safe and has NOT been deleted.`
              : `We could not reach your saved ${names} right now. Check your connection and tap Retry, your data is safe.`;
          setStoreState((prev) => ({
            ...prev,
            ...(collectionName === 'app_products' ? { workspaceDataLoaded: true } : {}),
            workspaceSyncError: message,
          }));
        }
      }
    );
    opsUnsubs.push(unsub);
  };

  listen<Product>('app_products', (items) => {
    setStoreState((prev) => ({
      ...prev,
      workspaceDataLoaded: true,
      products: items.sort((a, b) => compareDesc(a.updatedAt, b.updatedAt)),
    }));
  });

  listen<Sale>('app_sales', (items) => {
    setStoreState((prev) => ({
      ...prev,
      sales: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<UnallocatedSaleRecord>('app_unallocated_sales', (items) => {
    setStoreState((prev) => ({
      ...prev,
      unallocatedSales: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<CustomerPayment>('app_customer_payments', (items) => {
    setStoreState((prev) => ({
      ...prev,
      customerPayments: items.sort((a, b) => compareDesc(a.receivedAt, b.receivedAt)),
    }));
  });

  listen<Purchase>('app_purchases', (items) => {
    setStoreState((prev) => ({
      ...prev,
      purchases: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<Expense>('app_expenses', (items) => {
    setStoreState((prev) => ({
      ...prev,
      expenses: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<MoneyEntry>('app_money_entries', (items) => {
    setStoreState((prev) => ({
      ...prev,
      moneyEntries: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<RefundRecord>('app_refunds', (items) => {
    setStoreState((prev) => ({
      ...prev,
      refunds: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<StockLossRecord>('app_stock_losses', (items) => {
    setStoreState((prev) => ({
      ...prev,
      stockLosses: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<SupplierDiscrepancy>('app_supplier_discrepancies', (items) => {
    setStoreState((prev) => ({
      ...prev,
      supplierDiscrepancies: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<SupplierReturnRecord>('app_supplier_returns', (items) => {
    setStoreState((prev) => ({
      ...prev,
      supplierReturns: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<StockMovement>('app_movements', (items) => {
    setStoreState((prev) => ({
      ...prev,
      movements: items.sort((a, b) => compareDesc(a.recordedAt, b.recordedAt)),
    }));
  });

  listen<StocktakeSession>('app_stocktakes', (items) => {
    setStoreState((prev) => ({
      ...prev,
      stocktakes: items.sort((a, b) => compareDesc(a.createdAt, b.createdAt)),
    }));
  });

  listen<ReconciliationRecord>('app_reconciliations', (items) => {
    setStoreState((prev) => ({
      ...prev,
      reconciliations: items.sort((a, b) => compareDesc(a.createdAt, b.createdAt)),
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
      closeouts: closeouts.sort((a, b) => compareDesc(a.businessDate, b.businessDate)),
      dailySummaries: summaries.sort((a, b) => compareDesc(a.businessDate, b.businessDate)),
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
