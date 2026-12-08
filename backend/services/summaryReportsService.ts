// Batch 2 Daily Business Calculator, 10 Financial & Inventory Reports,
// Derived Financial Summaries & Database Invariant Verification
// Enforces PDF Pages 4, 25-28, 33, 37, 42, 48.

import { z } from 'zod';
import {
  AppDomainError,
  COST_MICRO_SCALE,
  GetBusinessSummarySchema,
  GetFinancialReportSchema,
  PERMISSION_KEYS,
  addDaysToDateString,
  computeBusinessDate,
  createReferenceId,
  dayDiffInclusive,
  enumerateBusinessDates,
  parseStrictInput,
  roundHalfUp,
  type BusinessSummaryResponse,
  type CalculatorMoneyMetric,
  type CalculatorQuantityMetric,
  type FinancialSummaryDoc,
  type IntegrityIssueDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { OperationsRepository, OperationsTransaction } from '../operationsRepository';
import {
  canMemberAccessStore,
  canViewFinance,
  decodeCursor,
  encodeCursor,
  formatMutationResponse,
  loadAuthorizedContext,
  type AuthorizedContext,
  type Batch2CallerContext,
} from './batch2Helpers';

const RebuildSummarySchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

const ExportReportSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    reportType: GetFinancialReportSchema.shape.reportType,
    format: z.enum(['csv', 'json']).default('csv'),
    storeIds: GetFinancialReportSchema.shape.storeIds,
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

const MAX_DETAIL_RANGE_DAYS = 366;
const MAX_SUMMARY_RANGE_DAYS = 365 * 5;
const MAX_EXPORT_ROWS = 5000;

function resolvePermittedStores(
  ctx: AuthorizedContext,
  requested: 'all_permitted' | string[],
  allStoreIds: string[]
): string[] {
  const permitted = allStoreIds.filter((id) => canMemberAccessStore(ctx.membership, id));
  if (requested === 'all_permitted') {
    return permitted;
  }
  for (const id of requested) {
    if (!allStoreIds.includes(id)) {
      throw new AppDomainError('NOT_FOUND', `Store "${id}" not found in this business.`);
    }
    if (!canMemberAccessStore(ctx.membership, id)) {
      throw new AppDomainError('FORBIDDEN_STORE', `You do not have access to store "${id}".`);
    }
  }
  return requested;
}

function resolveDateRange(
  range: 'today' | 'yesterday' | 'current_week' | 'current_month' | 'custom',
  timezone: string,
  weekStartsOn: 'Monday' | 'Sunday',
  fromDateInput?: string,
  toDateInput?: string
): { from: string; to: string; todayStr: string } {
  const nowIso = new Date().toISOString();
  const todayStr = computeBusinessDate(nowIso, timezone);

  if (range === 'today') {
    return { from: todayStr, to: todayStr, todayStr };
  }
  if (range === 'yesterday') {
    const yest = addDaysToDateString(todayStr, -1);
    return { from: yest, to: yest, todayStr };
  }
  if (range === 'current_week') {
    const [y, m, d] = todayStr.split('-').map(Number);
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun, 1 = Mon
    const startDow = weekStartsOn === 'Sunday' ? 0 : 1;
    const diff = (utcDay - startDow + 7) % 7;
    return { from: addDaysToDateString(todayStr, -diff), to: todayStr, todayStr };
  }
  if (range === 'current_month') {
    return { from: `${todayStr.slice(0, 7)}-01`, to: todayStr, todayStr };
  }

  if (!fromDateInput || !toDateInput) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      'fromDate and toDate are required when range is "custom".'
    );
  }
  if (fromDateInput > toDateInput) {
    throw new AppDomainError('VALIDATION_FAILED', 'fromDate must be before or equal to toDate.');
  }
  const span = dayDiffInclusive(fromDateInput, toDateInput);
  if (span > MAX_DETAIL_RANGE_DAYS) {
    throw new AppDomainError(
      'RANGE_TOO_LARGE',
      `Custom range (${span} days) exceeds the maximum of ${MAX_DETAIL_RANGE_DAYS} days.`
    );
  }
  return { from: fromDateInput, to: toDateInput, todayStr };
}

export class Batch2SummaryReportsService {
  constructor(private readonly repo: OperationsRepository) {}

  async getBusinessSummary(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetBusinessSummarySchema, rawInput);
    const nowIso = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      return this.computeBusinessSummaryInTx(tx, callerCtx, input, nowIso);
    });
  }

  private async computeBusinessSummaryInTx(
    tx: OperationsTransaction,
    callerCtx: Batch2CallerContext,
    input: z.infer<typeof GetBusinessSummarySchema>,
    nowIso: string
  ) {
    const ctx = await loadAuthorizedContext(tx, callerCtx, {
      merchantId: input.merchantId,
      requiredPermissionsAny: [
        PERMISSION_KEYS.FINANCE_VIEW,
        PERMISSION_KEYS.REPORTS_VIEW,
        PERMISSION_KEYS.SALE_VIEW,
        PERMISSION_KEYS.SALES_VIEW,
      ],
    });

    const stores = await tx.listStores(ctx.merchant.merchantId);
    const activeStoreIds = stores.filter((s) => s.status === 'active').map((s) => s.storeId);
    const storesIncluded = resolvePermittedStores(ctx, input.storeIds, activeStoreIds);
    const storeSet = new Set(storesIncluded);

    const { from, to, todayStr } = resolveDateRange(
      input.range,
      ctx.merchant.timezone,
      ctx.settings.weekStartsOn,
      input.fromDate,
      input.toDate
    );

    const basis = input.goodsBoughtBasis ?? ctx.settings.goodsBoughtBasis ?? 'received';
    const allowFinance = canViewFinance(ctx.membership);

      const [
        products,
        variants,
        balances,
        allSales,
        allSaleItems,
        allReturns,
        allPayments,
        allReceipts,
        allPurchases,
        allSuppliers,
        allExpenses,
        allUnallocated,
      ] = await Promise.all([
        tx.listProducts(ctx.merchant.merchantId),
        tx.listVariants(ctx.merchant.merchantId),
        tx.listBalances(ctx.merchant.merchantId),
        tx.listSales(ctx.merchant.merchantId),
        tx.listSaleItems(ctx.merchant.merchantId),
        tx.listReturns(ctx.merchant.merchantId),
        tx.listPayments(ctx.merchant.merchantId),
        tx.listGoodsReceipts(ctx.merchant.merchantId),
        tx.listPurchases(ctx.merchant.merchantId),
        tx.listSuppliers(ctx.merchant.merchantId),
        tx.listExpenses(ctx.merchant.merchantId),
        tx.listUnallocatedIncomes(ctx.merchant.merchantId),
      ]);

      const flags: string[] = [];
      if (products.length === 0) flags.push('NO_PRODUCTS');
      if (from > todayStr) flags.push('RANGE_IN_FUTURE');
      if (from <= todayStr && todayStr <= to) flags.push('PERIOD_PARTIAL');

      // Confirmed / partially returned / returned sales (exclude voided, drafts, abandoned, processing)
      const rangeSales = allSales.filter(
        (s) =>
          storeSet.has(s.storeId) &&
          s.businessDate >= from &&
          s.businessDate <= to &&
          (s.status === 'confirmed' || s.status === 'partially_returned' || s.status === 'returned')
      );
      const rangeSaleIds = new Set(rangeSales.map((s) => s.saleId));
      const rangeSaleItems = allSaleItems.filter((si) => rangeSaleIds.has(si.saleId));

      // Customer returns in this period
      const rangeSaleReturns = allReturns.filter(
        (r) =>
          r.kind === 'sale' &&
          r.status === 'posted' &&
          storeSet.has(r.storeId) &&
          r.businessDate >= from &&
          r.businessDate <= to
      );

      const grossSalesMinor = rangeSales.reduce((sum, s) => sum + s.totalMinor, 0);
      const returnsCreditMinor = rangeSaleReturns.reduce((sum, r) => sum + r.creditMinor, 0);
      const salesTotalMinor = grossSalesMinor - returnsCreditMinor;

      const grossSoldBase = rangeSaleItems.reduce((sum, si) => sum + si.quantityBase, 0);
      const restockedReturnedBase = rangeSaleReturns.reduce(
        (sum, r) =>
          sum +
          r.lines
            .filter((l) => l.disposition === 'restock')
            .reduce((ls, l) => ls + l.quantityReturnedBase, 0),
        0
      );
      const goodsSoldBaseVal = grossSoldBase - restockedReturnedBase;

      // COGS & Completeness
      let itemsMissingCost = 0;
      let itemsEstimatedCost = 0;
      let totalSaleLineRevMinor = 0;
      let knownCostRevMinor = 0;
      let grossCogsMinor = 0;

      for (const si of rangeSaleItems) {
        totalSaleLineRevMinor += si.lineTotalMinor;
        if (si.costStatus === 'unknown' || si.cogsMinor === null) {
          itemsMissingCost++;
        } else {
          if (si.costStatus === 'estimated') {
            itemsEstimatedCost++;
          } else {
            knownCostRevMinor += si.lineTotalMinor;
          }
          grossCogsMinor += si.cogsMinor;
        }
      }

      let returnedCogsMinor = 0;
      for (const ret of rangeSaleReturns) {
        for (const rl of ret.lines) {
          if (rl.disposition === 'restock' && rl.cogsReversedMinor !== null) {
            returnedCogsMinor += rl.cogsReversedMinor;
          }
        }
      }
      const netCogsMinor = grossCogsMinor - returnedCogsMinor;

      const revenueWithKnownCostPct =
        totalSaleLineRevMinor > 0
          ? roundHalfUp(BigInt(knownCostRevMinor) * 100n, BigInt(totalSaleLineRevMinor))
          : 0;

      const hasSales = rangeSales.length > 0;
      const allCostsUnknown =
        hasSales && rangeSaleItems.length > 0 && itemsMissingCost === rangeSaleItems.length;

      if (!hasSales) {
        flags.push('NO_SALES_IN_RANGE');
      } else if (allCostsUnknown) {
        flags.push('COST_UNAVAILABLE');
      } else if (itemsMissingCost > 0 || itemsEstimatedCost > 0) {
        flags.push('COST_INCOMPLETE');
      }

      // Unallocated cash sales in period
      const rangeUnallocated = allUnallocated.filter(
        (u) =>
          u.status === 'posted' &&
          storeSet.has(u.storeId) &&
          u.businessDate >= from &&
          u.businessDate <= to
      );
      const unidentifiedSalesMinor = rangeUnallocated.reduce((s, u) => s + u.amountMinor, 0);
      if (unidentifiedSalesMinor > 0) flags.push('UNIDENTIFIED_SALES');

      const backdatedEntriesInRange = rangeSales.filter((s) => s.backdated).length;
      if (backdatedEntriesInRange > 0) flags.push('BACKDATED_ENTRIES');

      const openDraftSales = allSales.filter(
        (s) => storeSet.has(s.storeId) && (s.status === 'draft' || s.status === 'draft_ai')
      ).length;

      // Stock state quality counters across permitted stores
      const activeTrackableVariants = variants.filter((v) => {
        if (v.status !== 'active') return false;
        const p = products.find((pr) => pr.productId === v.productId);
        return Boolean(p && p.status === 'active' && p.trackStock);
      });
      let unknownStockVariants = 0;
      let estimatedStockVariants = 0;
      const balanceMap = new Map(balances.map((b) => [b.balanceId, b]));
      for (const sId of storesIncluded) {
        for (const v of activeTrackableVariants) {
          const b = balanceMap.get(`${sId}_${v.variantId}`);
          if (!b || b.state === 'unknown') unknownStockVariants++;
          else if (b.state === 'estimated') estimatedStockVariants++;
        }
      }
      if (unknownStockVariants > 0) flags.push('STOCK_UNKNOWN');

      // Goods bought
      let goodsBoughtMinor = 0;
      let goodsBoughtQtyBase = 0;
      let hasGoodsBoughtRecords = false;

      if (basis === 'received') {
        const rangeReceipts = allReceipts.filter(
          (r) =>
            r.status === 'posted' &&
            storeSet.has(r.storeId) &&
            r.businessDate >= from &&
            r.businessDate <= to
        );
        hasGoodsBoughtRecords = rangeReceipts.length > 0;
        for (const r of rangeReceipts) {
          for (const line of r.lines) {
            if (line.quantityReceivedBase <= 0) continue;
            goodsBoughtQtyBase += line.quantityReceivedBase;
            goodsBoughtMinor += roundHalfUp(
              BigInt(line.effectiveCostMicroPerBase) * BigInt(line.quantityReceivedBase),
              BigInt(COST_MICRO_SCALE)
            );
          }
        }
      } else {
        const rangePurchases = allPurchases.filter(
          (p) =>
            storeSet.has(p.storeId) &&
            p.businessDate >= from &&
            p.businessDate <= to &&
            p.status !== 'draft' &&
            p.status !== 'cancelled' &&
            Boolean(p.invoiceNumber)
        );
        hasGoodsBoughtRecords = rangePurchases.length > 0;
        const purchaseIds = new Set(rangePurchases.map((p) => p.purchaseId));
        goodsBoughtMinor = rangePurchases.reduce((s, p) => s + p.totalMinor, 0);
        const allPItems = await tx.listPurchaseItems(ctx.merchant.merchantId);
        for (const pi of allPItems) {
          if (purchaseIds.has(pi.purchaseId)) {
            goodsBoughtQtyBase += pi.quantityOrderedBase;
          }
        }
      }

      const openOrdersValueMinor = allPurchases
        .filter(
          (p) =>
            storeSet.has(p.storeId) &&
            (p.status === 'ordered' || p.status === 'partially_received') &&
            p.receivedStatus !== 'closed_short'
        )
        .reduce((s, p) => s + p.totalMinor, 0);

      // Operating expenses (posted or archived operating expenses; NEVER reversed, NEVER owner_withdrawal or supplier payments)
      const merchantWideShareDenom = Math.max(1, activeStoreIds.length);
      const isAllPermittedStores = storesIncluded.length === activeStoreIds.length;
      const rangeExpenses = allExpenses.filter(
        (e) =>
          e.status !== 'reversed' &&
          e.categoryKind === 'operating' &&
          e.businessDate >= from &&
          e.businessDate <= to &&
          (e.storeId ? storeSet.has(e.storeId) : true)
      );
      let totalExpensesMinor = 0;
      for (const exp of rangeExpenses) {
        if (exp.storeId) {
          totalExpensesMinor += exp.amountMinor;
        } else if (isAllPermittedStores) {
          totalExpensesMinor += exp.amountMinor;
        } else {
          totalExpensesMinor += roundHalfUp(
            BigInt(exp.amountMinor) * BigInt(storesIncluded.length),
            BigInt(merchantWideShareDenom)
          );
        }
      }

      // Cash received from customers net of customer refunds (plus unallocated cash totals)
      const rangeCustomerPayments = allPayments.filter(
        (p) =>
          p.status === 'posted' &&
          (!p.storeId || storeSet.has(p.storeId)) &&
          p.businessDate >= from &&
          p.businessDate <= to &&
          (p.subtype === 'sale_payment' || p.subtype === 'customer_refund')
      );
      const customerInMinor = rangeCustomerPayments
        .filter((p) => p.direction === 'in')
        .reduce((s, p) => s + p.amountMinor, 0);
      const customerRefundsOutMinor = rangeCustomerPayments
        .filter((p) => p.direction === 'out')
        .reduce((s, p) => s + p.amountMinor, 0);
      const cashReceivedMinor = customerInMinor + unidentifiedSalesMinor - customerRefundsOutMinor;

      // Outstanding customer balances (as of period end `to`)
      const outstandingCustomerMinor = allSales
        .filter(
          (s) =>
            storeSet.has(s.storeId) &&
            s.businessDate <= to &&
            (s.status === 'confirmed' || s.status === 'partially_returned') &&
            s.balanceMinor > 0
        )
        .reduce((s, sale) => s + sale.balanceMinor, 0);

      // Supplier payment obligations
      const payablePurchases = allPurchases.filter(
        (p) => storeSet.has(p.storeId) && p.status !== 'draft' && p.status !== 'cancelled'
      );
      const unallocSupCredits = allSuppliers.reduce((s, sup) => s + sup.unallocatedCreditMinor, 0);
      const supplierObligationsMinor = Math.max(
        0,
        payablePurchases.reduce((s, p) => s + p.balanceMinor, 0) - unallocSupCredits
      );

      // Build Metric Objects with Honest Statuses
      const totalSalesMetric: CalculatorMoneyMetric = {
        valueMinor: salesTotalMinor,
        status: hasSales ? 'ok' : 'not_applicable',
        reasons: hasSales ? [] : ['NO_SALES_IN_RANGE'],
      };

      const goodsSoldMetric: CalculatorQuantityMetric = {
        valueBase: goodsSoldBaseVal,
        status: hasSales ? 'ok' : 'not_applicable',
        reasons: hasSales ? [] : ['NO_SALES_IN_RANGE'],
      };

      const cashReceivedMetric: CalculatorMoneyMetric = {
        valueMinor: cashReceivedMinor,
        status:
          rangeCustomerPayments.length > 0 || unidentifiedSalesMinor > 0 ? 'ok' : 'not_applicable',
        reasons:
          rangeCustomerPayments.length > 0 || unidentifiedSalesMinor > 0
            ? []
            : ['NO_PAYMENTS_IN_RANGE'],
      };

      const outstandingCustomerMetric: CalculatorMoneyMetric = {
        valueMinor: outstandingCustomerMinor,
        status: outstandingCustomerMinor > 0 || hasSales ? 'ok' : 'not_applicable',
        reasons: outstandingCustomerMinor > 0 || hasSales ? [] : ['NO_OUTSTANDING_RECEIVABLES'],
      };

      const unavailableFinance = (): CalculatorMoneyMetric => ({
        valueMinor: null,
        status: 'unavailable',
        reasons: ['FINANCE_VIEW_REQUIRED'],
      });

      const goodsBoughtMetric: CalculatorMoneyMetric & { quantityBase?: number } = allowFinance
        ? {
            valueMinor: goodsBoughtMinor,
            quantityBase: goodsBoughtQtyBase,
            status: hasGoodsBoughtRecords ? 'ok' : 'not_applicable',
            reasons: hasGoodsBoughtRecords ? [] : ['NO_PURCHASES_IN_RANGE'],
          }
        : unavailableFinance();

      const totalExpensesMetric: CalculatorMoneyMetric = allowFinance
        ? {
            valueMinor: totalExpensesMinor,
            status: rangeExpenses.length > 0 ? 'ok' : 'not_applicable',
            reasons: rangeExpenses.length > 0 ? [] : ['NO_EXPENSES_IN_RANGE'],
          }
        : unavailableFinance();

      const cogsMetric: CalculatorMoneyMetric = allowFinance
        ? !hasSales
          ? { valueMinor: 0, status: 'not_applicable', reasons: ['NO_SALES_IN_RANGE'] }
          : allCostsUnknown
            ? { valueMinor: null, status: 'unavailable', reasons: ['COST_UNAVAILABLE'] }
            : itemsMissingCost > 0 || itemsEstimatedCost > 0
              ? { valueMinor: netCogsMinor, status: 'incomplete', reasons: ['COST_INCOMPLETE'] }
              : { valueMinor: netCogsMinor, status: 'ok', reasons: [] }
        : unavailableFinance();

      const grossProfitMetric: CalculatorMoneyMetric = allowFinance
        ? !hasSales
          ? { valueMinor: null, status: 'not_applicable', reasons: ['NO_SALES_IN_RANGE'] }
          : allCostsUnknown
            ? { valueMinor: null, status: 'unavailable', reasons: ['COST_UNAVAILABLE'] }
            : itemsMissingCost > 0 || itemsEstimatedCost > 0
              ? {
                  valueMinor: salesTotalMinor - netCogsMinor,
                  status: 'incomplete',
                  reasons: ['COST_INCOMPLETE'],
                }
              : { valueMinor: salesTotalMinor - netCogsMinor, status: 'ok', reasons: [] }
        : unavailableFinance();

      const netOperatingResultMetric: CalculatorMoneyMetric = allowFinance
        ? grossProfitMetric.valueMinor === null
          ? {
              valueMinor: null,
              status: grossProfitMetric.status,
              reasons: [...grossProfitMetric.reasons],
            }
          : {
              valueMinor: grossProfitMetric.valueMinor - totalExpensesMinor,
              status: grossProfitMetric.status,
              reasons: [...grossProfitMetric.reasons],
            }
        : unavailableFinance();

      const supplierObligationsMetric: CalculatorMoneyMetric = allowFinance
        ? {
            valueMinor: supplierObligationsMinor,
            status: allPurchases.length > 0 ? 'ok' : 'not_applicable',
            reasons: allPurchases.length > 0 ? [] : ['NO_PURCHASES_RECORDED'],
          }
        : unavailableFinance();

      const summary: BusinessSummaryResponse = {
        period: {
          from,
          to,
          timezone: ctx.merchant.timezone,
          generatedAt: nowIso,
          sourceRecordedUntil: nowIso,
        },
        basis: {
          goodsBought: basis,
          storesIncluded,
        },
        currency: ctx.merchant.currency,
        metrics: {
          totalSales: totalSalesMetric,
          goodsBought: goodsBoughtMetric,
          goodsSoldBase: goodsSoldMetric,
          totalExpenses: totalExpensesMetric,
          cogs: cogsMetric,
          grossProfit: grossProfitMetric,
          netOperatingResult: netOperatingResultMetric,
          cashReceived: cashReceivedMetric,
          outstandingCustomer: outstandingCustomerMetric,
          supplierObligations: supplierObligationsMetric,
          ...(allowFinance ? { openOrdersValueMinor } : {}),
        },
        quality: {
          salesCount: rangeSales.length,
          itemsMissingCost,
          itemsEstimatedCost,
          revenueWithKnownCostPct,
          unknownStockVariants,
          estimatedStockVariants,
          unidentifiedSalesMinor,
          backdatedEntriesInRange,
          openDraftSales,
          flags,
        },
      };

      return { requestId: ctx.caller.requestId, summary };
  }

  async getFinancialReport(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetFinancialReportSchema, rawInput);
    const nowIso = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.FINANCE_VIEW],
      });
      if (!canViewFinance(ctx.membership)) {
        throw new AppDomainError(
          'FORBIDDEN',
          'Viewing financial reports requires finance.view permission.'
        );
      }

      const stores = await tx.listStores(ctx.merchant.merchantId);
      const activeStoreIds = stores.filter((s) => s.status === 'active').map((s) => s.storeId);
      const storesIncluded = resolvePermittedStores(ctx, input.storeIds, activeStoreIds);
      const storeSet = new Set(storesIncluded);

      const todayStr = computeBusinessDate(nowIso, ctx.merchant.timezone);
      const from = input.fromDate ?? `${todayStr.slice(0, 7)}-01`;
      const to = input.toDate ?? todayStr;
      if (from > to) {
        throw new AppDomainError('VALIDATION_FAILED', 'fromDate must be before or equal to toDate.');
      }

      const span = dayDiffInclusive(from, to);
      const isSummaryReport =
        input.reportType === 'gross_profit' || input.reportType === 'net_operating_result';
      const maxSpan = isSummaryReport ? MAX_SUMMARY_RANGE_DAYS : MAX_DETAIL_RANGE_DAYS;
      if (span > maxSpan) {
        throw new AppDomainError(
          'RANGE_TOO_LARGE',
          `Date range (${span} days) exceeds limit (${maxSpan} days).`
        );
      }

      const summaryResp = await this.computeBusinessSummaryInTx(
        tx,
        callerCtx,
        {
          merchantId: input.merchantId,
          storeIds: input.storeIds,
          range: 'custom',
          fromDate: from,
          toDate: to,
        },
        nowIso
      );

      const paginate = <T extends Record<string, unknown>>(
        allRows: T[],
        getId: (row: T) => string,
        emptyReason: string
      ) => {
        const totalCount = input.includeTotal ? allRows.length : undefined;
        const decoded = decodeCursor(input.cursor);
        let startIdx = 0;
        if (decoded) {
          startIdx = allRows.findIndex((r) => getId(r) === decoded.id);
          startIdx = startIdx >= 0 ? startIdx + 1 : 0;
        }
        const rows = allRows.slice(startIdx, startIdx + input.pageSize);
        const last = rows[rows.length - 1];
        const nextCursor =
          startIdx + input.pageSize < allRows.length && last
            ? encodeCursor(getId(last), getId(last))
            : null;

        return {
          requestId: ctx.caller.requestId,
          reportType: input.reportType,
          period: summaryResp.summary.period,
          currency: ctx.merchant.currency,
          rows,
          nextCursor,
          ...(totalCount !== undefined ? { totalCount } : {}),
          summary: summaryResp.summary.metrics,
          quality: summaryResp.summary.quality,
          reasonCode: rows.length === 0 ? emptyReason : undefined,
        };
      };

      if (input.reportType === 'sales_summary') {
        const sales = (await tx.listSales(ctx.merchant.merchantId))
          .filter(
            (s) =>
              storeSet.has(s.storeId) &&
              s.businessDate >= from &&
              s.businessDate <= to &&
              (s.status === 'confirmed' || s.status === 'partially_returned' || s.status === 'returned') &&
              (!input.paymentStatus || s.paymentStatus === input.paymentStatus)
          )
          .sort((a, b) => b.businessDate.localeCompare(a.businessDate));
        return paginate(sales as unknown as Record<string, unknown>[], (r) => String(r.saleId), 'NO_SALES_IN_RANGE');
      }

      if (input.reportType === 'product_performance') {
        const [sales, saleItems, products] = await Promise.all([
          tx.listSales(ctx.merchant.merchantId),
          tx.listSaleItems(ctx.merchant.merchantId),
          tx.listProducts(ctx.merchant.merchantId),
        ]);
        const validSaleIds = new Set(
          sales
            .filter(
              (s) =>
                storeSet.has(s.storeId) &&
                s.businessDate >= from &&
                s.businessDate <= to &&
                (s.status === 'confirmed' || s.status === 'partially_returned' || s.status === 'returned')
            )
            .map((s) => s.saleId)
        );
        const prodMap = new Map(products.map((p) => [p.productId, p]));
        const agg = new Map<
          string,
          {
            variantId: string;
            productId: string;
            name: string;
            variantLabel: string;
            quantityBase: number;
            revenueMinor: number;
            cogsMinor: number;
            hasUnknownCost: boolean;
          }
        >();

        for (const si of saleItems) {
          if (!validSaleIds.has(si.saleId)) continue;
          if (input.variantId && si.variantId !== input.variantId) continue;
          if (input.categoryId && prodMap.get(si.productId)?.categoryId !== input.categoryId) continue;
          const prev = agg.get(si.variantId) ?? {
            variantId: si.variantId,
            productId: si.productId,
            name: si.nameSnapshot,
            variantLabel: si.variantLabelSnapshot,
            quantityBase: 0,
            revenueMinor: 0,
            cogsMinor: 0,
            hasUnknownCost: false,
          };
          prev.quantityBase += si.quantityBase;
          prev.revenueMinor += si.lineTotalMinor;
          if (si.cogsMinor === null) prev.hasUnknownCost = true;
          else prev.cogsMinor += si.cogsMinor;
          agg.set(si.variantId, prev);
        }

        const totalRev = Array.from(agg.values()).reduce((s, r) => s + r.revenueMinor, 0);
        const rows = Array.from(agg.values())
          .map((r) => ({
            ...r,
            grossProfitMinor: r.hasUnknownCost ? null : r.revenueMinor - r.cogsMinor,
            shareOfSalesPct:
              totalRev > 0 ? roundHalfUp(BigInt(r.revenueMinor) * 100n, BigInt(totalRev)) : 0,
          }))
          .sort((a, b) => b.revenueMinor - a.revenueMinor);

        return paginate(rows, (r) => String(r.variantId), 'NO_SALES_IN_RANGE');
      }

      if (input.reportType === 'stock_movement_history') {
        const movements = (await tx.listMovements(ctx.merchant.merchantId))
          .filter(
            (m) =>
              storeSet.has(m.storeId) &&
              m.businessDate >= from &&
              m.businessDate <= to &&
              (!input.variantId || m.variantId === input.variantId) &&
              (!input.movementType || m.movementType === input.movementType)
          )
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.sequence - a.sequence);
        return paginate(movements as unknown as Record<string, unknown>[], (r) => String(r.movementId), 'NO_MOVEMENTS');
      }

      if (input.reportType === 'low_stock') {
        const [balances, products] = await Promise.all([
          tx.listBalances(ctx.merchant.merchantId),
          tx.listProducts(ctx.merchant.merchantId),
        ]);
        const prodMap = new Map(products.map((p) => [p.productId, p]));
        const lowRows = balances.filter((b) => {
          if (!storeSet.has(b.storeId) || b.state === 'unknown' || !b.belowThreshold) return false;
          if (input.categoryId && prodMap.get(b.productId)?.categoryId !== input.categoryId) return false;
          return true;
        });
        const unknownVariants = balances.filter((b) => storeSet.has(b.storeId) && b.state === 'unknown');
        const res = paginate(lowRows as unknown as Record<string, unknown>[], (r) => String(r.balanceId), 'NO_LOW_STOCK');
        return { ...res, unknownVariants };
      }

      if (input.reportType === 'purchase_report') {
        const purchases = (await tx.listPurchases(ctx.merchant.merchantId))
          .filter(
            (p) =>
              storeSet.has(p.storeId) &&
              p.businessDate >= from &&
              p.businessDate <= to &&
              (!input.supplierId || p.supplierId === input.supplierId)
          )
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        return paginate(purchases as unknown as Record<string, unknown>[], (r) => String(r.purchaseId), 'NO_PURCHASES_IN_RANGE');
      }

      if (input.reportType === 'expense_report') {
        const expenses = await tx.listExpenses(ctx.merchant.merchantId);
        const posted = expenses
          .filter(
            (e) =>
              e.status !== 'reversed' &&
              e.businessDate >= from &&
              e.businessDate <= to &&
              (!e.storeId || storeSet.has(e.storeId)) &&
              (!input.categoryId || e.categoryId === input.categoryId) &&
              (!input.paymentMethod || e.paymentMethod === input.paymentMethod)
          )
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        const reversedMemoTotalMinor = expenses
          .filter(
            (e) =>
              e.status === 'reversed' &&
              e.businessDate >= from &&
              e.businessDate <= to &&
              (!e.storeId || storeSet.has(e.storeId))
          )
          .reduce((s, e) => s + e.amountMinor, 0);
        const res = paginate(posted as unknown as Record<string, unknown>[], (r) => String(r.expenseId), 'NO_EXPENSES_IN_RANGE');
        return { ...res, reversedMemoTotalMinor };
      }

      if (input.reportType === 'gross_profit' || input.reportType === 'net_operating_result') {
        const row = {
          id: `${from}_${to}`,
          from,
          to,
          salesRevenueMinor: summaryResp.summary.metrics.totalSales.valueMinor,
          cogsMinor: summaryResp.summary.metrics.cogs.valueMinor,
          grossProfitMinor: summaryResp.summary.metrics.grossProfit.valueMinor,
          grossProfitStatus: summaryResp.summary.metrics.grossProfit.status,
          totalExpensesMinor: summaryResp.summary.metrics.totalExpenses.valueMinor,
          netOperatingResultMinor: summaryResp.summary.metrics.netOperatingResult.valueMinor,
          netOperatingResultStatus: summaryResp.summary.metrics.netOperatingResult.status,
        };
        return paginate(
          summaryResp.summary.quality.salesCount === 0 ? [] : [row],
          (r) => String(r.id),
          'NO_SALES_IN_RANGE'
        );
      }

      if (input.reportType === 'outstanding_payments') {
        const [sales, purchases] = await Promise.all([
          tx.listSales(ctx.merchant.merchantId),
          tx.listPurchases(ctx.merchant.merchantId),
        ]);
        const ageBucket = (dateStr: string) => {
          const days = Math.max(0, dayDiffInclusive(dateStr, todayStr) - 1);
          if (days <= 7) return '0-7';
          if (days <= 30) return '8-30';
          if (days <= 60) return '31-60';
          return '60+';
        };
        const rows: Array<Record<string, unknown>> = [];
        for (const s of sales) {
          if (
            storeSet.has(s.storeId) &&
            (s.status === 'confirmed' || s.status === 'partially_returned') &&
            s.balanceMinor > 0
          ) {
            rows.push({
              id: s.saleId,
              kind: 'customer_receivable',
              documentNumber: s.saleNumber ?? s.saleId,
              counterparty: s.customer?.name ?? 'Walk-in / Unnamed',
              businessDate: s.businessDate,
              amountOwedMinor: s.balanceMinor,
              ageBucket: ageBucket(s.businessDate),
            });
          }
        }
        for (const p of purchases) {
          if (storeSet.has(p.storeId) && p.status !== 'draft' && p.status !== 'cancelled' && p.balanceMinor > 0) {
            rows.push({
              id: p.purchaseId,
              kind: 'supplier_payable',
              documentNumber: p.purchaseNumber,
              counterparty: p.supplierName,
              businessDate: p.dueDate ?? p.businessDate,
              amountOwedMinor: p.balanceMinor,
              ageBucket: ageBucket(p.dueDate ?? p.businessDate),
            });
          }
        }
        return paginate(rows, (r) => String(r.id), 'NO_OUTSTANDING_PAYMENTS');
      }

      // stock_discrepancies (PDF p.31 & p.33)
      const [adjustments, balances, movements] = await Promise.all([
        tx.listStockAdjustments(ctx.merchant.merchantId),
        tx.listBalances(ctx.merchant.merchantId),
        tx.listMovements(ctx.merchant.merchantId),
      ]);
      const rows: Array<Record<string, unknown>> = [];
      for (const adj of adjustments) {
        if (!storeSet.has(adj.storeId)) continue;
        const bDate = computeBusinessDate(adj.requestedAt, ctx.merchant.timezone);
        if (bDate < from || bDate > to) continue;
        if (input.reasonCode && adj.reasonCode !== input.reasonCode) continue;
        rows.push({
          id: adj.adjustmentId,
          kind: 'adjustment',
          storeId: adj.storeId,
          reasonCode: adj.reasonCode,
          status: adj.status,
          valueMinor: adj.lines.reduce((s, l) => s + (l.valueMinor ?? 0), 0),
          lines: adj.lines,
          occurredAt: adj.requestedAt,
        });
      }
      for (const bal of balances) {
        if (!storeSet.has(bal.storeId)) continue;
        if (bal.requiresReview || (bal.quantityBase !== null && bal.quantityBase < 0)) {
          rows.push({
            id: `bal_${bal.balanceId}`,
            kind: bal.quantityBase !== null && bal.quantityBase < 0 ? 'negative_balance' : 'requires_review',
            storeId: bal.storeId,
            variantId: bal.variantId,
            quantityBase: bal.quantityBase,
            valueMinor: bal.valueMinor,
            occurredAt: bal.updatedAt,
          });
        }
      }
      // Unknown stock variants that have sold in period
      const soldUnknown = movements.filter(
        (m) =>
          storeSet.has(m.storeId) &&
          m.movementType === 'sale' &&
          m.businessDate >= from &&
          m.businessDate <= to &&
          m.costStatus === 'unknown'
      );
      for (const mv of soldUnknown) {
        rows.push({
          id: `unk_${mv.movementId}`,
          kind: 'unknown_stock_sold',
          storeId: mv.storeId,
          variantId: mv.variantId,
          quantityBaseSigned: mv.quantityBaseSigned,
          occurredAt: mv.occurredAt,
        });
      }
      return paginate(rows, (r) => String(r.id), 'NO_DISCREPANCIES');
    });
  }

  async rebuildSummary(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RebuildSummarySchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.FINANCE_MANAGE],
      });

      const span = dayDiffInclusive(input.fromDate, input.toDate);
      if (span < 1 || span > 366) {
        throw new AppDomainError('RANGE_TOO_LARGE', 'rebuildSummary supports 1 to 366 days.');
      }

      const days = enumerateBusinessDates(input.fromDate, input.toDate);
      const [sales, saleItems, returns, expenses, payments, receipts, unallocated] =
        await Promise.all([
          tx.listSales(ctx.merchant.merchantId),
          tx.listSaleItems(ctx.merchant.merchantId),
          tx.listReturns(ctx.merchant.merchantId),
          tx.listExpenses(ctx.merchant.merchantId),
          tx.listPayments(ctx.merchant.merchantId),
          tx.listGoodsReceipts(ctx.merchant.merchantId),
          tx.listUnallocatedIncomes(ctx.merchant.merchantId),
        ]);

      const rebuilt: FinancialSummaryDoc[] = [];

      for (const day of days) {
        const daySales = sales.filter(
          (s) =>
            s.storeId === input.storeId &&
            s.businessDate === day &&
            (s.status === 'confirmed' || s.status === 'partially_returned' || s.status === 'returned')
        );
        const daySaleIds = new Set(daySales.map((s) => s.saleId));
        const dayItems = saleItems.filter((si) => daySaleIds.has(si.saleId));
        const dayReturns = returns.filter(
          (r) =>
            r.kind === 'sale' &&
            r.status === 'posted' &&
            r.storeId === input.storeId &&
            r.businessDate === day
        );

        const salesMinor = daySales.reduce((s, row) => s + row.totalMinor, 0);
        const returnsMinor = dayReturns.reduce((s, r) => s + r.creditMinor, 0);
        let cogsMinor = dayItems.reduce((s, i) => s + (i.cogsMinor ?? 0), 0);
        for (const r of dayReturns) {
          for (const l of r.lines) {
            if (l.disposition === 'restock' && l.cogsReversedMinor !== null) {
              cogsMinor -= l.cogsReversedMinor;
            }
          }
        }
        const expensesMinor = expenses
          .filter(
            (e) =>
              e.storeId === input.storeId &&
              e.businessDate === day &&
              e.status !== 'reversed' &&
              e.categoryKind === 'operating'
          )
          .reduce((s, e) => s + e.amountMinor, 0);

        const dayPays = payments.filter(
          (p) => p.storeId === input.storeId && p.businessDate === day && p.status === 'posted'
        );
        const cashInMinor =
          dayPays.filter((p) => p.direction === 'in').reduce((s, p) => s + p.amountMinor, 0) +
          unallocated
            .filter(
              (u) => u.storeId === input.storeId && u.businessDate === day && u.status === 'posted'
            )
            .reduce((s, u) => s + u.amountMinor, 0);
        const cashOutMinor = dayPays
          .filter((p) => p.direction === 'out')
          .reduce((s, p) => s + p.amountMinor, 0);

        let goodsReceivedValueMinor = 0;
        let goodsReceivedBase = 0;
        for (const rc of receipts) {
          if (rc.storeId !== input.storeId || rc.businessDate !== day || rc.status !== 'posted') {
            continue;
          }
          for (const line of rc.lines) {
            if (line.quantityReceivedBase <= 0) continue;
            goodsReceivedBase += line.quantityReceivedBase;
            goodsReceivedValueMinor += roundHalfUp(
              BigInt(line.effectiveCostMicroPerBase) * BigInt(line.quantityReceivedBase),
              BigInt(COST_MICRO_SCALE)
            );
          }
        }

        const existingSummary = await tx.getFinancialSummary(
          ctx.merchant.merchantId,
          `${input.storeId}_${day}`
        );
        const doc: FinancialSummaryDoc = {
          summaryId: `${input.storeId}_${day}`,
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          businessDate: day,
          salesMinor,
          returnsMinor,
          cogsMinor,
          cogsUnknownCount: dayItems.filter((i) => i.costStatus === 'unknown').length,
          cogsEstimatedCount: dayItems.filter((i) => i.costStatus === 'estimated').length,
          revenueKnownCostMinor: dayItems
            .filter((i) => i.costStatus === 'known')
            .reduce((s, i) => s + i.lineTotalMinor, 0),
          expensesMinor,
          cashInMinor,
          cashOutMinor,
          goodsReceivedValueMinor,
          goodsReceivedBase,
          goodsInvoicedMinor: 0,
          unitsSoldBase: dayItems.reduce((s, i) => s + i.quantityBase, 0),
          salesCount: daySales.length,
          backdatedCount: daySales.filter((s) => s.backdated).length,
          unidentifiedSalesMinor: unallocated
            .filter(
              (u) => u.storeId === input.storeId && u.businessDate === day && u.status === 'posted'
            )
            .reduce((s, u) => s + u.amountMinor, 0),
          sourceVersion: (existingSummary?.sourceVersion ?? 0) + 1,
          computedAt: now,
        };
        await tx.setFinancialSummary(doc);
        rebuilt.push(doc);
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'summary.rebuild',
          targetCollection: 'financial_summaries',
          targetId: `${input.storeId}_${input.fromDate}_${input.toDate}`,
          summary: `Rebuilt ${rebuilt.length} daily financial summary cache document(s).`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: input.storeId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { summaries: rebuilt },
      });
    });
  }

  async exportReport(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ExportReportSchema, rawInput);
    const report = await this.getFinancialReport(callerCtx, {
      merchantId: input.merchantId,
      reportType: input.reportType,
      storeIds: input.storeIds,
      fromDate: input.fromDate,
      toDate: input.toDate,
      pageSize: 200,
    });

    if (report.rows.length > MAX_EXPORT_ROWS) {
      throw new AppDomainError(
        'EXPORT_TOO_LARGE',
        `Export exceeds the maximum of ${MAX_EXPORT_ROWS} rows. Narrow your date range.`
      );
    }

    const exportId = createReferenceId('expjob');
    const storagePath = `merchants/${input.merchantId}/exports/${exportId}.${input.format}`;
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();

    let content = '';
    if (input.format === 'json') {
      content = JSON.stringify({ period: report.period, rows: report.rows, summary: report.summary }, null, 2);
    } else if (report.rows.length > 0) {
      const headers = Object.keys(report.rows[0]);
      const lines = [headers.join(',')];
      for (const r of report.rows) {
        lines.push(
          headers
            .map((h) => {
              const val = (r as Record<string, unknown>)[h];
              const str = val === null || val === undefined ? '' : String(val);
              return `"${str.replace(/"/g, '""')}"`;
            })
            .join(',')
        );
      }
      content = lines.join('\n');
    }

    return {
      requestId: report.requestId,
      exportId,
      storagePath,
      retentionDays: 7,
      expiresAt,
      rowCount: report.rows.length,
      content,
    };
  }

  /**
   * Database invariant check function for confirmed sales (PDF p.37 & p.42):
   * Verifies totalMinor === SUM(lineTotalMinor), paidMinor === posted allocations net of refunds,
   * and stock movements exist for tracked items. Raises IntegrityIssueDoc without silent repair.
   */
  async verifySaleInvariants(callerCtx: Batch2CallerContext, merchantId: string) {
    const now = new Date().toISOString();
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_RECONCILE, PERMISSION_KEYS.FINANCE_MANAGE],
      });

      const [sales, allItems, allPayments, allMovements, products] = await Promise.all([
        tx.listSales(ctx.merchant.merchantId),
        tx.listSaleItems(ctx.merchant.merchantId),
        tx.listPayments(ctx.merchant.merchantId),
        tx.listMovements(ctx.merchant.merchantId),
        tx.listProducts(ctx.merchant.merchantId),
      ]);

      const prodMap = new Map(products.map((p) => [p.productId, p]));
      const issues: IntegrityIssueDoc[] = [];

      for (const sale of sales) {
        if (sale.status !== 'confirmed' && sale.status !== 'partially_returned') continue;
        const items = allItems.filter((i) => i.saleId === sale.saleId);
        const sumLines = items.reduce((s, i) => s + i.lineTotalMinor, 0);

        const netPaidFromPayments = allPayments
          .filter((p) => p.status === 'posted' && p.allocationIds.includes(sale.saleId))
          .reduce((s, p) => {
            const allocAmt = p.allocations
              .filter((a) => a.documentId === sale.saleId)
              .reduce((as, a) => as + a.amountMinor, 0);
            return p.direction === 'in' ? s + allocAmt : s - allocAmt;
          }, 0);

        const trackedItemsMissingMov = items.filter((item) => {
          const p = prodMap.get(item.productId);
          if (!p?.trackStock) return false;
          return !allMovements.some(
            (m) =>
              m.referenceId === sale.saleId &&
              m.referenceLineId === item.itemId &&
              m.movementType === 'sale'
          );
        });

        if (
          sumLines !== sale.totalMinor ||
          netPaidFromPayments !== sale.paidMinor ||
          trackedItemsMissingMov.length > 0
        ) {
          const issue: IntegrityIssueDoc = {
            issueId: createReferenceId('int'),
            merchantId: ctx.merchant.merchantId,
            storeId: sale.storeId,
            issueType: 'sale_invariant_failure',
            severity: 'critical',
            targetCollection: 'sales',
            targetId: sale.saleId,
            expectedSummary: {
              lineSumMinor: sumLines,
              paymentSumMinor: netPaidFromPayments,
              missingMovementItemsCount: trackedItemsMissingMov.length,
            },
            actualSummary: {
              saleTotalMinor: sale.totalMinor,
              salePaidMinor: sale.paidMinor,
            },
            status: 'open',
            detectedAt: now,
          };
          await tx.setIntegrityIssue(issue);
          issues.push(issue);
        }
      }

      return { requestId: ctx.caller.requestId, checkedCount: sales.length, issues };
    });
  }
}
