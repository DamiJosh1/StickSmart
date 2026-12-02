import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Package, ShoppingBag, Truck } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';
import { Modal } from './Modal';
import { SearchInput } from './SearchInput';
import { StockConfidenceIndicator, StockQuantityIndicator } from './StatusIndicator';
import { useAppStore } from '../hooks/useAppStore';
import { buildInventoryDetailRoute, ROUTES } from '../routes/routes';
import { formatCurrency, formatDateTime, formatQuantity } from '../utils/formatters';

export interface QuickStockLookupModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickStockLookupModal({ open, onClose }: QuickStockLookupModalProps) {
  const navigate = useNavigate();
  const { activeMerchant, products, movements, user, connectionStatus } = useAppStore();
  const [query, setQuery] = useState('');

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return merchantProducts.slice(0, 8);
    return merchantProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.barcode?.toLowerCase().includes(q) ?? false) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [merchantProducts, query]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick stock lookup"
      description={
        connectionStatus === 'Offline'
          ? 'Offline mode — showing cached local inventory on this device.'
          : 'Instant check of shelf stock, verification status, prices, and 1-tap actions.'
      }
      maxWidthClass="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close (Esc)
        </Button>
      }
    >
      <div className="space-y-4">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search product name, alias, SKU, or barcode..."
        />

        {matches.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
            No products found matching “{query}”.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
            {matches.map((p) => {
              const lastMov = movements.find((m) => m.productId === p.id);
              return (
                <li key={p.id} className="p-3.5 text-[13px]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(buildInventoryDetailRoute(p.id));
                        }}
                        className="text-left font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {p.name}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)] tabular-nums">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {p.status.confidence === 'Unknown'
                            ? 'Unknown quantity'
                            : formatQuantity(p.expectedQuantity, p.baseUnit)}
                        </span>
                        <span>•</span>
                        <span>
                          Sell:{' '}
                          {p.defaultSellingPrice !== undefined
                            ? formatCurrency(p.defaultSellingPrice, activeMerchant.currency)
                            : 'Not set'}
                        </span>
                        {user?.role !== 'Staff' && (
                          <>
                            <span>•</span>
                            <span>
                              Cost:{' '}
                              {p.currentCost != null
                                ? formatCurrency(p.currentCost, activeMerchant.currency)
                                : 'Unknown'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                        Last verified: {formatDateTime(p.status.lastVerifiedAt)}
                        {lastMov && ` • Last movement: ${lastMov.reason} (${lastMov.change > 0 ? `+${lastMov.change}` : lastMov.change})`}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <StockConfidenceIndicator confidence={p.status.confidence} />
                      {p.status.confidence !== 'Unknown' ? (
                        <StockQuantityIndicator state={p.status.quantityState} />
                      ) : (
                        <Badge variant="warning">Needs counting</Badge>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<ShoppingBag className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onClose();
                        navigate(ROUTES.SALES_NEW, { state: { preselectProductId: p.id } });
                      }}
                    >
                      Sell
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Truck className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onClose();
                        navigate(ROUTES.PURCHASES_NEW, { state: { preselectProductId: p.id } });
                      }}
                    >
                      Receive
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onClose();
                        navigate(ROUTES.STOCKTAKE_NEW, { state: { focusProductId: p.id } });
                      }}
                    >
                      Count
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      leftIcon={<AlertTriangle className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onClose();
                        navigate(ROUTES.STOCK_LOSSES, { state: { preselectProductId: p.id } });
                      }}
                    >
                      Loss
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      leftIcon={<Package className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onClose();
                        navigate(buildInventoryDetailRoute(p.id));
                      }}
                    >
                      Details
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
