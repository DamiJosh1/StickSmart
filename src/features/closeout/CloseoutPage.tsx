import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Check, Printer, SkipForward } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { reconciliationService } from '../../services/reconciliationService';
import { getMerchantDailyBusiness } from '../../services/calculatorService';
import { ROUTES } from '../../routes/routes';
import { formatDateTime } from '../../utils/formatters';
import { formatKobo, toBusinessDate } from '../../utils/money';
import { useToast } from '../../app/ToastContext';

const STEP_ACTION_ROUTES: Record<number, { label: string; route: string }> = {
  1: { label: 'Review today sales', route: ROUTES.SALES },
  2: { label: 'Open Catch Up on Sales', route: ROUTES.SALES_CATCH_UP },
  3: { label: 'Check Purchases & Invoices', route: ROUTES.PURCHASES },
  4: { label: 'Record or check expenses', route: ROUTES.EXPENSES },
  5: { label: 'Review Customer Credit', route: ROUTES.CUSTOMER_CREDIT },
  6: { label: 'Review Returns & Refunds', route: ROUTES.RETURNS },
  7: { label: 'Open Cash Reconciliation', route: ROUTES.RECONCILIATION },
  8: { label: 'Open Stocktake or Stock Losses', route: ROUTES.STOCKTAKE_NEW },
  9: { label: 'View Activity Timeline', route: ROUTES.TIMELINE },
};

export function CloseoutPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    activeMerchant,
    closeouts,
    dailySummaries,
    sales,
    purchases,
    expenses,
    refunds,
    stockLosses,
    customerPayments,
    unallocatedSales,
    products,
  } = useAppStore();

  const todayDate = toBusinessDate(new Date().toISOString(), activeMerchant.timezone);
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [viewMode, setViewMode] = useState<'wizard' | 'summary'>('wizard');
  const [activeStepNum, setActiveStepNum] = useState(1);
  const [ackUnresolved, setAckUnresolved] = useState(false);
  const [closing, setClosing] = useState(false);

  const closeout = useMemo(
    () => reconciliationService.computeCloseoutState(activeMerchant.id, selectedDate),
    [
      activeMerchant.id,
      selectedDate,
      closeouts,
      sales,
      purchases,
      expenses,
      refunds,
      stockLosses,
      customerPayments,
      unallocatedSales,
      products,
    ]
  );

  const calc = useMemo(
    () =>
      getMerchantDailyBusiness({
        merchantId: activeMerchant.id,
        range: {
          preset: 'custom',
          customStartDate: selectedDate,
          customEndDate: selectedDate,
        },
      }),
    [
      activeMerchant.id,
      selectedDate,
      sales,
      purchases,
      expenses,
      refunds,
      stockLosses,
      customerPayments,
      unallocatedSales,
      products,
    ]
  );

  const existingSummary = dailySummaries.find(
    (d) => d.merchantId === activeMerchant.id && d.businessDate === selectedDate
  );

  // Detect if any confirmed record on selectedDate was created/edited after snapshot preparedAt
  const isAmendedAfterClose = useMemo(() => {
    if (!existingSummary) return false;
    const prepMs = new Date(existingSummary.preparedAt).getTime();
    return (
      sales.some(
        (s) =>
          s.merchantId === activeMerchant.id &&
          (s.businessDate ?? '') === selectedDate &&
          (s.amendedAfterClose || new Date(s.recordedAt).getTime() > prepMs)
      ) ||
      expenses.some(
        (e) =>
          e.merchantId === activeMerchant.id &&
          e.businessDate === selectedDate &&
          (e.amendedAfterClose || new Date(e.recordedAt).getTime() > prepMs)
      )
    );
  }, [existingSummary, sales, expenses, activeMerchant.id, selectedDate]);

  const currentStep =
    closeout.steps.find((s) => s.stepNumber === activeStepNum) ?? closeout.steps[0];
  const completedOrSkipped = closeout.steps.filter(
    (s) => s.status === 'Completed' || s.status === 'Skipped'
  ).length;

  const handleCloseDay = async () => {
    setClosing(true);
    try {
      await reconciliationService.closeDay(activeMerchant.id, selectedDate, ackUnresolved);
      showToast({
        variant: 'success',
        title: `Business day ${selectedDate} closed`,
        description: 'Daily Summary Report saved with source record IDs.',
      });
      setViewMode('summary');
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Cannot close yet',
        description: err instanceof Error ? err.message : 'Acknowledge unresolved items first.',
      });
    } finally {
      setClosing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <PageHeader
          title="End-of-day closeout & daily summary"
          subtitle="Pausable 10-step guided review to close a business day honestly, even when items remain unresolved."
          breadcrumbs={[
            { label: 'Overview', to: ROUTES.DASHBOARD },
            { label: 'Daily closeout' },
          ]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Business date"
                type="date"
                value={selectedDate}
                max={todayDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
              />
              <Button
                variant={viewMode === 'wizard' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setViewMode('wizard')}
              >
                Closeout steps
              </Button>
              <Button
                variant={viewMode === 'summary' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setViewMode('summary')}
              >
                Daily Summary Report
              </Button>
            </div>
          }
        />
      </div>

      {viewMode === 'wizard' ? (
        <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
          {/* Step list / progress bar */}
          <div className="min-[1200px]:col-span-5">
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Progress ({completedOrSkipped}/10 steps)
                </span>
                <Badge variant={closeout.status === 'Closed' ? 'success' : 'neutral'}>
                  {closeout.status}
                </Badge>
              </div>
              <div className="mb-4 h-2 w-full rounded-full bg-[var(--surface-muted)]">
                <div
                  className="h-2 rounded-full bg-[var(--accent)] transition-all"
                  style={{ width: `${Math.round((completedOrSkipped / 10) * 100)}%` }}
                />
              </div>

              <ul className="divide-y divide-[var(--border-subtle)]">
                {closeout.steps.map((st) => (
                  <li key={st.stepNumber}>
                    <button
                      type="button"
                      onClick={() => setActiveStepNum(st.stepNumber)}
                      className={`flex w-full items-center justify-between gap-2 px-2 py-2.5 text-left text-[13px] rounded-[6px] cursor-pointer ${
                        activeStepNum === st.stepNumber
                          ? 'bg-[var(--accent-pale)]/60 font-semibold text-[var(--text-primary)]'
                          : 'hover:bg-[var(--surface-muted)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="truncate">
                        {st.stepNumber}. {st.title}
                      </span>
                      <Badge
                        variant={
                          st.status === 'Completed'
                            ? 'success'
                            : st.status === 'Skipped'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {st.status === 'Needs attention' && st.attentionCount > 0
                          ? `Attention (${st.attentionCount})`
                          : st.status}
                      </Badge>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {/* Active Step Card */}
          <div className="min-[1200px]:col-span-7">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Step {currentStep.stepNumber} of 10 • {selectedDate}
                  </span>
                  <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                    {currentStep.title}
                  </h2>
                </div>
                <Badge
                  variant={
                    currentStep.status === 'Completed'
                      ? 'success'
                      : currentStep.status === 'Skipped'
                      ? 'neutral'
                      : 'warning'
                  }
                >
                  {currentStep.status}
                </Badge>
              </div>

              {currentStep.stepNumber < 10 ? (
                <div className="mt-4 space-y-4 text-[13px]">
                  {currentStep.attentionCount > 0 ? (
                    <div className="rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[var(--warning)]">
                      {currentStep.attentionCount} item(s) may need review on this step.
                    </div>
                  ) : (
                    <p className="text-[var(--text-secondary)]">
                      No pending issues flagged on this step. Review below or continue to next step.
                    </p>
                  )}

                  {STEP_ACTION_ROUTES[currentStep.stepNumber] && (
                    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">
                        Need to make an update before marking this step done?
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate(STEP_ACTION_ROUTES[currentStep.stepNumber].route)}
                      >
                        {STEP_ACTION_ROUTES[currentStep.stepNumber].label}
                      </Button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={activeStepNum === 1}
                        onClick={() => setActiveStepNum((n) => Math.max(1, n - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="tertiary"
                        size="sm"
                        leftIcon={<SkipForward className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          await reconciliationService.updateStepStatus(
                            activeMerchant.id,
                            selectedDate,
                            currentStep.stepNumber,
                            'Skipped'
                          );
                          setActiveStepNum((n) => Math.min(10, n + 1));
                        }}
                      >
                        Skip step
                      </Button>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={async () => {
                        await reconciliationService.updateStepStatus(
                          activeMerchant.id,
                          selectedDate,
                          currentStep.stepNumber,
                          'Completed'
                        );
                        setActiveStepNum((n) => Math.min(10, n + 1));
                      }}
                    >
                      Mark step completed &amp; next
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-4 text-[13px]">
                  <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4">
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[var(--text-secondary)]">Net sales revenue</dt>
                      <dd className="font-semibold tabular-nums">
                        {formatKobo(calc.netSalesRevenueKobo, activeMerchant.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[var(--text-secondary)]">Money collected</dt>
                      <dd className="font-semibold tabular-nums">
                        {formatKobo(calc.moneyCollectedKobo, activeMerchant.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[var(--text-secondary)]">Estimated operating result</dt>
                      <dd className="font-semibold tabular-nums">
                        {calc.estimatedOperatingResultKobo === null
                          ? 'Incomplete (missing costs)'
                          : formatKobo(calc.estimatedOperatingResultKobo, activeMerchant.currency)}
                      </dd>
                    </div>
                  </dl>

                  {closeout.unresolvedItems.length > 0 && (
                    <div className="rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] p-4 text-[var(--warning)]">
                      <div className="flex items-center gap-2 font-semibold">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>Unresolved items remaining ({closeout.unresolvedItems.length})</span>
                      </div>
                      <ul className="mt-2 list-disc pl-5 text-[12px] space-y-1">
                        {closeout.unresolvedItems.map((u, idx) => (
                          <li key={idx}>{u}</li>
                        ))}
                      </ul>
                      <p className="mt-2 text-[12px]">
                        Closing never deletes or hides unresolved items. They remain visible on the dashboard and reports.
                      </p>
                      <label className="mt-3 flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ackUnresolved}
                          onChange={(e) => setAckUnresolved(e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        I have reviewed these unresolved items — close anyway
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
                    <Button
                      variant="secondary"
                      onClick={() => setActiveStepNum(9)}
                    >
                      Back
                    </Button>
                    <Button
                      variant="primary"
                      loading={closing}
                      disabled={closeout.unresolvedItems.length > 0 && !ackUnresolved}
                      onClick={handleCloseDay}
                    >
                      {closeout.unresolvedItems.length > 0
                        ? 'Close anyway & generate Daily Summary'
                        : 'Close business day & generate Daily Summary'}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : (
        /* Printable A4 Daily Summary Report (Page 40) */
        <Card className="print:border-none print:shadow-none">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div>
              <h2 className="text-[20px] font-bold text-[var(--text-primary)]">
                Daily Summary Report — {activeMerchant.name}
              </h2>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                Business date: <strong>{selectedDate}</strong> • Status:{' '}
                <strong>{closeout.status === 'Closed' ? 'Closed' : 'Open (live estimate)'}</strong>
                {existingSummary && ` • Prepared: ${formatDateTime(existingSummary.preparedAt)}`}
                {closeout.closedBy && ` • Closed by: ${closeout.closedBy}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge variant={calc.completeness.level === 'Complete' ? 'success' : 'warning'}>
                  Data completeness: {calc.completeness.level}
                </Badge>
                {isAmendedAfterClose && (
                  <Badge variant="warning">Amended after this summary was produced</Badge>
                )}
              </div>
            </div>
            <div className="print:hidden">
              <Button
                variant="secondary"
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() => window.print()}
              >
                Print A4 Summary
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 text-[13px]">
            <div>
              <h3 className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
                Sales &amp; Profit Estimate
              </h3>
              <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] px-3">
                <div className="flex justify-between py-2">
                  <dt>Net sales revenue</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatKobo(calc.netSalesRevenueKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Cost of goods sold (COGS)</dt>
                  <dd className="tabular-nums">
                    {calc.cogsKobo === null
                      ? 'Incomplete (cost unknown)'
                      : `−${formatKobo(calc.cogsKobo, activeMerchant.currency)}`}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Gross profit</dt>
                  <dd className="font-medium tabular-nums">
                    {calc.grossProfitKobo === null
                      ? 'Incomplete'
                      : formatKobo(calc.grossProfitKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Recorded operating expenses</dt>
                  <dd className="tabular-nums">
                    −{formatKobo(calc.recordedExpensesKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2 font-semibold">
                  <dt>Estimated operating result</dt>
                  <dd className="tabular-nums">
                    {calc.estimatedOperatingResultKobo === null
                      ? 'Incomplete'
                      : formatKobo(calc.estimatedOperatingResultKobo, activeMerchant.currency)}
                  </dd>
                </div>
              </dl>
            </div>

            <div>
              <h3 className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
                Money Collected, Purchases &amp; Stock Losses
              </h3>
              <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] px-3">
                <div className="flex justify-between py-2">
                  <dt>Money collected (cash / transfer / card)</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatKobo(calc.moneyCollectedKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Outstanding credit created</dt>
                  <dd className="tabular-nums">
                    {formatKobo(calc.outstandingCreditKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Confirmed goods bought</dt>
                  <dd className="tabular-nums">
                    {formatKobo(calc.goodsBoughtConfirmedKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Refunds</dt>
                  <dd className="tabular-nums">
                    {formatKobo(calc.refundsKobo, activeMerchant.currency)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt>Stock losses (separate from operating expenses)</dt>
                  <dd className="tabular-nums">
                    {calc.stockLossesKobo === null
                      ? 'Incomplete'
                      : formatKobo(calc.stockLossesKobo, activeMerchant.currency)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {calc.goodsSoldLines.length > 0 && (
            <div className="mt-5">
              <h3 className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
                Goods sold by product and unit ({calc.goodsSoldDistinctProducts} distinct products)
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[12px]">
                {calc.goodsSoldLines.map((line) => (
                  <div
                    key={`${line.productId}_${line.unit}`}
                    className="flex justify-between rounded-[6px] border border-[var(--border)] px-3 py-2"
                  >
                    <span>
                      {line.productName} ({line.quantity} {line.unit})
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatKobo(line.amountKobo, activeMerchant.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Required Data Quality Statement (Page 40) */}
          <div className="mt-6 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4 text-[12px] text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">
              Data quality statement (required)
            </p>
            <p className="mt-1">
              This summary is an operational estimate based on records entered in Sticksmartix.
            </p>
            <p className="mt-1">
              <strong>Included:</strong> {calc.supportingIds.salesRevenue.length} confirmed sale(s),{' '}
              {calc.supportingIds.goodsBought.length} confirmed receipt(s),{' '}
              {calc.supportingIds.recordedExpenses.length} expense(s).
            </p>
            {calc.excludedRecords.length > 0 && (
              <p className="mt-1">
                <strong>Not included:</strong>{' '}
                {calc.excludedRecords.map((e) => `${e.reference} (${e.type})`).join('; ')}.
              </p>
            )}
            {calc.missingCostLineCount > 0 && (
              <p className="mt-1">
                <strong>Profit incomplete:</strong> cost unknown for{' '}
                {calc.missingCostProductIds.length} product(s) (
                {formatKobo(calc.missingCostSalesKobo, activeMerchant.currency)} of sales).
              </p>
            )}
            <p className="mt-1 font-medium text-[var(--text-primary)]">
              Not an audited financial statement.
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}
