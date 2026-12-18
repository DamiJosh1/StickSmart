import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ClipboardCheck, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { formatDateTime } from '../../utils/formatters';
import type { StocktakeSession } from '../../types';

export function StocktakeListPage() {
  const navigate = useNavigate();
  const { activeMerchant, stocktakes, reconciliations } = useAppStore();

  const merchantStocktakes = useMemo(
    () => stocktakes.filter((s) => s.merchantId === activeMerchant.id),
    [stocktakes, activeMerchant.id]
  );

  const merchantReconciliations = useMemo(
    () => reconciliations.filter((r) => r.merchantId === activeMerchant.id),
    [reconciliations, activeMerchant.id]
  );

  const columns: DataTableColumn<StocktakeSession>[] = [
    {
      key: 'title',
      header: 'Stocktake session',
      render: (row) => <span className="font-semibold text-[var(--text-primary)]">{row.title}</span>,
    },
    {
      key: 'items',
      header: 'Products counted',
      align: 'right',
      render: (row) => <span className="tabular-nums">{row.entries.length}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge variant={row.status === 'Draft' ? 'warning' : 'success'}>{row.status}</Badge>
      ),
    },
    {
      key: 'createdBy',
      header: 'Recorded by',
      render: (row) => <span className="text-[var(--text-secondary)]">{row.createdBy}</span>,
    },
    {
      key: 'date',
      header: 'Date',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {formatDateTime(row.completedAt ?? row.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Stocktake & reconciliation"
        subtitle="Verify physical quantities and resolve discrepancies when busy counter periods end."
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<Camera className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.AI_SHELF_REVIEW)}
            >
              Sticksmartix shelf photo review
            </Button>
            <Button
              variant="secondary"
              leftIcon={<ClipboardCheck className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.RECONCILIATION)}
            >
              End-of-day reconciliation
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.STOCKTAKE_NEW)}
            >
              Start stocktake
            </Button>
          </>
        }
      />

      <div className="mb-6">
        <DataTable
          columns={columns}
          data={merchantStocktakes}
          rowKey={(row) => row.id}
          onRowClick={(row) => {
            if (row.status === 'Draft') {
              navigate(ROUTES.STOCKTAKE_NEW, { state: { resumeSessionId: row.id } });
            }
          }}
          emptyTitle="No stocktakes recorded yet"
          emptyDescription="Start a stocktake to physically verify shelf quantities."
          emptyActionLabel="Start stocktake"
          onEmptyAction={() => navigate(ROUTES.STOCKTAKE_NEW)}
        />
      </div>

      {merchantReconciliations.length > 0 && (
        <Card padding="none">
          <div className="border-b border-[var(--border-subtle)] px-5 py-4">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Recent end-of-day reconciliations
            </h2>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {merchantReconciliations.map((rec) => (
              <li key={rec.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-[13px]">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">
                    Reconciliation • {formatDateTime(rec.completedAt ?? rec.createdAt)}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    {rec.missedSalesNote || 'No missed sales notes'} • {rec.counts.length} product(s) counted
                  </p>
                </div>
                <Badge variant={rec.status === 'Reconciled' ? 'success' : 'warning'}>
                  {rec.status}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
