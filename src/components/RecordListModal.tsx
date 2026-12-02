import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowUpDown, ExternalLink } from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import {
  buildInventoryEditRoute,
  buildPurchaseDetailRoute,
  buildSaleDetailRoute,
  ROUTES,
} from '../routes/routes';
import type { CalculatorMetricKey, DailyCalculatorResult } from '../types';
import { formatDateTime } from '../utils/formatters';
import { formatKobo, nairaToKobo, toBusinessDate } from '../utils/money';
import { Badge } from './Badge';
import { Button } from './Button';
import { Modal } from './Modal';
import { SearchInput } from './SearchInput';

export interface RecordListModalProps {
  open: boolean;
  metricKey: CalculatorMetricKey | null;
  calculator: DailyCalculatorResult;
  onClose: () => void;
}

interface NormalizedRecordRow {
  id: string;
  reference: string;
  categoryLabel: string;
  description: string;
  businessDate: string;
  recordedAt: string;
  amountKobo: number | null;
  statusLabel: string;
  route: string;
  missingCostProductId?: string;
}

export function RecordListModal({
  open,
  metricKey,
  calculator,
  onClose,
}: RecordListModalProps) {
  const navigate = useNavigate();
  const {
    activeMerchant,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
    products,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [sortDesc, setSortDesc] = useState(true);

  const tz = activeMerchant.timezone || 'Africa/Lagos';

  const rows = useMemo<NormalizedRecordRow[]>(() => {
    if (!metricKey) return [];
    const targetIds = new Set(calculator.supportingIds[metricKey] ?? []);
    const list: NormalizedRecordRow[] = [];

    sales.forEach((s) => {
      if (!targetIds.has(s.id)) return;
      const missingCostItem = s.items.find((i) => i.unitCostSnapshot == null);
      let displayKobo = s.totalAmount != null ? nairaToKobo(s.totalAmount) : 0;
      if (metricKey === 'cogs') {
        const known = s.items.reduce(
          (acc, it) =>
            acc + (it.unitCostSnapshot != null ? nairaToKobo(it.unitCostSnapshot * it.baseUnitQuantity) : 0),
          0
        );
        displayKobo = missingCostItem ? -1 : known;
      } else if (metricKey === 'moneyCollected') {
        const net = nairaToKobo(s.totalAmount ?? 0);
        displayKobo =
          s.paymentMethod === 'Credit / unpaid'
            ? nairaToKobo(s.paidAmount ?? 0)
            : s.paidAmount != null
            ? Math.min(net, nairaToKobo(s.paidAmount))
            : net;
      } else if (metricKey === 'outstandingCredit') {
        const paidAtSale =
          s.paymentMethod === 'Credit / unpaid'
            ? nairaToKobo(s.paidAmount ?? 0)
            : nairaToKobo(s.paidAmount ?? s.totalAmount ?? 0);
        const repaidLater = customerPayments
          .filter((p) => p.saleId === s.id)
          .reduce((acc, p) => acc + nairaToKobo(p.amount), 0);
        displayKobo = Math.max(0, nairaToKobo(s.totalAmount ?? 0) - paidAtSale - repaidLater);
      }

      list.push({
        id: s.id,
        reference: s.reference,
        categoryLabel: 'Sale',
        description: `${s.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`).join(', ')} (${s.paymentMethod})`,
        businessDate: s.businessDate ?? toBusinessDate(s.recordedAt, tz),
        recordedAt: s.recordedAt,
        amountKobo: displayKobo < 0 ? null : displayKobo,
        statusLabel: s.syncState === 'Pending sync' ? 'Pending sync' : s.recordStatus || 'Confirmed',
        route: buildSaleDetailRoute(s.id),
        missingCostProductId: missingCostItem?.productId,
      });
    });

    unallocatedSales.forEach((u) => {
      if (!targetIds.has(u.id)) return;
      list.push({
        id: u.id,
        reference: u.reference,
        categoryLabel: 'Unallocated sale',
        description: `${u.paymentMethod} turnover (no item breakdown yet)`,
        businessDate: u.businessDate,
        recordedAt: u.recordedAt,
        amountKobo: nairaToKobo(u.amount),
        statusLabel: u.recordStatus,
        route: ROUTES.SALES_CATCH_UP,
      });
    });

    customerPayments.forEach((p) => {
      if (!targetIds.has(p.id)) return;
      list.push({
        id: p.id,
        reference: p.saleReference,
        categoryLabel: 'Credit repayment',
        description: `Collected from ${p.customerLabel} via ${p.method}`,
        businessDate: p.businessDate,
        recordedAt: p.receivedAt,
        amountKobo: nairaToKobo(p.amount),
        statusLabel: p.syncState === 'Synced' ? 'Confirmed' : p.syncState,
        route: ROUTES.CUSTOMER_CREDIT,
      });
    });

    expenses.forEach((e) => {
      if (!targetIds.has(e.id)) return;
      list.push({
        id: e.id,
        reference: e.reference,
        categoryLabel: `Expense (${e.category})`,
        description: `${e.description} • ${e.paymentMethod}`,
        businessDate: e.businessDate,
        recordedAt: e.recordedAt,
        amountKobo: nairaToKobo(e.amount),
        statusLabel: e.recordStatus,
        route: ROUTES.EXPENSES,
      });
    });

    purchases.forEach((p) => {
      if (!targetIds.has(p.id)) return;
      list.push({
        id: p.id,
        reference: p.reference,
        categoryLabel: 'Goods bought',
        description: `${p.supplierName || 'Supplier'} • ${p.items.length} item line(s)`,
        businessDate: p.businessDate ?? toBusinessDate(p.purchaseDate || p.recordedAt, tz),
        recordedAt: p.recordedAt,
        amountKobo: p.totalCost != null ? nairaToKobo(p.totalCost) : null,
        statusLabel: p.status,
        route: buildPurchaseDetailRoute(p.id),
      });
    });

    refunds.forEach((r) => {
      if (!targetIds.has(r.id)) return;
      list.push({
        id: r.id,
        reference: r.reference,
        categoryLabel: 'Customer refund',
        description: `${r.quantity} ${r.unit} ${r.productName} (${r.outcome})`,
        businessDate: r.businessDate,
        recordedAt: r.recordedAt,
        amountKobo: -nairaToKobo(r.refundAmount),
        statusLabel: r.recordStatus,
        route: buildSaleDetailRoute(r.saleId),
      });
    });

    stockLosses.forEach((l) => {
      if (!targetIds.has(l.id)) return;
      list.push({
        id: l.id,
        reference: l.reference,
        categoryLabel: `Stock loss (${l.reason})`,
        description: `${l.quantity} ${l.unit} ${l.productName}`,
        businessDate: l.businessDate,
        recordedAt: l.recordedAt,
        amountKobo: l.totalCost != null ? nairaToKobo(l.totalCost) : null,
        statusLabel: l.recordStatus,
        route: ROUTES.STOCK_LOSSES,
        missingCostProductId: l.unitCostSnapshot == null ? l.productId : undefined,
      });
    });

    const filtered = search.trim()
      ? list.filter((row) => {
          const q = search.toLowerCase();
          return (
            row.reference.toLowerCase().includes(q) ||
            row.description.toLowerCase().includes(q) ||
            row.categoryLabel.toLowerCase().includes(q)
          );
        })
      : list;

    return filtered.sort((a, b) =>
      sortDesc ? b.recordedAt.localeCompare(a.recordedAt) : a.recordedAt.localeCompare(b.recordedAt)
    );
  }, [
    metricKey,
    calculator,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
    tz,
    search,
    sortDesc,
  ]);

  if (!metricKey) return null;
  const explanation = calculator.explanations[metricKey];
  const missingCostProducts = products.filter((p) =>
    calculator.missingCostProductIds.includes(p.id)
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${explanation.title} — Supporting records`}
      description={`${calculator.range.labelInWords} • Formula: ${explanation.formula}`}
      maxWidthClass="max-w-3xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4 py-3 text-[13px]">
          <p className="font-medium text-[var(--text-primary)]">{explanation.substitutedValues}</p>
        </div>

        {(metricKey === 'cogs' || metricKey === 'grossProfit' || metricKey === 'estimatedOperatingResult') &&
          missingCostProducts.length > 0 && (
            <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                    Cost price missing for {missingCostProducts.length} product(s)
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    Profit and cost figures stay marked Incomplete instead of using ₦0. Add the purchase cost to complete calculations:
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {missingCostProducts.map((mp) => (
                      <Button
                        key={mp.id}
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          onClose();
                          navigate(buildInventoryEditRoute(mp.id));
                        }}
                      >
                        Add cost: {mp.name}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="w-full sm:w-64">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search reference or item..."
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<ArrowUpDown className="h-3.5 w-3.5" />}
            onClick={() => setSortDesc((v) => !v)}
          >
            {sortDesc ? 'Newest first' : 'Oldest first'}
          </Button>
        </div>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
            No included records match this figure for the selected period.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
            {rows.map((row) => (
              <div
                key={`${row.categoryLabel}-${row.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{row.reference}</span>
                    <Badge variant="neutral">{row.categoryLabel}</Badge>
                    <Badge
                      variant={
                        row.statusLabel === 'Confirmed' || row.statusLabel === 'Received'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {row.statusLabel}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{row.description}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                    Business date: {row.businessDate} • Recorded {formatDateTime(row.recordedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatKobo(row.amountKobo, activeMerchant.currency, {
                      incompleteLabel: 'Cost unknown',
                    })}
                  </span>
                  <Button
                    variant="tertiary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      navigate(row.route);
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {calculator.excludedRecords.length > 0 && (
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
            <p className="text-[12px] font-semibold text-[var(--text-primary)]">
              Not included in this figure ({calculator.excludedRecords.length})
            </p>
            <ul className="mt-2 space-y-1.5 text-[12px] text-[var(--text-secondary)]">
              {calculator.excludedRecords.map((ex) => (
                <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-[var(--text-primary)]">{ex.reference}</strong> ({ex.type}): {ex.reason}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(ex.actionRoute);
                    }}
                    className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Review
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
