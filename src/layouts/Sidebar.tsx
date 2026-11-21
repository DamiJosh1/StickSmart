import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  MessageSquareText,
  Package,
  PlusCircle,
  Settings,
  ShoppingBag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { BrandWordmark } from '../components/BrandWordmark';
import { IconButton } from '../components/IconButton';
import { ROUTES, SIDEBAR_NAV_ITEMS, type NavGroupKey, type NavItemConfig } from '../routes/routes';
import { useAppStore } from '../hooks/useAppStore';
import { authService } from '../services/authService';
import { useNavigate } from 'react-router-dom';

const iconMap: Record<NavItemConfig['iconName'], React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Package,
  ShoppingBag,
  Truck,
  ArrowLeftRight,
  ClipboardCheck,
  MessageSquareText,
  BarChart3,
  Building2,
  Users,
  Settings,
};

const groupLabels: Record<NavGroupKey, string> = {
  main: 'Operations',
  workspace: 'Workspace',
  admin: 'Administration',
};

export interface SidebarProps {
  drawerOpen: boolean;
  onCloseDrawer: () => void;
}

export function Sidebar({ drawerOpen, onCloseDrawer }: SidebarProps) {
  const { user, merchants, activeMerchant } = useAppStore();
  const navigate = useNavigate();
  const currentRole = user?.role ?? 'Owner';

  const visibleItems = SIDEBAR_NAV_ITEMS.filter((item) =>
    item.allowedRoles.includes(currentRole)
  );

  const renderNavGroup = (group: NavGroupKey) => {
    const items = visibleItems.filter((item) => item.group === group);
    if (items.length === 0) return null;

    return (
      <div key={group} className="mb-5">
        <p className="mb-1.5 px-3 text-[11px] leading-[16px] font-medium tracking-[0.04em] uppercase text-[var(--text-tertiary)]">
          {groupLabels[group]}
        </p>
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => {
            const Icon = iconMap[item.iconName];
            return (
              <li key={item.id}>
                <NavLink
                  to={item.path}
                  onClick={onCloseDrawer}
                  className={({ isActive }) =>
                    `flex min-h-[42px] items-center gap-3 rounded-[8px] px-3 text-[14px] leading-[20px] font-medium transition-colors ${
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
                      <span className="truncate">{item.label}</span>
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

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      {/* Top wordmark + mobile close */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <BrandWordmark />
        <div className="min-[1200px]:hidden">
          <IconButton label="Close navigation menu" variant="subtle" onClick={onCloseDrawer}>
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {/* Compact business switcher */}
      <div className="border-b border-[var(--border-subtle)] px-3 py-3">
        <label htmlFor="sidebar-business-switcher" className="sr-only">
          Active business
        </label>
        <div className="relative">
          <select
            id="sidebar-business-switcher"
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
      </div>

      {/* Navigation groups */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
        {renderNavGroup('main')}
        {renderNavGroup('workspace')}
        {renderNavGroup('admin')}
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop fixed 248px sidebar (>= 1200px) */}
      <aside className="hidden min-[1200px]:fixed min-[1200px]:inset-y-0 min-[1200px]:left-0 min-[1200px]:z-30 min-[1200px]:flex min-[1200px]:w-[248px] min-[1200px]:flex-col min-[1200px]:border-r min-[1200px]:border-[var(--border)]">
        {sidebarContent}
      </aside>

      {/* Tablet / Mobile slide-over drawer (< 1200px) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex min-[1200px]:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            aria-hidden="true"
            onClick={onCloseDrawer}
          />
          <aside className="relative z-50 flex w-[264px] max-w-[85vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-elevated)]">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
