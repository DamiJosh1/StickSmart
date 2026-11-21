import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquarePlus, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import type { Sale } from '../../types';

export function SalesListPage() {
  const navigate = useNavigate();
  const { activeMerchant, sales } = useAppStore();

  const merchantSales = useMemo(
    () => sales.filter((s) => s.merchantId === activeMerchant.id),
    [sales, activeMerchant.id]
  );

  const columns: DataTableColumn<Sale>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">{row.reference}</span>
          <TransactionSyncBadge syncState={row.syncState} />
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date & time',
      render: (row) => (
        <span className="text-[var(--text-secondary)]">
          {formatDateTime(row.localTimestamp ?? row.recordedAt)}
        </span>
      ),
    },
    {
      key: 'items',
      header: 'Items',
      render: (row) => (
        <span className="text-[var(--text-primary)]">
          {row.items.length === 1
            ? `${row.items[0].quantity} ${row.items[0].unit} × ${row.items[0].productName}`
            : `${row.items.length} line items`}
        </span>
      ),
    },
    {
      key: 'payment',
      header: 'Payment method',
      render: (row) => <Badge variant="neutral">{row.paymentMethod}</Badge>,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)] tabular-nums">
          {formatCurrency(row.totalAmount, activeMerchant.currency)}
          {row.hasMissingPrices && row.totalAmount !== null ? ' (partial)' : ''}
        </span>
      ),
    },
    {
      key: 'recordedBy',
      header: 'Recorded by',
      render: (row) => <span className="text-[var(--text-secondary)]">{row.recordedBy}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sales"
        subtitle={`${merchantSales.length} recorded sale(s) in ${activeMerchant.name}`}
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<MessageSquarePlus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_QUICK_ENTRY)}
            >
              Quick phrase entry
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_NEW)}
            >
              Record sale
            </Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        data={merchantSales}
        rowKey={(row) => row.id}
        onRowClick={(row) => navigate(buildSaleDetailRoute(row.id))}
        emptyTitle="No sales recorded yet"
        emptyDescription="Record a counter sale or use quick phrase entry when busy."
        emptyActionLabel="Record sale"
        onEmptyAction={() => navigate(ROUTES.SALES_NEW)}
      />
    </div>
  );
}
