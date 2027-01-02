import type {
  CustomerPayment,
  Expense,
  Kobo,
  MoneyChannel,
  MoneyEntry,
  Product,
  Purchase,
  PurchaseFundingSource,
  RefundRecord,
  Sale,
  StockLossRecord,
  UnallocatedSaleRecord,
} from '../types';
import { nairaToKobo, shiftBusinessDate, toBusinessDate } from '../utils/money';
import { computeStockValuation, type StockValuationSummary } from '../utils/stockValuation';

export type ReportPeriodKey = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

export interface ContinuousBalanceInput {
  products: Product[];
  sales: Sale[];
  unallocatedSales?: UnallocatedSaleRecord[];
  customerPayments?: CustomerPayment[];
  purchases: Purchase[];
  expenses: Expense[];
  moneyEntries?: MoneyEntry[];
  refunds?: RefundRecord[];
  stockLosses?: StockLossRecord[];
  timezone?: string;
  weekStartsOn?: 'Monday' | 'Sunday';
  stockLossReducesOperatingResult?: boolean;
  nowDate?: Date;
}

export interface ChannelBalances {
  cashKobo: Kobo;
  transferKobo: Kobo;
  posKobo: Kobo;
  otherKobo: Kobo;
  totalKobo: Kobo;
}

export interface PeriodMoneySummary {
  period: ReportPeriodKey;
  label: string;
  startDate: string;
  endDate: string;
  salesRevenueKobo: Kobo;
  grossProfitKobo: Kobo | null;
  knownCogsKobo: Kobo;
  missingCostLineCount: number;
  operatingExpensesKobo: Kobo;
  actualProfitKobo: Kobo | null;
  stockLossesKobo: Kobo;
  capitalAddedKobo: Kobo;
  capitalAddedFromRestocksKobo: Kobo;
  profitAddedKobo: Kobo;
  capitalWithdrawnKobo: Kobo;
  capitalOutFromExpensesKobo: Kobo;
  capitalOutFromWithdrawalsKobo: Kobo;
  personalWithdrawalsKobo: Kobo;
  reinvestedAllocationsKobo: Kobo;
  restocksTotalKobo: Kobo;
  restocksFromCapitalKobo: Kobo;
  restocksFromProfitKobo: Kobo;
  restocksFromOwnerCapitalKobo: Kobo;
  restocksOnCreditKobo: Kobo;
  moneyCollectedKobo: Kobo;
  netCashFlowKobo: Kobo;
  expenseCount: number;
  saleCount: number;
  withdrawalCount: number;
}

export interface RecentExpenseItem {
  id: string;
  description: string;
  category: Expense['category'];
  amountKobo: Kobo;
  businessDate: string;
  paymentMethod: Expense['paymentMethod'];
  fundingSource?: PurchaseFundingSource;
  counterparty?: string;
  recordedAt: string;
}

export interface ContinuousBalanceSnapshot {
  /** 1. Total Worth of Goods (strictly inventory remaining, separate from cash/capital/profit) */
  stockValuation: StockValuationSummary;
  /** 2. Total Cash Available across Cash at hand + Bank transfer + POS + Other */
  availableCash: ChannelBalances;
  /** 3. Remaining invested capital (auto-tracks confirmed goods purchases if no manual starting capital is set) */
  hasRecordedCapital: boolean;
  capitalIsAutoTracked: boolean;
  openingCapitalKobo: Kobo;
  capitalAddedKobo: Kobo;
  capitalAddedFromRestocksKobo: Kobo;
  autoCapitalFromPurchasesKobo: Kobo;
  capitalWithdrawnKobo: Kobo;
  capitalOutFromExpensesKobo: Kobo;
  capitalOutFromWithdrawalsKobo: Kobo;
  totalCapitalInKobo: Kobo;
  totalCapitalOutKobo: Kobo;
  remainingCapitalKobo: Kobo;
  /** Extra non-sale money (e.g. gifts at parties) placed into the Profit bucket */
  profitAddedKobo: Kobo;
  /** 4. Accumulated business profit after COGS & operating expenses (separate from cash & capital) */
  netSalesRevenueKobo: Kobo;
  knownCogsKobo: Kobo;
  missingCostLineCount: number;
  grossProfitKobo: Kobo | null;
  totalProfitKobo: Kobo | null;
  /** 5. Operating expenses (never includes restocks or personal withdrawals) */
  totalExpensesKobo: Kobo;
  expensesFromProfitKobo: Kobo;
  expensesFromCapitalKobo: Kobo;
  expensesFromOwnerCapitalKobo: Kobo;
  expenseCount: number;
  recentExpenses: RecentExpenseItem[];
  /** Personal withdrawals (never classified as operating expenses) */
  personalWithdrawalsKobo: Kobo;
  personalWithdrawalsFromProfitKobo: Kobo;
  personalWithdrawalsFromCapitalKobo: Kobo;
  personalWithdrawalCount: number;
  /** Reinvested funds & restock funding breakdown */
  reinvestedAllocationsKobo: Kobo;
  restocksTotalKobo: Kobo;
  restocksFromCapitalKobo: Kobo;
  restocksFromProfitKobo: Kobo;
  restocksFromOwnerCapitalKobo: Kobo;
  restocksOnCreditKobo: Kobo;
  /** Profit bucket remaining after profit-funded expenses, profit-funded restocks, and non-capital personal withdrawals */
  profitRetainedKobo: Kobo | null;
  /** Unpaid customer credit owed to the shop */
  outstandingCreditKobo: Kobo;
  /** Stock losses tracked separately */
  stockLossesKobo: Kobo;
}

function isExcludedStatus(status?: string): boolean {
  return status === 'Cancelled' || status === 'Reversed';
}

function addChannel(balances: ChannelBalances, channel: MoneyChannel | string, deltaKobo: Kobo): void {
  if (channel === 'Cash') balances.cashKobo += deltaKobo;
  else if (channel === 'Transfer') balances.transferKobo += deltaKobo;
  else if (channel === 'POS') balances.posKobo += deltaKobo;
  else balances.otherKobo += deltaKobo;
  balances.totalKobo =
    balances.cashKobo + balances.transferKobo + balances.posKobo + balances.otherKobo;
}

function computeSaleNetKobo(sale: Sale): Kobo {
  if (sale.totalAmount != null) return nairaToKobo(sale.totalAmount);
  let gross = 0;
  let lineDisc = 0;
  for (const item of sale.items) {
    const rawLine = nairaToKobo((item.unitPrice ?? 0) * item.quantity);
    gross += rawLine > 0 ? rawLine : nairaToKobo(item.lineTotal ?? 0);
    lineDisc += nairaToKobo(item.discountAmount ?? 0);
  }
  return Math.max(0, gross - lineDisc - nairaToKobo(sale.discountAmount ?? 0));
}

function getDateWindowForPeriod(
  period: ReportPeriodKey,
  timezone: string,
  weekStartsOn: 'Monday' | 'Sunday',
  nowDate: Date
): { startDate: string; endDate: string; label: string } {
  const today = toBusinessDate(nowDate, timezone);
  if (period === 'daily') {
    return { startDate: today, endDate: today, label: `Today (${today})` };
  }
  if (period === 'weekly') {
    const [y, m, d] = today.split('-').map(Number);
    const utcMid = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
    const dow = utcMid.getUTCDay();
    const offset = weekStartsOn === 'Monday' ? (dow + 6) % 7 : dow;
    const start = shiftBusinessDate(today, -offset);
    return { startDate: start, endDate: today, label: `This week (${start} to ${today})` };
  }
  if (period === 'monthly') {
    const start = `${today.slice(0, 7)}-01`;
    return { startDate: start, endDate: today, label: `This month (${today.slice(0, 7)})` };
  }
  if (period === 'yearly') {
    const start = `${today.slice(0, 4)}-01-01`;
    return { startDate: start, endDate: today, label: `This year (${today.slice(0, 4)})` };
  }
  return { startDate: '0000-01-01', endDate: '9999-12-31', label: 'All time (continuous)' };
}

function inRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end;
}

/**
 * Computes continuous, never-resetting running balances across the complete
 * confirmed transaction history.
 *
 * Strict separation invariants (zero double-counting):
 * - Inventory worth (stockValuation) is NEVER added to or subtracted from Cash.
 * - Personal withdrawals NEVER reduce Operating Profit or appear inside Operating Expenses.
 * - Restocks purchased with fundingSource === 'owner_capital' represent new outside money
 *   brought directly for that delivery: they increase Capital Remaining and do NOT drain shop cash.
 * - Operating expenses and personal withdrawals tagged fundingSource === 'goods_capital'
 *   deduct directly from Capital Remaining and leave the Profit bucket untouched.
 * - Capital additions increase Capital Remaining and Available Cash (unless accountCredited === false).
 * - Capital withdrawals reduce both Remaining Capital and Available Cash (in the chosen channel).
 * - Operating expenses tagged 'owner_capital' represent outside pocket money: they reduce
 *   business net profit (totalProfitKobo) without draining existing shop drawer cash.
 */
export function computeContinuousBalance(input: ContinuousBalanceInput): ContinuousBalanceSnapshot {
  const {
    products,
    sales,
    unallocatedSales = [],
    customerPayments = [],
    purchases,
    expenses,
    moneyEntries = [],
    refunds = [],
    stockLosses = [],
    stockLossReducesOperatingResult = false,
  } = input;

  const stockValuation = computeStockValuation(products);

  const availableCash: ChannelBalances = {
    cashKobo: 0,
    transferKobo: 0,
    posKobo: 0,
    otherKobo: 0,
    totalKobo: 0,
  };

  let netSalesRevenueKobo = 0;
  let refundsKobo = 0;
  let unallocatedKobo = 0;
  let knownCogsKobo = 0;
  let missingCostLineCount = 0;

  // 1. Sales & payments received
  const paidBySaleId = new Map<string, Kobo>();
  for (const cp of customerPayments) {
    const amtKobo = nairaToKobo(cp.amount ?? 0);
    if (amtKobo <= 0) continue;
    addChannel(availableCash, cp.method, amtKobo);
    paidBySaleId.set(cp.saleId, (paidBySaleId.get(cp.saleId) ?? 0) + amtKobo);
  }

  let outstandingCreditKobo = 0;
  for (const sale of sales) {
    if (isExcludedStatus(sale.recordStatus)) continue;
    const netKobo = computeSaleNetKobo(sale);
    netSalesRevenueKobo += netKobo;

    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? Math.min(netKobo, nairaToKobo(sale.paidAmount))
        : netKobo;

    if (paidAtSaleKobo > 0) {
      const ch: MoneyChannel =
        sale.paymentMethod === 'Credit / unpaid' ? 'Cash' : sale.paymentMethod;
      addChannel(availableCash, ch, paidAtSaleKobo);
    }

    const repaidLaterKobo = paidBySaleId.get(sale.id) ?? 0;
    const balance = Math.max(0, netKobo - paidAtSaleKobo - repaidLaterKobo);
    if (balance > 0) outstandingCreditKobo += balance;

    for (const item of sale.items) {
      if (item.unitCostSnapshot == null) {
        missingCostLineCount += 1;
      } else {
        knownCogsKobo += nairaToKobo(item.unitCostSnapshot * item.baseUnitQuantity);
      }
    }
  }

  // 2. Unallocated sales
  for (const u of unallocatedSales) {
    if (u.allocatedToSaleId || isExcludedStatus(u.recordStatus)) continue;
    const amtKobo = nairaToKobo(u.amount ?? 0);
    if (amtKobo <= 0) continue;
    netSalesRevenueKobo += amtKobo;
    unallocatedKobo += amtKobo;
    addChannel(availableCash, u.paymentMethod || 'Cash', amtKobo);
  }

  // 3. Refunds
  for (const ref of refunds) {
    if (isExcludedStatus(ref.recordStatus) || !ref.refundConfirmed) continue;
    const amtKobo = nairaToKobo(ref.refundAmount ?? 0);
    if (amtKobo <= 0) continue;
    refundsKobo += amtKobo;
    if (ref.outcome === 'Cash refund') {
      addChannel(availableCash, 'Cash', -amtKobo);
    } else if (ref.outcome === 'Transfer refund') {
      addChannel(availableCash, 'Transfer', -amtKobo);
    }
    if (
      ref.stockReturnConfirmed &&
      ref.stockCondition === 'Resalable' &&
      ref.unitCostSnapshot != null
    ) {
      knownCogsKobo = Math.max(
        0,
        knownCogsKobo - nairaToKobo(ref.unitCostSnapshot * ref.baseUnitQuantity)
      );
    }
  }

  netSalesRevenueKobo = Math.max(0, netSalesRevenueKobo - refundsKobo);

  // 4. Operating expenses (never restocks or personal withdrawals)
  let totalExpensesKobo = 0;
  let expensesFromProfitKobo = 0;
  let expensesFromCapitalKobo = 0;
  let expensesFromOwnerCapitalKobo = 0;
  let expenseCount = 0;
  const activeExpenseItems: RecentExpenseItem[] = [];
  for (const exp of expenses) {
    if (isExcludedStatus(exp.recordStatus)) continue;
    const amtKobo = nairaToKobo(exp.amount ?? 0);
    if (amtKobo === 0) continue;
    totalExpensesKobo += amtKobo;
    if (exp.fundingSource === 'profit') expensesFromProfitKobo += amtKobo;
    else if (exp.fundingSource === 'owner_capital') expensesFromOwnerCapitalKobo += amtKobo;
    else if (exp.fundingSource === 'goods_capital') expensesFromCapitalKobo += amtKobo;

    if (amtKobo > 0) {
      expenseCount += 1;
      activeExpenseItems.push({
        id: exp.id,
        description: exp.description,
        category: exp.category,
        amountKobo: amtKobo,
        businessDate: exp.businessDate,
        paymentMethod: exp.paymentMethod,
        fundingSource: exp.fundingSource,
        counterparty: exp.counterparty,
        recordedAt: exp.recordedAt,
      });
    }
    if (exp.fundingSource !== 'owner_capital') {
      addChannel(availableCash, exp.paymentMethod, -amtKobo);
    }
  }
  activeExpenseItems.sort((a, b) => (b.recordedAt || '').localeCompare(a.recordedAt || ''));

  // 5. Purchases / restocks (confirmed received only)
  let restocksTotalKobo = 0;
  let restocksFromCapitalKobo = 0;
  let restocksFromProfitKobo = 0;
  let restocksFromOwnerCapitalKobo = 0;
  let restocksOnCreditKobo = 0;

  for (const pur of purchases) {
    if (isExcludedStatus(pur.recordStatus) || pur.status === 'Awaiting delivery') continue;
    const costKobo =
      pur.totalCost != null
        ? nairaToKobo(pur.totalCost)
        : pur.items.reduce(
            (sum, i) => sum + (i.receivedQuantity > 0 && i.costPerUnit != null ? nairaToKobo(i.costPerUnit * i.receivedQuantity) : 0),
            0
          );
    if (costKobo <= 0) continue;
    restocksTotalKobo += costKobo;

    if (pur.paidFrom === 'Credit / unpaid') {
      restocksOnCreditKobo += costKobo;
      continue;
    }

    if (pur.fundingSource === 'owner_capital') {
      // Owner brought outside money directly to buy stock -> does not drain existing shop drawer cash
      restocksFromOwnerCapitalKobo += costKobo;
    } else if (pur.fundingSource === 'profit') {
      restocksFromProfitKobo += costKobo;
      if (pur.paidFrom) addChannel(availableCash, pur.paidFrom, -costKobo);
    } else {
      restocksFromCapitalKobo += costKobo;
      if (pur.paidFrom) addChannel(availableCash, pur.paidFrom, -costKobo);
    }
  }

  // 6. Continuous Money Entries (capital, extra profit gifts, personal withdrawals, reinvested allocations)
  let openingCapitalKobo = 0;
  let capitalAddedKobo = 0;
  let profitAddedKobo = 0;
  let capitalWithdrawnKobo = 0;
  let personalWithdrawalsKobo = 0;
  let personalWithdrawalsFromCapitalKobo = 0;
  let personalWithdrawalsFromOwnerKobo = 0;
  let personalWithdrawalCount = 0;
  let reinvestedAllocationsKobo = 0;

  for (const entry of moneyEntries) {
    if (isExcludedStatus(entry.recordStatus)) continue;
    const amtKobo = nairaToKobo(entry.amount ?? 0);
    if (amtKobo === 0) continue;

    if (entry.type === 'opening_capital') {
      openingCapitalKobo += amtKobo;
      if (entry.accountCredited !== false) {
        addChannel(availableCash, entry.channel, amtKobo);
      }
    } else if (entry.type === 'capital_added') {
      capitalAddedKobo += amtKobo;
      if (entry.accountCredited !== false) {
        addChannel(availableCash, entry.channel, amtKobo);
      }
    } else if (entry.type === 'profit_added') {
      profitAddedKobo += amtKobo;
      if (entry.accountCredited !== false) {
        addChannel(availableCash, entry.channel, amtKobo);
      }
    } else if (entry.type === 'capital_withdrawn') {
      capitalWithdrawnKobo += amtKobo;
      addChannel(availableCash, entry.channel, -amtKobo);
    } else if (entry.type === 'personal_withdrawal') {
      personalWithdrawalsKobo += amtKobo;
      if (amtKobo > 0) personalWithdrawalCount += 1;
      if (entry.fundingSource === 'goods_capital') {
        personalWithdrawalsFromCapitalKobo += amtKobo;
      } else if (entry.fundingSource === 'owner_capital') {
        personalWithdrawalsFromOwnerKobo += amtKobo;
      }
      addChannel(availableCash, entry.channel, -amtKobo);
    } else if (entry.type === 'reinvested_allocation') {
      reinvestedAllocationsKobo += amtKobo;
    }
  }

  // 7. Stock losses
  let stockLossesKobo = 0;
  for (const loss of stockLosses) {
    if (isExcludedStatus(loss.recordStatus)) continue;
    if (loss.unitCostSnapshot != null) {
      stockLossesKobo += nairaToKobo(loss.unitCostSnapshot * loss.baseUnitQuantity);
    } else if (loss.totalCost != null) {
      stockLossesKobo += nairaToKobo(loss.totalCost);
    }
  }

  // Auto-track Capital from confirmed goods purchases when the owner never typed a manual starting capital
  const autoCapitalFromPurchasesKobo =
    openingCapitalKobo === 0 ? restocksFromCapitalKobo : 0;
  const capitalIsAutoTracked =
    openingCapitalKobo === 0 && autoCapitalFromPurchasesKobo > 0;

  const capitalAddedFromRestocksKobo = restocksFromOwnerCapitalKobo;
  const capitalOutFromExpensesKobo = expensesFromCapitalKobo;
  const capitalOutFromWithdrawalsKobo = personalWithdrawalsFromCapitalKobo;
  const totalCapitalInKobo =
    openingCapitalKobo +
    capitalAddedKobo +
    capitalAddedFromRestocksKobo +
    autoCapitalFromPurchasesKobo;
  const totalCapitalOutKobo =
    capitalWithdrawnKobo + capitalOutFromExpensesKobo + capitalOutFromWithdrawalsKobo;
  const remainingCapitalKobo = totalCapitalInKobo - totalCapitalOutKobo;
  const hasRecordedCapital =
    totalCapitalInKobo !== 0 || totalCapitalOutKobo !== 0;

  const personalWithdrawalsFromProfitKobo =
    personalWithdrawalsKobo -
    personalWithdrawalsFromCapitalKobo -
    personalWithdrawalsFromOwnerKobo;
  const expensesFromProfitOrGeneralKobo =
    totalExpensesKobo - expensesFromCapitalKobo - expensesFromOwnerCapitalKobo;

  const cogsComplete = missingCostLineCount === 0 && unallocatedKobo === 0;
  const grossProfitKobo = cogsComplete ? netSalesRevenueKobo - knownCogsKobo : null;
  const totalProfitKobo =
    grossProfitKobo !== null
      ? grossProfitKobo - totalExpensesKobo - (stockLossReducesOperatingResult ? stockLossesKobo : 0)
      : null;
  const profitRetainedKobo =
    grossProfitKobo !== null
      ? grossProfitKobo +
        profitAddedKobo -
        expensesFromProfitOrGeneralKobo -
        (stockLossReducesOperatingResult ? stockLossesKobo : 0) -
        restocksFromProfitKobo -
        personalWithdrawalsFromProfitKobo
      : null;

  return {
    stockValuation,
    availableCash,
    hasRecordedCapital,
    capitalIsAutoTracked,
    openingCapitalKobo,
    capitalAddedKobo,
    capitalAddedFromRestocksKobo,
    autoCapitalFromPurchasesKobo,
    capitalWithdrawnKobo,
    capitalOutFromExpensesKobo,
    capitalOutFromWithdrawalsKobo,
    totalCapitalInKobo,
    totalCapitalOutKobo,
    remainingCapitalKobo,
    profitAddedKobo,
    netSalesRevenueKobo,
    knownCogsKobo,
    missingCostLineCount,
    grossProfitKobo,
    totalProfitKobo,
    totalExpensesKobo,
    expensesFromProfitKobo,
    expensesFromCapitalKobo,
    expensesFromOwnerCapitalKobo,
    expenseCount,
    recentExpenses: activeExpenseItems.slice(0, 6),
    personalWithdrawalsKobo,
    personalWithdrawalsFromProfitKobo,
    personalWithdrawalsFromCapitalKobo,
    personalWithdrawalCount,
    reinvestedAllocationsKobo,
    restocksTotalKobo,
    restocksFromCapitalKobo,
    restocksFromProfitKobo,
    restocksFromOwnerCapitalKobo,
    restocksOnCreditKobo,
    profitRetainedKobo,
    outstandingCreditKobo,
    stockLossesKobo,
  };
}

/**
 * Computes period summary (Daily / Weekly / Monthly / Yearly / All-time) from the
 * complete continuous history without resetting any underlying balances.
 */
export function computePeriodMoneySummary(
  input: ContinuousBalanceInput,
  period: ReportPeriodKey
): PeriodMoneySummary {
  const tz = input.timezone || 'Africa/Lagos';
  const weekStartsOn = input.weekStartsOn ?? 'Monday';
  const nowDate = input.nowDate ?? new Date();
  const { startDate, endDate, label } = getDateWindowForPeriod(period, tz, weekStartsOn, nowDate);

  let salesRevenueKobo = 0;
  let refundsKobo = 0;
  let unallocatedKobo = 0;
  let knownCogsKobo = 0;
  let missingCostLineCount = 0;
  let moneyCollectedKobo = 0;
  let saleCount = 0;

  for (const sale of input.sales) {
    if (isExcludedStatus(sale.recordStatus)) continue;
    const bDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    saleCount += 1;
    const netKobo = computeSaleNetKobo(sale);
    salesRevenueKobo += netKobo;

    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? Math.min(netKobo, nairaToKobo(sale.paidAmount))
        : netKobo;
    moneyCollectedKobo += paidAtSaleKobo;

    for (const item of sale.items) {
      if (item.unitCostSnapshot == null) missingCostLineCount += 1;
      else knownCogsKobo += nairaToKobo(item.unitCostSnapshot * item.baseUnitQuantity);
    }
  }

  for (const cp of input.customerPayments ?? []) {
    const bDate = cp.businessDate ?? toBusinessDate(cp.receivedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    moneyCollectedKobo += nairaToKobo(cp.amount ?? 0);
  }

  for (const u of input.unallocatedSales ?? []) {
    if (u.allocatedToSaleId || isExcludedStatus(u.recordStatus)) continue;
    const bDate = u.businessDate ?? toBusinessDate(u.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    const amt = nairaToKobo(u.amount ?? 0);
    salesRevenueKobo += amt;
    unallocatedKobo += amt;
    moneyCollectedKobo += amt;
    saleCount += 1;
  }

  for (const ref of input.refunds ?? []) {
    if (isExcludedStatus(ref.recordStatus) || !ref.refundConfirmed) continue;
    const bDate = ref.businessDate ?? toBusinessDate(ref.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    const amt = nairaToKobo(ref.refundAmount ?? 0);
    refundsKobo += amt;
    if (ref.outcome === 'Cash refund' || ref.outcome === 'Transfer refund') {
      moneyCollectedKobo -= amt;
    }
    if (ref.stockReturnConfirmed && ref.stockCondition === 'Resalable' && ref.unitCostSnapshot != null) {
      knownCogsKobo = Math.max(0, knownCogsKobo - nairaToKobo(ref.unitCostSnapshot * ref.baseUnitQuantity));
    }
  }

  salesRevenueKobo = Math.max(0, salesRevenueKobo - refundsKobo);

  let operatingExpensesKobo = 0;
  let cashOperatingExpensesKobo = 0;
  let capitalOutFromExpensesKobo = 0;
  let expenseCount = 0;
  for (const exp of input.expenses) {
    if (isExcludedStatus(exp.recordStatus)) continue;
    const bDate = exp.businessDate ?? toBusinessDate(exp.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    const amt = nairaToKobo(exp.amount ?? 0);
    operatingExpensesKobo += amt;
    if (exp.fundingSource === 'goods_capital') {
      capitalOutFromExpensesKobo += amt;
    }
    if (exp.fundingSource !== 'owner_capital') {
      cashOperatingExpensesKobo += amt;
    }
    if (amt > 0) expenseCount += 1;
  }

  let restocksTotalKobo = 0;
  let restocksFromCapitalKobo = 0;
  let restocksFromProfitKobo = 0;
  let restocksFromOwnerCapitalKobo = 0;
  let restocksOnCreditKobo = 0;
  let cashRestocksOutflowKobo = 0;

  for (const pur of input.purchases) {
    if (isExcludedStatus(pur.recordStatus) || pur.status === 'Awaiting delivery') continue;
    const bDate = pur.businessDate ?? toBusinessDate(pur.purchaseDate || pur.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    const costKobo =
      pur.totalCost != null
        ? nairaToKobo(pur.totalCost)
        : pur.items.reduce(
            (sum, i) => sum + (i.receivedQuantity > 0 && i.costPerUnit != null ? nairaToKobo(i.costPerUnit * i.receivedQuantity) : 0),
            0
          );
    if (costKobo <= 0) continue;
    restocksTotalKobo += costKobo;
    if (pur.paidFrom === 'Credit / unpaid') {
      restocksOnCreditKobo += costKobo;
    } else if (pur.fundingSource === 'owner_capital') {
      restocksFromOwnerCapitalKobo += costKobo;
    } else if (pur.fundingSource === 'profit') {
      restocksFromProfitKobo += costKobo;
      if (pur.paidFrom) cashRestocksOutflowKobo += costKobo;
    } else {
      restocksFromCapitalKobo += costKobo;
      if (pur.paidFrom) cashRestocksOutflowKobo += costKobo;
    }
  }

  let capitalAddedEntriesKobo = 0;
  let cashCapitalAddedEntriesKobo = 0;
  let profitAddedKobo = 0;
  let cashProfitAddedKobo = 0;
  let capitalWithdrawnEntriesKobo = 0;
  let personalWithdrawalsKobo = 0;
  let capitalOutFromWithdrawalsKobo = 0;
  let reinvestedAllocationsKobo = 0;
  let withdrawalCount = 0;

  for (const entry of input.moneyEntries ?? []) {
    if (isExcludedStatus(entry.recordStatus)) continue;
    const bDate = entry.businessDate ?? toBusinessDate(entry.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    const amt = nairaToKobo(entry.amount ?? 0);
    if (entry.type === 'opening_capital' || entry.type === 'capital_added') {
      capitalAddedEntriesKobo += amt;
      if (entry.accountCredited !== false) {
        cashCapitalAddedEntriesKobo += amt;
      }
    } else if (entry.type === 'profit_added') {
      profitAddedKobo += amt;
      if (entry.accountCredited !== false) {
        cashProfitAddedKobo += amt;
      }
    } else if (entry.type === 'capital_withdrawn') {
      capitalWithdrawnEntriesKobo += amt;
    } else if (entry.type === 'personal_withdrawal') {
      personalWithdrawalsKobo += amt;
      if (entry.fundingSource === 'goods_capital') {
        capitalOutFromWithdrawalsKobo += amt;
      }
      if (amt > 0) withdrawalCount += 1;
    } else if (entry.type === 'reinvested_allocation') {
      reinvestedAllocationsKobo += amt;
    }
  }

  let stockLossesKobo = 0;
  for (const loss of input.stockLosses ?? []) {
    if (isExcludedStatus(loss.recordStatus)) continue;
    const bDate = loss.businessDate ?? toBusinessDate(loss.recordedAt, tz);
    if (!inRange(bDate, startDate, endDate)) continue;
    if (loss.unitCostSnapshot != null) {
      stockLossesKobo += nairaToKobo(loss.unitCostSnapshot * loss.baseUnitQuantity);
    } else if (loss.totalCost != null) {
      stockLossesKobo += nairaToKobo(loss.totalCost);
    }
  }

  const cogsComplete = missingCostLineCount === 0 && unallocatedKobo === 0;
  const grossProfitKobo = cogsComplete ? salesRevenueKobo - knownCogsKobo : null;
  const actualProfitKobo =
    grossProfitKobo !== null
      ? grossProfitKobo -
        operatingExpensesKobo -
        (input.stockLossReducesOperatingResult ? stockLossesKobo : 0)
      : null;

  const capitalAddedFromRestocksKobo = restocksFromOwnerCapitalKobo;
  const capitalAddedKobo = capitalAddedEntriesKobo + capitalAddedFromRestocksKobo;
  const capitalWithdrawnKobo =
    capitalWithdrawnEntriesKobo + capitalOutFromExpensesKobo + capitalOutFromWithdrawalsKobo;

  const netCashFlowKobo =
    moneyCollectedKobo +
    cashCapitalAddedEntriesKobo +
    cashProfitAddedKobo -
    cashOperatingExpensesKobo -
    cashRestocksOutflowKobo -
    capitalWithdrawnEntriesKobo -
    personalWithdrawalsKobo;

  return {
    period,
    label,
    startDate,
    endDate,
    salesRevenueKobo,
    grossProfitKobo,
    knownCogsKobo,
    missingCostLineCount,
    operatingExpensesKobo,
    actualProfitKobo,
    stockLossesKobo,
    capitalAddedKobo,
    capitalAddedFromRestocksKobo,
    profitAddedKobo,
    capitalWithdrawnKobo,
    capitalOutFromExpensesKobo,
    capitalOutFromWithdrawalsKobo,
    personalWithdrawalsKobo,
    reinvestedAllocationsKobo,
    restocksTotalKobo,
    restocksFromCapitalKobo,
    restocksFromProfitKobo,
    restocksFromOwnerCapitalKobo,
    restocksOnCreditKobo,
    moneyCollectedKobo,
    netCashFlowKobo,
    expenseCount,
    saleCount,
    withdrawalCount,
  };
}
