import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { useAppStore } from '../../hooks/useAppStore';
import {
  buildInventoryDetailRoute,
  buildPurchaseDetailRoute,
  buildSaleDetailRoute,
} from '../../routes/routes';
import { formatDateTime } from '../../utils/formatters';
import type { MovementReason, StockMovement } from '../../types';

const REASONS: MovementReason[] = [
  'Sale',
  'Purchase received',
  'Return',
  'Damage',
  'Loss',
  'Manual adjustment',
  'Count correction',
];

export function StockMovementsPage() {
  const navigate = useNavigate();
  const { activeMerchant, movements, products } = useAppStore();

  const [dateRange, setDateRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [productIdFilter, setProductIdFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [selectedMovement, setSelectedMovement] = useState<StockMovement | null>(null);

  const merchantMovements = useMemo(
    () => movements.filter((m) => m.merchantId === activeMerchant.id),
    [movements, activeMerchant.id]
  );

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const employees = useMemo(() => {
    const set = new Set<string>();
    merchantMovements.forEach((m) => set.add(m.recordedBy));
    return Array.from(set).sort();
  }, [merchantMovements]);

  const filteredMovements = useMemo(() => {
    const now = Date.now();
    return merchantMovements.filter((m) => {
      if (dateRange !== 'all') {
        const ms =
          dateRange === 'today'
            ? 24 * 3600 * 1000
            : dateRange === '7d'
            ? 7 * 24 * 3600 * 1000
            : 30 * 24 * 3600 * 1000;
        if (now - new Date(m.recordedAt).getTime() > ms) return false;
      }
      if (productIdFilter !== 'all' && m.productId !== productIdFilter) return false;
      if (reasonFilter !== 'all' && m.reason !== reasonFilter) return false;
      if (employeeFilter !== 'all' && m.recordedBy !== employeeFilter) return false;
      return true;
    });
  }, [merchantMovements, dateRange, productIdFilter, reasonFilter, employeeFilter]);

  const columns: DataTableColumn<StockMovement>[] = [
    {
      key: 'date',
      header: 'Date / time',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {formatDateTime(row.recordedAt)}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">{row.productName}</span>
      ),
    },
    {
      key: 'change',
      header: 'Change',
      align: 'right',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.change >= 0 ? 'text-[var(--success)]' : 'text-[var(--text-primary)]'
          }`}
        >
          {row.change >= 0 ? `+${row.change}` : row.change}
        </span>
      ),
    },
    {
      key: 'unit',
      header: 'Unit',
      render: (row) => <span className="text-[var(--text-secondary)]">{row.unit}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => <Badge variant="neutral">{row.reason}</Badge>,
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">{row.reference}</span>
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
        title="Stock movements"
        subtitle="Explainable audit history of every recorded inventory change."
      />

      {/* Audit trail clarity banner */}
      <div className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
        <Lock className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" aria-hidden="true" />
        <span>
          Movement history is an immutable audit trail and cannot be edited directly. To correct a
          quantity, record a new adjustment or stocktake count from the product page.
        </span>
      </div>

      {/* Filters */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-2 min-[1200px]:grid-cols-4">
        <div>
          <label htmlFor="mov-range" className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
            Date range
          </label>
          <select
            id="mov-range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as 'all' | 'today' | '7d' | '30d')}
            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
          >
            <option value="all">All dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
        </div>

        <div>
          <label htmlFor="mov-prod" className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
            Product
          </label>
          <select
            id="mov-prod"
            value={productIdFilter}
            onChange={(e) => setProductIdFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
          >
            <option value="all">All products</option>
            {merchantProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="mov-reason" className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
            Movement type
          </label>
          <select
            id="mov-reason"
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
          >
            <option value="all">All reasons</option>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="mov-emp" className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
            Employee
          </label>
          <select
            id="mov-emp"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
          >
            <option value="all">All team members</option>
            {employees.map((emp) => (
              <option key={emp} value={emp}>
                {emp}
              </option>
            ))}
          </select>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredMovements}
        rowKey={(row) => row.id}
        onRowClick={(row) => setSelectedMovement(row)}
        emptyTitle="No matching movements"
        emptyDescription="Stock movements appear here automatically when sales, receipts, or stocktakes are confirmed."
      />

      {/* Movement detail modal */}
      <Modal
        open={Boolean(selectedMovement)}
        onClose={() => setSelectedMovement(null)}
        title="Movement record details"
      >
        {selectedMovement && (
          <div className="flex flex-col gap-4">
            <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Product</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {selectedMovement.productName}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Quantity change</dt>
                <dd className="font-semibold tabular-nums">
                  {selectedMovement.change >= 0
                    ? `+${selectedMovement.change}`
                    : selectedMovement.change}{' '}
                  {selectedMovement.unit}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Reason</dt>
                <dd>{selectedMovement.reason}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Reference</dt>
                <dd className="font-medium">{selectedMovement.reference}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Recorded by</dt>
                <dd>{selectedMovement.recordedBy}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Timestamp</dt>
                <dd>{formatDateTime(selectedMovement.recordedAt)}</dd>
              </div>
            </dl>

            {selectedMovement.notes && (
              <div className="rounded-[8px] bg-[var(--app-bg)] p-3 text-[13px] text-[var(--text-secondary)]">
                Notes: {selectedMovement.notes}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const id = selectedMovement.productId;
                  setSelectedMovement(null);
                  navigate(buildInventoryDetailRoute(id));
                }}
              >
                Open product
              </Button>
              {selectedMovement.sourceType === 'sale' && selectedMovement.sourceId && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const sid = selectedMovement.sourceId!;
                    setSelectedMovement(null);
                    navigate(buildSaleDetailRoute(sid));
                  }}
                >
                  View source sale
                </Button>
              )}
              {selectedMovement.sourceType === 'purchase' && selectedMovement.sourceId && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const pid = selectedMovement.sourceId!;
                    setSelectedMovement(null);
                    navigate(buildPurchaseDetailRoute(pid));
                  }}
                >
                  View source receipt
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
