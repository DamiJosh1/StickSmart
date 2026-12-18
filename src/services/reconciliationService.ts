import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { getMerchantDailyBusiness } from './calculatorService';
import { persistWorkspaceDoc } from './workspaceFirestoreService';
import { formatKobo, koboToNaira, nairaToKobo, toBusinessDate } from '../utils/money';
import type {
  CloseoutStepState,
  DailyCloseoutRecord,
  DailySummarySnapshot,
  Kobo,
} from '../types';

export interface BankTransferLine {
  id: string;
  reference: string;
  description: string;
  amountKobo: Kobo;
  direction: 'in' | 'out';
  recordedAt: string;
}

export interface CashDrawerSummary {
  businessDate: string;
  openingFloatKobo: Kobo;
  cashSalesAndRepaymentsKobo: Kobo;
  cashExpensesKobo: Kobo;
  cashRefundsKobo: Kobo;
  cashWithdrawalsKobo: Kobo;
  expectedClosingCashKobo: Kobo;
  bankTransfers: BankTransferLine[];
}

const DEFAULT_STEPS: Omit<CloseoutStepState, 'attentionCount'>[] = [
  { stepNumber: 1, key: 'sales', title: "Today's recorded sales", status: 'Completed' },
  { stepNumber: 2, key: 'missed_sales', title: 'Missed sales', status: 'Needs attention' },
  { stepNumber: 3, key: 'purchases', title: 'Received supplier goods', status: 'Completed' },
  { stepNumber: 4, key: 'expenses', title: 'Outstanding expenses', status: 'Needs attention' },
  { stepNumber: 5, key: 'credit', title: 'Customer credit', status: 'Completed' },
  { stepNumber: 6, key: 'returns', title: 'Refunds and returns', status: 'Completed' },
  { stepNumber: 7, key: 'cash', title: 'Cash reconciliation (optional)', status: 'Needs attention' },
  { stepNumber: 8, key: 'stock_alerts', title: 'Stock alerts and discrepancies', status: 'Completed' },
  { stepNumber: 9, key: 'unresolved', title: 'Unresolved transactions', status: 'Completed' },
  { stepNumber: 10, key: 'close', title: 'Close the day', status: 'Needs attention' },
];

export const reconciliationService = {
  getPreviousClosingCashNaira(merchantId: string): number {
    const recs = getStoreState().reconciliations.filter(
      (r) =>
        r.merchantId === merchantId &&
        r.status === 'Reconciled' &&
        r.countedCashTotal !== null &&
        r.countedCashTotal !== undefined
    );
    return recs[0]?.countedCashTotal ?? 0;
  },

  computeCashDrawerSummary(
    merchantId: string,
    businessDate: string,
    openingFloatNaira: number,
    cashWithdrawalsNaira: number
  ): CashDrawerSummary {
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const tz = merchant?.timezone ?? 'Africa/Lagos';

    const openingFloatKobo = nairaToKobo(openingFloatNaira);
    const cashWithdrawalsKobo = nairaToKobo(cashWithdrawalsNaira);

    // Cash sales paid on businessDate
    let cashSalesKobo = 0;
    const bankTransfers: BankTransferLine[] = [];

    for (const sale of state.sales) {
      if (sale.merchantId !== merchantId) continue;
      if (sale.recordStatus === 'Cancelled' || sale.recordStatus === 'Draft' || sale.syncState !== 'Synced') {
        continue;
      }
      const sDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
      if (sDate !== businessDate) continue;

      const net = Math.max(0, (sale.totalAmount ?? 0) - (sale.discountAmount ?? 0));
      const paid = sale.paymentMethod === 'Credit / unpaid' ? sale.paidAmount ?? 0 : sale.paidAmount ?? net;
      if (sale.paymentMethod === 'Cash') {
        cashSalesKobo += nairaToKobo(paid);
      } else if (sale.paymentMethod === 'Transfer' && paid > 0) {
        bankTransfers.push({
          id: sale.id,
          reference: sale.reference,
          description: `Sale (${sale.customerLabel || 'Walk-in'})`,
          amountKobo: nairaToKobo(paid),
          direction: 'in',
          recordedAt: sale.recordedAt,
        });
      }
    }

    // Unallocated cash/transfer turnover
    for (const ua of state.unallocatedSales) {
      if (ua.merchantId !== merchantId || ua.recordStatus !== 'Confirmed' || ua.syncState !== 'Synced') {
        continue;
      }
      if (ua.businessDate !== businessDate) continue;
      if (ua.paymentMethod === 'Cash') {
        cashSalesKobo += nairaToKobo(ua.amount);
      } else if (ua.paymentMethod === 'Transfer') {
        bankTransfers.push({
          id: ua.id,
          reference: ua.reference,
          description: 'Unallocated transfer turnover',
          amountKobo: nairaToKobo(ua.amount),
          direction: 'in',
          recordedAt: ua.recordedAt,
        });
      }
    }

    // Customer credit repayments received on businessDate
    for (const pay of state.customerPayments) {
      if (pay.merchantId !== merchantId || pay.syncState !== 'Synced') continue;
      if (pay.businessDate !== businessDate) continue;
      if (pay.method === 'Cash') {
        cashSalesKobo += nairaToKobo(pay.amount);
      } else if (pay.method === 'Transfer') {
        bankTransfers.push({
          id: pay.id,
          reference: pay.saleReference,
          description: `Credit repayment (${pay.customerLabel})`,
          amountKobo: nairaToKobo(pay.amount),
          direction: 'in',
          recordedAt: pay.receivedAt,
        });
      }
    }

    // Confirmed Cash operating expenses
    const cashExpensesKobo = state.expenses
      .filter(
        (e) =>
          e.merchantId === merchantId &&
          e.recordStatus === 'Confirmed' &&
          e.syncState === 'Synced' &&
          e.businessDate === businessDate &&
          e.paymentMethod === 'Cash'
      )
      .reduce((sum, e) => sum + nairaToKobo(e.amount), 0);

    // Cash vs Transfer refunds
    let cashRefundsKobo = 0;
    for (const ref of state.refunds) {
      if (
        ref.merchantId !== merchantId ||
        ref.recordStatus !== 'Confirmed' ||
        ref.syncState !== 'Synced' ||
        !ref.refundConfirmed ||
        ref.businessDate !== businessDate
      ) {
        continue;
      }
      if (ref.outcome === 'Cash refund') {
        cashRefundsKobo += nairaToKobo(ref.refundAmount);
      } else if (ref.outcome === 'Transfer refund') {
        bankTransfers.push({
          id: ref.id,
          reference: ref.reference,
          description: `Transfer refund (${ref.productName})`,
          amountKobo: nairaToKobo(ref.refundAmount),
          direction: 'out',
          recordedAt: ref.recordedAt,
        });
      }
    }

    const expectedClosingCashKobo =
      openingFloatKobo +
      cashSalesKobo -
      cashExpensesKobo -
      cashRefundsKobo -
      cashWithdrawalsKobo;

    return {
      businessDate,
      openingFloatKobo,
      cashSalesAndRepaymentsKobo: cashSalesKobo,
      cashExpensesKobo,
      cashRefundsKobo,
      cashWithdrawalsKobo,
      expectedClosingCashKobo,
      bankTransfers: bankTransfers.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    };
  },

  computeCloseoutState(merchantId: string, businessDate: string): DailyCloseoutRecord {
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const tz = merchant?.timezone ?? 'Africa/Lagos';

    const existing = state.closeouts.find(
      (c) => c.merchantId === merchantId && c.businessDate === businessDate
    );

    const calc = getMerchantDailyBusiness({
      merchantId,
      range: { preset: 'custom', customStartDate: businessDate, customEndDate: businessDate },
    });

    const awaitingPurchases = state.purchases.filter(
      (p) => p.merchantId === merchantId && p.status === 'Awaiting delivery'
    );
    const openDiscrepancies = state.supplierDiscrepancies.filter(
      (d) => d.merchantId === merchantId && d.resolution === 'Open'
    );
    const quarantineProducts = state.products.filter(
      (p) => p.merchantId === merchantId && (p.quarantineQuantity ?? 0) > 0
    );
    const lowStockVerified = state.products.filter(
      (p) =>
        p.merchantId === merchantId &&
        p.status.confidence === 'Verified' &&
        p.status.quantityState !== 'In stock'
    );
    const recToday = state.reconciliations.find(
      (r) =>
        r.merchantId === merchantId &&
        r.status === 'Reconciled' &&
        (r.businessDate ?? toBusinessDate(r.date, tz)) === businessDate
    );

    const pendingCount = calc.excludedRecords.length;

    const unresolvedItems: string[] = [];
    if (pendingCount > 0) {
      unresolvedItems.push(
        `${pendingCount} unconfirmed, draft, or pending-sync record(s) are excluded from today's totals.`
      );
    }
    if (calc.missingCostLineCount > 0) {
      unresolvedItems.push(
        `Profit estimate is Incomplete because ${calc.missingCostProductIds.length} sold product(s) have unknown cost.`
      );
    }
    if (calc.unallocatedSalesKobo > 0) {
      unresolvedItems.push(
        `${formatKobo(calc.unallocatedSalesKobo, merchant?.currency)} of unallocated turnover has no product breakdown.`
      );
    }
    if (awaitingPurchases.length > 0) {
      unresolvedItems.push(
        `${awaitingPurchases.length} supplier invoice(s) are still awaiting delivery confirmation.`
      );
    }
    if (openDiscrepancies.length > 0) {
      unresolvedItems.push(`${openDiscrepancies.length} supplier discrepancy record(s) remain Open.`);
    }
    if (quarantineProducts.length > 0) {
      unresolvedItems.push(
        `${quarantineProducts.length} product(s) have returned items in Quarantine awaiting inspection.`
      );
    }

    const attentionByStep: Record<number, number> = {
      1: calc.supportingIds.salesRevenue.length === 0 ? 1 : 0,
      2: 0,
      3: awaitingPurchases.length,
      4: 0,
      5: calc.openCreditCustomerCount,
      6: quarantineProducts.length,
      7: recToday ? 0 : 1,
      8: openDiscrepancies.length + lowStockVerified.length,
      9: pendingCount,
      10: unresolvedItems.length,
    };

    const steps: CloseoutStepState[] = DEFAULT_STEPS.map((def) => {
      const saved = existing?.steps.find((s) => s.stepNumber === def.stepNumber);
      const count = attentionByStep[def.stepNumber] ?? 0;
      const defaultStatus: CloseoutStepState['status'] =
        saved?.status ?? (count > 0 ? 'Needs attention' : 'Completed');
      return {
        ...def,
        status: defaultStatus,
        attentionCount: count,
        note: saved?.note,
      };
    });

    return {
      id: existing?.id ?? `close_${merchantId}_${businessDate}`,
      merchantId,
      businessDate,
      status: existing?.status ?? 'In progress',
      steps,
      unresolvedItems,
      closedWithUnresolvedAck: existing?.closedWithUnresolvedAck ?? false,
      closedBy: existing?.closedBy,
      closedAt: existing?.closedAt,
      updatedAt: existing?.updatedAt ?? new Date().toISOString(),
    };
  },

  async updateStepStatus(
    merchantId: string,
    businessDate: string,
    stepNumber: number,
    status: CloseoutStepState['status'],
    note?: string
  ): Promise<DailyCloseoutRecord> {
    const state = getStoreState();
    if (!state.isDemoMode) {
      billingService.assertWritable(merchantId, 'update daily closeout checklist');
    }
    await simulateDelay(100);
    const current = reconciliationService.computeCloseoutState(merchantId, businessDate);
    const now = new Date().toISOString();
    const updated: DailyCloseoutRecord = {
      ...current,
      status: current.status === 'Closed' ? 'Closed' : 'In progress',
      steps: current.steps.map((s) =>
        s.stepNumber === stepNumber ? { ...s, status, note: note ?? s.note } : s
      ),
      updatedAt: now,
    };

    setStoreState((prev) => ({
      ...prev,
      closeouts: prev.closeouts.some((c) => c.id === updated.id)
        ? prev.closeouts.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...prev.closeouts],
    }));

    if (!state.isDemoMode) {
      const existingSummary = state.dailySummaries.find(
        (d) => d.merchantId === merchantId && d.businessDate === businessDate
      );
      await persistWorkspaceDoc(merchantId, 'app_closeouts', updated.id, {
        ...(updated as unknown as Record<string, unknown>),
        ...(existingSummary ? { summarySnapshot: existingSummary } : {}),
      });
    }

    return updated;
  },

  async closeDay(
    merchantId: string,
    businessDate: string,
    closedWithUnresolvedAck: boolean
  ): Promise<{ closeout: DailyCloseoutRecord; summary: DailySummarySnapshot }> {
    const preState = getStoreState();
    if (!preState.isDemoMode) {
      billingService.assertWritable(merchantId, 'close the business day');
    }
    await simulateDelay(220);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const tz = merchant?.timezone ?? 'Africa/Lagos';
    const current = reconciliationService.computeCloseoutState(merchantId, businessDate);

    if (current.unresolvedItems.length > 0 && !closedWithUnresolvedAck) {
      throw new Error('Acknowledge the unresolved items before closing the business day.');
    }

    const now = new Date().toISOString();
    const actor = state.user?.name ?? 'Merchant';

    const closedRecord: DailyCloseoutRecord = {
      ...current,
      status: 'Closed',
      steps: current.steps.map((s) =>
        s.stepNumber === 10 ? { ...s, status: 'Completed' } : s
      ),
      closedWithUnresolvedAck,
      closedBy: actor,
      closedAt: now,
      updatedAt: now,
    };

    const calc = getMerchantDailyBusiness({
      merchantId,
      range: { preset: 'custom', customStartDate: businessDate, customEndDate: businessDate },
    });

    const summarySnapshot: DailySummarySnapshot = {
      id: `dsum_${merchantId}_${businessDate}`,
      merchantId,
      businessDate,
      preparedAt: now,
      closedStatus: 'Closed',
      closedBy: actor,
      supportingRecordIds: Array.from(
        new Set([
          ...calc.supportingIds.salesRevenue,
          ...calc.supportingIds.recordedExpenses,
          ...calc.supportingIds.goodsBought,
          ...calc.supportingIds.stockLosses,
          ...calc.supportingIds.refunds,
        ])
      ),
      amendedAfterClose: false,
    };

    setStoreState((prev) => ({
      ...prev,
      closeouts: prev.closeouts.some((c) => c.id === closedRecord.id)
        ? prev.closeouts.map((c) => (c.id === closedRecord.id ? closedRecord : c))
        : [closedRecord, ...prev.closeouts],
      dailySummaries: prev.dailySummaries.some((d) => d.id === summarySnapshot.id)
        ? prev.dailySummaries.map((d) => (d.id === summarySnapshot.id ? summarySnapshot : d))
        : [summarySnapshot, ...prev.dailySummaries],
    }));

    if (!state.isDemoMode) {
      await persistWorkspaceDoc(merchantId, 'app_closeouts', closedRecord.id, {
        ...(closedRecord as unknown as Record<string, unknown>),
        summarySnapshot,
      });
    }

    return { closeout: closedRecord, summary: summarySnapshot };
  },

  koboToDisplayNaira(kobo: Kobo): number {
    return koboToNaira(kobo);
  },
};
