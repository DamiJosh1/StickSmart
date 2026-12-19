import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  MessageSquarePlus,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { IconButton } from '../../components/IconButton';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { SearchInput } from '../../components/SearchInput';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { useAppStore } from '../../hooks/useAppStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import { setStoreState } from '../../services/dataStore';
import { resolveUnitMultiplier, salesService } from '../../services/salesService';
import type { PaymentMethod, Product, Sale } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { formatKobo, nairaToKobo, toBusinessDate } from '../../utils/money';

interface DraftLine {
  id: string;
  productId: string;
  quantity: number;
  quantityInput?: string;
  unit: string;
  unitPrice: string;
  discountAmount: string;
  isEstimatedQuantity?: boolean;
}

const DRAFT_STORAGE_KEY = 'sticksmart_sale_draft_v1';

export function RecordSalePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, sales, draftQuickSaleItems } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [orderDiscount, setOrderDiscount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [customerLabel, setCustomerLabel] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [sellAnyway, setSellAnyway] = useState(false);
  const [belowCostAck, setBelowCostAck] = useState(false);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedSale, setConfirmedSale] = useState<Sale | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => `sale_key_${Date.now()}`);
  const [nearDuplicateSale, setNearDuplicateSale] = useState<Sale | null>(null);
  const [hasSavedDraftPrompt, setHasSavedDraftPrompt] = useState(false);

  const isLateEntry = Boolean(
    (location.state as { isLateEntry?: boolean } | null)?.isLateEntry
  );
  const lateBusinessDate = (location.state as { businessDate?: string } | null)?.businessDate;

  // Hydrate preselected product, quick-entry draft, or recovered draft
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
            discountAmount: '',
            isEstimatedQuantity: item.isEstimated,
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
            discountAmount: '',
          },
        ]);
      }
    } else {
      try {
        const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { lines: DraftLine[]; notes?: string };
          if (parsed.lines && parsed.lines.length > 0) {
            setHasSavedDraftPrompt(true);
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save unsaved lines in sessionStorage for resilience against accidental refresh
  useEffect(() => {
    try {
      if (confirmedSale || lines.length === 0) {
        if (confirmedSale) window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ lines, notes, paymentMethod, customerLabel })
      );
    } catch {
      // Ignore storage errors
    }
  }, [lines, notes, paymentMethod, customerLabel, confirmedSale]);

  const restoreDraft = () => {
    try {
      const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          lines: DraftLine[];
          notes?: string;
          paymentMethod?: PaymentMethod;
          customerLabel?: string;
        };
        if (parsed.lines) setLines(parsed.lines);
        if (parsed.notes) setNotes(parsed.notes);
        if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
        if (parsed.customerLabel) setCustomerLabel(parsed.customerLabel);
      }
    } catch {
      // Ignore
    }
    setHasSavedDraftPrompt(false);
  };

  const categories = useMemo(() => {
    const set = new Set<string>();
    merchantProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort();
  }, [merchantProducts]);

  const recentProductIds = useMemo(() => {
    const ids: string[] = [];
    for (const s of sales) {
      if (s.merchantId !== activeMerchant.id) continue;
      for (const it of s.items) {
        if (!ids.includes(it.productId)) ids.push(it.productId);
        if (ids.length >= 6) return ids;
      }
    }
    return ids;
  }, [sales, activeMerchant.id]);

  const quickChipProducts = useMemo(() => {
    const favs = merchantProducts.filter((p) => p.isFavourite);
    const recents = recentProductIds
      .map((id) => merchantProducts.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p));
    const map = new Map<string, Product>();
    [...recents, ...favs].forEach((p) => map.set(p.id, p));
    return Array.from(map.values()).slice(0, 7);
  }, [merchantProducts, recentProductIds]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchantProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.barcode?.toLowerCase().includes(q) ?? false) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [merchantProducts, search, categoryFilter]);

  const addProductLine = (prod: Product) => {
    setError('');
    setHasSavedDraftPrompt(false);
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
          discountAmount: '',
        },
      ];
    });
  };

  const computeLineTotal = (line: DraftLine): number | null => {
    if (line.unitPrice.trim() === '') return null;
    const price = Number(line.unitPrice);
    if (Number.isNaN(price)) return null;
    const disc = Number(line.discountAmount) || 0;
    return Math.max(0, price * line.quantity - disc);
  };

  const linesSubtotal = useMemo(() => {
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

  const saleTotal = useMemo(() => {
    if (linesSubtotal === null) return null;
    const od = Number(orderDiscount) || 0;
    return Math.max(0, linesSubtotal - od);
  }, [linesSubtotal, orderDiscount]);

  const warnings = useMemo(() => {
    const overStockItems: string[] = [];
    const belowCostItems: string[] = [];
    const missingCostItems: string[] = [];

    for (const l of lines) {
      const prod = merchantProducts.find((p) => p.id === l.productId);
      if (!prod) continue;
      const mult = resolveUnitMultiplier(prod, l.unit);
      const baseQty = l.quantity * mult;

      if (prod.expectedQuantity !== null && baseQty > prod.expectedQuantity) {
        overStockItems.push(
          `${prod.name} (selling ${baseQty} ${prod.baseUnit}, expected ${prod.expectedQuantity})`
        );
      }
      if (prod.currentCost == null) {
        missingCostItems.push(prod.name);
      } else if (l.unitPrice.trim() !== '') {
        const unitSell = Number(l.unitPrice);
        if (!Number.isNaN(unitSell) && unitSell < prod.currentCost * mult) {
          belowCostItems.push(
            `${prod.name}: selling ₦${unitSell.toLocaleString()} below cost ₦${(
              prod.currentCost * mult
            ).toLocaleString()}`
          );
        }
      }
    }

    return { overStockItems, belowCostItems, missingCostItems };
  }, [lines, merchantProducts]);

  const executeConfirmSale = async (bypassNearDup = false) => {
    if (submitting) return;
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

    if (
      warnings.overStockItems.length > 0 &&
      !activeMerchant.preferences.allowNegativeStock &&
      !sellAnyway
    ) {
      setError(
        `Sold quantity exceeds expected stock (${warnings.overStockItems[0]}). Tick "Sell anyway" to proceed if goods are physically on the shelf.`
      );
      return;
    }

    if (warnings.belowCostItems.length > 0 && !belowCostAck) {
      setError(
        `One or more items are priced below purchase cost (${warnings.belowCostItems[0]}). Tick acknowledgement below or adjust the price.`
      );
      return;
    }

    if (paymentMethod === 'Credit / unpaid' && !customerLabel.trim()) {
      setError('Please enter a customer name or phone for credit / unpaid sales.');
      return;
    }

    const itemInputs = lines.map((l) => ({
      productId: l.productId,
      quantity: l.quantity,
      unit: l.unit,
      unitPrice: l.unitPrice.trim() !== '' ? Number(l.unitPrice) : undefined,
      discountAmount: l.discountAmount ? Number(l.discountAmount) : undefined,
      isEstimatedQuantity: l.isEstimatedQuantity,
      belowCostAcknowledged: belowCostAck,
      soldBeyondExpected: sellAnyway,
    }));

    if (!bypassNearDup && saleTotal !== null) {
      const recentDup = salesService.findNearIdenticalRecentSale(
        activeMerchant.id,
        itemInputs,
        saleTotal
      );
      if (recentDup) {
        setNearDuplicateSale(recentDup);
        return;
      }
    }

    setSubmitting(true);
    try {
      const paidAmt =
        paymentMethod === 'Credit / unpaid'
          ? paidAmountInput.trim() !== ''
            ? Number(paidAmountInput)
            : 0
          : paidAmountInput.trim() !== ''
          ? Number(paidAmountInput)
          : undefined;

      const created = await salesService.createSale({
        merchantId: activeMerchant.id,
        items: itemInputs,
        paymentMethod,
        orderDiscountAmount: Number(orderDiscount) || 0,
        paidAmount: paidAmt,
        customerLabel: customerLabel.trim() || undefined,
        dueDate: dueDate || undefined,
        businessDate:
          lateBusinessDate || toBusinessDate(new Date(), activeMerchant.timezone || 'Africa/Lagos'),
        entryType: isLateEntry ? 'Late entry' : 'Live',
        notes,
        sellAnyway,
        idempotencyKey,
      });

      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      setNearDuplicateSale(null);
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
              Reference:{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {confirmedSale.reference}
              </span>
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

          {confirmedSale.paidAmount !== undefined &&
            confirmedSale.totalAmount !== null &&
            confirmedSale.paidAmount < confirmedSale.totalAmount && (
              <div className="mt-3 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                Paid: {formatKobo(nairaToKobo(confirmedSale.paidAmount), activeMerchant.currency)} •
                Remaining balance:{' '}
                {formatKobo(
                  nairaToKobo(confirmedSale.totalAmount - confirmedSale.paidAmount),
                  activeMerchant.currency
                )}{' '}
                ({confirmedSale.customerLabel})
              </div>
            )}

          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => {
                setConfirmedSale(null);
                setLines([]);
                setNotes('');
                setOrderDiscount('');
                setPaidAmountInput('');
                setCustomerLabel('');
                setSellAnyway(false);
                setBelowCostAck(false);
                setIdempotencyKey(`sale_key_${Date.now()}`);
              }}
            >
              Record another sale
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Printer className="h-4 w-4" />}
              onClick={() => window.print()}
            >
              Print receipt
            </Button>
            <Button
              variant="secondary"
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
        subtitle="Select items sold and confirm to update expected stock and daily takings."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Record a sale' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(ROUTES.SALES_CATCH_UP)}
            >
              Catch up missed sales
            </Button>
            <Button
              variant="secondary"
              leftIcon={<MessageSquarePlus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.SALES_QUICK_ENTRY)}
            >
              Quick phrase / voice entry
            </Button>
          </div>
        }
      />

      {hasSavedDraftPrompt && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-4 py-3 text-[13px]">
          <span className="text-[var(--text-primary)]">
            You have an unsaved sale draft from earlier in this session.
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={restoreDraft}>
              Restore draft
            </Button>
            <Button
              size="sm"
              variant="tertiary"
              onClick={() => {
                window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
                setHasSavedDraftPrompt(false);
              }}
            >
              Discard
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Left: Product Picker */}
        <div className="flex flex-col gap-4 min-[1200px]:col-span-7">
          <Card>
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-7">
                <SearchInput
                  id="sale-prod-search"
                  label="Search product"
                  placeholder="Search name, alias, SKU, or barcode"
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

            {/* Frequent / Recent shortcuts */}
            {quickChipProducts.length > 0 && !search && categoryFilter === 'all' && (
              <div className="mb-4">
                <p className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  Recent & fast-moving shortcuts
                </p>
                <div className="flex flex-wrap gap-2">
                  {quickChipProducts.map((prod) => (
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
              <ul className="divide-y divide-[var(--border-subtle)] max-h-[430px] overflow-y-auto">
                {filteredProducts.map((prod) => (
                  <li key={prod.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {prod.name}
                        </p>
                        {prod.currentCost == null && <Badge variant="warning">Cost unknown</Badge>}
                      </div>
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
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Sale summary</h2>
              {isLateEntry && <Badge variant="warning">Late entry</Badge>}
            </div>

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
                  prod.additionalUnits?.forEach((u) => {
                    if (u.confirmedByMerchant && !unitOptions.includes(u.unit)) {
                      unitOptions.push(u.unit);
                    }
                  });
                  const lineTotal = computeLineTotal(line);
                  const mult = resolveUnitMultiplier(prod, line.unit);
                  const defaultForUnit =
                    prod.defaultSellingPrice !== undefined
                      ? prod.defaultSellingPrice * mult
                      : undefined;
                  const priceChanged =
                    defaultForUnit !== undefined &&
                    line.unitPrice.trim() !== '' &&
                    Number(line.unitPrice) !== defaultForUnit;

                  return (
                    <div
                      key={line.id}
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                            {prod.name}
                          </p>
                          {priceChanged && <Badge variant="neutral">Price changed</Badge>}
                          {prod.currentCost == null && <Badge variant="warning">Cost unknown</Badge>}
                        </div>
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
                                      ? {
                                          ...l,
                                          quantity: Math.max(1, l.quantity - 1),
                                          quantityInput: undefined,
                                        }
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
                              inputMode="numeric"
                              value={line.quantityInput ?? String(line.quantity)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const parsed = Number(raw);
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? {
                                          ...l,
                                          quantityInput: raw,
                                          ...(raw.trim() !== '' &&
                                          !Number.isNaN(parsed) &&
                                          parsed >= 1
                                            ? { quantity: parsed }
                                            : {}),
                                        }
                                      : l
                                  )
                                );
                              }}
                              onBlur={() =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? {
                                          ...l,
                                          quantity: Math.max(
                                            1,
                                            Number(l.quantityInput ?? l.quantity) || 1
                                          ),
                                          quantityInput: undefined,
                                        }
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
                                    l.id === line.id
                                      ? {
                                          ...l,
                                          quantity: l.quantity + 1,
                                          quantityInput: undefined,
                                        }
                                      : l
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
                            onChange={(e) => {
                              const nextUnit = e.target.value;
                              const nextMult = resolveUnitMultiplier(prod, nextUnit);
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id
                                    ? {
                                        ...l,
                                        unit: nextUnit,
                                        unitPrice:
                                          prod.defaultSellingPrice !== undefined
                                            ? String(prod.defaultSellingPrice * nextMult)
                                            : l.unitPrice,
                                      }
                                    : l
                                )
                              );
                            }}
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

                      <div className="mt-2 flex items-center justify-between gap-3 text-[12px] text-[var(--text-secondary)]">
                        <div className="flex items-center gap-2">
                          <label htmlFor={`disc-${line.id}`}>Line discount:</label>
                          <input
                            id={`disc-${line.id}`}
                            type="number"
                            min="0"
                            placeholder="0"
                            value={line.discountAmount}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id ? { ...l, discountAmount: e.target.value } : l
                                )
                              )
                            }
                            className="w-20 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[12px] tabular-nums"
                          />
                        </div>
                        <span className="font-medium text-[var(--text-primary)] tabular-nums">
                          {formatCurrency(lineTotal, activeMerchant.currency)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Over-stock or Below-cost safety alerts */}
            {(warnings.overStockItems.length > 0 || warnings.belowCostItems.length > 0) && (
              <div className="mt-4 space-y-2.5">
                {warnings.overStockItems.length > 0 && (
                  <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3 text-[12px]">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          Exceeds expected stock: {warnings.overStockItems[0]}
                        </p>
                        {!activeMerchant.preferences.allowNegativeStock && (
                          <label className="mt-1.5 inline-flex items-center gap-2 font-medium text-[var(--text-primary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sellAnyway}
                              onChange={(e) => setSellAnyway(e.target.checked)}
                            />
                            Sell anyway (goods are physically available on shelf)
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {warnings.belowCostItems.length > 0 && (
                  <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3 text-[12px]">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          Below purchase cost: {warnings.belowCostItems[0]}
                        </p>
                        <label className="mt-1.5 inline-flex items-center gap-2 font-medium text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={belowCostAck}
                            onChange={(e) => setBelowCostAck(e.target.checked)}
                          />
                          Confirm intentional discounted / below-cost price
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-3.5 border-t border-[var(--border-subtle)] pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={`Order discount (${activeMerchant.currency})`}
                  type="number"
                  min="0"
                  placeholder="0"
                  value={orderDiscount}
                  onChange={(e) => setOrderDiscount(e.target.value)}
                />
                <Select
                  label="Payment method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  options={activeMerchant.preferences.defaultPaymentMethods.map((m) => ({
                    value: m,
                    label: m,
                  }))}
                />
              </div>

              {(paymentMethod === 'Credit / unpaid' || paidAmountInput !== '') && (
                <div className="grid grid-cols-1 gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 sm:grid-cols-3">
                  <Input
                    label="Paid now"
                    type="number"
                    min="0"
                    placeholder="0"
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                  />
                  <Input
                    label="Customer name / phone"
                    placeholder="e.g. Mrs. Balogun"
                    value={customerLabel}
                    onChange={(e) => setCustomerLabel(e.target.value)}
                    required={paymentMethod === 'Credit / unpaid'}
                  />
                  <Input
                    label="Promise / due date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              )}

              {paymentMethod !== 'Credit / unpaid' && paidAmountInput === '' && (
                <button
                  type="button"
                  onClick={() => setPaidAmountInput('0')}
                  className="self-start text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  + Record partial payment (balance owed later)
                </button>
              )}

              <Textarea
                label="Notes (optional)"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />

              <div className="flex items-center justify-between rounded-[8px] bg-[var(--surface-muted)] px-4 py-3">
                <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Total after discounts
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
                disabled={lines.length === 0 || submitting}
                onClick={() => void executeConfirmSale(false)}
                className="w-full"
              >
                Confirm sale
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(nearDuplicateSale)}
        onClose={() => setNearDuplicateSale(null)}
        onConfirm={() => void executeConfirmSale(true)}
        title="Possible duplicate sale"
        consequence={
          nearDuplicateSale
            ? `A very similar sale (${nearDuplicateSale.reference}) with the same items and total was recorded less than 30 seconds ago. Do you want to record this second sale too?`
            : ''
        }
        confirmLabel="Yes, record second sale"
      />
    </div>
  );
}
