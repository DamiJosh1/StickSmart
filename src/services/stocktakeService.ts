import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import type {
  Product,
  ReconciliationRecord,
  StockMovement,
  StocktakeEntry,
  StocktakeSession,
} from '../types';

export const stocktakeService = {
  async listStocktakes(merchantId: string): Promise<StocktakeSession[]> {
    await simulateDelay(140);
    return getStoreState().stocktakes.filter((s) => s.merchantId === merchantId);
  },

  async listReconciliations(merchantId: string): Promise<ReconciliationRecord[]> {
    await simulateDelay(140);
    return getStoreState().reconciliations.filter((r) => r.merchantId === merchantId);
  },

  async saveStocktake(input: {
    merchantId: string;
    title: string;
    entries: StocktakeEntry[];
    confirm: boolean;
    sessionId?: string;
  }): Promise<StocktakeSession> {
    await simulateDelay(240);
    const state = getStoreState();
    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const sessionId = input.sessionId ?? `st_${Date.now()}`;
    const ref = `ST-${new Date().getFullYear()}-${String(12 + state.stocktakes.length).padStart(2, '0')}`;

    const session: StocktakeSession = {
      id: sessionId,
      merchantId: input.merchantId,
      title: input.title.trim() || `Stock count — ${new Date().toLocaleDateString('en-NG')}`,
      status: input.confirm ? 'Counted' : 'Draft',
      entries: input.entries,
      createdBy: recordedBy,
      createdAt: now,
      completedAt: input.confirm ? now : null,
    };

    if (!input.confirm) {
      setStoreState((prev) => ({
        ...prev,
        stocktakes: prev.stocktakes.some((s) => s.id === sessionId)
          ? prev.stocktakes.map((s) => (s.id === sessionId ? session : s))
          : [session, ...prev.stocktakes],
      }));
      return session;
    }

    const productUpdates = new Map<string, Product>();
    const movementsToAdd: StockMovement[] = [];

    for (const entry of input.entries) {
      if (entry.countedQuantity === null || Number.isNaN(entry.countedQuantity)) continue;
      const product = state.products.find((p) => p.id === entry.productId);
      if (!product) continue;

      const prevExpected = product.expectedQuantity ?? 0;
      const diff = entry.countedQuantity - prevExpected;

      if (diff !== 0) {
        movementsToAdd.push({
          id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          merchantId: input.merchantId,
          productId: product.id,
          productName: product.name,
          change: diff,
          unit: product.baseUnit,
          reason: 'Count correction',
          reference: ref,
          sourceType: 'stocktake',
          sourceId: sessionId,
          notes: entry.notes?.trim() || `Physical count confirmed (${entry.countedQuantity} ${product.baseUnit}).`,
          recordedBy,
          recordedAt: now,
        });
      }

      productUpdates.set(product.id, {
        ...product,
        expectedQuantity: entry.countedQuantity,
        status: {
          confidence: 'Verified',
          quantityState: computeQuantityState(entry.countedQuantity, product.lowStockThreshold),
          confidenceReason: `Counted during ${session.title} (${ref}).`,
          lastVerifiedAt: now,
        },
        updatedAt: now,
      });
    }

    setStoreState((prev) => ({
      ...prev,
      stocktakes: prev.stocktakes.some((s) => s.id === sessionId)
        ? prev.stocktakes.map((s) => (s.id === sessionId ? session : s))
        : [session, ...prev.stocktakes],
      products: prev.products.map((p) => productUpdates.get(p.id) ?? p),
      movements: [...movementsToAdd, ...prev.movements],
      draftShelfCount: null,
    }));

    return session;
  },

  async saveReconciliation(input: {
    merchantId: string;
    missedSalesNote: string;
    newReceiptsNote: string;
    damageLossNote: string;
    countedCashTotal?: number | null;
    counts: StocktakeEntry[];
    confirm: boolean;
  }): Promise<ReconciliationRecord> {
    await simulateDelay(240);
    const state = getStoreState();
    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const recId = `rec_${Date.now()}`;
    const ref = `REC-${new Date().getFullYear()}-${String(10 + state.reconciliations.length).padStart(2, '0')}`;

    const record: ReconciliationRecord = {
      id: recId,
      merchantId: input.merchantId,
      date: now,
      missedSalesNote: input.missedSalesNote.trim(),
      newReceiptsNote: input.newReceiptsNote.trim(),
      damageLossNote: input.damageLossNote.trim(),
      countedCashTotal: input.countedCashTotal ?? null,
      counts: input.counts,
      status: input.confirm ? 'Reconciled' : 'Draft',
      recordedBy,
      createdAt: now,
      completedAt: input.confirm ? now : null,
    };

    if (!input.confirm) {
      setStoreState((prev) => ({
        ...prev,
        reconciliations: [record, ...prev.reconciliations],
      }));
      return record;
    }

    const productUpdates = new Map<string, Product>();
    const movementsToAdd: StockMovement[] = [];

    for (const entry of input.counts) {
      if (entry.countedQuantity === null || Number.isNaN(entry.countedQuantity)) continue;
      const product = state.products.find((p) => p.id === entry.productId);
      if (!product) continue;

      const prevExpected = product.expectedQuantity ?? 0;
      const diff = entry.countedQuantity - prevExpected;

      if (diff !== 0) {
        movementsToAdd.push({
          id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          merchantId: input.merchantId,
          productId: product.id,
          productName: product.name,
          change: diff,
          unit: product.baseUnit,
          reason: 'Count correction',
          reference: ref,
          sourceType: 'stocktake',
          sourceId: recId,
          notes: `End-of-day reconciliation count (${entry.countedQuantity} ${product.baseUnit}).`,
          recordedBy,
          recordedAt: now,
        });
      }

      productUpdates.set(product.id, {
        ...product,
        expectedQuantity: entry.countedQuantity,
        status: {
          confidence: 'Verified',
          quantityState: computeQuantityState(entry.countedQuantity, product.lowStockThreshold),
          confidenceReason: `Reconciled at end of day (${ref}).`,
          lastVerifiedAt: now,
        },
        updatedAt: now,
      });
    }

    setStoreState((prev) => ({
      ...prev,
      reconciliations: [record, ...prev.reconciliations],
      products: prev.products.map((p) => productUpdates.get(p.id) ?? p),
      movements: [...movementsToAdd, ...prev.movements],
    }));

    return record;
  },
};
