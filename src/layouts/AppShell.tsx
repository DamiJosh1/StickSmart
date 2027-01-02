import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck2,
  ClipboardCheck,
  Clock,
  LayoutDashboard,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Truck,
  WifiOff,
} from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useAppStore } from '../hooks/useAppStore';
import { useLiveNow } from '../hooks/useLiveNow';
import { t } from '../i18n/language';
import { authService } from '../services/authService';
import { settingsService } from '../services/settingsService';
import { Button } from '../components/Button';
import { ROUTES } from '../routes/routes';
import { useToast } from '../app/ToastContext';
import { computeTrialCountdown } from '../shared';

const SIDEBAR_STORAGE_KEY = 'sticksmart_sidebar_collapsed';

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [retrying, setRetrying] = useState(false);
  const {
    user,
    connectionStatus,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
    activeMerchant,
    effectiveSubscription,
    entitlement,
    platformSettings,
    serverTimeOffsetMs,
    isReadOnly,
    isDemoMode,
    isPlatformAdmin,
    workspaceSyncError,
    language,
  } = useAppStore();
  const [retryingWorkspaceLoad, setRetryingWorkspaceLoad] = useState(false);
  const liveNowMs = useLiveNow(serverTimeOffsetMs);
  const trialCountdown = entitlement.isTrialing
    ? computeTrialCountdown(
        effectiveSubscription?.trialStartedAt,
        effectiveSubscription?.trialExpiresAt,
        liveNowMs,
        platformSettings.trialDays
      )
    : null;
  const { showToast } = useToast();

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  const mId = activeMerchant?.id ?? '';
  const countSyncState = (target: 'Sync failed' | 'Pending sync') =>
    !mId
      ? 0
      : sales.filter((s) => s.merchantId === mId && s.syncState === target).length +
        unallocatedSales.filter((u) => u.merchantId === mId && u.syncState === target).length +
        customerPayments.filter((p) => p.merchantId === mId && p.syncState === target).length +
        purchases.filter((p) => p.merchantId === mId && p.syncState === target).length +
        expenses.filter((e) => e.merchantId === mId && e.syncState === target).length +
        refunds.filter((r) => r.merchantId === mId && r.syncState === target).length +
        stockLosses.filter((l) => l.merchantId === mId && l.syncState === target).length;

  const failedTotal = countSyncState('Sync failed');
  const pendingTotal = countSyncState('Pending sync');

  const handleRetrySync = async () => {
    setRetrying(true);
    try {
      const res = await settingsService.syncPendingTransactions();
      if (res.failedCount > 0) {
        showToast({
          variant: 'error',
          title: 'Sync still failing',
          description:
            'Clear the simulated sync failure toggle in header connection status to complete sync.',
        });
      } else {
        showToast({
          variant: 'success',
          title: 'Sync completed',
          description: `${res.syncedCount} transaction(s) synced cleanly without duplication.`,
        });
      }
    } finally {
      setRetrying(false);
    }
  };

  const canCloseDay = user?.role === 'Owner' || user?.role === 'Manager';

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)]">
      <Sidebar
        drawerOpen={drawerOpen}
        onCloseDrawer={() => setDrawerOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      />

      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? 'min-[1200px]:pl-[72px]' : 'min-[1200px]:pl-[248px]'
        }`}
      >
        <Topbar onOpenDrawer={() => setDrawerOpen(true)} />

        {workspaceSyncError && (
          <div
            role="alert"
            className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--warning)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{workspaceSyncError}</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={retryingWorkspaceLoad}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={async () => {
                setRetryingWorkspaceLoad(true);
                try {
                  await authService.retryWorkspaceSync();
                } finally {
                  setRetryingWorkspaceLoad(false);
                }
              }}
            >
              Retry
            </Button>
          </div>
        )}

        {connectionStatus === 'Offline' && (
          <div
            role="status"
            className="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--warning)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                You're offline.
                {pendingTotal > 0 ? ` ${pendingTotal} pending record(s) saved on this device. ` : ' '}
                New sales, expenses, and stock deliveries remain available locally.
              </span>
            </div>
          </div>
        )}

        {failedTotal > 0 && connectionStatus !== 'Offline' && (
          <div
            role="alert"
            className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--danger)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {failedTotal} pending transaction(s) failed to sync. Retrying will not duplicate
                records.
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={retrying}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={handleRetrySync}
            >
              Retry sync
            </Button>
          </div>
        )}

        {failedTotal === 0 && pendingTotal > 0 && connectionStatus !== 'Offline' && (
          <div
            role="status"
            className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2 text-[13px] leading-[18px] text-[var(--warning)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {pendingTotal} offline record(s) queued for sync.
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={retrying}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={handleRetrySync}
            >
              Sync now
            </Button>
          </div>
        )}

        {!isDemoMode && isReadOnly && (
          <div
            role="alert"
            className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--danger)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {entitlement.reasonMessage ||
                  'Subscription inactive. Workspace is in read-only mode, records are preserved and CSV exports remain open.'}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[12px] font-semibold">
              <Link to={ROUTES.REPORTS} className="underline hover:opacity-80">
                Export data
              </Link>
              <Link
                to={ROUTES.BILLING}
                className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--surface)] px-2.5 py-1 text-[var(--danger)] hover:bg-[var(--surface-muted)]"
              >
                Restore access
              </Link>
            </div>
          </div>
        )}

        {!isDemoMode && !isReadOnly && entitlement.isInGracePeriod && (
          <div
            role="status"
            className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2 text-[13px] leading-[18px] text-[var(--warning)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Renewal payment past due, {entitlement.graceDaysRemaining} day(s) left in grace
                period before read-only mode starts.
              </span>
            </div>
            <Link
              to={ROUTES.BILLING}
              className="rounded-[6px] border border-[var(--warning)]/40 bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warning)] hover:bg-[var(--surface-muted)]"
            >
              Renew subscription
            </Link>
          </div>
        )}

        {!isDemoMode && !isReadOnly && !isPlatformAdmin && entitlement.isTrialing && (
          <div
            role="status"
            className="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent-pale)] px-4 py-1.5 text-[12px] leading-[18px] text-[var(--accent)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                7-day free trial (full access, no card required):{' '}
                <strong>
                  {trialCountdown
                    ? `Day ${trialCountdown.currentDay} of ${trialCountdown.totalDays} · ${trialCountdown.label}`
                    : `${entitlement.trialDaysRemaining ?? platformSettings.trialDays} day(s) remaining`}
                </strong>
                .
              </span>
            </div>
            <Link to={ROUTES.BILLING} className="font-semibold underline hover:opacity-80">
              Choose package
            </Link>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 md:pb-6 min-[1200px]:px-8 min-[1200px]:py-7">
          <div key={location.pathname} className="animate-route-enter">
            {children}
          </div>
        </main>

        {/* Mobile bottom quick-action bar (360px+ touch targets) */}
        <nav
          aria-label="Mobile quick actions"
          className="print-hide fixed inset-x-0 bottom-0 z-20 flex items-center justify-around border-t border-[var(--border)] bg-[var(--surface)] px-1 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:hidden"
        >
          <NavLink
            to={ROUTES.DASHBOARD}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[8px] px-1 text-[10.5px] font-medium ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <LayoutDashboard className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="mt-0.5 truncate">{t(language, 'mobile.today')}</span>
          </NavLink>
          <NavLink
            to={ROUTES.SALES_NEW}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[8px] px-1 text-[10.5px] font-medium ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <ShoppingBag className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="mt-0.5 truncate">{t(language, 'mobile.sale')}</span>
          </NavLink>
          <NavLink
            to={ROUTES.PURCHASES_NEW}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[8px] px-1 text-[10.5px] font-medium ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <Truck className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="mt-0.5 truncate">{t(language, 'mobile.receive')}</span>
          </NavLink>
          <NavLink
            to={ROUTES.REPORTS}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[8px] px-1 text-[10.5px] font-medium ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <BarChart3 className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="mt-0.5 truncate">Analysis</span>
          </NavLink>
          <NavLink
            to={canCloseDay ? ROUTES.CLOSEOUT : ROUTES.RECONCILIATION}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-1 flex-col items-center justify-center rounded-[8px] px-1 text-[10.5px] font-medium ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            {canCloseDay ? (
              <CalendarCheck2 className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <ClipboardCheck className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
            <span className="mt-0.5 truncate">
              {canCloseDay ? t(language, 'mobile.closeout') : t(language, 'mobile.check')}
            </span>
          </NavLink>
        </nav>
      </div>
    </div>
  );
}
