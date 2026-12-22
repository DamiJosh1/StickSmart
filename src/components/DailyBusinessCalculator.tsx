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
import { t } from '../i18n/language';
import { ROUTES } from '../routes/routes';
import {
  getMerchantDailyBusiness,
  setCalculatorDateRange,
} from '../services/calculatorService';
import type { CalculatorMetricKey } from '../types';
import { formatKobo } from '../utils/money';
import { computeLiveShopBalance, formatMaybeMaskedKobo } from '../utils/stockValuation';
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
    language,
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

  const liveBalance = useMemo(
    () =>
      computeLiveShopBalance({
        products: products.filter((p) => p.merchantId === activeMerchant.id),
        sales: sales.filter((s) => s.merchantId === activeMerchant.id),
        customerPayments: customerPayments.filter((p) => p.merchantId === activeMerchant.id),
        expenses: expenses.filter((e) => e.merchantId === activeMerchant.id),
        refunds: refunds.filter((r) => r.merchantId === activeMerchant.id),
      }),
    [products, sales, customerPayments, expenses, refunds, activeMerchant.id]
  );
  const stockValuation = liveBalance.stockValuation;

  const currency = activeMerchant.currency;

  const completenessBadgeVariant =
    calc.completeness.level === 'Complete'
      ? 'success'
      : calc.completeness.level === 'Partial'
      ? 'info'
      : calc.completeness.level === 'Incomplete'
      ? 'warning'
      : 'neutral';

  const completenessStatusLabel =
    calc.completeness.level === 'Complete'
      ? t(language, 'calc.statusComplete')
      : calc.completeness.level === 'Partial'
      ? t(language, 'calc.statusPartial')
      : calc.completeness.level === 'Incomplete'
      ? t(language, 'calc.statusIncomplete')
      : t(language, 'calc.statusEmpty');

  const explainObj = explainMetric ? calc.explanations[explainMetric] : null;
  const viewSupporting = t(language, 'calc.viewSupporting');
  const howCalcTitle = t(language, 'calc.howCalculated');
  const waitingCost = t(language, 'calc.waitingCostFallback');

  return (
    <Card className="mb-6">
      {/* Header row with DateRangeSelector, Auto-updates badge & Status indicator */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
              {t(language, 'calc.title')}
            </h2>
            <Badge variant="success">{t(language, 'calc.autoLive')}</Badge>
            <Badge variant={completenessBadgeVariant}>
              {t(language, 'calc.statusPrefix')} {completenessStatusLabel}
            </Badge>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {t(language, 'calc.subtitle')}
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
            {t(language, 'calc.closeoutBtn')}
          </Button>
        </div>
      </div>

      {/* Friendly helpful note (NOT a broken error!) */}
      {calc.completeness.reasons.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <span>
            <span className="font-semibold text-[var(--text-primary)]">
              {t(language, 'calc.notesHeading')}
            </span>
            {calc.completeness.reasons.join(' • ')}
          </span>
          {(calc.missingCostLineCount > 0 || calc.unallocatedSalesKobo > 0) && (
            <button
              type="button"
              onClick={() => navigate(ROUTES.INVENTORY)}
              className="shrink-0 font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              {t(language, 'calc.addCostHint')} →
            </button>
          )}
        </div>
      )}

      {calc.isZeroSalesWithRecords && (
        <div className="mt-3 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
          {t(language, 'calc.zeroSalesNotice')}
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
          title={t(language, 'calc.salesRevenue')}
          valueKobo={calc.netSalesRevenueKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          subtitle={
            calc.discountsKobo > 0 || calc.refundsKobo > 0
              ? `Gross ${formatMaybeMaskedKobo(calc.grossSalesKobo, currency, balancesHidden)}`
              : `${calc.supportingIds.salesRevenue.length} ${t(language, 'calc.salesRevenueSub')}`
          }
          onInspectRecords={() => setDrillMetric('salesRevenue')}
          onExplain={() => setExplainMetric('salesRevenue')}
        />

        <MetricTile
          title={t(language, 'calc.moneyCollected')}
          valueKobo={calc.moneyCollectedKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          subtitle={
            balancesHidden
              ? 'Cash • Transfer • POS'
              : `Cash ${formatKobo(calc.cashCollectedKobo, currency)} • Transfer ${formatKobo(calc.transferCollectedKobo, currency)} • POS ${formatKobo(calc.cardOtherCollectedKobo, currency)}`
          }
          onInspectRecords={() => setDrillMetric('moneyCollected')}
          onExplain={() => setExplainMetric('moneyCollected')}
        />

        <MetricTile
          title={t(language, 'calc.cogs')}
          valueKobo={calc.cogsKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          incompleteValueLabel={waitingCost}
          subtitle={t(language, 'calc.cogsSub')}
          incompleteReason={
            calc.missingCostLineCount > 0
              ? `${formatMaybeMaskedKobo(calc.knownCogsKobo, currency, balancesHidden)} (${calc.missingCostLineCount} ${t(language, 'calc.waitingCostFallback').toLowerCase()})`
              : t(language, 'calc.unallocatedFallback')
          }
          onInspectRecords={() => setDrillMetric('cogs')}
          onExplain={() => setExplainMetric('cogs')}
        />

        <MetricTile
          title={t(language, 'calc.grossProfit')}
          valueKobo={calc.grossProfitKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          incompleteValueLabel={t(language, 'calc.incompleteCostsFallback')}
          tone="positive"
          subtitle={t(language, 'calc.grossProfitSub')}
          incompleteReason={t(language, 'calc.grossProfitIncomplete')}
          onInspectRecords={() => setDrillMetric('grossProfit')}
          onExplain={() => setExplainMetric('grossProfit')}
        />

        <MetricTile
          title={t(language, 'calc.expenses')}
          valueKobo={calc.recordedExpensesKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          subtitle={`${calc.supportingIds.recordedExpenses.length} ${t(language, 'calc.expensesSub')}`}
          onInspectRecords={() => setDrillMetric('recordedExpenses')}
          onExplain={() => setExplainMetric('recordedExpenses')}
        />

        <MetricTile
          title={t(language, 'calc.operatingResult')}
          valueKobo={calc.estimatedOperatingResultKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          incompleteValueLabel={t(language, 'calc.incompleteCostsFallback')}
          tone={
            calc.estimatedOperatingResultKobo !== null && calc.estimatedOperatingResultKobo < 0
              ? 'negative'
              : 'positive'
          }
          subtitle={t(language, 'calc.operatingResultSub')}
          incompleteReason={t(language, 'calc.operatingResultIncomplete')}
          onInspectRecords={() => setDrillMetric('estimatedOperatingResult')}
          onExplain={() => setExplainMetric('estimatedOperatingResult')}
        />

        <MetricTile
          title={t(language, 'calc.credit')}
          valueKobo={calc.outstandingCreditKobo}
          currency={currency}
          masked={balancesHidden}
          supportingRecordsLabel={viewSupporting}
          explainTitle={howCalcTitle}
          subtitle={
            calc.openCreditCustomerCount > 0
              ? `${calc.openCreditCustomerCount} customer account(s)`
              : t(language, 'calc.creditEmpty')
          }
          onInspectRecords={() => setDrillMetric('outstandingCredit')}
          onExplain={() => setExplainMetric('outstandingCredit')}
        />

        {/* Quick live balance & operational summary card */}
        <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
          <div className="space-y-2 text-[12px]">
            <button
              type="button"
              onClick={() => navigate(ROUTES.EXPENSES)}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="font-medium text-[var(--text-primary)]">
                {t(language, 'topbar.stockLabel').replace(':', '')}
              </span>
              <span
                className={`font-bold tabular-nums ${
                  liveBalance.netBalanceKobo !== null && liveBalance.netBalanceKobo < 0
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--accent)]'
                }`}
              >
                {formatMaybeMaskedKobo(liveBalance.netBalanceKobo, currency, balancesHidden, {
                  incompleteLabel: t(language, 'topbar.notSet'),
                })}
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate(ROUTES.INVENTORY)}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">{t(language, 'calc.goodsOnHand')}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(stockValuation.primaryValueKobo, currency, balancesHidden, {
                  incompleteLabel: t(language, 'topbar.notSet'),
                })}
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate(ROUTES.EXPENSES)}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">{t(language, 'topbar.expensesDeducted')}</span>
              <span
                className={`font-semibold tabular-nums ${
                  liveBalance.totalExpensesKobo > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {balancesHidden
                  ? '••••••'
                  : liveBalance.totalExpensesKobo > 0
                  ? `−${formatMaybeMaskedKobo(liveBalance.totalExpensesKobo, currency, false)}`
                  : formatMaybeMaskedKobo(0, currency, false)}
              </span>
            </button>
            <div className="flex w-full items-center justify-between text-left border-t border-[var(--border-subtle)] pt-1.5">
              <span className="text-[var(--text-secondary)]">{t(language, 'topbar.cashAtHand')}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(liveBalance.cashAtHandKobo, currency, balancesHidden)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDrillMetric('goodsBought')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">{t(language, 'calc.goodsBought')}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(calc.goodsBoughtConfirmedKobo, currency, balancesHidden)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrillMetric('goodsSold')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">{t(language, 'calc.goodsSold')}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {calc.goodsSoldDistinctProducts} item(s)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrillMetric('stockLosses')}
              className="flex w-full items-center justify-between text-left hover:text-[var(--accent)] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)]">{t(language, 'calc.stockLosses')}</span>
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
            <span>{showGoodsDetail ? t(language, 'calc.hideBreakdown') : t(language, 'calc.showBreakdown')}</span>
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
                  {t(language, 'calc.goodsSoldHeading')}
                </h3>
              </div>
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {calc.goodsSoldLines.length}
              </span>
            </div>
            {calc.goodsSoldLines.length === 0 ? (
              <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                {t(language, 'calc.noGoodsSold')}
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
                        · {line.quantity} {line.unit}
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
                    {t(language, 'calc.goodsBoughtHeading')}
                  </h3>
                </div>
                <span className="text-[12px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(calc.goodsBoughtConfirmedKobo, currency)}
                </span>
              </div>
              {calc.goodsBoughtLines.length === 0 ? (
                <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                  {t(language, 'calc.noGoodsBought')}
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
                          · {line.quantity} {line.unit}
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
                      {t(language, 'calc.notIncludedHeading')} ({calc.excludedRecords.length})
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
                        {t(language, 'calc.review')}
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
        title={explainObj ? `${explainObj.title}` : t(language, 'calc.howCalculated')}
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
                {t(language, 'calc.inspectRecords')}
              </Button>
            )}
            <Button variant="primary" onClick={() => setExplainMetric(null)}>
              {t(language, 'calc.done')}
            </Button>
          </>
        }
      >
        {explainObj && (
          <div className="space-y-3 text-[13px]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                {t(language, 'calc.formulaLabel')}
              </p>
              <p className="mt-1 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 font-medium text-[var(--text-primary)]">
                {explainObj.formula}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                {t(language, 'calc.figuresLabel')}
              </p>
              <p className="mt-1 font-medium tabular-nums text-[var(--text-primary)]">
                {explainObj.substitutedValues}
              </p>
            </div>
            <div className="flex items-center gap-4 text-[12px] text-[var(--text-secondary)]">
              <span>{t(language, 'calc.includedLabel')}: {explainObj.includedCount}</span>
              <span>{t(language, 'calc.excludedLabel')}: {explainObj.excludedCount}</span>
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
