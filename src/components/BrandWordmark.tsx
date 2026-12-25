import React from 'react';

export interface SticksmartixMarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
  tile?: boolean;
  fixedInk?: boolean;
  className?: string;
}

const markSizes = {
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-9 w-9',
};

const SYMBOL_PATH_D =
  'M 8.5 30.8 A 3.8 3.8 0 0 1 16.1 30.8 L 16.1 34.482 L 8.5 37.989 Z ' +
  'M 8.5 51.028 L 16.1 47.521 L 16.1 52.2 A 3.8 3.8 0 0 1 8.5 52.2 Z ' +
  'M 21.3 24.3 A 3.8 3.8 0 0 1 28.9 24.3 L 28.9 28.431 L 21.3 31.938 Z ' +
  'M 21.3 44.977 L 28.9 41.471 L 28.9 52.2 A 3.8 3.8 0 0 1 21.3 52.2 Z ' +
  'M 34.1 17.8 A 3.8 3.8 0 0 1 41.7 17.8 L 41.7 22.381 L 34.1 25.887 Z ' +
  'M 34.1 38.926 L 41.7 35.42 L 41.7 52.2 A 3.8 3.8 0 0 1 34.1 52.2 Z ' +
  'M 46.9 11.3 A 3.8 3.8 0 0 1 54.5 11.3 L 54.5 16.33 L 46.9 19.836 Z ' +
  'M 46.9 32.875 L 54.5 29.369 L 54.5 52.2 A 3.8 3.8 0 0 1 46.9 52.2 Z ' +
  'M 6.322 49.28 L 60.322 23.78 A 3.1 3.1 0 0 0 57.678 18.22 L 3.678 43.72 A 3.1 3.1 0 0 0 6.322 49.28 Z';

/**
 * Sticksmartix brand mark: 4 ascending rounded tally sticks crossed cleanly
 * by the fifth diagonal tally stroke with an architectural knockout gap.
 */
export function SticksmartixMark({
  size = 'md',
  variant = 'light',
  tile = false,
  fixedInk = false,
  className = '',
}: SticksmartixMarkProps) {
  if (tile) {
    const containerFill =
      variant === 'dark' ? 'bg-[var(--surface)] text-[var(--accent)]' : 'bg-[var(--accent)] text-white';
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-[7px] ${containerFill} ${markSizes[size]} ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-[74%] w-[74%]">
          <path d={SYMBOL_PATH_D} fill="currentColor" />
        </svg>
      </span>
    );
  }

  const inkColor =
    variant === 'dark'
      ? 'text-white'
      : fixedInk
      ? 'text-[#0F172A]'
      : 'text-[var(--text-primary)]';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${inkColor} ${markSizes[size]} ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-full w-full">
        <path d={SYMBOL_PATH_D} fill="currentColor" />
      </svg>
    </span>
  );
}

export type StickSmartMarkProps = SticksmartixMarkProps;
export const StickSmartMark = SticksmartixMark;

export interface BrandWordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
  fixedInk?: boolean;
  markOnly?: boolean;
  compact?: boolean;
}

export function BrandWordmark({
  size = 'md',
  variant = 'light',
  fixedInk = false,
  markOnly = false,
  compact = false,
}: BrandWordmarkProps) {
  const showMarkOnly = markOnly || compact;
  const textColor =
    variant === 'dark'
      ? 'text-white'
      : fixedInk
      ? 'text-[#0F172A]'
      : 'text-[var(--text-primary)]';
  const accentColor =
    variant === 'dark'
      ? 'text-[#2DD4BF]'
      : fixedInk
      ? 'text-[#147D73]'
      : 'text-[var(--accent)]';
  const textSize =
    size === 'lg'
      ? 'text-[22px] leading-[26px]'
      : size === 'sm'
      ? 'text-[16px] leading-[20px]'
      : 'text-[18px] leading-[22px]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <SticksmartixMark size={size} variant={variant} fixedInk={fixedInk} />
      {!showMarkOnly && (
        <span
          style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
          className={`font-semibold tracking-[-0.02em] ${textColor} ${textSize}`}
        >
          sticksmarti<span className={accentColor}>x</span>
        </span>
      )}
    </div>
  );
}
