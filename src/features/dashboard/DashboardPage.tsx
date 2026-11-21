import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareText,
  Package,
  Plus,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Badge } from '../../components/Badge';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatQuantity, formatRelativeDate } from '../../utils/formatters';

type DateRangeOption = 'today' | '7d' | '30d';

export function DashboardPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, sales, purchases, movements } = useAppStore();
  const [dateRange, setDateRange] = useState<DateRangeOption>('7d');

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

  const lowOrOutProducts = merchantProducts.filter(
    (p) => p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock'
  );
  const verificationDueProducts = merchantProducts.filter(
    (p) => p.status.confidence === 'Unknown' || p.status.confidence === 'Estimated'
  );

  const attentionList = useMemo(() => {
    const seen = new Set<string>();
    const combined = [...lowOrOutProducts, ...merchantProducts.filter((p) => p.status.confidence === 'Unknown')];
    return combined.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [lowOrOutProducts, merchantProducts]);

  const todaySalesTotal = todaySales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);

  // Simple daily trend series for SVG chart (only rendered when sales exist)
  const trendBars = useMemo(() => {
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

  const maxBarAmount = Math.max(...trendBars.map((b) => b.amount), 1);

  const isNewEmptyBusiness =
    merchantProducts.length === 0 && merchantSales.length === 0 && merchantPurchases.length === 0;

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle={`${activeMerchant.name} • ${activeMerchant.operatingMode}`}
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
          Ask Stick Smart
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
          {/* Four compact metric blocks */}
          <div className="mb-7 grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1200px]:grid-cols-4">
            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Products tracked
                </span>
                <Package className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)] tabular-nums">
                {merchantProducts.length}
              </p>
              <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--text-secondary)]">
                {verifiedCount} Verified • {estimatedCount} Estimated • {unknownCount} Unknown
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Low stock
                </span>
                <StockQuantityIndicator
                  state={lowOrOutProducts.length > 0 ? 'Low stock' : 'In stock'}
                />
              </div>
              <p className="mt-2 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)] tabular-nums">
                {lowOrOutProducts.length}
              </p>
              <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--text-secondary)]">
                {merchantProducts.filter((p) => p.status.quantityState === 'Out of stock').length}{' '}
                out of stock • Based on expected qty
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Sales recorded today
                </span>
                <ShoppingBag className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)] tabular-nums">
                {todaySales.length}
              </p>
              <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--text-secondary)] tabular-nums">
                {todaySales.length > 0
                  ? `${formatCurrency(todaySalesTotal, activeMerchant.currency)} recorded`
                  : 'No sales recorded in last 24h'}
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Stock requiring verification
                </span>
                <ClipboardCheck className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)] tabular-nums">
                {verificationDueProducts.length}
              </p>
              <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--text-secondary)]">
                {unknownCount} Unknown • {estimatedCount} Estimated since last count
              </p>
            </Card>
          </div>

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
                          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[var(--surface-muted)]/60 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                              Expected: {formatQuantity(item.expectedQuantity, item.baseUnit)}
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

          {/* Secondary area: Simple sales trend only when data exists */}
          {rangeSales.length > 0 && trendBars.length > 0 && (
            <div className="mt-6">
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Recorded sales trend
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Based strictly on recorded sales for the selected period ({rangeSales.length}{' '}
                      transaction(s)). Unrecorded sales are not included.
                    </p>
                  </div>
                  <Button
                    variant="tertiary"
                    size="sm"
                    onClick={() => navigate(ROUTES.REPORTS)}
                  >
                    Open reports
                  </Button>
                </div>

                <div className="w-full overflow-x-auto">
                  <div className="min-w-[460px]">
                    <div className="flex h-40 items-end gap-3 border-b border-[var(--border)] px-2 pb-2">
                      {trendBars.map((bar) => {
                        const heightPct = Math.max(
                          bar.amount > 0 ? Math.round((bar.amount / maxBarAmount) * 100) : 4,
                          bar.amount > 0 ? 12 : 3
                        );
                        return (
                          <div
                            key={bar.label}
                            className="flex flex-1 flex-col items-center justify-end gap-1.5 h-full"
                          >
                            <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                              {bar.amount > 0
                                ? formatCurrency(bar.amount, activeMerchant.currency)
                                : '—'}
                            </span>
                            <div
                              className={`w-full max-w-[36px] rounded-t-[4px] ${
                                bar.amount > 0 ? 'bg-[var(--accent)]' : 'bg-[var(--surface-muted)]'
                              }`}
                              style={{ height: `${heightPct}%` }}
                              title={`${bar.label}: ${bar.count} sale(s)`}
                            />
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex gap-3 px-2">
                      {trendBars.map((bar) => (
                        <div
                          key={bar.label}
                          className="flex-1 text-center text-[11px] text-[var(--text-tertiary)]"
                        >
                          {bar.label}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
