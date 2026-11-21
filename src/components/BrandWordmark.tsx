import React from 'react';

export interface StickSmartMarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
  className?: string;
}

const markSizes = {
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-9 w-9',
};

/**
 * Clean geometric mark suggesting organised stock shelves & connected inventory tracking.
 * Recognisable down to 16-24px with balanced negative space and zero decorative glow.
 */
export function StickSmartMark({
  size = 'md',
  variant = 'light',
  className = '',
}: StickSmartMarkProps) {
  const containerFill =
    variant === 'dark' ? 'bg-[var(--surface)] text-[var(--accent)]' : 'bg-[var(--accent)] text-white';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[7px] ${containerFill} ${markSizes[size]} ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-[68%] w-[68%]"
      >
        <rect x="3" y="3" width="8" height="8" rx="1.75" fill="currentColor" />
        <rect x="13" y="3" width="8" height="4.2" rx="1.4" fill="currentColor" fillOpacity="0.62" />
        <rect x="13" y="9.5" width="8" height="11.5" rx="1.75" fill="currentColor" />
        <rect x="3" y="13" width="8" height="8" rx="1.75" fill="currentColor" fillOpacity="0.62" />
      </svg>
    </span>
  );
}

export interface BrandWordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
  markOnly?: boolean;
  compact?: boolean;
}

export function BrandWordmark({
  size = 'md',
  variant = 'light',
  markOnly = false,
  compact = false,
}: BrandWordmarkProps) {
  const showMarkOnly = markOnly || compact;
  const textColor = variant === 'dark' ? 'text-white' : 'text-[var(--text-primary)]';
  const textSize =
    size === 'lg'
      ? 'text-[19px] leading-[24px]'
      : size === 'sm'
      ? 'text-[14px] leading-[18px]'
      : 'text-[15px] leading-[20px]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <StickSmartMark size={size} variant={variant} />
      {!showMarkOnly && (
        <span className={`font-semibold tracking-[-0.015em] ${textColor} ${textSize}`}>
          StickSmart
        </span>
      )}
    </div>
  );
}
