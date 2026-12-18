import { billingService } from './billingService';
import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type WorkspaceWriteOp } from './workspaceFirestoreService';
import { toBusinessDate } from '../utils/money';
import type {
  Product,
  ReconciliationRecord,
  StockLossRecord,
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
    scope?: StocktakeSession['scope'];
    scopeDetail?: string;
    blindCount?: boolean;
    entries: StocktakeEntry[];
    confirm: boolean;
    sessionId?: string;
  }): Promise<StocktakeSession> {
    const preState = getStoreState();
    if (!preState.isDemoMode) {
      billingService.assertWritable(input.merchantId, 'save a stocktake');
    }
    await simulateDelay(240);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone ?? 'Africa/Lagos';
    const now = new Date().toISOString();
    const bDate = toBusinessDate(now, tz);
    const recordedBy = state.user?.name ?? 'Merchant';
    const sessionId = input.sessionId ?? `st_${Date.now()}`;
    const ref = `ST-${new Date().getFullYear()}-${String(12 + state.stocktakes.length).padStart(2, '0')}`;

    const session: StocktakeSession = {
      id: sessionId,
      merchantId: input.merchantId,
      title: input.title.trim() || `Stock count — ${bDate}`,
      scope: input.scope ?? 'Selected products',
      scopeDetail: input.scopeDetail?.trim() || undefined,
      blindCount: input.blindCount ?? false,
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
      if (!state.isDemoMode) {
        await persistWorkspaceDoc(
          input.merchantId,
          'app_stocktakes',
          session.id,
          session as unknown as Record<string, unknown>
        );
      }
      return session;
    }

    const productUpdates = new Map<string, Product>();
    const movementsToAdd: StockMovement[] = [];
    const lossesToAdd: StockLossRecord[] = [];

    for (const entry of input.entries) {
      if (entry.countedQuantity === null || Number.isNaN(entry.countedQuantity)) continue;
      const product = state.products.find((p) => p.id === entry.productId);
      if (!product) continue;

      const prevExpected = product.expectedQuantity ?? 0;
      const diff = entry.countedQuantity - prevExpected;

      if (diff !== 0) {
        const splits = entry.splitReasons && entry.splitReasons.length > 0
          ? entry.splitReasons
          : [{ reason: 'Counting correction' as const, quantity: diff }];

        for (const split of splits) {
          if (split.quantity === 0) continue;
          const mappedReason =
            split.reason === 'Damaged goods'
              ? 'Damage'
              : split.reason === 'Expired goods'
              ? 'Expired'
              : split.reason === 'Missing / lost goods'
              ? 'Loss'
              : split.reason === 'Internal business use'
              ? 'Internal use'
              : 'Count correction';

          movementsToAdd.push({
            id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            merchantId: input.merchantId,
            productId: product.id,
            productName: product.name,
            change: split.quantity,
            unit: product.baseUnit,
            reason: mappedReason,
            reference: ref,
            sourceType: 'stocktake',
            sourceId: sessionId,
            notes: [
              `Stocktake: ${split.reason} (${split.quantity > 0 ? `+${split.quantity}` : split.quantity} ${product.baseUnit})`,
              split.note,
              entry.notes,
            ]
              .filter(Boolean)
              .join(' • '),
            recordedBy,
            recordedAt: now,
            businessDate: bDate,
          });

          // If loss-type discrepancy (negative quantity), record a StockLossRecord separately (Page 30-31)
          if (
            split.quantity < 0 &&
            (split.reason === 'Damaged goods' ||
              split.reason === 'Expired goods' ||
              split.reason === 'Missing / lost goods' ||
              split.reason === 'Internal business use')
          ) {
            const lossQty = Math.abs(split.quantity);
            const lossReason =
              split.reason === 'Damaged goods'
                ? 'Damaged'
                : split.reason === 'Expired goods'
                ? 'Expired'
                : split.reason === 'Internal business use'
                ? 'Used internally'
                : 'Missing';
            lossesToAdd.push({
              id: `loss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              merchantId: input.merchantId,
              reference: `LOSS-ST-${String(10 + state.stockLosses.length + lossesToAdd.length)}`,
              productId: product.id,
              productName: product.name,
              quantity: lossQty,
              unit: product.baseUnit,
              baseUnitQuantity: lossQty,
              unitCostSnapshot: product.currentCost ?? null,
              totalCost:
                product.currentCost !== null && product.currentCost !== undefined
                  ? product.currentCost * lossQty
                  : null,
              reason: lossReason,
              businessDate: bDate,
              recordedAt: now,
              entryType: 'Live',
              recordedBy,
              notes: split.note || `From stocktake ${ref}`,
              recordStatus: 'Confirmed',
              syncState: state.connectionStatus === 'Offline' ? 'Pending sync' : 'Synced',
              idempotencyKey: `idem_st_loss_${sessionId}_${product.id}_${lossReason}`,
            });
          }
        }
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
      stockLosses: [...lossesToAdd, ...prev.stockLosses],
      draftShelfCount: null,
    }));

    if (!state.isDemoMode) {
      const writes: WorkspaceWriteOp[] = [
        {
          collectionName: 'app_stocktakes',
          docId: session.id,
          data: session as unknown as Record<string, unknown>,
        },
      ];
      for (const [pid, prod] of productUpdates.entries()) {
        writes.push({
          collectionName: 'app_products',
          docId: pid,
          data: prod as unknown as Record<string, unknown>,
        });
      }
      for (const mov of movementsToAdd) {
        writes.push({
          collectionName: 'app_movements',
          docId: mov.id,
          data: mov as unknown as Record<string, unknown>,
        });
      }
      for (const loss of lossesToAdd) {
        writes.push({
          collectionName: 'app_stock_losses',
          docId: loss.id,
          data: loss as unknown as Record<string, unknown>,
        });
      }
      await persistWorkspaceDocs(input.merchantId, writes);
    }

    return session;
  },

  async saveReconciliation(input: {
    merchantId: string;
    missedSalesNote: string;
    newReceiptsNote: string;
    damageLossNote: string;
    openingFloat?: number;
    cashWithdrawals?: number;
    expectedClosingCash?: number;
    countedCashTotal?: number | null;
    cashDifference?: number | null;
    counts: StocktakeEntry[];
    confirm: boolean;
  }): Promise<ReconciliationRecord> {
    const preState = getStoreState();
    if (!preState.isDemoMode) {
      billingService.assertWritable(input.merchantId, 'save cash & stock reconciliation');
    }
    await simulateDelay(240);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const bDate = toBusinessDate(new Date().toISOString(), merchant?.timezone ?? 'Africa/Lagos');
    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const recId = `rec_${Date.now()}`;
    const ref = `REC-${new Date().getFullYear()}-${String(10 + state.reconciliations.length).padStart(2, '0')}`;

    const record: ReconciliationRecord = {
      id: recId,
      merchantId: input.merchantId,
      date: now,
      businessDate: bDate,
      openingFloat: input.openingFloat,
      cashWithdrawals: input.cashWithdrawals,
      expectedClosingCash: input.expectedClosingCash,
      countedCashTotal: input.countedCashTotal ?? null,
      cashDifference: input.cashDifference ?? null,
      missedSalesNote: input.missedSalesNote.trim(),
      newReceiptsNote: input.newReceiptsNote.trim(),
      damageLossNote: input.damageLossNote.trim(),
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
      if (!state.isDemoMode) {
        await persistWorkspaceDoc(
          input.merchantId,
          'app_reconciliations',
          record.id,
          record as unknown as Record<string, unknown>
        );
      }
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
          businessDate: bDate,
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

    if (!state.isDemoMode) {
      const writes: WorkspaceWriteOp[] = [
        {
          collectionName: 'app_reconciliations',
          docId: record.id,
          data: record as unknown as Record<string, unknown>,
        },
      ];
      for (const [pid, prod] of productUpdates.entries()) {
        writes.push({
          collectionName: 'app_products',
          docId: pid,
          data: prod as unknown as Record<string, unknown>,
        });
      }
      for (const mov of movementsToAdd) {
        writes.push({
          collectionName: 'app_movements',
          docId: mov.id,
          data: mov as unknown as Record<string, unknown>,
        });
      }
      await persistWorkspaceDocs(input.merchantId, writes);
    }

    return record;
  },
};
