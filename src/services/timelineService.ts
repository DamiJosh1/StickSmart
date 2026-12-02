import {
  buildPurchaseDetailRoute,
  buildSaleDetailRoute,
  ROUTES,
} from '../routes/routes';
import type { RecordStatus, TimelineEvent } from '../types';
import { nairaToKobo, toBusinessDate } from '../utils/money';
import { getStoreState } from './dataStore';

export function buildMerchantTimeline(merchantId: string): TimelineEvent[] {
  const s = getStoreState();
  const merchant = s.merchants.find((m) => m.id === merchantId);
  const tz = merchant?.timezone || 'Africa/Lagos';
  const events: TimelineEvent[] = [];

  for (const sale of s.sales) {
    if (sale.merchantId !== merchantId) continue;
    const status: RecordStatus =
      sale.recordStatus || (sale.syncState === 'Pending sync' ? 'Pending sync' : 'Confirmed');
    const bDate = sale.businessDate ?? toBusinessDate(sale.recordedAt, tz);
    events.push({
      id: `tl_sale_${sale.id}`,
      type: 'Sale',
      businessDate: bDate,
      recordedAt: sale.recordedAt,
      isLateEntry: sale.entryType === 'Late entry',
      periodCovered: sale.periodCovered,
      description: `${sale.reference} • ${sale.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`).join(', ')}`,
      amountKobo: sale.totalAmount != null ? nairaToKobo(sale.totalAmount) : null,
      quantityDisplay: `${sale.items.reduce((a, b) => a + b.quantity, 0)} item(s)`,
      paymentMethod: sale.paymentMethod,
      status,
      recordedBy: sale.recordedBy,
      sourceRoute: buildSaleDetailRoute(sale.id),
      needsAttention:
        status !== 'Confirmed' || sale.hasMissingPrices || sale.items.some((i) => i.unitCostSnapshot == null),
    });
  }

  for (const unalloc of s.unallocatedSales) {
    if (unalloc.merchantId !== merchantId) continue;
    events.push({
      id: `tl_unalloc_${unalloc.id}`,
      type: 'Unallocated sale',
      businessDate: unalloc.businessDate,
      recordedAt: unalloc.recordedAt,
      isLateEntry: unalloc.entryType === 'Late entry',
      periodCovered: unalloc.periodCovered,
      description: `${unalloc.reference} • Unallocated ${unalloc.paymentMethod} turnover${unalloc.allocatedToSaleId ? ' (allocated)' : ' (needs breakdown)'}`,
      amountKobo: nairaToKobo(unalloc.amount),
      paymentMethod: unalloc.paymentMethod,
      status: unalloc.recordStatus,
      recordedBy: unalloc.recordedBy,
      sourceRoute: ROUTES.SALES_CATCH_UP,
      needsAttention: !unalloc.allocatedToSaleId,
    });
  }

  for (const p of s.customerPayments) {
    if (p.merchantId !== merchantId) continue;
    const status: RecordStatus = p.syncState === 'Pending sync' ? 'Pending sync' : 'Confirmed';
    events.push({
      id: `tl_cpay_${p.id}`,
      type: 'Customer payment',
      businessDate: p.businessDate,
      recordedAt: p.receivedAt,
      isLateEntry: false,
      description: `Credit repayment from ${p.customerLabel} on ${p.saleReference}`,
      amountKobo: nairaToKobo(p.amount),
      paymentMethod: p.method,
      status,
      recordedBy: p.recordedBy,
      sourceRoute: ROUTES.CUSTOMER_CREDIT,
      needsAttention: status !== 'Confirmed',
    });
  }

  for (const pur of s.purchases) {
    if (pur.merchantId !== merchantId) continue;
    const bDate = pur.businessDate ?? toBusinessDate(pur.purchaseDate || pur.recordedAt, tz);
    const status: RecordStatus =
      pur.status === 'Awaiting delivery'
        ? 'Pending confirmation'
        : pur.recordStatus || (pur.syncState === 'Pending sync' ? 'Pending sync' : 'Confirmed');
    events.push({
      id: `tl_pur_${pur.id}`,
      type: 'Purchase received',
      businessDate: bDate,
      recordedAt: pur.recordedAt,
      isLateEntry: false,
      description: `${pur.reference} • ${pur.supplierName || 'Supplier'} (${pur.status})`,
      amountKobo: pur.totalCost != null ? nairaToKobo(pur.totalCost) : null,
      quantityDisplay: `${pur.items.length} line(s)`,
      status,
      recordedBy: pur.recordedBy,
      sourceRoute: buildPurchaseDetailRoute(pur.id),
      needsAttention: pur.status !== 'Received' || status !== 'Confirmed',
    });
  }

  for (const exp of s.expenses) {
    if (exp.merchantId !== merchantId) continue;
    events.push({
      id: `tl_exp_${exp.id}`,
      type: 'Expense',
      businessDate: exp.businessDate,
      recordedAt: exp.recordedAt,
      isLateEntry: exp.entryType === 'Late entry',
      description: `${exp.reference} • ${exp.category}: ${exp.description}`,
      amountKobo: nairaToKobo(exp.amount),
      paymentMethod: exp.paymentMethod,
      status: exp.recordStatus,
      recordedBy: exp.recordedBy,
      sourceRoute: ROUTES.EXPENSES,
      needsAttention: exp.recordStatus !== 'Confirmed',
    });
  }

  for (const ref of s.refunds) {
    if (ref.merchantId !== merchantId) continue;
    events.push({
      id: `tl_ref_${ref.id}`,
      type: 'Customer return',
      businessDate: ref.businessDate,
      recordedAt: ref.recordedAt,
      isLateEntry: false,
      description: `${ref.reference} • ${ref.quantity} ${ref.unit} ${ref.productName} (${ref.outcome})`,
      amountKobo: -nairaToKobo(ref.refundAmount),
      status: ref.recordStatus,
      recordedBy: ref.recordedBy,
      sourceRoute: ROUTES.RETURNS,
      needsAttention: !ref.stockReturnConfirmed || !ref.refundConfirmed,
    });
  }

  for (const loss of s.stockLosses) {
    if (loss.merchantId !== merchantId) continue;
    events.push({
      id: `tl_loss_${loss.id}`,
      type: 'Stock loss',
      businessDate: loss.businessDate,
      recordedAt: loss.recordedAt,
      isLateEntry: loss.entryType === 'Late entry',
      description: `${loss.reference} • ${loss.quantity} ${loss.unit} ${loss.productName} (${loss.reason})`,
      amountKobo: loss.totalCost != null ? nairaToKobo(loss.totalCost) : null,
      quantityDisplay: `${loss.quantity} ${loss.unit}`,
      status: loss.recordStatus,
      recordedBy: loss.recordedBy,
      sourceRoute: ROUTES.STOCK_LOSSES,
      needsAttention: loss.unitCostSnapshot == null,
    });
  }

  for (const sret of s.supplierReturns) {
    if (sret.merchantId !== merchantId) continue;
    events.push({
      id: `tl_sret_${sret.id}`,
      type: 'Supplier return',
      businessDate: sret.businessDate,
      recordedAt: sret.recordedAt,
      isLateEntry: false,
      description: `${sret.reference} • To ${sret.supplierName}: ${sret.quantity} ${sret.unit} ${sret.productName}`,
      amountKobo: sret.expectedAmount != null ? nairaToKobo(sret.expectedAmount) : null,
      status: sret.confirmationStatus === 'Draft' ? 'Draft' : 'Confirmed',
      recordedBy: sret.recordedBy,
      sourceRoute: ROUTES.RETURNS,
      needsAttention: sret.creditStatus === 'Expected',
    });
  }

  for (const st of s.stocktakes) {
    if (st.merchantId !== merchantId) continue;
    const ts = st.completedAt || st.createdAt;
    events.push({
      id: `tl_st_${st.id}`,
      type: 'Stock count',
      businessDate: toBusinessDate(ts, tz),
      recordedAt: ts,
      isLateEntry: false,
      description: `${st.title} (${st.entries.length} item(s), ${st.status})`,
      amountKobo: null,
      status: st.status === 'Draft' ? 'Draft' : 'Confirmed',
      recordedBy: st.createdBy,
      sourceRoute: ROUTES.STOCKTAKE,
      needsAttention: st.status === 'Draft',
    });
  }

  for (const rec of s.reconciliations) {
    if (rec.merchantId !== merchantId) continue;
    const ts = rec.completedAt || rec.createdAt;
    events.push({
      id: `tl_rec_${rec.id}`,
      type: 'Cash reconciliation',
      businessDate: rec.businessDate ?? toBusinessDate(ts, tz),
      recordedAt: ts,
      isLateEntry: false,
      description: `Cash count (${rec.status})${rec.cashDifference ? ` • Diff ₦${rec.cashDifference.toLocaleString()}` : ''}`,
      amountKobo: rec.countedCashTotal != null ? nairaToKobo(rec.countedCashTotal) : null,
      status: rec.status === 'Draft' ? 'Draft' : 'Confirmed',
      recordedBy: rec.recordedBy,
      sourceRoute: ROUTES.RECONCILIATION,
      needsAttention: Boolean(rec.cashDifference && Math.abs(rec.cashDifference) > 0),
    });
  }

  for (const cls of s.closeouts) {
    if (cls.merchantId !== merchantId) continue;
    events.push({
      id: `tl_cls_${cls.id}`,
      type: 'Closeout',
      businessDate: cls.businessDate,
      recordedAt: cls.closedAt || cls.updatedAt,
      isLateEntry: false,
      description: `End-of-day closeout for ${cls.businessDate} (${cls.status})`,
      amountKobo: null,
      status: cls.status === 'Closed' ? 'Confirmed' : 'Pending confirmation',
      recordedBy: cls.closedBy || 'Merchant',
      sourceRoute: ROUTES.CLOSEOUT,
      needsAttention: cls.unresolvedItems.length > 0 || cls.status !== 'Closed',
    });
  }

  return events.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}
