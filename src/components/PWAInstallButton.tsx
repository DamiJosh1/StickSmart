import React from 'react';
import { Download } from 'lucide-react';
import { Button } from './Button';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type PWAInstallButtonVariant =
  | 'header'
  | 'drawer'
  | 'sidebar'
  | 'sidebar-collapsed'
  | 'menu-item'
  | 'card'
  | 'footer-link';

export interface PWAInstallButtonProps {
  variant?: PWAInstallButtonVariant;
  label?: string;
  onBeforeOpen?: () => void;
  className?: string;
}

export function PWAInstallButton({
  variant = 'header',
  label = 'Install app',
  onBeforeOpen,
  className = '',
}: PWAInstallButtonProps) {
  const { isInstalled, isInstallable, install } = usePWAInstall();

  // Only show when the browser supports immediate 1-tap native installation.
  if (isInstalled || !isInstallable) {
    return null;
  }

  const handleClick = async () => {
    onBeforeOpen?.();
    await install();
  };

  if (variant === 'header') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#147D73]/30 bg-[#147D73]/8 px-3 py-2 text-[13px] font-semibold text-[#147D73] transition-colors hover:bg-[#147D73]/14 cursor-pointer ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  if (variant === 'drawer') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`flex w-full items-center justify-center gap-2 rounded-[10px] border border-[#147D73]/30 bg-[#147D73]/8 px-5 py-3 text-[14px] font-semibold text-[#147D73] transition-colors hover:bg-[#147D73]/14 cursor-pointer ${className}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{label === 'Install app' ? 'Install Sticksmartix app' : label}</span>
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`mb-2 flex min-h-[38px] w-full items-center justify-center gap-2 rounded-[10px] border border-[var(--accent)]/30 bg-[var(--accent-pale)]/65 px-3 text-[12px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-pale)] cursor-pointer ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </button>
    );
  }

  if (variant === 'sidebar-collapsed') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install Sticksmartix app"
        className={`group relative flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--accent)]/30 bg-[var(--accent-pale)]/60 text-[var(--accent)] hover:bg-[var(--accent-pale)] cursor-pointer ${className}`}
      >
        <Download className="h-[17px] w-[17px]" aria-hidden="true" />
        <span
          role="tooltip"
          className="pointer-events-none absolute left-[calc(100%+10px)] z-50 whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--text-primary)] px-2.5 py-1.5 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-elevated)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          Install app
        </span>
      </button>
    );
  }

  if (variant === 'menu-item') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`flex min-h-[38px] w-full items-center gap-2.5 px-4 py-2 text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--accent-pale)]/60 cursor-pointer ${className}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  if (variant === 'footer-link') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  // 'card' variant for Settings page
  return (
    <div
      className={`mb-5 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--accent)]/25 bg-[var(--accent-pale)]/45 p-4 ${className}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <img
          src="/brand/icon-192x192.png"
          alt="Sticksmartix icon"
          className="h-11 w-11 shrink-0 rounded-[10px] shadow-xs"
        />
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">
            Install Sticksmartix on this device
          </p>
          <p className="mt-0.5 text-[12px] leading-[17px] text-[var(--text-secondary)]">
            Add a shortcut icon to your phone or computer home screen for instant 1-tap access.
          </p>
        </div>
      </div>
      <Button
        variant="primary"
        size="sm"
        leftIcon={<Download className="h-4 w-4" />}
        onClick={handleClick}
      >
        {label}
      </Button>
    </div>
  );
}
