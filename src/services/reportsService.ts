import { calculateDailyBusiness } from '../calculations/dailyBusinessCalculator';
import type {
  CalculatorDateRange,
  CustomerPayment,
  DailyCalculatorResult,
  DiscrepancyResolution,
  Expense,
  ExpenseCategory,
  Kobo,
  Merchant,
  PaymentMethod,
  Product,
  Purchase,
  RefundRecord,
  Sale,
  StockLossReason,
  StockLossRecord,
  StocktakeSession,
  Supplier,
  SupplierDiscrepancy,
  UnallocatedSaleRecord,
} from '../types';
import type { AppStateSnapshot } from './dataStore';
import { getStoreState } from './dataStore';
import { formatKobo, koboToNaira, nairaToKobo, toBusinessDate } from '../utils/money';

export type ReportId =
  | 'profit_loss'
  | 'sales'
  | 'goods_sold'
  | 'goods_bought'
  | 'expenses'
  | 'cash_vs_transfer'
  | 'customer_credit'
  | 'stock_discrepancy'
  | 'supplier_delivery'
  | 'stock_and_losses';

export const REPORT_CATALOGUE: {
  id: ReportId;
  label: string;
  shortDesc: string;
}[] = [
  { id: 'profit_loss', label: 'Profit & Loss', shortDesc: 'Revenue, COGS, expenses & result' },
  { id: 'sales', label: 'Daily / Weekly Sales', shortDesc: 'By period, payment & staff' },
  { id: 'goods_sold', label: 'Goods Sold', shortDesc: 'Strict product + unit quantities' },
  { id: 'goods_bought', label: 'Goods Bought', shortDesc: 'Confirmed deliveries vs awaiting' },
  { id: 'expenses', label: 'Expenses', shortDesc: 'Operating costs by category' },
  { id: 'cash_vs_transfer', label: 'Cash vs Transfer / POS', shortDesc: 'Collected money by method' },
  { id: 'customer_credit', label: 'Customer Credit', shortDesc: 'Open balances & ageing buckets' },
  { id: 'stock_discrepancy', label: 'Stock Discrepancy', shortDesc: 'Counts, variances & reasons' },
  { id: 'supplier_delivery', label: 'Supplier Delivery', shortDesc: 'Invoiced vs delivered & claims' },
  { id: 'stock_and_losses', label: 'Stock & Losses', shortDesc: 'Valuation, low stock & damages' },
];

export type SalesGrouping = 'day' | 'week' | 'month' | 'method' | 'person';

export interface CreditAgeingRow {
  saleId: string;
  saleReference: string;
  customerLabel: string;
  businessDate: string;
  dueDate?: string;
  ageDays: number;
  ageBucket: '0–7 days' | '8–30 days' | '30+ days';
  originalAmountKobo: Kobo;
  paidAmountKobo: Kobo;
  balanceKobo: Kobo;
  paymentCount: number;
}

export interface StockValuationSummary {
  valuedProductCount: number;
  missingCostCount: number;
  totalKnownValueKobo: Kobo;
  isComplete: boolean;
  missingCostProducts: Product[];
}

export interface FullReportBundle {
  merchant: Merchant;
  calculator: DailyCalculatorResult;
  includeUnconfirmed: boolean;
  salesInRange: Sale[];
  unallocatedInRange: UnallocatedSaleRecord[];
  expensesInRange: Expense[];
  purchasesConfirmedInRange: Purchase[];
  purchasesAwaitingInRange: Purchase[];
  paymentsInRange: CustomerPayment[];
  refundsInRange: RefundRecord[];
  lossesInRange: StockLossRecord[];
  stocktakesInRange: StocktakeSession[];
  discrepancies: SupplierDiscrepancy[];
  suppliers: Supplier[];
  products: Product[];
  creditRows: CreditAgeingRow[];
  creditBuckets: Record<'0–7 days' | '8–30 days' | '30+ days', { count: number; totalKobo: Kobo }>;
  valuation: StockValuationSummary;
}

function isCancelled(status?: string): boolean {
  return status === 'Cancelled' || status === 'Reversed';
}

function isUnconfirmed(syncState?: string, recordStatus?: string): boolean {
  return (
    recordStatus === 'Draft' ||
    recordStatus === 'Pending confirmation' ||
    syncState === 'Pending sync' ||
    syncState === 'Sync failed' ||
    recordStatus === 'Pending sync' ||
    recordStatus === 'Failed sync'
  );
}

function inRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end;
}

function diffDays(laterDate: string, earlierDate: string): number {
  const [ly, lm, ld] = laterDate.split('-').map(Number);
  const [ey, em, ed] = earlierDate.split('-').map(Number);
  const t1 = Date.UTC(ly, (lm || 1) - 1, ld || 1);
  const t2 = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.max(0, Math.round((t1 - t2) / (24 * 3600 * 1000)));
}

function getWeekStart(dateStr: string, weekStartsOn: 'Monday' | 'Sunday' = 'Monday'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dow = dt.getUTCDay();
  const offset = weekStartsOn === 'Monday' ? (dow + 6) % 7 : dow;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
}

export function buildReportBundle(options?: {
  merchantId?: string;
  range?: CalculatorDateRange;
  includeUnconfirmed?: boolean;
  snapshot?: AppStateSnapshot;
}): FullReportBundle {
  const s = options?.snapshot ?? getStoreState();
  const merchant =
    s.merchants.find((m) => m.id === (options?.merchantId || s.activeMerchantId)) ?? s.merchants[0];
  const tz = merchant.timezone || 'Africa/Lagos';
  const range = options?.range ?? s.calculatorRange;
  const includeUnconfirmed = options?.includeUnconfirmed ?? false;
  const todayStr = toBusinessDate(new Date(), tz);
  const closedToday = s.closeouts.some(
    (c) => c.merchantId === merchant.id && c.businessDate === todayStr && c.status === 'Closed'
  );

  // Calculator is the single source of truth for all KPI totals & rules
  const calculator = calculateDailyBusiness({
    merchant,
    range,
    sales: s.sales,
    unallocatedSales: s.unallocatedSales,
    payments: s.customerPayments,
    purchases: s.purchases,
    expenses: s.expenses,
    refunds: s.refunds,
    stockLosses: s.stockLosses,
    includeUnconfirmed,
    closedToday,
  });

  const { startDate, endDate } = calculator.range;

  const filterConfirmed = <T extends { merchantId: string; recordStatus?: string; syncState?: string }>(
    list: T[],
    getDate: (item: T) => string
  ) =>
    list.filter((item) => {
      if (item.merchantId !== merchant.id) return false;
      if (!inRange(getDate(item), startDate, endDate)) return false;
      if (isCancelled(item.recordStatus)) return false;
      if (!includeUnconfirmed && isUnconfirmed(item.syncState, item.recordStatus)) return false;
      return true;
    });

  const salesInRange = filterConfirmed(
    s.sales,
    (x) => x.businessDate ?? toBusinessDate(x.recordedAt, tz)
  );
  const unallocatedInRange = filterConfirmed(
    s.unallocatedSales,
    (x) => x.businessDate ?? toBusinessDate(x.recordedAt, tz)
  ).filter((u) => !u.allocatedToSaleId);
  const expensesInRange = filterConfirmed(
    s.expenses,
    (x) => x.businessDate ?? toBusinessDate(x.recordedAt, tz)
  );
  const paymentsInRange = s.customerPayments.filter((p) => {
    if (p.merchantId !== merchant.id) return false;
    const d = p.businessDate ?? toBusinessDate(p.receivedAt, tz);
    if (!inRange(d, startDate, endDate)) return false;
    if (!includeUnconfirmed && isUnconfirmed(p.syncState)) return false;
    return true;
  });
  const refundsInRange = filterConfirmed(
    s.refunds,
    (x) => x.businessDate ?? toBusinessDate(x.recordedAt, tz)
  ).filter((r) => r.refundConfirmed);
  const lossesInRange = filterConfirmed(
    s.stockLosses,
    (x) => x.businessDate ?? toBusinessDate(x.recordedAt, tz)
  );

  const allPurchasesInRange = s.purchases.filter((p) => {
    if (p.merchantId !== merchant.id) return false;
    const d = p.businessDate ?? toBusinessDate(p.purchaseDate || p.recordedAt, tz);
    if (!inRange(d, startDate, endDate)) return false;
    if (isCancelled(p.recordStatus)) return false;
    return true;
  });
  const purchasesAwaitingInRange = allPurchasesInRange.filter((p) => p.status === 'Awaiting delivery');
  const purchasesConfirmedInRange = allPurchasesInRange.filter(
    (p) => p.status !== 'Awaiting delivery' && (includeUnconfirmed || !isUnconfirmed(p.syncState, p.recordStatus))
  );

  const stocktakesInRange = s.stocktakes.filter((st) => {
    if (st.merchantId !== merchant.id) return false;
    const d = toBusinessDate(st.createdAt, tz);
    return inRange(d, startDate, endDate);
  });

  const discrepancies = s.supplierDiscrepancies.filter((d) => d.merchantId === merchant.id);
  const suppliers = s.suppliers.filter((sup) => sup.merchantId === merchant.id);
  const products = s.products.filter((p) => p.merchantId === merchant.id);

  // Customer credit ageing as of calculator.range.endDate
  const paymentsBySale = new Map<string, { totalKobo: Kobo; count: number }>();
  for (const p of s.customerPayments) {
    if (p.merchantId !== merchant.id) continue;
    const pDate = p.businessDate ?? toBusinessDate(p.receivedAt, tz);
    if (pDate > endDate) continue;
    if (!includeUnconfirmed && isUnconfirmed(p.syncState)) continue;
    const prev = paymentsBySale.get(p.saleId) ?? { totalKobo: 0, count: 0 };
    paymentsBySale.set(p.saleId, {
      totalKobo: prev.totalKobo + nairaToKobo(p.amount),
      count: prev.count + 1,
    });
  }

  const creditRows: CreditAgeingRow[] = [];
  const creditBuckets: Record<'0–7 days' | '8–30 days' | '30+ days', { count: number; totalKobo: Kobo }> = {
    '0–7 days': { count: 0, totalKobo: 0 },
    '8–30 days': { count: 0, totalKobo: 0 },
    '30+ days': { count: 0, totalKobo: 0 },
  };

  for (const sale of s.sales) {
    if (sale.merchantId !== merchant.id) continue;
    const sDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
    if (sDate > endDate) continue;
    if (isCancelled(sale.recordStatus)) continue;
    if (!includeUnconfirmed && isUnconfirmed(sale.syncState, sale.recordStatus)) continue;

    const totalKobo = nairaToKobo(sale.totalAmount ?? 0);
    const paidAtSaleKobo =
      sale.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(sale.paidAmount ?? 0)
        : sale.paidAmount != null
        ? Math.min(totalKobo, nairaToKobo(sale.paidAmount))
        : totalKobo;
    const later = paymentsBySale.get(sale.id) ?? { totalKobo: 0, count: 0 };
    const balanceKobo = Math.max(0, totalKobo - paidAtSaleKobo - later.totalKobo);
    if (balanceKobo <= 0) continue;

    const ageDays = diffDays(endDate, sDate);
    const ageBucket: CreditAgeingRow['ageBucket'] =
      ageDays <= 7 ? '0–7 days' : ageDays <= 30 ? '8–30 days' : '30+ days';

    creditBuckets[ageBucket].count += 1;
    creditBuckets[ageBucket].totalKobo += balanceKobo;

    creditRows.push({
      saleId: sale.id,
      saleReference: sale.reference,
      customerLabel: (sale.customerLabel || sale.notes || 'Unnamed customer').trim(),
      businessDate: sDate,
      dueDate: sale.dueDate,
      ageDays,
      ageBucket,
      originalAmountKobo: totalKobo,
      paidAmountKobo: paidAtSaleKobo + later.totalKobo,
      balanceKobo,
      paymentCount: later.count,
    });
  }
  creditRows.sort((a, b) => b.ageDays - a.ageDays);

  // Stock valuation using currentCost where known (never treats null as 0)
  let totalKnownValueKobo = 0;
  let valuedProductCount = 0;
  const missingCostProducts: Product[] = [];
  for (const prod of products) {
    const qty = prod.expectedQuantity;
    if (qty === null || qty <= 0) continue;
    if (prod.currentCost == null) {
      missingCostProducts.push(prod);
    } else {
      valuedProductCount += 1;
      totalKnownValueKobo += nairaToKobo(qty * prod.currentCost);
    }
  }

  return {
    merchant,
    calculator,
    includeUnconfirmed,
    salesInRange,
    unallocatedInRange,
    expensesInRange,
    purchasesConfirmedInRange,
    purchasesAwaitingInRange,
    paymentsInRange,
    refundsInRange,
    lossesInRange,
    stocktakesInRange,
    discrepancies,
    suppliers,
    products,
    creditRows,
    creditBuckets,
    valuation: {
      valuedProductCount,
      missingCostCount: missingCostProducts.length,
      totalKnownValueKobo,
      isComplete: missingCostProducts.length === 0,
      missingCostProducts,
    },
  };
}

export function groupSalesForReport(
  bundle: FullReportBundle,
  groupBy: SalesGrouping
): {
  key: string;
  label: string;
  count: number;
  revenueKobo: Kobo;
  collectedKobo: Kobo;
  recordIds: string[];
}[] {
  const tz = bundle.merchant.timezone || 'Africa/Lagos';
  const weekStartDay = bundle.merchant.preferences.weekStartsOn ?? 'Monday';
  const map = new Map<
    string,
    { key: string; label: string; count: number; revenueKobo: Kobo; collectedKobo: Kobo; recordIds: string[] }
  >();

  const add = (key: string, label: string, id: string, revKobo: Kobo, colKobo: Kobo) => {
    const prev = map.get(key) ?? {
      key,
      label,
      count: 0,
      revenueKobo: 0,
      collectedKobo: 0,
      recordIds: [],
    };
    prev.count += 1;
    prev.revenueKobo += revKobo;
    prev.collectedKobo += colKobo;
    prev.recordIds.push(id);
    map.set(key, prev);
  };

  for (const s of bundle.salesInRange) {
    const bDate = s.businessDate ?? toBusinessDate(s.recordedAt, tz);
    const revKobo = nairaToKobo(s.totalAmount ?? 0);
    const colKobo =
      s.paymentMethod === 'Credit / unpaid'
        ? nairaToKobo(s.paidAmount ?? 0)
        : s.paidAmount != null
        ? Math.min(revKobo, nairaToKobo(s.paidAmount))
        : revKobo;

    const key =
      groupBy === 'day'
        ? bDate
        : groupBy === 'week'
        ? getWeekStart(bDate, weekStartDay)
        : groupBy === 'month'
        ? bDate.slice(0, 7)
        : groupBy === 'method'
        ? s.paymentMethod
        : s.recordedBy;
    const label = groupBy === 'week' ? `Week of ${key}` : key;
    add(key, label, s.id, revKobo, colKobo);
  }

  for (const u of bundle.unallocatedInRange) {
    const revKobo = nairaToKobo(u.amount);
    const key =
      groupBy === 'day'
        ? u.businessDate
        : groupBy === 'week'
        ? getWeekStart(u.businessDate, weekStartDay)
        : groupBy === 'month'
        ? u.businessDate.slice(0, 7)
        : groupBy === 'method'
        ? `${u.paymentMethod} (Unallocated)`
        : u.recordedBy;
    const label = groupBy === 'week' ? `Week of ${key}` : key;
    add(key, label, u.id, revKobo, revKobo);
  }

  return Array.from(map.values()).sort((a, b) =>
    groupBy === 'day' || groupBy === 'week' || groupBy === 'month'
      ? b.key.localeCompare(a.key)
      : b.revenueKobo - a.revenueKobo
  );
}

export function generateReportCsv(
  reportId: ReportId,
  bundle: FullReportBundle,
  options?: {
    expenseCategoryFilter?: ExpenseCategory | 'All';
    expenseMethodFilter?: Exclude<PaymentMethod, 'Credit / unpaid'> | 'All';
    supplierFilter?: string;
    discrepancyStatusFilter?: DiscrepancyResolution | 'All';
    lossReasonFilter?: StockLossReason | 'All';
  }
): { filename: string; headers: string[]; rows: (string | number)[][] } {
  const { merchant, calculator, includeUnconfirmed } = bundle;
  const slug = merchant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const rangeTag = `${calculator.range.startDate}_to_${calculator.range.endDate}`;
  const fmtNaira = (kobo: Kobo | null) => (kobo == null ? '' : koboToNaira(kobo).toFixed(2));
  const tz = merchant.timezone || 'Africa/Lagos';

  if (reportId === 'profit_loss') {
    const c = merchant.currency;
    const headers = ['id', 'business_date', 'recorded_at', 'line_item', 'amount_kobo', `amount_display (${c})`, 'status', 'notes'];
    const rows: (string | number)[][] = [
      ['pnl_gross_sales', calculator.range.startDate, new Date().toISOString(), 'Gross sales', calculator.grossSalesKobo, fmtNaira(calculator.grossSalesKobo), calculator.completeness.level, 'Confirmed sales + unallocated turnover'],
      ['pnl_discounts', calculator.range.startDate, new Date().toISOString(), 'Discounts given', -calculator.discountsKobo, fmtNaira(-calculator.discountsKobo), calculator.completeness.level, ''],
      ['pnl_refunds', calculator.range.startDate, new Date().toISOString(), 'Customer refunds', -calculator.refundsKobo, fmtNaira(-calculator.refundsKobo), calculator.completeness.level, ''],
      ['pnl_net_revenue', calculator.range.startDate, new Date().toISOString(), 'Net sales revenue', calculator.netSalesRevenueKobo, fmtNaira(calculator.netSalesRevenueKobo), calculator.completeness.level, ''],
      ['pnl_cogs', calculator.range.startDate, new Date().toISOString(), 'Cost of goods sold', calculator.cogsKobo ?? '', fmtNaira(calculator.cogsKobo), calculator.cogsKobo === null ? 'Incomplete' : 'Complete', calculator.cogsKobo === null ? `${calculator.missingCostLineCount} line(s) missing cost` : ''],
      ['pnl_gross_profit', calculator.range.startDate, new Date().toISOString(), 'Gross profit', calculator.grossProfitKobo ?? '', fmtNaira(calculator.grossProfitKobo), calculator.grossProfitKobo === null ? 'Incomplete' : 'Complete', ''],
      ['pnl_expenses', calculator.range.startDate, new Date().toISOString(), 'Recorded operating expenses', calculator.recordedExpensesKobo, fmtNaira(calculator.recordedExpensesKobo), 'Confirmed', 'Excludes stock purchases & losses'],
      ['pnl_operating_result', calculator.range.startDate, new Date().toISOString(), 'Estimated operating result', calculator.estimatedOperatingResultKobo ?? '', fmtNaira(calculator.estimatedOperatingResultKobo), calculator.completeness.level, 'Operational estimate from recorded data. Not an audited financial statement.'],
      ['pnl_stock_losses', calculator.range.startDate, new Date().toISOString(), 'Stock losses (tracked separately)', calculator.stockLossesKobo ?? '', fmtNaira(calculator.stockLossesKobo), calculator.stockLossesKobo === null ? 'Incomplete' : 'Confirmed', merchant.preferences.stockLossReducesOperatingResult ? 'Deducted in operating result per settings' : 'Shown separately per settings'],
    ];
    return { filename: `${slug}-profit-loss-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'sales' || reportId === 'cash_vs_transfer') {
    const headers = [
      'id',
      'reference',
      'business_date',
      'recorded_at',
      'payment_method',
      'amount_kobo',
      'amount_display',
      'collected_kobo',
      'collected_display',
      'recorded_by',
      'status',
    ];
    const rows: (string | number)[][] = bundle.salesInRange.map((s) => {
      const amtK = nairaToKobo(s.totalAmount ?? 0);
      const colK =
        s.paymentMethod === 'Credit / unpaid'
          ? nairaToKobo(s.paidAmount ?? 0)
          : s.paidAmount != null
          ? Math.min(amtK, nairaToKobo(s.paidAmount))
          : amtK;
      const status = isUnconfirmed(s.syncState, s.recordStatus)
        ? `${s.syncState} [Unconfirmed included]`
        : s.recordStatus || 'Confirmed';
      return [
        s.id,
        s.reference,
        s.businessDate ?? toBusinessDate(s.recordedAt, tz),
        s.recordedAt,
        s.paymentMethod,
        amtK,
        fmtNaira(amtK),
        colK,
        fmtNaira(colK),
        s.recordedBy,
        status,
      ];
    });
    for (const u of bundle.unallocatedInRange) {
      const amtK = nairaToKobo(u.amount);
      rows.push([
        u.id,
        u.reference,
        u.businessDate,
        u.recordedAt,
        `${u.paymentMethod} (Unallocated)`,
        amtK,
        fmtNaira(amtK),
        amtK,
        fmtNaira(amtK),
        u.recordedBy,
        isUnconfirmed(u.syncState, u.recordStatus) ? `${u.syncState} [Unconfirmed included]` : u.recordStatus,
      ]);
    }
    if (includeUnconfirmed) {
      for (const ex of calculator.excludedRecords.filter((e) => e.type.includes('sale'))) {
        rows.push([
          ex.id,
          ex.reference,
          calculator.range.startDate,
          '',
          ex.type,
          ex.amountKobo ?? 0,
          fmtNaira(ex.amountKobo ?? 0),
          0,
          '0.00',
          '',
          `[Excluded / ${ex.type}]`,
        ]);
      }
    }
    return { filename: `${slug}-${reportId}-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'goods_sold') {
    const headers = ['id', 'business_date', 'recorded_at', 'product', 'unit', 'quantity_sold', 'amount_kobo', 'amount_display', 'payment_methods', 'status'];
    const rows: (string | number)[][] = calculator.goodsSoldLines.map((line) => [
      `${line.productId}::${line.unit}`,
      `${calculator.range.startDate}..${calculator.range.endDate}`,
      new Date().toISOString(),
      line.productName,
      line.unit,
      line.quantity,
      line.amountKobo,
      fmtNaira(line.amountKobo),
      line.paymentMethods.join('; '),
      line.hasEstimatedLines ? 'Includes estimated lines' : 'Confirmed',
    ]);
    return { filename: `${slug}-goods-sold-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'goods_bought') {
    const headers = ['id', 'reference', 'supplier', 'business_date', 'recorded_at', 'amount_kobo', 'amount_display', 'status'];
    const rows: (string | number)[][] = bundle.purchasesConfirmedInRange.map((p) => {
      const k = p.totalCost != null ? nairaToKobo(p.totalCost) : null;
      return [
        p.id,
        p.reference,
        p.supplierName || 'Unspecified',
        p.businessDate ?? p.purchaseDate,
        p.recordedAt,
        k ?? '',
        fmtNaira(k),
        p.status,
      ];
    });
    if (includeUnconfirmed) {
      for (const ap of bundle.purchasesAwaitingInRange) {
        const k = ap.totalCost != null ? nairaToKobo(ap.totalCost) : null;
        rows.push([
          ap.id,
          ap.reference,
          ap.supplierName || 'Unspecified',
          ap.businessDate ?? ap.purchaseDate,
          ap.recordedAt,
          k ?? '',
          fmtNaira(k),
          'Awaiting delivery [Excluded]',
        ]);
      }
    }
    return { filename: `${slug}-goods-bought-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'expenses') {
    const cat = options?.expenseCategoryFilter ?? 'All';
    const method = options?.expenseMethodFilter ?? 'All';
    const list = bundle.expensesInRange.filter(
      (e) => (cat === 'All' || e.category === cat) && (method === 'All' || e.paymentMethod === method)
    );
    const headers = ['id', 'reference', 'business_date', 'recorded_at', 'category', 'description', 'payment_method', 'amount_kobo', 'amount_display', 'status'];
    const rows = list.map((e) => {
      const k = nairaToKobo(e.amount);
      return [
        e.id,
        e.reference,
        e.businessDate,
        e.recordedAt,
        e.category,
        e.description,
        e.paymentMethod,
        k,
        fmtNaira(k),
        isUnconfirmed(e.syncState, e.recordStatus) ? `${e.syncState} [Unconfirmed included]` : e.recordStatus,
      ];
    });
    return { filename: `${slug}-expenses-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'customer_credit') {
    const headers = ['id', 'reference', 'customer', 'business_date', 'recorded_at', 'age_days', 'age_bucket', 'balance_kobo', 'balance_display', 'status'];
    const rows = bundle.creditRows.map((c) => [
      c.saleId,
      c.saleReference,
      c.customerLabel,
      c.businessDate,
      c.dueDate || '',
      c.ageDays,
      c.ageBucket,
      c.balanceKobo,
      fmtNaira(c.balanceKobo),
      'Open balance',
    ]);
    return { filename: `${slug}-customer-credit-${calculator.range.endDate}.csv`, headers, rows };
  }

  if (reportId === 'stock_discrepancy') {
    const headers = ['id', 'business_date', 'recorded_at', 'session', 'product', 'expected', 'counted', 'difference', 'split_reasons', 'status'];
    const rows: (string | number)[][] = [];
    for (const st of bundle.stocktakesInRange) {
      const bDate = toBusinessDate(st.createdAt, tz);
      for (const e of st.entries) {
        if (e.discrepancy == null || e.discrepancy === 0) continue;
        rows.push([
          `${st.id}::${e.productId}`,
          bDate,
          st.completedAt || st.createdAt,
          st.title,
          e.productName,
          e.expectedQuantity ?? 'Unknown',
          e.countedQuantity ?? 'Not counted',
          e.discrepancy,
          (e.splitReasons ?? []).map((r) => `${r.reason} (${r.quantity})`).join('; '),
          st.status,
        ]);
      }
    }
    return { filename: `${slug}-stock-discrepancies-${rangeTag}.csv`, headers, rows };
  }

  if (reportId === 'supplier_delivery') {
    const supFilter = options?.supplierFilter ?? 'All';
    const discStatus = options?.discrepancyStatusFilter ?? 'All';
    const list = bundle.discrepancies.filter(
      (d) =>
        (supFilter === 'All' || d.supplierId === supFilter || d.supplierName === supFilter) &&
        (discStatus === 'All' || d.resolution === discStatus)
    );
    const headers = ['id', 'purchase_ref', 'supplier', 'business_date', 'recorded_at', 'product', 'short_qty', 'damaged_qty', 'amount_kobo', 'amount_display', 'status'];
    const rows = list.map((d) => {
      const k = d.valueNaira != null ? nairaToKobo(d.valueNaira) : null;
      return [
        d.id,
        d.purchaseReference,
        d.supplierName,
        toBusinessDate(d.recordedAt, tz),
        d.recordedAt,
        d.productName,
        d.shortQuantity,
        d.damagedQuantity,
        k ?? '',
        fmtNaira(k),
        d.resolution,
      ];
    });
    return { filename: `${slug}-supplier-deliveries-${rangeTag}.csv`, headers, rows };
  }

  // stock_and_losses
  const reasonFilter = options?.lossReasonFilter ?? 'All';
  const losses = bundle.lossesInRange.filter((l) => reasonFilter === 'All' || l.reason === reasonFilter);
  const headers = ['id', 'reference', 'business_date', 'recorded_at', 'product', 'reason', 'qty', 'unit', 'amount_kobo', 'amount_display', 'status'];
  const rows: (string | number)[][] = losses.map((l) => {
    const k = l.totalCost != null ? nairaToKobo(l.totalCost) : null;
    return [
      l.id,
      l.reference,
      l.businessDate,
      l.recordedAt,
      l.productName,
      l.reason,
      l.quantity,
      l.unit,
      k ?? '',
      fmtNaira(k),
      l.recordStatus,
    ];
  });
  return { filename: `${slug}-stock-losses-${rangeTag}.csv`, headers, rows };
}

export function triggerCsvDownload(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatMoneyDisplay(kobo: Kobo | null, currency: string): string {
  return formatKobo(kobo, currency);
}
