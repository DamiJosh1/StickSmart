import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Plus, Search } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { setStoreState } from '../../services/dataStore';
import {
  buildInventoryDetailRoute,
  buildInventoryEditRoute,
  ROUTES,
} from '../../routes/routes';
import { formatQuantity, formatRelativeDate } from '../../utils/formatters';
import type { Product } from '../../types';

const PAGE_SIZE = 10;

export function InventoryListPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, inventoryFilterState } = useAppStore();
  const [page, setPage] = useState(1);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    merchantProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort();
  }, [merchantProducts]);

  const updateFilter = (partial: Partial<typeof inventoryFilterState>) => {
    setPage(1);
    setStoreState((prev) => ({
      ...prev,
      inventoryFilterState: {
        ...prev.inventoryFilterState,
        ...partial,
      },
    }));
  };

  const filteredProducts = useMemo(() => {
    const q = inventoryFilterState.search.trim().toLowerCase();
    const filtered = merchantProducts.filter((p) => {
      if (q) {
        const matchName = p.name.toLowerCase().includes(q);
        const matchSku = p.sku?.toLowerCase().includes(q) ?? false;
        const matchAlias = p.aliases.some((a) => a.toLowerCase().includes(q));
        if (!matchName && !matchSku && !matchAlias) return false;
      }
      if (inventoryFilterState.category !== 'all' && p.category !== inventoryFilterState.category) {
        return false;
      }
      if (inventoryFilterState.status !== 'all') {
        const s = inventoryFilterState.status;
        if (s === 'Verified' || s === 'Estimated' || s === 'Unknown') {
          if (p.status.confidence !== s) return false;
        } else if (s === 'Low stock' || s === 'Out of stock') {
          if (p.status.quantityState !== s) return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (inventoryFilterState.sort) {
        case 'qty_asc':
          return (a.expectedQuantity ?? -1) - (b.expectedQuantity ?? -1);
        case 'qty_desc':
          return (b.expectedQuantity ?? -1) - (a.expectedQuantity ?? -1);
        case 'updated_desc':
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        default:
          return a.name.localeCompare(b.name);
      }
    });
  }, [merchantProducts, inventoryFilterState]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const paginatedProducts = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: DataTableColumn<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <div className="flex items-center gap-3">
          {row.photoUrl ? (
            <img
              src={row.photoUrl}
              alt={row.name}
              className="h-9 w-9 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
            />
          ) : (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] bg-[var(--surface-muted)] text-[var(--text-tertiary)]"
              aria-hidden="true"
            >
              <Package className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-semibold text-[var(--text-primary)]">{row.name}</p>
            {(row.sku || row.aliases.length > 0) && (
              <p className="truncate text-[12px] text-[var(--text-secondary)]">
                {[row.sku, row.aliases[0]].filter(Boolean).join(' • ')}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => (
        <span className="text-[var(--text-secondary)]">{row.category || 'Uncategorised'}</span>
      ),
    },
    {
      key: 'quantity',
      header: 'Available quantity',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)] tabular-nums">
          {formatQuantity(row.expectedQuantity)}
        </span>
      ),
    },
    {
      key: 'unit',
      header: 'Unit',
      render: (row) => <span className="text-[var(--text-secondary)]">{row.baseUnit}</span>,
    },
    {
      key: 'status',
      header: 'Stock status',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StockConfidenceIndicator confidence={row.status.confidence} />
          <StockQuantityIndicator state={row.status.quantityState} />
        </div>
      ),
    },
    {
      key: 'updated',
      header: 'Last updated',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {formatRelativeDate(row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      hideOnMobile: true,
      render: (row) => (
        <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => navigate(buildInventoryDetailRoute(row.id))}
          >
            View
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(buildInventoryEditRoute(row.id))}
          >
            Edit
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${merchantProducts.length} product(s) tracked in ${activeMerchant.name}`}
        actions={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-[18px] w-[18px]" />}
            onClick={() => navigate(ROUTES.INVENTORY_NEW)}
          >
            Add product
          </Button>
        }
      />

      {/* Toolbar */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-12">
        <div className="md:col-span-5">
          <label htmlFor="inv-search" className="sr-only">
            Search products by name, alias, or SKU
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-tertiary)]"
              aria-hidden="true"
            />
            <input
              id="inv-search"
              type="search"
              placeholder="Search by name, alias, or SKU"
              value={inventoryFilterState.search}
              onChange={(e) => updateFilter({ search: e.target.value })}
              className="min-h-[44px] md:min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] pr-3 pl-9 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
            />
          </div>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="inv-cat" className="sr-only">
            Filter by category
          </label>
          <select
            id="inv-cat"
            value={inventoryFilterState.category}
            onChange={(e) => updateFilter({ category: e.target.value })}
            className="min-h-[44px] md:min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="inv-status" className="sr-only">
            Filter by stock status
          </label>
          <select
            id="inv-status"
            value={inventoryFilterState.status}
            onChange={(e) => updateFilter({ status: e.target.value })}
            className="min-h-[44px] md:min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            <option value="all">All statuses</option>
            <option value="Verified">Verified</option>
            <option value="Estimated">Estimated</option>
            <option value="Unknown">Unknown</option>
            <option value="Low stock">Low stock</option>
            <option value="Out of stock">Out of stock</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="inv-sort" className="sr-only">
            Sort products
          </label>
          <select
            id="inv-sort"
            value={inventoryFilterState.sort}
            onChange={(e) => updateFilter({ sort: e.target.value })}
            className="min-h-[44px] md:min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            <option value="name_asc">Name (A–Z)</option>
            <option value="qty_asc">Quantity (low–high)</option>
            <option value="qty_desc">Quantity (high–low)</option>
            <option value="updated_desc">Recently updated</option>
          </select>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={paginatedProducts}
        rowKey={(row) => row.id}
        onRowClick={(row) => navigate(buildInventoryDetailRoute(row.id))}
        emptyTitle="No matching products"
        emptyDescription={
          merchantProducts.length === 0
            ? 'Add your first product to start tracking inventory and sales.'
            : 'Try clearing or adjusting your search and status filters.'
        }
        emptyActionLabel={merchantProducts.length === 0 ? 'Add product' : 'Clear filters'}
        onEmptyAction={
          merchantProducts.length === 0
            ? () => navigate(ROUTES.INVENTORY_NEW)
            : () =>
                updateFilter({
                  search: '',
                  category: 'all',
                  status: 'all',
                  sort: 'name_asc',
                })
        }
      />

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-[13px] text-[var(--text-secondary)]">
          <span className="tabular-nums">
            Page {page} of {totalPages} ({filteredProducts.length} items)
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
