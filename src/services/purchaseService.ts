import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { Product, Purchase, PurchaseItem, StockMovement } from '../types';

export interface CreatePurchaseItemInput {
  productId: string | null;
  newProductName?: string;
  extractedDescription?: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unit: string;
  costPerUnit?: number;
  notes?: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

export interface CreatePurchaseInput {
  merchantId: string;
  supplierId?: string | null;
  supplierName?: string;
  invoiceReference?: string;
  purchaseDate: string;
  items: CreatePurchaseItemInput[];
}

export const purchaseService = {
  async listPurchases(merchantId: string): Promise<Purchase[]> {
    await simulateDelay(140);
    return getStoreState().purchases.filter((p) => p.merchantId === merchantId);
  },

  async getPurchaseById(purchaseId: string): Promise<Purchase | null> {
    await simulateDelay(100);
    return getStoreState().purchases.find((p) => p.id === purchaseId) ?? null;
  },

  async createPurchase(input: CreatePurchaseInput): Promise<Purchase> {
    await simulateDelay(240);
    const state = getStoreState();
    const isOffline = state.connectionStatus === 'Offline';
    const now = new Date().toISOString();
    const purchaseId = `pur_${Date.now()}`;
    const ref = `RCV-${new Date().getFullYear()}-${String(42 + state.purchases.length).padStart(3, '0')}`;
    const recordedBy = state.user?.name ?? 'Merchant';

    const supplier = input.supplierId
      ? state.suppliers.find((s) => s.id === input.supplierId)
      : undefined;

    const purchaseItems: PurchaseItem[] = [];
    const movementsToAdd: StockMovement[] = [];
    const productUpdates = new Map<string, Product>();
    const newlyCreatedProducts: Product[] = [];

    for (const line of input.items) {
      let product = line.productId
        ? productUpdates.get(line.productId) ?? state.products.find((p) => p.id === line.productId)
        : undefined;

      if (!product && line.newProductName?.trim()) {
        const createdProd: Product = {
          id: `prod_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          merchantId: input.merchantId,
          name: line.newProductName.trim(),
          baseUnit: line.unit || 'pieces',
          expectedQuantity: 0,
          lowStockThreshold: 10,
          aliases: [],
          status: {
            confidence: 'Estimated',
            quantityState: 'Out of stock',
            confidenceReason: 'Created from purchase receipt.',
            lastVerifiedAt: null,
          },
          updatedAt: now,
        };
        product = createdProd;
        newlyCreatedProducts.push(createdProd);
      }

      if (!product) {
        throw new Error('Every received line must be matched to a product or create a new one.');
      }

      let multiplier = 1;
      if (
        line.unit !== product.baseUnit &&
        product.packagingConversion?.confirmedByMerchant &&
        product.packagingConversion.unitName === line.unit
      ) {
        multiplier = product.packagingConversion.quantityInBaseUnit;
      }

      const baseReceived = line.receivedQuantity * multiplier;

      purchaseItems.push({
        id: `pi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        extractedDescription: line.extractedDescription,
        productName: product.name,
        orderedQuantity: line.orderedQuantity,
        receivedQuantity: line.receivedQuantity,
        unit: line.unit,
        baseUnitReceivedQuantity: baseReceived,
        costPerUnit: line.costPerUnit,
        notes: line.notes?.trim() || undefined,
        matchConfidence: line.matchConfidence,
      });

      if (baseReceived > 0) {
        const nextQty =
          product.expectedQuantity !== null ? product.expectedQuantity + baseReceived : baseReceived;

        productUpdates.set(product.id, {
          ...product,
          expectedQuantity: nextQty,
          status: {
            confidence: product.status.confidence === 'Unknown' ? 'Estimated' : 'Estimated',
            quantityState: computeQuantityState(nextQty, product.lowStockThreshold),
            confidenceReason: `Updated after confirmed receipt ${ref}.`,
            lastVerifiedAt: product.status.lastVerifiedAt,
          },
          updatedAt: now,
        });

        movementsToAdd.push({
          id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          merchantId: input.merchantId,
          productId: product.id,
          productName: product.name,
          change: baseReceived,
          unit: product.baseUnit,
          reason: 'Purchase received',
          reference: ref,
          sourceType: 'purchase',
          sourceId: purchaseId,
          notes: line.notes?.trim() || undefined,
          recordedBy,
          recordedAt: now,
        });
      }
    }

    const isPartial = purchaseItems.some((item) => item.receivedQuantity < item.orderedQuantity);
    const hasCosts = purchaseItems.some((item) => item.costPerUnit !== undefined);
    const totalCost = hasCosts
      ? purchaseItems.reduce(
          (sum, item) => sum + (item.costPerUnit ?? 0) * item.receivedQuantity,
          0
        )
      : null;

    const newPurchase: Purchase = {
      id: purchaseId,
      merchantId: input.merchantId,
      reference: ref,
      supplierId: supplier?.id ?? null,
      supplierName: supplier?.name ?? (input.supplierName?.trim() || 'Open market / unspecified'),
      invoiceReference: input.invoiceReference?.trim() || undefined,
      purchaseDate: input.purchaseDate,
      items: purchaseItems,
      status: isPartial ? 'Partial' : 'Received',
      totalCost,
      recordedBy,
      recordedAt: now,
      syncState: isOffline ? 'Pending sync' : 'Synced',
      localTimestamp: isOffline ? now : undefined,
    };

    setStoreState((prev) => ({
      ...prev,
      purchases: [newPurchase, ...prev.purchases],
      products: [
        ...newlyCreatedProducts.map((np) => productUpdates.get(np.id) ?? np),
        ...prev.products.map((p) => productUpdates.get(p.id) ?? p),
      ],
      movements: [...movementsToAdd, ...prev.movements],
      suppliers: supplier
        ? prev.suppliers.map((s) =>
            s.id === supplier.id ? { ...s, lastReceivedAt: now } : s
          )
        : prev.suppliers,
    }));

    return newPurchase;
  },
};
