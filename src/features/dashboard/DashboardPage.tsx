import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  GraduationCap,
  MessageSquareText,
  Mic,
  Package,
  Plus,
  Receipt,
  ShoppingBag,
  Table2,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { DailyBusinessCalculator } from '../../components/DailyBusinessCalculator';
import { NewUserTrainingModal } from '../../components/NewUserTrainingModal';
import { VoiceNoteModal } from '../../components/VoiceNoteModal';
import { FeedbackModal } from '../../components/FeedbackModal';
import { TestimonialsMarquee } from '../../components/TestimonialsMarquee';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { useLiveNow } from '../../hooks/useLiveNow';
import { t, type AppLanguage } from '../../i18n/language';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import { buildMerchantTimeline } from '../../services/timelineService';
import { computeTrialCountdown } from '../../shared';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatQuantity,
  formatRelativeDate,
} from '../../utils/formatters';
import { formatKobo } from '../../utils/money';
import { computeContinuousBalance } from '../../calculations/continuousBalance';
import {
  formatMaybeMaskedCurrency,
  formatMaybeMaskedKobo,
} from '../../utils/stockValuation';

type DateRangeOption = 'today' | '7d' | '30d';

function getGreetingPrefix(language: AppLanguage): string {
  const hr = new Date().getHours();
  if (hr < 12) return t(language, 'dash.morning');
  if (hr < 17) return t(language, 'dash.afternoon');
  return t(language, 'dash.evening');
}

function buildSparklinePaths(values: number[]): { line: string; area: string } {
  const w = 112;
  const h = 38;
  const padY = 4;
  if (values.length === 0) {
    return {
      line: `M 0 ${h - 6} L ${w} ${h - 6}`,
      area: `M 0 ${h - 6} L ${w} ${h - 6} L ${w} ${h} L 0 ${h} Z`,
    };
  }
  const safeVals = values.length === 1 ? [values[0], values[0]] : values;
  const max = Math.max(...safeVals, 1);
  const allZero = safeVals.every((v) => v <= 0);
  const pts = safeVals.map((val, idx) => {
    const x = (idx / (safeVals.length - 1)) * w;
    const y = allZero ? h - 6 : padY + (1 - val / max) * (h - padY * 2);
    return { x, y };
  });
  const line = pts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const area = `${line} L ${w} ${h} L 0 ${h} Z`;
  return { line, area };
}

export function DashboardPage() {
  const navigate = useNavigate();
  const {
    user,
    activeMerchant,
    activeStore,
    effectiveSubscription,
    entitlement,
    platformSettings,
    serverTimeOffsetMs,
    isDemoMode,
    can,
    products,
    sales,
    purchases,
    movements,
    expenses,
    moneyEntries,
    stockLosses,
    customerPayments,
    refunds,
    unallocatedSales,
    stocktakes,
    reconciliations,
    closeouts,
    balancesHidden,
    language,
    workspaceDataLoaded,
    workspaceSyncError,
  } = useAppStore();
  const liveNowMs = useLiveNow(serverTimeOffsetMs);
  const trialCountdown = entitlement.isTrialing
    ? computeTrialCountdown(
        effectiveSubscription?.trialStartedAt,
        effectiveSubscription?.trialExpiresAt,
        liveNowMs,
        platformSettings.trialDays
      )
    : null;

  const [dateRange, setDateRange] = useState<DateRangeOption>('7d');
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart');
  const [productTab, setProductTab] = useState<'top' | 'attention'>('top');
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const trainingStorageKey = user?.id && activeMerchant?.id
    ? `sticksmart_training_done_${user.id}_${activeMerchant.id}`
    : '';

  useEffect(() => {
    if (!trainingStorageKey) return;
    try {
      const done = window.localStorage.getItem(trainingStorageKey);
      if (!done) {
        setTrainingOpen(true);
      }
    } catch {
      // Ignore storage availability issues
    }
  }, [trainingStorageKey]);

  const handleCloseTraining = () => {
    setTrainingOpen(false);
    if (!trainingStorageKey) return;
    try {
      window.localStorage.setItem(trainingStorageKey, 'true');
    } catch {
      // Ignore storage availability issues
    }
  };

  const firstName = useMemo(() => {
    const raw = user?.name?.trim() || 'Merchant';
    return raw.split(' ')[0];
  }, [user?.name]);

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
  const canViewCost = user?.role !== 'Staff' || can('reports.view');
  const merchantSales = useMemo(
    () => sales.filter((s) => s.merchantId === activeMerchant.id),
    [sales, activeMerchant.id]
  );
  const merchantPayments = useMemo(
    () => customerPayments.filter((p) => p.merchantId === activeMerchant.id),
    [customerPayments, activeMerchant.id]
  );
  const merchantRefunds = useMemo(
    () => refunds.filter((r) => r.merchantId === activeMerchant.id),
    [refunds, activeMerchant.id]
  );
  const merchantPurchases = useMemo(
    () => purchases.filter((p) => p.merchantId === activeMerchant.id),
    [purchases, activeMerchant.id]
  );
  const merchantMovements = useMemo(
    () => movements.filter((m) => m.merchantId === activeMerchant.id),
    [movements, activeMerchant.id]
  );
  const merchantExpenses = useMemo(
    () => expenses.filter((e) => e.merchantId === activeMerchant.id),
    [expenses, activeMerchant.id]
  );
  const merchantMoneyEntries = useMemo(
    () => moneyEntries.filter((e) => e.merchantId === activeMerchant.id),
    [moneyEntries, activeMerchant.id]
  );
  const merchantStockLosses = useMemo(
    () => stockLosses.filter((l) => l.merchantId === activeMerchant.id),
    [stockLosses, activeMerchant.id]
  );
  const merchantUnallocated = useMemo(
    () => unallocatedSales.filter((u) => u.merchantId === activeMerchant.id),
    [unallocatedSales, activeMerchant.id]
  );
  const continuous = useMemo(
    () =>
      computeContinuousBalance({
        products: merchantProducts,
        sales: merchantSales,
        unallocatedSales: merchantUnallocated,
        customerPayments: merchantPayments,
        purchases: merchantPurchases,
        expenses: merchantExpenses,
        moneyEntries: merchantMoneyEntries,
        refunds: merchantRefunds,
        stockLosses: merchantStockLosses,
        timezone: activeMerchant.timezone || 'Africa/Lagos',
        stockLossReducesOperatingResult: Boolean(
          activeMerchant.preferences.stockLossReducesOperatingResult
        ),
      }),
    [
      merchantProducts,
      merchantSales,
      merchantUnallocated,
      merchantPayments,
      merchantPurchases,
      merchantExpenses,
      merchantMoneyEntries,
      merchantRefunds,
      merchantStockLosses,
      activeMerchant.timezone,
      activeMerchant.preferences.stockLossReducesOperatingResult,
    ]
  );
  const stockValuation = continuous.stockValuation;
  const merchantCloseouts = useMemo(
    () => closeouts.filter((c) => c.merchantId === activeMerchant.id),
    [closeouts, activeMerchant.id]
  );

  const timelinePreview = useMemo(
    () => buildMerchantTimeline(activeMerchant.id).slice(0, 6),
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

  const rangePurchases = useMemo(() => {
    const cutoff = Date.now() - rangeMs;
    return merchantPurchases.filter(
      (p) => p.status !== 'Awaiting delivery' && new Date(p.recordedAt).getTime() >= cutoff
    );
  }, [merchantPurchases, rangeMs]);

  const verifiedCount = merchantProducts.filter((p) => p.status.confidence === 'Verified').length;
  const estimatedCount = merchantProducts.filter((p) => p.status.confidence === 'Estimated').length;
  const unknownCount = merchantProducts.filter((p) => p.status.confidence === 'Unknown').length;
  const verifiedPct =
    merchantProducts.length > 0 ? Math.round((verifiedCount / merchantProducts.length) * 100) : 0;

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

  const attentionList = useMemo(
    () => [...verifiedLowOrOut, ...unverifiedAttention],
    [verifiedLowOrOut, unverifiedAttention]
  );

  const awaitingDeliveryCount = merchantPurchases.filter(
    (p) => p.status === 'Awaiting delivery'
  ).length;

  const rangeSalesTotal = rangeSales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);
  const rangePurchasesTotal = rangePurchases.reduce((sum, p) => sum + (p.totalCost ?? 0), 0);

  // Payment channel split from real confirmed sales in selected period
  const paymentMix = useMemo(() => {
    const sums = { Cash: 0, Transfer: 0, POS: 0, Credit: 0 };
    for (const s of rangeSales) {
      const val = s.totalAmount ?? 0;
      if (s.paymentMethod === 'Cash') sums.Cash += val;
      else if (s.paymentMethod === 'Transfer') sums.Transfer += val;
      else if (s.paymentMethod === 'POS' || s.paymentMethod === 'Other') sums.POS += val;
      else sums.Credit += val;
    }
    const total = sums.Cash + sums.Transfer + sums.POS + sums.Credit;
    return {
      total,
      segments: [
        { label: 'Cash', amount: sums.Cash, color: '#147D73' },
        { label: 'Transfer', amount: sums.Transfer, color: '#2BA89C' },
        { label: 'POS / Card', amount: sums.POS, color: '#17212F' },
        { label: 'Credit', amount: sums.Credit, color: '#A96813' },
      ].map((seg) => ({
        ...seg,
        pct: total > 0 ? Math.round((seg.amount / total) * 100) : 0,
      })),
    };
  }, [rangeSales]);

  // Top moving products by real recorded sales in range
  const topSellingProducts = useMemo(() => {
    const map = new Map<
      string,
      { productId: string; name: string; revenue: number; orders: number; qtyLabel: string; unit: string; totalQty: number }
    >();
    for (const s of rangeSales) {
      for (const item of s.items) {
        const key = item.productId || item.productName;
        const existing = map.get(key);
        const lineRev = item.lineTotal ?? (item.unitPrice ? item.unitPrice * item.quantity : 0);
        if (existing) {
          existing.revenue += lineRev;
          existing.orders += 1;
          existing.totalQty += item.quantity;
          existing.qtyLabel = `${existing.totalQty} ${existing.unit}`;
        } else {
          map.set(key, {
            productId: item.productId,
            name: item.productName,
            revenue: lineRev,
            orders: 1,
            totalQty: item.quantity,
            unit: item.unit,
            qtyLabel: `${item.quantity} ${item.unit}`,
          });
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)
      .slice(0, 5);
  }, [rangeSales]);

  // Dual series buckets (Sales + Stock Receipts) for Bar Chart & Sparklines
  const barSeries = useMemo(() => {
    const days = dateRange === 'today' ? 1 : dateRange === '7d' ? 7 : 10;
    const buckets: {
      dayKey: string;
      label: string;
      salesAmount: number;
      purchaseAmount: number;
      salesCount: number;
    }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000);
      const dayKey = d.toISOString().slice(0, 10);
      const label =
        dateRange === 'today'
          ? 'Today'
          : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
      const daySales = rangeSales.filter((s) => s.recordedAt.slice(0, 10) === dayKey);
      const dayPurchases = rangePurchases.filter((p) => p.recordedAt.slice(0, 10) === dayKey);
      buckets.push({
        dayKey,
        label,
        salesAmount: daySales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0),
        purchaseAmount: dayPurchases.reduce((sum, p) => sum + (p.totalCost ?? 0), 0),
        salesCount: daySales.length,
      });
    }
    return buckets;
  }, [rangeSales, rangePurchases, dateRange]);

  const maxBarValue = Math.max(
    ...barSeries.map((b) => Math.max(b.salesAmount, b.purchaseAmount)),
    1
  );

  // Current Mon-Sun week activity strip
  const weekStrip = useMemo(() => {
    const now = new Date();
    const jsDay = now.getDay(); // 0=Sun..6=Sat
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const todayKey = now.toISOString().slice(0, 10);

    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() + mondayOffset + i);
      const dayKey = d.toISOString().slice(0, 10);
      const hasSale = merchantSales.some((s) => s.recordedAt.slice(0, 10) === dayKey);
      const isClosed = merchantCloseouts.some(
        (c) => c.businessDate === dayKey && c.status === 'Closed'
      );
      return {
        dayKey,
        shortDay: d.toLocaleDateString('en-NG', { weekday: 'short' }),
        dateNum: d.getDate(),
        isToday: dayKey === todayKey,
        hasSale,
        isClosed,
      };
    });
  }, [merchantSales, merchantCloseouts]);

  const isNewEmptyBusiness =
    workspaceDataLoaded &&
    !workspaceSyncError &&
    merchantProducts.length === 0 &&
    merchantSales.length === 0 &&
    merchantPurchases.length === 0 &&
    merchantExpenses.length === 0;

  const salesSpark = useMemo(
    () => buildSparklinePaths(barSeries.map((b) => b.salesAmount)),
    [barSeries]
  );
  const orderSpark = useMemo(
    () => buildSparklinePaths(barSeries.map((b) => b.salesCount)),
    [barSeries]
  );
  const stockSpark = useMemo(
    () =>
      buildSparklinePaths(
        merchantProducts.length > 0
          ? [
              Math.max(verifiedPct - 18, 12),
              Math.max(verifiedPct - 10, 20),
              Math.max(verifiedPct - 4, 24),
              verifiedPct,
            ]
          : []
      ),
    [merchantProducts.length, verifiedPct]
  );

  // Donut circumference math (r = 38 -> C = 238.76)
  const donutRadius = 38;
  const donutCirc = 2 * Math.PI * donutRadius;
  let cumulativeFraction = 0;

  return (
    <div className="space-y-6">
      {/* Greeting Header + Period & Primary Controls */}
      <div className="flex flex-col gap-4 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent-pale)] text-[15px] font-semibold text-[var(--accent)]">
            {user?.avatarInitials ?? 'SM'}
          </span>
          <div className="min-w-0">
            <h1
              style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
              className="truncate text-[22px] leading-[28px] font-semibold tracking-[-0.018em] text-[var(--text-primary)] sm:text-[24px]"
            >
              {getGreetingPrefix(language)}, {firstName}
            </h1>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {activeMerchant.name}
              {activeStore ? ` · ${activeStore.name}` : ''} · {asOfLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Dashboard reporting window"
            className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-0.5"
          >
            {([
              { id: 'today', label: t(language, 'dash.today') },
              { id: '7d', label: t(language, 'dash.7d') },
              { id: '30d', label: t(language, 'dash.30d') },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`min-h-[34px] rounded-[8px] px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                  dateRange === opt.id
                    ? 'bg-[var(--surface)] font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(23,33,47,0.06)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<GraduationCap className="h-4 w-4 text-[var(--accent)]" />}
            onClick={() => setTrainingOpen(true)}
          >
            {t(language, 'dash.trainingTour')}
          </Button>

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
            {t(language, 'dash.recordSale')}
          </Button>
        </div>
      </div>

      {/* Clean Separated Financial Position Cards (No double counting, continuous balances) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Total Worth of Goods */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.INVENTORY)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
                <Package className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Total Worth of Goods
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
              Stock
            </span>
          </div>
          <div className="mt-3">
            <p className="truncate text-[22px] leading-[28px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
              {formatMaybeMaskedKobo(
                stockValuation.retailValueKobo ?? stockValuation.primaryValueKobo,
                activeMerchant.currency,
                balancesHidden,
                { incompleteLabel: 'Add stock & price' }
              )}
            </p>
            <p className="mt-1 truncate text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
              {canViewCost && stockValuation.costValueKobo !== null
                ? `Cost value: ${formatMaybeMaskedKobo(
                    stockValuation.costValueKobo,
                    activeMerchant.currency,
                    balancesHidden,
                    { compact: true }
                  )}`
                : `${stockValuation.totalUnitsOnHand.toLocaleString('en-NG')} units on hand`}
            </p>
          </div>
          <p className="mt-1.5 truncate text-[11px] text-[var(--text-tertiary)]">
            Remaining goods to sell · {stockValuation.totalUnitsOnHand.toLocaleString('en-NG')} units
          </p>
        </button>

        {/* 2. Total Cash Available (Cash + POS + Bank transfers) */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.MONEY)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--accent)]/30 bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Total Cash Available
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--accent)]">
              All channels
            </span>
          </div>
          <div className="mt-3">
            <p
              className={`truncate text-[22px] leading-[28px] font-semibold tracking-[-0.02em] tabular-nums ${
                continuous.availableCash.totalKobo < 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {formatMaybeMaskedKobo(
                continuous.availableCash.totalKobo,
                activeMerchant.currency,
                balancesHidden
              )}
            </p>
            <p className="mt-1 truncate text-[12px] font-medium text-[var(--accent)] tabular-nums">
              Cash {formatMaybeMaskedKobo(continuous.availableCash.cashKobo, activeMerchant.currency, balancesHidden, { compact: true })} · Bank {formatMaybeMaskedKobo(continuous.availableCash.transferKobo, activeMerchant.currency, balancesHidden, { compact: true })} · POS {formatMaybeMaskedKobo(continuous.availableCash.posKobo, activeMerchant.currency, balancesHidden, { compact: true })}
            </p>
          </div>
          <p className="mt-1.5 truncate text-[11px] text-[var(--text-tertiary)]">
            Continuous running balance · never resets
          </p>
        </button>

        {/* 3. Capital Remaining */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.MONEY)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Capital
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
              Invested
            </span>
          </div>
          <div className="mt-3">
            <p className="truncate text-[22px] leading-[28px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
              {continuous.hasRecordedCapital
                ? formatMaybeMaskedKobo(
                    continuous.remainingCapitalKobo,
                    activeMerchant.currency,
                    balancesHidden
                  )
                : 'Add capital'}
            </p>
            <p className="mt-1 truncate text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
              {continuous.hasRecordedCapital
                ? continuous.capitalIsAutoTracked
                  ? `Auto from goods · Out ${formatMaybeMaskedKobo(continuous.totalCapitalOutKobo, activeMerchant.currency, balancesHidden, { compact: true })}`
                  : `In ${formatMaybeMaskedKobo(continuous.totalCapitalInKobo, activeMerchant.currency, balancesHidden, { compact: true })} · Out ${formatMaybeMaskedKobo(continuous.totalCapitalOutKobo, activeMerchant.currency, balancesHidden, { compact: true })}`
                : 'Auto-tracks when you buy goods'}
            </p>
          </div>
          <p className="mt-1.5 truncate text-[11px] text-[var(--text-tertiary)]">
            Track additions &amp; withdrawals in Money &amp; Capital
          </p>
        </button>

        {/* 4. Total Profit */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.REPORTS)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--success-bg)] text-[var(--success)]">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Total Profit
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
              All time
            </span>
          </div>
          <div className="mt-3">
            <p
              className={`truncate text-[22px] leading-[28px] font-semibold tracking-[-0.02em] tabular-nums ${
                continuous.totalProfitKobo === null
                  ? 'text-[var(--text-secondary)]'
                  : continuous.totalProfitKobo < 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--success)]'
              }`}
            >
              {continuous.totalProfitKobo !== null
                ? formatMaybeMaskedKobo(
                    continuous.totalProfitKobo,
                    activeMerchant.currency,
                    balancesHidden
                  )
                : 'Set cost prices'}
            </p>
            <p className="mt-1 truncate text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
              Sales − COGS − Operating expenses
            </p>
          </div>
          <p className="mt-1.5 truncate text-[11px] text-[var(--text-tertiary)]">
            Separate from available cash &amp; stock value
          </p>
        </button>
      </div>

      {/* 5. Direct Expenses Snapshot on Dashboard + Period Metrics */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--danger-bg)] text-[var(--danger)]">
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Expenses Recorded
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Operating costs only (personal withdrawals are tracked separately in Money &amp; Capital).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Total expenses</p>
              <p className="text-[18px] font-semibold tabular-nums text-[var(--danger)]">
                {formatMaybeMaskedKobo(
                  continuous.totalExpensesKobo,
                  activeMerchant.currency,
                  balancesHidden
                )}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate(ROUTES.EXPENSES)}>
              View all
            </Button>
          </div>
        </div>

        {continuous.recentExpenses.length === 0 ? (
          <p className="mt-3 rounded-[8px] bg-[var(--app-bg)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
            No operating expenses recorded yet.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] px-3">
            {continuous.recentExpenses.slice(0, 4).map((exp) => (
              <div
                key={exp.id}
                className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--text-primary)]">{exp.description}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {exp.category} · {exp.paymentMethod} · {formatDate(exp.businessDate)}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--danger)]">
                  −{formatMaybeMaskedKobo(exp.amountKobo, activeMerchant.currency, balancesHidden)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Secondary Activity KPIs (Selected Period) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {/* KPI 2: Recorded Sales */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.SALES)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Recorded Sales
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
              {dateRange === 'today' ? 'Today' : dateRange === '7d' ? 'Last 7 days' : 'Last 30 days'}
            </span>
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[22px] leading-[28px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] tabular-nums">
                {formatMaybeMaskedCurrency(rangeSalesTotal, activeMerchant.currency, balancesHidden)}
              </p>
              <p className="mt-1 truncate text-[12px] font-medium text-[var(--accent)] tabular-nums">
                {rangeSales.length > 0
                  ? `${rangeSales.length} confirmed sale(s)`
                  : 'Ready for first sale'}
              </p>
            </div>
            <svg viewBox="0 0 112 38" className="h-10 w-28 shrink-0" aria-hidden="true">
              <defs>
                <linearGradient id="kpiSalesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#147D73" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#147D73" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={salesSpark.area} fill="url(#kpiSalesGrad)" />
              <path
                d={salesSpark.line}
                fill="none"
                stroke="#147D73"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </button>

        {/* KPI 2: Products & Verification */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.INVENTORY)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--success-bg)] text-[var(--success)]">
                <Package className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Catalogue Tracked
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
              {verifiedCount} Verified
            </span>
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[24px] leading-[30px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] tabular-nums">
                {merchantProducts.length}
              </p>
              <p className="mt-1 truncate text-[12px] font-medium text-[var(--success)] tabular-nums">
                {merchantProducts.length > 0
                  ? `${verifiedPct}% physically counted`
                  : 'Add fast-moving items'}
              </p>
            </div>
            <svg viewBox="0 0 112 38" className="h-10 w-28 shrink-0" aria-hidden="true">
              <defs>
                <linearGradient id="kpiStockGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#16845B" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#16845B" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={stockSpark.area} fill="url(#kpiStockGrad)" />
              <path
                d={stockSpark.line}
                fill="none"
                stroke="#16845B"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </button>

        {/* KPI 3: Confirmed Orders / Deliveries */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.PURCHASES)}
          className="group flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
                <Truck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                Deliveries &amp; Receipts
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
              {awaitingDeliveryCount} Pending
            </span>
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[24px] leading-[30px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] tabular-nums">
                {rangePurchases.length}
              </p>
              <p className="mt-1 truncate text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                {rangePurchasesTotal > 0
                  ? `${formatMaybeMaskedCurrency(rangePurchasesTotal, activeMerchant.currency, balancesHidden)} received`
                  : `${awaitingDeliveryCount} awaiting confirmation`}
              </p>
            </div>
            <svg viewBox="0 0 112 38" className="h-10 w-28 shrink-0" aria-hidden="true">
              <defs>
                <linearGradient id="kpiOrdersGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#17212F" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#17212F" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={orderSpark.area} fill="url(#kpiOrdersGrad)" />
              <path
                d={orderSpark.line}
                fill="none"
                stroke="#17212F"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </button>
      </div>

      {/* Quick Operations Bar */}
      <div className="flex flex-wrap items-center gap-2">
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
          leftIcon={<Mic className="h-4 w-4 text-[var(--accent)]" />}
          onClick={() => navigate(ROUTES.VOICE_NOTES)}
        >
          Voice notes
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

      {/* Main NovaDesk-inspired Bento Overview Grid (100% Sticksmartix Teal + Real Records) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left Column: Weekly Activity Calendar Strip + Stock & Payment Progress */}
        <div className="flex flex-col gap-5 xl:col-span-4">
          {/* Weekly Activity Strip Card */}
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Weekly Operations
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate(ROUTES.TIMELINE)}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                Timeline →
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Current week counter activity &amp; closeout status
            </p>

            <div className="mt-4 grid grid-cols-7 gap-1.5">
              {weekStrip.map((day) => (
                <button
                  key={day.dayKey}
                  type="button"
                  onClick={() => navigate(ROUTES.CLOSEOUT)}
                  className={`flex min-h-[64px] flex-col items-center justify-center rounded-[10px] border px-1 py-2 text-center transition-colors cursor-pointer ${
                    day.isToday
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : day.isClosed
                      ? 'border-[var(--success)]/30 bg-[var(--success-bg)]/60 text-[var(--text-primary)]'
                      : 'border-[var(--border)] bg-[var(--app-bg)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <span className={`text-[10px] font-medium ${day.isToday ? 'text-white/85' : ''}`}>
                    {day.shortDay}
                  </span>
                  <span className="mt-0.5 text-[14px] font-semibold tabular-nums">
                    {day.dateNum}
                  </span>
                  <span
                    className={`mt-1 text-[9px] font-medium ${
                      day.isToday
                        ? 'text-white'
                        : day.isClosed
                        ? 'text-[var(--success)]'
                        : day.hasSale
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    {day.isClosed ? 'Closed' : day.hasSale ? 'Active' : '—'}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px]">
              <span className="truncate text-[var(--text-secondary)]">
                End-of-day cash drawer &amp; stock audit
              </span>
              <button
                type="button"
                onClick={() => navigate(ROUTES.CLOSEOUT)}
                className="shrink-0 font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Open closeout
              </button>
            </div>
          </Card>

          {/* Stock Verification Progress & Payment Channel Donut Card */}
          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Target &amp; Payment Mix
              </h2>
              <button
                type="button"
                onClick={() => navigate(ROUTES.STOCKTAKE_NEW)}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                Stocktake
              </button>
            </div>

            <div className="mt-3 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[var(--text-secondary)]">
                  Verified Inventory
                </span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {verifiedPct}% ({verifiedCount}/{merchantProducts.length})
                </span>
              </div>
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
                role="progressbar"
                aria-valuenow={verifiedPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Catalogue verified percentage"
              >
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  style={{ width: `${verifiedPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-tertiary)] tabular-nums">
                <span>{estimatedCount} Estimated</span>
                <span>{unknownCount} Unknown</span>
              </div>
            </div>

            {/* Payment Breakdown Donut */}
            <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90" aria-hidden="true">
                  <circle
                    cx="50"
                    cy="50"
                    r={donutRadius}
                    fill="none"
                    stroke="var(--surface-muted)"
                    strokeWidth="12"
                  />
                  {paymentMix.total > 0 &&
                    paymentMix.segments
                      .filter((s) => s.amount > 0)
                      .map((seg) => {
                        const frac = seg.amount / paymentMix.total;
                        const dash = frac * donutCirc;
                        const offset = -cumulativeFraction * donutCirc;
                        cumulativeFraction += frac;
                        return (
                          <circle
                            key={seg.label}
                            cx="50"
                            cy="50"
                            r={donutRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="12"
                            strokeDasharray={`${dash} ${donutCirc}`}
                            strokeDashoffset={offset}
                            strokeLinecap="butt"
                          />
                        );
                      })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-medium text-[var(--text-tertiary)]">
                    Total
                  </span>
                  <span className="max-w-[74px] truncate text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatCurrency(paymentMix.total, activeMerchant.currency)}
                  </span>
                </div>
              </div>

              <div className="w-full flex-1 space-y-2 text-[12px]">
                {paymentMix.segments.map((seg) => (
                  <div key={seg.label} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      {seg.label}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {seg.pct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Dual Bar Chart + Bottom Row (Top Products + Upgrade Dark-Teal Card) */}
        <div className="flex flex-col gap-5 xl:col-span-8">
          {/* Interactive Bar Chart Card */}
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] leading-[22px] font-semibold text-[var(--text-primary)]">
                  Sales &amp; Stock Receipts Overview
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {formatCurrency(rangeSalesTotal, activeMerchant.currency)} sales ·{' '}
                  {formatCurrency(rangePurchasesTotal, activeMerchant.currency)} received stock
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-3 text-[11px] text-[var(--text-secondary)] sm:flex">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#147D73]" aria-hidden="true" />
                    Sales
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#9ECAC5]" aria-hidden="true" />
                    Deliveries
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Chart view toggle"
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
              </div>
            </div>

            {trendView === 'chart' ? (
              <div className="mt-5">
                {rangeSales.length === 0 && rangePurchases.length === 0 ? (
                  <div className="flex h-48 flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-4 text-center">
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      No sales or confirmed deliveries in this period yet
                    </p>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      Record your first sale or confirm a supplier invoice to populate the chart.
                    </p>
                  </div>
                ) : (
                  <div className="relative pt-4">
                    <div className="grid h-48 items-end gap-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(${barSeries.length}, minmax(0, 1fr))` }}>
                      {barSeries.map((bucket, idx) => {
                        const saleHeightPct =
                          bucket.salesAmount > 0
                            ? Math.max(Math.round((bucket.salesAmount / maxBarValue) * 100), 8)
                            : 4;
                        const purchaseHeightPct =
                          bucket.purchaseAmount > 0
                            ? Math.max(Math.round((bucket.purchaseAmount / maxBarValue) * 100), 8)
                            : 4;
                        const isHovered = hoveredBucketIdx === idx;

                        return (
                          <div
                            key={bucket.dayKey}
                            onMouseEnter={() => setHoveredBucketIdx(idx)}
                            onMouseLeave={() => setHoveredBucketIdx(null)}
                            onClick={() => setHoveredBucketIdx(isHovered ? null : idx)}
                            className="relative flex h-full flex-col items-center justify-end gap-2 cursor-pointer"
                          >
                            {isHovered && (
                              <div className="absolute -top-3 z-10 whitespace-nowrap rounded-[8px] border border-[var(--border)] bg-[#17212F] px-2.5 py-1.5 text-[11px] text-white shadow-[var(--shadow-elevated)] tabular-nums">
                                <p className="font-semibold">{bucket.label}</p>
                                <p className="text-[#5BD4C8]">
                                  Sales: {formatCurrency(bucket.salesAmount, activeMerchant.currency)}
                                </p>
                                <p className="text-white/80">
                                  Stock: {formatCurrency(bucket.purchaseAmount, activeMerchant.currency)}
                                </p>
                              </div>
                            )}

                            <div className="flex h-36 w-full items-end justify-center gap-1">
                              <div
                                className={`w-full max-w-[16px] rounded-t-[5px] transition-all duration-200 ${
                                  bucket.salesAmount > 0
                                    ? isHovered
                                      ? 'bg-[#10685F]'
                                      : 'bg-[#147D73]'
                                    : 'bg-[var(--surface-muted)]'
                                }`}
                                style={{ height: `${saleHeightPct}%` }}
                                title={`${bucket.label} Sales: ${formatCurrency(bucket.salesAmount, activeMerchant.currency)}`}
                              />
                              <div
                                className={`w-full max-w-[16px] rounded-t-[5px] transition-all duration-200 ${
                                  bucket.purchaseAmount > 0
                                    ? 'bg-[#9ECAC5]'
                                    : 'bg-[var(--surface-muted)]'
                                }`}
                                style={{ height: `${purchaseHeightPct}%` }}
                                title={`${bucket.label} Stock Received: ${formatCurrency(bucket.purchaseAmount, activeMerchant.currency)}`}
                              />
                            </div>
                            <span className="max-w-full truncate text-[11px] text-[var(--text-tertiary)]">
                              {bucket.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 text-right font-medium">Orders</th>
                      <th className="px-3 py-2 text-right font-medium">Sales value</th>
                      <th className="px-3 py-2 text-right font-medium">Stock received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {barSeries.map((row) => (
                      <tr key={row.dayKey}>
                        <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{row.label}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                          {row.salesCount}
                        </td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums text-[var(--text-primary)]">
                          {row.salesAmount > 0
                            ? formatCurrency(row.salesAmount, activeMerchant.currency)
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                          {row.purchaseAmount > 0
                            ? formatCurrency(row.purchaseAmount, activeMerchant.currency)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Bottom Split: Top Products / Attention + Upgrade Dark-Teal Card */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <Card padding="none" className="h-full">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
                  <div className="flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setProductTab('top')}
                      className={`min-h-[30px] rounded-[6px] px-3 text-[12px] font-medium cursor-pointer ${
                        productTab === 'top'
                          ? 'bg-[var(--surface)] font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Top Products
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductTab('attention')}
                      className={`min-h-[30px] rounded-[6px] px-3 text-[12px] font-medium cursor-pointer ${
                        productTab === 'attention'
                          ? 'bg-[var(--surface)] font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Needs Attention ({attentionList.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.INVENTORY)}
                    className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    See all →
                  </button>
                </div>

                {productTab === 'top' ? (
                  topSellingProducts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
                      <p className="text-[13px] font-medium text-[var(--text-primary)]">
                        No ranked product sales in this period yet
                      </p>
                      <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                        Top moving products will appear automatically once counter sales are recorded.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wide text-[var(--text-tertiary)]">
                            <th className="px-5 py-2.5 font-medium">Product</th>
                            <th className="px-3 py-2.5 text-right font-medium">Sold</th>
                            <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {topSellingProducts.map((row) => (
                            <tr
                              key={`${row.productId}-${row.name}`}
                              onClick={() =>
                                row.productId && navigate(buildInventoryDetailRoute(row.productId))
                              }
                              className="transition-colors hover:bg-[var(--surface-muted)]/50 cursor-pointer"
                            >
                              <td className="px-5 py-3 font-medium text-[var(--text-primary)]">
                                {row.name}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-[var(--text-secondary)]">
                                {row.qtyLabel}
                              </td>
                              <td className="px-5 py-3 text-right font-semibold tabular-nums text-[var(--accent)]">
                                {formatCurrency(row.revenue, activeMerchant.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : attentionList.length === 0 ? (
                  <div className="flex items-center gap-2.5 px-5 py-10 text-[13px] text-[var(--text-secondary)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                    <span>No low-stock or unverified items needing attention.</span>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {attentionList.slice(0, 5).map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate(buildInventoryDetailRoute(item.id))}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-[var(--surface-muted)]/60 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                              {item.status.confidence === 'Unknown'
                                ? 'Needs counting'
                                : `Expected: ${formatQuantity(item.expectedQuantity, item.baseUnit)}`}{' '}
                              · {formatDate(item.status.lastVerifiedAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {item.status.confidence === 'Unknown' ? (
                              <Badge variant="warning">Needs count</Badge>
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

            {/* Dark-Teal Upgrade / Trial Action Card */}
            <div className="lg:col-span-4">
              <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-[14px] bg-gradient-to-br from-[#17212F] via-[#123A3B] to-[#147D73] p-5 text-white">
                <div className="relative z-10">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] uppercase text-[#6EE2D6]">
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    {entitlement.isTrialing
                      ? trialCountdown
                        ? `Trial · Day ${trialCountdown.currentDay}/${trialCountdown.totalDays} · ${trialCountdown.label}`
                        : `Trial · ${entitlement.trialDaysRemaining ?? 0}d remaining`
                      : entitlement.isPaidActive
                      ? `${entitlement.planName} Active`
                      : entitlement.reasonCode === 'SUBSCRIPTION_REQUIRED'
                      ? 'Subscription Required'
                      : 'Subscription Needed'}
                  </span>
                  <h3
                    style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                    className="mt-2 text-[20px] leading-[26px] font-semibold text-white"
                  >
                    {entitlement.isPaidActive
                      ? 'Scale Every Store Branch'
                      : 'Grow Your Shop Faster'}
                  </h3>
                  <p className="mt-1.5 text-[12px] leading-[18px] text-white/80">
                    {entitlement.isPaidActive
                      ? 'Compare plans, monthly/annual savings (10× annual = 2 months free), or Sticksmartix scan limits.'
                      : 'Unlock multi-store branches, team permissions & Sticksmartix shelf/invoice scans via Paystack.'}
                  </p>
                </div>

                {/* Decorative upward trend line in dark-teal */}
                <svg
                  viewBox="0 0 220 70"
                  className="pointer-events-none my-3 h-14 w-full opacity-80"
                  aria-hidden="true"
                >
                  <path
                    d="M 8 58 L 56 38 L 96 48 L 154 22 L 208 10"
                    fill="none"
                    stroke="#5BD4C8"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M 192 8 L 210 9 L 204 26"
                    fill="none"
                    stroke="#5BD4C8"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                {can('billing.manage') ? (
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.BILLING)}
                    className="relative z-10 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[10px] bg-white px-4 text-[13px] font-semibold text-[#17212F] transition-colors hover:bg-[#EBF5F4] cursor-pointer"
                  >
                    <span>{entitlement.isPaidActive ? 'Manage Plan' : 'Upgrade Now'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <span className="relative z-10 text-[11px] text-white/75">
                    Managed by your business owner
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Empty Business Clean Start Checklist OR Full Daily Business Calculator */}
      {isNewEmptyBusiness ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
              Clean workspace ready for {activeMerchant.name}
            </h2>
            <Badge variant="neutral">Data status: No records yet</Badge>
          </div>
          <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            No products, sales, stock receipts, or expenses have been recorded yet. Follow the 4 quick steps below or start the interactive training tour anytime.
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
                className="flex flex-col justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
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
          {/* Full Interactive Daily Business Calculator */}
          <DailyBusinessCalculator />

          {/* Timeline + Recent Stock Movements Audit Grid */}
          <div className="grid grid-cols-1 gap-5 min-[1200px]:grid-cols-12">
            <div className="min-[1200px]:col-span-6">
              <Card padding="none">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                  <div>
                    <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
                      Daily activity timeline
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Latest sales, receipts, expenses, and closeout events
                    </p>
                  </div>
                  <Button variant="tertiary" size="sm" onClick={() => navigate(ROUTES.TIMELINE)}>
                    Full timeline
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
                              {ev.businessDate} · {ev.recordedBy} · {formatDateTime(ev.recordedAt)}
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
                        className="flex items-center justify-between gap-3 px-5 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {mov.productName}
                          </p>
                          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            {mov.reason} · {mov.reference} · {formatRelativeDate(mov.recordedAt)}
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
        </>
      )}

      {/* Community Testimonials & Feedback */}
      <Card>
        <TestimonialsMarquee
          compact
          title="Shop owner testimonials"
          subtitle="Live ratings and stories from Sticksmartix users. Share yours anytime."
          onLeaveFeedback={() => setFeedbackOpen(true)}
          ctaLabel="Rate & share feedback"
        />
      </Card>

      {/* Interactive New User Step-by-Step Training Modal */}
      <NewUserTrainingModal
        open={trainingOpen}
        merchantName={activeMerchant.name}
        userName={user?.name}
        onClose={handleCloseTraining}
        onNavigateRoute={(route) => navigate(route)}
      />

      <VoiceNoteModal
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
      />

      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        uid={user?.id}
        defaultAuthorName={user?.name || ''}
        defaultAuthorAvatarUrl={user?.avatarUrl || ''}
        defaultBusinessName={activeMerchant.name}
        defaultRoleLabel={user?.role || 'Shop owner'}
      />
    </div>
  );
}
