import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate } from '../../utils/formatters';

export function PurchaseDetailPage() {
  const { purchaseId } = useParams<{ purchaseId: string }>();
  const navigate = useNavigate();
  const { purchases, activeMerchant } = useAppStore();

  const purchase = purchases.find((p) => p.id === purchaseId);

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
    <div className="mx-auto max-w-3xl">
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
          <Button variant="primary" onClick={() => navigate(ROUTES.PURCHASES_NEW)}>
            Receive more stock
          </Button>
        }
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-2">
            <Badge variant={purchase.status === 'Received' ? 'success' : 'warning'}>
              {purchase.status}
            </Badge>
            <TransactionSyncBadge syncState={purchase.syncState} />
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            Invoice ref: {purchase.invoiceReference || 'None'}
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {purchase.items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start justify-between gap-4 py-3 text-[13px]">
              <div>
                <p className="font-medium text-[var(--text-primary)]">{item.productName}</p>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  Ordered: {item.orderedQuantity} {item.unit} • Received: {item.receivedQuantity}{' '}
                  {item.unit} ({item.baseUnitReceivedQuantity} base units added)
                </p>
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
            Total recorded cost
          </span>
          <span className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
            {formatCurrency(purchase.totalCost, activeMerchant.currency)}
          </span>
        </div>
      </Card>
    </div>
  );
}
