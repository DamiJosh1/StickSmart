import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileScan, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { TransactionSyncBadge } from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate } from '../../utils/formatters';
import type { Purchase } from '../../types';

export function PurchasesListPage() {
  const navigate = useNavigate();
  const { activeMerchant, purchases } = useAppStore();

  const merchantPurchases = useMemo(
    () => purchases.filter((p) => p.merchantId === activeMerchant.id),
    [purchases, activeMerchant.id]
  );

  const columns: DataTableColumn<Purchase>[] = [
    {
      key: 'reference',
      header: 'Receipt ref',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">{row.reference}</span>
          <TransactionSyncBadge syncState={row.syncState} />
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => (
        <span className="text-[var(--text-primary)]">
          {row.supplierName || 'Open market / unspecified'}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: 'Money source',
      render: (row) => {
        if (!row.paidFrom && !row.fundingSource) {
          return <span className="text-[12px] text-[var(--text-tertiary)]">—</span>;
        }
        const channel =
          row.paidFrom === 'Cash' ? 'Cash in hand' : row.paidFrom || '';
        const bucket =
          row.fundingSource === 'profit'
            ? 'Profit'
            : row.fundingSource === 'owner_capital'
            ? 'New capital'
            : row.fundingSource === 'goods_capital'
            ? 'Goods capital'
            : '';
        return (
          <span className="text-[12px] text-[var(--text-secondary)]">
            {[channel, bucket].filter(Boolean).join(' · ')}
          </span>
        );
      },
    },
    {
      key: 'date',
      header: 'Date',
      render: (row) => (
        <span className="text-[var(--text-secondary)]">{formatDate(row.purchaseDate)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Delivery status',
      render: (row) => (
        <Badge variant={row.status === 'Received' ? 'success' : 'warning'}>{row.status}</Badge>
      ),
    },
    {
      key: 'totalCost',
      header: 'Total cost',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)] tabular-nums">
          {formatCurrency(row.totalCost, activeMerchant.currency)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Purchases & receiving"
        subtitle={`${merchantPurchases.length} receipt(s) recorded in ${activeMerchant.name}`}
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<FileScan className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.AI_INVOICE_SCAN)}
            >
              Scan invoice
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.PURCHASES_NEW)}
            >
              Receive stock
            </Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        data={merchantPurchases}
        rowKey={(row) => row.id}
        onRowClick={(row) => navigate(buildPurchaseDetailRoute(row.id))}
        emptyTitle="No receipts recorded yet"
        emptyDescription="Record incoming stock from a supplier or open market purchase."
        emptyActionLabel="Receive stock"
        onEmptyAction={() => navigate(ROUTES.PURCHASES_NEW)}
      />
    </div>
  );
}
