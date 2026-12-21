import { billingService } from './billingService';
import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type WorkspaceWriteOp } from './workspaceFirestoreService';
import type {
  EntryType,
  PaymentMethod,
  PeriodCovered,
  Product,
  Sale,
  SaleItem,
  StockMovement,
  UnallocatedSaleRecord,
} from '../types';
import { toBusinessDate } from '../utils/money';

export interface CreateSaleItemInput {
  productId: string;
  quantity: number;
  unit: string;
  unitPrice?: number;
  discountAmount?: number;
  isEstimatedQuantity?: boolean;
  belowCostAcknowledged?: boolean;
  soldBeyondExpected?: boolean;
}

export interface CreateSaleInput {
  merchantId: string;
  items: CreateSaleItemInput[];
  paymentMethod: PaymentMethod;
  orderDiscountAmount?: number;
  paidAmount?: number;
  customerLabel?: string;
  dueDate?: string;
  businessDate?: string;
  entryType?: EntryType;
  periodCovered?: PeriodCovered;
  notes?: string;
  sellAnyway?: boolean;
  idempotencyKey?: string;
}

export function resolveUnitMultiplier(product: Product, unit: string): number {
  if (unit === product.baseUnit) return 1;
  const fromAdditional = product.additionalUnits?.find((u) => u.unit === unit);
  if (fromAdditional && fromAdditional.confirmedByMerchant) {
    return fromAdditional.conversionToBase;
  }
  if (
    product.packagingConversion?.confirmedByMerchant &&
    product.packagingConversion.unitName === unit
  ) {
    return product.packagingConversion.quantityInBaseUnit;
  }
  return 1;
}

export const salesService = {
  async listSales(merchantId: string): Promise<Sale[]> {
    await simulateDelay(140);
    return getStoreState().sales.filter((s) => s.merchantId === merchantId);
  },

  async getSaleById(saleId: string): Promise<Sale | null> {
    await simulateDelay(100);
    return getStoreState().sales.find((s) => s.id === saleId) ?? null;
  },

  findNearIdenticalRecentSale(
    merchantId: string,
    items: CreateSaleItemInput[],
    totalAmount: number,
    windowMs = 30_000
  ): Sale | null {
    const cutoff = Date.now() - windowMs;
    const sig = items
      .map((i) => `${i.productId}:${i.quantity}:${i.unit}`)
      .sort()
      .join('|');
    return (
      getStoreState().sales.find((s) => {
        if (s.merchantId !== merchantId) return false;
        if (s.recordStatus === 'Cancelled' || s.recordStatus === 'Reversed') return false;
        if (new Date(s.recordedAt).getTime() < cutoff) return false;
        const existingSig = s.items
          .map((i) => `${i.productId}:${i.quantity}:${i.unit}`)
          .sort()
          .join('|');
        return existingSig === sig && Math.abs((s.totalAmount ?? 0) - totalAmount) < 0.01;
      }) ?? null
    );
  },

  async createSale(input: CreateSaleInput): Promise<Sale> {
    await simulateDelay(140);
    const state = getStoreState();
    billingService.assertWritable(input.merchantId, 'record a sale');
    const key =
      input.idempotencyKey || `sale_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const existingDup = state.sales.find((s) => s.idempotencyKey === key);
    if (existingDup) return existingDup;

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const allowNegative = (merchant?.preferences.allowNegativeStock ?? false) || Boolean(input.sellAnyway);
    const isOffline = state.connectionStatus === 'Offline';
    const now = new Date().toISOString();
    const bDate = input.businessDate || toBusinessDate(now, tz);
    const isClosedDay = state.closeouts.some(
      (c) => c.merchantId === input.merchantId && c.businessDate === bDate && c.status === 'Closed'
    );

    const saleId = `sale_${Date.now()}`;
    const ref = `SAL-${new Date().getFullYear()}-${String(105 + state.sales.length).padStart(3, '0')}`;
    const recordedBy = state.user?.name ?? 'Merchant';

    const saleItems: SaleItem[] = [];
    const movementsToAdd: StockMovement[] = [];
    const productUpdates = new Map<string, Product>();

    for (const itemInput of input.items) {
      const product =
        productUpdates.get(itemInput.productId) ??
        state.products.find((p) => p.id === itemInput.productId);
      if (!product) {
        throw new Error('Selected product could not be found.');
      }
      if (itemInput.quantity <= 0) {
        throw new Error(`Quantity for ${product.name} must be greater than zero.`);
      }

      const multiplier = resolveUnitMultiplier(product, itemInput.unit);
      const baseQtySold = itemInput.quantity * multiplier;
      const exceedsExpected =
        product.expectedQuantity !== null && product.expectedQuantity - baseQtySold < 0;

      if (!allowNegative && exceedsExpected) {
        throw new Error(
          `Insufficient expected stock for ${product.name} (${product.expectedQuantity} ${product.baseUnit} available).`
        );
      }

      const grossLine =
        itemInput.unitPrice !== undefined && !Number.isNaN(itemInput.unitPrice)
          ? itemInput.unitPrice * itemInput.quantity
          : undefined;
      const lineDisc = itemInput.discountAmount ?? 0;
      const lineTotal =
        grossLine !== undefined ? Math.max(0, grossLine - lineDisc) : undefined;

      saleItems.push({
        id: `si_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        productName: product.name,
        quantity: itemInput.quantity,
        unit: itemInput.unit,
        baseUnitQuantity: baseQtySold,
        unitPrice: itemInput.unitPrice,
        unitCostSnapshot: product.currentCost !== undefined ? product.currentCost : null,
        discountAmount: lineDisc > 0 ? lineDisc : undefined,
        lineTotal,
        isEstimatedQuantity: itemInput.isEstimatedQuantity,
        belowCostAcknowledged: itemInput.belowCostAcknowledged,
        soldBeyondExpected: exceedsExpected || itemInput.soldBeyondExpected || undefined,
      });

      const nextExpected =
        product.expectedQuantity !== null
          ? allowNegative
            ? product.expectedQuantity - baseQtySold
            : Math.max(0, product.expectedQuantity - baseQtySold)
          : null;

      productUpdates.set(product.id, {
        ...product,
        expectedQuantity: nextExpected,
        status: {
          confidence: product.status.confidence === 'Unknown' ? 'Unknown' : 'Estimated',
          quantityState: computeQuantityState(nextExpected, product.lowStockThreshold),
          confidenceReason:
            product.status.confidence === 'Unknown'
              ? 'Sale recorded, but opening physical count is still Unknown.'
              : exceedsExpected
              ? 'Sold past recorded expected stock — physical count recommended.'
              : 'Based on recorded sales and receipts since last physical count.',
          lastVerifiedAt: product.status.lastVerifiedAt,
        },
        updatedAt: now,
      });

      movementsToAdd.push({
        id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        merchantId: input.merchantId,
        productId: product.id,
        productName: product.name,
        change: -baseQtySold,
        unit: product.baseUnit,
        reason: 'Sale',
        reference: ref,
        sourceType: 'sale',
        sourceId: saleId,
        notes: isOffline
          ? 'Recorded offline (pending sync).'
          : exceedsExpected
          ? 'Sold past expected stock — count check flagged.'
          : undefined,
        recordedBy,
        recordedAt: now,
        businessDate: bDate,
      });
    }

    const hasMissingPrices = saleItems.some((item) => item.lineTotal === undefined);
    const linesSum = saleItems.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0);
    const orderDisc = Math.max(0, input.orderDiscountAmount ?? 0);
    const totalAmount = saleItems.some((i) => i.lineTotal !== undefined)
      ? Math.max(0, linesSum - orderDisc)
      : null;

    const paidAmount =
      totalAmount !== null
        ? input.paidAmount !== undefined
          ? Math.max(0, Math.min(totalAmount, input.paidAmount))
          : input.paymentMethod === 'Credit / unpaid'
          ? 0
          : totalAmount
        : undefined;

    const newSale: Sale = {
      id: saleId,
      merchantId: input.merchantId,
      reference: ref,
      items: saleItems,
      paymentMethod: input.paymentMethod,
      totalAmount,
      discountAmount: orderDisc > 0 ? orderDisc : undefined,
      paidAmount,
      customerLabel: input.customerLabel?.trim() || undefined,
      dueDate: input.dueDate || undefined,
      hasMissingPrices,
      notes: input.notes?.trim() || undefined,
      recordedBy,
      recordedAt: now,
      businessDate: bDate,
      entryType: input.entryType ?? (bDate === toBusinessDate(now, tz) ? 'Live' : 'Late entry'),
      periodCovered: input.periodCovered,
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      idempotencyKey: key,
      amendedAfterClose: isClosedDay || undefined,
      syncState: isOffline ? 'Pending sync' : 'Synced',
      localTimestamp: isOffline ? now : undefined,
    };

    const prevSnap = getStoreState();
    setStoreState((prev) => ({
      ...prev,
      sales: [newSale, ...prev.sales],
      products: prev.products.map((p) => productUpdates.get(p.id) ?? p),
      movements: [...movementsToAdd, ...prev.movements],
      processedIdempotencyKeys: isOffline
        ? prev.processedIdempotencyKeys
        : [...prev.processedIdempotencyKeys, key],
    }));

    const ops: WorkspaceWriteOp[] = [
      {
        collectionName: 'app_sales',
        docId: newSale.id,
        data: newSale as unknown as Record<string, unknown>,
      },
      ...Array.from(productUpdates.values()).map((prod) => ({
        collectionName: 'app_products' as const,
        docId: prod.id,
        data: prod as unknown as Record<string, unknown>,
      })),
      ...movementsToAdd.map((mov) => ({
        collectionName: 'app_movements' as const,
        docId: mov.id,
        data: mov as unknown as Record<string, unknown>,
      })),
    ];
    try {
      await persistWorkspaceDocs(input.merchantId, ops);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        sales: prevSnap.sales,
        products: prevSnap.products,
        movements: prevSnap.movements,
        processedIdempotencyKeys: prevSnap.processedIdempotencyKeys,
      }));
      throw error;
    }

    return newSale;
  },

  async cancelSale(
    saleId: string,
    reason: string,
    restoreStock: boolean
  ): Promise<Sale> {
    await simulateDelay(140);
    const state = getStoreState();
    const target = state.sales.find((s) => s.id === saleId);
    if (!target) throw new Error('Sale could not be found.');
    billingService.assertWritable(target.merchantId, 'cancel a sale');
    if (target.recordStatus === 'Cancelled' || target.recordStatus === 'Reversed') {
      throw new Error('This sale has already been cancelled.');
    }

    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const isClosedDay = state.closeouts.some(
      (c) =>
        c.merchantId === target.merchantId &&
        c.businessDate === (target.businessDate ?? now.slice(0, 10)) &&
        c.status === 'Closed'
    );

    const reversalMovements: StockMovement[] = [];
    const productUpdates = new Map<string, Product>();

    if (restoreStock) {
      for (const item of target.items) {
        const product =
          productUpdates.get(item.productId) ??
          state.products.find((p) => p.id === item.productId);
        if (!product) continue;

        const nextQty =
          product.expectedQuantity !== null
            ? product.expectedQuantity + item.baseUnitQuantity
            : item.baseUnitQuantity;

        productUpdates.set(product.id, {
          ...product,
          expectedQuantity: nextQty,
          status: {
            ...product.status,
            confidence: product.status.confidence === 'Unknown' ? 'Unknown' : 'Estimated',
            quantityState: computeQuantityState(nextQty, product.lowStockThreshold),
          },
          updatedAt: now,
        });

        reversalMovements.push({
          id: `mov_cancel_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          merchantId: target.merchantId,
          productId: product.id,
          productName: product.name,
          change: item.baseUnitQuantity,
          unit: product.baseUnit,
          reason: 'Sale cancellation reversal',
          reference: `${target.reference}-CAN`,
          sourceType: 'adjustment',
          sourceId: target.id,
          notes: `Sale cancelled (${reason}) — goods returned / not handed to customer.`,
          recordedBy,
          recordedAt: now,
          businessDate: target.businessDate,
        });
      }
    }

    const cancelled: Sale = {
      ...target,
      recordStatus: 'Cancelled',
      cancelledReason: reason.trim() || 'Mistaken entry cancelled',
      cancelledBy: recordedBy,
      cancelledAt: now,
      stockRestoredOnCancel: restoreStock,
      amendedAfterClose: isClosedDay || target.amendedAfterClose,
    };

    const prevSnap = getStoreState();
    setStoreState((prev) => ({
      ...prev,
      sales: prev.sales.map((s) => (s.id === saleId ? cancelled : s)),
      products: prev.products.map((p) => productUpdates.get(p.id) ?? p),
      movements: [...reversalMovements, ...prev.movements],
    }));

    try {
      await persistWorkspaceDocs(target.merchantId, [
        {
          collectionName: 'app_sales',
          docId: cancelled.id,
          data: cancelled as unknown as Record<string, unknown>,
        },
        ...Array.from(productUpdates.values()).map((prod) => ({
          collectionName: 'app_products' as const,
          docId: prod.id,
          data: prod as unknown as Record<string, unknown>,
        })),
        ...reversalMovements.map((mov) => ({
          collectionName: 'app_movements' as const,
          docId: mov.id,
          data: mov as unknown as Record<string, unknown>,
        })),
      ]);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        sales: prevSnap.sales,
        products: prevSnap.products,
        movements: prevSnap.movements,
      }));
      throw error;
    }

    return cancelled;
  },

  async createUnallocatedSale(input: {
    merchantId: string;
    amount: number;
    paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
    businessDate: string;
    periodCovered: PeriodCovered;
    notes?: string;
  }): Promise<UnallocatedSaleRecord> {
    await simulateDelay(140);
    const state = getStoreState();
    billingService.assertWritable(input.merchantId, 'record turnover');
    const now = new Date().toISOString();
    const isOffline = state.connectionStatus === 'Offline';

    const record: UnallocatedSaleRecord = {
      id: `unalloc_${Date.now()}`,
      merchantId: input.merchantId,
      reference: `UNA-${new Date().getFullYear()}-${String(1 + state.unallocatedSales.length).padStart(3, '0')}`,
      amount: Math.round(input.amount * 100) / 100,
      paymentMethod: input.paymentMethod,
      businessDate: input.businessDate,
      recordedAt: now,
      periodCovered: input.periodCovered,
      entryType: 'Late entry',
      notes: input.notes?.trim() || undefined,
      recordedBy: state.user?.name ?? 'Merchant',
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      syncState: isOffline ? 'Pending sync' : 'Synced',
      idempotencyKey: `unalloc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };

    setStoreState((prev) => ({
      ...prev,
      unallocatedSales: [record, ...prev.unallocatedSales],
    }));
    await persistWorkspaceDoc(
      input.merchantId,
      'app_unallocated_sales',
      record.id,
      record as unknown as Record<string, unknown>
    );
    return record;
  },

  async allocateUnallocatedTurnover(
    unallocatedId: string,
    saleInput: CreateSaleInput
  ): Promise<Sale> {
    const newSale = await salesService.createSale({
      ...saleInput,
      entryType: 'Late entry',
    });
    let updatedRecord: UnallocatedSaleRecord | undefined;
    setStoreState((prev) => ({
      ...prev,
      unallocatedSales: prev.unallocatedSales.map((u) => {
        if (u.id === unallocatedId) {
          updatedRecord = { ...u, allocatedToSaleId: newSale.id };
          return updatedRecord;
        }
        return u;
      }),
    }));
    if (updatedRecord) {
      await persistWorkspaceDoc(
        saleInput.merchantId,
        'app_unallocated_sales',
        updatedRecord.id,
        updatedRecord as unknown as Record<string, unknown>
      );
    }
    return newSale;
  },
};
