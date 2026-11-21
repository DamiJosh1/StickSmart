import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

export function SaleDetailPage() {
  const { saleId } = useParams<{ saleId: string }>();
  const navigate = useNavigate();
  const { sales, activeMerchant } = useAppStore();

  const sale = sales.find((s) => s.id === saleId);

  if (!sale) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">Sale not found</h1>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => navigate(ROUTES.SALES)}>
              Back to sales
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={sale.reference}
        subtitle={`Recorded ${formatDateTime(sale.localTimestamp ?? sale.recordedAt)} by ${sale.recordedBy}`}
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: sale.reference },
        ]}
        actions={
          <Button variant="primary" onClick={() => navigate(ROUTES.SALES_NEW)}>
            Record another sale
          </Button>
        }
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-2">
            <Badge variant="neutral">{sale.paymentMethod}</Badge>
            <TransactionSyncBadge syncState={sale.syncState} />
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            {activeMerchant.name}
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {sale.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-4 py-3 text-[13px]">
              <div>
                <p className="font-medium text-[var(--text-primary)]">{item.productName}</p>
                <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {item.quantity} {item.unit}
                  {item.unitPrice !== undefined
                    ? ` × ${formatCurrency(item.unitPrice, activeMerchant.currency)}`
                    : ' (unit price not recorded)'}
                </p>
              </div>
              <span className="font-medium text-[var(--text-primary)] tabular-nums">
                {formatCurrency(item.lineTotal, activeMerchant.currency)}
              </span>
            </div>
          ))}
        </div>

        {sale.notes && (
          <div className="mt-4 rounded-[8px] bg-[var(--app-bg)] px-3.5 py-2.5 text-[13px] text-[var(--text-secondary)]">
            Notes: {sale.notes}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-4">
          <span className="text-[14px] font-medium text-[var(--text-secondary)]">Total</span>
          <span className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
            {formatCurrency(sale.totalAmount, activeMerchant.currency)}
          </span>
        </div>
      </Card>
    </div>
  );
}
