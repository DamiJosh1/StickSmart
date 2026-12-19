import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Layers, Plus, Trash2 } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import { salesService } from '../../services/salesService';
import type { PaymentMethod, PeriodCovered, UnallocatedSaleRecord } from '../../types';
import { formatKobo, nairaToKobo, toBusinessDate } from '../../utils/money';

type CatchUpMethod = 'product_by_product' | 'voice_text' | 'approximate' | 'unallocated_total';

interface CatchUpRow {
  id: string;
  productId: string;
  quantity: number;
  quantityInput?: string;
  unit: string;
  unitPrice: string;
}

export function CatchUpSalesPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products, unallocatedSales } = useAppStore();

  const tz = activeMerchant.timezone || 'Africa/Lagos';
  const todayStr = toBusinessDate(new Date(), tz);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const openUnallocated = useMemo(
    () =>
      unallocatedSales.filter(
        (u) => u.merchantId === activeMerchant.id && !u.allocatedToSaleId
      ),
    [unallocatedSales, activeMerchant.id]
  );

  const [method, setMethod] = useState<CatchUpMethod>('product_by_product');
  const [businessDate, setBusinessDate] = useState(todayStr);
  const [periodCovered, setPeriodCovered] = useState<PeriodCovered>('Afternoon');
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<PaymentMethod, 'Credit / unpaid'>>('Cash');

  const [rows, setRows] = useState<CatchUpRow[]>(() =>
    merchantProducts[0]
      ? [
          {
            id: 'cu_1',
            productId: merchantProducts[0].id,
            quantity: 1,
            unit: merchantProducts[0].baseUnit,
            unitPrice: String(merchantProducts[0].defaultSellingPrice ?? ''),
          },
        ]
      : []
  );

  // Unallocated turnover state
  const [unallocatedAmount, setUnallocatedAmount] = useState('');
  const [unallocatedNote, setUnallocatedNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Guided allocation modal state
  const [allocatingRecord, setAllocatingRecord] = useState<UnallocatedSaleRecord | null>(null);
  const [allocRows, setAllocRows] = useState<CatchUpRow[]>([]);

  const estimatedTotal = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const p = Number(r.unitPrice);
        return sum + (Number.isNaN(p) ? 0 : p * r.quantity);
      }, 0),
    [rows]
  );

  const handleSaveProductCatchUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rows.length === 0) return;
    setSaving(true);
    try {
      const created = await salesService.createSale({
        merchantId: activeMerchant.id,
        items: rows.map((r) => ({
          productId: r.productId,
          quantity: r.quantity,
          unit: r.unit,
          unitPrice: r.unitPrice ? Number(r.unitPrice) : undefined,
          isEstimatedQuantity: method === 'approximate',
        })),
        paymentMethod,
        businessDate,
        entryType: 'Late entry',
        periodCovered,
        notes: `Caught up (${periodCovered})${method === 'approximate' ? ' — Estimated quantities' : ''}`,
        sellAnyway: true,
      });
      showToast({
        variant: 'success',
        title: 'Missed sales recorded',
        description: `${created.reference} saved as Late entry and deducted from expected stock.`,
      });
      navigate(buildSaleDetailRoute(created.id));
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to save catch-up sales',
        description: err instanceof Error ? err.message : 'Check item details.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUnallocated = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(unallocatedAmount);
    if (Number.isNaN(amt) || amt <= 0) return;
    setSaving(true);
    try {
      const rec = await salesService.createUnallocatedSale({
        merchantId: activeMerchant.id,
        amount: amt,
        paymentMethod,
        businessDate,
        periodCovered,
        notes: unallocatedNote,
      });
      setUnallocatedAmount('');
      setUnallocatedNote('');
      showToast({
        variant: 'success',
        title: 'Unallocated takings recorded',
        description: `${rec.reference} added to Sales revenue. Allocate products later when you count.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to record takings',
        description: err instanceof Error ? err.message : 'Check the amount and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openAllocateModal = (rec: UnallocatedSaleRecord) => {
    setAllocatingRecord(rec);
    setAllocRows(
      merchantProducts[0]
        ? [
            {
              id: 'al_1',
              productId: merchantProducts[0].id,
              quantity: 1,
              unit: merchantProducts[0].baseUnit,
              unitPrice: String(merchantProducts[0].defaultSellingPrice ?? ''),
            },
          ]
        : []
    );
  };

  const handleConfirmAllocation = async () => {
    if (!allocatingRecord || allocRows.length === 0) return;
    setSaving(true);
    try {
      const sale = await salesService.allocateUnallocatedTurnover(allocatingRecord.id, {
        merchantId: activeMerchant.id,
        items: allocRows.map((r) => ({
          productId: r.productId,
          quantity: r.quantity,
          unit: r.unit,
          unitPrice: r.unitPrice ? Number(r.unitPrice) : undefined,
          isEstimatedQuantity: true,
        })),
        paymentMethod: allocatingRecord.paymentMethod,
        businessDate: allocatingRecord.businessDate,
        periodCovered: allocatingRecord.periodCovered,
        notes: `Allocated from ${allocatingRecord.reference}`,
        sellAnyway: true,
      });
      setAllocatingRecord(null);
      showToast({
        variant: 'success',
        title: 'Turnover allocated to products',
        description: `Converted ${allocatingRecord.reference} into itemized sale ${sale.reference}.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to allocate turnover',
        description: err instanceof Error ? err.message : 'Check item details and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Catch up on sales"
        subtitle="Record missed sales after a busy rush without losing accurate dates or stock impact."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Catch up on sales' },
        ]}
      />

      {/* 4 Catch-up Methods */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            key: 'product_by_product' as const,
            title: '1. Product by product',
            desc: 'Pick exact missed products & quantities.',
          },
          {
            key: 'voice_text' as const,
            title: '2. Voice or text draft',
            desc: 'Type or dictate multiple items in one phrase.',
          },
          {
            key: 'approximate' as const,
            title: '3. Approximate count',
            desc: 'Mark estimated quantities honestly.',
          },
          {
            key: 'unallocated_total' as const,
            title: '4. Total takings only',
            desc: 'Record cash/transfer total now, break down later.',
          },
        ].map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => {
              if (opt.key === 'voice_text') {
                navigate(ROUTES.SALES_QUICK_ENTRY, { state: { isLateEntry: true, businessDate } });
                return;
              }
              setMethod(opt.key);
            }}
            className={`rounded-[10px] border p-4 text-left transition-colors cursor-pointer ${
              method === opt.key
                ? 'border-[var(--accent)] bg-[var(--accent-pale)]/40'
                : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
            }`}
          >
            <p className="text-[13px] font-semibold text-[var(--text-primary)]">{opt.title}</p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{opt.desc}</p>
          </button>
        ))}
      </div>

      {/* Shared Business Date & Period Covered */}
      <Card>
        <div className="mb-5 grid grid-cols-1 gap-4 border-b border-[var(--border-subtle)] pb-4 sm:grid-cols-3">
          <Input
            label="Business date covered"
            type="date"
            value={businessDate}
            onChange={(e) => setBusinessDate(e.target.value)}
          />
          <Select
            label="Period covered"
            value={periodCovered}
            onChange={(e) => setPeriodCovered(e.target.value as PeriodCovered)}
            options={[
              { value: 'Morning', label: 'Morning' },
              { value: 'Afternoon', label: 'Afternoon' },
              { value: 'Evening', label: 'Evening' },
              { value: 'Custom', label: 'Full / custom shift' },
            ]}
          />
          <Select
            label="Payment received by"
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'>)
            }
            options={[
              { value: 'Cash', label: 'Cash' },
              { value: 'Transfer', label: 'Transfer' },
              { value: 'POS', label: 'POS' },
              { value: 'Other', label: 'Other' },
            ]}
          />
        </div>

        {method === 'unallocated_total' ? (
          <form onSubmit={handleSaveUnallocated} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3.5 text-[12px]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
              <div>
                <p className="font-semibold text-[var(--text-primary)]">
                  No stock will be deducted yet
                </p>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  Recording an unallocated total updates Sales revenue and Money collected, and marks Gross Profit as Incomplete until you assign products or run a stocktake.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label={`Total missed takings (${activeMerchant.currency})`}
                type="number"
                min="1"
                value={unallocatedAmount}
                onChange={(e) => setUnallocatedAmount(e.target.value)}
                required
              />
              <Input
                label="Shift note (optional)"
                placeholder="e.g. Busy evening counter rush before power outage"
                value={unallocatedNote}
                onChange={(e) => setUnallocatedNote(e.target.value)}
              />
            </div>

            <Button type="submit" variant="primary" loading={saving}>
              Save unallocated turnover (Late entry)
            </Button>
          </form>
        ) : (
          <form onSubmit={handleSaveProductCatchUp} className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Items sold ({method === 'approximate' ? 'Estimated quantities' : 'Confirmed counts'})
                </h2>
                <Badge variant="warning">Tagged: Late entry</Badge>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  const first = merchantProducts[0];
                  if (!first) return;
                  setRows((prev) => [
                    ...prev,
                    {
                      id: `cu_${Date.now()}`,
                      productId: first.id,
                      quantity: 1,
                      unit: first.baseUnit,
                      unitPrice: String(first.defaultSellingPrice ?? ''),
                    },
                  ]);
                }}
              >
                Add product line
              </Button>
            </div>

            <div className="space-y-2.5">
              {rows.map((row) => {
                const prod = merchantProducts.find((p) => p.id === row.productId);
                return (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 items-end gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-5">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                        Product
                      </label>
                      <select
                        value={row.productId}
                        onChange={(e) => {
                          const selected = merchantProducts.find((p) => p.id === e.target.value);
                          setRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? {
                                    ...r,
                                    productId: e.target.value,
                                    unit: selected?.baseUnit ?? r.unit,
                                    unitPrice: String(selected?.defaultSellingPrice ?? ''),
                                  }
                                : r
                            )
                          );
                        }}
                        className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
                      >
                        {merchantProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        label={method === 'approximate' ? 'Approx qty' : 'Qty'}
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={row.quantityInput ?? String(row.quantity)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = Number(raw);
                          setRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? {
                                    ...r,
                                    quantityInput: raw,
                                    ...(raw.trim() !== '' && !Number.isNaN(parsed) && parsed >= 1
                                      ? { quantity: parsed }
                                      : {}),
                                  }
                                : r
                            )
                          );
                        }}
                        onBlur={() =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? {
                                    ...r,
                                    quantity: Math.max(1, Number(r.quantityInput ?? r.quantity) || 1),
                                    quantityInput: undefined,
                                  }
                                : r
                            )
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        label="Unit"
                        value={row.unit || prod?.baseUnit || 'pieces'}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        label="Unit price"
                        type="number"
                        min="0"
                        value={row.unitPrice}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, unitPrice: e.target.value } : r
                            )
                          )
                        }
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <Button
                        type="button"
                        variant="tertiary"
                        size="sm"
                        disabled={rows.length <= 1}
                        onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Review summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-[13px]">
              <div>
                <p className="font-medium text-[var(--text-primary)]">
                  Stock will decrease by {rows.length} product line(s) for {businessDate} ({periodCovered}).
                </p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Estimated value: {formatKobo(nairaToKobo(estimatedTotal), activeMerchant.currency)} ({paymentMethod})
                </p>
              </div>
              <Button type="submit" variant="primary" loading={saving}>
                Confirm catch-up sales
              </Button>
            </div>
          </form>
        )}
      </Card>

      {/* Open Unallocated Turnover Queue */}
      {openUnallocated.length > 0 && (
        <Card>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--warning)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Unallocated turnover awaiting product breakdown ({openUnallocated.length})
            </h2>
          </div>
          <ul className="mt-3 divide-y divide-[var(--border-subtle)] text-[13px]">
            {openUnallocated.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    {u.reference} — {formatKobo(nairaToKobo(u.amount), activeMerchant.currency)} ({u.paymentMethod})
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {u.businessDate} ({u.periodCovered}) {u.notes ? `• ${u.notes}` : ''}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => openAllocateModal(u)}>
                  Allocate to products
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Guided Allocation Modal */}
      <Modal
        open={Boolean(allocatingRecord)}
        onClose={() => setAllocatingRecord(null)}
        title={`Allocate ${allocatingRecord?.reference ?? ''} to products`}
        description={
          allocatingRecord
            ? `Unallocated amount: ${formatKobo(
                nairaToKobo(allocatingRecord.amount),
                activeMerchant.currency
              )} (${allocatingRecord.businessDate})`
            : ''
        }
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAllocatingRecord(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleConfirmAllocation}>
              Confirm product allocation
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {allocRows.map((r) => (
            <div key={r.id} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <select
                  value={r.productId}
                  onChange={(e) => {
                    const p = merchantProducts.find((item) => item.id === e.target.value);
                    setAllocRows((prev) =>
                      prev.map((row) =>
                        row.id === r.id
                          ? {
                              ...row,
                              productId: e.target.value,
                              unit: p?.baseUnit ?? row.unit,
                              unitPrice: String(p?.defaultSellingPrice ?? ''),
                            }
                          : row
                      )
                    );
                  }}
                  className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]"
                >
                  {merchantProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <Input
                  label="Qty"
                  type="number"
                  min="1"
                  inputMode="numeric"
                  value={r.quantityInput ?? String(r.quantity)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const parsed = Number(raw);
                    setAllocRows((prev) =>
                      prev.map((row) =>
                        row.id === r.id
                          ? {
                              ...row,
                              quantityInput: raw,
                              ...(raw.trim() !== '' && !Number.isNaN(parsed) && parsed >= 1
                                ? { quantity: parsed }
                                : {}),
                            }
                          : row
                      )
                    );
                  }}
                  onBlur={() =>
                    setAllocRows((prev) =>
                      prev.map((row) =>
                        row.id === r.id
                          ? {
                              ...row,
                              quantity: Math.max(1, Number(row.quantityInput ?? row.quantity) || 1),
                              quantityInput: undefined,
                            }
                          : row
                      )
                    )
                  }
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  label="Price"
                  type="number"
                  min="0"
                  value={r.unitPrice}
                  onChange={(e) =>
                    setAllocRows((prev) =>
                      prev.map((row) =>
                        row.id === r.id ? { ...row, unitPrice: e.target.value } : row
                      )
                    )
                  }
                />
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              const p = merchantProducts[0];
              if (!p) return;
              setAllocRows((prev) => [
                ...prev,
                {
                  id: `al_${Date.now()}`,
                  productId: p.id,
                  quantity: 1,
                  unit: p.baseUnit,
                  unitPrice: String(p.defaultSellingPrice ?? ''),
                },
              ]);
            }}
          >
            Add another product
          </Button>
          <p className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" />
            Stock will be updated for the selected products upon confirmation.
          </p>
        </div>
      </Modal>
    </div>
  );
}
