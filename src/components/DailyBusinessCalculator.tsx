import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  PackageCheck,
  Receipt,
  Truck,
} from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { ROUTES } from '../routes/routes';
import {
  getMerchantDailyBusiness,
  setCalculatorDateRange,
} from '../services/calculatorService';
import type { CalculatorMetricKey } from '../types';
import { formatKobo } from '../utils/money';
import { computeStockValuation, formatMaybeMaskedKobo } from '../utils/stockValuation';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { DateRangeSelector } from './DateRangeSelector';
import { MetricTile } from './MetricTile';
import { Modal } from './Modal';
import { RecordListModal } from './RecordListModal';

export function DailyBusinessCalculator() {
  const navigate = useNavigate();
  const {
    activeMerchant,
    calculatorRange,
    products,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
    closeouts,
    balancesHidden,
  } = useAppStore();

  const [drillMetric, setDrillMetric] = useState<CalculatorMetricKey | null>(null);
  const [explainMetric, setExplainMetric] = useState<CalculatorMetricKey | null>(null);
  const [showGoodsDetail, setShowGoodsDetail] = useState(false);

  const calc = useMemo(
    () =>
      getMerchantDailyBusiness({
        merchantId: activeMerchant.id,
        range: calculatorRange,
      }),
    [
      activeMerchant.id,
      calculatorRange,
      sales,
      unallocatedSales,
      customerPayments,
      purchases,
      expenses,
      refunds,
      stockLosses,
      closeouts,
    ]
  );

  const stockValuation = useMemo(
    () => computeStockValuation(products.filter((p) => p.merchantId === activeMerchant.id)),
    [products, activeMerchant.id]
  );

  const currency = activeMerchant.currency;

  const completenessBadgeVariant =
    calc.completeness.level === 'Complete'
      ? 'success'
      : calc.completeness.level === 'Partial'
      ? 'warning'
      : calc.completeness.level === 'Incomplete'
      ? 'warning'
      : 'neutral';

  const explainObj = explainMetric ? calc.explanations[explainMetric] : null;

  return (
    <Card className="mb-6">
      {/* Header row with DateRangeSelector & Completeness indicator */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
              Daily business calculator
            </h2>
            <Badge variant={completenessBadgeVariant}>
              Data status: {calc.completeness.level}
            </Badge>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Tap any figure for supporting records or choose ? to inspect how it is calculated.
          </p>
        </div>

        <div className="flex flex-wrap items-start gap-3">
          <DateRangeSelector
            value={calculatorRange}
            onChange={setCalculatorDateRange}
            timezone={activeMerchant.timezone}
            weekStartsOn={activeMerchant.preferences.weekStartsOn ?? 'Monday'}
          />
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<ClipboardCheck className="h-4 w-4" />}
            onClick={() => navigate(ROUTES.CLOSEOUT)}
          >
            End-of-day closeout
          </Button>
        </div>
      </div>

      {/* Completeness / Zero-sales / Loss notices */}
      {calc.completeness.reasons.length > 0 && (
        <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">Calculation notes: </span>
          {calc.completeness.reasons.join(' • ')}
        </div>
      )}

      {calc.isZeroSalesWithRecords && (
        <div className="mt-3 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
          No confirmed sales recorded for this period yet — purchases or operating expenses recorded for these dates are shown below.
        </div>
      )}

      {calc.lossExplanation && (
        <div className="mt-3 flex items-start gap-2 rounded-[8px] border border-[#E7C2C0] bg-[#FDF4F3] px-3.5 py-2.5 text-[12px] text-[#8E2A26]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{calc.lossExplanation}</span>
        </div>
      )}

      {/* 7 Primary KPI Tiles */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          title="Sales revenue"
          valueKobo={calc.netSalesRevenueKobo}
          currency={currency}
          masked={balancesHidden}
          subtitle={
            calc.discountsKobo > 0 || calc.refundsKobo > 0
              ? `Gross ${formatMaybeMaskedKobo(calc.grossSalesKobo, currency, balancesHidden)} after discounts & refunds`
              : `${calc.supportingIds.salesRevenue.length} confirmed sale record(s)`
          }
          onInspectRecords={() => setDrillMetric('salesRevenue')}
          onExplain={() => setExplainMetric('salesRevenue')}
        />

        <MetricTile
          title="Money collected"
          valueKobo={calc.moneyCollectedKobo}
          currency={currency}
          masked={balancesHidden}
          subtitle={
            balancesHidden
              ? 'Cash • Transfer • POS hidden'
              : `Cash ${formatKobo(calc.cashCollectedKobo, currency)} • Transfer ${formatKobo(calc.transferCollectedKobo, currency)} • POS ${formatKobo(calc.cardOtherCollectedKobo, currency)}`
          }
          onInspectRecords={() => setDrillMetric('moneyCollected')}
          onExplain={() => setExplainMetric('moneyCollected')}
        />

        <MetricTile
          title="Cost of goods sold"
          valueKobo={calc.cogsKobo}
          currency={currency}
          masked={balancesHidden}
          subtitle="From product purchase costs"
          incompleteReason={
            calc.missingCostLineCount > 0
              ? `${formatMaybeMaskedKobo(calc.knownCogsKobo, currency, balancesHidden)} known; ${calc.missingCostLineCount} line(s) missing cost`
              : 'Waiting on unallocated sales breakdown'
          }
          onInspectRecords={() => setDrillMetric('cogs')}
          onExplain={() => setExplainMetric('cogs')}
        />

        <MetricTile
          title="Gross profit"
          valueKobo={calc.grossProfitKobo}
          currency={currency}
          masked={balancesHidden}
          tone="positive"
          subtitle="Sales revenue minus cost of goods"
          incompleteReason="Incomplete until missing product costs are added"
          onInspectRecords={() => setDrillMetric('grossProfit')}
          onExplain={() => setExplainMetric('grossProfit')}
        />

        <MetricTile
          title="Recorded expenses"
          valueKobo={calc.recordedExpensesKobo}
          currency={currency}
          masked={balancesHidden}
          subtitle={`${calc.supportingIds.recordedExpenses.length} operating expense(s) (excludes stock bought)`}
          onInspectRecords={() => setDrillMetric('recordedExpenses')}
          onExplain={() => setExplainMetric('recordedExpenses')}
        />

        <MetricTile
          title="Estimated operating result"
          valueKobo={calc.estimatedOperatingResultKobo}
          currency={currency}
          masked={balancesHidden}
          tone={
            calc.estimatedOperatingResultKobo !== null && calc.estimatedOperatingResultKobo < 0
              ? 'negative'
              : 'positive'
          }
          subtitle="Gross profit minus operating expenses"
          incompleteReason="Incomplete until COGS is complete"
          onInspectRecords={() => setDrillMetric('estimatedOperatingResult')}
          onExplain={() => setExplainMetric('estimatedOperatingResult')}
        />

        <MetricTile
          title="Outstanding credit"
          valueKobo={calc.outstandingCreditKobo}
          currency={currency}
          masked={balancesHidden}
          subtitle={
            calc.openCreditCustomerCount > 0
              ? `Confirmed balance across ${calc.openCreditCustomerCount} customer account(s)`
              : 'No unpaid credit balances'
          }
          onInspectRecords={() => setDrillMetric('outstandingCredit')}
          onExplain={() => setExplainMetric('outstandingCredit')}
        />

        {/* Quick operational summary card for Goods bought, Live stock worth & Losses */}
        <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
          <div className="space-y-2 text-[12px]">
            <button
              type="button"
              onClick={() => navigate(ROUTES.INVENTORY)}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">Goods on hand (live)</span>
              <span className="font-semibold tabular-nums text-[var(--accent)]">
                {formatMaybeMaskedKobo(stockValuation.primaryValueKobo, currency, balancesHidden, {
                  incompleteLabel: 'Not set',
                })}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrillMetric('goodsBought')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">Goods bought (received)</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(calc.goodsBoughtConfirmedKobo, currency, balancesHidden)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrillMetric('goodsSold')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">Goods sold</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {calc.goodsSoldDistinctProducts} product(s)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrillMetric('stockLosses')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">Stock losses (separate)</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(calc.stockLossesKobo, currency, balancesHidden)}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowGoodsDetail((v) => !v)}
            className="mt-3 inline-flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[12px] font-medium text-[var(--accent)] cursor-pointer"
          >
            <span>{showGoodsDetail ? 'Hide breakdown & excluded' : 'Show goods & excluded'}</span>
            {showGoodsDetail ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Goods Bought, Goods Sold, Awaiting Delivery, and Excluded Records */}
      {showGoodsDetail && (
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 lg:grid-cols-2">
          {/* Goods sold grouped strictly by (product, unit) */}
          <div className="rounded-[8px] border border-[var(--border)] p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Goods sold (grouped by product & unit)
                </h3>
              </div>
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {calc.goodsSoldLines.length} line(s)
              </span>
            </div>
            {calc.goodsSoldLines.length === 0 ? (
              <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                No confirmed product sales in this period.
              </p>
            ) : (
              <ul className="mt-2.5 divide-y divide-[var(--border-subtle)] text-[12px]">
                {calc.goodsSoldLines.map((line) => (
                  <li
                    key={`${line.productId}-${line.unit}`}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="min-w-0 truncate text-[var(--text-primary)]">
                      {line.productName}{' '}
                      <span className="text-[var(--text-secondary)]">
                        — {line.quantity} {line.unit}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatKobo(line.amountKobo, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Goods bought + Awaiting delivery + Not included */}
          <div className="space-y-3">
            <div className="rounded-[8px] border border-[var(--border)] p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <PackageCheck className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                    Goods bought (confirmed deliveries only)
                  </h3>
                </div>
                <span className="text-[12px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(calc.goodsBoughtConfirmedKobo, currency)}
                </span>
              </div>
              {calc.goodsBoughtLines.length === 0 ? (
                <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                  No confirmed stock deliveries in this period.
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-[var(--border-subtle)] text-[12px]">
                  {calc.goodsBoughtLines.map((line) => (
                    <li
                      key={`${line.productId}-${line.unit}`}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <span className="min-w-0 truncate text-[var(--text-primary)]">
                        {line.productName}{' '}
                        <span className="text-[var(--text-secondary)]">
                          — {line.quantity} {line.unit}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatKobo(line.amountKobo, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {calc.excludedRecords.length > 0 && (
              <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-[var(--warning)]" />
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                      Not included ({calc.excludedRecords.length})
                    </h3>
                  </div>
                </div>
                <ul className="mt-2 space-y-1.5 text-[12px]">
                  {calc.excludedRecords.map((ex) => (
                    <li
                      key={ex.id}
                      className="flex items-center justify-between gap-2 text-[var(--text-secondary)]"
                    >
                      <span className="truncate">
                        <strong className="text-[var(--text-primary)]">{ex.reference}</strong> • {ex.type} ({formatKobo(ex.amountKobo, currency)})
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate(ex.actionRoute)}
                        className="shrink-0 font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Calculation Explanation Modal */}
      <Modal
        open={Boolean(explainMetric)}
        onClose={() => setExplainMetric(null)}
        title={explainObj ? `How "${explainObj.title}" is calculated` : 'Calculation details'}
        description={calc.range.labelInWords}
        maxWidthClass="max-w-md"
        footer={
          <>
            {explainMetric && (
              <Button
                variant="secondary"
                onClick={() => {
                  const target = explainMetric;
                  setExplainMetric(null);
                  setDrillMetric(target);
                }}
              >
                Inspect supporting records
              </Button>
            )}
            <Button variant="primary" onClick={() => setExplainMetric(null)}>
              Done
            </Button>
          </>
        }
      >
        {explainObj && (
          <div className="space-y-3 text-[13px]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                Formula
              </p>
              <p className="mt-1 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 font-medium text-[var(--text-primary)]">
                {explainObj.formula}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                Figures for selected period
              </p>
              <p className="mt-1 font-medium tabular-nums text-[var(--text-primary)]">
                {explainObj.substitutedValues}
              </p>
            </div>
            <div className="flex items-center gap-4 text-[12px] text-[var(--text-secondary)]">
              <span>Included records: {explainObj.includedCount}</span>
              <span>Excluded / uncosted: {explainObj.excludedCount}</span>
            </div>
            {explainObj.warnings.length > 0 && (
              <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3 text-[12px] text-[var(--text-primary)]">
                {explainObj.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Generic Supporting Records Drill-down */}
      <RecordListModal
        open={Boolean(drillMetric)}
        metricKey={drillMetric}
        calculator={calc}
        onClose={() => setDrillMetric(null)}
      />
    </Card>
  );
}
