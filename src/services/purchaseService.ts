import { AppDomainError } from '../shared';
import { billingService, getEvaluatedEntitlementForState } from './billingService';
import { computeQuantityState, getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type WorkspaceWriteOp } from './workspaceFirestoreService';
import { toBusinessDate } from '../utils/money';
import type {
  DiscrepancyResolution,
  InvoiceLifecycleStatus,
  PaymentMethod,
  Product,
  ProductUnit,
  Purchase,
  PurchaseFundingSource,
  PurchaseItem,
  PurchaseLineOutcome,
  StockLossRecord,
  StockMovement,
  SupplierDiscrepancy,
} from '../types';

export interface CreatePurchaseItemInput {
  productId: string | null;
  newProductName?: string;
  extractedDescription?: string;
  orderedQuantity: number;
  receivedQuantity: number;
  damagedQuantity?: number;
  unit: string;
  conversionToBase?: number;
  rememberConversion?: boolean;
  costPerUnit?: number;
  outcome?: PurchaseLineOutcome;
  substituteProductId?: string;
  notes?: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

export interface CreatePurchaseInput {
  merchantId: string;
  supplierId?: string | null;
  supplierName?: string;
  invoiceReference?: string;
  purchaseDate: string;
  awaitingDelivery?: boolean;
  existingPurchaseId?: string;
  paidFrom?: PaymentMethod;
  fundingSource?: PurchaseFundingSource;
  paymentNote?: string;
  items: CreatePurchaseItemInput[];
}

function resolveUnitMultiplierForPurchase(
  product: Product,
  unit: string,
  explicitConversion?: number
): number {
  if (unit === product.baseUnit) return 1;
  if (explicitConversion && explicitConversion > 0) return explicitConversion;
  const extra = product.additionalUnits?.find(
    (u) => u.unit.toLowerCase() === unit.toLowerCase() && u.confirmedByMerchant
  );
  if (extra) return extra.conversionToBase;
  if (
    product.packagingConversion?.confirmedByMerchant &&
    product.packagingConversion.unitName.toLowerCase() === unit.toLowerCase()
  ) {
    return product.packagingConversion.quantityInBaseUnit;
  }
  return 1;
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

  hasDuplicateInvoiceReference(
    merchantId: string,
    supplierNameOrId: string,
    invoiceRef: string
  ): boolean {
    const cleanRef = invoiceRef.trim().toLowerCase();
    if (!cleanRef) return false;
    const targetSup = supplierNameOrId.trim().toLowerCase();
    return getStoreState().purchases.some((p) => {
      if (p.merchantId !== merchantId || !p.invoiceReference) return false;
      const matchesRef = p.invoiceReference.trim().toLowerCase() === cleanRef;
      if (!matchesRef) return false;
      if (!targetSup) return true;
      return (
        p.supplierId === supplierNameOrId ||
        (p.supplierName?.trim().toLowerCase() === targetSup)
      );
    });
  },

  async createPurchase(input: CreatePurchaseInput): Promise<Purchase> {
    const preState = getStoreState();
    if (!preState.isDemoMode) {
      billingService.assertWritable(input.merchantId, 'record a supplier purchase');
    }
    await simulateDelay(240);
    const state = getStoreState();
    const isOffline = state.connectionStatus === 'Offline';
    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone ?? 'Africa/Lagos';
    const now = new Date().toISOString();
    const bDate = input.purchaseDate || toBusinessDate(now, tz);
    const purchaseId = input.existingPurchaseId ?? `pur_${Date.now()}`;
    const existingPurchase = input.existingPurchaseId
      ? state.purchases.find((p) => p.id === input.existingPurchaseId)
      : undefined;
    const ref =
      existingPurchase?.reference ??
      `RCV-${new Date().getFullYear()}-${String(42 + state.purchases.length).padStart(3, '0')}`;
    const recordedBy = state.user?.name ?? 'Merchant';

    const supplier = input.supplierId
      ? state.suppliers.find((s) => s.id === input.supplierId)
      : state.suppliers.find(
          (s) =>
            input.supplierName &&
            s.name.toLowerCase() === input.supplierName.trim().toLowerCase()
        );

    // Awaiting delivery ONLY stores the invoice without updating stock or creating movements!
    if (input.awaitingDelivery) {
      const awaitingItems: PurchaseItem[] = input.items.map((line) => {
        const prod = line.productId
          ? state.products.find((p) => p.id === line.productId)
          : undefined;
        return {
          id: `pi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          productId: line.productId,
          extractedDescription: line.extractedDescription,
          productName: prod?.name ?? line.newProductName ?? line.extractedDescription ?? 'Unmatched item',
          orderedQuantity: line.orderedQuantity,
          receivedQuantity: 0,
          damagedQuantity: 0,
          unit: line.unit,
          baseUnitReceivedQuantity: 0,
          costPerUnit: line.costPerUnit,
          outcome: 'Not delivered',
          notes: line.notes?.trim() || undefined,
          matchConfidence: line.matchConfidence,
        };
      });
      const hasCosts = awaitingItems.some((i) => i.costPerUnit !== undefined);
      const totalInvoiceCost = hasCosts
        ? awaitingItems.reduce((sum, i) => sum + (i.costPerUnit ?? 0) * i.orderedQuantity, 0)
        : null;

      const awaitingPurchase: Purchase = {
        id: purchaseId,
        merchantId: input.merchantId,
        reference: ref,
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? (input.supplierName?.trim() || 'Open market / unspecified'),
        invoiceReference: input.invoiceReference?.trim() || undefined,
        invoiceStatus: 'Awaiting delivery',
        purchaseDate: input.purchaseDate,
        businessDate: bDate,
        items: awaitingItems,
        status: 'Awaiting delivery',
        recordStatus: 'Pending confirmation',
        totalCost: totalInvoiceCost,
        recordedBy,
        recordedAt: now,
        idempotencyKey: `idem_pur_await_${purchaseId}`,
        syncState: isOffline ? 'Pending sync' : 'Synced',
        localTimestamp: isOffline ? now : undefined,
      };

      const prevPurchases = getStoreState().purchases;
      setStoreState((prev) => ({
        ...prev,
        purchases: [awaitingPurchase, ...prev.purchases],
      }));
      if (!state.isDemoMode) {
        try {
          await persistWorkspaceDoc(
            input.merchantId,
            'app_purchases',
            awaitingPurchase.id,
            awaitingPurchase as unknown as Record<string, unknown>
          );
        } catch (error) {
          setStoreState((prev) => ({
            ...prev,
            purchases: prevPurchases,
          }));
          throw error;
        }
      }
      return awaitingPurchase;
    }

    const purchaseItems: PurchaseItem[] = [];
    const movementsToAdd: StockMovement[] = [];
    const discrepanciesToAdd: SupplierDiscrepancy[] = [];
    const lossesToAdd: StockLossRecord[] = [];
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
          lowStockThreshold: merchant?.preferences.lowStockDefaultThreshold ?? 10,
          currentCost: line.costPerUnit ?? null,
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
        throw new Error('Every line item must be matched to a product or create a new one.');
      }

      const multiplier = resolveUnitMultiplierForPurchase(
        product,
        line.unit,
        line.conversionToBase
      );

      // Remember unit conversion on product if requested (Page 25)
      if (
        line.rememberConversion &&
        line.unit !== product.baseUnit &&
        line.conversionToBase &&
        line.conversionToBase > 0
      ) {
        const existingUnits = product.additionalUnits ?? [];
        const withoutSame = existingUnits.filter(
          (u) => u.unit.toLowerCase() !== line.unit.toLowerCase()
        );
        const newUnit: ProductUnit = {
          id: `pu_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          productId: product.id,
          unit: line.unit,
          conversionToBase: line.conversionToBase,
          isPurchaseUnit: true,
          isSellingUnit: false,
          confirmedByMerchant: true,
        };
        product = {
          ...product,
          additionalUnits: [...withoutSame, newUnit],
          packagingConversion: {
            unitName: line.unit,
            quantityInBaseUnit: line.conversionToBase,
            confirmedByMerchant: true,
          },
        };
        productUpdates.set(product.id, product);
      }

      const receivedQty = Math.max(0, Number(line.receivedQuantity || 0));
      const damagedQty = Math.max(0, Number(line.damagedQuantity || 0));
      const orderedQty = Math.max(0, Number(line.orderedQuantity || 0));
      const outcome: PurchaseLineOutcome =
        line.outcome ??
        (receivedQty === 0
          ? 'Not delivered'
          : damagedQty > 0
          ? 'Damaged'
          : receivedQty < orderedQty
          ? 'Partially received'
          : 'Fully received');

      const baseReceived = receivedQty * multiplier;
      const substituteProd =
        outcome === 'Substituted' && line.substituteProductId
          ? productUpdates.get(line.substituteProductId) ??
            state.products.find((p) => p.id === line.substituteProductId)
          : undefined;

      purchaseItems.push({
        id: `pi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        extractedDescription: line.extractedDescription,
        productName: product.name,
        orderedQuantity: orderedQty,
        receivedQuantity: receivedQty,
        damagedQuantity: damagedQty,
        unit: line.unit,
        baseUnitReceivedQuantity: baseReceived,
        costPerUnit: line.costPerUnit,
        outcome,
        substituteProductId: substituteProd?.id,
        substituteProductName: substituteProd?.name,
        notes: line.notes?.trim() || undefined,
        matchConfidence: line.matchConfidence,
      });

      // Only add stock for usable goods received (substitute goes to substitute product)
      if (outcome === 'Substituted' && substituteProd && baseReceived > 0) {
        const subNextQty =
          substituteProd.expectedQuantity !== null
            ? substituteProd.expectedQuantity + baseReceived
            : baseReceived;
        productUpdates.set(substituteProd.id, {
          ...substituteProd,
          expectedQuantity: subNextQty,
          status: {
            confidence: 'Estimated',
            quantityState: computeQuantityState(subNextQty, substituteProd.lowStockThreshold),
            confidenceReason: `Substituted delivery under ${ref} (for ${product.name}).`,
            lastVerifiedAt: substituteProd.status.lastVerifiedAt,
          },
          updatedAt: now,
        });
        movementsToAdd.push({
          id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          merchantId: input.merchantId,
          productId: substituteProd.id,
          productName: substituteProd.name,
          change: baseReceived,
          unit: substituteProd.baseUnit,
          reason: 'Purchase received',
          reference: ref,
          sourceType: 'purchase',
          sourceId: purchaseId,
          notes: `Substituted for ${product.name} (${line.notes || ref})`,
          recordedBy,
          recordedAt: now,
          businessDate: bDate,
        });
      } else if (baseReceived > 0) {
        const nextQty =
          product.expectedQuantity !== null ? product.expectedQuantity + baseReceived : baseReceived;

        const baseUnitCost =
          line.costPerUnit !== undefined && multiplier > 0
            ? Math.round(line.costPerUnit / multiplier)
            : product.currentCost;

        productUpdates.set(product.id, {
          ...product,
          expectedQuantity: nextQty,
          currentCost: baseUnitCost ?? product.currentCost,
          status: {
            confidence: 'Estimated',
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
          notes:
            line.unit !== product.baseUnit
              ? `${receivedQty} ${line.unit} (${baseReceived} ${product.baseUnit})${line.notes ? ` • ${line.notes}` : ''}`
              : line.notes?.trim() || undefined,
          recordedBy,
          recordedAt: now,
          businessDate: bDate,
        });
      }

      // Damaged goods log (Page 35)
      if (damagedQty > 0) {
        const baseUnitCost =
          line.costPerUnit !== undefined && multiplier > 0
            ? Math.round(line.costPerUnit / multiplier)
            : product.currentCost ?? null;
        lossesToAdd.push({
          id: `loss_pur_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          merchantId: input.merchantId,
          reference: `DMG-${ref}`,
          productId: product.id,
          productName: product.name,
          quantity: damagedQty * multiplier,
          unit: product.baseUnit,
          baseUnitQuantity: damagedQty * multiplier,
          unitCostSnapshot: baseUnitCost,
          totalCost: baseUnitCost !== null ? baseUnitCost * damagedQty * multiplier : null,
          reason: 'Damaged',
          businessDate: bDate,
          recordedAt: now,
          entryType: 'Live',
          recordedBy,
          notes: `Damaged on delivery ${ref} (${damagedQty} ${line.unit})`,
          recordStatus: 'Confirmed',
          syncState: isOffline ? 'Pending sync' : 'Synced',
          idempotencyKey: `idem_dmg_${purchaseId}_${product.id}`,
        });
      }

      // Discrepancy tracking (shortfall, damaged, not delivered, substituted) (Page 35)
      const shortQty = Math.max(0, orderedQty - receivedQty - damagedQty);
      if (
        shortQty > 0 ||
        damagedQty > 0 ||
        outcome === 'Not delivered' ||
        outcome === 'Substituted'
      ) {
        const effectiveShort = outcome === 'Not delivered' ? orderedQty : shortQty;
        const unitCost = line.costPerUnit ?? null;
        const val =
          unitCost !== null ? unitCost * (effectiveShort + damagedQty) : null;
        discrepanciesToAdd.push({
          id: `disc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          merchantId: input.merchantId,
          purchaseId,
          purchaseReference: ref,
          supplierId: supplier?.id ?? null,
          supplierName: supplier?.name ?? (input.supplierName?.trim() || 'Open market / unspecified'),
          productId: product.id,
          productName: product.name,
          unit: line.unit,
          shortQuantity: effectiveShort,
          damagedQuantity: damagedQty,
          valueNaira: val,
          outcome,
          resolution: 'Open',
          recordedBy,
          recordedAt: now,
        });
      }
    }

    const finalItems: PurchaseItem[] =
      existingPurchase && existingPurchase.status === 'Partial'
        ? (() => {
            const merged = existingPurchase.items.map((prevItem) => ({ ...prevItem }));
            for (const incomingItem of purchaseItems) {
              const matchIdx = merged.findIndex(
                (m) =>
                  m.productId === incomingItem.productId &&
                  m.unit.toLowerCase() === incomingItem.unit.toLowerCase()
              );
              if (matchIdx >= 0) {
                const prevItem = merged[matchIdx];
                const totalRcv = prevItem.receivedQuantity + incomingItem.receivedQuantity;
                const totalDmg = (prevItem.damagedQuantity || 0) + (incomingItem.damagedQuantity || 0);
                const totalBaseRcv =
                  (prevItem.baseUnitReceivedQuantity || 0) + incomingItem.baseUnitReceivedQuantity;
                const stillShort = Math.max(0, prevItem.orderedQuantity - totalRcv - totalDmg);
                merged[matchIdx] = {
                  ...prevItem,
                  receivedQuantity: totalRcv,
                  damagedQuantity: totalDmg,
                  baseUnitReceivedQuantity: totalBaseRcv,
                  costPerUnit: incomingItem.costPerUnit ?? prevItem.costPerUnit,
                  outcome:
                    stillShort === 0
                      ? totalDmg > 0
                        ? 'Damaged'
                        : 'Fully received'
                      : totalRcv > 0
                      ? 'Partially received'
                      : incomingItem.outcome,
                  notes: incomingItem.notes || prevItem.notes,
                };
              } else {
                merged.push(incomingItem);
              }
            }
            return merged;
          })()
        : purchaseItems;

    const isPartial = finalItems.some(
      (item) =>
        item.receivedQuantity + (item.damagedQuantity || 0) < item.orderedQuantity ||
        item.outcome === 'Partially received' ||
        item.outcome === 'Not delivered' ||
        item.outcome === 'Substituted'
    );
    const hasCosts = finalItems.some((item) => item.costPerUnit !== undefined);
    const totalCost = hasCosts
      ? finalItems.reduce(
          (sum, item) => sum + (item.costPerUnit ?? 0) * item.receivedQuantity,
          0
        )
      : null;

    const invoiceStatus: InvoiceLifecycleStatus = isPartial ? 'Partially received' : 'Fully received';

    const newPurchase: Purchase = {
      id: purchaseId,
      merchantId: input.merchantId,
      reference: ref,
      supplierId: supplier?.id ?? null,
      supplierName: supplier?.name ?? (input.supplierName?.trim() || 'Open market / unspecified'),
      invoiceReference: input.invoiceReference?.trim() || existingPurchase?.invoiceReference || undefined,
      invoiceStatus,
      purchaseDate: input.purchaseDate,
      businessDate: bDate,
      items: finalItems,
      status: isPartial ? 'Partial' : 'Received',
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      totalCost,
      ...(input.paidFrom ? { paidFrom: input.paidFrom } : {}),
      ...(input.fundingSource ? { fundingSource: input.fundingSource } : {}),
      ...(input.paymentNote?.trim() ? { paymentNote: input.paymentNote.trim() } : {}),
      recordedBy,
      recordedAt: now,
      idempotencyKey: `idem_pur_${purchaseId}`,
      syncState: isOffline ? 'Pending sync' : 'Synced',
      localTimestamp: isOffline ? now : undefined,
    };

    if (!state.isDemoMode && newlyCreatedProducts.length > 0) {
      billingService.assertWithinQuota(input.merchantId, 'products');
      const ent = getEvaluatedEntitlementForState(state, input.merchantId);
      const currentCount = state.products.filter((p) => p.merchantId === input.merchantId).length;
      if (currentCount + newlyCreatedProducts.length > ent.limits.maxProducts) {
        throw new AppDomainError(
          'PLAN_LIMIT_REACHED',
          `Adding ${newlyCreatedProducts.length} new product(s) would exceed your ${ent.planName} limit (${ent.limits.maxProducts.toLocaleString()} products).`
        );
      }
    }

    const updatedSupplier = supplier ? { ...supplier, lastReceivedAt: now } : null;

    const prevSnap = getStoreState();
    setStoreState((prev) => ({
      ...prev,
      purchases: existingPurchase
        ? prev.purchases.map((p) => (p.id === existingPurchase.id ? newPurchase : p))
        : [newPurchase, ...prev.purchases],
      products: [
        ...newlyCreatedProducts.map((np) => productUpdates.get(np.id) ?? np),
        ...prev.products.map((p) => productUpdates.get(p.id) ?? p),
      ],
      movements: [...movementsToAdd, ...prev.movements],
      stockLosses: [...lossesToAdd, ...prev.stockLosses],
      supplierDiscrepancies: [...discrepanciesToAdd, ...prev.supplierDiscrepancies],
      suppliers: updatedSupplier
        ? prev.suppliers.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s))
        : prev.suppliers,
    }));

    if (!state.isDemoMode) {
      const writes: WorkspaceWriteOp[] = [
        {
          collectionName: 'app_purchases',
          docId: newPurchase.id,
          data: newPurchase as unknown as Record<string, unknown>,
        },
      ];
      const persistedProductIds = new Set<string>();
      for (const np of newlyCreatedProducts) {
        const finalProd = productUpdates.get(np.id) ?? np;
        persistedProductIds.add(finalProd.id);
        writes.push({
          collectionName: 'app_products',
          docId: finalProd.id,
          data: finalProd as unknown as Record<string, unknown>,
        });
      }
      for (const [pid, prod] of productUpdates.entries()) {
        if (persistedProductIds.has(pid)) continue;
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
      for (const disc of discrepanciesToAdd) {
        writes.push({
          collectionName: 'app_supplier_discrepancies',
          docId: disc.id,
          data: disc as unknown as Record<string, unknown>,
        });
      }
      if (updatedSupplier) {
        writes.push({
          collectionName: 'app_suppliers',
          docId: updatedSupplier.id,
          data: updatedSupplier as unknown as Record<string, unknown>,
        });
      }
      try {
        await persistWorkspaceDocs(input.merchantId, writes);
      } catch (error) {
        setStoreState((prev) => ({
          ...prev,
          purchases: prevSnap.purchases,
          products: prevSnap.products,
          movements: prevSnap.movements,
          stockLosses: prevSnap.stockLosses,
          supplierDiscrepancies: prevSnap.supplierDiscrepancies,
          suppliers: prevSnap.suppliers,
        }));
        throw error;
      }
    }

    return newPurchase;
  },

  async resolveDiscrepancy(
    discrepancyId: string,
    resolution: DiscrepancyResolution,
    resolutionNote?: string
  ): Promise<void> {
    const state = getStoreState();
    const target = state.supplierDiscrepancies.find((d) => d.id === discrepancyId);
    if (!target) return;
    if (!state.isDemoMode) {
      billingService.assertWritable(target.merchantId, 'resolve supplier discrepancy');
    }
    await simulateDelay(160);
    const now = new Date().toISOString();
    const updated: SupplierDiscrepancy = {
      ...target,
      resolution,
      resolutionNote: resolutionNote?.trim() || target.resolutionNote,
      resolvedAt: resolution !== 'Open' ? now : undefined,
    };
    setStoreState((prev) => ({
      ...prev,
      supplierDiscrepancies: prev.supplierDiscrepancies.map((d) =>
        d.id === discrepancyId ? updated : d
      ),
    }));
    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        target.merchantId,
        'app_supplier_discrepancies',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
    }
  },
};
