// Integer Minor-Unit Money, Micro-Cost, Base-Unit Quantity, Timezone & Search Utilities
// Never persist or compute floating-point money; preserve null as Unknown/Incomplete.

import { AppDomainError } from './errors';

export const COST_MICRO_SCALE = 1_000_000;
export const MAX_SAFE_MONEY_MINOR = 1_000_000_000_000; // 1 trillion minor units per blueprint p.40
export const MAX_SAFE_QUANTITY_BASE = 1_000_000_000; // +/- 1 billion base units per blueprint p.14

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
  if (
    typeof amountMinor !== 'number' ||
    !Number.isFinite(amountMinor) ||
    !Number.isSafeInteger(amountMinor) ||
    Math.abs(amountMinor) > MAX_SAFE_MONEY_MINOR
  ) {
    throw new AppDomainError(
      'VALIDATION_ERROR',
      `${fieldName} must be a valid safe integer minor-unit amount.`,
      { fields: { [fieldName]: 'Must be a valid integer minor unit within safe limits.' } }
    );
  }
  return amountMinor;
}

export function assertValidNonNegativeMinor(amountMinor: unknown, fieldName = 'amountMinor'): number {
  const val = assertValidAmountMinor(amountMinor, fieldName);
  if (val < 0) {
    throw new AppDomainError('VALIDATION_ERROR', `${fieldName} cannot be negative.`, {
      fields: { [fieldName]: 'Cannot be negative.' },
    });
  }
  return val;
}

export function assertValidPositiveMinor(amountMinor: unknown, fieldName = 'amountMinor'): number {
  const val = assertValidAmountMinor(amountMinor, fieldName);
  if (val <= 0) {
    throw new AppDomainError('VALIDATION_ERROR', `${fieldName} must be greater than zero.`, {
      fields: { [fieldName]: 'Must be greater than zero.' },
    });
  }
  return val;
}

/**
 * Exact BigInt half-up division: round_half_up(numerator / denominator).
 * Ties (remainder * 2 == |denominator|) round away from zero for symmetry or +0.5 up.
 */
export function roundHalfUp(numerator: bigint | number, denominator: bigint | number): number {
  const num = typeof numerator === 'bigint' ? numerator : BigInt(Math.trunc(numerator));
  const den = typeof denominator === 'bigint' ? denominator : BigInt(Math.trunc(denominator));
  if (den === 0n) {
    throw new AppDomainError('VALIDATION_ERROR', 'Division by zero in integer calculation.');
  }
  const positiveSign = (num >= 0n) === (den >= 0n);
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const roundedAbs = remainder * 2n >= absDen ? quotient + 1n : quotient;
  const result = positiveSign ? roundedAbs : -roundedAbs;
  return Number(result);
}

/**
 * Converts a finite decimal or integer entered quantity to exact integer numerator & denominator
 * (supporting up to 6 decimal places without binary float inaccuracy).
 */
export function decimalToRational(value: number): { numerator: bigint; denominator: bigint } {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppDomainError('VALIDATION_ERROR', 'Quantity must be a finite number.');
  }
  const str = value.toString();
  if (str.includes('e') || str.includes('E')) {
    const fixed = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    return decimalToRational(Number(fixed));
  }
  const [intPart, fracPart = ''] = str.split('.');
  if (fracPart.length > 6) {
    throw new AppDomainError('FRACTIONAL_BASE_UNIT', 'Quantity precision cannot exceed 6 decimal places.');
  }
  const scale = BigInt(10 ** fracPart.length);
  const combined = BigInt(`${intPart}${fracPart}`);
  return { numerator: combined, denominator: scale };
}

/**
 * Computes exact integer quantityBase = quantityEntered * factorToBase.
 * Rejects fractional base units with FRACTIONAL_BASE_UNIT (PDF p.11-12).
 */
export function computeExactQuantityBase(quantityEntered: number, factorToBase: number): number {
  if (typeof quantityEntered !== 'number' || !Number.isFinite(quantityEntered) || quantityEntered <= 0) {
    throw new AppDomainError('VALIDATION_ERROR', 'Quantity entered must be greater than zero.');
  }
  if (!Number.isSafeInteger(factorToBase) || factorToBase < 1 || factorToBase > 10_000_000) {
    throw new AppDomainError('INVALID_FACTOR', 'Conversion factor must be an integer between 1 and 10,000,000.');
  }
  const { numerator, denominator } = decimalToRational(quantityEntered);
  const scaled = numerator * BigInt(factorToBase);
  if (scaled % denominator !== 0n) {
    throw new AppDomainError(
      'FRACTIONAL_BASE_UNIT',
      `${quantityEntered} x factor ${factorToBase} does not produce a whole base unit.`
    );
  }
  const baseQty = Number(scaled / denominator);
  if (!Number.isSafeInteger(baseQty) || baseQty <= 0 || baseQty > MAX_SAFE_QUANTITY_BASE) {
    throw new AppDomainError('VALIDATION_ERROR', 'Resulting base quantity exceeds configured safe bounds.');
  }
  return baseQty;
}

/**
 * Computes exact integer line gross amount: round_half_up(unitPriceMinor * quantityEntered).
 */
export function computeLineGrossMinor(unitPriceMinor: number, quantityEntered: number): number {
  assertValidNonNegativeMinor(unitPriceMinor, 'unitPriceMinor');
  const { numerator, denominator } = decimalToRational(quantityEntered);
  const total = roundHalfUp(BigInt(unitPriceMinor) * numerator, denominator);
  return assertValidNonNegativeMinor(total, 'lineTotalMinor');
}

/**
 * Computes percentage amount from basis points: round_half_up(amountMinor * basisPoints / 10,000).
 */
export function computeBasisPointsAmount(amountMinor: number, basisPoints: number): number {
  assertValidAmountMinor(amountMinor, 'amountMinor');
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    throw new AppDomainError('VALIDATION_ERROR', 'Basis points must be an integer between 0 and 10000.');
  }
  return roundHalfUp(BigInt(amountMinor) * BigInt(basisPoints), 10_000n);
}

/**
 * Computes COGS minor units from costBasisMicroPerBase * quantityBase / 1,000,000 (half-up).
 */
export function computeLineCostMinor(costBasisMicroPerBase: number, quantityBase: number): number {
  if (!Number.isSafeInteger(costBasisMicroPerBase) || costBasisMicroPerBase < 0) {
    throw new AppDomainError('VALIDATION_ERROR', 'costBasisMicroPerBase must be a non-negative integer.');
  }
  if (!Number.isSafeInteger(quantityBase) || quantityBase < 0) {
    throw new AppDomainError('VALIDATION_ERROR', 'quantityBase must be a non-negative integer.');
  }
  return roundHalfUp(BigInt(costBasisMicroPerBase) * BigInt(quantityBase), BigInt(COST_MICRO_SCALE));
}

/**
 * Weighted average recalculation on receipt (PDF p.15):
 * newAvg = (oldQty * oldAvg + receivedQty * receiptCost) / (oldQty + receivedQty)
 */
export function calculateWeightedAverageCostMicro(params: {
  oldQtyBase: number;
  oldAvgCostMicro: number | null;
  oldCostStatus: 'known' | 'estimated' | 'unknown';
  receivedQtyBase: number;
  receivedUnitCostMicro: number;
}): { avgCostMicroPerBase: number; costStatus: 'known' | 'estimated' | 'unknown' } {
  const { oldQtyBase, oldAvgCostMicro, oldCostStatus, receivedQtyBase, receivedUnitCostMicro } = params;
  if (receivedQtyBase <= 0) {
    return {
      avgCostMicroPerBase: oldAvgCostMicro ?? 0,
      costStatus: oldCostStatus,
    };
  }
  if (oldQtyBase <= 0 || oldAvgCostMicro === null || oldCostStatus === 'unknown') {
    // If previous positive stock had unknown cost, propagate unknown for mixed unknown/known pools unless oldQty <= 0
    if (oldQtyBase > 0 && (oldAvgCostMicro === null || oldCostStatus === 'unknown')) {
      return {
        avgCostMicroPerBase: receivedUnitCostMicro,
        costStatus: 'unknown',
      };
    }
    return {
      avgCostMicroPerBase: receivedUnitCostMicro,
      costStatus: 'known',
    };
  }
  const totalQty = BigInt(oldQtyBase) + BigInt(receivedQtyBase);
  const totalCostMicro =
    BigInt(oldQtyBase) * BigInt(oldAvgCostMicro) + BigInt(receivedQtyBase) * BigInt(receivedUnitCostMicro);
  const newAvg = roundHalfUp(totalCostMicro, totalQty);
  return {
    avgCostMicroPerBase: newAvg,
    costStatus: oldCostStatus === 'estimated' ? 'estimated' : 'known',
  };
}

/**
 * Allocates extra purchase costs across lines proportionally using integer math,
 * assigning any rounding remainder to the largest line (PDF p.38).
 */
export function allocateProportionalCosts(totalAdditionalMinor: number, weights: number[]): number[] {
  assertValidNonNegativeMinor(totalAdditionalMinor, 'totalAdditionalMinor');
  if (weights.length === 0) return [];
  if (totalAdditionalMinor === 0) return weights.map(() => 0);

  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    const equal = Math.floor(totalAdditionalMinor / weights.length);
    const out = weights.map(() => equal);
    out[0] += totalAdditionalMinor - equal * weights.length;
    return out;
  }

  let allocatedSum = 0;
  let largestIdx = 0;
  const allocations = weights.map((w, idx) => {
    if (w > weights[largestIdx]) largestIdx = idx;
    const share = Number((BigInt(totalAdditionalMinor) * BigInt(Math.max(0, w))) / BigInt(totalWeight));
    allocatedSum += share;
    return share;
  });

  const remainder = totalAdditionalMinor - allocatedSum;
  if (remainder !== 0) {
    allocations[largestIdx] += remainder;
  }
  return allocations;
}

/**
 * Rejects digit sequences matching Luhn-valid 13-19 digit card numbers inside references (PDF p.29).
 */
export function isLuhnValidCardSequence(text: string | undefined | null): boolean {
  if (!text) return false;
  const candidates = text.match(/[\d][\d\s\-]{11,25}[\d]/g) ?? [];
  for (const raw of candidates) {
    const digits = raw.replace(/[\s\-]/g, '');
    if (digits.length < 13 || digits.length > 19 || !/^\d+$/.test(digits)) continue;
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let digit = digits.charCodeAt(i) - 48;
      if (shouldDouble) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      shouldDouble = !shouldDouble;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

/**
 * Server normalization for search & duplicate comparison (PDF p.6 & p.8):
 * lowercase, accents removed, punctuation stripped, internal whitespace collapsed.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Precomputed searchTokens: whole words, prefixes length 2..6, aliases, full barcode and SKU (PDF p.8).
 */
export function buildSearchTokens(input: {
  name: string;
  aliases?: string[];
  sku?: string;
  barcode?: string;
}): string[] {
  const tokens = new Set<string>();
  const addWords = (text: string) => {
    const norm = normalizeSearchText(text);
    if (!norm) return;
    const words = norm.split(' ').filter(Boolean);
    for (const word of words) {
      tokens.add(word);
      const maxPref = Math.min(6, word.length);
      for (let len = 2; len <= maxPref; len++) {
        tokens.add(word.slice(0, len));
      }
    }
  };
  addWords(input.name);
  for (const alias of input.aliases ?? []) {
    addWords(alias);
  }
  if (input.sku?.trim()) {
    tokens.add(input.sku.trim().toLowerCase());
  }
  if (input.barcode?.trim()) {
    tokens.add(input.barcode.trim().toLowerCase());
  }
  return Array.from(tokens).slice(0, 120);
}

/**
 * Computes YYYY-MM-DD local businessDate in the merchant IANA timezone (PDF p.5 & p.28).
 */
export function computeBusinessDate(isoTimestamp: string, timezone = 'Africa/Lagos'): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    throw new AppDomainError('VALIDATION_ERROR', 'Invalid timestamp supplied for businessDate.');
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
}

export function enumerateBusinessDates(fromDate: string, toDate: string): string[] {
  const result: string[] = [];
  let cursor = fromDate;
  while (cursor <= toDate && result.length <= 2000) {
    result.push(cursor);
    cursor = addDaysToDateString(cursor, 1);
  }
  return result;
}

export function dayDiffInclusive(fromDate: string, toDate: string): number {
  const start = Date.parse(`${fromDate}T00:00:00Z`);
  const end = Date.parse(`${toDate}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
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
