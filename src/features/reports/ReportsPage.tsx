import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  Download,
  ExternalLink,
  Info,
  Printer,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { DateRangeSelector } from '../../components/DateRangeSelector';
import { RecordListModal } from '../../components/RecordListModal';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { useToast } from '../../app/ToastContext';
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
import {
  buildInventoryDetailRoute,
  buildInventoryEditRoute,
  buildPurchaseDetailRoute,
  buildSupplierDetailRoute,
  ROUTES,
} from '../../routes/routes';
import { formatDate, formatDateTime, formatRelativeDate } from '../../utils/formatters';
import { formatKobo, nairaToKobo } from '../../utils/money';
import type {
  CalculatorDateRange,
  CalculatorMetricKey,
  CalculatorPreset,
  DiscrepancyResolution,
  ExpenseCategory,
  PaymentMethod,
  StockLossReason,
} from '../../types';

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

export function ReportsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const store = useAppStore();
  const { activeMerchant, calculatorRange } = store;

  // Sync tab & unconfirmed preference with URL query params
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
      description: `Downloaded ${activeMeta.label} (${csvData.rows.length} row(s), includes integer kobo & display ${c}).`,
    });
  };

  const salesGroupedRows = useMemo(
    () => groupSalesForReport(bundle, salesGroupBy),
    [bundle, salesGroupBy]
  );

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

  const completenessBadgeVariant =
    calculator.completeness.level === 'Complete'
      ? 'success'
      : calculator.completeness.level === 'Incomplete'
      ? 'danger'
      : 'warning';

  const generatedTimestamp = useMemo(() => formatDateTime(new Date().toISOString()), []);

  return (
    <div>
      {/* Print-only A4 Header */}
      <div className="hidden print:block mb-5 border-b border-[#17212F] pb-3">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[#667085]">
              Sticksmartix Operational Report
            </p>
            <h1 className="text-[18px] font-bold text-[#17212F]">
              {activeMerchant.name} — {activeMeta.label}
            </h1>
            <p className="text-[12px] text-[#344054]">
              Period: {calculator.range.labelInWords} ({activeMerchant.timezone})
              {includeUnconfirmed ? ' • Includes unconfirmed/pending records' : ' • Confirmed records only'}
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

      <div className="print-hide">
        <PageHeader
          title="Reports"
          subtitle="10 operational and financial summaries powered by your Daily Business Calculator."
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

        {/* Controls Bar: Date Range + Include Unconfirmed */}
        <Card className="mb-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <DateRangeSelector
              value={effectiveRange}
              onChange={handleRangeChange}
              timezone={activeMerchant.timezone}
              weekStartsOn={activeMerchant.preferences.weekStartsOn ?? 'Monday'}
            />

            <label className="inline-flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeUnconfirmed}
                onChange={(e) =>
                  updateParams({ unconfirmed: e.target.checked ? '1' : null })
                }
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                <span className="font-semibold">Include unconfirmed / pending sync records</span>
                <span className="block text-[11px] text-[var(--text-secondary)]">
                  Unconfirmed drafts & pending sync items are excluded by default.
                </span>
              </span>
            </label>
          </div>
        </Card>

        {/* 10 Reports Catalogue Navigation */}
        <div
          role="tablist"
          aria-label="Reports catalogue"
          className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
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
                className={`flex flex-col items-start rounded-[8px] border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                <span className="text-[13px] font-semibold leading-[18px]">{item.label}</span>
                <span
                  className={`mt-0.5 text-[11px] leading-[15px] ${
                    active ? 'text-[var(--accent)]/90' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {item.shortDesc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Data Completeness Statement (Mandatory on every report) */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px]">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info)]" aria-hidden="true" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">Data completeness:</span>
              <Badge variant={completenessBadgeVariant}>{calculator.completeness.level}</Badge>
              {includeUnconfirmed && <Badge variant="warning">Unconfirmed records included</Badge>}
            </div>
            {calculator.completeness.reasons.length > 0 ? (
              <ul className="mt-1 list-disc pl-4 text-[12px] text-[var(--text-secondary)]">
                {calculator.completeness.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                All confirmed records in {calculator.range.labelInWords} have complete quantities and product costs.
              </p>
            )}
          </div>
        </div>
        <span className="text-[11px] text-[var(--text-tertiary)]">
          Operational estimate from recorded data. Not an audited financial statement.
        </span>
      </div>

      {/* 1. PROFIT & LOSS ESTIMATE */}
      {activeTab === 'profit_loss' && (
        <div className="flex flex-col gap-5">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Profit and loss estimate
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Click any figure to inspect its exact supporting records. {calculator.range.labelInWords}.
                </p>
              </div>
              <Badge variant={completenessBadgeVariant}>{calculator.completeness.level}</Badge>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] text-[14px]">
              <div className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Gross confirmed sales & turnover</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Discounts (−{formatKobo(calculator.discountsKobo, c)}) &amp; Refunds (−
                    {formatKobo(calculator.refundsKobo, c)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('salesRevenue')}
                  className="font-semibold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {formatKobo(calculator.netSalesRevenueKobo, c)}
                </button>
              </div>

              <div className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Net sales revenue</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {calculator.supportingIds.salesRevenue.length} included record(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('salesRevenue')}
                  className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                >
                  {formatKobo(calculator.netSalesRevenueKobo, c)}
                </button>
              </div>

              <div className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Cost of goods sold (COGS)</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {calculator.cogsKobo === null
                      ? `Incomplete — ${calculator.missingCostLineCount} sold line(s) missing cost`
                      : 'Based on unit cost snapshot at time of sale'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('cogs')}
                  className="font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                >
                  {formatKobo(calculator.cogsKobo, c, { incompleteLabel: 'Incomplete' })}
                </button>
              </div>

              <div className="flex items-center justify-between bg-[var(--app-bg)] px-3 py-3.5">
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">Gross profit</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Net sales revenue minus Cost of goods sold
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('grossProfit')}
                  className="text-[17px] font-bold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                >
                  {formatKobo(calculator.grossProfitKobo, c, { incompleteLabel: 'Incomplete' })}
                </button>
              </div>

              <div className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Recorded operating expenses</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Excludes stock purchases and stock losses
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('recordedExpenses')}
                  className="font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                >
                  −{formatKobo(calculator.recordedExpensesKobo, c)}
                </button>
              </div>

              <div className="flex items-center justify-between bg-[var(--accent-pale)]/50 px-3 py-4">
                <div>
                  <p className="text-[15px] font-bold text-[var(--text-primary)]">
                    Estimated operating result
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {activeMerchant.preferences.stockLossReducesOperatingResult
                      ? 'Includes deduction for confirmed stock losses'
                      : 'Stock losses tracked separately below (per settings)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalMetric('estimatedOperatingResult')}
                  className="text-[19px] font-bold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {formatKobo(calculator.estimatedOperatingResultKobo, c, {
                    incompleteLabel: 'Incomplete',
                  })}
                </button>
              </div>
            </div>

            {calculator.lossExplanation && (
              <div className="mt-4 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--text-primary)]">
                {calculator.lossExplanation}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4 py-3 text-[13px]">
              <div>
                <span className="font-semibold text-[var(--text-primary)]">
                  Stock losses (shown separately):{' '}
                </span>
                <span className="text-[var(--text-secondary)]">
                  {calculator.stockLossCount} record(s) — damaged, expired, spoiled, missing, or internal use
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalMetric('stockLosses')}
                className="font-semibold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
              >
                {formatKobo(calculator.stockLossesKobo, c, { incompleteLabel: 'Incomplete' })}
              </button>
            </div>
          </Card>

          {calculator.missingCostProductIds.length > 0 && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Products missing purchase cost
                  </h3>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Adding purchase cost to these items completes Gross Profit and Operating Result.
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

      {/* 2. DAILY / WEEKLY / MONTHLY SALES */}
      {activeTab === 'sales' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Net sales revenue</p>
              <button
                type="button"
                onClick={() => setModalMetric('salesRevenue')}
                className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
              >
                {formatKobo(calculator.netSalesRevenueKobo, c)}
              </button>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Money collected</p>
              <button
                type="button"
                onClick={() => setModalMetric('moneyCollected')}
                className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
              >
                {formatKobo(calculator.moneyCollectedKobo, c)}
              </button>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Sales records</p>
              <p className="mt-1.5 text-[22px] font-semibold tabular-nums">
                {bundle.salesInRange.length + bundle.unallocatedInRange.length}
              </p>
            </Card>
          </div>

          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Sales grouped by
              </h2>
              <div className="flex flex-wrap gap-1.5 print-hide">
                {(
                  [
                    ['day', 'Day'],
                    ['week', 'Week'],
                    ['month', 'Month'],
                    ['method', 'Payment method'],
                    ['person', 'Staff member'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSalesGroupBy(key)}
                    className={`min-h-[34px] rounded-[8px] border px-3 text-[12px] font-medium cursor-pointer ${
                      salesGroupBy === key
                        ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {salesGroupedRows.length === 0 ? (
              <p className="py-6 text-[13px] text-[var(--text-secondary)]">
                No sales recorded in {calculator.range.labelInWords}.
              </p>
            ) : (
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Group</th>
                      <th className="px-3 py-2.5 text-right font-medium">Sales count</th>
                      <th className="px-3 py-2.5 text-right font-medium">Sales revenue</th>
                      <th className="px-3 py-2.5 text-right font-medium">Collected on sales</th>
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
                            View records
                          </button>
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

      {/* 3. GOODS SOLD (STRICT SEPARATE UNITS) */}
      {activeTab === 'goods_sold' && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Goods sold (grouped separately by product and unit)
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Unlike units (such as cartons vs pieces) are never added together into a single count.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setModalMetric('goodsSold')}>
              Inspect source sales
            </Button>
          </div>

          {calculator.goodsSoldLines.length === 0 ? (
            <p className="py-6 text-[13px] text-[var(--text-secondary)]">
              No itemized product sales recorded in {calculator.range.labelInWords}.
            </p>
          ) : (
            <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Product</th>
                    <th className="px-3 py-2.5 text-right font-medium">Quantity &amp; unit</th>
                    <th className="px-3 py-2.5 text-right font-medium">Recorded value</th>
                    <th className="px-3 py-2.5 font-medium">Payment methods</th>
                    <th className="px-3 py-2.5 font-medium">Notes</th>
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
                          <Badge variant="warning">Contains estimated qty</Badge>
                        ) : (
                          <Badge variant="success">Confirmed</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* 4. GOODS BOUGHT (CONFIRMED DELIVERIES VS AWAITING) */}
      {activeTab === 'goods_bought' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Confirmed goods received
              </p>
              <button
                type="button"
                onClick={() => setModalMetric('goodsBought')}
                className="mt-1.5 text-[22px] font-semibold tabular-nums hover:text-[var(--accent)] cursor-pointer"
              >
                {formatKobo(calculator.goodsBoughtConfirmedKobo, c)}
              </button>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Confirmed receipts
              </p>
              <p className="mt-1.5 text-[22px] font-semibold tabular-nums">
                {bundle.purchasesConfirmedInRange.length}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Awaiting delivery (excluded)
              </p>
              <p className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--warning)]">
                {bundle.purchasesAwaitingInRange.length}
              </p>
            </Card>
          </div>

          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Confirmed received deliveries
            </h2>
            {bundle.purchasesConfirmedInRange.length === 0 ? (
              <p className="py-4 text-[13px] text-[var(--text-secondary)]">
                No confirmed stock deliveries in {calculator.range.labelInWords}.
              </p>
            ) : (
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
            )}
          </Card>

          {bundle.purchasesAwaitingInRange.length > 0 && (
            <Card>
              <h2 className="mb-1 text-[15px] font-semibold text-[var(--text-primary)]">
                Invoices awaiting delivery (kept separate)
              </h2>
              <p className="mb-3 text-[12px] text-[var(--text-secondary)]">
                Uploaded invoices do not enter stock or Goods bought until physical delivery is confirmed.
              </p>
              <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
                {bundle.purchasesAwaitingInRange.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]"
                  >
                    <div>
                      <span className="font-semibold">{p.reference}</span> •{' '}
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

      {/* 5. OPERATING EXPENSES */}
      {activeTab === 'expenses' && (
        <div className="flex flex-col gap-5">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Operating expenses breakdown
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Excludes stock purchases and stock losses. Total:{' '}
                  <strong className="text-[var(--text-primary)]">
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

            {expenseSubtotals.length > 0 && (
              <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {expenseSubtotals.map((sub) => (
                  <div
                    key={sub.category}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3"
                  >
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {sub.category} ({sub.count})
                    </p>
                    <p className="mt-1 text-[15px] font-semibold tabular-nums">
                      {formatKobo(sub.kobo, c)}
                    </p>
                  </div>
                ))}
              </div>
            )}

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
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Cash collected</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">
                {formatKobo(calculator.cashCollectedKobo, c)}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Bank transfer collected</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">
                {formatKobo(calculator.transferCollectedKobo, c)}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">POS / Other collected</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">
                {formatKobo(calculator.cardOtherCollectedKobo, c)}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Net money collected</p>
              <button
                type="button"
                onClick={() => setModalMetric('moneyCollected')}
                className="mt-1 text-[20px] font-bold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
              >
                {formatKobo(calculator.moneyCollectedKobo, c)}
              </button>
            </Card>
          </div>

          <Card>
            <h2 className="mb-2 text-[16px] font-semibold text-[var(--text-primary)]">
              Collection vs credit separation
            </h2>
            <p className="mb-4 text-[12px] text-[var(--text-secondary)]">
              Credit sales are excluded from collected money until cash, transfer, or POS repayments are logged.
            </p>
            <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Repayments collected on earlier credit sales</dt>
                <dd className="font-semibold tabular-nums">
                  {formatKobo(calculator.repaymentsOnEarlierSalesKobo, c)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Cash refund payouts deducted</dt>
                <dd className="font-semibold tabular-nums">
                  −{formatKobo(calculator.refundPayoutsCashKobo, c)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Transfer refund payouts deducted</dt>
                <dd className="font-semibold tabular-nums">
                  −{formatKobo(calculator.refundPayoutsNonCashKobo, c)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">
                  Unpaid customer credit still outstanding (separate)
                </dt>
                <dd className="font-semibold tabular-nums text-[var(--warning)]">
                  {formatKobo(calculator.outstandingCreditKobo, c)}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      )}

      {/* 7. CUSTOMER CREDIT & AGEING */}
      {activeTab === 'customer_credit' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Total open credit</p>
              <button
                type="button"
                onClick={() => setModalMetric('outstandingCredit')}
                className="mt-1 text-[20px] font-bold tabular-nums text-[var(--accent)] hover:underline cursor-pointer"
              >
                {formatKobo(calculator.outstandingCreditKobo, c)}
              </button>
            </Card>
            {(['0–7 days', '8–30 days', '30+ days'] as const).map((bucket) => (
              <Card key={bucket} padding="sm">
                <p className="text-[12px] text-[var(--text-secondary)]">Ageing: {bucket}</p>
                <p className="mt-1 text-[18px] font-semibold tabular-nums">
                  {formatKobo(bundle.creditBuckets[bucket].totalKobo, c)}
                </p>
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  {bundle.creditBuckets[bucket].count} sale(s)
                </p>
              </Card>
            ))}
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Open credit balances (as of {calculator.range.endDate})
              </h2>
              <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.CUSTOMER_CREDIT)}>
                Record repayment
              </Button>
            </div>
            {bundle.creditRows.length === 0 ? (
              <p className="py-5 text-[13px] text-[var(--text-secondary)]">
                No unpaid customer credit balances as of {calculator.range.endDate}.
              </p>
            ) : (
              <div className="overflow-auto rounded-[8px] border border-[var(--border)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Customer</th>
                      <th className="px-3 py-2.5 font-medium">Sale ref</th>
                      <th className="px-3 py-2.5 font-medium">Sale date</th>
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
                        <td className="px-3 py-2.5">{row.businessDate}</td>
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
            )}
          </Card>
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
                Physical counts compared against expected stock with split reasons (missing sales, supplier shortages, damage, conversion issues).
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
                        {formatDateTime(st.createdAt)} • By {st.createdBy}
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
                                ? '—'
                                : entry.discrepancy > 0
                                ? `+${entry.discrepancy}`
                                : entry.discrepancy}
                            </td>
                            <td className="px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                              {entry.splitReasons && entry.splitReasons.length > 0
                                ? entry.splitReasons.map((sr) => `${sr.reason}: ${sr.quantity}`).join(' • ')
                                : entry.notes || '—'}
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
                Tracks invoiced vs physically received quantities, damages, and open supplier claims.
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
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Known stock value at cost</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">
                {formatKobo(bundle.valuation.totalKnownValueKobo, c)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {bundle.valuation.isComplete
                  ? `${bundle.valuation.valuedProductCount} in-stock product(s) valued`
                  : `Incomplete — ${bundle.valuation.missingCostCount} product(s) missing cost`}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">Verified low / out of stock</p>
              <p className="mt-1 text-[20px] font-semibold tabular-nums">{verifiedLowStock.length}</p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Only Verified items trigger reorder flags
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] text-[var(--text-secondary)]">
                Stock losses ({calculator.range.labelInWords})
              </p>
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

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Stock losses &amp; damages
              </h2>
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
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-1 text-[16px] font-semibold text-[var(--text-primary)]">
              Verified low stock vs items needing physical count
            </h2>
            <p className="mb-3 text-[12px] text-[var(--text-secondary)]">
              Estimated or Unknown products are separated so you never reorder based on unverified assumptions.
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[8px] border border-[var(--border)] p-3">
                <p className="mb-2 text-[13px] font-semibold text-[var(--text-primary)]">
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
              </div>

              <div className="rounded-[8px] border border-[var(--border)] p-3">
                <p className="mb-2 text-[13px] font-semibold text-[var(--text-primary)]">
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
              </div>
            </div>
          </Card>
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
            Sticksmartix • {activeMerchant.name} • Printed {generatedTimestamp}
          </span>
          <span>Data completeness: {calculator.completeness.level}</span>
        </div>
      </div>
    </div>
  );
}
