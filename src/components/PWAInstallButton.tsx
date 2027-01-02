import React from 'react';
import {
  Download,
  Monitor,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
} from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { usePWAInstall, type BrowserInstallKind } from '../hooks/usePWAInstall';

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

function getGuideContent(browserKind: BrowserInstallKind): {
  title: string;
  subtitle: string;
  icon: 'mobile' | 'desktop';
  steps: { text: string; hint?: string }[];
  note: string;
} {
  switch (browserKind) {
    case 'ios-safari':
      return {
        title: 'Install Sticksmartix on iPhone / iPad',
        subtitle: 'Add Sticksmartix to your Home Screen in two quick taps.',
        icon: 'mobile',
        steps: [
          {
            text: 'Tap the Share button in Safari.',
            hint: 'Look for the square icon with an arrow pointing up at the bottom or top of your screen.',
          },
          {
            text: 'Scroll down and tap "Add to Home Screen".',
          },
          {
            text: 'Tap "Add" in the top-right corner.',
            hint: 'Sticksmartix will appear on your Home Screen and open full-screen like an app.',
          },
        ],
        note: 'No App Store download or payment required. Updates appear automatically.',
      };
    case 'ios-other':
      return {
        title: 'Install Sticksmartix on iPhone / iPad',
        subtitle: 'Works from Chrome, Edge, Firefox, or Safari on iOS.',
        icon: 'mobile',
        steps: [
          {
            text: 'Tap the Share button in your browser bar.',
            hint: 'If you do not see "Add to Home Screen", open sticksmartix.app in Safari first.',
          },
          {
            text: 'Tap "Add to Home Screen".',
          },
          {
            text: 'Tap "Add" to put the Sticksmartix icon on your Home Screen.',
          },
        ],
        note: 'No App Store download needed. Your shop records stay synced automatically.',
      };
    case 'android-firefox':
      return {
        title: 'Install Sticksmartix on Android',
        subtitle: 'Add a quick app shortcut right from Firefox.',
        icon: 'mobile',
        steps: [
          {
            text: 'Tap the three dots menu (⋮) in Firefox.',
          },
          {
            text: 'Tap "Install" or "Add app to Home screen".',
          },
          {
            text: 'Confirm by tapping "Add" to place Sticksmartix on your phone.',
          },
        ],
        note: 'Opens full-screen straight from your home screen with zero Play Store download.',
      };
    case 'android-chromium':
      return {
        title: 'Install Sticksmartix on Android',
        subtitle: 'Put Sticksmartix on your home screen in seconds.',
        icon: 'mobile',
        steps: [
          {
            text: 'Tap the browser menu icon (⋮) in the top-right corner.',
          },
          {
            text: 'Tap "Install app" or "Add to Home screen".',
          },
          {
            text: 'Tap "Install" to confirm.',
            hint: 'The Sticksmartix logo will show up on your home screen and app drawer.',
          },
        ],
        note: 'Free shortcut app with instant updates every time you open it.',
      };
    case 'desktop-safari':
      return {
        title: 'Install Sticksmartix on Mac',
        subtitle: 'Pin Sticksmartix to your Dock like a desktop app.',
        icon: 'desktop',
        steps: [
          {
            text: 'Click "File" in the Safari menu bar at the top of your screen.',
          },
          {
            text: 'Click "Add to Dock...".',
          },
          {
            text: 'Click "Add" to launch Sticksmartix directly from your Dock.',
          },
        ],
        note: 'Opens in its own clean window separate from your browser tabs.',
      };
    case 'desktop-firefox':
      return {
        title: 'Create a Sticksmartix Desktop Shortcut',
        subtitle: 'Firefox does not show a 1-tap install dialog on desktop yet.',
        icon: 'desktop',
        steps: [
          {
            text: 'Drag the padlock icon from the Firefox address bar onto your desktop, or bookmark this page (Ctrl+D / Cmd+D).',
          },
          {
            text: 'For the full standalone app window, open sticksmartix.app in Chrome or Edge and click "Install app".',
          },
        ],
        note: 'Your login, shop records, and data stay identical across every browser.',
      };
    case 'desktop-chromium':
      return {
        title: 'Install Sticksmartix on Your Computer',
        subtitle: 'Launch Sticksmartix straight from your desktop or taskbar.',
        icon: 'desktop',
        steps: [
          {
            text: 'Click the Install icon on the right side of the browser address bar.',
            hint: 'Or open the browser menu (⋮) → "Save and share" / "Apps" → "Install Sticksmartix".',
          },
          {
            text: 'Click "Install" in the confirmation box.',
          },
        ],
        note: 'Opens in its own clean app window with instant updates.',
      };
    default:
      return {
        title: 'Install Sticksmartix App',
        subtitle: 'Save Sticksmartix as a quick shortcut on your device.',
        icon: 'mobile',
        steps: [
          {
            text: 'Open your browser menu (⋮ or Share button).',
          },
          {
            text: 'Choose "Install app", "Add to Home screen", or "Add to Dock".',
          },
        ],
        note: 'Works free on phones, tablets, and computers with zero app store download.',
      };
  }
}

export function PWAInstallGuideModal() {
  const { guideOpen, closeGuide, browserKind, isInstallable, install } = usePWAInstall();
  const content = getGuideContent(browserKind);

  return (
    <Modal
      open={guideOpen}
      onClose={closeGuide}
      title={content.title}
      description={content.subtitle}
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={closeGuide}>
            Got it
          </Button>
          {isInstallable && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={async () => {
                closeGuide();
                await install();
              }}
            >
              Install now
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-[10px] border border-[var(--accent)]/25 bg-[var(--accent-pale)]/55 p-3">
          <img
            src="/brand/icon-192x192.png"
            alt="Sticksmartix app icon"
            className="h-12 w-12 shrink-0 rounded-[12px] shadow-xs"
          />
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-[var(--text-primary)]">Sticksmartix</p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Fast full-screen shop app shortcut
            </p>
          </div>
          {content.icon === 'mobile' ? (
            <Smartphone className="ml-auto h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          ) : (
            <Monitor className="ml-auto h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          )}
        </div>

        <ol className="space-y-3">
          {content.steps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-pale)] text-[12px] font-semibold text-[var(--accent)]">
                {idx + 1}
              </span>
              <div className="min-w-0 text-[13px] leading-[19px]">
                <p className="font-medium text-[var(--text-primary)]">{step.text}</p>
                {step.hint && (
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{step.hint}</p>
                )}
              </div>
            </li>
          ))}
        </ol>

        {(browserKind === 'ios-safari' || browserKind === 'ios-other') && (
          <div className="flex items-center justify-center gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <Share className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              Share
            </span>
            <span aria-hidden="true">→</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <PlusSquare className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              Add to Home Screen
            </span>
          </div>
        )}

        {(browserKind === 'android-chromium' || browserKind === 'android-firefox') && (
          <div className="flex items-center justify-center gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
              <MoreVertical className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              Menu
            </span>
            <span aria-hidden="true">→</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <Download className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              Install app
            </span>
          </div>
        )}

        <p className="text-[12px] leading-[18px] text-[var(--text-tertiary)]">{content.note}</p>
      </div>
    </Modal>
  );
}

export function PWAInstallButton({
  variant = 'header',
  label = 'Install app',
  onBeforeOpen,
  className = '',
}: PWAInstallButtonProps) {
  const { isInstalled, isInstallable, install } = usePWAInstall();

  // Already running as an installed app: hide the install prompt.
  if (isInstalled) {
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
        <span className="truncate">{isInstallable ? 'Install app' : 'Install as app'}</span>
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
        <span>{label === 'Install app' ? 'Install as app' : label}</span>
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
        {isInstallable ? 'Install app' : 'Install as app'}
      </Button>
    </div>
  );
}
