import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ban, Printer, RotateCcw } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { salesService } from '../../services/salesService';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { formatKobo, nairaToKobo } from '../../utils/money';

export function SaleDetailPage() {
  const { saleId } = useParams<{ saleId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { sales, customerPayments, activeMerchant, user } = useAppStore();

  const sale = sales.find((s) => s.id === saleId);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [restoreStock, setRestoreStock] = useState(true);
  const [cancelling, setCancelling] = useState(false);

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

  const linkedPayments = customerPayments.filter((p) => p.saleId === sale.id);
  const paidAtSaleKobo =
    sale.paymentMethod === 'Credit / unpaid'
      ? nairaToKobo(sale.paidAmount ?? 0)
      : sale.paidAmount != null
      ? nairaToKobo(sale.paidAmount)
      : nairaToKobo(sale.totalAmount ?? 0);
  const laterPaidKobo = linkedPayments.reduce((acc, p) => acc + nairaToKobo(p.amount), 0);
  const remainingKobo = Math.max(
    0,
    nairaToKobo(sale.totalAmount ?? 0) - paidAtSaleKobo - laterPaidKobo
  );

  const isCancelled = sale.recordStatus === 'Cancelled' || sale.recordStatus === 'Reversed';

  const handleCancelSale = async () => {
    setCancelling(true);
    try {
      await salesService.cancelSale(
        sale.id,
        cancelReason || 'Mistaken entry cancelled',
        restoreStock
      );
      showToast({
        variant: 'success',
        title: 'Sale cancelled',
        description: restoreStock
          ? `${sale.reference} cancelled and stock restored.`
          : `${sale.reference} cancelled without restoring shelf stock.`,
      });
      setCancelModalOpen(false);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Cannot cancel sale',
        description: err instanceof Error ? err.message : 'Unable to cancel sale.',
      });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={sale.reference}
        subtitle={`Business date: ${sale.businessDate || sale.recordedAt.slice(0, 10)} • Recorded ${formatDateTime(sale.localTimestamp ?? sale.recordedAt)} by ${sale.recordedBy}`}
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: sale.reference },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" leftIcon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              Print
            </Button>
            {!isCancelled && (
              <>
                <Button
                  variant="secondary"
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => navigate(ROUTES.RETURNS, { state: { preselectSaleId: sale.id } })}
                >
                  Return / refund item
                </Button>
                <Button
                  variant="destructive"
                  leftIcon={<Ban className="h-4 w-4" />}
                  onClick={() => setCancelModalOpen(true)}
                >
                  Cancel sale
                </Button>
              </>
            )}
          </div>
        }
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{sale.paymentMethod}</Badge>
            <TransactionSyncBadge syncState={sale.syncState} />
            {isCancelled && <Badge variant="danger">Cancelled</Badge>}
            {sale.entryType === 'Late entry' && <Badge variant="warning">Late entry</Badge>}
            {sale.amendedAfterClose && <Badge variant="warning">Amended after close</Badge>}
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            {activeMerchant.name}
          </span>
        </div>

        {isCancelled && (
          <div className="mb-4 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[12px] text-[var(--danger)]">
            Cancelled by {sale.cancelledBy} • Reason: {sale.cancelledReason}. Stock restored:{' '}
            {sale.stockRestoredOnCancel ? 'Yes (goods returned/not given)' : 'No'}.
          </div>
        )}

        <div className="divide-y divide-[var(--border-subtle)]">
          {sale.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-4 py-3 text-[13px]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-[var(--text-primary)]">{item.productName}</p>
                  {item.isEstimatedQuantity && <Badge variant="warning">Estimated qty</Badge>}
                  {item.unitCostSnapshot == null && <Badge variant="warning">Cost unknown</Badge>}
                </div>
                <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {item.quantity} {item.unit}
                  {item.unitPrice !== undefined
                    ? ` × ${formatCurrency(item.unitPrice, activeMerchant.currency)}`
                    : ' (unit price not recorded)'}
                  {item.discountAmount ? ` (−₦${item.discountAmount.toLocaleString()} discount)` : ''}
                  {user?.role !== 'Staff' && item.unitCostSnapshot != null
                    ? ` • Cost/base unit: ₦${item.unitCostSnapshot.toLocaleString()}`
                    : ''}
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

        <div className="mt-5 space-y-2 border-t border-[var(--border)] pt-4 text-[13px]">
          {sale.discountAmount ? (
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Order discount</span>
              <span className="tabular-nums">−₦{sale.discountAmount.toLocaleString()}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-[var(--text-secondary)]">Total</span>
            <span className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
              {formatCurrency(sale.totalAmount, activeMerchant.currency)}
            </span>
          </div>

          {remainingKobo > 0 && !isCancelled && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-3.5 py-2.5">
              <span>
                Customer balance owed ({sale.customerLabel || 'Customer'}):{' '}
                <strong>{formatKobo(remainingKobo, activeMerchant.currency)}</strong>
              </span>
              <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.CUSTOMER_CREDIT)}>
                Record repayment
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Modal
        open={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        title={`Cancel sale ${sale.reference}`}
        description="Cancelling removes this sale from revenue and cash totals while keeping an audit record."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelModalOpen(false)}>
              Keep sale
            </Button>
            <Button variant="destructive" loading={cancelling} onClick={handleCancelSale}>
              Confirm cancellation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Reason for cancelling"
            placeholder="e.g. Entered twice or customer changed mind at counter"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 text-[13px]">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={restoreStock}
                onChange={(e) => setRestoreStock(e.target.checked)}
                className="mt-1"
              />
              <span>
                <strong>Goods were NOT given to customer (or were returned undamaged)</strong> — add the sold quantities back into expected stock.
              </span>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
