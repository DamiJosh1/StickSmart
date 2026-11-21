import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useAppStore } from '../hooks/useAppStore';
import { settingsService } from '../services/settingsService';
import { Button } from '../components/Button';
import { useToast } from '../app/ToastContext';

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
  const { connectionStatus, sales, purchases, activeMerchant } = useAppStore();
  const { showToast } = useToast();

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  const failedSales = sales.filter(
    (s) => s.merchantId === activeMerchant.id && s.syncState === 'Sync failed'
  );
  const failedPurchases = purchases.filter(
    (p) => p.merchantId === activeMerchant.id && p.syncState === 'Sync failed'
  );
  const failedTotal = failedSales.length + failedPurchases.length;

  const handleRetrySync = async () => {
    setRetrying(true);
    try {
      const res = await settingsService.syncPendingTransactions();
      if (res.failedCount > 0) {
        showToast({
          variant: 'error',
          title: 'Sync still failing',
          description: 'Clear the simulated sync failure toggle in header connection status to complete sync.',
        });
      } else {
        showToast({
          variant: 'success',
          title: 'Sync completed',
          description: `${res.syncedCount} transaction(s) synced without duplication.`,
        });
      }
    } finally {
      setRetrying(false);
    }
  };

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

        {connectionStatus === 'Offline' && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--warning)] md:px-6 min-[1200px]:px-8"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                You're offline. New changes will sync when connection returns. Recording sales,
                receiving stock, and stocktakes remain available locally.
              </span>
            </div>
          </div>
        )}

        {failedTotal > 0 && connectionStatus !== 'Offline' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2.5 text-[13px] leading-[18px] text-[var(--danger)] md:px-6 min-[1200px]:px-8"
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

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 min-[1200px]:px-8 min-[1200px]:py-7">
          <div key={location.pathname} className="animate-route-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
