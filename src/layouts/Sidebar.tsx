import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Crown,
  LayoutDashboard,
  MessageSquareText,
  Mic,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Receipt,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandWordmark } from '../components/BrandWordmark';
import { IconButton } from '../components/IconButton';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { UserAvatar } from '../components/UserAvatar';
import { ROUTES, SIDEBAR_NAV_ITEMS, type NavGroupKey, type NavItemConfig } from '../routes/routes';
import { useAppStore } from '../hooks/useAppStore';
import { useLiveNow } from '../hooks/useLiveNow';
import { t, type TranslationKey } from '../i18n/language';
import { authService } from '../services/authService';
import { computeTrialCountdown } from '../shared';

const iconMap: Record<NavItemConfig['iconName'], React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Package,
  ShoppingBag,
  Receipt,
  Truck,
  ArrowLeftRight,
  ClipboardCheck,
  CalendarCheck2,
  Mic,
  MessageSquareText,
  BarChart3,
  Building2,
  CreditCard,
  Users,
  Settings,
  Wallet,
};

const groupLabelKeys: Record<NavGroupKey, TranslationKey> = {
  main: 'nav.group.main',
  workspace: 'nav.group.workspace',
  admin: 'nav.group.admin',
};

const navItemLabelKeys: Record<string, TranslationKey> = {
  overview: 'nav.overview',
  inventory: 'nav.inventory',
  sales: 'nav.sales',
  expenses: 'nav.expenses',
  money: 'nav.money',
  purchases: 'nav.purchases',
  'stock-movements': 'nav.stockMovements',
  stocktake: 'nav.stocktake',
  closeout: 'nav.closeout',
  'voice-notes': 'nav.voiceNotes',
  assistant: 'nav.assistant',
  reports: 'nav.reports',
  suppliers: 'nav.suppliers',
  team: 'nav.team',
  billing: 'nav.billing',
  settings: 'nav.settings',
};

export interface SidebarProps {
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({
  drawerOpen,
  onCloseDrawer,
  collapsed,
  onToggleCollapse,
}: SidebarProps) {
  const {
    user,
    merchants,
    activeMerchant,
    merchantStores,
    activeStore,
    effectiveSubscription,
    entitlement,
    platformSettings,
    serverTimeOffsetMs,
    isDemoMode,
    isPlatformAdmin,
    language,
    can,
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
  const navigate = useNavigate();
  const currentRole = user?.role ?? 'Owner';
  const activeStores = merchantStores.filter((s) => s.status === 'active');

  const visibleItems = SIDEBAR_NAV_ITEMS.filter((item) => {
    if (item.id === 'team') return can('staff.view');
    if (item.id === 'billing') return can('billing.manage');
    if (item.id === 'settings') return can('business.manage');
    return item.allowedRoles.includes(currentRole);
  });

  const renderSidebarBody = (isCollapsed: boolean, isMobileDrawer: boolean) => {
    const renderNavGroup = (group: NavGroupKey, showTopDivider: boolean) => {
      const items = visibleItems.filter((item) => item.group === group);
      if (items.length === 0) return null;

      return (
        <div
          key={group}
          className={`mb-4 ${
            isCollapsed && showTopDivider ? 'border-t border-[var(--border-subtle)] pt-3' : ''
          }`}
        >
          {!isCollapsed && (
            <p className="mb-1.5 px-3 text-[11px] leading-[16px] font-medium tracking-[0.04em] uppercase text-[var(--text-tertiary)]">
              {t(language, groupLabelKeys[group])}
            </p>
          )}
          <ul className="flex flex-col gap-0.5">
            {items.map((item) => {
              const Icon = iconMap[item.iconName];
              const itemLabel = navItemLabelKeys[item.id]
                ? t(language, navItemLabelKeys[item.id])
                : item.label;
              return (
                <li key={item.id}>
                  <NavLink
                    to={item.path}
                    onClick={onCloseDrawer}
                    aria-label={isCollapsed ? itemLabel : undefined}
                    className={({ isActive }) =>
                      `group relative flex min-h-[42px] items-center rounded-[8px] text-[14px] leading-[20px] font-medium transition-colors ${
                        isCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                      } ${
                        isActive
                          ? 'bg-[var(--accent-pale)] text-[var(--accent)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`h-[18px] w-[18px] shrink-0 ${
                            isActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                          }`}
                        />
                        {!isCollapsed && <span className="truncate">{itemLabel}</span>}

                        {isCollapsed && (
                          <span
                            role="tooltip"
                            className="pointer-events-none absolute left-[calc(100%+10px)] z-50 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--text-primary)] px-2.5 py-1.5 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-elevated)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                          >
                            {itemLabel}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      );
    };

    return (
      <div
        className={`flex h-full flex-col bg-[var(--surface)] ${
          isMobileDrawer ? 'pb-[env(safe-area-inset-bottom)]' : ''
        }`}
      >
        {/* Top wordmark + collapse / mobile close */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[var(--border)] ${
            isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <BrandWordmark markOnly={isCollapsed} />

          {isMobileDrawer ? (
            <div className="min-[1200px]:hidden">
              <IconButton label="Close navigation menu" variant="subtle" onClick={onCloseDrawer}>
                <X className="h-[18px] w-[18px]" aria-hidden="true" />
              </IconButton>
            </div>
          ) : (
            !isCollapsed && (
              <IconButton
                label="Collapse sidebar"
                variant="subtle"
                onClick={onToggleCollapse}
              >
                <PanelLeftClose className="h-[17px] w-[17px]" aria-hidden="true" />
              </IconButton>
            )
          )}
        </div>

        {/* Business switcher */}
        <div
          className={`border-b border-[var(--border-subtle)] ${
            isCollapsed ? 'flex justify-center px-2 py-3' : 'px-3 py-3'
          }`}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={`Active business: ${activeMerchant?.name}. Expand sidebar to switch business`}
              className="group relative flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              <Store className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+10px)] z-50 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--text-primary)] px-2.5 py-1.5 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-elevated)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                {activeMerchant?.name}
              </span>
            </button>
          ) : (
            <>
              <label htmlFor={isMobileDrawer ? 'mobile-business-switcher' : 'sidebar-business-switcher'} className="sr-only">
                Active business
              </label>
              <div className="relative">
                <select
                  id={isMobileDrawer ? 'mobile-business-switcher' : 'sidebar-business-switcher'}
                  value={activeMerchant?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value === '__new_onboarding__') {
                      onCloseDrawer();
                      navigate(ROUTES.ONBOARDING);
                      return;
                    }
                    authService.switchActiveMerchant(e.target.value);
                  }}
                  className="w-full appearance-none rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] py-2 pr-8 pl-3 text-[13px] leading-[18px] font-medium text-[var(--text-primary)] cursor-pointer hover:border-[var(--border-strong)]"
                >
                  {merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                  <option value="__new_onboarding__">+ Set up new business</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] leading-[16px] text-[var(--text-tertiary)]">
                <span>{activeMerchant?.operatingMode}</span>
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    navigate(ROUTES.ONBOARDING);
                  }}
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                >
                  <PlusCircle className="h-3 w-3" aria-hidden="true" />
                  <span>New</span>
                </button>
              </div>
              {activeStores.length > 0 && (
                <div className="mt-2">
                  <label
                    htmlFor={isMobileDrawer ? 'mobile-store-switcher' : 'sidebar-store-switcher'}
                    className="sr-only"
                  >
                    Active store
                  </label>
                  <select
                    id={isMobileDrawer ? 'mobile-store-switcher' : 'sidebar-store-switcher'}
                    value={activeStore?.storeId ?? ''}
                    onChange={(e) => authService.switchActiveStore(e.target.value)}
                    className="w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)] cursor-pointer hover:border-[var(--border)]"
                  >
                    {activeStores.map((st) => (
                      <option key={st.storeId} value={st.storeId}>
                        Store: {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
        </div>

        {/* Navigation groups */}
        <nav
          aria-label="Main navigation"
          className={`flex-1 py-4 ${
            isCollapsed ? 'overflow-visible px-2' : 'overflow-y-auto px-3'
          }`}
        >
          {renderNavGroup('main', false)}
          {renderNavGroup('workspace', true)}
          {renderNavGroup('admin', true)}

          {isPlatformAdmin && (
            <div className="mt-2 border-t border-[var(--border-subtle)] pt-3">
              {!isCollapsed && (
                <p className="mb-1.5 px-3 text-[11px] leading-[16px] font-medium tracking-[0.04em] uppercase text-[var(--text-tertiary)]">
                  Platform Control
                </p>
              )}
              <NavLink
                to={ROUTES.ADMIN}
                onClick={onCloseDrawer}
                aria-label={isCollapsed ? 'Platform Super Admin' : undefined}
                className={({ isActive }) =>
                  `group relative flex min-h-[42px] items-center rounded-[8px] text-[14px] leading-[20px] font-medium transition-colors ${
                    isCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                  } ${
                    isActive
                      ? 'bg-[var(--accent-pale)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                <Shield className="h-[18px] w-[18px] shrink-0 text-[var(--accent)]" />
                {!isCollapsed && <span className="truncate">Super Admin</span>}
                {isCollapsed && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-[calc(100%+10px)] z-50 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--text-primary)] px-2.5 py-1.5 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-elevated)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    Platform Super Admin
                  </span>
                )}
              </NavLink>
            </div>
          )}
        </nav>

        {/* Sidebar Upgrade / Plan CTA + User profile chip (expanded view) */}
        {!isCollapsed && (
          <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface)] px-3 pt-3 pb-2.5">
            {can('billing.manage') && !isDemoMode && (
              <div className="mb-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                      {entitlement.planName === 'Platform Admin (Free)'
                        ? 'Admin Access · Free'
                        : entitlement.isTrialing
                        ? trialCountdown
                          ? `Day ${trialCountdown.currentDay}/${trialCountdown.totalDays} · ${trialCountdown.label}`
                          : `${entitlement.trialDaysRemaining ?? 0}d left in trial`
                        : entitlement.isPaidActive
                        ? `${entitlement.planName} Plan`
                        : 'Restore workspace'}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-tertiary)]">
                      {entitlement.planName === 'Platform Admin (Free)'
                        ? 'Unlimited workspace access'
                        : entitlement.isPaidActive
                        ? 'Manage subscription & limits'
                        : 'Starter · Growth · Business'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    navigate(ROUTES.BILLING);
                  }}
                  className="mt-2.5 flex min-h-[32px] w-full items-center justify-center gap-1 rounded-[8px] border border-[var(--accent)]/25 bg-[var(--surface)] px-2.5 text-[12px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-pale)] cursor-pointer"
                >
                  <span>
                    {entitlement.planName === 'Platform Admin (Free)'
                      ? 'Billing & Plans'
                      : entitlement.isPaidActive
                      ? 'Manage Plan'
                      : 'Upgrade Plan'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <PWAInstallButton
              variant="sidebar"
              onBeforeOpen={isMobileDrawer ? onCloseDrawer : undefined}
            />

            <button
              type="button"
              onClick={() => {
                onCloseDrawer();
                navigate(ROUTES.SETTINGS);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <UserAvatar
                  src={user?.avatarUrl}
                  initials={user?.avatarInitials ?? 'SM'}
                  alt={user?.name ?? 'Merchant'}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                    {user?.name ?? 'Merchant'}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-tertiary)]">
                    {user?.role ?? 'Owner'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Bottom expand control when collapsed on desktop */}
        {!isMobileDrawer && isCollapsed && (
          <div className="border-t border-[var(--border-subtle)] p-2 flex flex-col items-center gap-2">
            <PWAInstallButton variant="sidebar-collapsed" />
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="group relative flex h-10 w-10 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" />
              <span
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+10px)] z-50 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--text-primary)] px-2.5 py-1.5 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-elevated)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                Expand sidebar
              </span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop fixed collapsible sidebar (>= 1200px) */}
      <aside
        className={`hidden min-[1200px]:fixed min-[1200px]:inset-y-0 min-[1200px]:left-0 min-[1200px]:z-30 min-[1200px]:flex min-[1200px]:flex-col min-[1200px]:border-r min-[1200px]:border-[var(--border)] transition-[width] duration-200 ease-out ${
          collapsed ? 'min-[1200px]:w-[72px]' : 'min-[1200px]:w-[248px]'
        }`}
      >
        {renderSidebarBody(collapsed, false)}
      </aside>

      {/* Tablet / Mobile slide-over drawer (< 1200px) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex min-[1200px]:hidden">
          <div
            className="animate-overlay-in fixed inset-0 bg-black/30"
            aria-hidden="true"
            onClick={onCloseDrawer}
          />
          <aside className="relative z-50 flex w-[264px] max-w-[85vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-elevated)]">
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
