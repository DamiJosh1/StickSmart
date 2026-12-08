import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BrandWordmark } from '../components/BrandWordmark';
import { IconButton } from '../components/IconButton';
import { QuickStockLookupModal } from '../components/QuickStockLookupModal';
import { ConnectionStatusIndicator } from '../components/StatusIndicator';
import { useAppStore } from '../hooks/useAppStore';
import { ROUTE_TITLES, ROUTES } from '../routes/routes';
import { authService } from '../services/authService';
import { setStoreState } from '../services/dataStore';
import { getComputedNotifications } from '../services/notificationService';
import { settingsService } from '../services/settingsService';
import { formatRelativeDate } from '../utils/formatters';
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
    can,
    connectionStatus,
    simulateSyncFailure,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
  } = store;

  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const syncRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
      if (syncRef.current && !syncRef.current.contains(e.target as Node)) setSyncOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setAccountOpen(false);
        setSyncOpen(false);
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

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 md:px-6 min-[1200px]:px-8">
      {/* Left: mobile/tablet drawer button + compact lockup + context */}
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <div className="min-[1200px]:hidden">
          <IconButton label="Open navigation menu" onClick={onOpenDrawer}>
            <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="min-[1200px]:hidden shrink-0">
          <BrandWordmark size="sm" />
        </div>
        <span className="min-[1200px]:hidden text-[var(--border-strong)]" aria-hidden="true">
          |
        </span>
        <div className="flex min-w-0 items-center gap-2 text-[13px] leading-[18px]">
          <span className="truncate font-medium text-[var(--text-primary)]">{matchedTitle}</span>
          <span className="hidden text-[var(--text-tertiary)] sm:inline">/</span>
          <span className="hidden truncate text-[var(--text-secondary)] sm:inline">
            {activeMerchant?.name ?? 'Sticksmartix'}
          </span>
          {activeStore && (
            <span className="hidden truncate rounded-[6px] border border-[var(--border)] bg-[var(--app-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] lg:inline">
              {activeStore.name}
            </span>
          )}
          {isDemoMode && (
            <span className="rounded-[6px] border border-[#E7D8B6] bg-[#FFFDF7] px-2 py-0.5 text-[11px] font-medium text-[var(--warning)]">
              Sample preview
            </span>
          )}
        </div>
      </div>

      {/* Right: quick lookup, connection status, notifications, account menu */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setLookupOpen(true)}
          aria-label="Quick stock lookup (Ctrl+K)"
          className="inline-flex min-h-[44px] md:min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Search className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          <span className="hidden sm:inline">Quick stock</span>
          <kbd className="hidden lg:inline rounded border border-[var(--border)] bg-[var(--surface)] px-1 text-[10px] text-[var(--text-tertiary)]">
            Ctrl+K
          </kbd>
        </button>

        {/* Connection / Sync Status Control */}
        <div className="relative" ref={syncRef}>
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
            <div className="animate-dialog-in absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-elevated)]">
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
            className="inline-flex min-h-[44px] md:min-h-[36px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[11px] font-semibold text-[var(--text-primary)]">
              {user?.avatarInitials ?? 'AO'}
            </span>
            <span className="hidden max-w-[120px] truncate md:inline">
              {user?.name ?? 'Account'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          </button>

          {accountOpen && (
            <div className="animate-dialog-in absolute right-0 mt-2 w-56 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-elevated)]">
              <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {user?.name}
                </p>
                <p className="truncate text-[12px] text-[var(--text-secondary)]">{user?.email}</p>
                <p className="mt-0.5 text-[11px] font-medium text-[var(--accent)]">
                  Role: {user?.role}
                </p>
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
                <span>Profile</span>
              </button>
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
                  <span>Business settings</span>
                </button>
              )}
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={handleSignOut}
                className="flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <QuickStockLookupModal open={lookupOpen} onClose={() => setLookupOpen(false)} />
    </header>
  );
}
