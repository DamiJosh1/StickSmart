// Integer Minor-Unit Money Utilities (Batch 1 PDF Page 42)
// Never persist floats for monetary values; preserve null as Unknown/Incomplete.

import { AppDomainError } from './errors';

export const CURRENCY_MINOR_UNITS: Record<string, number> = {
  NGN: 2,
  GHS: 2,
  KES: 2,
  ZAR: 2,
  USD: 2,
  GBP: 2,
  EUR: 2,
  XOF: 0,
  XAF: 0,
  JPY: 0,
};

export interface MinorMoney {
  amountMinor: number;
  currency: string;
}

export function getCurrencyMinorUnits(currency: string): number {
  const code = currency.trim().toUpperCase();
  return CURRENCY_MINOR_UNITS[code] ?? 2;
}

export function assertValidAmountMinor(amountMinor: unknown, fieldName = 'amountMinor'): number {
  if (typeof amountMinor !== 'number' || !Number.isFinite(amountMinor) || !Number.isSafeInteger(amountMinor)) {
    throw new AppDomainError(
      'VALIDATION_ERROR',
      `${fieldName} must be an integer minor-unit amount.`,
      { fields: { [fieldName]: 'Must be a valid integer minor unit.' } }
    );
  }
  return amountMinor;
}

export function toMinorUnits(majorAmount: number, currency: string): number {
  if (typeof majorAmount !== 'number' || !Number.isFinite(majorAmount)) {
    throw new AppDomainError('VALIDATION_ERROR', 'Amount must be a finite number.');
  }
  const decimals = getCurrencyMinorUnits(currency);
  const factor = Math.pow(10, decimals);
  const minor = Math.round(majorAmount * factor);
  return assertValidAmountMinor(minor, 'amountMinor');
}

export function fromMinorUnits(amountMinor: number, currency: string): number {
  assertValidAmountMinor(amountMinor, 'amountMinor');
  const decimals = getCurrencyMinorUnits(currency);
  const factor = Math.pow(10, decimals);
  return amountMinor / factor;
}

export function formatMinorUnits(
  amountMinor: number | null | undefined,
  currency = 'NGN',
  options?: { missingLabel?: string; compact?: boolean }
): string {
  if (amountMinor === null || amountMinor === undefined || !Number.isFinite(amountMinor)) {
    return options?.missingLabel ?? 'Incomplete';
  }
  assertValidAmountMinor(amountMinor, 'amountMinor');
  const code = currency.trim().toUpperCase();
  const major = fromMinorUnits(amountMinor, code);
  const sign = major < 0 ? '−' : '';
  const absMajor = Math.abs(major);
  const symbol = code === 'NGN' ? '₦' : `${code} `;
  const decimals = getCurrencyMinorUnits(code);

  if (options?.compact && absMajor >= 1_000_000) {
    return `${sign}${symbol}${(absMajor / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  return `${sign}${symbol}${absMajor.toLocaleString('en-NG', {
    minimumFractionDigits: absMajor % 1 === 0 ? 0 : decimals,
    maximumFractionDigits: decimals,
  })}`;
}
