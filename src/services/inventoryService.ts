import { billingService } from './billingService';
import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import {
  persistWorkspaceDoc,
  persistWorkspaceDocs,
  type WorkspaceWriteOp,
} from './workspaceFirestoreService';
import type {
  MovementReason,
  PackagingConversion,
  PriceHistoryEntry,
  Product,
  ProductUnit,
  StockMovement,
} from '../types';
import { toBusinessDate } from '../utils/money';

export interface CreateProductInput {
  name: string;
  sku?: string;
  category?: string;
  baseUnit: string;
  initialQuantity?: number | null;
  lowStockThreshold?: number;
  defaultSellingPrice?: number;
  currentCost?: number | null;
  aliases?: string[];
  barcode?: string;
  photoUrl?: string;
  packagingConversion?: PackagingConversion | null;
  additionalUnits?: ProductUnit[];
}

export interface AdjustStockInput {
  productId: string;
  change: number;
  reason: MovementReason;
  notes?: string;
}

export const inventoryService = {
  async listProducts(merchantId: string): Promise<Product[]> {
    await simulateDelay(140);
    return getStoreState().products.filter((p) => p.merchantId === merchantId);
  },

  async getProductById(productId: string): Promise<Product | null> {
    await simulateDelay(100);
    return getStoreState().products.find((p) => p.id === productId) ?? null;
  },

  async createProduct(merchantId: string, input: CreateProductInput): Promise<Product> {
    await simulateDelay(140);
    const state = getStoreState();
    billingService.assertWithinQuota(merchantId, 'products');
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';

    const initialQty =
      input.initialQuantity !== undefined && input.initialQuantity !== null
        ? input.initialQuantity
        : null;
    const threshold = input.lowStockThreshold ?? 10;
    const productId = `prod_${Date.now()}`;

    const initialHistory: PriceHistoryEntry[] =
      input.defaultSellingPrice !== undefined || input.currentCost !== undefined
        ? [
            {
              id: `ph_${Date.now()}`,
              productId,
              newPrice: input.defaultSellingPrice ?? 0,
              newCost: input.currentCost ?? null,
              effectiveAt: now,
              changedBy: recordedBy,
              note: 'Initial product setup',
            },
          ]
        : [];

    const newProduct: Product = {
      id: productId,
      merchantId,
      name: input.name.trim(),
      sku: input.sku?.trim() || undefined,
      category: input.category?.trim() || undefined,
      baseUnit: input.baseUnit.trim(),
      expectedQuantity: initialQty,
      lowStockThreshold: threshold,
      defaultSellingPrice: input.defaultSellingPrice,
      currentCost: input.currentCost !== undefined ? input.currentCost : null,
      aliases: input.aliases ?? [],
      barcode: input.barcode?.trim() || undefined,
      photoUrl: input.photoUrl?.trim() || undefined,
      packagingConversion:
        input.packagingConversion && input.packagingConversion.confirmedByMerchant
          ? input.packagingConversion
          : null,
      additionalUnits: input.additionalUnits?.map((u) => ({ ...u, productId })),
      priceHistory: initialHistory,
      status: {
        confidence: initialQty !== null ? 'Verified' : 'Unknown',
        quantityState: computeQuantityState(initialQty, threshold),
        confidenceReason:
          initialQty !== null
            ? 'Opening stock confirmed when product was added.'
            : 'Product added without opening physical count.',
        lastVerifiedAt: initialQty !== null ? now : null,
      },
      updatedAt: now,
    };

    const openingMovement: StockMovement[] =
      initialQty !== null
        ? [
            {
              id: `mov_open_${Date.now()}`,
              merchantId,
              productId,
              productName: newProduct.name,
              change: initialQty,
              unit: newProduct.baseUnit,
              reason: 'Opening balance',
              reference: `OPN-${new Date().getFullYear()}-${String(state.movements.length + 1).padStart(3, '0')}`,
              sourceType: 'opening_balance',
              sourceId: productId,
              notes: 'Opening physical count saved on product creation.',
              recordedBy,
              recordedAt: now,
              businessDate: toBusinessDate(now, tz),
            },
          ]
        : [];

    const prevProducts = getStoreState().products;
    const prevMovements = getStoreState().movements;
    setStoreState((prev) => ({
      ...prev,
      products: [newProduct, ...prev.products],
      movements: [...openingMovement, ...prev.movements],
    }));

    const ops: WorkspaceWriteOp[] = [
      {
        collectionName: 'app_products',
        docId: newProduct.id,
        data: newProduct as unknown as Record<string, unknown>,
      },
      ...openingMovement.map((m) => ({
        collectionName: 'app_movements' as const,
        docId: m.id,
        data: m as unknown as Record<string, unknown>,
      })),
    ];
    try {
      await persistWorkspaceDocs(merchantId, ops);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        products: prevProducts,
        movements: prevMovements,
      }));
      throw error;
    }

    return newProduct;
  },

  async updateProduct(productId: string, input: Partial<CreateProductInput>): Promise<Product> {
    await simulateDelay(140);
    const state = getStoreState();
    const existing = state.products.find((p) => p.id === productId);
    if (!existing) {
      throw new Error('Product could not be found.');
    }
    billingService.assertWritable(existing.merchantId, 'update products');

    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const threshold = input.lowStockThreshold ?? existing.lowStockThreshold;
    const nextPrice =
      input.defaultSellingPrice !== undefined
        ? input.defaultSellingPrice
        : existing.defaultSellingPrice;
    const nextCost = input.currentCost !== undefined ? input.currentCost : existing.currentCost;

    const priceChanged = nextPrice !== existing.defaultSellingPrice;
    const costChanged = nextCost !== existing.currentCost;
    const nextHistory = [...(existing.priceHistory ?? [])];
    if ((priceChanged || costChanged) && nextPrice !== undefined) {
      nextHistory.unshift({
        id: `ph_${Date.now()}`,
        productId: existing.id,
        previousPrice: existing.defaultSellingPrice,
        newPrice: nextPrice,
        previousCost: existing.currentCost ?? null,
        newCost: nextCost ?? null,
        effectiveAt: now,
        changedBy: recordedBy,
      });
    }

    const updated: Product = {
      ...existing,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      sku: input.sku !== undefined ? input.sku.trim() || undefined : existing.sku,
      category: input.category !== undefined ? input.category.trim() || undefined : existing.category,
      baseUnit: input.baseUnit !== undefined ? input.baseUnit.trim() : existing.baseUnit,
      lowStockThreshold: threshold,
      defaultSellingPrice: nextPrice,
      currentCost: nextCost,
      aliases: input.aliases !== undefined ? input.aliases : existing.aliases,
      barcode: input.barcode !== undefined ? input.barcode.trim() || undefined : existing.barcode,
      photoUrl: input.photoUrl !== undefined ? input.photoUrl.trim() || undefined : existing.photoUrl,
      packagingConversion:
        input.packagingConversion !== undefined
          ? input.packagingConversion && input.packagingConversion.confirmedByMerchant
            ? input.packagingConversion
            : null
          : existing.packagingConversion,
      additionalUnits:
        input.additionalUnits !== undefined ? input.additionalUnits : existing.additionalUnits,
      priceHistory: nextHistory,
      status: {
        ...existing.status,
        quantityState: computeQuantityState(existing.expectedQuantity, threshold),
      },
      updatedAt: now,
    };

    const prevProducts = getStoreState().products;
    setStoreState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === productId ? updated : p)),
    }));
    try {
      await persistWorkspaceDoc(
        updated.merchantId,
        'app_products',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        products: prevProducts,
      }));
      throw error;
    }
    return updated;
  },

  async adjustStock(input: AdjustStockInput): Promise<Product> {
    await simulateDelay(140);
    const state = getStoreState();
    const existing = state.products.find((p) => p.id === input.productId);
    if (!existing) {
      throw new Error('Product could not be found.');
    }
    billingService.assertWritable(existing.merchantId, 'adjust stock');

    const now = new Date().toISOString();
    const baseQty = existing.expectedQuantity ?? 0;
    const nextQty = Math.max(0, baseQty + input.change);
    const recordedBy = state.user?.name ?? 'Merchant';
    const ref = `ADJ-${new Date().getFullYear()}-${String(state.movements.length + 1).padStart(3, '0')}`;

    const movement: StockMovement = {
      id: `mov_${Date.now()}`,
      merchantId: existing.merchantId,
      productId: existing.id,
      productName: existing.name,
      change: input.change,
      unit: existing.baseUnit,
      reason: input.reason,
      reference: ref,
      sourceType: 'adjustment',
      notes: input.notes?.trim() || 'Manual inventory adjustment recorded.',
      recordedBy,
      recordedAt: now,
    };

    const updatedProduct: Product = {
      ...existing,
      expectedQuantity: nextQty,
      status: {
        confidence: existing.status.confidence === 'Unknown' ? 'Estimated' : existing.status.confidence,
        quantityState: computeQuantityState(nextQty, existing.lowStockThreshold),
        confidenceReason: `Updated by ${input.reason.toLowerCase()} (${ref}).`,
        lastVerifiedAt: existing.status.lastVerifiedAt,
      },
      updatedAt: now,
    };

    const prevProducts = getStoreState().products;
    const prevMovements = getStoreState().movements;
    setStoreState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === existing.id ? updatedProduct : p)),
      movements: [movement, ...prev.movements],
    }));

    try {
      await persistWorkspaceDocs(existing.merchantId, [
        {
          collectionName: 'app_products',
          docId: updatedProduct.id,
          data: updatedProduct as unknown as Record<string, unknown>,
        },
        {
          collectionName: 'app_movements',
          docId: movement.id,
          data: movement as unknown as Record<string, unknown>,
        },
      ]);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        products: prevProducts,
        movements: prevMovements,
      }));
      throw error;
    }

    return updatedProduct;
  },
};
