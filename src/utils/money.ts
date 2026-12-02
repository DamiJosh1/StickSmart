import type { Kobo } from '../types';

/**
 * Converts Naira display amount to integer Kobo (₦1 = 100 kobo).
 * Never uses floating point arithmetic in totals.
 */
export function nairaToKobo(naira: number | null | undefined): Kobo {
  if (naira === null || naira === undefined || Number.isNaN(naira)) {
    return 0;
  }
  return Math.round(naira * 100);
}

/**
 * Converts integer Kobo back to Naira numeric value for display formatting.
 */
export function koboToNaira(kobo: Kobo): number {
  return kobo / 100;
}

/**
 * Formats integer Kobo cleanly in Naira (e.g. ₦120,000 or −₦3,000).
 * Never formats null/undefined as ₦0.
 */
export function formatKobo(
  kobo: Kobo | null | undefined,
  currency = 'NGN',
  options?: { compact?: boolean; incompleteLabel?: string }
): string {
  if (kobo === null || kobo === undefined || Number.isNaN(kobo)) {
    return options?.incompleteLabel ?? 'Incomplete';
  }
  const sign = kobo < 0 ? '−' : '';
  const absNaira = Math.abs(kobo) / 100;
  const symbol = currency === 'NGN' ? '₦' : `${currency} `;

  if (options?.compact && absNaira >= 1_000_000) {
    return `${sign}${symbol}${(absNaira / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  return `${sign}${symbol}${absNaira.toLocaleString('en-NG', {
    minimumFractionDigits: absNaira % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Returns YYYY-MM-DD in the merchant's configured IANA timezone (e.g. Africa/Lagos).
 * Never uses raw browser local timezone for date boundaries.
 */
export function toBusinessDate(isoOrDate: string | Date, timezone = 'Africa/Lagos'): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) {
    return typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(isoOrDate)
      ? isoOrDate.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Adds/subtracts whole calendar days on a YYYY-MM-DD string safely.
 */
export function shiftBusinessDate(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Formats a YYYY-MM-DD business date in plain words (e.g. "Mon 30 Nov 2026").
 */
export function formatBusinessDateWords(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
