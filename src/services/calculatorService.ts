import { calculateDailyBusiness } from '../calculations/dailyBusinessCalculator';
import type { CalculatorDateRange, DailyCalculatorResult } from '../types';
import { toBusinessDate } from '../utils/money';
import { getStoreState, persistSessionCalculatorRange, setStoreState } from './dataStore';

export function setCalculatorDateRange(range: CalculatorDateRange): void {
  persistSessionCalculatorRange(range);
  setStoreState((prev) => ({
    ...prev,
    calculatorRange: range,
  }));
}

export function getMerchantDailyBusiness(options?: {
  merchantId?: string;
  range?: CalculatorDateRange;
  includeUnconfirmed?: boolean;
}): DailyCalculatorResult {
  const s = getStoreState();
  const merchant =
    s.merchants.find((m) => m.id === (options?.merchantId || s.activeMerchantId)) ?? s.merchants[0];
  const range = options?.range ?? s.calculatorRange;
  const todayStr = toBusinessDate(new Date(), merchant.timezone);
  const closedToday = s.closeouts.some(
    (c) => c.merchantId === merchant.id && c.businessDate === todayStr && c.status === 'Closed'
  );

  return calculateDailyBusiness({
    merchant,
    range,
    sales: s.sales,
    unallocatedSales: s.unallocatedSales,
    payments: s.customerPayments,
    purchases: s.purchases,
    expenses: s.expenses,
    refunds: s.refunds,
    stockLosses: s.stockLosses,
    includeUnconfirmed: options?.includeUnconfirmed ?? false,
    closedToday,
  });
}
