import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, MessageSquarePlus, Minus, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { SearchInput } from '../../components/SearchInput';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { salesService } from '../../services/salesService';
import { setStoreState } from '../../services/dataStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { PaymentMethod, Product, Sale } from '../../types';

interface DraftLine {
  id: string;
  productId: string;
  quantity: number;
  unit: string;
  unitPrice: string;
}

export function RecordSalePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, draftQuickSaleItems } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedSale, setConfirmedSale] = useState<Sale | null>(null);

  // Hydrate preselected product or quick-entry draft
  useEffect(() => {
    const preselectId = (location.state as { preselectProductId?: string } | null)
      ?.preselectProductId;
    if (draftQuickSaleItems && draftQuickSaleItems.length > 0) {
      setLines(
        draftQuickSaleItems.map((item, idx) => {
          const prod = merchantProducts.find((p) => p.id === item.productId);
          return {
            id: `line_${Date.now()}_${idx}`,
            productId: item.productId,
            quantity: item.quantity,
            unit: item.unit,
            unitPrice:
              item.unitPrice !== undefined
                ? String(item.unitPrice)
                : prod?.defaultSellingPrice !== undefined
                ? String(prod.defaultSellingPrice)
                : '',
          };
        })
      );
      setStoreState((prev) => ({ ...prev, draftQuickSaleItems: null }));
    } else if (preselectId && lines.length === 0) {
      const prod = merchantProducts.find((p) => p.id === preselectId);
      if (prod) {
        setLines([
          {
            id: `line_${Date.now()}`,
            productId: prod.id,
            quantity: 1,
            unit: prod.baseUnit,
            unitPrice:
              prod.defaultSellingPrice !== undefined ? String(prod.defaultSellingPrice) : '',
          },
        ]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    merchantProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort();
  }, [merchantProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchantProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [merchantProducts, search, categoryFilter]);

  const favouriteProducts = useMemo(
    () => merchantProducts.filter((p) => p.isFavourite).slice(0, 5),
    [merchantProducts]
  );

  const addProductLine = (prod: Product) => {
    setError('');
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === prod.id && l.unit === prod.baseUnit);
      if (existing) {
        return prev.map((l) =>
          l.id === existing.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          productId: prod.id,
          quantity: 1,
          unit: prod.baseUnit,
          unitPrice:
            prod.defaultSellingPrice !== undefined ? String(prod.defaultSellingPrice) : '',
        },
      ];
    });
  };

  const computeLineTotal = (line: DraftLine): number | null => {
    if (line.unitPrice.trim() === '') return null;
    const price = Number(line.unitPrice);
    if (Number.isNaN(price)) return null;
    return price * line.quantity;
  };

  const saleTotal = useMemo(() => {
    let hasAny = false;
    let sum = 0;
    for (const l of lines) {
      const t = computeLineTotal(l);
      if (t !== null) {
        hasAny = true;
        sum += t;
      }
    }
    return hasAny ? sum : null;
  }, [lines]);

  const handleConfirmSale = async () => {
    setError('');
    if (lines.length === 0) {
      setError('Add at least one product before confirming the sale.');
      return;
    }

    const requirePrices = activeMerchant.preferences.requireUnitPricesOnSales;
    if (requirePrices && lines.some((l) => l.unitPrice.trim() === '')) {
      setError('Business settings require unit prices for all sale items.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await salesService.createSale({
        merchantId: activeMerchant.id,
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice.trim() !== '' ? Number(l.unitPrice) : undefined,
        })),
        paymentMethod,
        notes,
      });

      setConfirmedSale(created);
      showToast({
        variant: 'success',
        title: created.syncState === 'Pending sync' ? 'Sale saved offline' : 'Sale recorded',
        description: `${created.reference} confirmed.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record sale.');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedSale) {
    return (
      <div className="mx-auto max-w-lg py-4">
        <Card>
          <div className="flex flex-col items-center border-b border-[var(--border-subtle)] pb-5 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--success-bg)] text-[var(--success)]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
              Sale recorded
            </h1>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Reference: <span className="font-medium text-[var(--text-primary)]">{confirmedSale.reference}</span>
              {confirmedSale.syncState === 'Pending sync' && ' • Pending sync'}
            </p>
          </div>

          <div className="my-5 divide-y divide-[var(--border-subtle)] text-[13px]">
            {confirmedSale.items.map((item) => (
              <div key={item.id} className="flex justify-between gap-4 py-2.5">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{item.productName}</p>
                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {item.quantity} {item.unit}
                    {item.unitPrice !== undefined &&
                      ` × ${formatCurrency(item.unitPrice, activeMerchant.currency)}`}
                  </p>
                </div>
                <span className="font-medium text-[var(--text-primary)] tabular-nums">
                  {formatCurrency(item.lineTotal, activeMerchant.currency)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-[8px] bg-[var(--app-bg)] px-4 py-3 text-[14px]">
            <span className="font-medium text-[var(--text-secondary)]">
              Total ({confirmedSale.paymentMethod})
            </span>
            <span className="text-[16px] font-semibold text-[var(--text-primary)] tabular-nums">
              {formatCurrency(confirmedSale.totalAmount, activeMerchant.currency)}
            </span>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => {
                setConfirmedSale(null);
                setLines([]);
                setNotes('');
              }}
            >
              Record another sale
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => navigate(buildSaleDetailRoute(confirmedSale.id))}
            >
              View sale
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Record a sale"
        subtitle="Select items sold and confirm to update expected stock."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Record a sale' },
        ]}
        actions={
          <Button
            variant="secondary"
            leftIcon={<MessageSquarePlus className="h-[18px] w-[18px]" />}
            onClick={() => navigate(ROUTES.SALES_QUICK_ENTRY)}
          >
            Quick phrase / voice entry
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Left: Product Picker */}
        <div className="flex flex-col gap-4 min-[1200px]:col-span-7">
          <Card>
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-7">
                <SearchInput
                  id="sale-prod-search"
                  label="Search product"
                  placeholder="Search product name or alias"
                  value={search}
                  onChange={setSearch}
                />
              </div>
              <div className="sm:col-span-5">
                <label htmlFor="sale-cat-filter" className="sr-only">
                  Category filter
                </label>
                <select
                  id="sale-cat-filter"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="min-h-[44px] md:min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                >
                  <option value="all">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Frequent / Favourite shortcuts */}
            {favouriteProducts.length > 0 && !search && categoryFilter === 'all' && (
              <div className="mb-4">
                <p className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  Quick add
                </p>
                <div className="flex flex-wrap gap-2">
                  {favouriteProducts.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => addProductLine(prod)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--accent-pale)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>{prod.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Filtered list */}
            {filteredProducts.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
                No matching products in your catalogue.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] max-h-[420px] overflow-y-auto">
                {filteredProducts.map((prod) => (
                  <li key={prod.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {prod.name}
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {prod.expectedQuantity !== null
                          ? `${prod.expectedQuantity} ${prod.baseUnit} expected`
                          : 'Unknown stock'}{' '}
                        {prod.defaultSellingPrice !== undefined &&
                          `• ${formatCurrency(prod.defaultSellingPrice, activeMerchant.currency)}`}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => addProductLine(prod)}
                    >
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Right: Line items & Sale Summary */}
        <div className="flex flex-col gap-4 min-[1200px]:col-span-5">
          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Sale summary</h2>

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger)]"
              >
                {error}
              </div>
            )}

            {lines.length === 0 ? (
              <p className="my-6 rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-4 py-6 text-center text-[13px] text-[var(--text-secondary)]">
                Select products on the left or use quick phrase entry to build this sale.
              </p>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                {lines.map((line) => {
                  const prod = merchantProducts.find((p) => p.id === line.productId);
                  if (!prod) return null;
                  const unitOptions = [prod.baseUnit];
                  if (prod.packagingConversion?.confirmedByMerchant) {
                    unitOptions.push(prod.packagingConversion.unitName);
                  }
                  const lineTotal = computeLineTotal(line);

                  return (
                    <div
                      key={line.id}
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {prod.name}
                        </p>
                        <IconButton
                          label={`Remove ${prod.name}`}
                          variant="subtle"
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                        </IconButton>
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <label
                            htmlFor={`qty-${line.id}`}
                            className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
                          >
                            Qty
                          </label>
                          <div className="flex items-center overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${prod.name}`}
                              disabled={line.quantity <= 1}
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? { ...l, quantity: Math.max(1, l.quantity - 1) }
                                      : l
                                  )
                                )
                              }
                              className="flex h-[38px] w-9 shrink-0 items-center justify-center border-r border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <input
                              id={`qty-${line.id}`}
                              type="number"
                              min="1"
                              value={line.quantity}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : l
                                  )
                                )
                              }
                              className="h-[38px] w-full min-w-0 bg-transparent px-2 text-center text-[13px] font-medium tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${prod.name}`}
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id ? { ...l, quantity: l.quantity + 1 } : l
                                  )
                                )
                              }
                              className="flex h-[38px] w-9 shrink-0 items-center justify-center border-l border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="sm:col-span-3">
                          <label
                            htmlFor={`unit-${line.id}`}
                            className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
                          >
                            Unit
                          </label>
                          <select
                            id={`unit-${line.id}`}
                            value={line.unit}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id ? { ...l, unit: e.target.value } : l
                                )
                              )
                            }
                            className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]"
                          >
                            {unitOptions.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label
                            htmlFor={`price-${line.id}`}
                            className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
                          >
                            Unit price ({activeMerchant.currency})
                          </label>
                          <input
                            id={`price-${line.id}`}
                            type="number"
                            min="0"
                            placeholder="Optional"
                            value={line.unitPrice}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id ? { ...l, unitPrice: e.target.value } : l
                                )
                              )
                            }
                            className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                        <span>Line total</span>
                        <span className="font-medium text-[var(--text-primary)] tabular-nums">
                          {formatCurrency(lineTotal, activeMerchant.currency)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-4">
              <Select
                label="Payment method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                options={activeMerchant.preferences.defaultPaymentMethods.map((m) => ({
                  value: m,
                  label: m,
                }))}
              />

              <Textarea
                label="Notes (optional)"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />

              <div className="flex items-center justify-between rounded-[8px] bg-[var(--surface-muted)] px-4 py-3">
                <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Estimated sale total
                </span>
                <span className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {formatCurrency(saleTotal, activeMerchant.currency)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
                <span>Stock updates only after you confirm.</span>
                <Badge variant="neutral">{lines.length} item(s)</Badge>
              </div>

              <Button
                variant="primary"
                loading={submitting}
                disabled={lines.length === 0}
                onClick={handleConfirmSale}
                className="w-full"
              >
                Confirm sale
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
