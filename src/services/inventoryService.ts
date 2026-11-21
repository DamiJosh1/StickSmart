import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { MovementReason, PackagingConversion, Product, StockMovement } from '../types';

export interface CreateProductInput {
  name: string;
  sku?: string;
  category?: string;
  baseUnit: string;
  initialQuantity?: number | null;
  lowStockThreshold?: number;
  defaultSellingPrice?: number;
  aliases?: string[];
  barcode?: string;
  photoUrl?: string;
  packagingConversion?: PackagingConversion | null;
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
    await simulateDelay(220);
    const now = new Date().toISOString();
    const initialQty =
      input.initialQuantity !== undefined && input.initialQuantity !== null
        ? input.initialQuantity
        : null;
    const threshold = input.lowStockThreshold ?? 10;

    const newProduct: Product = {
      id: `prod_${Date.now()}`,
      merchantId,
      name: input.name.trim(),
      sku: input.sku?.trim() || undefined,
      category: input.category?.trim() || undefined,
      baseUnit: input.baseUnit.trim(),
      expectedQuantity: initialQty,
      lowStockThreshold: threshold,
      defaultSellingPrice: input.defaultSellingPrice,
      aliases: input.aliases ?? [],
      barcode: input.barcode?.trim() || undefined,
      photoUrl: input.photoUrl?.trim() || undefined,
      packagingConversion:
        input.packagingConversion && input.packagingConversion.confirmedByMerchant
          ? input.packagingConversion
          : null,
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

    setStoreState((prev) => ({
      ...prev,
      products: [newProduct, ...prev.products],
    }));
    return newProduct;
  },

  async updateProduct(productId: string, input: Partial<CreateProductInput>): Promise<Product> {
    await simulateDelay(220);
    const existing = getStoreState().products.find((p) => p.id === productId);
    if (!existing) {
      throw new Error('Product could not be found.');
    }

    const now = new Date().toISOString();
    const threshold = input.lowStockThreshold ?? existing.lowStockThreshold;
    const updated: Product = {
      ...existing,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      sku: input.sku !== undefined ? input.sku.trim() || undefined : existing.sku,
      category: input.category !== undefined ? input.category.trim() || undefined : existing.category,
      baseUnit: input.baseUnit !== undefined ? input.baseUnit.trim() : existing.baseUnit,
      lowStockThreshold: threshold,
      defaultSellingPrice:
        input.defaultSellingPrice !== undefined
          ? input.defaultSellingPrice
          : existing.defaultSellingPrice,
      aliases: input.aliases !== undefined ? input.aliases : existing.aliases,
      barcode: input.barcode !== undefined ? input.barcode.trim() || undefined : existing.barcode,
      photoUrl: input.photoUrl !== undefined ? input.photoUrl.trim() || undefined : existing.photoUrl,
      packagingConversion:
        input.packagingConversion !== undefined
          ? input.packagingConversion && input.packagingConversion.confirmedByMerchant
            ? input.packagingConversion
            : null
          : existing.packagingConversion,
      status: {
        ...existing.status,
        quantityState: computeQuantityState(existing.expectedQuantity, threshold),
      },
      updatedAt: now,
    };

    setStoreState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === productId ? updated : p)),
    }));
    return updated;
  },

  async adjustStock(input: AdjustStockInput): Promise<Product> {
    await simulateDelay(220);
    const state = getStoreState();
    const existing = state.products.find((p) => p.id === input.productId);
    if (!existing) {
      throw new Error('Product could not be found.');
    }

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

    setStoreState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === existing.id ? updatedProduct : p)),
      movements: [movement, ...prev.movements],
    }));

    return updatedProduct;
  },
};
