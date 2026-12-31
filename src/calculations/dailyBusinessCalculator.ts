import type {
  CalculatorDateRange,
  CalculatorMetricKey,
  CalculatorPreset,
  CustomerPayment,
  DataCompletenessLevel,
  DailyCalculatorResult,
  ExcludedRecordSummary,
  Expense,
  Kobo,
  Merchant,
  MetricExplanation,
  Purchase,
  RefundRecord,
  ResolvedDateRange,
  Sale,
  StockLossRecord,
  UnallocatedSaleRecord,
  UnitGroupedQuantity,
} from '../types';
import {
  formatBusinessDateWords,
  formatKobo,
  nairaToKobo,
  shiftBusinessDate,
  toBusinessDate,
} from '../utils/money';

export interface CalculateDailyBusinessInput {
  merchant: Merchant;
  range: CalculatorDateRange;
  sales: Sale[];
  unallocatedSales?: UnallocatedSaleRecord[];
  payments?: CustomerPayment[];
  purchases: Purchase[];
  expenses?: Expense[];
  refunds?: RefundRecord[];
  stockLosses?: StockLossRecord[];
  nowDate?: Date;
  includeUnconfirmed?: boolean;
  closedToday?: boolean;
}

export function resolveBusinessDateRange(
  preset: CalculatorPreset,
  timezone = 'Africa/Lagos',
  weekStartsOn: 'Monday' | 'Sunday' = 'Monday',
  customStartDate?: string,
  customEndDate?: string,
  nowDate: Date = new Date()
): ResolvedDateRange {
  const today = toBusinessDate(nowDate, timezone);
  let startDate = today;
  let endDate = today;
  let labelInWords = `Today, ${formatBusinessDateWords(today)}`;

  if (preset === 'yesterday') {
    const yesterday = shiftBusinessDate(today, -1);
    startDate = yesterday;
    endDate = yesterday;
    labelInWords = `Yesterday, ${formatBusinessDateWords(yesterday)}`;
  } else if (preset === 'this_week') {
    const [y, m, d] = today.split('-').map(Number);
    const utcMid = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
    const dayOfWeek = utcMid.getUTCDay(); // 0=Sun..6=Sat
    const startOffset = weekStartsOn === 'Monday' ? (dayOfWeek + 6) % 7 : dayOfWeek;
    startDate = shiftBusinessDate(today, -startOffset);
    endDate = today;
    labelInWords = `This week (${formatBusinessDateWords(startDate)} – ${formatBusinessDateWords(endDate)})`;
  } else if (preset === 'last_7_days') {
    startDate = shiftBusinessDate(today, -6);
    endDate = today;
    labelInWords = `Last 7 days (${formatBusinessDateWords(startDate)} – ${formatBusinessDateWords(endDate)})`;
  } else if (preset === 'custom') {
    const rawStart = customStartDate || today;
    const rawEnd = customEndDate || rawStart;
    if (rawStart <= rawEnd) {
      startDate = rawStart;
      endDate = rawEnd;
    } else {
      startDate = rawEnd;
      endDate = rawStart;
    }
    labelInWords =
      startDate === endDate
        ? formatBusinessDateWords(startDate)
        : `${formatBusinessDateWords(startDate)} – ${formatBusinessDateWords(endDate)}`;
  }

  return {
    preset,
    startDate,
    endDate,
    labelInWords,
    spansUnclosedToday: endDate >= today && startDate <= today,
  };
}

function isInDateRange(businessDate: string, start: string, end: string): boolean {
  return businessDate >= start && businessDate <= end;
}

function isCancelledOrReversed(status?: string): boolean {
  return status === 'Cancelled' || status === 'Reversed';
}

function isUnconfirmedRecord(
  syncState?: string,
  recordStatus?: string
): 'pending_sync' | 'failed_sync' | 'draft' | 'pending_confirmation' | null {
  if (recordStatus === 'Draft') return 'draft';
  if (recordStatus === 'Pending confirmation') return 'pending_confirmation';
  if (syncState === 'Sync failed' || recordStatus === 'Failed sync') return 'failed_sync';
  if (syncState === 'Pending sync' || recordStatus === 'Pending sync') return 'pending_sync';
  return null;
}

function computeSaleGrossAndDiscountsKobo(sale: Sale): {
  grossLinesKobo: Kobo;
  discountsKobo: Kobo;
  netKobo: Kobo;
} {
  let grossLinesKobo = 0;
  let lineDiscountsKobo = 0;
  for (const item of sale.items) {
    const unitPrice = item.unitPrice ?? 0;
    const rawLine = nairaToKobo(unitPrice * item.quantity);
    const fallbackLine = item.lineTotal != null ? nairaToKobo(item.lineTotal) : 0;
    const lineGross = rawLine > 0 ? rawLine : fallbackLine;
    grossLinesKobo += lineGross;
    lineDiscountsKobo += nairaToKobo(item.discountAmount ?? 0);
  }
  const orderDiscountKobo = nairaToKobo(sale.discountAmount ?? 0);
  const discountsKobo = lineDiscountsKobo + orderDiscountKobo;
  const computedNet = Math.max(0, grossLinesKobo - discountsKobo);
  const netKobo = sale.totalAmount != null ? nairaToKobo(sale.totalAmount) : computedNet;
  const grossKobo = grossLinesKobo > 0 ? grossLinesKobo : netKobo + discountsKobo;
  return { grossLinesKobo: grossKobo, discountsKobo, netKobo };
}

export function calculateDailyBusiness(input: CalculateDailyBusinessInput): DailyCalculatorResult {
  const {
    merchant,
    range,
    sales,
    unallocatedSales = [],
    payments = [],
    purchases,
    expenses = [],
    refunds = [],
    stockLosses = [],
    nowDate = new Date(),
    includeUnconfirmed = false,
    closedToday = false,
  } = input;

  const tz = merchant.timezone || 'Africa/Lagos';
  const weekStartsOn = merchant.preferences.weekStartsOn ?? 'Monday';
  const resolvedRange = resolveBusinessDateRange(
    range.preset,
    tz,
    weekStartsOn,
    range.customStartDate,
    range.customEndDate,
    nowDate
  );

  const merchantSales = sales.filter((s) => s.merchantId === merchant.id);
  const merchantUnallocated = unallocatedSales.filter((u) => u.merchantId === merchant.id);
  const merchantPayments = payments.filter((p) => p.merchantId === merchant.id);
  const merchantPurchases = purchases.filter((p) => p.merchantId === merchant.id);
  const merchantExpenses = expenses.filter((e) => e.merchantId === merchant.id);
  const merchantRefunds = refunds.filter((r) => r.merchantId === merchant.id);
  const merchantLosses = stockLosses.filter((l) => l.merchantId === merchant.id);

  const excludedRecords: ExcludedRecordSummary[] = [];

  // Supporting record IDs per metric
  const supportingIds: Record<CalculatorMetricKey, string[]> = {
    salesRevenue: [],
    moneyCollected: [],
    cogs: [],
    grossProfit: [],
    recordedExpenses: [],
    estimatedOperatingResult: [],
    outstandingCredit: [],
    goodsBought: [],
    goodsSold: [],
    stockLosses: [],
    refunds: [],
  };

  let grossSalesKobo = 0;
  let discountsKobo = 0;
  let refundsKobo = 0;
  let unallocatedSalesKobo = 0;

  let knownCogsKobo = 0;
  let missingCostLineCount = 0;
  const missingCostProductIdSet = new Set<string>();
  let missingCostSalesKobo = 0;
  let hasMissingPriceLines = false;

  let cashCollectedKobo = 0;
  let transferCollectedKobo = 0;
  let cardOtherCollectedKobo = 0;
  let refundPayoutsCashKobo = 0;
  let refundPayoutsNonCashKobo = 0;
  let repaymentsOnEarlierSalesKobo = 0;
  let partialPaymentSalesCount = 0;

  const goodsSoldMap = new Map<string, UnitGroupedQuantity>();
  const goodsBoughtMap = new Map<string, UnitGroupedQuantity>();

  let includedSalesCount = 0;
  let includedExpensesCount = 0;
  let includedPurchasesCount = 0;
  let awaitingDeliveryCount = 0;

  // 1. Sales in range
  for (const sale of merchantSales) {
    const bDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;

    const { grossLinesKobo, discountsKobo: saleDiscount, netKobo } =
      computeSaleGrossAndDiscountsKobo(sale);

    if (isCancelledOrReversed(sale.recordStatus)) {
      excludedRecords.push({
        id: sale.id,
        type: 'Cancelled sale',
        reference: sale.reference,
        description: `Cancelled sale (${sale.cancelledReason || 'Reversed'})`,
        amountKobo: netKobo,
        reason: 'Cancelled or reversed sales are excluded from revenue.',
        actionRoute: `/sales/${sale.id}`,
      });
      continue;
    }

    const unconfirmedReason = isUnconfirmedRecord(sale.syncState, sale.recordStatus);
    if (unconfirmedReason && !includeUnconfirmed) {
      excludedRecords.push({
        id: sale.id,
        type:
          unconfirmedReason === 'draft'
            ? 'Draft sale'
            : unconfirmedReason === 'failed_sync'
            ? 'Failed sync record'
            : 'Pending sync sale',
        reference: sale.reference,
        description: `${sale.items.length} item(s) • ${sale.paymentMethod}`,
        amountKobo: netKobo,
        reason:
          unconfirmedReason === 'draft'
            ? 'Draft sales have not been confirmed.'
            : unconfirmedReason === 'failed_sync'
            ? 'Failed sync records are excluded until retried.'
            : 'Pending sync on this device; excluded until synced or included.',
        actionRoute: `/sales/${sale.id}`,
      });
      continue;
    }

    includedSalesCount += 1;
    supportingIds.salesRevenue.push(sale.id);
    supportingIds.goodsSold.push(sale.id);
    supportingIds.cogs.push(sale.id);
    supportingIds.grossProfit.push(sale.id);
    supportingIds.estimatedOperatingResult.push(sale.id);

    grossSalesKobo += grossLinesKobo;
    discountsKobo += saleDiscount;

    if (sale.hasMissingPrices) {
      hasMissingPriceLines = true;
    }

    // Point-of-sale payment collection
    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? Math.min(netKobo, nairaToKobo(sale.paidAmount))
        : netKobo;

    if (paidAtSaleKobo > 0) {
      supportingIds.moneyCollected.push(sale.id);
      if (sale.paymentMethod === 'Cash') {
        cashCollectedKobo += paidAtSaleKobo;
      } else if (sale.paymentMethod === 'Transfer') {
        transferCollectedKobo += paidAtSaleKobo;
      } else if (sale.paymentMethod === 'POS' || sale.paymentMethod === 'Other') {
        cardOtherCollectedKobo += paidAtSaleKobo;
      } else {
        // Credit sale with an initial deposit defaults to Cash unless specified elsewhere
        cashCollectedKobo += paidAtSaleKobo;
      }
    }

    if (paidAtSaleKobo > 0 && paidAtSaleKobo < netKobo) {
      partialPaymentSalesCount += 1;
    }

    // Line items: COGS + Goods sold grouped strictly by (productId, unit)
    for (const item of sale.items) {
      const lineNet =
        item.lineTotal != null
          ? nairaToKobo(item.lineTotal)
          : Math.max(0, nairaToKobo((item.unitPrice ?? 0) * item.quantity - (item.discountAmount ?? 0)));

      if (item.unitCostSnapshot == null) {
        missingCostLineCount += 1;
        missingCostProductIdSet.add(item.productId);
        missingCostSalesKobo += lineNet;
      } else {
        knownCogsKobo += nairaToKobo(item.unitCostSnapshot * item.baseUnitQuantity);
      }

      const key = `${item.productId}::${item.unit}`;
      const existing = goodsSoldMap.get(key);
      if (existing) {
        existing.quantity += item.quantity;
        existing.amountKobo += lineNet;
        if (!existing.paymentMethods.includes(sale.paymentMethod)) {
          existing.paymentMethods.push(sale.paymentMethod);
        }
        if (item.isEstimatedQuantity) {
          existing.hasEstimatedLines = true;
        }
      } else {
        goodsSoldMap.set(key, {
          productId: item.productId,
          productName: item.productName,
          unit: item.unit,
          quantity: item.quantity,
          amountKobo: lineNet,
          paymentMethods: [sale.paymentMethod],
          hasEstimatedLines: Boolean(item.isEstimatedQuantity),
        });
      }
    }
  }

  // 2. Unallocated turnover sales in range (adds revenue & money collected, marks COGS incomplete)
  for (const unalloc of merchantUnallocated) {
    if (unalloc.allocatedToSaleId) continue;
    const bDate = unalloc.businessDate ?? toBusinessDate(unalloc.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;
    if (isCancelledOrReversed(unalloc.recordStatus)) continue;
    const unconf = isUnconfirmedRecord(unalloc.syncState, unalloc.recordStatus);
    if (unconf && !includeUnconfirmed) continue;

    const amtKobo = nairaToKobo(unalloc.amount);
    includedSalesCount += 1;
    grossSalesKobo += amtKobo;
    unallocatedSalesKobo += amtKobo;
    supportingIds.salesRevenue.push(unalloc.id);
    supportingIds.moneyCollected.push(unalloc.id);
    supportingIds.grossProfit.push(unalloc.id);
    supportingIds.estimatedOperatingResult.push(unalloc.id);

    if (unalloc.paymentMethod === 'Cash') cashCollectedKobo += amtKobo;
    else if (unalloc.paymentMethod === 'Transfer') transferCollectedKobo += amtKobo;
    else cardOtherCollectedKobo += amtKobo;
  }

  // 3. Customer repayments on credit sales received in range (NO new revenue!)
  for (const payment of merchantPayments) {
    const bDate = payment.businessDate ?? toBusinessDate(payment.receivedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;
    const unconf = isUnconfirmedRecord(payment.syncState);
    if (unconf && !includeUnconfirmed) continue;

    const amtKobo = nairaToKobo(payment.amount);
    repaymentsOnEarlierSalesKobo += amtKobo;
    supportingIds.moneyCollected.push(payment.id);
    if (payment.method === 'Cash') cashCollectedKobo += amtKobo;
    else if (payment.method === 'Transfer') transferCollectedKobo += amtKobo;
    else cardOtherCollectedKobo += amtKobo;
  }

  // 4. Customer refunds in range
  for (const refund of merchantRefunds) {
    const bDate = refund.businessDate ?? toBusinessDate(refund.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;
    if (isCancelledOrReversed(refund.recordStatus)) continue;
    const unconf = isUnconfirmedRecord(refund.syncState, refund.recordStatus);
    if (unconf && !includeUnconfirmed) continue;
    if (!refund.refundConfirmed) continue;

    const refundAmtKobo = nairaToKobo(refund.refundAmount);
    refundsKobo += refundAmtKobo;
    supportingIds.refunds.push(refund.id);
    supportingIds.salesRevenue.push(refund.id);

    if (refund.outcome === 'Cash refund') {
      refundPayoutsCashKobo += refundAmtKobo;
      supportingIds.moneyCollected.push(refund.id);
    } else if (refund.outcome === 'Transfer refund') {
      refundPayoutsNonCashKobo += refundAmtKobo;
      supportingIds.moneyCollected.push(refund.id);
    }

    if (
      refund.stockReturnConfirmed &&
      refund.stockCondition === 'Resalable' &&
      refund.unitCostSnapshot != null
    ) {
      knownCogsKobo = Math.max(
        0,
        knownCogsKobo - nairaToKobo(refund.unitCostSnapshot * refund.baseUnitQuantity)
      );
    }
  }

  // 5. Recorded operating expenses in range (NEVER purchases!)
  let recordedExpensesKobo = 0;
  let cashExpensesKobo = 0;
  let nonCashExpensesKobo = 0;
  for (const exp of merchantExpenses) {
    const bDate = exp.businessDate ?? toBusinessDate(exp.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;
    if (isCancelledOrReversed(exp.recordStatus)) continue;
    const unconf = isUnconfirmedRecord(exp.syncState, exp.recordStatus);
    if (unconf && !includeUnconfirmed) {
      excludedRecords.push({
        id: exp.id,
        type: 'Pending sync expense',
        reference: exp.reference,
        description: `${exp.category}: ${exp.description}`,
        amountKobo: nairaToKobo(exp.amount),
        reason: 'Pending sync operating expense is excluded until synced.',
        actionRoute: '/expenses',
      });
      continue;
    }

    includedExpensesCount += 1;
    const expKobo = nairaToKobo(exp.amount);
    recordedExpensesKobo += expKobo;
    if (exp.paymentMethod === 'Cash') {
      cashExpensesKobo += expKobo;
    } else {
      nonCashExpensesKobo += expKobo;
    }
    supportingIds.recordedExpenses.push(exp.id);
    supportingIds.estimatedOperatingResult.push(exp.id);
  }

  // 6. Goods bought (Confirmed received deliveries ONLY — never Awaiting delivery, never in Expenses!)
  let goodsBoughtConfirmedKobo = 0;
  let cashRestocksKobo = 0;
  let nonCashRestocksKobo = 0;
  let supplierCreditRestocksKobo = 0;
  let profitRestocksKobo = 0;
  let ownerCapitalAddedKobo = 0;
  let goodsCapitalRestocksKobo = 0;
  for (const pur of merchantPurchases) {
    const bDate = pur.businessDate ?? toBusinessDate(pur.purchaseDate || pur.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;

    if (isCancelledOrReversed(pur.recordStatus)) continue;

    if (pur.status === 'Awaiting delivery') {
      awaitingDeliveryCount += 1;
      excludedRecords.push({
        id: pur.id,
        type: 'Awaiting delivery invoice',
        reference: pur.reference,
        description: `${pur.supplierName || 'Supplier'} • Invoice uploaded/reviewed`,
        amountKobo: pur.totalCost != null ? nairaToKobo(pur.totalCost) : null,
        reason: 'Goods have not been confirmed delivered yet.',
        actionRoute: `/purchases/${pur.id}`,
      });
      continue;
    }

    const unconf = isUnconfirmedRecord(pur.syncState, pur.recordStatus);
    if (unconf && !includeUnconfirmed) {
      excludedRecords.push({
        id: pur.id,
        type: 'Pending sync purchase',
        reference: pur.reference,
        description: `${pur.supplierName || 'Supplier'} • ${pur.items.length} line(s)`,
        amountKobo: pur.totalCost != null ? nairaToKobo(pur.totalCost) : null,
        reason: 'Pending sync stock receipt excluded until synced.',
        actionRoute: `/purchases/${pur.id}`,
      });
      continue;
    }

    includedPurchasesCount += 1;
    supportingIds.goodsBought.push(pur.id);

    let purComputedCostKobo = 0;
    for (const item of pur.items) {
      if (item.receivedQuantity <= 0) continue;
      const lineCostKobo =
        item.costPerUnit != null ? nairaToKobo(item.costPerUnit * item.receivedQuantity) : 0;
      purComputedCostKobo += lineCostKobo;

      const prodKey = item.productId || item.productName;
      const key = `${prodKey}::${item.unit}`;
      const existing = goodsBoughtMap.get(key);
      if (existing) {
        existing.quantity += item.receivedQuantity;
        existing.amountKobo += lineCostKobo;
      } else {
        goodsBoughtMap.set(key, {
          productId: item.productId || prodKey,
          productName: item.productName,
          unit: item.unit,
          quantity: item.receivedQuantity,
          amountKobo: lineCostKobo,
          paymentMethods: [],
        });
      }
    }
    const purCostKobo =
      pur.totalCost != null ? nairaToKobo(pur.totalCost) : purComputedCostKobo;
    goodsBoughtConfirmedKobo += purCostKobo;
    if (purCostKobo > 0) {
      if (pur.paidFrom === 'Cash') {
        cashRestocksKobo += purCostKobo;
      } else if (
        pur.paidFrom === 'Transfer' ||
        pur.paidFrom === 'POS' ||
        pur.paidFrom === 'Other'
      ) {
        nonCashRestocksKobo += purCostKobo;
      } else if (pur.paidFrom === 'Credit / unpaid') {
        supplierCreditRestocksKobo += purCostKobo;
      }

      if (pur.fundingSource === 'profit') {
        profitRestocksKobo += purCostKobo;
      } else if (pur.fundingSource === 'owner_capital') {
        ownerCapitalAddedKobo += purCostKobo;
      } else if (pur.paidFrom !== 'Credit / unpaid') {
        goodsCapitalRestocksKobo += purCostKobo;
      }
    }
  }

  // 7. Stock losses in range (Tracked separately, NOT inside operating expenses)
  let knownStockLossesKobo = 0;
  let stockLossMissingCostCount = 0;
  let stockLossCount = 0;
  for (const loss of merchantLosses) {
    const bDate = loss.businessDate ?? toBusinessDate(loss.recordedAt, tz);
    if (!isInDateRange(bDate, resolvedRange.startDate, resolvedRange.endDate)) continue;
    if (isCancelledOrReversed(loss.recordStatus)) continue;
    const unconf = isUnconfirmedRecord(loss.syncState, loss.recordStatus);
    if (unconf && !includeUnconfirmed) continue;

    stockLossCount += 1;
    supportingIds.stockLosses.push(loss.id);
    if (loss.unitCostSnapshot != null) {
      knownStockLossesKobo += nairaToKobo(loss.unitCostSnapshot * loss.baseUnitQuantity);
    } else if (loss.totalCost != null) {
      knownStockLossesKobo += nairaToKobo(loss.totalCost);
    } else {
      stockLossMissingCostCount += 1;
    }
  }
  const stockLossesKobo = stockLossMissingCostCount === 0 ? knownStockLossesKobo : null;

  // 8. Outstanding customer credit as of endDate (point-in-time across confirmed sales <= endDate)
  const paymentsBySaleId = new Map<string, Kobo>();
  for (const p of merchantPayments) {
    const pDate = p.businessDate ?? toBusinessDate(p.receivedAt, tz);
    if (pDate > resolvedRange.endDate) continue;
    if (isUnconfirmedRecord(p.syncState) && !includeUnconfirmed) continue;
    paymentsBySaleId.set(p.saleId, (paymentsBySaleId.get(p.saleId) ?? 0) + nairaToKobo(p.amount));
  }

  let outstandingCreditKobo = 0;
  const creditCustomerLabels = new Set<string>();
  for (const sale of merchantSales) {
    const sDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
    if (sDate > resolvedRange.endDate) continue;
    if (isCancelledOrReversed(sale.recordStatus)) continue;
    if (isUnconfirmedRecord(sale.syncState, sale.recordStatus) && !includeUnconfirmed) continue;

    const { netKobo } = computeSaleGrossAndDiscountsKobo(sale);
    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? Math.min(netKobo, nairaToKobo(sale.paidAmount))
        : netKobo;
    const laterRepaidKobo = paymentsBySaleId.get(sale.id) ?? 0;
    const balanceKobo = Math.max(0, netKobo - paidAtSaleKobo - laterRepaidKobo);
    if (balanceKobo > 0) {
      outstandingCreditKobo += balanceKobo;
      supportingIds.outstandingCredit.push(sale.id);
      creditCustomerLabels.add((sale.customerLabel || sale.notes || sale.reference).trim());
    }
  }

  // 9. Aggregate derived metrics
  const netSalesRevenueKobo = Math.max(0, grossSalesKobo - discountsKobo - refundsKobo);
  const cogsComplete = missingCostLineCount === 0 && unallocatedSalesKobo === 0;
  const cogsKobo = cogsComplete ? knownCogsKobo : null;
  const grossProfitKobo = cogsKobo !== null ? netSalesRevenueKobo - cogsKobo : null;

  const includeStockLossInOperating = Boolean(merchant.preferences.stockLossReducesOperatingResult);
  let estimatedOperatingResultKobo: Kobo | null = null;
  if (grossProfitKobo !== null) {
    if (includeStockLossInOperating) {
      estimatedOperatingResultKobo =
        stockLossesKobo !== null ? grossProfitKobo - recordedExpensesKobo - stockLossesKobo : null;
    } else {
      estimatedOperatingResultKobo = grossProfitKobo - recordedExpensesKobo;
    }
  }

  const lossExplanation =
    estimatedOperatingResultKobo !== null && estimatedOperatingResultKobo < 0 && grossProfitKobo !== null
      ? `Recorded expenses (${formatKobo(recordedExpensesKobo, merchant.currency)}) exceeded gross profit (${formatKobo(grossProfitKobo, merchant.currency)}) for this period.`
      : null;

  const rawCollectedKobo = cashCollectedKobo + transferCollectedKobo + cardOtherCollectedKobo;
  const moneyCollectedKobo = rawCollectedKobo - refundPayoutsCashKobo - refundPayoutsNonCashKobo;

  const hasAnyRecords =
    includedSalesCount > 0 ||
    includedExpensesCount > 0 ||
    includedPurchasesCount > 0 ||
    merchantPayments.some((p) =>
      isInDateRange(p.businessDate ?? toBusinessDate(p.receivedAt, tz), resolvedRange.startDate, resolvedRange.endDate)
    ) ||
    stockLossCount > 0 ||
    refundsKobo > 0;

  const isZeroSalesWithRecords =
    includedSalesCount === 0 &&
    netSalesRevenueKobo === 0 &&
    (includedPurchasesCount > 0 || includedExpensesCount > 0 || stockLossCount > 0);

  // 10. Completeness classification
  const completenessReasons: string[] = [];
  if (missingCostLineCount > 0) {
    completenessReasons.push(
      `Buy price is missing for ${missingCostLineCount} sold item(s) (${formatKobo(missingCostSalesKobo, merchant.currency)} in sales), add cost prices in Inventory to show exact profit.`
    );
  }
  if (unallocatedSalesKobo > 0) {
    completenessReasons.push(
      `${formatKobo(unallocatedSalesKobo, merchant.currency)} in quick sales has no product name linked yet, match them to products anytime.`
    );
  }
  if (hasMissingPriceLines) {
    completenessReasons.push('One or more saved sale lines do not have a selling price yet.');
  }
  if (excludedRecords.length > 0) {
    completenessReasons.push(
      `${excludedRecords.length} pending or awaiting-delivery record(s) are not counted yet.`
    );
  }
  if (stockLossMissingCostCount > 0) {
    completenessReasons.push(
      `${stockLossMissingCostCount} damaged/lost stock record(s) do not have a buy price yet.`
    );
  }
  if (resolvedRange.spansUnclosedToday && !closedToday && hasAnyRecords) {
    completenessReasons.push('Today is still open, your numbers keep updating live until you close the day.');
  }

  let level: DataCompletenessLevel = 'Complete';
  if (!hasAnyRecords && excludedRecords.length === 0) {
    level = 'Empty';
  } else if (
    missingCostLineCount > 0 ||
    unallocatedSalesKobo > 0 ||
    hasMissingPriceLines ||
    (includeStockLossInOperating && stockLossMissingCostCount > 0)
  ) {
    level = 'Incomplete';
  } else if (
    excludedRecords.length > 0 ||
    stockLossMissingCostCount > 0 ||
    (resolvedRange.spansUnclosedToday && !closedToday)
  ) {
    level = 'Partial';
  }

  const c = merchant.currency;
  const explanations: Record<CalculatorMetricKey, MetricExplanation> = {
    salesRevenue: {
      title: 'Sales revenue',
      formula: 'Gross confirmed sales − Discounts − Confirmed customer refunds',
      substitutedValues: `${formatKobo(grossSalesKobo, c)} − ${formatKobo(discountsKobo, c)} − ${formatKobo(refundsKobo, c)} = ${formatKobo(netSalesRevenueKobo, c)}`,
      includedCount: supportingIds.salesRevenue.length,
      excludedCount: excludedRecords.filter((e) => e.type.includes('sale')).length,
      warnings: unallocatedSalesKobo > 0 ? ['Includes unallocated cash/transfer turnover awaiting product breakdown.'] : [],
    },
    moneyCollected: {
      title: 'Money collected',
      formula: 'Cash + Transfer + POS/Other paid on sales + Credit repayments − Refund payouts',
      substitutedValues: `${formatKobo(cashCollectedKobo, c)} cash + ${formatKobo(transferCollectedKobo, c)} transfer + ${formatKobo(cardOtherCollectedKobo, c)} POS/other − ${formatKobo(refundPayoutsCashKobo + refundPayoutsNonCashKobo, c)} refunds = ${formatKobo(moneyCollectedKobo, c)}`,
      includedCount: supportingIds.moneyCollected.length,
      excludedCount: excludedRecords.filter((e) => e.type.includes('sale')).length,
      warnings:
        repaymentsOnEarlierSalesKobo > 0
          ? [`Includes ${formatKobo(repaymentsOnEarlierSalesKobo, c)} collected on earlier credit sales (does not add new revenue).`]
          : [],
    },
    cogs: {
      title: 'Cost of goods sold',
      formula: 'Sum of (Sold quantity in base units × Product cost at time of sale)',
      substitutedValues: cogsComplete
        ? `Confirmed COGS total = ${formatKobo(knownCogsKobo, c)}`
        : `${formatKobo(knownCogsKobo, c)} known so far, but ${missingCostLineCount} sold line(s) lack cost & ${formatKobo(unallocatedSalesKobo, c)} unallocated.`,
      includedCount: supportingIds.cogs.length,
      excludedCount: missingCostLineCount,
      warnings: cogsComplete ? [] : ['Cost of goods sold cannot be treated as ₦0 when cost is unknown.'],
    },
    grossProfit: {
      title: 'Gross profit',
      formula: 'Net sales revenue − Cost of goods sold',
      substitutedValues:
        grossProfitKobo !== null
          ? `${formatKobo(netSalesRevenueKobo, c)} − ${formatKobo(cogsKobo, c)} = ${formatKobo(grossProfitKobo, c)}`
          : `Incomplete because Cost of goods sold has missing product costs (${missingCostLineCount} line(s)).`,
      includedCount: supportingIds.grossProfit.length,
      excludedCount: missingCostLineCount,
      warnings: grossProfitKobo === null ? ['Add missing product cost prices to complete Gross profit.'] : [],
    },
    recordedExpenses: {
      title: 'Recorded operating expenses',
      formula: 'Sum of confirmed non-stock operating expenses (transport, fuel, rent, power, repairs, packaging)',
      substitutedValues: `${includedExpensesCount} confirmed expense(s) = ${formatKobo(recordedExpensesKobo, c)}`,
      includedCount: includedExpensesCount,
      excludedCount: excludedRecords.filter((e) => e.type === 'Pending sync expense').length,
      warnings: ['Stock purchases and stock losses are excluded from Operating Expenses.'],
    },
    estimatedOperatingResult: {
      title: 'Estimated operating result',
      formula: includeStockLossInOperating
        ? 'Gross profit − Recorded operating expenses − Stock losses'
        : 'Gross profit − Recorded operating expenses (Stock losses shown separately)',
      substitutedValues:
        estimatedOperatingResultKobo !== null && grossProfitKobo !== null
          ? includeStockLossInOperating && stockLossesKobo !== null
            ? `${formatKobo(grossProfitKobo, c)} − ${formatKobo(recordedExpensesKobo, c)} − ${formatKobo(stockLossesKobo, c)} = ${formatKobo(estimatedOperatingResultKobo, c)}`
            : `${formatKobo(grossProfitKobo, c)} − ${formatKobo(recordedExpensesKobo, c)} = ${formatKobo(estimatedOperatingResultKobo, c)}`
          : 'Incomplete until all sold items have product costs and product breakdown.',
      includedCount: supportingIds.estimatedOperatingResult.length,
      excludedCount: missingCostLineCount,
      warnings: lossExplanation ? [lossExplanation] : [],
    },
    outstandingCredit: {
      title: 'Outstanding customer credit',
      formula: 'Total confirmed credit sales up to end of period − Confirmed repayments received',
      substitutedValues: `${formatKobo(outstandingCreditKobo, c)} open across ${creditCustomerLabels.size} customer/sale balance(s)`,
      includedCount: supportingIds.outstandingCredit.length,
      excludedCount: 0,
      warnings: ['Shown as Confirmed balance owed by customers (not yet collected as cash/transfer).'],
    },
    goodsBought: {
      title: 'Goods bought (received stock)',
      formula: 'Sum of confirmed received delivery lines (Received quantity × Cost per unit)',
      substitutedValues: `${includedPurchasesCount} confirmed receipt(s) = ${formatKobo(goodsBoughtConfirmedKobo, c)}`,
      includedCount: includedPurchasesCount,
      excludedCount: awaitingDeliveryCount,
      warnings:
        awaitingDeliveryCount > 0
          ? [`${awaitingDeliveryCount} awaiting-delivery invoice(s) are NOT included in Goods bought.`]
          : [],
    },
    goodsSold: {
      title: 'Goods sold',
      formula: 'Confirmed sold quantities grouped separately by product and selling unit',
      substitutedValues: `${goodsSoldMap.size} product-unit line(s) across ${includedSalesCount} sale(s)`,
      includedCount: includedSalesCount,
      excludedCount: excludedRecords.filter((e) => e.type.includes('sale')).length,
      warnings: ['Different units (e.g. packs vs bottles) are kept on separate lines.'],
    },
    stockLosses: {
      title: 'Stock losses & damage',
      formula: 'Sum of confirmed damaged, expired, spoiled, missing, or internally used stock at cost',
      substitutedValues:
        stockLossesKobo !== null
          ? `${stockLossCount} record(s) = ${formatKobo(stockLossesKobo, c)}`
          : `${formatKobo(knownStockLossesKobo, c)} known + ${stockLossMissingCostCount} record(s) missing cost`,
      includedCount: stockLossCount,
      excludedCount: stockLossMissingCostCount,
      warnings: ['Tracked separately from Operating Expenses by default.'],
    },
    refunds: {
      title: 'Confirmed customer refunds',
      formula: 'Sum of confirmed customer returns and refund payouts in range',
      substitutedValues: `${supportingIds.refunds.length} refund(s) = ${formatKobo(refundsKobo, c)}`,
      includedCount: supportingIds.refunds.length,
      excludedCount: 0,
      warnings: ['Reduces Net Sales Revenue; cash/transfer payouts reduce Money Collected.'],
    },
  };

  const goodsBoughtLines = Array.from(goodsBoughtMap.values());
  const goodsSoldLines = Array.from(goodsSoldMap.values());

  return {
    range: resolvedRange,
    completeness: {
      level,
      reasons: completenessReasons,
      excludedRecordIds: excludedRecords.map((e) => e.id),
    },
    hasAnyRecords,
    isZeroSalesWithRecords,

    grossSalesKobo,
    discountsKobo,
    refundsKobo,
    netSalesRevenueKobo,
    unallocatedSalesKobo,

    knownCogsKobo,
    cogsKobo,
    missingCostLineCount,
    missingCostProductIds: Array.from(missingCostProductIdSet),
    missingCostSalesKobo,

    grossProfitKobo,
    recordedExpensesKobo,
    estimatedOperatingResultKobo,
    lossExplanation,

    moneyCollectedKobo,
    cashCollectedKobo,
    transferCollectedKobo,
    cardOtherCollectedKobo,
    refundPayoutsCashKobo,
    refundPayoutsNonCashKobo,
    cashExpensesKobo,
    cashRestocksKobo,
    netCashInHandKobo:
      cashCollectedKobo - refundPayoutsCashKobo - cashExpensesKobo - cashRestocksKobo,
    nonCashExpensesKobo,
    nonCashRestocksKobo,
    netDigitalBalanceKobo:
      transferCollectedKobo +
      cardOtherCollectedKobo -
      refundPayoutsNonCashKobo -
      nonCashExpensesKobo -
      nonCashRestocksKobo,
    profitRestocksKobo,
    remainingProfitBalanceKobo:
      estimatedOperatingResultKobo !== null
        ? estimatedOperatingResultKobo - profitRestocksKobo
        : null,
    goodsCapitalRestocksKobo,
    ownerCapitalAddedKobo,
    supplierCreditRestocksKobo,
    repaymentsOnEarlierSalesKobo,
    partialPaymentSalesCount,

    outstandingCreditKobo,
    openCreditCustomerCount: creditCustomerLabels.size,

    goodsBoughtConfirmedKobo,
    goodsBoughtDistinctProducts: new Set(goodsBoughtLines.map((l) => l.productId)).size,
    goodsBoughtLines,
    awaitingDeliveryCount,

    goodsSoldDistinctProducts: new Set(goodsSoldLines.map((l) => l.productId)).size,
    goodsSoldLines,

    stockLossesKobo,
    knownStockLossesKobo,
    stockLossMissingCostCount,
    stockLossCount,

    excludedRecords,
    supportingIds,
    explanations,
  };
}
