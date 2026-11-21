import React from 'react';

export function BrandWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent)] text-white"
        aria-hidden="true"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" fill="currentColor" />
          <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" fill="currentColor" fillOpacity="0.65" />
          <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" fill="currentColor" fillOpacity="0.65" />
          <rect x="9" y="9" width="4.5" height="4.5" rx="1" fill="currentColor" />
        </svg>
      </div>
      {!compact && (
        <span className="text-[15px] leading-[20px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Stick Smart
        </span>
      )}
    </div>
  );
}
