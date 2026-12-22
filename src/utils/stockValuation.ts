import type {
  CustomerPayment,
  Expense,
  ExpenseCategory,
  Kobo,
  Product,
  RefundRecord,
  Sale,
} from '../types';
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

export interface ExpenseBreakdownItem {
  category: ExpenseCategory;
  amountKobo: Kobo;
  count: number;
}

export interface LiveShopBalanceSummary {
  stockValuation: StockValuationSummary;
  /** Remaining goods worth (auto-deducts when goods are sold/lost) */
  goodsRemainingKobo: Kobo | null;
  /** All confirmed/active operating expenses deducted */
  totalExpensesKobo: Kobo;
  expenseCount: number;
  /** Cash-paid operating expenses */
  cashExpensesKobo: Kobo;
  /** Transfer/POS/other-paid operating expenses */
  nonCashExpensesKobo: Kobo;
  /** Grouped breakdown showing what expenses were used for */
  expenseBreakdown: ExpenseBreakdownItem[];
  /** Headline top balance: goods remaining minus recorded operating expenses */
  netBalanceKobo: Kobo | null;
  /** Total money collected from sales + customer credit repayments − refunds */
  totalCollectedKobo: Kobo;
  cashCollectedKobo: Kobo;
  nonCashCollectedKobo: Kobo;
  cashRefundsKobo: Kobo;
  nonCashRefundsKobo: Kobo;
  /** Cash left in hand: cash sales/repayments − cash refunds − cash expenses */
  cashAtHandKobo: Kobo;
  /** Total money left across cash + transfer/POS after paying expenses */
  netMoneyLeftKobo: Kobo;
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

/**
 * Computes the live shop balance where:
 * - Every sale reduces remaining goods worth automatically via expectedQuantity.
 * - Every active operating expense is deducted from the headline balance AND from money/cash left.
 * - Cancelled or Reversed records are excluded so figures always stay honest.
 */
export function computeLiveShopBalance(input: {
  products: Product[];
  sales: Sale[];
  customerPayments?: CustomerPayment[];
  expenses: Expense[];
  refunds?: RefundRecord[];
}): LiveShopBalanceSummary {
  const {
    products,
    sales,
    customerPayments = [],
    expenses,
    refunds = [],
  } = input;

  const stockValuation = computeStockValuation(products);

  // Active operating expenses (exclude Cancelled / Reversed)
  let totalExpensesKobo = 0;
  let cashExpensesKobo = 0;
  let nonCashExpensesKobo = 0;
  let expenseCount = 0;
  const byCat = new Map<ExpenseCategory, { amountKobo: Kobo; count: number }>();

  for (const exp of expenses) {
    if (exp.recordStatus === 'Cancelled' || exp.recordStatus === 'Reversed') continue;
    const amtKobo = nairaToKobo(exp.amount || 0);
    if (amtKobo <= 0) continue;
    totalExpensesKobo += amtKobo;
    expenseCount += 1;
    if (exp.paymentMethod === 'Cash') {
      cashExpensesKobo += amtKobo;
    } else {
      nonCashExpensesKobo += amtKobo;
    }
    const prev = byCat.get(exp.category) ?? { amountKobo: 0, count: 0 };
    byCat.set(exp.category, { amountKobo: prev.amountKobo + amtKobo, count: prev.count + 1 });
  }

  const expenseBreakdown: ExpenseBreakdownItem[] = Array.from(byCat.entries())
    .map(([category, info]) => ({ category, amountKobo: info.amountKobo, count: info.count }))
    .sort((a, b) => b.amountKobo - a.amountKobo);

  // Cash / Transfer / POS collected from sales and customer repayments
  let cashCollectedKobo = 0;
  let nonCashCollectedKobo = 0;

  for (const sale of sales) {
    if (sale.recordStatus === 'Cancelled' || sale.recordStatus === 'Reversed') continue;
    const totalKobo = nairaToKobo(sale.totalAmount ?? 0);
    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? nairaToKobo(sale.paidAmount)
        : totalKobo;
    if (paidAtSaleKobo <= 0) continue;
    if (sale.paymentMethod === 'Cash') {
      cashCollectedKobo += paidAtSaleKobo;
    } else if (sale.paymentMethod === 'Credit / unpaid') {
      // Partial deposit without explicit method defaults to cash bucket only if paid
      cashCollectedKobo += paidAtSaleKobo;
    } else {
      nonCashCollectedKobo += paidAtSaleKobo;
    }
  }

  for (const cp of customerPayments) {
    const amtKobo = nairaToKobo(cp.amount ?? 0);
    if (amtKobo <= 0) continue;
    if (cp.method === 'Cash') {
      cashCollectedKobo += amtKobo;
    } else {
      nonCashCollectedKobo += amtKobo;
    }
  }

  // Cash & Transfer refunds deducted from collected money
  let cashRefundsKobo = 0;
  let nonCashRefundsKobo = 0;
  for (const ref of refunds) {
    if (ref.recordStatus === 'Cancelled' || ref.recordStatus === 'Reversed') continue;
    const amtKobo = nairaToKobo(ref.refundAmount ?? 0);
    if (amtKobo <= 0) continue;
    if (ref.outcome === 'Cash refund') {
      cashRefundsKobo += amtKobo;
    } else if (ref.outcome === 'Transfer refund') {
      nonCashRefundsKobo += amtKobo;
    }
  }

  const totalCollectedKobo =
    cashCollectedKobo + nonCashCollectedKobo - cashRefundsKobo - nonCashRefundsKobo;
  const cashAtHandKobo = cashCollectedKobo - cashRefundsKobo - cashExpensesKobo;
  const netMoneyLeftKobo = totalCollectedKobo - totalExpensesKobo;

  const goodsRemainingKobo = stockValuation.primaryValueKobo;
  const netBalanceKobo =
    goodsRemainingKobo !== null ? goodsRemainingKobo - totalExpensesKobo : null;

  return {
    stockValuation,
    goodsRemainingKobo,
    totalExpensesKobo,
    expenseCount,
    cashExpensesKobo,
    nonCashExpensesKobo,
    expenseBreakdown,
    netBalanceKobo,
    totalCollectedKobo,
    cashCollectedKobo,
    nonCashCollectedKobo,
    cashRefundsKobo,
    nonCashRefundsKobo,
    cashAtHandKobo,
    netMoneyLeftKobo,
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
