import type { Kobo, Product } from '../types';
import { formatKobo, nairaToKobo } from './money';

export const MASKED_BALANCE_LABEL = '••••••';

export interface StockValuationSummary {
  productCount: number;
  countedProductCount: number;
  unknownQuantityCount: number;
  outOfStockCount: number;
  totalUnitsOnHand: number;
  retailValueKobo: Kobo | null;
  retailKnownProductCount: number;
  missingRetailPriceCount: number;
  costValueKobo: Kobo | null;
  costKnownProductCount: number;
  missingCostCount: number;
  estimatedMarginKobo: Kobo | null;
  primaryValueKobo: Kobo | null;
  primaryBasis: 'retail' | 'cost' | 'none';
}

/**
 * Computes the live estimated worth of remaining goods from product quantities.
 * Sales, deliveries, losses, returns, and stocktakes update expectedQuantity,
 * so this total automatically deducts when goods are sold and increases on restock.
 * Never treats Unknown quantity or Unknown cost/price as zero.
 */
export function computeStockValuation(products: Product[]): StockValuationSummary {
  let countedProductCount = 0;
  let unknownQuantityCount = 0;
  let outOfStockCount = 0;
  let totalUnitsOnHand = 0;

  let retailSumKobo = 0;
  let retailKnownProductCount = 0;
  let missingRetailPriceCount = 0;

  let costSumKobo = 0;
  let costKnownProductCount = 0;
  let missingCostCount = 0;

  let pairedRetailSumKobo = 0;
  let pairedCostSumKobo = 0;
  let pairedCount = 0;

  for (const product of products) {
    const qty = product.expectedQuantity;
    if (qty === null || qty === undefined || Number.isNaN(qty)) {
      unknownQuantityCount += 1;
      continue;
    }

    countedProductCount += 1;
    if (qty <= 0) {
      outOfStockCount += 1;
      continue;
    }

    totalUnitsOnHand += qty;

    const hasPrice =
      product.defaultSellingPrice !== undefined &&
      product.defaultSellingPrice !== null &&
      !Number.isNaN(product.defaultSellingPrice);
    const hasCost =
      product.currentCost !== undefined &&
      product.currentCost !== null &&
      !Number.isNaN(product.currentCost);

    const lineRetailKobo = hasPrice ? nairaToKobo(qty * (product.defaultSellingPrice as number)) : 0;
    const lineCostKobo = hasCost ? nairaToKobo(qty * (product.currentCost as number)) : 0;

    if (hasPrice) {
      retailKnownProductCount += 1;
      retailSumKobo += lineRetailKobo;
    } else {
      missingRetailPriceCount += 1;
    }

    if (hasCost) {
      costKnownProductCount += 1;
      costSumKobo += lineCostKobo;
    } else {
      missingCostCount += 1;
    }

    if (hasPrice && hasCost) {
      pairedCount += 1;
      pairedRetailSumKobo += lineRetailKobo;
      pairedCostSumKobo += lineCostKobo;
    }
  }

  const retailValueKobo =
    retailKnownProductCount > 0 ? retailSumKobo : countedProductCount > 0 && totalUnitsOnHand === 0 ? 0 : null;
  const costValueKobo =
    costKnownProductCount > 0 ? costSumKobo : countedProductCount > 0 && totalUnitsOnHand === 0 ? 0 : null;

  let primaryValueKobo: Kobo | null = null;
  let primaryBasis: 'retail' | 'cost' | 'none' = 'none';
  if (retailValueKobo !== null) {
    primaryValueKobo = retailValueKobo;
    primaryBasis = 'retail';
  } else if (costValueKobo !== null) {
    primaryValueKobo = costValueKobo;
    primaryBasis = 'cost';
  }

  return {
    productCount: products.length,
    countedProductCount,
    unknownQuantityCount,
    outOfStockCount,
    totalUnitsOnHand: Math.round(totalUnitsOnHand * 100) / 100,
    retailValueKobo,
    retailKnownProductCount,
    missingRetailPriceCount,
    costValueKobo,
    costKnownProductCount,
    missingCostCount,
    estimatedMarginKobo: pairedCount > 0 ? pairedRetailSumKobo - pairedCostSumKobo : null,
    primaryValueKobo,
    primaryBasis,
  };
}

export function formatMaybeMaskedKobo(
  kobo: Kobo | null | undefined,
  currency: string,
  hidden: boolean,
  options?: { compact?: boolean; incompleteLabel?: string }
): string {
  if (hidden) return MASKED_BALANCE_LABEL;
  return formatKobo(kobo, currency, options);
}

export function formatMaybeMaskedCurrency(
  amount: number | null | undefined,
  currency: string,
  hidden: boolean
): string {
  if (hidden) return MASKED_BALANCE_LABEL;
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  const symbol = currency === 'NGN' ? '₦' : `${currency} `;
  return `${symbol}${amount.toLocaleString('en-NG', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
