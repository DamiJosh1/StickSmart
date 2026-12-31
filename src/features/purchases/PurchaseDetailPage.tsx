import React, { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { purchaseService } from '../../services/purchaseService';
import { ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { DiscrepancyResolution } from '../../types';

const RESOLUTION_OPTIONS: DiscrepancyResolution[] = [
  'Open',
  'Supplier will deliver later',
  'Supplier credit expected',
  'Refund expected',
  'Written off with note',
];

export function PurchaseDetailPage() {
  const { purchaseId } = useParams<{ purchaseId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { purchases, supplierDiscrepancies, activeMerchant } = useAppStore();

  const purchase = purchases.find((p) => p.id === purchaseId);

  const discrepancies = useMemo(
    () => supplierDiscrepancies.filter((d) => d.purchaseId === purchaseId),
    [supplierDiscrepancies, purchaseId]
  );

  if (!purchase) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
            Purchase receipt not found
          </h1>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => navigate(ROUTES.PURCHASES)}>
              Back to purchases
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={purchase.reference}
        subtitle={`Supplier: ${purchase.supplierName || 'Open market / unspecified'} • ${formatDate(
          purchase.purchaseDate
        )}`}
        breadcrumbs={[
          { label: 'Purchases', to: ROUTES.PURCHASES },
          { label: purchase.reference },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {(purchase.status === 'Awaiting delivery' || purchase.status === 'Partial') && (
              <Button
                variant="primary"
                onClick={() =>
                  navigate(ROUTES.PURCHASES_NEW, {
                    state: { receivePurchaseId: purchase.id },
                  })
                }
              >
                Confirm delivery
              </Button>
            )}
            {purchase.status !== 'Awaiting delivery' && (
              <Button
                variant="secondary"
                onClick={() => navigate(`${ROUTES.RETURNS}?tab=supplier`)}
              >
                Return to supplier
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                purchase.status === 'Received'
                  ? 'success'
                  : purchase.status === 'Awaiting delivery'
                  ? 'info'
                  : 'warning'
              }
            >
              {purchase.invoiceStatus ?? purchase.status}
            </Badge>
            <TransactionSyncBadge syncState={purchase.syncState} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-secondary)]">
            {purchase.paidFrom && (
              <span>
                Paid via:{' '}
                <strong className="text-[var(--text-primary)]">
                  {purchase.paidFrom === 'Cash' ? 'Cash in hand' : purchase.paidFrom}
                </strong>
              </span>
            )}
            {purchase.fundingSource && (
              <span>
                Money bucket:{' '}
                <strong className="text-[var(--text-primary)]">
                  {purchase.fundingSource === 'profit'
                    ? 'From profit'
                    : purchase.fundingSource === 'owner_capital'
                    ? 'New capital added'
                    : 'Goods capital (sales money)'}
                </strong>
              </span>
            )}
            <span>Invoice ref: {purchase.invoiceReference || 'None'}</span>
          </div>
        </div>

        {purchase.paymentNote && (
          <div className="mb-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Payment note:</strong>{' '}
            {purchase.paymentNote}
          </div>
        )}

        {purchase.status === 'Awaiting delivery' && (
          <div className="mb-4 rounded-[8px] border border-[var(--info)]/30 bg-[var(--info-bg)] px-3.5 py-2.5 text-[12px] text-[var(--info)]">
            Awaiting delivery confirmation: invoice items are saved for reference and have not increased inventory or Goods Bought totals yet.
          </div>
        )}

        <div className="divide-y divide-[var(--border-subtle)]">
          {purchase.items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start justify-between gap-4 py-3 text-[13px]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-[var(--text-primary)]">{item.productName}</p>
                  {item.outcome && (
                    <Badge variant={item.outcome === 'Fully received' ? 'success' : 'warning'}>
                      {item.outcome}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  Ordered: {item.orderedQuantity} {item.unit} • Received: {item.receivedQuantity}{' '}
                  {item.unit} ({item.baseUnitReceivedQuantity} base units added)
                  {item.damagedQuantity ? ` • Damaged: ${item.damagedQuantity} ${item.unit}` : ''}
                </p>
                {item.substituteProductName && (
                  <p className="mt-0.5 text-[12px] text-[var(--info)]">
                    Substituted with: {item.substituteProductName}
                  </p>
                )}
                {item.notes && (
                  <p className="mt-1 text-[12px] text-[var(--text-secondary)]">Note: {item.notes}</p>
                )}
              </div>
              <span className="font-medium text-[var(--text-primary)] tabular-nums">
                {item.costPerUnit !== undefined
                  ? formatCurrency(
                      item.costPerUnit * item.receivedQuantity,
                      activeMerchant.currency
                    )
                  : '—'}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-4">
          <span className="text-[14px] font-medium text-[var(--text-secondary)]">
            {purchase.status === 'Awaiting delivery'
              ? 'Estimated invoice value (not yet received)'
              : 'Total confirmed goods bought'}
          </span>
          <span className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
            {formatCurrency(purchase.totalCost, activeMerchant.currency)}
          </span>
        </div>
      </Card>

      {discrepancies.length > 0 && (
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold text-[var(--text-primary)]">
            Delivery discrepancies ({discrepancies.length})
          </h2>
          <div className="divide-y divide-[var(--border-subtle)]">
            {discrepancies.map((disc) => (
              <div key={disc.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{disc.productName}</p>
                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {disc.shortQuantity > 0 && `${disc.shortQuantity} ${disc.unit} short`}
                    {disc.damagedQuantity > 0 && ` • ${disc.damagedQuantity} ${disc.unit} damaged`}
                    {disc.valueNaira !== null &&
                      ` • Value: ${formatCurrency(disc.valueNaira, activeMerchant.currency)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Resolution for ${disc.productName}`}
                    value={disc.resolution}
                    onChange={async (e) => {
                      const next = e.target.value as DiscrepancyResolution;
                      await purchaseService.resolveDiscrepancy(disc.id, next);
                      showToast({
                        variant: 'success',
                        title: 'Discrepancy updated',
                        description: `${disc.productName}: ${next}`,
                      });
                    }}
                    className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px]"
                  >
                    {RESOLUTION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
