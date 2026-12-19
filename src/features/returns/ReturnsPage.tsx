import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { returnsAndLossService } from '../../services/returnsAndLossService';
import { ROUTES } from '../../routes/routes';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type {
  RefundOutcome,
  ReturnStockCondition,
  SupplierReturnOutcome,
  SupplierReturnReason,
} from '../../types';

export function ReturnsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'supplier' ? 'supplier' : 'customer';
  const [tab, setTab] = useState<'customer' | 'supplier'>(initialTab);
  const { showToast } = useToast();

  const {
    activeMerchant,
    sales,
    refunds,
    suppliers,
    purchases,
    supplierReturns,
  } = useAppStore();

  const mId = activeMerchant.id;
  const merchantSales = useMemo(
    () =>
      sales.filter(
        (s) => s.merchantId === mId && s.recordStatus !== 'Cancelled' && s.items.length > 0
      ),
    [sales, mId]
  );

  const preselectedSaleId = searchParams.get('saleId') ?? merchantSales[0]?.id ?? '';
  const [saleId, setSaleId] = useState(preselectedSaleId);
  const selectedSale = merchantSales.find((s) => s.id === saleId) ?? merchantSales[0];
  const [custProductId, setCustProductId] = useState(selectedSale?.items[0]?.productId ?? '');
  const selectedSaleItem =
    selectedSale?.items.find((it) => it.productId === custProductId) ?? selectedSale?.items[0];
  const [custQty, setCustQty] = useState('1');
  const [refundOutcome, setRefundOutcome] = useState<RefundOutcome>('Cash refund');
  const [stockCondition, setStockCondition] = useState<ReturnStockCondition>('Resalable');
  const [refundAmount, setRefundAmount] = useState('');
  const [custReason, setCustReason] = useState('');
  const [confirmStockReturn, setConfirmStockReturn] = useState(true);
  const [confirmRefundPayout, setConfirmRefundPayout] = useState(true);
  const [submittingCust, setSubmittingCust] = useState(false);

  // Supplier return state
  const merchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === mId && !s.archived),
    [suppliers, mId]
  );
  const [supId, setSupId] = useState(merchantSuppliers[0]?.id ?? '');
  const supPurchases = useMemo(
    () =>
      purchases.filter(
        (p) =>
          p.merchantId === mId &&
          p.status !== 'Awaiting delivery' &&
          (!supId || p.supplierId === supId)
      ),
    [purchases, mId, supId]
  );
  const [purId, setPurId] = useState(supPurchases[0]?.id ?? '');
  const selectedPurchase = supPurchases.find((p) => p.id === purId) ?? supPurchases[0];
  const [supProdId, setSupProdId] = useState(selectedPurchase?.items[0]?.productId ?? '');
  const selectedPurItem =
    selectedPurchase?.items.find((it) => it.productId === supProdId) ?? selectedPurchase?.items[0];
  const [supQty, setSupQty] = useState('1');
  const [supReason, setSupReason] = useState<SupplierReturnReason>('Damaged');
  const [supOutcome, setSupOutcome] = useState<SupplierReturnOutcome>('Supplier credit');
  const [supExpectedAmount, setSupExpectedAmount] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [submittingSup, setSubmittingSup] = useState(false);

  const handleCustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSale || !selectedSaleItem) return;
    setSubmittingCust(true);
    try {
      const qtyNum = Number(custQty) || 0;
      const defaultAmt = (selectedSaleItem.unitPrice ?? 0) * qtyNum;
      await returnsAndLossService.recordCustomerReturn({
        merchantId: mId,
        saleId: selectedSale.id,
        productId: selectedSaleItem.productId,
        quantity: qtyNum,
        unit: selectedSaleItem.unit,
        refundAmount: refundAmount.trim() !== '' ? Number(refundAmount) : defaultAmt,
        outcome: refundOutcome,
        stockCondition,
        stockReturnConfirmed: confirmStockReturn,
        refundConfirmed: confirmRefundPayout,
        reason: custReason || `${stockCondition} return`,
      });
      showToast({
        variant: 'success',
        title: 'Customer return recorded',
        description:
          stockCondition === 'Resalable' && confirmStockReturn
            ? 'Refund logged and resalable items returned to sellable stock.'
            : stockCondition === 'Awaiting inspection'
            ? 'Refund logged and items placed in Quarantine inspection stock.'
            : 'Refund logged; damaged items did not return to sellable stock.',
      });
      setCustQty('1');
      setRefundAmount('');
      setCustReason('');
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to record return',
        description: err instanceof Error ? err.message : 'Check return quantity.',
      });
    } finally {
      setSubmittingCust(false);
    }
  };

  const handleSupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPurchase || !selectedPurItem || !selectedPurItem.productId) return;
    setSubmittingSup(true);
    try {
      const qtyNum = Number(supQty) || 0;
      const defaultAmt =
        selectedPurItem.costPerUnit !== undefined ? selectedPurItem.costPerUnit * qtyNum : null;
      await returnsAndLossService.recordSupplierReturn({
        merchantId: mId,
        purchaseId: selectedPurchase.id,
        productId: selectedPurItem.productId,
        quantity: qtyNum,
        unit: selectedPurItem.unit,
        reason: supReason,
        expectedOutcome: supOutcome,
        expectedAmount: supExpectedAmount.trim() !== '' ? Number(supExpectedAmount) : defaultAmt,
        notes: supNotes,
      });
      showToast({
        variant: 'success',
        title: 'Supplier return confirmed',
        description: 'Stock reduced via supplier_return movement; expected credit remains separate until received.',
      });
      setSupQty('1');
      setSupExpectedAmount('');
      setSupNotes('');
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to record supplier return',
        description: err instanceof Error ? err.message : 'Check returned quantity.',
      });
    } finally {
      setSubmittingSup(false);
    }
  };

  const merchantRefunds = refunds.filter((r) => r.merchantId === mId);
  const merchantSupReturns = supplierReturns.filter((r) => r.merchantId === mId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Returns & refunds"
        subtitle="Customer refunds and stock restocking are confirmed independently. Supplier expected credits never count as received money until settled."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Returns & refunds' },
        ]}
      />

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'customer' as const, label: 'Customer returns & refunds' },
          { id: 'supplier' as const, label: 'Supplier returns & credits' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSearchParams({ tab: t.id });
            }}
            className={`min-h-[44px] rounded-[8px] border px-4 py-2 text-[13px] font-medium cursor-pointer ${
              tab === t.id
                ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'customer' ? (
        <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
          <div className="min-[1200px]:col-span-5">
            <Card>
              <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
                Record customer return
              </h2>
              <form onSubmit={handleCustSubmit} className="space-y-3.5">
                <Select
                  label="Original sale"
                  value={selectedSale?.id ?? ''}
                  onChange={(e) => {
                    setSaleId(e.target.value);
                    const s = merchantSales.find((x) => x.id === e.target.value);
                    if (s?.items[0]) setCustProductId(s.items[0].productId);
                  }}
                  options={merchantSales.map((s) => ({
                    value: s.id,
                    label: `${s.reference} • ${formatCurrency(s.totalAmount, activeMerchant.currency)} (${s.customerLabel || s.paymentMethod})`,
                  }))}
                />

                {selectedSale && (
                  <Select
                    label="Returned product"
                    value={selectedSaleItem?.productId ?? ''}
                    onChange={(e) => setCustProductId(e.target.value)}
                    options={selectedSale.items.map((it) => ({
                      value: it.productId,
                      label: `${it.productName} (Sold: ${it.quantity} ${it.unit})`,
                    }))}
                  />
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label={`Quantity (${selectedSaleItem?.unit ?? 'units'})`}
                    type="number"
                    min="1"
                    max={selectedSaleItem?.quantity ?? undefined}
                    value={custQty}
                    onChange={(e) => setCustQty(e.target.value)}
                    required
                  />
                  <Input
                    label={`Refund amount (${activeMerchant.currency})`}
                    type="number"
                    min="0"
                    placeholder={
                      selectedSaleItem?.unitPrice !== undefined
                        ? String((selectedSaleItem.unitPrice ?? 0) * (Number(custQty) || 1))
                        : '0'
                    }
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                  />
                </div>

                <Select
                  label="Customer outcome (money)"
                  value={refundOutcome}
                  onChange={(e) => setRefundOutcome(e.target.value as RefundOutcome)}
                  options={[
                    { value: 'Cash refund', label: 'Cash refund (reduces cash till)' },
                    { value: 'Transfer refund', label: 'Transfer refund' },
                    { value: 'Store credit', label: 'Store credit balance' },
                    { value: 'Exchange', label: 'Exchange for another item' },
                  ]}
                />

                <Select
                  label="Stock condition (goods)"
                  value={stockCondition}
                  onChange={(e) => setStockCondition(e.target.value as ReturnStockCondition)}
                  options={[
                    { value: 'Resalable', label: 'Resalable — returns to sellable stock' },
                    { value: 'Awaiting inspection', label: 'Awaiting inspection — Quarantine stock' },
                    { value: 'Damaged', label: 'Damaged — does NOT return to sellable stock' },
                  ]}
                />

                <Input
                  label="Reason / note"
                  value={custReason}
                  onChange={(e) => setCustReason(e.target.value)}
                  placeholder="e.g. Wrong flavour purchased, seal intact"
                />

                <div className="space-y-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 text-[12px]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmRefundPayout}
                      onChange={(e) => setConfirmRefundPayout(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    Confirm financial refund / store credit payout
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmStockReturn}
                      onChange={(e) => setConfirmStockReturn(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    Confirm physical goods received back at counter
                  </label>
                </div>

                <Button type="submit" variant="primary" className="w-full" loading={submittingCust}>
                  Save customer return
                </Button>
              </form>
            </Card>
          </div>

          <div className="min-[1200px]:col-span-7">
            <Card padding="none">
              <div className="border-b border-[var(--border-subtle)] px-5 py-4">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Customer refund &amp; return history ({merchantRefunds.length})
                </h2>
              </div>
              {merchantRefunds.length === 0 ? (
                <p className="px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                  No customer returns recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {merchantRefunds.map((r) => (
                    <li key={r.id} className="px-5 py-3.5 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {r.reference} • {r.productName} ({r.quantity} {r.unit})
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatCurrency(r.refundAmount, activeMerchant.currency)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                        <Badge variant="neutral">{r.outcome}</Badge>
                        <Badge
                          variant={
                            r.stockCondition === 'Resalable'
                              ? 'success'
                              : r.stockCondition === 'Awaiting inspection'
                              ? 'warning'
                              : 'danger'
                          }
                        >
                          {r.stockCondition}
                        </Badge>
                        <span>
                          Linked to {r.saleReference} • {formatDateTime(r.recordedAt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
          <div className="min-[1200px]:col-span-5">
            <Card>
              <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
                Record return to supplier
              </h2>
              <form onSubmit={handleSupSubmit} className="space-y-3.5">
                <Select
                  label="Supplier"
                  value={supId}
                  onChange={(e) => {
                    const nextSupId = e.target.value;
                    setSupId(nextSupId);
                    const nextPur = purchases.find(
                      (p) =>
                        p.merchantId === mId &&
                        p.status !== 'Awaiting delivery' &&
                        (!nextSupId || p.supplierId === nextSupId)
                    );
                    setPurId(nextPur?.id ?? '');
                    const nextProdId = nextPur?.items.find((it) => it.productId && it.receivedQuantity > 0)?.productId ?? '';
                    setSupProdId(nextProdId);
                  }}
                  options={[
                    { value: '', label: 'All suppliers' },
                    ...merchantSuppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />

                <Select
                  label="Original confirmed purchase"
                  value={selectedPurchase?.id ?? ''}
                  onChange={(e) => {
                    setPurId(e.target.value);
                    const p = supPurchases.find((x) => x.id === e.target.value);
                    const nextProdId = p?.items.find((it) => it.productId && it.receivedQuantity > 0)?.productId ?? '';
                    setSupProdId(nextProdId);
                  }}
                  options={supPurchases.map((p) => ({
                    value: p.id,
                    label: `${p.reference} • ${p.purchaseDate}`,
                  }))}
                />

                {selectedPurchase && (
                  <Select
                    label="Received item to return"
                    value={selectedPurItem?.productId ?? ''}
                    onChange={(e) => setSupProdId(e.target.value)}
                    options={selectedPurchase.items
                      .filter((it) => it.productId && it.receivedQuantity > 0)
                      .map((it) => ({
                        value: it.productId!,
                        label: `${it.productName} (Received: ${it.receivedQuantity} ${it.unit})`,
                      }))}
                  />
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label={`Quantity (${selectedPurItem?.unit ?? 'units'})`}
                    type="number"
                    min="1"
                    max={selectedPurItem?.receivedQuantity ?? undefined}
                    value={supQty}
                    onChange={(e) => setSupQty(e.target.value)}
                    required
                  />
                  <Input
                    label={`Expected credit (${activeMerchant.currency})`}
                    type="number"
                    min="0"
                    placeholder={
                      selectedPurItem?.costPerUnit !== undefined
                        ? String(selectedPurItem.costPerUnit * (Number(supQty) || 1))
                        : 'Optional'
                    }
                    value={supExpectedAmount}
                    onChange={(e) => setSupExpectedAmount(e.target.value)}
                  />
                </div>

                <Select
                  label="Reason"
                  value={supReason}
                  onChange={(e) => setSupReason(e.target.value as SupplierReturnReason)}
                  options={[
                    { value: 'Damaged', label: 'Damaged' },
                    { value: 'Expired', label: 'Expired' },
                    { value: 'Wrong item', label: 'Wrong item' },
                    { value: 'Overstock agreed', label: 'Overstock agreed' },
                    { value: 'Other', label: 'Other' },
                  ]}
                />

                <Select
                  label="Expected outcome"
                  value={supOutcome}
                  onChange={(e) => setSupOutcome(e.target.value as SupplierReturnOutcome)}
                  options={[
                    { value: 'Supplier credit', label: 'Supplier credit' },
                    { value: 'Refund', label: 'Cash / transfer refund' },
                    { value: 'Replacement', label: 'Replacement goods' },
                  ]}
                />

                <Input
                  label="Notes (optional)"
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                />

                <Button type="submit" variant="primary" className="w-full" loading={submittingSup}>
                  Confirm goods left shop
                </Button>
              </form>
            </Card>
          </div>

          <div className="min-[1200px]:col-span-7">
            <Card padding="none">
              <div className="border-b border-[var(--border-subtle)] px-5 py-4">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Supplier returns &amp; credit status ({merchantSupReturns.length})
                </h2>
              </div>
              {merchantSupReturns.length === 0 ? (
                <p className="px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                  No supplier returns recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {merchantSupReturns.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]">
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {r.reference} • {r.supplierName}
                        </p>
                        <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                          {r.productName} ({r.quantity} {r.unit}) • {r.reason} • Expected:{' '}
                          {formatCurrency(r.expectedAmount, activeMerchant.currency)} • Received:{' '}
                          {formatCurrency(r.receivedAmount, activeMerchant.currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={r.creditStatus === 'Expected' ? 'warning' : 'success'}>
                          {r.creditStatus}
                        </Badge>
                        {r.creditStatus === 'Expected' && r.expectedAmount && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              returnsAndLossService.markSupplierCreditReceived(
                                r.id,
                                r.expectedAmount!
                              );
                              showToast({
                                variant: 'success',
                                title: 'Credit marked received',
                                description: 'Received credit updated separately from expected credit.',
                              });
                            }}
                          >
                            Mark received
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
