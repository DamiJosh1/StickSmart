import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Search,
  Settings,
  Shield,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BrandWordmark } from '../components/BrandWordmark';
import { IconButton } from '../components/IconButton';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { QuickStockLookupModal } from '../components/QuickStockLookupModal';
import { UserAvatar } from '../components/UserAvatar';
import { ConnectionStatusIndicator } from '../components/StatusIndicator';
import { useAppStore } from '../hooks/useAppStore';
import { LANGUAGE_OPTIONS, t, type AppLanguage } from '../i18n/language';
import { ROUTE_TITLES, ROUTES } from '../routes/routes';
import { authService } from '../services/authService';
import { setAppLanguage, setStoreState, toggleBalancesHidden } from '../services/dataStore';
import { getComputedNotifications } from '../services/notificationService';
import { settingsService } from '../services/settingsService';
import { formatDate, formatRelativeDate } from '../utils/formatters';
import { computeContinuousBalance } from '../calculations/continuousBalance';
import { formatMaybeMaskedKobo } from '../utils/stockValuation';
import { useToast } from '../app/ToastContext';

export interface TopbarProps {
  onOpenDrawer: () => void;
}

export function Topbar({ onOpenDrawer }: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const store = useAppStore();
  const {
    user,
    activeMerchant,
    activeStore,
    isDemoMode,
    isPlatformAdmin,
    can,
    connectionStatus,
    simulateSyncFailure,
    sales,
    products,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    moneyEntries,
    refunds,
    stockLosses,
    balancesHidden,
    language,
  } = store;

  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [stockWorthOpen, setStockWorthOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const syncRef = useRef<HTMLDivElement>(null);
  const stockWorthRef = useRef<HTMLDivElement>(null);
  const mobileStockRef = useRef<HTMLDivElement>(null);
  const stockWorthPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (accountRef.current && !accountRef.current.contains(target)) setAccountOpen(false);
      if (syncRef.current && !syncRef.current.contains(target)) setSyncOpen(false);
      const clickedDesktopStock = stockWorthRef.current?.contains(target) ?? false;
      const clickedMobileStock = mobileStockRef.current?.contains(target) ?? false;
      const clickedPopover = stockWorthPopoverRef.current?.contains(target) ?? false;
      if (!clickedDesktopStock && !clickedMobileStock && !clickedPopover) {
        setStockWorthOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setAccountOpen(false);
        setSyncOpen(false);
        setStockWorthOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLookupOpen((v) => !v);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const mId = activeMerchant?.id ?? '';
  const merchantNotifs = mId ? getComputedNotifications(store, mId) : [];
  const unreadNotifs = merchantNotifs.filter((n) => !n.read);
  const hasHighPriority = unreadNotifs.some((n) => n.priority === 'high');

  const pendingCount = !mId
    ? 0
    : sales.filter((s) => s.merchantId === mId && s.syncState !== 'Synced').length +
      unallocatedSales.filter((u) => u.merchantId === mId && u.syncState !== 'Synced').length +
      customerPayments.filter((p) => p.merchantId === mId && p.syncState !== 'Synced').length +
      purchases.filter((p) => p.merchantId === mId && p.syncState !== 'Synced').length +
      expenses.filter((e) => e.merchantId === mId && e.syncState !== 'Synced').length +
      refunds.filter((r) => r.merchantId === mId && r.syncState !== 'Synced').length +
      stockLosses.filter((l) => l.merchantId === mId && l.syncState !== 'Synced').length;

  const merchantProducts = mId ? products.filter((p) => p.merchantId === mId) : [];
  const merchantSales = mId ? sales.filter((s) => s.merchantId === mId) : [];
  const merchantUnallocated = mId ? unallocatedSales.filter((u) => u.merchantId === mId) : [];
  const merchantPayments = mId ? customerPayments.filter((p) => p.merchantId === mId) : [];
  const merchantPurchases = mId ? purchases.filter((p) => p.merchantId === mId) : [];
  const merchantExpenses = mId ? expenses.filter((e) => e.merchantId === mId) : [];
  const merchantMoneyEntries = mId ? moneyEntries.filter((e) => e.merchantId === mId) : [];
  const merchantRefunds = mId ? refunds.filter((r) => r.merchantId === mId) : [];
  const merchantStockLosses = mId ? stockLosses.filter((l) => l.merchantId === mId) : [];
  const continuous = computeContinuousBalance({
    products: merchantProducts,
    sales: merchantSales,
    unallocatedSales: merchantUnallocated,
    customerPayments: merchantPayments,
    purchases: merchantPurchases,
    expenses: merchantExpenses,
    moneyEntries: merchantMoneyEntries,
    refunds: merchantRefunds,
    stockLosses: merchantStockLosses,
    timezone: activeMerchant?.timezone || 'Africa/Lagos',
    stockLossReducesOperatingResult: Boolean(
      activeMerchant?.preferences.stockLossReducesOperatingResult
    ),
  });
  const stockValuation = continuous.stockValuation;
  const currency = activeMerchant?.currency ?? 'NGN';
  const canViewCost = user?.role !== 'Staff' || can('reports.view');

  const matchedTitle =
    ROUTE_TITLES[location.pathname] ??
    (location.pathname.startsWith('/inventory/')
      ? 'Product details'
      : location.pathname.startsWith('/sales/')
      ? 'Sale record'
      : location.pathname.startsWith('/purchases/')
      ? 'Purchase receipt'
      : location.pathname.startsWith('/suppliers/')
      ? 'Supplier details'
      : 'Sticksmartix');

  const handleToggleOffline = async () => {
    if (connectionStatus === 'Offline') {
      const res = await settingsService.syncPendingTransactions();
      if (res.failedCount > 0) {
        showToast({
          variant: 'error',
          title: 'Sync failed for pending items',
          description: `${res.failedCount} item(s) could not sync. Open sync status to retry.`,
        });
      } else if (res.syncedCount > 0) {
        showToast({
          variant: 'success',
          title: 'Pending changes synced',
          description: `${res.syncedCount} offline record(s) synced cleanly.`,
        });
      }
    } else {
      setStoreState((prev) => ({ ...prev, connectionStatus: 'Offline' }));
      showToast({
        variant: 'info',
        title: 'Offline mode enabled',
        description: 'New sales, expenses, and receipts will queue locally as Pending sync.',
      });
    }
  };

  const handleSignOut = async () => {
    setAccountOpen(false);
    await authService.logout();
    navigate(ROUTES.LOGIN);
  };

  const renderStockWorthControl = (mobile: boolean) => (
    <div className={mobile ? 'relative sm:hidden' : 'relative hidden sm:block'} ref={mobile ? undefined : stockWorthRef}>
      <button
        type="button"
        onClick={() => setStockWorthOpen((v) => !v)}
        aria-expanded={stockWorthOpen}
        aria-label="Shop financial position"
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[var(--border)] bg-[var(--accent-pale)]/60 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer ${
          mobile ? 'min-h-[38px] px-2.5' : 'min-h-[36px] px-2.5'
        }`}
      >
        <Package className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span className={mobile ? 'sr-only' : 'hidden xl:inline text-[var(--text-secondary)]'}>
          Cash:
        </span>
        <span
          className={`font-semibold tabular-nums ${
            continuous.availableCash.totalKobo < 0
              ? 'text-[var(--danger)]'
              : 'text-[var(--accent)]'
          }`}
        >
          {formatMaybeMaskedKobo(continuous.availableCash.totalKobo, currency, balancesHidden, {
            compact: true,
          })}
        </span>
      </button>
    </div>
  );

  const stockWorthPopover = stockWorthOpen && (
    <div
      ref={stockWorthPopoverRef}
      className="animate-dialog-in fixed inset-x-3 top-[68px] z-30 max-h-[82vh] overflow-y-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-elevated)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[13px] font-semibold text-[var(--text-primary)]">
            Shop Financial Snapshot
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Goods, cash, capital, profit, and expenses kept strictly separate.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleBalancesHidden}
          aria-label={balancesHidden ? t(language, 'topbar.showBalances') : t(language, 'topbar.hideBalances')}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {balancesHidden ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3 text-[12px]">
        {/* 1. Total Worth of Goods */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">Total Worth of Goods</span>
            <span className="font-bold tabular-nums text-[var(--text-primary)]">
              {formatMaybeMaskedKobo(
                stockValuation.retailValueKobo ?? stockValuation.primaryValueKobo,
                currency,
                balancesHidden,
                { incompleteLabel: t(language, 'topbar.notSet') }
              )}
            </span>
          </div>
          {canViewCost && (
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
              <span>Cost value of remaining stock</span>
              <span className="font-medium tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(stockValuation.costValueKobo, currency, balancesHidden, {
                  incompleteLabel: t(language, 'topbar.costNotSet'),
                })}
              </span>
            </div>
          )}
        </div>

        {/* 2. Total Cash Available (Cash + POS + Bank transfers) */}
        <div className="rounded-[8px] border border-[var(--accent)]/25 bg-[var(--accent-pale)]/45 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">Total Cash Available</span>
            <span
              className={`font-bold tabular-nums ${
                continuous.availableCash.totalKobo < 0 ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
              }`}
            >
              {formatMaybeMaskedKobo(continuous.availableCash.totalKobo, currency, balancesHidden)}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-[10px]">
            <div className="rounded bg-[var(--surface)] px-1.5 py-1">
              <span className="text-[var(--text-tertiary)]">Cash</span>
              <p className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.cashKobo, currency, balancesHidden, { compact: true })}
              </p>
            </div>
            <div className="rounded bg-[var(--surface)] px-1.5 py-1">
              <span className="text-[var(--text-tertiary)]">Transfer</span>
              <p className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.transferKobo, currency, balancesHidden, { compact: true })}
              </p>
            </div>
            <div className="rounded bg-[var(--surface)] px-1.5 py-1">
              <span className="text-[var(--text-tertiary)]">POS</span>
              <p className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.posKobo, currency, balancesHidden, { compact: true })}
              </p>
            </div>
          </div>
        </div>

        {/* 3. Capital & 4. Total Profit */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-2">
            <span className="text-[11px] text-[var(--text-secondary)]">Capital remaining</span>
            <p className="mt-0.5 text-[13px] font-bold tabular-nums text-[var(--text-primary)]">
              {continuous.hasRecordedCapital
                ? formatMaybeMaskedKobo(continuous.remainingCapitalKobo, currency, balancesHidden, { compact: true })
                : 'Set in Money'}
            </p>
          </div>
          <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-2">
            <span className="text-[11px] text-[var(--text-secondary)]">Total Profit</span>
            <p
              className={`mt-0.5 text-[13px] font-bold tabular-nums ${
                continuous.totalProfitKobo === null
                  ? 'text-[var(--text-secondary)]'
                  : continuous.totalProfitKobo < 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--success)]'
              }`}
            >
              {continuous.totalProfitKobo !== null
                ? formatMaybeMaskedKobo(continuous.totalProfitKobo, currency, balancesHidden, { compact: true })
                : 'Add costs'}
            </p>
          </div>
        </div>

        {/* 5. Expenses */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Expenses ({continuous.expenseCount})
            </span>
            <span className="font-bold tabular-nums text-[var(--danger)]">
              {balancesHidden
                ? '••••••'
                : continuous.totalExpensesKobo > 0
                ? `−${formatMaybeMaskedKobo(continuous.totalExpensesKobo, currency, false)}`
                : formatMaybeMaskedKobo(0, currency, false)}
            </span>
          </div>
          {continuous.recentExpenses.length > 0 && (
            <div className="mt-1.5 space-y-1 border-t border-[var(--border-subtle)] pt-1.5 text-[11px]">
              {continuous.recentExpenses.slice(0, 3).map((exp) => (
                <div key={exp.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-[var(--text-secondary)]">
                    {exp.description} · {formatDate(exp.businessDate)}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums text-[var(--text-primary)]">
                    {formatMaybeMaskedKobo(exp.amountKobo, currency, balancesHidden)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          onClick={() => {
            setStockWorthOpen(false);
            navigate(ROUTES.INVENTORY);
          }}
          className="inline-flex min-h-[34px] flex-1 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          Inventory
        </button>
        <button
          type="button"
          onClick={() => {
            setStockWorthOpen(false);
            navigate(ROUTES.EXPENSES);
          }}
          className="inline-flex min-h-[34px] flex-1 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          Expenses
        </button>
        <button
          type="button"
          onClick={() => {
            setStockWorthOpen(false);
            navigate(ROUTES.MONEY);
          }}
          className="inline-flex min-h-[34px] flex-1 items-center justify-center rounded-[8px] bg-[var(--accent)] px-2 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)] cursor-pointer"
        >
          Money
        </button>
      </div>
    </div>
  );

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3 sm:px-4 md:px-6 min-[1200px]:px-8">
      {/* Left: mobile menu + live balance + eye toggle; tablet/desktop brand & quick-nav tabs */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-3">
        <div className="shrink-0 min-[1200px]:hidden">
          <IconButton label="Open navigation menu" onClick={onOpenDrawer}>
            <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
          </IconButton>
        </div>

        {/* Mobile-only compact live balance + eye toggle right next to menu */}
        {activeMerchant && (
          <div className="flex min-w-0 items-center gap-1 sm:hidden" ref={mobileStockRef}>
            {renderStockWorthControl(true)}
            <IconButton
              label={balancesHidden ? 'Show balances' : 'Hide balances'}
              variant="subtle"
              onClick={toggleBalancesHidden}
              aria-pressed={balancesHidden}
            >
              {balancesHidden ? (
                <EyeOff className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <Eye className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </IconButton>
          </div>
        )}

        <div className="hidden shrink-0 sm:inline-flex min-[1200px]:hidden">
          <BrandWordmark size="sm" />
        </div>
        <span className="hidden sm:inline min-[1200px]:hidden text-[var(--border-strong)]" aria-hidden="true">
          |
        </span>
        <div className="hidden min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-[18px] sm:flex lg:hidden">
          <span className="truncate font-semibold text-[var(--text-primary)]">
            {matchedTitle}
          </span>
          {activeStore && (
            <span className="hidden truncate text-[12px] text-[var(--text-secondary)] md:inline">
              · {activeStore.name}
            </span>
          )}
        </div>

        {/* Desktop quick tabs (NovaDesk rhythm in Sticksmartix teal) */}
        <nav aria-label="Quick sections" className="hidden min-w-0 lg:flex lg:items-center lg:gap-1">
          {[
            { label: t(language, 'nav.overview'), to: ROUTES.DASHBOARD },
            { label: t(language, 'nav.inventory'), to: ROUTES.INVENTORY },
            { label: t(language, 'nav.sales'), to: ROUTES.SALES },
            ...(user?.role !== 'Staff' ? [{ label: t(language, 'nav.reports'), to: ROUTES.REPORTS }] : []),
            ...(can('billing.manage') ? [{ label: t(language, 'nav.billing'), to: ROUTES.BILLING }] : []),
          ].map((tab) => {
            const isTabActive =
              location.pathname === tab.to ||
              (tab.to !== ROUTES.DASHBOARD && location.pathname.startsWith(`${tab.to}/`));
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className={`rounded-[8px] px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                  isTabActive
                    ? 'bg-[var(--accent-pale)] font-semibold text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Right: tablet/desktop language switcher, stock worth, eye, search, sync; mobile keeps only bell & account */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <div className="hidden sm:flex items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-2 min-h-[36px]">
          <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <label htmlFor="header-language-select" className="sr-only">
            {t(language, 'lang.label')}
          </label>
          <select
            id="header-language-select"
            value={language}
            onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
            className="bg-transparent text-[12px] font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {activeMerchant && (
          <div className="relative">
            {renderStockWorthControl(false)}
            {stockWorthPopover}
          </div>
        )}

        <div className="hidden sm:block">
          <IconButton
            label={balancesHidden ? t(language, 'topbar.showBalances') : t(language, 'topbar.hideBalances')}
            variant="subtle"
            onClick={toggleBalancesHidden}
            aria-pressed={balancesHidden}
          >
            {balancesHidden ? (
              <EyeOff className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Eye className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </IconButton>
        </div>

        <button
          type="button"
          onClick={() => setLookupOpen(true)}
          aria-label="Quick stock lookup (Ctrl+K)"
          className="hidden sm:inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 sm:px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
          <span className="hidden md:inline">{t(language, 'topbar.searchStock')}</span>
          <kbd className="hidden xl:inline rounded border border-[var(--border)] bg-[var(--surface)] px-1 text-[10px] text-[var(--text-tertiary)]">
            Ctrl+K
          </kbd>
        </button>

        {/* Connection / Sync Status Control (tablet/desktop header; mobile moves inside Account menu) */}
        <div className="relative hidden sm:block" ref={syncRef}>
          <button
            type="button"
            onClick={() => setSyncOpen((v) => !v)}
            aria-expanded={syncOpen}
            aria-label="Connection and sync status"
            className="inline-flex min-h-[44px] md:min-h-[36px] items-center gap-1.5 rounded-[8px] px-2 hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <ConnectionStatusIndicator status={connectionStatus} />
            {pendingCount > 0 && (
              <span className="text-[12px] font-medium text-[var(--warning)] tabular-nums">
                ({pendingCount})
              </span>
            )}
          </button>

          {syncOpen && (
            <div className="animate-dialog-in absolute right-0 mt-2 w-72 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-elevated)]">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Connection & sync
                </span>
                <ConnectionStatusIndicator status={connectionStatus} />
              </div>
              <p className="mt-1.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                {connectionStatus === 'Offline'
                  ? 'Offline prototype simulation active. Recording sales and receiving stock still work locally.'
                  : `${pendingCount} transaction(s) waiting to sync.`}
              </p>

              <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={handleToggleOffline}
                  className="flex min-h-[38px] w-full items-center justify-between rounded-[8px] border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    {connectionStatus === 'Offline' ? (
                      <Wifi className="h-4 w-4 text-[var(--success)]" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-[var(--warning)]" />
                    )}
                    {connectionStatus === 'Offline' ? 'Reconnect online' : 'Simulate offline'}
                  </span>
                </button>

                <label className="flex items-center justify-between gap-2 px-1 py-1 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                  <span>Simulate sync failure</span>
                  <input
                    type="checkbox"
                    checked={simulateSyncFailure}
                    onChange={(e) =>
                      setStoreState((prev) => ({ ...prev, simulateSyncFailure: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                {pendingCount > 0 && connectionStatus !== 'Offline' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await settingsService.syncPendingTransactions();
                      if (res.failedCount > 0) {
                        showToast({
                          variant: 'error',
                          title: 'Sync failed',
                          description: 'Retry once network/failure simulation is cleared.',
                        });
                      } else {
                        showToast({
                          variant: 'success',
                          title: 'Synced',
                          description: `${res.syncedCount} pending record(s) synced.`,
                        });
                      }
                    }}
                    className="inline-flex min-h-[36px] w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--accent)] px-3 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry sync ({pendingCount})
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Notifications bell */}
        <div className="relative" ref={notifRef}>
          <div className="relative">
            <IconButton
              label="Notifications"
              variant="subtle"
              onClick={() => setNotifOpen((v) => !v)}
              aria-expanded={notifOpen}
            >
              <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
            </IconButton>
            {unreadNotifs.length > 0 && (
              <span
                className={`pointer-events-none absolute top-1.5 right-1.5 h-2 w-2 rounded-full ${
                  hasHighPriority ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'
                }`}
                aria-hidden="true"
              />
            )}
          </div>

          {notifOpen && (
            <div className="animate-dialog-in fixed inset-x-3 top-[68px] z-30 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-elevated)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Notifications
                </span>
                <Link
                  to={ROUTES.NOTIFICATIONS}
                  onClick={() => setNotifOpen(false)}
                  className="text-[12px] font-medium text-[var(--accent)] hover:underline"
                >
                  View all
                </Link>
              </div>
              <div className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto">
                {merchantNotifs.length === 0 ? (
                  <p className="px-4 py-6 text-center text-[13px] text-[var(--text-secondary)]">
                    No notifications yet.
                  </p>
                ) : (
                  merchantNotifs.slice(0, 4).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate(item.actionRoute ?? ROUTES.NOTIFICATIONS);
                      }}
                      className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[var(--text-primary)]">
                          {item.title}
                        </span>
                        {!item.read && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                        )}
                      </div>
                      <p className="line-clamp-2 text-[12px] leading-[17px] text-[var(--text-secondary)]">
                        {item.context}
                      </p>
                      <span className="text-[11px] text-[var(--text-tertiary)]">
                        {formatRelativeDate(item.timestamp)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account Menu */}
        <div className="relative" ref={accountRef}>
          <button
            type="button"
            onClick={() => setAccountOpen((v) => !v)}
            aria-expanded={accountOpen}
            className="inline-flex min-h-[40px] md:min-h-[36px] items-center gap-1.5 sm:gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 sm:px-2.5 py-1 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <span className="relative inline-flex shrink-0">
              <UserAvatar
                src={user?.avatarUrl}
                initials={user?.avatarInitials ?? 'AO'}
                alt={user?.name ?? 'Account'}
                size="xs"
              />
              <span
                aria-hidden="true"
                className={`absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full border border-[var(--surface)] sm:hidden ${
                  connectionStatus === 'Offline'
                    ? 'bg-[var(--warning)]'
                    : connectionStatus === 'Syncing'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--success)]'
                }`}
              />
            </span>
            <span className="hidden max-w-[120px] truncate md:inline">
              {user?.name ?? 'Account'}
            </span>
            <ChevronDown className="hidden h-3.5 w-3.5 text-[var(--text-secondary)] sm:block" aria-hidden="true" />
          </button>

          {accountOpen && (
            <div className="animate-dialog-in absolute right-0 mt-2 w-60 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-elevated)]">
              <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {user?.name}
                </p>
                <p className="truncate text-[12px] text-[var(--text-secondary)]">{user?.email}</p>
                <p className="mt-0.5 text-[11px] font-medium text-[var(--accent)]">
                  Role: {user?.role}
                </p>
              </div>
              <div className="border-b border-[var(--border-subtle)] px-4 py-2 sm:hidden">
                <label
                  htmlFor="mobile-language-select"
                  className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  <Globe className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>{t(language, 'lang.label')}</span>
                </label>
                <select
                  id="mobile-language-select"
                  value={language}
                  onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
                  className="min-h-[36px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="border-b border-[var(--border-subtle)] py-1 sm:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    setLookupOpen(true);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <Search className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{t(language, 'topbar.searchStock')}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setAccountOpen(false);
                    await handleToggleOffline();
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2 px-4 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {connectionStatus === 'Offline' ? (
                      <WifiOff className="h-4 w-4 text-[var(--warning)]" aria-hidden="true" />
                    ) : (
                      <Wifi className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
                    )}
                    <span>
                      {connectionStatus === 'Offline'
                        ? 'Offline · Tap to reconnect'
                        : pendingCount > 0
                        ? `Online · ${pendingCount} pending`
                        : 'Online'}
                    </span>
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  navigate(ROUTES.SETTINGS);
                }}
                className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <User className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>{t(language, 'topbar.profile')}</span>
              </button>
              {can('billing.manage') && (
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    navigate(ROUTES.BILLING);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <CreditCard className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{t(language, 'topbar.billingPlan')}</span>
                </button>
              )}
              {can('business.manage') && (
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    navigate(ROUTES.SETTINGS);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <Settings className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{t(language, 'topbar.businessSettings')}</span>
                </button>
              )}
              {isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    navigate(ROUTES.ADMIN);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  <span>Platform Super Admin</span>
                </button>
              )}
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <PWAInstallButton
                variant="menu-item"
                onBeforeOpen={() => setAccountOpen(false)}
              />
              <button
                type="button"
                onClick={handleSignOut}
                className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{t(language, 'topbar.signOut')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <QuickStockLookupModal open={lookupOpen} onClose={() => setLookupOpen(false)} />
    </header>
  );
}
