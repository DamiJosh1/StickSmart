import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  Clock,
  MessageSquareText,
  Plus,
  Receipt,
  ShoppingBag,
  Table2,
  Truck,
} from 'lucide-react';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { DailyBusinessCalculator } from '../../components/DailyBusinessCalculator';
import { KpiCard } from '../../components/KpiCard';
import { PageHeader } from '../../components/PageHeader';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import { buildMerchantTimeline } from '../../services/timelineService';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatQuantity,
  formatRelativeDate,
} from '../../utils/formatters';
import { formatKobo } from '../../utils/money';

type DateRangeOption = 'today' | '7d' | '30d';

export function DashboardPage() {
  const navigate = useNavigate();
  const {
    activeMerchant,
    products,
    sales,
    purchases,
    movements,
    expenses,
    stockLosses,
    customerPayments,
    refunds,
    unallocatedSales,
    stocktakes,
    reconciliations,
    closeouts,
  } = useAppStore();

  const [dateRange, setDateRange] = useState<DateRangeOption>('7d');
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart');

  const asOfLabel = useMemo(
    () =>
      `As of ${new Date().toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
      })}`,
    []
  );

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSales = useMemo(
    () => sales.filter((s) => s.merchantId === activeMerchant.id),
    [sales, activeMerchant.id]
  );
  const merchantPurchases = useMemo(
    () => purchases.filter((p) => p.merchantId === activeMerchant.id),
    [purchases, activeMerchant.id]
  );
  const merchantMovements = useMemo(
    () => movements.filter((m) => m.merchantId === activeMerchant.id),
    [movements, activeMerchant.id]
  );

  const timelinePreview = useMemo(
    () => buildMerchantTimeline(activeMerchant.id).slice(0, 8),
    [
      activeMerchant.id,
      sales,
      unallocatedSales,
      customerPayments,
      purchases,
      expenses,
      refunds,
      stockLosses,
      stocktakes,
      reconciliations,
      closeouts,
    ]
  );

  const rangeMs =
    dateRange === 'today'
      ? 24 * 3600 * 1000
      : dateRange === '7d'
      ? 7 * 24 * 3600 * 1000
      : 30 * 24 * 3600 * 1000;

  const rangeSales = useMemo(() => {
    const cutoff = Date.now() - rangeMs;
    return merchantSales.filter(
      (s) => s.recordStatus !== 'Cancelled' && new Date(s.recordedAt).getTime() >= cutoff
    );
  }, [merchantSales, rangeMs]);

  const verifiedCount = merchantProducts.filter((p) => p.status.confidence === 'Verified').length;
  const estimatedCount = merchantProducts.filter((p) => p.status.confidence === 'Estimated').length;
  const unknownCount = merchantProducts.filter((p) => p.status.confidence === 'Unknown').length;
  const verifiedPct =
    merchantProducts.length > 0 ? Math.round((verifiedCount / merchantProducts.length) * 100) : 0;

  // Alert honesty (Page 26): Verified low/out items separate from Estimated/Unknown items
  const verifiedLowOrOut = merchantProducts.filter(
    (p) =>
      p.status.confidence === 'Verified' &&
      (p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock')
  );
  const unverifiedAttention = merchantProducts.filter(
    (p) =>
      p.status.confidence === 'Unknown' ||
      (p.status.confidence === 'Estimated' &&
        (p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock'))
  );

  const outOfStockCount = verifiedLowOrOut.filter(
    (p) => p.status.quantityState === 'Out of stock'
  ).length;
  const verificationDueProducts = merchantProducts.filter(
    (p) => p.status.confidence === 'Unknown' || p.status.confidence === 'Estimated'
  );

  const attentionList = useMemo(
    () => [...verifiedLowOrOut, ...unverifiedAttention],
    [verifiedLowOrOut, unverifiedAttention]
  );

  const awaitingDeliveryCount = merchantPurchases.filter(
    (p) => p.status === 'Awaiting delivery'
  ).length;

  const rangeSalesTotal = rangeSales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);

  const trendSeries = useMemo(() => {
    if (rangeSales.length === 0) return [];
    const days = dateRange === 'today' ? 1 : dateRange === '7d' ? 7 : 10;
    const buckets: { label: string; amount: number; count: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000);
      const dayKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
      const matching = rangeSales.filter((s) => s.recordedAt.slice(0, 10) === dayKey);
      buckets.push({
        label,
        amount: matching.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0),
        count: matching.length,
      });
    }
    return buckets;
  }, [rangeSales, dateRange]);

  const maxAmount = Math.max(...trendSeries.map((b) => b.amount), 1);

  const merchantExpenses = useMemo(
    () => expenses.filter((e) => e.merchantId === activeMerchant.id),
    [expenses, activeMerchant.id]
  );

  const isNewEmptyBusiness =
    merchantProducts.length === 0 &&
    merchantSales.length === 0 &&
    merchantPurchases.length === 0 &&
    merchantExpenses.length === 0;

  const chartW = 640;
  const chartH = 190;
  const padL = 62;
  const padR = 20;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chartPoints = useMemo(() => {
    if (trendSeries.length === 0) return [];
    return trendSeries.map((pt, idx) => {
      const x =
        trendSeries.length === 1
          ? padL + plotW / 2
          : padL + (idx / (trendSeries.length - 1)) * plotW;
      const y = padT + plotH - (pt.amount / maxAmount) * plotH;
      return { ...pt, x, y };
    });
  }, [trendSeries, maxAmount, plotW, plotH]);

  const polylinePoints = chartPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle={`${activeMerchant.name} • ${activeMerchant.operatingMode} • ${asOfLabel}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Clock className="h-4 w-4" />}
              onClick={() => navigate(ROUTES.SALES_CATCH_UP)}
            >
              Catch up sales
            </Button>
            <Button
              variant="primary"
              leftIcon={<ShoppingBag className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_NEW)}
            >
              Record sale
            </Button>
          </div>
        }
      />

      {/* Quick secondary actions */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Receipt className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.EXPENSES)}
        >
          Record expense
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Truck className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.PURCHASES_NEW)}
        >
          Receive stock
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<AlertTriangle className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.STOCK_LOSSES)}
        >
          Record stock loss
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.INVENTORY_NEW)}
        >
          Add product
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<MessageSquareText className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.ASSISTANT)}
        >
          Ask Sticksmartix
        </Button>
      </div>

      {!isNewEmptyBusiness && <DailyBusinessCalculator />}

      {isNewEmptyBusiness ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
              Clean workspace ready for {activeMerchant.name}
            </h2>
            <Badge variant="neutral">Data status: No records yet</Badge>
          </div>
          <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            No products, sales, stock receipts, or expenses have been recorded yet. Sticksmartix never displays estimated or sample totals before real entries are logged.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
            {[
              {
                title: '1. Add your first products',
                desc: 'Add key fast-moving items with their selling unit.',
                action: 'Add product',
                route: ROUTES.INVENTORY_NEW,
              },
              {
                title: '2. Receive incoming stock',
                desc: 'Record goods delivered or scan a supplier invoice.',
                action: 'Receive stock',
                route: ROUTES.PURCHASES_NEW,
              },
              {
                title: '3. Record counter sales',
                desc: 'Log single sales or catch up missed counter takings.',
                action: 'Record sale',
                route: ROUTES.SALES_NEW,
              },
              {
                title: '4. Count a shelf',
                desc: 'Verify physical quantities whenever you have time.',
                action: 'Start stocktake',
                route: ROUTES.STOCKTAKE_NEW,
              },
            ].map((step) => (
              <div
                key={step.title}
                className="flex flex-col justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
              >
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{step.desc}</p>
                </div>
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate(step.route)}
                  >
                    {step.action}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <>
          {/* Secondary Operational KPIs */}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1200px]:grid-cols-4">
            <KpiCard
              title="Products tracked"
              value={merchantProducts.length}
              context={`${verifiedCount} Verified • ${estimatedCount} Estimated • ${unknownCount} Unknown`}
              to={ROUTES.INVENTORY}
              timestamp={asOfLabel}
            />

            <KpiCard
              title="Verified low & out"
              value={verifiedLowOrOut.length}
              context={
                unverifiedAttention.length > 0
                  ? `${outOfStockCount} out of stock • ${unverifiedAttention.length} needs counting`
                  : `${outOfStockCount} out of stock`
              }
              to={ROUTES.INVENTORY}
              badge={
                <StockQuantityIndicator
                  state={verifiedLowOrOut.length > 0 ? 'Low stock' : 'In stock'}
                />
              }
            />

            <KpiCard
              title="Awaiting delivery"
              value={awaitingDeliveryCount}
              context="Invoices not yet confirmed delivered"
              to={ROUTES.PURCHASES}
            />

            <KpiCard
              title="Verification due"
              value={verificationDueProducts.length}
              context={`${unknownCount} Unknown • ${estimatedCount} Estimated`}
              to={ROUTES.STOCKTAKE}
            />
          </div>

          {/* Inventory analysis: Catalogue verification progress */}
          <Card className="mb-6" padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] leading-[20px] font-semibold text-[var(--text-primary)]">
                  Inventory verification progress
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {verifiedCount} of {merchantProducts.length} products physically verified ({verifiedPct}
                  %) • {estimatedCount} Estimated • {unknownCount} Unknown
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(ROUTES.STOCKTAKE_NEW)}
              >
                Start stocktake
              </Button>
            </div>
            <div
              className="mt-3 h-2 w-full overflow-hidden rounded-[4px] bg-[var(--surface-muted)]"
              role="progressbar"
              aria-valuenow={verifiedPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Catalogue physically verified percentage"
            >
              <div
                className="h-full rounded-[4px] bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${verifiedPct}%` }}
              />
            </div>
          </Card>

          {/* Daily Activity Timeline (8-event collapsed preview) */}
          <Card className="mb-6" padding="none">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                  Daily activity timeline
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Latest 8 sales, receipts, expenses, repayments, and stock events
                </p>
              </div>
              <Button variant="tertiary" size="sm" onClick={() => navigate(ROUTES.TIMELINE)}>
                View full timeline
              </Button>
            </div>
            {timelinePreview.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-[var(--text-secondary)]">
                No operational activity recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {timelinePreview.map((ev) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      onClick={() => navigate(ev.sourceRoute)}
                      className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-[var(--surface-muted)]/60 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral">{ev.type}</Badge>
                          {ev.isLateEntry && <Badge variant="warning">Late entry</Badge>}
                          <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {ev.description}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                          {ev.businessDate} • {ev.recordedBy} • {formatDateTime(ev.recordedAt)}
                        </p>
                      </div>
                      {ev.amountKobo !== null && (
                        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatKobo(ev.amountKobo, activeMerchant.currency)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Main area: Needs attention + Recent stock movements */}
          <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
            <div className="min-[1200px]:col-span-6">
              <Card padding="none">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Needs attention
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Low stock, out-of-stock, and items needing counting
                    </p>
                  </div>
                  <Button
                    variant="tertiary"
                    size="sm"
                    onClick={() => navigate(ROUTES.INVENTORY)}
                  >
                    View inventory
                  </Button>
                </div>

                {attentionList.length === 0 ? (
                  <div className="flex items-center gap-2.5 px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                    <span>No low-stock or unknown items right now.</span>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {attentionList.slice(0, 6).map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate(buildInventoryDetailRoute(item.id))}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-muted)]/60 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                              {item.status.confidence === 'Unknown'
                                ? 'Needs counting (stock unknown)'
                                : `Expected: ${formatQuantity(item.expectedQuantity, item.baseUnit)}`}{' '}
                              • Verified: {formatDate(item.status.lastVerifiedAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                            {item.status.confidence === 'Unknown' ? (
                              <Badge variant="warning">Needs counting</Badge>
                            ) : (
                              <>
                                <StockQuantityIndicator state={item.status.quantityState} />
                                <StockConfidenceIndicator confidence={item.status.confidence} />
                              </>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <div className="min-[1200px]:col-span-6">
              <Card padding="none">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Recent stock movements
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Latest recorded physical quantity changes
                    </p>
                  </div>
                  <Button
                    variant="tertiary"
                    size="sm"
                    onClick={() => navigate(ROUTES.STOCK_MOVEMENTS)}
                  >
                    Audit log
                  </Button>
                </div>

                {merchantMovements.length === 0 ? (
                  <div className="flex items-center gap-2.5 px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                    <ArrowLeftRight className="h-4 w-4 text-[var(--text-tertiary)]" />
                    <span>No stock movements recorded yet.</span>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {merchantMovements.slice(0, 6).map((mov) => (
                      <li
                        key={mov.id}
                        className="flex items-center justify-between gap-3 px-5 py-3.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {mov.productName}
                          </p>
                          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            {mov.reason} • {mov.reference} • {formatRelativeDate(mov.recordedAt)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <Badge
                            variant={mov.change >= 0 ? 'success' : 'neutral'}
                            className="tabular-nums"
                          >
                            {mov.change >= 0 ? `+${mov.change}` : mov.change} {mov.unit}
                          </Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>

          {/* Sales analysis: SVG line chart + Table view alternative */}
          {rangeSales.length > 0 && trendSeries.length > 0 && (
            <div className="mt-6">
              <Card>
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                        Recorded sales trend
                      </h2>
                      <Badge variant="neutral">Recorded sales only</Badge>
                      <select
                        aria-label="Trend window"
                        value={dateRange}
                        onChange={(e) => setDateRange(e.target.value as DateRangeOption)}
                        className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[12px]"
                      >
                        <option value="today">Today</option>
                        <option value="7d">Last 7 days</option>
                        <option value="30d">Last 30 days</option>
                      </select>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {formatCurrency(rangeSalesTotal, activeMerchant.currency)} across{' '}
                      {rangeSales.length} confirmed transaction(s).
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      role="group"
                      aria-label="Sales trend view mode"
                      className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setTrendView('chart')}
                        className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium cursor-pointer ${
                          trendView === 'chart'
                            ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Chart</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendView('table')}
                        className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium cursor-pointer ${
                          trendView === 'table'
                            ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Table</span>
                      </button>
                    </div>

                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => navigate(ROUTES.REPORTS)}
                    >
                      Open reports
                    </Button>
                  </div>
                </div>

                {trendView === 'chart' ? (
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      role="img"
                      aria-label="Recorded sales trend line chart"
                      className="h-48 w-full min-w-[460px]"
                    >
                      {[0, 0.5, 1].map((ratio) => {
                        const y = padT + plotH - ratio * plotH;
                        const val = Math.round(maxAmount * ratio);
                        return (
                          <g key={ratio}>
                            <line
                              x1={padL}
                              x2={chartW - padR}
                              y1={y}
                              y2={y}
                              stroke="var(--border-subtle)"
                              strokeWidth="1"
                            />
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="var(--text-tertiary)"
                              fontSize="11"
                            >
                              {val > 0 ? formatCurrency(val, activeMerchant.currency) : '₦0'}
                            </text>
                          </g>
                        );
                      })}

                      {chartPoints.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="2.25"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={polylinePoints}
                        />
                      )}

                      {chartPoints.map((pt) => (
                        <g key={pt.label}>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="4"
                            fill="var(--surface)"
                            stroke="var(--accent)"
                            strokeWidth="2"
                          >
                            <title>
                              {`${pt.label}: ${formatCurrency(pt.amount, activeMerchant.currency)} (${pt.count} sale(s))`}
                            </title>
                          </circle>
                          <text
                            x={pt.x}
                            y={chartH - 6}
                            textAnchor="middle"
                            fill="var(--text-tertiary)"
                            fontSize="11"
                          >
                            {pt.label}
                          </text>
                        </g>
                      ))}
                    </svg>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                          <th className="px-3 py-2 font-medium">Date</th>
                          <th className="px-3 py-2 text-right font-medium">Recorded sales</th>
                          <th className="px-3 py-2 text-right font-medium">Gross recorded value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {trendSeries.map((row) => (
                          <tr key={row.label}>
                            <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                              {row.label}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                              {row.count}
                            </td>
                            <td className="px-3 py-2.5 text-right font-medium tabular-nums text-[var(--text-primary)]">
                              {row.amount > 0
                                ? formatCurrency(row.amount, activeMerchant.currency)
                                : '—'}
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
        </>
      )}
    </div>
  );
}
