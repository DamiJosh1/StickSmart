import type { CustomerPayment, PaymentMethod, Sale } from '../types';
import { nairaToKobo, toBusinessDate } from '../utils/money';
import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc } from './workspaceFirestoreService';

export interface CreditAccountSummary {
  sale: Sale;
  customerLabel: string;
  originalAmountKobo: number;
  paidAtSaleKobo: number;
  laterRepaidKobo: number;
  paidSoFarKobo: number;
  remainingBalanceKobo: number;
  repayments: CustomerPayment[];
  isSettled: boolean;
}

export interface RecordRepaymentInput {
  merchantId: string;
  saleId: string;
  amount: number;
  method: Exclude<PaymentMethod, 'Credit / unpaid'>;
  businessDate?: string;
  notes?: string;
  idempotencyKey?: string;
}

export const creditService = {
  listCreditAccounts(merchantId: string): CreditAccountSummary[] {
    const state = getStoreState();
    const merchantSales = state.sales.filter(
      (s) =>
        s.merchantId === merchantId &&
        s.recordStatus !== 'Cancelled' &&
        s.recordStatus !== 'Reversed'
    );
    const payments = state.customerPayments.filter((p) => p.merchantId === merchantId);

    const summaries: CreditAccountSummary[] = [];
    for (const sale of merchantSales) {
      const originalKobo = nairaToKobo(sale.totalAmount ?? 0);
      if (originalKobo <= 0) continue;

      const paidAtSaleKobo =
        sale.paymentMethod === 'Credit / unpaid'
          ? nairaToKobo(sale.paidAmount ?? 0)
          : sale.paidAmount != null
          ? Math.min(originalKobo, nairaToKobo(sale.paidAmount))
          : originalKobo;

      const linkedRepayments = payments.filter((p) => p.saleId === sale.id);
      const laterRepaidKobo = linkedRepayments.reduce((acc, p) => acc + nairaToKobo(p.amount), 0);
      const paidSoFarKobo = paidAtSaleKobo + laterRepaidKobo;
      const remainingBalanceKobo = Math.max(0, originalKobo - paidSoFarKobo);

      const wasCreditOrPartial =
        sale.paymentMethod === 'Credit / unpaid' || paidAtSaleKobo < originalKobo || linkedRepayments.length > 0;

      if (wasCreditOrPartial) {
        summaries.push({
          sale,
          customerLabel: sale.customerLabel || sale.notes || sale.reference,
          originalAmountKobo: originalKobo,
          paidAtSaleKobo,
          laterRepaidKobo,
          paidSoFarKobo,
          remainingBalanceKobo,
          repayments: linkedRepayments,
          isSettled: remainingBalanceKobo === 0,
        });
      }
    }

    return summaries.sort((a, b) => {
      if (a.isSettled !== b.isSettled) return a.isSettled ? 1 : -1;
      return b.sale.recordedAt.localeCompare(a.sale.recordedAt);
    });
  },

  async recordRepayment(input: RecordRepaymentInput): Promise<CustomerPayment> {
    const preState = getStoreState();
    if (!preState.isDemoMode) {
      billingService.assertWritable(input.merchantId, 'record a customer repayment');
    }
    await simulateDelay(180);
    const state = getStoreState();
    const accounts = creditService.listCreditAccounts(input.merchantId);
    const target = accounts.find((a) => a.sale.id === input.saleId);
    if (!target) {
      throw new Error('Linked credit sale could not be found.');
    }
    if (input.amount <= 0 || Number.isNaN(input.amount)) {
      throw new Error('Repayment amount must be greater than zero.');
    }

    const amountKobo = nairaToKobo(input.amount);
    if (amountKobo > target.remainingBalanceKobo) {
      const remNaira = (target.remainingBalanceKobo / 100).toLocaleString('en-NG');
      throw new Error(
        `Repayment exceeds the confirmed remaining balance (₦${remNaira}). Enter ₦${remNaira} to settle this credit sale, or record extra customer deposit as store credit.`
      );
    }

    const key = input.idempotencyKey || `cpay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const dup = state.customerPayments.find((p) => p.idempotencyKey === key);
    if (dup) return dup;

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';
    const now = new Date().toISOString();
    const isOffline = state.connectionStatus === 'Offline';

    const payment: CustomerPayment = {
      id: `cpay_${Date.now()}`,
      merchantId: input.merchantId,
      saleId: target.sale.id,
      saleReference: target.sale.reference,
      customerLabel: target.customerLabel,
      amount: Math.round(input.amount * 100) / 100,
      method: input.method,
      businessDate: input.businessDate || toBusinessDate(now, tz),
      receivedAt: now,
      recordedBy: state.user?.name ?? 'Merchant',
      idempotencyKey: key,
      syncState: isOffline ? 'Pending sync' : 'Synced',
      notes: input.notes?.trim() || undefined,
    };

    setStoreState((prev) => ({
      ...prev,
      customerPayments: [payment, ...prev.customerPayments],
    }));

    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        input.merchantId,
        'app_customer_payments',
        payment.id,
        payment as unknown as Record<string, unknown>
      );
    }

    return payment;
  },
};
