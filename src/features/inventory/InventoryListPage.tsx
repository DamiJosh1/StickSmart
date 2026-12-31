import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { SearchInput } from '../../components/SearchInput';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { useAppStore } from '../../hooks/useAppStore';
import { t } from '../../i18n/language';
import { setStoreState } from '../../services/dataStore';
import {
  buildInventoryDetailRoute,
  buildInventoryEditRoute,
  ROUTES,
} from '../../routes/routes';
import { formatQuantity, formatRelativeDate } from '../../utils/formatters';
import { nairaToKobo } from '../../utils/money';
import { computeStockValuation, formatMaybeMaskedKobo } from '../../utils/stockValuation';
import type { Product } from '../../types';

const PAGE_SIZE = 10;

export function InventoryListPage() {
  const navigate = useNavigate();
  const {
    activeMerchant,
    products,
    inventoryFilterState,
    balancesHidden,
    language,
    user,
    can,
    workspaceDataLoaded,
    workspaceSyncError,
  } = useAppStore();
  const [page, setPage] = useState(1);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const stockValuation = useMemo(
    () => computeStockValuation(merchantProducts),
    [merchantProducts]
  );
  const canViewCost = user?.role !== 'Staff' || can('reports.view');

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
      header: t(language, 'inv.colProduct'),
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
      header: t(language, 'inv.colCategory'),
      render: (row) => (
        <span className="text-[var(--text-secondary)]">{row.category || 'Uncategorised'}</span>
      ),
    },
    {
      key: 'quantity',
      header: t(language, 'inv.colQuantity'),
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)] tabular-nums">
          {formatQuantity(row.expectedQuantity)}
        </span>
      ),
    },
    {
      key: 'unit',
      header: t(language, 'inv.colUnit'),
      render: (row) => <span className="text-[var(--text-secondary)]">{row.baseUnit}</span>,
    },
    ...(canViewCost
      ? [
          {
            key: 'shelfValue',
            header: 'Shelf value',
            align: 'right' as const,
            render: (row: Product) => {
              if (row.expectedQuantity === null) {
                return <span className="text-[12px] text-[var(--text-tertiary)]">—</span>;
              }
              if (row.currentCost === null || row.currentCost === undefined) {
                return <span className="text-[12px] text-[var(--text-tertiary)]">Set cost</span>;
              }
              return (
                <span className="font-medium text-[var(--text-primary)] tabular-nums">
                  {formatMaybeMaskedKobo(
                    nairaToKobo(row.expectedQuantity * row.currentCost),
                    activeMerchant.currency,
                    balancesHidden
                  )}
                </span>
              );
            },
          },
        ]
      : []),
    {
      key: 'status',
      header: t(language, 'inv.colStatus'),
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StockConfidenceIndicator confidence={row.status.confidence} />
          <StockQuantityIndicator state={row.status.quantityState} />
        </div>
      ),
    },
    {
      key: 'updated',
      header: t(language, 'inv.colUpdated'),
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {formatRelativeDate(row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t(language, 'inv.colActions'),
      align: 'right',
      hideOnMobile: true,
      render: (row) => (
        <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => navigate(buildInventoryDetailRoute(row.id))}
          >
            {t(language, 'inv.view')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(buildInventoryEditRoute(row.id))}
          >
            {t(language, 'inv.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t(language, 'inv.title')}
        subtitle={`${merchantProducts.length} product(s) tracked in ${activeMerchant.name}`}
        actions={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-[18px] w-[18px]" />}
            onClick={() => navigate(ROUTES.INVENTORY_NEW)}
          >
            {t(language, 'inv.addProduct')}
          </Button>
        }
      />

      {merchantProducts.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              {t(language, 'inv.sellValueCard')}
            </p>
            <p className="mt-1 text-[20px] leading-[26px] font-semibold tabular-nums text-[var(--accent)]">
              {formatMaybeMaskedKobo(
                stockValuation.retailValueKobo,
                activeMerchant.currency,
                balancesHidden,
                { incompleteLabel: t(language, 'topbar.priceNotSet') }
              )}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
              {t(language, 'inv.sellValueSub')}
            </p>
          </div>

          {canViewCost && (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                {t(language, 'inv.costValueCard')}
              </p>
              <p className="mt-1 text-[20px] leading-[26px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(
                  stockValuation.costValueKobo,
                  activeMerchant.currency,
                  balancesHidden,
                  { incompleteLabel: t(language, 'topbar.costNotSet') }
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                {stockValuation.missingCostCount > 0
                  ? `${stockValuation.missingCostCount} item(s) missing cost excluded`
                  : 'Based on purchase cost × qty on hand'}
              </p>
            </div>
          )}

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              {t(language, 'inv.countedUnitsCard')}
            </p>
            <p className="mt-1 text-[20px] leading-[26px] font-semibold tabular-nums text-[var(--text-primary)]">
              {stockValuation.totalUnitsOnHand.toLocaleString('en-NG')}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
              {stockValuation.unknownQuantityCount > 0
                ? `${stockValuation.countedProductCount} counted · ${stockValuation.unknownQuantityCount} uncounted (Unknown)`
                : `Across ${stockValuation.countedProductCount} counted product(s)`}
            </p>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-12">
        <div className="md:col-span-5">
          <SearchInput
            id="inv-search"
            label={t(language, 'inv.searchPlaceholder')}
            placeholder={t(language, 'inv.searchPlaceholder')}
            value={inventoryFilterState.search}
            onChange={(val) => updateFilter({ search: val })}
          />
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
            <option value="all">{t(language, 'inv.allCategories')}</option>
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
            <option value="all">{t(language, 'inv.allStatuses')}</option>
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
        emptyTitle={
          !workspaceDataLoaded && merchantProducts.length === 0
            ? 'Loading your saved products…'
            : workspaceSyncError && merchantProducts.length === 0
            ? 'Could not load saved products'
            : 'No matching products'
        }
        emptyDescription={
          !workspaceDataLoaded && merchantProducts.length === 0
            ? 'Fetching your latest inventory from the cloud. This only takes a moment.'
            : workspaceSyncError && merchantProducts.length === 0
            ? 'Your products are safe and were not deleted. Tap Retry in the banner above to reload.'
            : merchantProducts.length === 0
            ? 'Add your first product to start tracking inventory and sales.'
            : 'Try clearing or adjusting your search and status filters.'
        }
        emptyActionLabel={
          !workspaceDataLoaded && merchantProducts.length === 0
            ? undefined
            : merchantProducts.length === 0
            ? 'Add product'
            : 'Clear filters'
        }
        onEmptyAction={
          !workspaceDataLoaded && merchantProducts.length === 0
            ? undefined
            : merchantProducts.length === 0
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
