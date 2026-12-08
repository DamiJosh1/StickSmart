import React from 'react';
import { BrandWordmark } from './BrandWordmark';

export function Preloader() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--app-bg)] px-6"
      role="status"
      aria-live="polite"
      aria-label="Loading Sticksmartix"
    >
      <div className="flex flex-col items-center gap-4">
        <BrandWordmark size="lg" />
        <div className="h-[3px] w-36 overflow-hidden rounded-full bg-[var(--border)]">
          <div className="animate-preloader-bar h-full w-1/2 rounded-full bg-[var(--accent)]" />
        </div>
      </div>
    </div>
  );
}
