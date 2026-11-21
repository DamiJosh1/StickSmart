import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  MessageSquareText,
  Plus,
  ShoppingBag,
  Table2,
  Truck,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { KpiCard } from '../../components/KpiCard';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import {
  formatCurrency,
  formatDate,
  formatQuantity,
  formatRelativeDate,
} from '../../utils/formatters';

type DateRangeOption = 'today' | '7d' | '30d';

export function DashboardPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, sales, purchases, movements } = useAppStore();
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

  const rangeMs =
    dateRange === 'today'
      ? 24 * 3600 * 1000
      : dateRange === '7d'
      ? 7 * 24 * 3600 * 1000
      : 30 * 24 * 3600 * 1000;

  const rangeSales = useMemo(() => {
    const cutoff = Date.now() - rangeMs;
    return merchantSales.filter((s) => new Date(s.recordedAt).getTime() >= cutoff);
  }, [merchantSales, rangeMs]);

  const todaySales = useMemo(() => {
    const cutoff = Date.now() - 24 * 3600 * 1000;
    return merchantSales.filter((s) => new Date(s.recordedAt).getTime() >= cutoff);
  }, [merchantSales]);

  const verifiedCount = merchantProducts.filter((p) => p.status.confidence === 'Verified').length;
  const estimatedCount = merchantProducts.filter((p) => p.status.confidence === 'Estimated').length;
  const unknownCount = merchantProducts.filter((p) => p.status.confidence === 'Unknown').length;
  const verifiedPct =
    merchantProducts.length > 0 ? Math.round((verifiedCount / merchantProducts.length) * 100) : 0;

  const outOfStockCount = merchantProducts.filter(
    (p) => p.status.quantityState === 'Out of stock'
  ).length;
  const lowOrOutProducts = merchantProducts.filter(
    (p) => p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock'
  );
  const verificationDueProducts = merchantProducts.filter(
    (p) => p.status.confidence === 'Unknown' || p.status.confidence === 'Estimated'
  );

  const attentionList = useMemo(() => {
    const seen = new Set<string>();
    const combined = [
      ...lowOrOutProducts,
      ...merchantProducts.filter((p) => p.status.confidence === 'Unknown'),
    ];
    return combined.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [lowOrOutProducts, merchantProducts]);

  const todaySalesTotal = todaySales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);
  const rangeSalesTotal = rangeSales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);

  // Daily trend series for SVG line chart + table view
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

  const isNewEmptyBusiness =
    merchantProducts.length === 0 && merchantSales.length === 0 && merchantPurchases.length === 0;

  // SVG line chart geometry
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
            <label htmlFor="dashboard-date-range" className="sr-only">
              Date range
            </label>
            <select
              id="dashboard-date-range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRangeOption)}
              className="min-h-[44px] md:min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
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
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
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
          Ask StickSmart
        </Button>
      </div>

      {isNewEmptyBusiness ? (
        <Card>
          <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
            Getting started with {activeMerchant.name}
          </h2>
          <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            You do not have any products or recorded transactions yet. Start with whichever step
            fits your shop today.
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
                desc: 'Log single sales or use quick phrase entry.',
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
          {/* Four clickable KPI cards linking directly to detailed operational views */}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1200px]:grid-cols-4">
            <KpiCard
              title="Products tracked"
              value={merchantProducts.length}
              context={`${verifiedCount} Verified • ${estimatedCount} Estimated • ${unknownCount} Unknown`}
              to={ROUTES.INVENTORY}
              timestamp={asOfLabel}
            />

            <KpiCard
              title="Low & out of stock"
              value={lowOrOutProducts.length}
              context={`${outOfStockCount} out of stock • Expected qty`}
              to={ROUTES.INVENTORY}
              badge={
                <StockQuantityIndicator
                  state={lowOrOutProducts.length > 0 ? 'Low stock' : 'In stock'}
                />
              }
            />

            <KpiCard
              title="Recorded sales (24h)"
              value={todaySales.length}
              context={
                todaySales.length > 0
                  ? `${formatCurrency(todaySalesTotal, activeMerchant.currency)} recorded`
                  : 'No sales recorded in last 24h'
              }
              to={ROUTES.SALES}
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

          {/* Main area: two balanced columns */}
          <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
            {/* Attention / low stock list */}
            <div className="min-[1200px]:col-span-6">
              <Card padding="none">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Needs attention
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Low stock, out-of-stock, and unknown counts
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
                              Expected: {formatQuantity(item.expectedQuantity, item.baseUnit)} •
                              Verified: {formatDate(item.status.lastVerifiedAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                            <StockQuantityIndicator state={item.status.quantityState} />
                            <StockConfidenceIndicator confidence={item.status.confidence} />
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            {/* Recent activity list */}
            <div className="min-[1200px]:col-span-6">
              <Card padding="none">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Recent activity
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Latest recorded stock movements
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
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {formatCurrency(rangeSalesTotal, activeMerchant.currency)} across{' '}
                      {rangeSales.length} recorded transaction(s). Unrecorded sales are not included.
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
                      {/* Subtle horizontal gridlines + Y-axis labels */}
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

                      {/* Trend line */}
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

                      {/* Data points & X-axis labels */}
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
