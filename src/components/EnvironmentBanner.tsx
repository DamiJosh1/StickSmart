import { APP_ENV, IS_NON_PROD, USE_EMULATORS } from '../firebase/config';

export function EnvironmentBanner() {
  if (!IS_NON_PROD) return null;

  const label =
    APP_ENV === 'dev'
      ? USE_EMULATORS
        ? 'Development (Local Emulators)'
        : 'Development Environment'
      : 'Staging Preview';

  return (
    <div
      role="note"
      className="print-hide flex items-center justify-center gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1 text-[11px] font-medium tracking-[0.02em] text-[var(--text-secondary)]"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
      <span>Sticksmartix {label}</span>
    </div>
  );
}
