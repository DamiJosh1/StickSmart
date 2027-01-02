import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Info,
  Printer,
  Wallet,
} from 'lucide-react';
import {
  CHART_PALETTE,
  DualSeriesBarChart,
  HorizontalBarList,
  InteractiveDonutChart,
  MoneyFlowBarChart,
  type ComparisonBarItem,
  type DonutSlice,
} from '../../components/AnalyticsCharts';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { DateRangeSelector } from '../../components/DateRangeSelector';
import { PageHeader } from '../../components/PageHeader';
import { PlanLockCard } from '../../components/PlanLockCard';
import { RecordListModal } from '../../components/RecordListModal';
import { computeContinuousBalance } from '../../calculations/continuousBalance';
import {
  getCsvExportScopeForPlan,
  getReportAccessForPlan,
} from '../../shared/monetization';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useToast } from '../../app/ToastContext';
import { useAppStore } from '../../hooks/useAppStore';
import type { AppLanguage } from '../../i18n/language';
import {
  buildInventoryDetailRoute,
  buildInventoryEditRoute,
  buildPurchaseDetailRoute,
  buildSupplierDetailRoute,
  ROUTES,
} from '../../routes/routes';
import { setCalculatorDateRange } from '../../services/calculatorService';
import {
  buildReportBundle,
  generateReportCsv,
  groupSalesForReport,
  REPORT_CATALOGUE,
  triggerCsvDownload,
  type ReportId,
  type SalesGrouping,
} from '../../services/reportsService';
import type {
  CalculatorDateRange,
  CalculatorMetricKey,
  CalculatorPreset,
  DiscrepancyResolution,
  ExpenseCategory,
  PaymentMethod,
  StockLossReason,
} from '../../types';
import { formatDate, formatDateTime, formatRelativeDate } from '../../utils/formatters';
import { formatKobo, nairaToKobo } from '../../utils/money';
import { computeLiveShopBalance } from '../../utils/stockValuation';

const EXPENSE_CATEGORIES: (ExpenseCategory | 'All')[] = [
  'All',
  'Transportation',
  'Fuel',
  'Electricity',
  'Packaging',
  'Rent',
  'Staff-related operating costs',
  'Repairs',
  'Other',
];

const LOSS_REASONS: (StockLossReason | 'All')[] = [
  'All',
  'Damaged',
  'Expired',
  'Spoiled',
  'Missing',
  'Used internally',
];

const DISCREPANCY_STATUSES: (DiscrepancyResolution | 'All')[] = [
  'All',
  'Open',
  'Supplier will deliver later',
  'Supplier credit expected',
  'Refund expected',
  'Written off with note',
];

const TAB_LABELS: Record<ReportId, Record<AppLanguage, string>> = {
  profit_loss: { en: 'Money Flow', simple_ng: 'Profit & Loss', pidgin: 'Money Flow' },
  sales: { en: 'Sales', simple_ng: 'Sales', pidgin: 'Sales' },
  goods_sold: { en: 'Goods Sold', simple_ng: 'Items Sold', pidgin: 'Goods Sold' },
  goods_bought: { en: 'Goods Bought', simple_ng: 'Stock Bought', pidgin: 'Goods Bought' },
  expenses: { en: 'Expenses', simple_ng: 'Money Spent', pidgin: 'Money Wey Go' },
  cash_vs_transfer: { en: 'Cash & Transfer', simple_ng: 'How Dem Pay', pidgin: 'Cash & Transfer' },
  customer_credit: { en: 'Credit', simple_ng: 'People Owing', pidgin: 'Debtors' },
  stock_discrepancy: { en: 'Counts', simple_ng: 'Count Diff', pidgin: 'Count Diff' },
  supplier_delivery: { en: 'Suppliers', simple_ng: 'Supplier Check', pidgin: 'Suppliers' },
  stock_and_losses: { en: 'Stock & Losses', simple_ng: 'Stock & Loss', pidgin: 'Stock & Loss' },
};

function getAnalysisCopy(language: AppLanguage) {
  if (language === 'pidgin') {
    return {
      pageTitle: 'Business Analysis',
      pageSubtitle: 'See your money clearly with charts, where e enter, and where e go.',
      flowTitle: 'Money in vs money out',
      flowSubtitle: 'Every plus and minus wey shape your profit or loss.',
      pieTitle: 'Where every ₦100 go',
      pieSubtitle: 'Quick picture of how your sales share out.',
      whereMoneyTitle: 'Where your money dey go',
      whereMoneySubtitle: 'Clear breakdown of every expense and deduction.',
      storyTitle: 'Plain explanation of your money',
      additionLabel: 'Money added (Sales)',
      deductionLabel: 'Money removed (Deductions)',
      profitLabel: 'Profit wey remain',
      lossLabel: 'Loss for this period',
      incompleteLabel: 'Add cost to finish',
      balanceLabel: 'Live shop balance',
      ledgerTitle: 'Full breakdown numbers',
      ledgerHint: 'Tap any line to see the exact receipts inside.',
      expStoryEmpty: 'You never record any shop expense for this period yet.',
      expStoryTip: 'Buying goods for shelf and damaged stock dey separate so your numbers no go scatter.',
      showDetails: 'Show details',
      hideDetails: 'Hide details',
      noDataTitle: 'No sales or expenses yet for this period',
      noDataBody: 'Once you record a sale or expense, the bar chart and pie chart go draw themselves automatically.',
      recordSale: 'Record sale',
      recordExpense: 'Record expense',
    };
  }
  if (language === 'simple_ng') {
    return {
      pageTitle: 'Business Analysis',
      pageSubtitle: 'Clear charts showing your money in, money out, profit, and where expenses go.',
      flowTitle: 'Money in and money out',
      flowSubtitle: 'See every addition and deduction that gives your profit or loss.',
      pieTitle: 'How your money is shared',
      pieSubtitle: 'Quick pie chart of where every naira goes.',
      whereMoneyTitle: 'Where your money is going',
      whereMoneySubtitle: 'Clear view of each expense and why it reduced your balance.',
      storyTitle: 'Simple explanation of your money',
      additionLabel: 'Added (Sales)',
      deductionLabel: 'Taken out (Costs & expenses)',
      profitLabel: 'Profit left',
      lossLabel: 'Loss in this period',
      incompleteLabel: 'Add product cost',
      balanceLabel: 'Live shop balance',
      ledgerTitle: 'Detailed numbers',
      ledgerHint: 'Tap any line to open the exact records behind it.',
      expStoryEmpty: 'No shop expenses recorded in this period yet.',
      expStoryTip: 'Buying new stock and damaged goods are tracked separately so nothing is counted twice.',
      showDetails: 'See details',
      hideDetails: 'Hide details',
      noDataTitle: 'Nothing to chart in this period yet',
      noDataBody: 'Record your first sale or expense and your bar chart and pie chart will show up live.',
      recordSale: 'Record sale',
      recordExpense: 'Record expense',
    };
  }
  return {
    pageTitle: 'Analysis & Reports',
    pageSubtitle: 'Visual breakdown of sales, expenses, deductions, profit, and where your money goes.',
    flowTitle: 'Money flow: additions and deductions',
    flowSubtitle: 'How your sales move step by step into gross profit and final result.',
    pieTitle: 'Where your sales value goes',
    pieSubtitle: 'Proportional split between goods cost, expenses, losses, and profit kept.',
    whereMoneyTitle: 'Where your money is going',
    whereMoneySubtitle: 'Expenses by category with clear explanations of every deduction.',
    storyTitle: 'Plain explanation of this period',
    additionLabel: 'Additions (Sales)',
    deductionLabel: 'Deductions (Costs & expenses)',
    profitLabel: 'Profit kept',
    lossLabel: 'Operating loss',
    incompleteLabel: 'Missing cost',
    balanceLabel: 'Live shop balance',
    ledgerTitle: 'Supporting figures ledger',
    ledgerHint: 'Tap any figure to inspect the exact records behind it.',
    expStoryEmpty: 'No operating expenses were recorded in this period.',
    expStoryTip: 'Stock purchases and damaged stock are kept separate from operating expenses so your totals stay accurate.',
    showDetails: 'Details',
    hideDetails: 'Hide',
    noDataTitle: 'No activity recorded in this period yet',
    noDataBody: 'Record a sale or expense and these bar and pie charts will populate automatically.',
    recordSale: 'Record sale',
    recordExpense: 'Record expense',
  };
}

export function ReportsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const store = useAppStore();
  const { activeMerchant, calculatorRange, language } = store;
  const copy = useMemo(() => getAnalysisCopy(language), [language]);

  const urlTab = searchParams.get('tab') as ReportId | null;
  const activeTab: ReportId =
    urlTab && REPORT_CATALOGUE.some((r) => r.id === urlTab) ? urlTab : 'profit_loss';
  const includeUnconfirmed = searchParams.get('unconfirmed') === '1';

  const urlPreset = searchParams.get('preset') as CalculatorPreset | null;
  const effectiveRange: CalculatorDateRange = useMemo(() => {
    if (urlPreset) {
      return {
        preset: urlPreset,
        customStartDate: searchParams.get('start') || undefined,
        customEndDate: searchParams.get('end') || undefined,
      };
    }
    return calculatorRange;
  }, [urlPreset, searchParams, calculatorRange]);

  const [salesGroupBy, setSalesGroupBy] = useState<SalesGrouping>('day');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory | 'All'>('All');
  const [expenseMethod, setExpenseMethod] = useState<
    Exclude<PaymentMethod, 'Credit / unpaid'> | 'All'
  >('All');
  const [supplierFilter, setSupplierFilter] = useState<string>('All');
  const [discrepancyFilter, setDiscrepancyFilter] = useState<DiscrepancyResolution | 'All'>('All');
  const [lossReasonFilter, setLossReasonFilter] = useState<StockLossReason | 'All'>('All');
  const [modalMetric, setModalMetric] = useState<CalculatorMetricKey | null>(null);
  const [showCompletenessDetail, setShowCompletenessDetail] = useState(false);

  const bundle = useMemo(
    () =>
      buildReportBundle({
        merchantId: activeMerchant.id,
        range: effectiveRange,
        includeUnconfirmed,
        snapshot: store,
      }),
    [activeMerchant.id, effectiveRange, includeUnconfirmed, store]
  );

  const liveBalance = useMemo(
    () =>
      computeLiveShopBalance({
        products: store.products.filter((p) => p.merchantId === activeMerchant.id),
        sales: store.sales.filter((s) => s.merchantId === activeMerchant.id),
        customerPayments: store.customerPayments.filter((p) => p.merchantId === activeMerchant.id),
        expenses: store.expenses.filter((e) => e.merchantId === activeMerchant.id),
        refunds: store.refunds.filter((r) => r.merchantId === activeMerchant.id),
      }),
    [
      store.products,
      store.sales,
      store.customerPayments,
      store.expenses,
      store.refunds,
      activeMerchant.id,
    ]
  );

  const continuous = useMemo(
    () =>
      computeContinuousBalance({
        products: store.products.filter((p) => p.merchantId === activeMerchant.id),
        sales: store.sales.filter((s) => s.merchantId === activeMerchant.id),
        unallocatedSales: store.unallocatedSales.filter((u) => u.merchantId === activeMerchant.id),
        customerPayments: store.customerPayments.filter((p) => p.merchantId === activeMerchant.id),
        purchases: store.purchases.filter((p) => p.merchantId === activeMerchant.id),
        expenses: store.expenses.filter((e) => e.merchantId === activeMerchant.id),
        moneyEntries: store.moneyEntries.filter((m) => m.merchantId === activeMerchant.id),
        refunds: store.refunds.filter((r) => r.merchantId === activeMerchant.id),
        stockLosses: store.stockLosses.filter((l) => l.merchantId === activeMerchant.id),
        timezone: activeMerchant.timezone || 'Africa/Lagos',
        weekStartsOn: activeMerchant.preferences.weekStartsOn ?? 'Monday',
        stockLossReducesOperatingResult: Boolean(
          activeMerchant.preferences.stockLossReducesOperatingResult
        ),
      }),
    [
      store.products,
      store.sales,
      store.unallocatedSales,
      store.customerPayments,
      store.purchases,
      store.expenses,
      store.moneyEntries,
      store.refunds,
      store.stockLosses,
      activeMerchant.id,
      activeMerchant.timezone,
      activeMerchant.preferences.weekStartsOn,
      activeMerchant.preferences.stockLossReducesOperatingResult,
    ]
  );

  const reportAccess = useMemo(
    () =>
      getReportAccessForPlan({
        planId: store.entitlement.planId,
        isTrialing: store.entitlement.isTrialing,
        isPaidActive: store.entitlement.isPaidActive,
        isSuperAdmin: store.isSuperAdmin,
      }),
    [
      store.entitlement.planId,
      store.entitlement.isTrialing,
      store.entitlement.isPaidActive,
      store.isSuperAdmin,
    ]
  );

  const csvScope = useMemo(
    () =>
      getCsvExportScopeForPlan({
        planId: store.entitlement.planId,
        isTrialing: store.entitlement.isTrialing,
        isPaidActive: store.entitlement.isPaidActive,
        isSuperAdmin: store.isSuperAdmin,
      }),
    [
      store.entitlement.planId,
      store.entitlement.isTrialing,
      store.entitlement.isPaidActive,
      store.isSuperAdmin,
    ]
  );

  const isRangeTooLongForStarter = (preset: CalculatorPreset, start?: string, end?: string) => {
    if (
      preset === 'today' ||
      preset === 'yesterday' ||
      preset === 'this_week' ||
      preset === 'last_7_days'
    ) {
      return false;
    }
    if (preset === 'custom' && start && end) {
      const diffDays = (Date.parse(end) - Date.parse(start)) / (24 * 60 * 60 * 1000);
      return Number.isFinite(diffDays) && diffDays > 35;
    }
    return true;
  };

  const { calculator } = bundle;
  const c = activeMerchant.currency || 'NGN';
  const activeMeta = REPORT_CATALOGUE.find((r) => r.id === activeTab)!;

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([k, v]) => {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    });
    setSearchParams(next, { replace: true });
  };

  const handleRangeChange = (next: CalculatorDateRange) => {
    setCalculatorDateRange(next);
    updateParams({
      preset: next.preset,
      start: next.customStartDate || null,
      end: next.customEndDate || null,
    });
  };

  const handleSelectTab = (tabId: ReportId) => {
    updateParams({ tab: tabId });
  };

  const handleExportCsv = () => {
    if (csvScope === 'none') {
      showToast({
        variant: 'info',
        title: 'CSV export locked',
        description: 'Upgrade to a paid plan to download your reports as CSV.',
      });
      navigate(ROUTES.BILLING);
      return;
    }
    if (
      csvScope === 'monthly' &&
      isRangeTooLongForStarter(
        effectiveRange.preset,
        effectiveRange.customStartDate,
        effectiveRange.customEndDate
      )
    ) {
      showToast({
        variant: 'info',
        title: 'Starter plan exports up to 1 month',
        description: 'Upgrade to Growth or Business to export yearly or custom multi-month CSV files.',
      });
      navigate(ROUTES.BILLING);
      return;
    }
    const csvData = generateReportCsv(activeTab, bundle, {
      expenseCategoryFilter: expenseCategory,
      expenseMethodFilter: expenseMethod,
      supplierFilter,
      discrepancyStatusFilter: discrepancyFilter,
      lossReasonFilter,
    });
    triggerCsvDownload(csvData.filename, csvData.headers, csvData.rows);
    showToast({
      variant: 'success',
      title: 'CSV report exported',
      description: `Downloaded ${activeMeta.label} (${csvData.rows.length} row(s), ${c}).`,
    });
  };

  const salesGroupedRows = useMemo(
    () => groupSalesForReport(bundle, salesGroupBy),
    [bundle, salesGroupBy]
  );

  // All expenses in selected range grouped by category (used in both Profit & Loss and Expenses tab)
  const rangeExpenseSubtotals = useMemo(() => {
    const map = new Map<ExpenseCategory, { category: ExpenseCategory; count: number; kobo: number }>();
    for (const e of bundle.expensesInRange) {
      const prev = map.get(e.category) ?? { category: e.category, count: 0, kobo: 0 };
      prev.count += 1;
      prev.kobo += nairaToKobo(e.amount);
      map.set(e.category, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.kobo - a.kobo);
  }, [bundle.expensesInRange]);

  const filteredExpenses = useMemo(
    () =>
      bundle.expensesInRange.filter(
        (e) =>
          (expenseCategory === 'All' || e.category === expenseCategory) &&
          (expenseMethod === 'All' || e.paymentMethod === expenseMethod)
      ),
    [bundle.expensesInRange, expenseCategory, expenseMethod]
  );

  const expenseSubtotals = useMemo(() => {
    const map = new Map<ExpenseCategory, { category: ExpenseCategory; count: number; kobo: number }>();
    for (const e of filteredExpenses) {
      const prev = map.get(e.category) ?? { category: e.category, count: 0, kobo: 0 };
      prev.count += 1;
      prev.kobo += nairaToKobo(e.amount);
      map.set(e.category, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.kobo - a.kobo);
  }, [filteredExpenses]);

  const expenseByMethod = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredExpenses) {
      map.set(e.paymentMethod, (map.get(e.paymentMethod) ?? 0) + nairaToKobo(e.amount));
    }
    return Array.from(map.entries())
      .map(([method, kobo]) => ({ method, kobo }))
      .sort((a, b) => b.kobo - a.kobo);
  }, [filteredExpenses]);

  const filteredDiscrepancies = useMemo(
    () =>
      bundle.discrepancies.filter(
        (d) =>
          (supplierFilter === 'All' ||
            d.supplierId === supplierFilter ||
            d.supplierName === supplierFilter) &&
          (discrepancyFilter === 'All' || d.resolution === discrepancyFilter)
      ),
    [bundle.discrepancies, supplierFilter, discrepancyFilter]
  );

  const filteredLosses = useMemo(
    () =>
      bundle.lossesInRange.filter(
        (l) => lossReasonFilter === 'All' || l.reason === lossReasonFilter
      ),
    [bundle.lossesInRange, lossReasonFilter]
  );

  const lossByReason = useMemo(() => {
    const map = new Map<StockLossReason, { reason: StockLossReason; count: number; kobo: number }>();
    for (const l of bundle.lossesInRange) {
      const prev = map.get(l.reason) ?? { reason: l.reason, count: 0, kobo: 0 };
      prev.count += 1;
      prev.kobo += l.totalCost != null ? nairaToKobo(l.totalCost) : 0;
      map.set(l.reason, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.kobo - a.kobo || b.count - a.count);
  }, [bundle.lossesInRange]);

  const verifiedLowStock = useMemo(
    () =>
      bundle.products.filter(
        (p) =>
          p.status.confidence === 'Verified' &&
          (p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock')
      ),
    [bundle.products]
  );

  const unverifiedProducts = useMemo(
    () => bundle.products.filter((p) => p.status.confidence !== 'Verified'),
    [bundle.products]
  );

  // Money flow bars for Profit & Loss hero chart
  const moneyFlowItems = useMemo<ComparisonBarItem[]>(() => {
    const items: ComparisonBarItem[] = [
      {
        id: 'salesRevenue',
        label: language === 'pidgin' ? 'Sales In' : 'Sales In',
        value: calculator.netSalesRevenueKobo,
        color: '#147D73',
        prefix: '+',
        sublabel: 'Added',
        detail: `${calculator.supportingIds.salesRevenue.length} confirmed sale(s) after discounts and refunds.`,
      },
    ];

    const totalAdjustments = calculator.discountsKobo + calculator.refundsKobo;
    if (totalAdjustments > 0) {
      items.push({
        id: 'adjustments',
        label: 'Discounts / Refunds',
        value: totalAdjustments,
        color: '#B87419',
        prefix: '−',
        sublabel: 'Deducted',
        detail: `Discounts ${formatKobo(calculator.discountsKobo, c)} and refunds ${formatKobo(calculator.refundsKobo, c)} taken out from gross sales.`,
      });
    }

    items.push({
      id: 'cogs',
      label: language === 'simple_ng' ? 'Cost of Goods' : 'Goods Cost',
      value: calculator.cogsKobo ?? calculator.knownCogsKobo,
      color: '#17212F',
      prefix: '−',
      sublabel: calculator.cogsKobo === null ? 'Partial' : 'Deducted',
      detail:
        calculator.cogsKobo === null
          ? `Only known cost counted so far (${calculator.missingCostLineCount} sold line missing purchase cost).`
          : 'Original purchase cost of the exact items you sold.',
    });

    items.push({
      id: 'recordedExpenses',
      label: language === 'pidgin' ? 'Expenses' : 'Expenses',
      value: calculator.recordedExpensesKobo,
      color: '#C2413B',
      prefix: '−',
      sublabel: 'Deducted',
      detail:
        rangeExpenseSubtotals.length > 0
          ? `Biggest spend: ${rangeExpenseSubtotals[0].category} (${formatKobo(rangeExpenseSubtotals[0].kobo, c)}).`
          : 'Daily running costs like fuel, transport, rent, light, or packaging.',
    });

    if ((calculator.stockLossesKobo ?? 0) > 0) {
      items.push({
        id: 'stockLosses',
        label: 'Stock Loss',
        value: calculator.stockLossesKobo ?? 0,
        color: '#5E6C80',
        prefix: '−',
        sublabel: activeMerchant.preferences.stockLossReducesOperatingResult
          ? 'Deducted'
          : 'Separate',
        detail: activeMerchant.preferences.stockLossReducesOperatingResult
          ? 'Damaged, expired, spoiled, or missing stock deducted from operating result.'
          : 'Shown separately so you can see damaged or missing items without mixing with expenses.',
      });
    }

    if (calculator.estimatedOperatingResultKobo !== null) {
      const isNegative = calculator.estimatedOperatingResultKobo < 0;
      items.push({
        id: 'estimatedOperatingResult',
        label: isNegative ? 'Loss' : 'Profit Kept',
        value: calculator.estimatedOperatingResultKobo,
        color: isNegative ? '#C2413B' : '#16845B',
        prefix: isNegative ? '−' : '=',
        sublabel: isNegative ? 'Shortfall' : 'Result',
        detail: isNegative
          ? 'Your costs and expenses were higher than your sales in this period.'
          : 'Estimated amount left after subtracting goods cost and operating expenses.',
      });
    }

    return items;
  }, [calculator, rangeExpenseSubtotals, activeMerchant.preferences.stockLossReducesOperatingResult, c, language]);

  // "Where every ₦100 goes" Donut Pie Chart slices
  const salesSplitSlices = useMemo<DonutSlice[]>(() => {
    const slices: DonutSlice[] = [];
    const cogs = calculator.cogsKobo ?? calculator.knownCogsKobo;
    if (cogs > 0) {
      slices.push({
        id: 'cogs',
        label: 'Cost of goods sold',
        value: cogs,
        color: '#17212F',
        note: calculator.cogsKobo === null ? 'Known cost only (some missing)' : 'Money that replaces your stock',
      });
    }
    if (calculator.recordedExpensesKobo > 0) {
      slices.push({
        id: 'recordedExpenses',
        label: 'Operating expenses',
        value: calculator.recordedExpensesKobo,
        color: '#C2413B',
        note:
          rangeExpenseSubtotals.length > 0
            ? `Top: ${rangeExpenseSubtotals[0].category}`
            : 'Fuel, rent, light, transport',
      });
    }
    const losses = calculator.stockLossesKobo ?? 0;
    if (losses > 0) {
      slices.push({
        id: 'stockLosses',
        label: 'Stock losses',
        value: losses,
        color: '#5E6C80',
        note: 'Damaged, expired, or missing',
      });
    }
    if (calculator.estimatedOperatingResultKobo !== null && calculator.estimatedOperatingResultKobo > 0) {
      slices.push({
        id: 'estimatedOperatingResult',
        label: language === 'pidgin' ? 'Profit wey stay' : 'Profit kept',
        value: calculator.estimatedOperatingResultKobo,
        color: '#16845B',
        note: 'What stays with you after costs',
      });
    }
    return slices;
  }, [calculator, rangeExpenseSubtotals, language]);

  const expensePieSlices = useMemo<DonutSlice[]>(
    () =>
      rangeExpenseSubtotals.map((sub, i) => ({
        id: sub.category,
        label: sub.category,
        value: sub.kobo,
        color: CHART_PALETTE[i % CHART_PALETTE.length],
        note: `${sub.count} record(s)`,
      })),
    [rangeExpenseSubtotals]
  );

  const filteredExpensePieSlices = useMemo<DonutSlice[]>(
    () =>
      expenseSubtotals.map((sub, i) => ({
        id: sub.category,
        label: sub.category,
        value: sub.kobo,
        color: CHART_PALETTE[i % CHART_PALETTE.length],
        note: `${sub.count} record(s)`,
      })),
    [expenseSubtotals]
  );

  const deductedCogsKobo = calculator.cogsKobo ?? calculator.knownCogsKobo;
  const deductedLossKobo = activeMerchant.preferences.stockLossReducesOperatingResult
    ? calculator.stockLossesKobo ?? 0
    : 0;
  const totalDeductionsKobo =
    deductedCogsKobo + calculator.recordedExpensesKobo + deductedLossKobo;

  const deductionParts = [
    { label: 'Goods', value: deductedCogsKobo },
    { label: 'Expenses', value: calculator.recordedExpensesKobo },
    ...(deductedLossKobo > 0 ? [{ label: 'Loss', value: deductedLossKobo }] : []),
  ];

  const topExpense = rangeExpenseSubtotals[0] ?? null;
  const topExpensePct =
    topExpense && calculator.recordedExpensesKobo > 0
      ? Math.round((topExpense.kobo / calculator.recordedExpensesKobo) * 100)
      : 0;

  const hasAnyPeriodActivity =
    calculator.netSalesRevenueKobo > 0 ||
    calculator.recordedExpensesKobo > 0 ||
    (calculator.stockLossesKobo ?? 0) > 0;

  const completenessBadgeVariant =
    calculator.completeness.level === 'Complete'
      ? 'success'
      : calculator.completeness.level === 'Incomplete'
      ? 'danger'
      : 'warning';

  const generatedTimestamp = useMemo(() => formatDateTime(new Date().toISOString()), []);

  const topSuppliersByReceived = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of bundle.purchasesConfirmedInRange) {
      const name = p.supplierName || 'Unspecified supplier';
      map.set(name, (map.get(name) ?? 0) + (p.totalCost != null ? nairaToKobo(p.totalCost) : 0));
    }
    return Array.from(map.entries())
      .map(([name, kobo]) => ({ name, kobo }))
      .sort((a, b) => b.kobo - a.kobo);
  }, [bundle.purchasesConfirmedInRange]);

  const paymentMethodSlices = useMemo<DonutSlice[]>(() => {
    return [
      { id: 'cash', label: 'Cash collected', value: calculator.cashCollectedKobo, color: '#147D73', note: 'In your hand / drawer' },
      { id: 'transfer', label: 'Bank transfer', value: calculator.transferCollectedKobo, color: '#3267A8', note: 'Paid into bank account' },
      { id: 'pos', label: 'POS / Other', value: calculator.cardOtherCollectedKobo, color: '#17212F', note: 'Card terminal & others' },
    ].filter((s) => s.value > 0);
  }, [calculator]);

  const creditAgeingItems = useMemo<ComparisonBarItem[]>(() => {
    return [
      { id: '0–7 days', label: '0 to 7 days', value: bundle.creditBuckets['0–7 days'].totalKobo, color: '#147D73', sublabel: `${bundle.creditBuckets['0–7 days'].count} sale(s)` },
      { id: '8–30 days', label: '8 to 30 days', value: bundle.creditBuckets['8–30 days'].totalKobo, color: '#B87419', sublabel: `${bundle.creditBuckets['8–30 days'].count} sale(s)` },
      { id: '30+ days', label: 'Over 30 days', value: bundle.creditBuckets['30+ days'].totalKobo, color: '#C2413B', sublabel: `${bundle.creditBuckets['30+ days'].count} sale(s)` },
    ];
  }, [bundle.creditBuckets]);

  return (
    <div className="space-y-5">
      {/* Print-only A4 Header */}
      <div className="hidden print:block mb-5 border-b border-[#17212F] pb-3">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[#667085]">
              Sticksmartix Operational Report
            </p>
            <h1 className="text-[18px] font-bold text-[#17212F]">
              {activeMerchant.name} ({activeMeta.label})
            </h1>
            <p className="text-[12px] text-[#344054]">
              Period: {calculator.range.labelInWords} ({activeMerchant.timezone})
              {includeUnconfirmed ? ' · Includes unconfirmed records' : ' · Confirmed records only'}
            </p>
          </div>
          <div className="text-right text-[11px] text-[#667085]">
            <p>Generated: {generatedTimestamp}</p>
            <p>Data completeness: {calculator.completeness.level}</p>
          </div>
        </div>
        <p className="mt-2 text-[11px] font-medium text-[#344054]">
          Operational estimate from recorded data. Not an audited financial statement.
        </p>
      </div>

      <div className="print-hide space-y-4">
        <PageHeader
          title={copy.pageTitle}
          subtitle={copy.pageSubtitle}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportCsv}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() => window.print()}
              >
                Print A4
              </Button>
            </div>
          }
        />

        {/* Sleek single-line scrollable report rail (replaces the choked 10-box grid) */}
        <div
          role="tablist"
          aria-label="Analysis views"
          className="flex gap-1 overflow-x-auto border-b border-[var(--border)] pb-px"
        >
          {REPORT_CATALOGUE.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => handleSelectTab(item.id)}
                className={`relative shrink-0 whitespace-nowrap px-3.5 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  active
                    ? 'font-semibold text-[var(--accent)]'
                    : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {TAB_LABELS[item.id][language]}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-[2px] rounded-t-full bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Clean Toolbar: Date Range + subtle Drafts & Completeness controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <DateRangeSelector
            value={effectiveRange}
            onChange={handleRangeChange}
            timezone={activeMerchant.timezone}
            weekStartsOn={activeMerchant.preferences.weekStartsOn ?? 'Monday'}
          />

          <div className="flex flex-wrap items-center gap-4 text-[12px] text-[var(--text-secondary)]">
            <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeUnconfirmed}
                onChange={(e) =>
                  updateParams({ unconfirmed: e.target.checked ? '1' : null })
                }
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              <span>Include drafts</span>
            </label>

            <button
              type="button"
              onClick={() => setShowCompletenessDetail((v) => !v)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
            >
              <AlertCircle className="h-3.5 w-3.5 text-[var(--info)]" aria-hidden="true" />
              <span>Data: {calculator.completeness.level}</span>
              {showCompletenessDetail ? (
                <ChevronUp className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Completeness Note (quiet when collapsed) */}
        {showCompletenessDetail && (
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[12px] text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Badge variant={completenessBadgeVariant}>{calculator.completeness.level}</Badge>
              <span>
                Period: <strong className="text-[var(--text-primary)]">{calculator.range.labelInWords}</strong>
              </span>
              {includeUnconfirmed && <Badge variant="warning">Drafts included</Badge>}
            </div>
            {calculator.completeness.reasons.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4">
                {calculator.completeness.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p>All confirmed records in this period have complete quantities and product costs.</p>
            )}
          </div>
        )}
      </div>

      {/* 1. MONEY FLOW / PROFIT & LOSS (Chart-first studio view) */}
      {activeTab === 'profit_loss' && (
        <div className="space-y-5">
          {/* Quiet 4-number focal strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setModalMetric('salesRevenue')}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-4 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)] sm:text-[12px]">
                <span className="truncate">{copy.additionLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 truncate text-[17px] leading-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--text-primary)] sm:text-[22px] sm:leading-[28px]">
                {formatKobo(calculator.netSalesRevenueKobo, c)}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                {calculator.supportingIds.salesRevenue.length} sale(s) · {formatKobo(calculator.moneyCollectedKobo, c)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setModalMetric('recordedExpenses')}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-4 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)] sm:text-[12px]">
                <span className="truncate">{copy.deductionLabel}</span>
                <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 truncate text-[17px] leading-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--danger)] sm:text-[22px] sm:leading-[28px]">
                −{formatKobo(totalDeductionsKobo, c)}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-1 text-[11px] leading-[15px] text-[var(--text-tertiary)] tabular-nums">
                {deductionParts.map((part, idx) => (
                  <span key={part.label} className="whitespace-nowrap">
                    {idx > 0 ? '+ ' : ''}
                    {part.label} {formatKobo(part.value, c)}
                  </span>
                ))}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setModalMetric('estimatedOperatingResult')}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-4 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)] sm:text-[12px]">
                <span className="truncate">
                  {calculator.estimatedOperatingResultKobo !== null && calculator.estimatedOperatingResultKobo < 0
                    ? copy.lossLabel
                    : copy.profitLabel}
                </span>
              </div>
              <p
                className={`mt-1.5 truncate text-[17px] leading-[22px] font-semibold tracking-[-0.02em] tabular-nums sm:text-[22px] sm:leading-[28px] ${
                  calculator.estimatedOperatingResultKobo === null
                    ? 'text-[var(--warning)]'
                    : calculator.estimatedOperatingResultKobo < 0
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--success)]'
                }`}
              >
                {formatKobo(calculator.estimatedOperatingResultKobo, c, {
                  incompleteLabel: copy.incompleteLabel,
                })}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-tertiary)]">
                {calculator.range.labelInWords}
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate(ROUTES.MONEY)}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-4 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)] sm:text-[12px]">
                <span className="truncate">Total cash available</span>
                <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              </div>
              <p
                className={`mt-1.5 truncate text-[17px] leading-[22px] font-semibold tracking-[-0.02em] tabular-nums sm:text-[22px] sm:leading-[28px] ${
                  continuous.availableCash.totalKobo < 0
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {formatKobo(continuous.availableCash.totalKobo, c)}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                Cash {formatKobo(continuous.availableCash.cashKobo, c)} · Bank {formatKobo(continuous.availableCash.transferKobo, c)} · POS {formatKobo(continuous.availableCash.posKobo, c)}
              </p>
            </button>
          </div>

          {/* Continuous Separated Shop Balances Strip (replaces old mixed Goods - Expenses banner) */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <div className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Total worth of goods</p>
              <p className="mt-1 truncate text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatKobo(continuous.stockValuation.costValueKobo, c, { incompleteLabel: 'Add costs' })}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                Sell value: {formatKobo(continuous.stockValuation.retailValueKobo, c, { incompleteLabel: 'Not set' })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTES.MONEY)}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-3.5 cursor-pointer"
            >
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Capital remaining</p>
              <p
                className={`mt-1 truncate text-[16px] font-semibold tabular-nums ${
                  continuous.hasRecordedCapital ? 'text-[var(--text-primary)]' : 'text-[var(--accent)]'
                }`}
              >
                {continuous.hasRecordedCapital ? formatKobo(continuous.remainingCapitalKobo, c) : 'Tap to set'}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                {continuous.hasRecordedCapital
                  ? continuous.capitalIsAutoTracked
                    ? `Auto from goods · Out ${formatKobo(continuous.totalCapitalOutKobo, c)}`
                    : `In ${formatKobo(continuous.totalCapitalInKobo, c)} · Out ${formatKobo(continuous.totalCapitalOutKobo, c)}`
                  : 'Auto-tracks when you buy goods'}
              </p>
            </button>
            <div className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Total accumulated profit</p>
              <p
                className={`mt-1 truncate text-[16px] font-semibold tabular-nums ${
                  continuous.totalProfitKobo === null
                    ? 'text-[var(--warning)]'
                    : continuous.totalProfitKobo < 0
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--success)]'
                }`}
              >
                {formatKobo(continuous.totalProfitKobo, c, { incompleteLabel: 'Add costs' })}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                Retained: {formatKobo(continuous.profitRetainedKobo, c, { incompleteLabel: 'Add costs' })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTES.EXPENSES)}
              className="min-w-0 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] sm:p-3.5 cursor-pointer"
            >
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Expenses recorded</p>
              <p className="mt-1 truncate text-[16px] font-semibold tabular-nums text-[var(--danger)]">
                −{formatKobo(continuous.totalExpensesKobo, c)}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)] tabular-nums">
                {continuous.expenseCount} item(s) · Withdrawals {formatKobo(continuous.personalWithdrawalsKobo, c)}
              </p>
            </button>
          </div>

          {!hasAnyPeriodActivity ? (
            <Card className="py-10 text-center">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="text-[19px] font-semibold text-[var(--text-primary)]"
              >
                {copy.noDataTitle}
              </h2>
              <p className="mx-auto mt-1.5 max-w-[440px] text-[13px] text-[var(--text-secondary)]">
                {copy.noDataBody}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <Button variant="primary" size="sm" onClick={() => navigate(ROUTES.SALES_NEW)}>
                  {copy.recordSale}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => navigate(ROUTES.EXPENSES)}>
                  {copy.recordExpense}
                </Button>
              </div>
            </Card>
          ) : (
            <>
              {/* Hero 2-Chart Stage: Bar Flow Chart + Donut Pie Chart */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <Card className="xl:col-span-7">
                  <div className="mb-4">
                    <h2
                      style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                      className="text-[17px] leading-[23px] font-semibold text-[var(--text-primary)]"
                    >
                      {copy.flowTitle}
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      {copy.flowSubtitle}
                    </p>
                  </div>
                  <MoneyFlowBarChart
                    items={moneyFlowItems}
                    currency={c}
                    onBarClick={(id) =>
                      setModalMetric((id === 'adjustments' ? 'salesRevenue' : id) as CalculatorMetricKey)
                    }
                  />
                </Card>

                <Card className="xl:col-span-5">
                  <div className="mb-4">
                    <h2
                      style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                      className="text-[17px] leading-[23px] font-semibold text-[var(--text-primary)]"
                    >
                      {copy.pieTitle}
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      {copy.pieSubtitle}
                    </p>
                  </div>
                  <InteractiveDonutChart
                    slices={salesSplitSlices}
                    currency={c}
                    centerLabel="Total split"
                    emptyText="Add sales or expenses in this period to see the pie breakdown."
                    onSliceClick={(id) => setModalMetric(id as CalculatorMetricKey)}
                    size={184}
                  />
                </Card>
              </div>

              {/* Where Your Money Is Going: Expense Pie + Ranking Bars + Clear Written Story */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <Card className="xl:col-span-7">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2
                        style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                        className="text-[17px] leading-[23px] font-semibold text-[var(--text-primary)]"
                      >
                        {copy.whereMoneyTitle}
                      </h2>
                      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                        {copy.whereMoneySubtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectTab('expenses')}
                      className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      All expenses →
                    </button>
                  </div>

                  {rangeExpenseSubtotals.length === 0 ? (
                    <div className="rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-5 py-7 text-center">
                      <p className="text-[13px] font-medium text-[var(--text-primary)]">
                        {copy.expStoryEmpty}
                      </p>
                      <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                        {copy.expStoryTip}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
                      <InteractiveDonutChart
                        slices={expensePieSlices}
                        currency={c}
                        centerLabel="Expenses"
                        onSliceClick={(cat) => {
                          setExpenseCategory(cat as ExpenseCategory);
                          handleSelectTab('expenses');
                        }}
                        size={168}
                        layout="stacked"
                      />
                      <HorizontalBarList
                        items={rangeExpenseSubtotals.map((sub, i) => ({
                          id: sub.category,
                          label: sub.category,
                          value: sub.kobo,
                          color: CHART_PALETTE[i % CHART_PALETTE.length],
                          sublabel: `${sub.count} entry`,
                        }))}
                        currency={c}
                        onItemClick={(cat) => {
                          setExpenseCategory(cat as ExpenseCategory);
                          handleSelectTab('expenses');
                        }}
                      />
                    </div>
                  )}
                </Card>

                {/* Plain-language Money Story Panel */}
                <Card className="xl:col-span-5">
                  <h2
                    style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                    className="text-[17px] leading-[23px] font-semibold text-[var(--text-primary)]"
                  >
                    {copy.storyTitle}
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    {calculator.range.labelInWords}
                  </p>

                  <div className="mt-4 space-y-3.5 text-[13px] leading-[20px] text-[var(--text-primary)]">
                    <div className="border-b border-[var(--border-subtle)] pb-3">
                      <p className="text-[12px] font-semibold text-[var(--accent)]">
                        Money added
                      </p>
                      <p className="mt-1 text-[var(--text-secondary)]">
                        You recorded <strong className="text-[var(--text-primary)] tabular-nums">{formatKobo(calculator.netSalesRevenueKobo, c)}</strong> in sales.{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">{formatKobo(calculator.moneyCollectedKobo, c)}</strong> has actually been paid in cash, transfer, or POS
                        {calculator.outstandingCreditKobo > 0
                          ? `, while ${formatKobo(calculator.outstandingCreditKobo, c)} is still waiting on customer credit.`
                          : '.'}
                      </p>
                    </div>

                    <div className="border-b border-[var(--border-subtle)] pb-3">
                      <p className="text-[12px] font-semibold text-[var(--danger)]">
                        Deductions &amp; where money went
                      </p>
                      <p className="mt-1 text-[var(--text-secondary)]">
                        {calculator.cogsKobo !== null ? (
                          <>
                            <strong className="text-[var(--text-primary)] tabular-nums">{formatKobo(calculator.cogsKobo, c)}</strong> goes back into replacing the goods you sold.{' '}
                          </>
                        ) : (
                          <>Some sold items do not have a purchase cost saved yet, so goods cost is partial. </>
                        )}
                        {topExpense ? (
                          <>
                            Daily expenses took <strong className="text-[var(--text-primary)] tabular-nums">{formatKobo(calculator.recordedExpensesKobo, c)}</strong>. The biggest drain is{' '}
                            <strong className="text-[var(--text-primary)]">{topExpense.category}</strong> ({formatKobo(topExpense.kobo, c)}, {topExpensePct}% of expenses).
                          </>
                        ) : (
                          <>No daily running expenses were deducted in this period.</>
                        )}
                      </p>
                    </div>

                    <div className="border-b border-[var(--border-subtle)] pb-3">
                      <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Profit, loss &amp; balance left
                      </p>
                      <p className="mt-1 text-[var(--text-secondary)]">
                        {calculator.estimatedOperatingResultKobo === null ? (
                          <>Add missing product costs to see your exact profit or loss.</>
                        ) : calculator.estimatedOperatingResultKobo < 0 ? (
                          <>
                            You are down by <strong className="text-[var(--danger)] tabular-nums">{formatKobo(Math.abs(calculator.estimatedOperatingResultKobo), c)}</strong> for this period because your costs and expenses were higher than sales.
                          </>
                        ) : (
                          <>
                            After removing goods cost and expenses, your estimated profit is{' '}
                            <strong className="text-[var(--success)] tabular-nums">{formatKobo(calculator.estimatedOperatingResultKobo, c)}</strong>.
                          </>
                        )}{' '}
                        Across all recorded history, your available cash is{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">
                          {formatKobo(continuous.availableCash.totalKobo, c)}
                        </strong>{' '}
                        (separate from goods on shelf worth{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">
                          {formatKobo(continuous.stockValuation.costValueKobo, c, { incompleteLabel: 'not set' })}
                        </strong>{' '}
                        at cost and{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">
                          {continuous.hasRecordedCapital ? formatKobo(continuous.remainingCapitalKobo, c) : 'not set'}
                        </strong>{' '}
                        capital).
                      </p>
                    </div>

                    <p className="text-[12px] text-[var(--text-tertiary)]">
                      {copy.expStoryTip}
                    </p>
                  </div>
                </Card>
              </div>
            </>
          )}

          {calculator.lossExplanation && (
            <div className="rounded-[10px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--text-primary)]">
              {calculator.lossExplanation}
            </div>
          )}

          {/* Clean compact ledger summary */}
          <PlanLockCard
            locked={reportAccess === 'free_preview'}
            requiredPlanLabel="Starter or higher"
            title="Full profit & loss breakdown is locked"
            description="Free users can view the basic snapshot above. Upgrade to unlock your complete cost, gross profit, and operating expense breakdown."
            ctaLabel="Unlock reports"
          >
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {copy.ledgerTitle}
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">{copy.ledgerHint}</p>
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <button
                type="button"
                onClick={() => setModalMetric('salesRevenue')}
                className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-[var(--app-bg)] px-2 rounded-[6px] sm:items-center cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">Net sales revenue</span>
                  <span className="block text-[12px] text-[var(--text-tertiary)] sm:ml-2 sm:inline">
                    Discounts −{formatKobo(calculator.discountsKobo, c)} · Refunds −{formatKobo(calculator.refundsKobo, c)}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--accent)]">
                  {formatKobo(calculator.netSalesRevenueKobo, c)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalMetric('cogs')}
                className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-[var(--app-bg)] px-2 rounded-[6px] sm:items-center cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">Cost of goods sold</span>
                  <span className="block text-[12px] text-[var(--text-tertiary)] sm:ml-2 sm:inline">
                    {calculator.cogsKobo === null
                      ? `${calculator.missingCostLineCount} line(s) missing cost`
                      : 'Purchase cost of items sold'}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(calculator.cogsKobo, c, { incompleteLabel: 'Incomplete' })}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalMetric('grossProfit')}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-[var(--app-bg)] px-2 rounded-[6px] cursor-pointer"
              >
                <span className="font-semibold text-[var(--text-primary)]">Gross profit</span>
                <span className="shrink-0 font-bold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(calculator.grossProfitKobo, c, { incompleteLabel: 'Incomplete' })}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalMetric('recordedExpenses')}
                className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-[var(--app-bg)] px-2 rounded-[6px] sm:items-center cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">Operating expenses</span>
                  <span className="block text-[12px] text-[var(--text-tertiary)] sm:ml-2 sm:inline">
                    Excludes stock purchases and stock losses
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--danger)]">
                  −{formatKobo(calculator.recordedExpensesKobo, c)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalMetric('stockLosses')}
                className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-[var(--app-bg)] px-2 rounded-[6px] sm:items-center cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">Stock losses</span>
                  <span className="block text-[12px] text-[var(--text-tertiary)] sm:ml-2 sm:inline">
                    {calculator.stockLossCount} record(s) ·{' '}
                    {activeMerchant.preferences.stockLossReducesOperatingResult
                      ? 'Deducted from result'
                      : 'Tracked separately'}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text-secondary)]">
                  {formatKobo(calculator.stockLossesKobo, c, { incompleteLabel: 'Incomplete' })}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModalMetric('estimatedOperatingResult')}
                className="flex w-full items-center justify-between gap-3 bg-[var(--accent-pale)]/55 px-3 py-3.5 rounded-[8px] text-left cursor-pointer"
              >
                <span className="min-w-0 text-[14px] font-bold text-[var(--text-primary)]">
                  Estimated operating result
                </span>
                <span
                  className={`shrink-0 text-[16px] font-bold tabular-nums sm:text-[17px] ${
                    calculator.estimatedOperatingResultKobo !== null && calculator.estimatedOperatingResultKobo < 0
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--accent)]'
                  }`}
                >
                  {formatKobo(calculator.estimatedOperatingResultKobo, c, {
                    incompleteLabel: 'Incomplete',
                  })}
                </span>
              </button>
            </div>
          </Card>
          </PlanLockCard>

          {/* Deep Yearly & Money Allocation Breakdown (80% Starter vs 100% Growth/Business) */}
          <PlanLockCard
            locked={reportAccess !== 'full_100'}
            requiredPlanLabel={reportAccess === 'free_preview' ? 'Paid plan required' : 'Growth / Business'}
            title={
              reportAccess === 'free_preview'
                ? 'Pay to unlock full shop reports & CSV downloads'
                : 'Unlock the final 20% of deep money reports'
            }
            description={
              reportAccess === 'free_preview'
                ? 'Your free trial ended. Upgrade to see full profit breakdowns, money split, and monthly downloads.'
                : 'Starter shows 80% of your reports. Upgrade to Growth or Business for full profit-vs-cash audits, expenses by funding bucket, and unlimited yearly CSV exports.'
            }
            ctaLabel={reportAccess === 'free_preview' ? 'Choose a plan' : 'Upgrade to Growth'}
          >
            <Card>
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Deep Money Allocation &amp; Funding Bucket Audit
              </h3>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Full separation of sales money, capital, personal withdrawals, and profit-funded spend.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Capital back from sales</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatKobo(continuous.knownCogsKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Expenses from capital</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--danger)]">
                    −{formatKobo(continuous.capitalOutFromExpensesKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">New goods (owner money)</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-emerald-700">
                    +{formatKobo(continuous.capitalAddedFromRestocksKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Expenses from profit</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatKobo(continuous.expensesFromProfitKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Restocks from profit</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatKobo(continuous.restocksFromProfitKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Personal (from profit)</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-amber-700">
                    {formatKobo(continuous.personalWithdrawalsFromProfitKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Personal (from capital)</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--danger)]">
                    −{formatKobo(continuous.personalWithdrawalsFromCapitalKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Gifts / extra → Profit</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-emerald-700">
                    +{formatKobo(continuous.profitAddedKobo, c)}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Profit bucket left</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--success)]">
                    {formatKobo(continuous.profitRetainedKobo, c, { incompleteLabel: 'Add costs' })}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">Capital withdrawn total</p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--danger)]">
                    −{formatKobo(continuous.totalCapitalOutKobo, c)}
                  </p>
                </div>
              </div>

              {(() => {
                const activity = store.moneyEntries
                  .filter(
                    (e) =>
                      e.merchantId === activeMerchant.id &&
                      e.recordStatus !== 'Reversed' &&
                      e.recordStatus !== 'Cancelled' &&
                      !e.reversalOf &&
                      (e.type === 'personal_withdrawal' ||
                        e.type === 'capital_withdrawn' ||
                        e.type === 'profit_added' ||
                        e.type === 'capital_added')
                  )
                  .slice(0, 6);
                if (activity.length === 0) return null;
                return (
                  <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                        What you spent or received (Personal &amp; Gifts)
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.MONEY)}
                        className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        Manage / add →
                      </button>
                    </div>
                    <ul className="divide-y divide-[var(--border-subtle)] text-[12px]">
                      {activity.map((item) => {
                        const isIn = item.type === 'capital_added' || item.type === 'profit_added';
                        const bucketLabel =
                          item.type === 'profit_added'
                            ? 'Added to Profit'
                            : item.type === 'capital_added'
                            ? 'Added to Capital'
                            : item.fundingSource === 'goods_capital' || item.type === 'capital_withdrawn'
                            ? 'From Capital'
                            : 'From Profit';
                        return (
                          <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[var(--text-primary)]">
                                {item.reason}
                              </p>
                              <p className="text-[11px] text-[var(--text-tertiary)]">
                                {item.businessDate} · {bucketLabel}
                                {item.counterparty ? ` · ${item.counterparty}` : ''}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 font-semibold tabular-nums ${
                                isIn ? 'text-emerald-700' : 'text-[var(--danger)]'
                              }`}
                            >
                              {isIn ? '+' : '−'}
                              {formatKobo(Math.round(Math.abs(item.amount) * 100), c)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()}
            </Card>
          </PlanLockCard>

          {calculator.missingCostProductIds.length > 0 && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Products missing purchase cost
                  </h3>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Add purchase cost to complete your profit and loss chart.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {bundle.products
                    .filter((p) => calculator.missingCostProductIds.includes(p.id))
                    .map((p) => (
                      <Button
                        key={p.id}
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(buildInventoryEditRoute(p.id))}
                      >
                        Add cost: {p.name}
                      </Button>
                    ))}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 2. SALES (Bar Chart + Pie Chart + Table) */}
      {activeTab === 'sales' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Net sales revenue</p>
              <button
                type="button"
                onClick={() => setModalMetric('salesRevenue')}
                className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
              >
                {formatKobo(calculator.netSalesRevenueKobo, c)}
              </button>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Money collected</p>
              <button
                type="button"
                onClick={() => setModalMetric('moneyCollected')}
                className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
              >
                {formatKobo(calculator.moneyCollectedKobo, c)}
              </button>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Sales records</p>
              <p className="mt-1 text-[22px] font-semibold tabular-nums">
                {bundle.salesInRange.length + bundle.unallocatedInRange.length}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2
                  style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                  className="text-[17px] font-semibold text-[var(--text-primary)]"
                >
                  Sales vs collected money
                </h2>
                <div className="flex flex-wrap gap-1 rounded-[8px] bg-[var(--surface-muted)] p-0.5 print-hide">
                  {(
                    [
                      ['day', 'Day'],
                      ['week', 'Week'],
                      ['month', 'Month'],
                      ['method', 'Method'],
                      ['person', 'Staff'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSalesGroupBy(key)}
                      className={`rounded-[6px] px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                        salesGroupBy === key
                          ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(23,33,47,0.06)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <DualSeriesBarChart
                buckets={salesGroupedRows.map((row) => ({
                  id: row.key,
                  label: row.label,
                  primary: row.revenueKobo,
                  secondary: row.collectedKobo,
                }))}
                currency={c}
                primaryLabel="Sales revenue"
                secondaryLabel="Collected"
                emptyText={`No sales recorded in ${calculator.range.labelInWords}.`}
              />
            </Card>

            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Share by {salesGroupBy === 'method' ? 'payment method' : salesGroupBy === 'person' ? 'staff member' : salesGroupBy}
              </h2>
              <InteractiveDonutChart
                slices={salesGroupedRows.slice(0, 6).map((r, i) => ({
                  id: r.key,
                  label: r.label,
                  value: r.revenueKobo,
                  color: CHART_PALETTE[i % CHART_PALETTE.length],
                  note: `${r.count} sale(s)`,
                }))}
                currency={c}
                centerLabel="Total sales"
                size={176}
              />
            </Card>
          </div>

          {salesGroupedRows.length > 0 && (
            <Card>
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Group</th>
                      <th className="px-3 py-2.5 text-right font-medium">Count</th>
                      <th className="px-3 py-2.5 text-right font-medium">Sales revenue</th>
                      <th className="px-3 py-2.5 text-right font-medium">Collected</th>
                      <th className="px-3 py-2.5 text-right font-medium print-hide">Records</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {salesGroupedRows.map((row) => (
                      <tr key={row.key} className="hover:bg-[var(--app-bg)]">
                        <td className="px-3 py-2.5 font-medium">{row.label}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{row.count}</td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatKobo(row.revenueKobo, c)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatKobo(row.collectedKobo, c)}
                        </td>
                        <td className="px-3 py-2.5 text-right print-hide">
                          <button
                            type="button"
                            onClick={() => setModalMetric('salesRevenue')}
                            className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 3. GOODS SOLD (Horizontal Bar Chart + Strict Separate Units Table) */}
      {activeTab === 'goods_sold' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-7">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2
                    style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                    className="text-[17px] font-semibold text-[var(--text-primary)]"
                  >
                    Top goods sold by value
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    Unlike units (cartons vs pieces) are always kept separate.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setModalMetric('goodsSold')}>
                  Source sales
                </Button>
              </div>
              <HorizontalBarList
                items={[...calculator.goodsSoldLines]
                  .sort((a, b) => b.amountKobo - a.amountKobo)
                  .slice(0, 8)
                  .map((line, i) => ({
                    id: line.productId,
                    label: line.productName,
                    value: line.amountKobo,
                    color: CHART_PALETTE[i % CHART_PALETTE.length],
                    sublabel: `${line.quantity} ${line.unit}`,
                  }))}
                currency={c}
                emptyText={`No itemized product sales recorded in ${calculator.range.labelInWords}.`}
                onItemClick={(id) => navigate(buildInventoryDetailRoute(id))}
              />
            </Card>

            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Revenue share by product
              </h2>
              <InteractiveDonutChart
                slices={[...calculator.goodsSoldLines]
                  .sort((a, b) => b.amountKobo - a.amountKobo)
                  .slice(0, 6)
                  .map((line, i) => ({
                    id: `${line.productId}::${line.unit}`,
                    label: `${line.productName} (${line.unit})`,
                    value: line.amountKobo,
                    color: CHART_PALETTE[i % CHART_PALETTE.length],
                    note: `${line.quantity} ${line.unit}`,
                  }))}
                currency={c}
                centerLabel="Goods sold"
                size={176}
              />
            </Card>
          </div>

          {calculator.goodsSoldLines.length > 0 && (
            <Card>
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Product</th>
                      <th className="px-3 py-2.5 text-right font-medium">Quantity &amp; unit</th>
                      <th className="px-3 py-2.5 text-right font-medium">Recorded value</th>
                      <th className="px-3 py-2.5 font-medium">Payment methods</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {calculator.goodsSoldLines.map((line) => (
                      <tr key={`${line.productId}::${line.unit}`}>
                        <td className="px-3 py-2.5 font-medium">
                          <Link
                            to={buildInventoryDetailRoute(line.productId)}
                            className="hover:text-[var(--accent)] hover:underline"
                          >
                            {line.productName}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {line.quantity} {line.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatKobo(line.amountKobo, c)}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                          {line.paymentMethods.join(', ')}
                        </td>
                        <td className="px-3 py-2.5">
                          {line.hasEstimatedLines ? (
                            <Badge variant="warning">Estimated qty</Badge>
                          ) : (
                            <Badge variant="success">Confirmed</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 4. GOODS BOUGHT */}
      {activeTab === 'goods_bought' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Confirmed vs awaiting
              </h2>
              <InteractiveDonutChart
                slices={[
                  {
                    id: 'received',
                    label: 'Confirmed received',
                    value: bundle.purchasesConfirmedInRange.length,
                    color: '#147D73',
                    note: formatKobo(calculator.goodsBoughtConfirmedKobo, c),
                  },
                  {
                    id: 'awaiting',
                    label: 'Awaiting delivery',
                    value: bundle.purchasesAwaitingInRange.length,
                    color: '#B87419',
                    note: 'Excluded until delivered',
                  },
                ]}
                currency={c}
                unit="count"
                centerLabel="Deliveries"
                size={172}
              />
            </Card>

            <Card className="xl:col-span-7">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Stock received by supplier
              </h2>
              <HorizontalBarList
                items={topSuppliersByReceived.map((s, i) => ({
                  id: s.name,
                  label: s.name,
                  value: s.kobo,
                  color: CHART_PALETTE[i % CHART_PALETTE.length],
                }))}
                currency={c}
                emptyText={`No confirmed stock deliveries in ${calculator.range.labelInWords}.`}
              />
            </Card>
          </div>

          {bundle.purchasesConfirmedInRange.length > 0 && (
            <Card>
              <h3 className="mb-3 text-[15px] font-semibold text-[var(--text-primary)]">
                Confirmed received deliveries
              </h3>
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Reference</th>
                      <th className="px-3 py-2.5 font-medium">Supplier</th>
                      <th className="px-3 py-2.5 font-medium">Date</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">Confirmed cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {bundle.purchasesConfirmedInRange.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2.5 font-medium">
                          <Link
                            to={buildPurchaseDetailRoute(p.id)}
                            className="text-[var(--accent)] hover:underline"
                          >
                            {p.reference}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">{p.supplierName || 'Unspecified'}</td>
                        <td className="px-3 py-2.5">{formatDate(p.purchaseDate)}</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={p.status === 'Received' ? 'success' : 'warning'}>
                            {p.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {p.totalCost != null
                            ? formatKobo(nairaToKobo(p.totalCost), c)
                            : 'Cost unknown'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {bundle.purchasesAwaitingInRange.length > 0 && (
            <Card>
              <h3 className="mb-1 text-[15px] font-semibold text-[var(--text-primary)]">
                Invoices awaiting delivery (kept separate)
              </h3>
              <p className="mb-3 text-[12px] text-[var(--text-secondary)]">
                Uploaded invoices do not enter stock or goods bought until delivery is confirmed.
              </p>
              <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
                {bundle.purchasesAwaitingInRange.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]"
                  >
                    <div>
                      <span className="font-semibold">{p.reference}</span> ·{' '}
                      <span>{p.supplierName || 'Supplier'}</span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(buildPurchaseDetailRoute(p.id))}
                    >
                      Confirm delivery
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 5. OPERATING EXPENSES (Dedicated Pie + Bar Charts + Where Money Went Story) */}
      {activeTab === 'expenses' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="text-[19px] font-semibold text-[var(--text-primary)]"
              >
                {copy.whereMoneyTitle}
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Total deducted in {calculator.range.labelInWords}:{' '}
                <strong className="text-[var(--danger)] tabular-nums">
                  {formatKobo(calculator.recordedExpensesKobo, c)}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap gap-2 print-hide">
              <select
                aria-label="Filter expense category"
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory | 'All')}
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px]"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All categories' : cat}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter expense payment method"
                value={expenseMethod}
                onChange={(e) =>
                  setExpenseMethod(
                    e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'> | 'All'
                  )
                }
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px]"
              >
                <option value="All">All payment methods</option>
                <option value="Cash">Cash</option>
                <option value="Transfer">Transfer</option>
                <option value="POS">POS</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <h3 className="mb-4 text-[15px] font-semibold text-[var(--text-primary)]">
                Expense share (pie chart)
              </h3>
              <InteractiveDonutChart
                slices={filteredExpensePieSlices}
                currency={c}
                centerLabel="Total spent"
                emptyText={copy.expStoryEmpty}
                size={184}
              />
            </Card>

            <Card className="xl:col-span-7">
              <h3 className="mb-4 text-[15px] font-semibold text-[var(--text-primary)]">
                Biggest spending categories (bar chart)
              </h3>
              <HorizontalBarList
                items={expenseSubtotals.map((sub, i) => ({
                  id: sub.category,
                  label: sub.category,
                  value: sub.kobo,
                  color: CHART_PALETTE[i % CHART_PALETTE.length],
                  sublabel: `${sub.count} record(s)`,
                }))}
                currency={c}
                emptyText={copy.expStoryEmpty}
                onItemClick={(cat) => setExpenseCategory(cat as ExpenseCategory)}
              />

              <div className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-[13px] leading-[20px] text-[var(--text-secondary)]">
                {expenseSubtotals.length > 0 ? (
                  <p>
                    <strong className="text-[var(--text-primary)]">Explanation: </strong>
                    Most of your spending went into{' '}
                    <strong className="text-[var(--text-primary)]">{expenseSubtotals[0].category}</strong>{' '}
                    ({formatKobo(expenseSubtotals[0].kobo, c)} across {expenseSubtotals[0].count} record(s)).
                    {expenseByMethod.length > 0 && (
                      <>
                        {' '}Most expenses were paid via{' '}
                        <strong className="text-[var(--text-primary)]">{expenseByMethod[0].method}</strong>{' '}
                        ({formatKobo(expenseByMethod[0].kobo, c)}).
                      </>
                    )}{' '}
                    Every recorded expense automatically deducts from your live balance above so you always know what is left. {copy.expStoryTip}
                  </p>
                ) : (
                  <p>{copy.expStoryTip}</p>
                )}
              </div>
            </Card>
          </div>

          <Card>
            {filteredExpenses.length === 0 ? (
              <p className="py-5 text-[13px] text-[var(--text-secondary)]">
                No operating expenses match the selected filters in {calculator.range.labelInWords}.
              </p>
            ) : (
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Ref</th>
                      <th className="px-3 py-2.5 font-medium">Date</th>
                      <th className="px-3 py-2.5 font-medium">Category</th>
                      <th className="px-3 py-2.5 font-medium">Description</th>
                      <th className="px-3 py-2.5 font-medium">Paid via</th>
                      <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredExpenses.map((e) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2.5 font-medium">{e.reference}</td>
                        <td className="px-3 py-2.5">{e.businessDate}</td>
                        <td className="px-3 py-2.5">{e.category}</td>
                        <td className="px-3 py-2.5">{e.description}</td>
                        <td className="px-3 py-2.5">{e.paymentMethod}</td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatKobo(nairaToKobo(e.amount), c)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 6. CASH VS TRANSFER / POS */}
      {activeTab === 'cash_vs_transfer' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Collected payment mix
              </h2>
              <InteractiveDonutChart
                slices={paymentMethodSlices}
                currency={c}
                centerLabel="Collected"
                onSliceClick={() => setModalMetric('moneyCollected')}
                size={180}
              />
            </Card>

            <Card className="xl:col-span-7">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Collected vs refunds vs unpaid credit
              </h2>
              <MoneyFlowBarChart
                currency={c}
                items={[
                  { id: 'cash', label: 'Cash', value: calculator.cashCollectedKobo, color: '#147D73', prefix: '+', detail: 'Actual cash paid directly into your shop drawer.' },
                  { id: 'transfer', label: 'Transfer', value: calculator.transferCollectedKobo, color: '#3267A8', prefix: '+', detail: 'Money received via bank transfer.' },
                  { id: 'pos', label: 'POS / Other', value: calculator.cardOtherCollectedKobo, color: '#17212F', prefix: '+', detail: 'Payments received via POS terminal or other channel.' },
                  { id: 'refunds', label: 'Refunds', value: calculator.refundPayoutsCashKobo + calculator.refundPayoutsNonCashKobo, color: '#C2413B', prefix: '−', detail: 'Money paid back to customers for returned goods.' },
                  { id: 'credit', label: 'Still Owed', value: calculator.outstandingCreditKobo, color: '#B87419', detail: 'Credit sales not yet paid back. Kept separate until collected.' },
                ]}
              />
              <p className="mt-3 text-[12px] text-[var(--text-secondary)]">
                Credit sales stay separate from collected cash until customers actually pay. Earlier credit repayments collected in this period:{' '}
                <strong className="text-[var(--text-primary)] tabular-nums">
                  {formatKobo(calculator.repaymentsOnEarlierSalesKobo, c)}
                </strong>.
              </p>
            </Card>

            <Card className="xl:col-span-12">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2
                    style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                    className="text-[17px] font-semibold text-[var(--text-primary)]"
                  >
                    Shop Money Split (Balances)
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    See where every Naira came from and went across your cash drawer, bank transfer / POS, profit balance, and business capital.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* 1. Cash in hand (Drawer) */}
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Cash in hand (Drawer)
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Cash collected minus cash refunds, expenses, and cash restocks
                      </p>
                    </div>
                    <p
                      className={`text-[18px] font-semibold tabular-nums ${
                        calculator.netCashInHandKobo >= 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                      }`}
                    >
                      {formatKobo(calculator.netCashInHandKobo, c)}
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Collected</span>
                      <p className="font-semibold tabular-nums text-emerald-700">
                        +{formatKobo(calculator.cashCollectedKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Refunds</span>
                      <p className="font-semibold tabular-nums text-[var(--danger)]">
                        −{formatKobo(calculator.refundPayoutsCashKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Expenses</span>
                      <p className="font-semibold tabular-nums text-amber-700">
                        −{formatKobo(calculator.cashExpensesKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Restocks</span>
                      <p className="font-semibold tabular-nums text-[var(--accent)]">
                        −{formatKobo(calculator.cashRestocksKobo, c)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 2. Bank Transfer / POS balance */}
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Bank Transfer / POS balance
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Transfer and POS collected minus non-cash refunds, expenses, and restocks
                      </p>
                    </div>
                    <p
                      className={`text-[18px] font-semibold tabular-nums ${
                        calculator.netDigitalBalanceKobo >= 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                      }`}
                    >
                      {formatKobo(calculator.netDigitalBalanceKobo, c)}
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Transfer + POS</span>
                      <p className="font-semibold tabular-nums text-emerald-700">
                        +{formatKobo(calculator.transferCollectedKobo + calculator.cardOtherCollectedKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Refunds</span>
                      <p className="font-semibold tabular-nums text-[var(--danger)]">
                        −{formatKobo(calculator.refundPayoutsNonCashKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Expenses</span>
                      <p className="font-semibold tabular-nums text-amber-700">
                        −{formatKobo(calculator.nonCashExpensesKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Restocks</span>
                      <p className="font-semibold tabular-nums text-[var(--accent)]">
                        −{formatKobo(calculator.nonCashRestocksKobo, c)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 3. Profit balance left */}
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Profit balance left
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Profit kept minus restocks paid from profit
                      </p>
                    </div>
                    <p
                      className={`text-[18px] font-semibold tabular-nums ${
                        calculator.remainingProfitBalanceKobo === null
                          ? 'text-[var(--text-secondary)]'
                          : calculator.remainingProfitBalanceKobo >= 0
                          ? 'text-emerald-700'
                          : 'text-[var(--danger)]'
                      }`}
                    >
                      {calculator.remainingProfitBalanceKobo !== null
                        ? formatKobo(calculator.remainingProfitBalanceKobo, c)
                        : 'Set cost prices'}
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Operating profit</span>
                      <p className="font-semibold tabular-nums text-[var(--text-primary)]">
                        {calculator.estimatedOperatingResultKobo !== null
                          ? formatKobo(calculator.estimatedOperatingResultKobo, c)
                          : 'Incomplete'}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Restocks from profit</span>
                      <p className="font-semibold tabular-nums text-amber-700">
                        −{formatKobo(calculator.profitRestocksKobo, c)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4. Goods capital & new money */}
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Goods capital &amp; new money
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        How restocks were funded from sales capital, personal top-ups, or credit
                      </p>
                    </div>
                    <p className="text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatKobo(calculator.goodsCapitalRestocksKobo, c)}
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Goods capital</span>
                      <p className="font-semibold tabular-nums text-[var(--accent)]">
                        {formatKobo(calculator.goodsCapitalRestocksKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">New capital</span>
                      <p className="font-semibold tabular-nums text-emerald-700">
                        +{formatKobo(calculator.ownerCapitalAddedKobo, c)}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
                      <span className="text-[var(--text-secondary)]">Supplier credit</span>
                      <p className="font-semibold tabular-nums text-amber-700">
                        {formatKobo(calculator.supplierCreditRestocksKobo, c)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {bundle.purchasesConfirmedInRange.some((p) => !p.paidFrom || !p.fundingSource) && (
                <p className="mt-3 text-[12px] text-[var(--text-secondary)]">
                  Note: Some earlier restocks do not have both payment channel and money bucket selected yet. Earlier restocks without a bucket count under{' '}
                  <strong className="text-[var(--text-primary)]">Goods capital</strong> by default (unless unpaid supplier credit).
                </p>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* 7. CUSTOMER CREDIT & AGEING */}
      {activeTab === 'customer_credit' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Credit age split
              </h2>
              <InteractiveDonutChart
                slices={creditAgeingItems.map((b) => ({
                  id: b.id,
                  label: b.label,
                  value: b.value,
                  color: b.color,
                  note: b.sublabel,
                }))}
                currency={c}
                centerLabel="Open credit"
                emptyText="No unpaid customer credit balances right now."
                size={176}
              />
            </Card>

            <Card className="xl:col-span-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2
                  style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                  className="text-[17px] font-semibold text-[var(--text-primary)]"
                >
                  How long balances have been unpaid
                </h2>
                <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.CUSTOMER_CREDIT)}>
                  Record repayment
                </Button>
              </div>
              <HorizontalBarList
                items={creditAgeingItems}
                currency={c}
                emptyText={`No unpaid customer credit balances as of ${calculator.range.endDate}.`}
              />
            </Card>
          </div>

          {bundle.creditRows.length > 0 && (
            <Card>
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Customer</th>
                      <th className="px-3 py-2.5 font-medium">Sale ref</th>
                      <th className="px-3 py-2.5 font-medium">Age bucket</th>
                      <th className="px-3 py-2.5 text-right font-medium">Original</th>
                      <th className="px-3 py-2.5 text-right font-medium">Paid</th>
                      <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {bundle.creditRows.map((row) => (
                      <tr key={row.saleId}>
                        <td className="px-3 py-2.5 font-medium">{row.customerLabel}</td>
                        <td className="px-3 py-2.5">{row.saleReference}</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={row.ageBucket === '30+ days' ? 'danger' : 'warning'}>
                            {row.ageBucket} ({row.ageDays}d)
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatKobo(row.originalAmountKobo, c)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatKobo(row.paidAmountKobo, c)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          {formatKobo(row.balanceKobo, c)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 8. STOCK DISCREPANCY */}
      {activeTab === 'stock_discrepancy' && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Stock counts &amp; discrepancy reasons
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Physical counts compared against expected stock with recorded variance reasons.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.STOCKTAKE_NEW)}>
              New stocktake
            </Button>
          </div>

          {bundle.stocktakesInRange.length === 0 ? (
            <p className="py-6 text-[13px] text-[var(--text-secondary)]">
              No stocktake sessions recorded in {calculator.range.labelInWords}.
            </p>
          ) : (
            <div className="space-y-4">
              {bundle.stocktakesInRange.map((st) => (
                <div
                  key={st.id}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 px-4 py-3">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text-primary)]">{st.title}</p>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        {formatDateTime(st.createdAt)} · By {st.createdBy}
                      </p>
                    </div>
                    <Badge variant={st.status === 'Reconciled' ? 'success' : 'warning'}>
                      {st.status}
                    </Badge>
                  </div>
                  <div className="overflow-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead className="text-[12px] text-[var(--text-secondary)]">
                        <tr className="border-b border-[var(--border-subtle)]">
                          <th className="px-4 py-2 font-medium">Product</th>
                          <th className="px-4 py-2 text-right font-medium">Expected</th>
                          <th className="px-4 py-2 text-right font-medium">Counted</th>
                          <th className="px-4 py-2 text-right font-medium">Difference</th>
                          <th className="px-4 py-2 font-medium">Recorded reasons</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {st.entries.map((entry) => (
                          <tr key={entry.productId}>
                            <td className="px-4 py-2.5 font-medium">{entry.productName}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {entry.expectedQuantity ?? 'Unknown'} {entry.baseUnit}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {entry.countedQuantity ?? 'Not counted'} {entry.baseUnit}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                              {entry.discrepancy === null
                                ? '-'
                                : entry.discrepancy > 0
                                ? `+${entry.discrepancy}`
                                : entry.discrepancy}
                            </td>
                            <td className="px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                              {entry.splitReasons && entry.splitReasons.length > 0
                                ? entry.splitReasons.map((sr) => `${sr.reason}: ${sr.quantity}`).join(' · ')
                                : entry.notes || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 9. SUPPLIER DELIVERY & DISCREPANCIES */}
      {activeTab === 'supplier_delivery' && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Supplier deliveries &amp; discrepancy resolution
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Invoiced vs physically received quantities, damages, and open supplier claims.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 print-hide">
              <select
                aria-label="Filter by supplier"
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px]"
              >
                <option value="All">All suppliers</option>
                {bundle.suppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by resolution status"
                value={discrepancyFilter}
                onChange={(e) =>
                  setDiscrepancyFilter(e.target.value as DiscrepancyResolution | 'All')
                }
                className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px]"
              >
                {DISCREPANCY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st === 'All' ? 'All statuses' : st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredDiscrepancies.length === 0 ? (
            <p className="py-6 text-[13px] text-[var(--text-secondary)]">
              No supplier delivery discrepancies match the selected filters.
            </p>
          ) : (
            <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Receipt ref</th>
                    <th className="px-3 py-2.5 font-medium">Supplier</th>
                    <th className="px-3 py-2.5 font-medium">Product</th>
                    <th className="px-3 py-2.5 text-right font-medium">Short</th>
                    <th className="px-3 py-2.5 text-right font-medium">Damaged</th>
                    <th className="px-3 py-2.5 text-right font-medium">Est. value</th>
                    <th className="px-3 py-2.5 font-medium">Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredDiscrepancies.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2.5 font-medium">
                        <Link
                          to={buildPurchaseDetailRoute(d.purchaseId)}
                          className="text-[var(--accent)] hover:underline"
                        >
                          {d.purchaseReference}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        {d.supplierId ? (
                          <Link
                            to={buildSupplierDetailRoute(d.supplierId)}
                            className="hover:underline"
                          >
                            {d.supplierName}
                          </Link>
                        ) : (
                          d.supplierName
                        )}
                      </td>
                      <td className="px-3 py-2.5">{d.productName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {d.shortQuantity} {d.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {d.damagedQuantity} {d.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {d.valueNaira != null ? formatKobo(nairaToKobo(d.valueNaira), c) : 'Unknown'}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant={d.resolution === 'Open' ? 'warning' : 'success'}>
                          {d.resolution}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* 10. STOCK VALUATION, LOW STOCK & STOCK LOSSES */}
      {activeTab === 'stock_and_losses' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Known stock value at cost</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">
                {formatKobo(bundle.valuation.totalKnownValueKobo, c)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {bundle.valuation.isComplete
                  ? `${bundle.valuation.valuedProductCount} product(s) valued`
                  : `${bundle.valuation.missingCostCount} missing cost`}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Verified low / out of stock</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">{verifiedLowStock.length}</p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Verified items only
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Stock losses</p>
              <button
                type="button"
                onClick={() => setModalMetric('stockLosses')}
                className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
              >
                {formatKobo(calculator.stockLossesKobo, c, { incompleteLabel: 'Incomplete' })}
              </button>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {calculator.stockLossCount} record(s)
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Stock loss reasons
              </h2>
              <InteractiveDonutChart
                slices={lossByReason.map((r, i) => ({
                  id: r.reason,
                  label: r.reason,
                  value: r.kobo > 0 ? r.kobo : r.count,
                  color: CHART_PALETTE[i % CHART_PALETTE.length],
                  note: `${r.count} record(s)`,
                }))}
                currency={c}
                unit={lossByReason.some((r) => r.kobo > 0) ? 'money' : 'count'}
                centerLabel="Losses"
                emptyText="No damaged, expired, or missing stock recorded in this period."
                size={172}
              />
            </Card>

            <Card className="xl:col-span-7">
              <h2
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mb-4 text-[17px] font-semibold text-[var(--text-primary)]"
              >
                Inventory readiness
              </h2>
              <HorizontalBarList
                currency={c}
                unit="count"
                items={[
                  {
                    id: 'valued',
                    label: 'Counted & priced',
                    value: bundle.valuation.valuedProductCount,
                    color: '#147D73',
                    detail: 'Products with known cost and stock quantity.',
                  },
                  {
                    id: 'unverified',
                    label: 'Needs physical count',
                    value: unverifiedProducts.length,
                    color: '#B87419',
                    detail: 'Count these before reordering so you do not guess.',
                  },
                  {
                    id: 'low',
                    label: 'Verified low / out of stock',
                    value: verifiedLowStock.length,
                    color: '#C2413B',
                    detail: 'Confirmed low stock ready for restocking.',
                  },
                ]}
              />
            </Card>
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Stock losses &amp; damages
              </h3>
              <div className="flex items-center gap-2 print-hide">
                <select
                  aria-label="Filter stock loss reason"
                  value={lossReasonFilter}
                  onChange={(e) => setLossReasonFilter(e.target.value as StockLossReason | 'All')}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px]"
                >
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r === 'All' ? 'All reasons' : r}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.STOCK_LOSSES)}>
                  Log stock loss
                </Button>
              </div>
            </div>

            {filteredLosses.length === 0 ? (
              <p className="py-4 text-[13px] text-[var(--text-secondary)]">
                No stock loss records match in {calculator.range.labelInWords}.
              </p>
            ) : (
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Ref</th>
                      <th className="px-3 py-2.5 font-medium">Product</th>
                      <th className="px-3 py-2.5 font-medium">Reason</th>
                      <th className="px-3 py-2.5 text-right font-medium">Quantity</th>
                      <th className="px-3 py-2.5 text-right font-medium">Cost value</th>
                      <th className="px-3 py-2.5 font-medium">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredLosses.map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2.5 font-medium">{l.reference}</td>
                        <td className="px-3 py-2.5">{l.productName}</td>
                        <td className="px-3 py-2.5">{l.reason}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {l.quantity} {l.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {l.totalCost != null
                            ? formatKobo(nairaToKobo(l.totalCost), c)
                            : 'Cost unknown'}
                        </td>
                        <td className="px-3 py-2.5">
                          {l.photoName ? (
                            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                              Photo
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Card>
              <p className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
                Verified reorder candidates ({verifiedLowStock.length})
              </p>
              {verifiedLowStock.length === 0 ? (
                <p className="text-[12px] text-[var(--text-secondary)]">None below threshold.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] text-[13px]">
                  {verifiedLowStock.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-2">
                      <Link
                        to={buildInventoryDetailRoute(p.id)}
                        className="font-medium hover:text-[var(--accent)] hover:underline"
                      >
                        {p.name}
                      </Link>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-[12px]">
                          {p.expectedQuantity} {p.baseUnit}
                        </span>
                        <StockQuantityIndicator state={p.status.quantityState} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <p className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
                Count before ordering ({unverifiedProducts.length})
              </p>
              {unverifiedProducts.length === 0 ? (
                <p className="text-[12px] text-[var(--text-secondary)]">All products verified.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] text-[13px]">
                  {unverifiedProducts.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-2">
                      <span className="min-w-0 truncate pr-2">
                        <Link
                          to={buildInventoryDetailRoute(p.id)}
                          className="font-medium hover:text-[var(--accent)] hover:underline"
                        >
                          {p.name}
                        </Link>
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          {formatRelativeDate(p.status.lastVerifiedAt)}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <StockConfidenceIndicator confidence={p.status.confidence} />
                        <ExternalLink
                          className="h-3.5 w-3.5 text-[var(--text-tertiary)] cursor-pointer"
                          onClick={() => navigate(buildInventoryDetailRoute(p.id))}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Drill-down Supporting Records Modal */}
      <RecordListModal
        open={modalMetric !== null}
        metricKey={modalMetric}
        calculator={calculator}
        onClose={() => setModalMetric(null)}
      />

      {/* Print footer */}
      <div className="hidden print:mt-6 print:block border-t border-[#E3E8E6] pt-3 text-[11px] text-[#667085]">
        <div className="flex items-center justify-between">
          <span>
            <Info className="mr-1 inline h-3 w-3" />
            Sticksmartix · {activeMerchant.name} · Printed {generatedTimestamp}
          </span>
          <span>Data completeness: {calculator.completeness.level}</span>
        </div>
      </div>
    </div>
  );
}
