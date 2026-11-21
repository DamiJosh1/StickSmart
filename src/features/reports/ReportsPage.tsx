import React, { useMemo, useState } from 'react';
import { AlertCircle, Download, Printer } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { useToast } from '../../app/ToastContext';
import { formatCurrency, formatDate, formatRelativeDate } from '../../utils/formatters';
import type { Product, Purchase } from '../../types';

type ReportCategory = 'sales' | 'products' | 'stock' | 'purchasing';
type ReportRange = 'today' | '7d' | '30d' | 'all';

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => {
    const str = String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { activeMerchant, products, sales, purchases } = useAppStore();
  const { showToast } = useToast();
  const [category, setCategory] = useState<ReportCategory>('sales');
  const [range, setRange] = useState<ReportRange>('30d');

  const dataAsOf = useMemo(
    () =>
      new Date().toLocaleString('en-NG', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    []
  );

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const rangeCutoff = useMemo(() => {
    if (range === 'all') return 0;
    const ms =
      range === 'today'
        ? 24 * 3600 * 1000
        : range === '7d'
        ? 7 * 24 * 3600 * 1000
        : 30 * 24 * 3600 * 1000;
    return Date.now() - ms;
  }, [range]);

  const periodLabel =
    range === 'today'
      ? 'Today (last 24 hours)'
      : range === '7d'
      ? 'Last 7 days'
      : range === '30d'
      ? 'Last 30 days'
      : 'All recorded history';

  const filteredSales = useMemo(
    () =>
      sales.filter(
        (s) => s.merchantId === activeMerchant.id && new Date(s.recordedAt).getTime() >= rangeCutoff
      ),
    [sales, activeMerchant.id, rangeCutoff]
  );

  const filteredPurchases = useMemo(
    () =>
      purchases.filter(
        (p) =>
          p.merchantId === activeMerchant.id && new Date(p.recordedAt).getTime() >= rangeCutoff
      ),
    [purchases, activeMerchant.id, rangeCutoff]
  );

  const grossSales = filteredSales.reduce((sum, s) => sum + (s.totalAmount ?? 0), 0);
  const unpricedSalesCount = filteredSales.filter((s) => s.hasMissingPrices || s.totalAmount === null).length;
  const unverifiedStockCount = merchantProducts.filter((p) => p.status.confidence !== 'Verified').length;

  const paymentBreakdown = useMemo(() => {
    const map = new Map<string, { method: string; count: number; total: number }>();
    for (const s of filteredSales) {
      const prev = map.get(s.paymentMethod) ?? { method: s.paymentMethod, count: 0, total: 0 };
      map.set(s.paymentMethod, {
        method: s.paymentMethod,
        count: prev.count + 1,
        total: prev.total + (s.totalAmount ?? 0),
      });
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredSales]);

  const maxMethodTotal = Math.max(...paymentBreakdown.map((p) => p.total), 1);

  const productPerfRows = useMemo(() => {
    const map = new Map<
      string,
      { productId: string; name: string; unit: string; qty: number; value: number }
    >();
    for (const s of filteredSales) {
      for (const item of s.items) {
        const prev = map.get(item.productId) ?? {
          productId: item.productId,
          name: item.productName,
          unit: item.unit,
          qty: 0,
          value: 0,
        };
        map.set(item.productId, {
          ...prev,
          qty: prev.qty + item.quantity,
          value: prev.value + (item.lineTotal ?? 0),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
  }, [filteredSales]);

  const stockAlertRows = useMemo(
    () =>
      merchantProducts.filter(
        (p) =>
          p.status.quantityState !== 'In stock' || p.status.confidence === 'Unknown'
      ),
    [merchantProducts]
  );

  const handleExportCsv = () => {
    const slug = activeMerchant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (category === 'sales') {
      downloadCsv(
        `${slug}-sales-report-${range}.csv`,
        ['Payment method', 'Transactions', `Gross recorded sales (${activeMerchant.currency})`],
        paymentBreakdown.map((r) => [r.method, r.count, r.total])
      );
    } else if (category === 'products') {
      downloadCsv(
        `${slug}-product-performance-${range}.csv`,
        ['Product', 'Recorded qty sold', 'Unit', `Recorded sales value (${activeMerchant.currency})`],
        productPerfRows.map((r) => [r.name, r.qty, r.unit, r.value])
      );
    } else if (category === 'stock') {
      downloadCsv(
        `${slug}-stock-alerts.csv`,
        ['Product', 'Expected qty', 'Unit', 'Confidence', 'Quantity state', 'Last verified'],
        stockAlertRows.map((r) => [
          r.name,
          r.expectedQuantity ?? 'Unknown',
          r.baseUnit,
          r.status.confidence,
          r.status.quantityState,
          r.status.lastVerifiedAt ?? 'Never',
        ])
      );
    } else {
      downloadCsv(
        `${slug}-purchasing-${range}.csv`,
        ['Receipt ref', 'Supplier', 'Date', 'Status', `Recorded cost (${activeMerchant.currency})`],
        filteredPurchases.map((p) => [
          p.reference,
          p.supplierName || 'Open market / unspecified',
          p.purchaseDate,
          p.status,
          p.totalCost ?? '',
        ])
      );
    }
    showToast({
      variant: 'success',
      title: 'CSV report exported',
      description: `Downloaded ${category} report for ${periodLabel.toLowerCase()}.`,
    });
  };

  const stockColumns: DataTableColumn<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (r) => <span className="font-medium">{r.name}</span>,
    },
    {
      key: 'qty',
      header: 'Expected qty',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">
          {r.expectedQuantity !== null ? `${r.expectedQuantity} ${r.baseUnit}` : 'Unknown'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <StockConfidenceIndicator confidence={r.status.confidence} />
          <StockQuantityIndicator state={r.status.quantityState} />
        </div>
      ),
    },
    {
      key: 'verified',
      header: 'Last verification age',
      render: (r) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {formatRelativeDate(r.status.lastVerifiedAt)}
        </span>
      ),
    },
  ];

  const purchaseColumns: DataTableColumn<Purchase>[] = [
    {
      key: 'ref',
      header: 'Receipt ref',
      render: (r) => <span className="font-medium">{r.reference}</span>,
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (r) => <span>{r.supplierName || 'Open market / unspecified'}</span>,
    },
    {
      key: 'date',
      header: 'Date',
      render: (r) => <span>{formatDate(r.purchaseDate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant={r.status === 'Received' ? 'success' : 'warning'}>{r.status}</Badge>
      ),
    },
    {
      key: 'cost',
      header: 'Recorded cost',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">
          {formatCurrency(r.totalCost, activeMerchant.currency)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle={`Transparent summaries based strictly on recorded data • ${periodLabel} • Data as of ${dataAsOf}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="report-range" className="sr-only">
              Report date range
            </label>
            <select
              id="report-range"
              value={range}
              onChange={(e) => setRange(e.target.value as ReportRange)}
              className="min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium cursor-pointer"
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="all">All recorded</option>
            </select>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Printer className="h-4 w-4" />}
              onClick={() => window.print()}
            >
              Print
            </Button>
          </div>
        }
      />

      {/* Category tabs */}
      <div className="mb-5 flex flex-wrap gap-2">
        {[
          { id: 'sales' as const, label: 'Sales' },
          { id: 'products' as const, label: 'Product performance' },
          { id: 'stock' as const, label: 'Stock' },
          { id: 'purchasing' as const, label: 'Purchasing' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`min-h-[40px] rounded-[8px] border px-4 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
              category === tab.id
                ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Data-quality note */}
      {(unpricedSalesCount > 0 || unverifiedStockCount > 0) && (
        <div className="mb-5 flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info)]" aria-hidden="true" />
          <div>
            <span className="font-medium text-[var(--text-primary)]">Data completeness note: </span>
            {unverifiedStockCount > 0 &&
              `${unverifiedStockCount} product(s) currently have Estimated or Unknown stock counts. `}
            {unpricedSalesCount > 0 &&
              `${unpricedSalesCount} recorded sale(s) had optional unit prices omitted. `}
            Figures reflect recorded sales only, not profit.
          </div>
        </div>
      )}

      {category === 'sales' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Recorded transaction count
              </p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {filteredSales.length}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{periodLabel}</p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Recorded sales (gross)
              </p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {filteredSales.length > 0
                  ? formatCurrency(grossSales, activeMerchant.currency)
                  : '—'}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Recorded sales value (not profit)
              </p>
            </Card>
          </div>

          <Card>
            <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
              Payment-method breakdown
            </h2>
            {paymentBreakdown.length === 0 ? (
              <p className="py-6 text-[13px] text-[var(--text-secondary)]">
                No sales recorded in {periodLabel.toLowerCase()}.
              </p>
            ) : (
              <>
                <div className="mb-6 flex flex-col gap-3">
                  {paymentBreakdown.map((row) => (
                    <div key={row.method}>
                      <div className="mb-1 flex justify-between text-[13px]">
                        <span className="font-medium text-[var(--text-primary)]">{row.method}</span>
                        <span className="text-[var(--text-secondary)] tabular-nums">
                          {row.count} sale(s) •{' '}
                          {formatCurrency(row.total, activeMerchant.currency)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-[4px] bg-[var(--surface-muted)]">
                        <div
                          className="h-2.5 rounded-[4px] bg-[var(--accent)]"
                          style={{
                            width: `${Math.max(
                              6,
                              Math.round((row.total / maxMethodTotal) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="max-h-80 overflow-auto border-t border-[var(--border-subtle)] pt-2">
                  <table className="w-full text-left text-[13px]">
                    <thead className="sticky top-0 bg-[var(--surface-muted)]">
                      <tr className="text-[12px] text-[var(--text-secondary)]">
                        <th className="px-3 py-2 font-medium">Payment method</th>
                        <th className="px-3 py-2 text-right font-medium">Transactions</th>
                        <th className="px-3 py-2 text-right font-medium">Recorded sales</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {paymentBreakdown.map((row) => (
                        <tr key={row.method}>
                          <td className="px-3 py-2.5 font-medium">{row.method}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{row.count}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {formatCurrency(row.total, activeMerchant.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {category === 'products' && (
        <Card>
          <h2 className="mb-1 text-[16px] font-semibold text-[var(--text-primary)]">
            Top products by recorded sales
          </h2>
          <p className="mb-4 text-[12px] text-[var(--text-secondary)]">Period: {periodLabel}</p>
          {productPerfRows.length === 0 ? (
            <p className="py-6 text-[13px] text-[var(--text-secondary)]">
              No product sales recorded in this period.
            </p>
          ) : (
            <div className="max-h-[420px] overflow-auto rounded-[8px] border border-[var(--border)]">
              <table className="w-full text-left text-[13px]">
                <thead className="sticky top-0 bg-[var(--surface-muted)]">
                  <tr className="border-b border-[var(--border)] text-[12px] text-[var(--text-secondary)]">
                    <th className="px-3 py-2.5 font-medium">Product</th>
                    <th className="px-3 py-2.5 text-right font-medium">Recorded qty sold</th>
                    <th className="px-3 py-2.5 text-right font-medium">Recorded sales value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {productPerfRows.map((row) => (
                    <tr key={row.productId}>
                      <td className="px-3 py-3 font-medium text-[var(--text-primary)]">{row.name}</td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {row.qty} {row.unit}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatCurrency(row.value, activeMerchant.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {category === 'stock' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Low stock</p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {merchantProducts.filter((p) => p.status.quantityState === 'Low stock').length}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Out of stock</p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {merchantProducts.filter((p) => p.status.quantityState === 'Out of stock').length}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Unknown stock</p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {merchantProducts.filter((p) => p.status.confidence === 'Unknown').length}
              </p>
            </Card>
          </div>

          <DataTable
            columns={stockColumns}
            data={stockAlertRows}
            rowKey={(r) => r.id}
            emptyTitle="All stock levels verified and above threshold"
            emptyDescription="No low-stock, out-of-stock, or unknown items right now."
          />
        </div>
      )}

      {category === 'purchasing' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Recorded receipts
              </p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {filteredPurchases.length}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{periodLabel}</p>
            </Card>
            <Card padding="sm">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Total recorded spend
              </p>
              <p className="mt-1.5 text-[24px] font-semibold tabular-nums">
                {formatCurrency(
                  filteredPurchases.reduce((sum, p) => sum + (p.totalCost ?? 0), 0),
                  activeMerchant.currency
                )}
              </p>
            </Card>
          </div>

          <DataTable
            columns={purchaseColumns}
            data={filteredPurchases}
            rowKey={(r) => r.id}
            emptyTitle="No purchase receipts in this period"
            emptyDescription="Recorded receipts appear here once confirmed."
          />
        </div>
      )}
    </div>
  );
}
