import type {
  RefundOutcome,
  RefundRecord,
  ReturnStockCondition,
  StockLossReason,
  StockLossRecord,
  StockMovement,
  SupplierReturnOutcome,
  SupplierReturnReason,
  SupplierReturnRecord,
} from '../types';
import { toBusinessDate } from '../utils/money';
import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import { resolveUnitMultiplier } from './salesService';

export interface CreateStockLossInput {
  merchantId: string;
  productId: string;
  quantity: number;
  unit: string;
  reason: StockLossReason;
  businessDate?: string;
  photoName?: string;
  photoPreviewUrl?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface CreateCustomerReturnInput {
  merchantId: string;
  saleId: string;
  productId: string;
  quantity: number;
  unit: string;
  refundAmount: number;
  outcome: RefundOutcome;
  stockCondition: ReturnStockCondition;
  stockReturnConfirmed: boolean;
  refundConfirmed: boolean;
  reason: string;
}

export interface CreateSupplierReturnInput {
  merchantId: string;
  purchaseId: string;
  productId: string;
  quantity: number;
  unit: string;
  reason: SupplierReturnReason;
  expectedOutcome: SupplierReturnOutcome;
  expectedAmount: number | null;
  notes?: string;
}

function mapLossReasonToMovement(reason: StockLossReason) {
  if (reason === 'Damaged') return 'Damage' as const;
  if (reason === 'Expired') return 'Expired' as const;
  if (reason === 'Spoiled') return 'Spoiled' as const;
  if (reason === 'Used internally') return 'Internal use' as const;
  return 'Loss' as const;
}

export const returnsAndLossService = {
  async recordStockLoss(input: CreateStockLossInput): Promise<StockLossRecord> {
    await simulateDelay(200);
    const state = getStoreState();
    const product = state.products.find((p) => p.id === input.productId);
    if (!product) throw new Error('Product could not be found.');
    if (input.quantity <= 0 || Number.isNaN(input.quantity)) {
      throw new Error('Quantity lost must be greater than zero.');
    }

    const key =
      input.idempotencyKey || `loss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const dup = state.stockLosses.find((l) => l.idempotencyKey === key);
    if (dup) return dup;

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const now = new Date().toISOString();
    const bDate = input.businessDate || toBusinessDate(now, tz);
    const recordedBy = state.user?.name ?? 'Merchant';
    const isOffline = state.connectionStatus === 'Offline';

    const mult = resolveUnitMultiplier(product, input.unit);
    const baseQty = input.quantity * mult;
    const unitCost = product.currentCost !== undefined ? product.currentCost : null;
    const totalCost = unitCost !== null ? Math.round(unitCost * baseQty * 100) / 100 : null;
    const ref = `LOS-${new Date().getFullYear()}-${String(5 + state.stockLosses.length).padStart(3, '0')}`;

    const lossRecord: StockLossRecord = {
      id: `loss_${Date.now()}`,
      merchantId: input.merchantId,
      reference: ref,
      productId: product.id,
      productName: product.name,
      quantity: input.quantity,
      unit: input.unit,
      baseUnitQuantity: baseQty,
      unitCostSnapshot: unitCost,
      totalCost,
      reason: input.reason,
      businessDate: bDate,
      recordedAt: now,
      entryType: bDate === toBusinessDate(now, tz) ? 'Live' : 'Late entry',
      recordedBy,
      photoName: input.photoName,
      photoPreviewUrl: input.photoPreviewUrl,
      notes: input.notes?.trim() || undefined,
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      syncState: isOffline ? 'Pending sync' : 'Synced',
      idempotencyKey: key,
    };

    const nextExpected =
      product.expectedQuantity !== null ? Math.max(0, product.expectedQuantity - baseQty) : null;

    const movement: StockMovement = {
      id: `mov_loss_${Date.now()}`,
      merchantId: input.merchantId,
      productId: product.id,
      productName: product.name,
      change: -baseQty,
      unit: product.baseUnit,
      reason: mapLossReasonToMovement(input.reason),
      reference: ref,
      sourceType: 'loss',
      sourceId: lossRecord.id,
      notes: input.notes?.trim() || `${input.reason} stock loss recorded separately.`,
      recordedBy,
      recordedAt: now,
      businessDate: bDate,
    };

    setStoreState((prev) => ({
      ...prev,
      stockLosses: [lossRecord, ...prev.stockLosses],
      movements: [movement, ...prev.movements],
      products: prev.products.map((p) =>
        p.id === product.id
          ? {
              ...p,
              expectedQuantity: nextExpected,
              status: {
                confidence: p.status.confidence === 'Unknown' ? 'Unknown' : 'Estimated',
                quantityState: computeQuantityState(nextExpected, p.lowStockThreshold),
                confidenceReason: `Reduced by ${input.reason.toLowerCase()} record (${ref}).`,
                lastVerifiedAt: p.status.lastVerifiedAt,
              },
              updatedAt: now,
            }
          : p
      ),
    }));

    return lossRecord;
  },

  async recordCustomerReturn(input: CreateCustomerReturnInput): Promise<RefundRecord> {
    await simulateDelay(200);
    const state = getStoreState();
    const sale = state.sales.find((s) => s.id === input.saleId);
    if (!sale) throw new Error('Linked sale could not be found.');
    const product = state.products.find((p) => p.id === input.productId);
    if (!product) throw new Error('Product could not be found.');
    if (input.quantity <= 0) throw new Error('Returned quantity must be greater than zero.');

    // Enforce cap: cannot return more than originally sold across previous returns
    const soldLine = sale.items.find((i) => i.productId === product.id);
    if (!soldLine) throw new Error('This product was not part of the selected sale.');
    const mult = resolveUnitMultiplier(product, input.unit);
    const baseQty = input.quantity * mult;
    const previouslyReturnedBase = state.refunds
      .filter((r) => r.saleId === sale.id && r.productId === product.id && r.recordStatus !== 'Reversed')
      .reduce((acc, r) => acc + r.baseUnitQuantity, 0);

    if (previouslyReturnedBase + baseQty > soldLine.baseUnitQuantity) {
      throw new Error(
        `Return quantity exceeds original sold quantity (${soldLine.baseUnitQuantity} ${product.baseUnit}).`
      );
    }

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const now = new Date().toISOString();
    const bDate = toBusinessDate(now, tz);
    const recordedBy = state.user?.name ?? 'Merchant';
    const isOffline = state.connectionStatus === 'Offline';
    const ref = `RET-${new Date().getFullYear()}-${String(1 + state.refunds.length).padStart(3, '0')}`;

    const refundRecord: RefundRecord = {
      id: `ref_${Date.now()}`,
      merchantId: input.merchantId,
      reference: ref,
      saleId: sale.id,
      saleReference: sale.reference,
      customerLabel: sale.customerLabel,
      productId: product.id,
      productName: product.name,
      quantity: input.quantity,
      unit: input.unit,
      baseUnitQuantity: baseQty,
      refundAmount: Math.max(0, input.refundAmount),
      outcome: input.outcome,
      stockCondition: input.stockCondition,
      stockReturnConfirmed: input.stockReturnConfirmed,
      refundConfirmed: input.refundConfirmed,
      unitCostSnapshot: soldLine.unitCostSnapshot ?? product.currentCost ?? null,
      reason: input.reason.trim() || 'Customer return',
      businessDate: bDate,
      recordedAt: now,
      recordedBy,
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      syncState: isOffline ? 'Pending sync' : 'Synced',
      idempotencyKey: `ret_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };

    const newMovements: StockMovement[] = [];
    let nextExpected = product.expectedQuantity;
    let nextQuarantine = product.quarantineQuantity ?? 0;

    if (input.stockReturnConfirmed) {
      if (input.stockCondition === 'Resalable') {
        nextExpected = (product.expectedQuantity ?? 0) + baseQty;
        newMovements.push({
          id: `mov_ret_${Date.now()}`,
          merchantId: input.merchantId,
          productId: product.id,
          productName: product.name,
          change: baseQty,
          unit: product.baseUnit,
          reason: 'Return',
          reference: ref,
          sourceType: 'return',
          sourceId: refundRecord.id,
          notes: `Resalable return from ${sale.reference} (${input.outcome}).`,
          recordedBy,
          recordedAt: now,
          businessDate: bDate,
        });
      } else {
        // Damaged or Awaiting inspection -> Quarantine stock, NEVER silently mixed into resalable shelf stock!
        nextQuarantine += baseQty;
        newMovements.push({
          id: `mov_retq_${Date.now()}`,
          merchantId: input.merchantId,
          productId: product.id,
          productName: product.name,
          change: 0,
          unit: product.baseUnit,
          reason: 'Return',
          reference: ref,
          sourceType: 'return',
          sourceId: refundRecord.id,
          notes: `Quarantined ${baseQty} ${product.baseUnit} returned as "${input.stockCondition}" from ${sale.reference}.`,
          recordedBy,
          recordedAt: now,
          businessDate: bDate,
        });
      }
    }

    setStoreState((prev) => ({
      ...prev,
      refunds: [refundRecord, ...prev.refunds],
      movements: [...newMovements, ...prev.movements],
      products: prev.products.map((p) =>
        p.id === product.id
          ? {
              ...p,
              expectedQuantity: nextExpected,
              quarantineQuantity: nextQuarantine,
              status: {
                ...p.status,
                quantityState: computeQuantityState(nextExpected, p.lowStockThreshold),
              },
              updatedAt: now,
            }
          : p
      ),
    }));

    return refundRecord;
  },

  async recordSupplierReturn(input: CreateSupplierReturnInput): Promise<SupplierReturnRecord> {
    await simulateDelay(200);
    const state = getStoreState();
    const purchase = state.purchases.find((p) => p.id === input.purchaseId);
    if (!purchase) throw new Error('Linked purchase could not be found.');
    const product = state.products.find((p) => p.id === input.productId);
    if (!product) throw new Error('Product could not be found.');
    if (input.quantity <= 0) throw new Error('Return quantity must be greater than zero.');

    const purchasedLine = purchase.items.find((i) => i.productId === product.id);
    if (!purchasedLine || purchasedLine.receivedQuantity <= 0) {
      throw new Error('This product has no received quantity on that purchase.');
    }

    const mult = resolveUnitMultiplier(product, input.unit);
    const baseQty = input.quantity * mult;
    const prevReturned = state.supplierReturns
      .filter((r) => r.purchaseId === purchase.id && r.productId === product.id)
      .reduce((acc, r) => acc + r.baseUnitQuantity, 0);

    if (prevReturned + baseQty > purchasedLine.baseUnitReceivedQuantity) {
      throw new Error(
        `Cannot return more than the unreturned received quantity (${purchasedLine.baseUnitReceivedQuantity - prevReturned} ${product.baseUnit}).`
      );
    }

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const now = new Date().toISOString();
    const bDate = toBusinessDate(now, tz);
    const recordedBy = state.user?.name ?? 'Merchant';
    const ref = `SRET-${new Date().getFullYear()}-${String(1 + state.supplierReturns.length).padStart(3, '0')}`;

    const sret: SupplierReturnRecord = {
      id: `sret_${Date.now()}`,
      merchantId: input.merchantId,
      reference: ref,
      supplierId: purchase.supplierId || 'unknown',
      supplierName: purchase.supplierName || 'Supplier',
      purchaseId: purchase.id,
      purchaseReference: purchase.reference,
      productId: product.id,
      productName: product.name,
      quantity: input.quantity,
      unit: input.unit,
      baseUnitQuantity: baseQty,
      reason: input.reason,
      expectedOutcome: input.expectedOutcome,
      expectedAmount: input.expectedAmount,
      receivedAmount: 0,
      creditStatus: 'Expected',
      confirmationStatus: 'Confirmed',
      businessDate: bDate,
      recordedAt: now,
      recordedBy,
      notes: input.notes?.trim() || undefined,
      idempotencyKey: `sret_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };

    const nextExpected =
      product.expectedQuantity !== null ? Math.max(0, product.expectedQuantity - baseQty) : null;

    const movement: StockMovement = {
      id: `mov_sret_${Date.now()}`,
      merchantId: input.merchantId,
      productId: product.id,
      productName: product.name,
      change: -baseQty,
      unit: product.baseUnit,
      reason: 'Supplier return',
      reference: ref,
      sourceType: 'supplier_return',
      sourceId: sret.id,
      notes: `Returned to ${sret.supplierName} (${input.reason}). Expected: ${input.expectedOutcome}.`,
      recordedBy,
      recordedAt: now,
      businessDate: bDate,
    };

    setStoreState((prev) => ({
      ...prev,
      supplierReturns: [sret, ...prev.supplierReturns],
      movements: [movement, ...prev.movements],
      products: prev.products.map((p) =>
        p.id === product.id
          ? {
              ...p,
              expectedQuantity: nextExpected,
              status: {
                ...p.status,
                quantityState: computeQuantityState(nextExpected, p.lowStockThreshold),
              },
              updatedAt: now,
            }
          : p
      ),
    }));

    return sret;
  },

  markSupplierCreditReceived(supplierReturnId: string, receivedAmount: number): void {
    setStoreState((prev) => ({
      ...prev,
      supplierReturns: prev.supplierReturns.map((r) =>
        r.id === supplierReturnId
          ? {
              ...r,
              receivedAmount,
              creditStatus: 'Received',
              confirmationStatus: 'Supplier acknowledged',
            }
          : r
      ),
    }));
  },
};
