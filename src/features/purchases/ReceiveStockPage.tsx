import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { purchaseService } from '../../services/purchaseService';
import { setStoreState } from '../../services/dataStore';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';

interface DraftPurchaseLine {
  id: string;
  productId: string | null;
  createNewName: string;
  isCreatingNew: boolean;
  extractedDescription?: string;
  orderedQuantity: string;
  receivedQuantity: string;
  unit: string;
  costPerUnit: string;
  notes: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

export function ReceiveStockPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, suppliers, draftInvoicePurchase } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === activeMerchant.id),
    [suppliers, activeMerchant.id]
  );

  const [supplierId, setSupplierId] = useState<string>('');
  const [purchaseDate, setPurchaseDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [invoiceReference, setInvoiceReference] = useState('');
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);
  const [reviewStep, setReviewStep] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const preselectId = (location.state as { preselectProductId?: string } | null)
      ?.preselectProductId;

    if (draftInvoicePurchase) {
      const matchedSup = merchantSuppliers.find(
        (s) => s.name.toLowerCase() === draftInvoicePurchase.supplierName?.toLowerCase()
      );
      setSupplierId(matchedSup?.id ?? '');
      if (draftInvoicePurchase.invoiceDate) setPurchaseDate(draftInvoicePurchase.invoiceDate);
      if (draftInvoicePurchase.invoiceReference)
        setInvoiceReference(draftInvoicePurchase.invoiceReference);

      setLines(
        draftInvoicePurchase.items.map((item, idx) => ({
          id: `pl_${Date.now()}_${idx}`,
          productId: item.productId,
          createNewName: item.productId ? '' : item.extractedDescription,
          isCreatingNew: false,
          extractedDescription: item.extractedDescription,
          orderedQuantity: String(item.orderedQuantity),
          receivedQuantity: String(item.receivedQuantity),
          unit: item.unit,
          costPerUnit: item.costPerUnit !== undefined ? String(item.costPerUnit) : '',
          notes: '',
          matchConfidence: item.matchConfidence,
        }))
      );
      setStoreState((prev) => ({ ...prev, draftInvoicePurchase: null }));
    } else if (lines.length === 0) {
      const prod = preselectId
        ? merchantProducts.find((p) => p.id === preselectId)
        : merchantProducts[0];
      setLines([
        {
          id: `pl_${Date.now()}`,
          productId: prod?.id ?? null,
          createNewName: '',
          isCreatingNew: false,
          orderedQuantity: '1',
          receivedQuantity: '1',
          unit: prod?.baseUnit ?? 'pieces',
          costPerUnit: '',
          notes: '',
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addLine = () => {
    const firstProd = merchantProducts[0];
    setLines((prev) => [
      ...prev,
      {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        productId: firstProd?.id ?? null,
        createNewName: '',
        isCreatingNew: false,
        orderedQuantity: '1',
        receivedQuantity: '1',
        unit: firstProd?.baseUnit ?? 'pieces',
        costPerUnit: '',
        notes: '',
      },
    ]);
  };

  const totalCost = useMemo(() => {
    let hasCost = false;
    let sum = 0;
    for (const l of lines) {
      if (l.costPerUnit.trim() !== '') {
        const c = Number(l.costPerUnit);
        const r = Number(l.receivedQuantity) || 0;
        if (!Number.isNaN(c)) {
          hasCost = true;
          sum += c * r;
        }
      }
    }
    return hasCost ? sum : null;
  }, [lines]);

  const validateLines = () => {
    if (lines.length === 0) {
      setError('Add at least one received line item.');
      return false;
    }
    for (const line of lines) {
      if (!line.productId && (!line.isCreatingNew || !line.createNewName.trim())) {
        setError('Match every line item to an existing product or create a new product name.');
        return false;
      }
      const ordered = Number(line.orderedQuantity);
      const received = Number(line.receivedQuantity);
      if (Number.isNaN(ordered) || ordered < 0 || Number.isNaN(received) || received < 0) {
        setError('Ordered and received quantities must be zero or positive numbers.');
        return false;
      }
    }
    setError('');
    return true;
  };

  const handleConfirmReceipt = async () => {
    if (!validateLines()) return;
    setSubmitting(true);
    try {
      const created = await purchaseService.createPurchase({
        merchantId: activeMerchant.id,
        supplierId: supplierId || null,
        invoiceReference,
        purchaseDate,
        items: lines.map((l) => ({
          productId: l.isCreatingNew ? null : l.productId,
          newProductName: l.isCreatingNew ? l.createNewName : undefined,
          extractedDescription: l.extractedDescription,
          orderedQuantity: Number(l.orderedQuantity) || 0,
          receivedQuantity: Number(l.receivedQuantity) || 0,
          unit: l.unit,
          costPerUnit: l.costPerUnit.trim() !== '' ? Number(l.costPerUnit) : undefined,
          notes: l.notes,
          matchConfidence: l.matchConfidence,
        })),
      });

      showToast({
        variant: 'success',
        title:
          created.syncState === 'Pending sync' ? 'Receipt saved offline' : 'Stock receipt confirmed',
        description: `${created.reference} updated expected stock from confirmed received quantities.`,
      });
      navigate(buildPurchaseDetailRoute(created.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm receipt.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Receive stock"
        subtitle="Only confirmed received quantities are added to inventory."
        breadcrumbs={[
          { label: 'Purchases', to: ROUTES.PURCHASES },
          { label: 'Receive stock' },
        ]}
      />

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      {!reviewStep ? (
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
              Receipt details
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Select
                label="Supplier (optional)"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                options={[
                  { value: '', label: 'Open market / unspecified' },
                  ...merchantSuppliers.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
              <Input
                label="Receipt date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
              />
              <Input
                label="Invoice reference (optional)"
                value={invoiceReference}
                onChange={(e) => setInvoiceReference(e.target.value)}
              />
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Line items received
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Keep ordered quantity and received quantity separate when a delivery is partial.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={addLine}
              >
                Add line
              </Button>
            </div>

            <div className="flex flex-col gap-4">
              {lines.map((line) => {
                const selectedProd = merchantProducts.find((p) => p.id === line.productId);
                const unitOptions = selectedProd
                  ? [
                      selectedProd.baseUnit,
                      ...(selectedProd.packagingConversion?.confirmedByMerchant
                        ? [selectedProd.packagingConversion.unitName]
                        : []),
                    ]
                  : ['pieces', 'packs', 'cartons', 'bottles', 'kg'];

                return (
                  <div
                    key={line.id}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {line.extractedDescription && (
                          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Invoice item: {line.extractedDescription}
                          </span>
                        )}
                        {line.matchConfidence && (
                          <Badge
                            variant={
                              line.matchConfidence === 'High'
                                ? 'success'
                                : line.matchConfidence === 'Medium'
                                ? 'warning'
                                : 'danger'
                            }
                          >
                            {line.matchConfidence === 'Unmatched'
                              ? 'Unmatched — map or create product'
                              : `${line.matchConfidence} match`}
                          </Badge>
                        )}
                      </div>

                      {lines.length > 1 && (
                        <IconButton
                          label="Remove receipt line"
                          variant="subtle"
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                        </IconButton>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-5">
                        {!line.isCreatingNew ? (
                          <div className="flex flex-col gap-1.5">
                            <Select
                              label="Stick Smart product"
                              value={line.productId ?? ''}
                              onChange={(e) => {
                                if (e.target.value === '__create__') {
                                  setLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, isCreatingNew: true, productId: null }
                                        : item
                                    )
                                  );
                                  return;
                                }
                                const prod = merchantProducts.find((p) => p.id === e.target.value);
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id
                                      ? {
                                          ...item,
                                          productId: e.target.value || null,
                                          unit: prod?.baseUnit ?? item.unit,
                                          matchConfidence: e.target.value ? 'High' : item.matchConfidence,
                                        }
                                      : item
                                  )
                                );
                              }}
                              options={[
                                { value: '', label: 'Select product...' },
                                ...merchantProducts.map((p) => ({ value: p.id, label: p.name })),
                                { value: '__create__', label: '+ Create new product' },
                              ]}
                            />
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <Input
                              label="New product name"
                              value={line.createNewName}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id
                                      ? { ...item, createNewName: e.target.value }
                                      : item
                                  )
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id ? { ...item, isCreatingNew: false } : item
                                  )
                                )
                              }
                              className="self-start text-[12px] text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              Match existing product instead
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-2">
                        <Input
                          label="Ordered qty"
                          type="number"
                          min="0"
                          value={line.orderedQuantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id
                                  ? { ...item, orderedQuantity: e.target.value }
                                  : item
                              )
                            )
                          }
                        />
                      </div>

                      <div className="md:col-span-2">
                        <Input
                          label="Received qty"
                          type="number"
                          min="0"
                          value={line.receivedQuantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id
                                  ? { ...item, receivedQuantity: e.target.value }
                                  : item
                              )
                            )
                          }
                        />
                      </div>

                      <div className="md:col-span-3">
                        <Select
                          label="Unit"
                          value={line.unit}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, unit: e.target.value } : item
                              )
                            )
                          }
                          options={unitOptions.map((u) => ({ value: u, label: u }))}
                        />
                      </div>

                      <div className="md:col-span-4">
                        <Input
                          label={`Cost per ${line.unit} (optional)`}
                          type="number"
                          min="0"
                          value={line.costPerUnit}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, costPerUnit: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>

                      <div className="md:col-span-8">
                        <Input
                          label="Notes (optional)"
                          value={line.notes}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, notes: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <Button variant="secondary" onClick={() => navigate(ROUTES.PURCHASES)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  if (validateLines()) setReviewStep(true);
                }}
              >
                Review receipt
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Review received stock before confirming
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Inventory will increase only by the confirmed received quantities below.
          </p>

          <dl className="mt-4 grid grid-cols-1 gap-3 rounded-[8px] bg-[var(--app-bg)] p-4 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-[var(--text-secondary)]">Supplier</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {merchantSuppliers.find((s) => s.id === supplierId)?.name ??
                  'Open market / unspecified'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Receipt date</dt>
              <dd className="font-medium text-[var(--text-primary)]">{purchaseDate}</dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Invoice reference</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {invoiceReference || 'None'}
              </dd>
            </div>
          </dl>

          <div className="mt-4 divide-y divide-[var(--border-subtle)]">
            {lines.map((line) => {
              const prodName = line.isCreatingNew
                ? `${line.createNewName} (New product)`
                : merchantProducts.find((p) => p.id === line.productId)?.name ?? 'Product';
              return (
                <div
                  key={line.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]"
                >
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">{prodName}</p>
                    <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                      Ordered: {line.orderedQuantity} {line.unit} • Receiving:{' '}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {line.receivedQuantity} {line.unit}
                      </span>
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {line.costPerUnit
                      ? formatCurrency(
                          Number(line.costPerUnit) * Number(line.receivedQuantity || 0),
                          activeMerchant.currency
                        )
                      : 'Cost not entered'}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-[8px] bg-[var(--surface-muted)] px-4 py-3 text-[14px]">
            <span className="font-medium text-[var(--text-secondary)]">Total recorded cost</span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {formatCurrency(totalCost, activeMerchant.currency)}
            </span>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button variant="secondary" onClick={() => setReviewStep(false)} disabled={submitting}>
              Back to edit
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleConfirmReceipt}>
              Confirm receipt
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
