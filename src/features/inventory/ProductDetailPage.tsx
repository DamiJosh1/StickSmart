import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ClipboardCheck,
  Edit3,
  Package,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { Select } from '../../components/Select';
import {
  StockConfidenceIndicator,
  StockQuantityIndicator,
} from '../../components/StatusIndicator';
import { Textarea } from '../../components/Textarea';
import { useAppStore } from '../../hooks/useAppStore';
import { buildInventoryEditRoute, ROUTES } from '../../routes/routes';
import { inventoryService } from '../../services/inventoryService';
import type { MovementReason } from '../../types';
import { formatCurrency, formatDateTime, formatQuantity } from '../../utils/formatters';

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { products, movements, activeMerchant, user } = useAppStore();

  const product = products.find((p) => p.id === productId);
  const productMovements = useMemo(
    () => movements.filter((m) => m.productId === productId),
    [movements, productId]
  );

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustType, setAdjustType] = useState<'add' | 'remove'>('remove');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState<MovementReason>('Manual adjustment');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustError, setAdjustError] = useState('');
  const [adjustLoading, setAdjustLoading] = useState(false);

  if (!product) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">Product not found</h1>
          <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
            This product record could not be located in {activeMerchant.name}.
          </p>
          <div className="mt-5">
            <Button variant="secondary" onClick={() => navigate(ROUTES.INVENTORY)}>
              Back to inventory
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjustError('');
    const num = Number(adjustQty);
    if (!num || num <= 0) {
      setAdjustError('Enter a quantity greater than zero.');
      return;
    }

    setAdjustLoading(true);
    try {
      await inventoryService.adjustStock({
        productId: product.id,
        change: adjustType === 'add' ? num : -num,
        reason: adjustReason,
        notes: adjustNotes,
      });
      showToast({
        variant: 'success',
        title: 'Stock adjustment recorded',
        description: `Created a new movement record for ${product.name}.`,
      });
      setAdjustOpen(false);
      setAdjustQty('1');
      setAdjustNotes('');
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Unable to adjust stock.');
    } finally {
      setAdjustLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={product.name}
        subtitle={product.category || 'Uncategorised'}
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: product.name },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StockConfidenceIndicator confidence={product.status.confidence} />
            <StockQuantityIndicator state={product.status.quantityState} />
            <Button
              variant="secondary"
              leftIcon={<Edit3 className="h-4 w-4" />}
              onClick={() => navigate(buildInventoryEditRoute(product.id))}
            >
              Edit product
            </Button>
          </div>
        }
      />

      {/* Alert Honesty Notice */}
      {product.status.confidence !== 'Verified' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-4 py-2.5 text-[12px]">
          <span className="text-[var(--text-primary)]">
            {product.status.confidence === 'Unknown'
              ? 'Count this product to enable reliable stock alerts — quantity is currently Unknown.'
              : 'Low-stock alerts on this product rely on an Estimated count until physically verified.'}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(ROUTES.STOCKTAKE_NEW, { state: { focusProductId: product.id } })}
          >
            Count product
          </Button>
        </div>
      )}

      {/* Action bar */}
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <Button
          variant="primary"
          size="sm"
          leftIcon={<ShoppingBag className="h-4 w-4" />}
          onClick={() => navigate(ROUTES.SALES_NEW, { state: { preselectProductId: product.id } })}
        >
          Record sale
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Truck className="h-4 w-4" />}
          onClick={() =>
            navigate(ROUTES.PURCHASES_NEW, { state: { preselectProductId: product.id } })
          }
        >
          Receive stock
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<AlertTriangle className="h-4 w-4" />}
          onClick={() =>
            navigate(ROUTES.STOCK_LOSSES, { state: { preselectProductId: product.id } })
          }
        >
          Record stock loss
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<SlidersHorizontal className="h-4 w-4" />}
          onClick={() => setAdjustOpen(true)}
        >
          Adjust stock
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<ClipboardCheck className="h-4 w-4" />}
          onClick={() =>
            navigate(ROUTES.STOCKTAKE_NEW, { state: { focusProductId: product.id } })
          }
        >
          Start count
        </Button>
      </div>

      {/* Summary Grid */}
      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card padding="sm">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Expected quantity ({product.baseUnit})
          </p>
          <p className="mt-1.5 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)] tabular-nums">
            {formatQuantity(product.expectedQuantity, product.baseUnit)}
          </p>
          {Boolean(product.quarantineQuantity && product.quarantineQuantity > 0) && (
            <p className="mt-1 text-[12px] font-medium text-[var(--warning)]">
              +{product.quarantineQuantity} {product.baseUnit} in quarantine (damaged / awaiting inspection)
            </p>
          )}
          <p className="mt-1 text-[12px] leading-[17px] text-[var(--text-secondary)]">
            {product.status.confidenceReason}
          </p>
        </Card>

        <Card padding="sm">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Confidence & verification
          </p>
          <div className="mt-2 flex items-center gap-2">
            <StockConfidenceIndicator confidence={product.status.confidence} />
          </div>
          <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
            Last verified: {formatDateTime(product.status.lastVerifiedAt)}
          </p>
        </Card>

        <Card padding="sm">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Price, cost & threshold
          </p>
          <p className="mt-1.5 text-[16px] leading-[24px] font-semibold text-[var(--text-primary)] tabular-nums">
            Sell:{' '}
            {product.defaultSellingPrice !== undefined
              ? `${formatCurrency(product.defaultSellingPrice, activeMerchant.currency)} / ${product.baseUnit}`
              : 'Not set'}
          </p>
          {user?.role !== 'Staff' && (
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)] tabular-nums">
              Cost:{' '}
              {product.currentCost != null
                ? `${formatCurrency(product.currentCost, activeMerchant.currency)} / ${product.baseUnit}`
                : 'Cost unknown'}
            </p>
          )}
          <p className="mt-1 text-[12px] text-[var(--text-secondary)] tabular-nums">
            Low-stock alert at {product.lowStockThreshold} {product.baseUnit}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        <div className="flex flex-col gap-6 min-[1200px]:col-span-5">
          <Card>
            <div className="mb-4 flex items-center gap-3">
              {product.photoUrl ? (
                <img
                  src={product.photoUrl}
                  alt={product.name}
                  className="h-12 w-12 rounded-[8px] border border-[var(--border)] object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-tertiary)]">
                  <Package className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Product details
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Identity, aliases, and optional barcode
                </p>
              </div>
            </div>

            <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">SKU</dt>
                <dd className="font-medium text-[var(--text-primary)]">{product.sku || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Barcode</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                  {product.barcode || 'Not set'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Aliases</dt>
                <dd className="text-right font-medium text-[var(--text-primary)]">
                  {product.aliases.length > 0 ? product.aliases.join(', ') : 'None'}
                </dd>
              </div>
            </dl>
          </Card>

          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Units & packaging
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Pack conversions are only applied after explicit merchant confirmation.
            </p>
            <div className="mt-4 space-y-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5 text-[13px]">
              <p className="text-[var(--text-primary)]">
                Base unit: <span className="font-semibold">{product.baseUnit}</span>
              </p>
              {product.packagingConversion?.confirmedByMerchant && (
                <p className="text-[var(--text-secondary)] tabular-nums">
                  1 {product.packagingConversion.unitName} ={' '}
                  {product.packagingConversion.quantityInBaseUnit} {product.baseUnit}
                </p>
              )}
              {product.additionalUnits?.map((au) => (
                <p key={au.id} className="text-[var(--text-secondary)] tabular-nums">
                  1 {au.unit} = {au.conversionToBase} {product.baseUnit}
                </p>
              ))}
              {!product.packagingConversion?.confirmedByMerchant &&
                (!product.additionalUnits || product.additionalUnits.length === 0) && (
                  <p className="text-[var(--text-secondary)]">
                    No bulk packaging conversion configured.
                  </p>
                )}
            </div>
          </Card>

          {user?.role !== 'Staff' && product.priceHistory && product.priceHistory.length > 0 && (
            <Card>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Price & cost history
              </h2>
              <ul className="mt-3 divide-y divide-[var(--border-subtle)] text-[12px]">
                {product.priceHistory.map((ph) => (
                  <li key={ph.id} className="py-2">
                    <p className="font-medium text-[var(--text-primary)] tabular-nums">
                      Sell: ₦{ph.newPrice.toLocaleString()}
                      {ph.newCost != null ? ` • Cost: ₦${ph.newCost.toLocaleString()}` : ''}
                    </p>
                    <p className="text-[var(--text-tertiary)]">
                      {formatDateTime(ph.effectiveAt)} • By {ph.changedBy}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        {/* Recent stock movements */}
        <div className="min-[1200px]:col-span-7">
          <Card padding="none">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Recent stock movements
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Append-only audit trail for {product.name}
                </p>
              </div>
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => navigate(ROUTES.STOCK_MOVEMENTS)}
              >
                Full audit log
              </Button>
            </div>

            {productMovements.length === 0 ? (
              <p className="px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                No recorded stock movements for this product yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {productMovements.map((mov) => (
                  <li
                    key={mov.id}
                    className="flex items-start justify-between gap-4 px-5 py-3.5 text-[13px]"
                  >
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {mov.reason} • {mov.reference}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                        {formatDateTime(mov.recordedAt)} • Recorded by {mov.recordedBy}
                      </p>
                      {mov.notes && (
                        <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                          {mov.notes}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant={mov.change >= 0 ? 'success' : 'neutral'}
                      className="shrink-0 tabular-nums"
                    >
                      {mov.change >= 0 ? `+${mov.change}` : mov.change} {mov.unit}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {/* Adjust stock modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title={`Adjust stock — ${product.name}`}
        description="Adjustments create a new movement record without altering past history."
      >
        <form onSubmit={handleAdjustSubmit} className="flex flex-col gap-4">
          {adjustError && (
            <div
              role="alert"
              className="rounded-[8px] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger)]"
            >
              {adjustError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Adjustment type"
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as 'add' | 'remove')}
              options={[
                { value: 'remove', label: 'Remove stock (-)' },
                { value: 'add', label: 'Add stock (+)' },
              ]}
            />
            <Input
              label={`Quantity (${product.baseUnit})`}
              type="number"
              min="1"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </div>

          <Select
            label="Reason"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value as MovementReason)}
            options={[
              { value: 'Manual adjustment', label: 'Manual adjustment' },
              { value: 'Damage', label: 'Damage' },
              { value: 'Loss', label: 'Loss' },
              { value: 'Return', label: 'Customer return' },
            ]}
          />

          <Textarea
            label="Notes (optional)"
            value={adjustNotes}
            onChange={(e) => setAdjustNotes(e.target.value)}
            helperText="Explain why this adjustment is being recorded."
          />

          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={adjustLoading}>
              Confirm adjustment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
