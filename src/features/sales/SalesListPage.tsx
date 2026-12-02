import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, MessageSquarePlus, Plus, Wallet } from 'lucide-react';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import type { Sale } from '../../types';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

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
          {row.recordStatus === 'Cancelled' && <Badge variant="danger">Cancelled</Badge>}
          {row.entryType === 'Late entry' && <Badge variant="warning">Late entry</Badge>}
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
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              leftIcon={<Wallet className="h-4 w-4" />}
              onClick={() => navigate(ROUTES.CUSTOMER_CREDIT)}
            >
              Customer credit
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Clock className="h-4 w-4" />}
              onClick={() => navigate(ROUTES.SALES_CATCH_UP)}
            >
              Catch up sales
            </Button>
            <Button
              variant="secondary"
              leftIcon={<MessageSquarePlus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_QUICK_ENTRY)}
            >
              Quick phrase
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_NEW)}
            >
              Record sale
            </Button>
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={merchantSales}
        rowKey={(row) => row.id}
        onRowClick={(row) => navigate(buildSaleDetailRoute(row.id))}
        emptyTitle="No sales recorded yet"
        emptyDescription="Record a counter sale, catch up missed sales, or use quick phrase entry."
        emptyActionLabel="Record sale"
        onEmptyAction={() => navigate(ROUTES.SALES_NEW)}
      />
    </div>
  );
}
