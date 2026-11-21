import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { PaymentMethod, Product, Sale, SaleItem, StockMovement } from '../types';

export interface CreateSaleItemInput {
  productId: string;
  quantity: number;
  unit: string;
  unitPrice?: number;
}

export interface CreateSaleInput {
  merchantId: string;
  items: CreateSaleItemInput[];
  paymentMethod: PaymentMethod;
  notes?: string;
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

  async createSale(input: CreateSaleInput): Promise<Sale> {
    await simulateDelay(240);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const allowNegative = merchant?.preferences.allowNegativeStock ?? false;
    const isOffline = state.connectionStatus === 'Offline';
    const now = new Date().toISOString();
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

      let multiplier = 1;
      if (
        itemInput.unit !== product.baseUnit &&
        product.packagingConversion?.confirmedByMerchant &&
        product.packagingConversion.unitName === itemInput.unit
      ) {
        multiplier = product.packagingConversion.quantityInBaseUnit;
      }

      const baseQtySold = itemInput.quantity * multiplier;
      if (
        !allowNegative &&
        product.expectedQuantity !== null &&
        product.expectedQuantity - baseQtySold < 0
      ) {
        throw new Error(
          `Insufficient expected stock for ${product.name} (${product.expectedQuantity} ${product.baseUnit} available).`
        );
      }

      const lineTotal =
        itemInput.unitPrice !== undefined && !Number.isNaN(itemInput.unitPrice)
          ? itemInput.unitPrice * itemInput.quantity
          : undefined;

      saleItems.push({
        id: `si_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        productName: product.name,
        quantity: itemInput.quantity,
        unit: itemInput.unit,
        baseUnitQuantity: baseQtySold,
        unitPrice: itemInput.unitPrice,
        lineTotal,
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
        notes: isOffline ? 'Recorded offline (pending sync).' : undefined,
        recordedBy,
        recordedAt: now,
      });
    }

    const hasMissingPrices = saleItems.some((item) => item.lineTotal === undefined);
    const pricedSum = saleItems.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0);
    const totalAmount = saleItems.some((i) => i.lineTotal !== undefined) ? pricedSum : null;

    const newSale: Sale = {
      id: saleId,
      merchantId: input.merchantId,
      reference: ref,
      items: saleItems,
      paymentMethod: input.paymentMethod,
      totalAmount,
      hasMissingPrices,
      notes: input.notes?.trim() || undefined,
      recordedBy,
      recordedAt: now,
      syncState: isOffline ? 'Pending sync' : 'Synced',
      localTimestamp: isOffline ? now : undefined,
    };

    setStoreState((prev) => ({
      ...prev,
      sales: [newSale, ...prev.sales],
      products: prev.products.map((p) => productUpdates.get(p.id) ?? p),
      movements: [...movementsToAdd, ...prev.movements],
    }));

    return newSale;
  },
};
