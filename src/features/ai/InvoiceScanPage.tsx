import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, AlertTriangle, FileText, Trash2, Upload, WifiOff, ZoomIn, ZoomOut } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Input } from '../../components/Input';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { assistantService } from '../../services/assistantService';
import { purchaseService } from '../../services/purchaseService';
import { setStoreState } from '../../services/dataStore';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { AIProposal, AIProposalItem } from '../../types';

export function InvoiceScanPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products, suppliers, connectionStatus, entitlement, isReadOnly, isDemoMode } =
    useAppStore();
  const aiBlocked = !isDemoMode && (isReadOnly || entitlement.aiLimitReached);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === activeMerchant.id && !s.archived),
    [suppliers, activeMerchant.id]
  );

  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [isPdf, setIsPdf] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [proposal, setProposal] = useState<AIProposal | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [statedInvoiceTotal, setStatedInvoiceTotal] = useState('');
  const [createNewIds, setCreateNewIds] = useState<Record<string, boolean>>({});
  const [savingAwaiting, setSavingAwaiting] = useState(false);
  const [error, setError] = useState('');

  const runScan = async (name: string, url: string | null, pdf: boolean) => {
    setError('');
    setFileName(name);
    setPreviewUrl(url);
    setIsPdf(pdf);
    setScanning(true);
    try {
      const res = await assistantService.scanInvoice(activeMerchant.id, name);
      setProposal(res);
      setSupplierName(res.extractedSupplier ?? '');
      setInvoiceDate(res.extractedInvoiceDate ?? new Date().toISOString().slice(0, 10));
      setInvoiceRef(res.extractedInvoiceRef ?? '');
      const computedSum = res.items.reduce(
        (s, it) => s + (it.unitPrice ?? 0) * (it.suggestedQuantity ?? 1),
        0
      );
      setStatedInvoiceTotal(computedSum > 0 ? String(computedSum) : '');
      setCreateNewIds({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan invoice.');
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) {
      setError('Supported invoice formats are PDF, JPG, and PNG.');
      return;
    }
    const url = file.type === 'application/pdf' ? null : URL.createObjectURL(file);
    runScan(file.name, url, file.type === 'application/pdf');
  };

  const updateLine = (id: string, updater: (item: AIProposalItem) => AIProposalItem) => {
    setProposal((prev) =>
      prev ? { ...prev, items: prev.items.map((it) => (it.id === id ? updater(it) : it)) } : null
    );
  };

  const removeLine = (id: string) => {
    setProposal((prev) =>
      prev ? { ...prev, items: prev.items.filter((it) => it.id !== id) } : null
    );
  };

  const unresolvedLines =
    proposal?.items.filter((it) => !it.matchedProductId && !createNewIds[it.id]) ?? [];

  const duplicateInvoiceWarning = useMemo(() => {
    if (!invoiceRef.trim()) return false;
    return purchaseService.hasDuplicateInvoiceReference(
      activeMerchant.id,
      supplierName,
      invoiceRef
    );
  }, [activeMerchant.id, supplierName, invoiceRef]);

  const linesCalculatedTotal = useMemo(() => {
    if (!proposal) return 0;
    return proposal.items.reduce(
      (sum, it) => sum + (it.unitPrice ?? 0) * (it.suggestedQuantity ?? 0),
      0
    );
  }, [proposal]);

  const totalMismatch =
    statedInvoiceTotal.trim() !== '' &&
    Math.abs(Number(statedInvoiceTotal) - linesCalculatedTotal) > 1;

  const handleSaveAwaitingDelivery = async () => {
    if (!proposal) return;
    setSavingAwaiting(true);
    try {
      const matchedSup = merchantSuppliers.find(
        (s) => s.name.toLowerCase() === supplierName.trim().toLowerCase()
      );
      const saved = await purchaseService.createPurchase({
        merchantId: activeMerchant.id,
        supplierId: matchedSup?.id ?? null,
        supplierName,
        invoiceReference: invoiceRef,
        purchaseDate: invoiceDate || new Date().toISOString().slice(0, 10),
        awaitingDelivery: true,
        items: proposal.items.map((it) => ({
          productId: createNewIds[it.id] ? null : it.matchedProductId,
          newProductName: createNewIds[it.id] ? it.extractedLabel : undefined,
          extractedDescription: it.extractedLabel,
          orderedQuantity: it.suggestedQuantity ?? 1,
          receivedQuantity: 0,
          unit: it.unit,
          costPerUnit: it.unitPrice,
          matchConfidence: createNewIds[it.id]
            ? 'Unmatched'
            : it.confidence === 'High'
            ? 'High'
            : 'Medium',
        })),
      });
      showToast({
        variant: 'info',
        title: 'Saved as awaiting delivery',
        description: `${saved.reference} recorded without adding stock until goods arrive.`,
      });
      navigate(buildPurchaseDetailRoute(saved.id));
    } finally {
      setSavingAwaiting(false);
    }
  };

  const handleConfirmDeliveryNow = () => {
    if (!proposal || unresolvedLines.length > 0) return;

    setStoreState((prev) => ({
      ...prev,
      draftInvoicePurchase: {
        supplierName,
        invoiceDate,
        invoiceReference: invoiceRef,
        items: proposal.items.map((it) => ({
          extractedDescription: it.extractedLabel,
          productId: createNewIds[it.id] ? null : it.matchedProductId,
          orderedQuantity: it.suggestedQuantity ?? 1,
          receivedQuantity: it.suggestedQuantity ?? 1,
          unit: it.unit,
          costPerUnit: it.unitPrice,
          matchConfidence: createNewIds[it.id]
            ? 'Unmatched'
            : it.confidence === 'High'
            ? 'High'
            : 'Medium',
        })),
      },
    }));
    navigate(ROUTES.PURCHASES_NEW);
  };

  return (
    <div>
      <PageHeader
        title="Supplier invoice scanning & review"
        subtitle="An uploaded invoice is never received stock. Review fields, save as awaiting delivery, or confirm goods received line by line."
        breadcrumbs={[
          { label: 'Purchases', to: ROUTES.PURCHASES },
          { label: 'Invoice scanning' },
        ]}
      />

      {connectionStatus === 'Offline' && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Invoice extraction is unavailable offline. You can still record received stock manually
            under Purchases.
          </span>
        </div>
      )}

      {aiBlocked && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. Sticksmartix invoice scanning is blocked until subscription is restored.'
              : `Monthly Sticksmartix scan allowance (${entitlement.limits.aiScansPerMonth}) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Upgrade plan
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Upload & Zoomable Preview */}
        <div className="min-[1200px]:col-span-4">
          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Invoice file
              </h2>
              <Badge variant="neutral">
                {entitlement.aiScansRemaining}/{entitlement.limits.aiScansPerMonth} Sticksmartix left
              </Badge>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Upload PDF, JPG, or PNG. Lifecycle: Uploaded → Reviewed → Awaiting delivery → Received.
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <label
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
                  connectionStatus === 'Offline' ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                }`}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload invoice</span>
                <input
                  type="file"
                  accept=".pdf,image/jpeg,image/png"
                  className="sr-only"
                  disabled={connectionStatus === 'Offline'}
                  onChange={handleFileChange}
                />
              </label>
            </div>

            {fileName && (
              <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {fileName}
                  </p>
                  {previewUrl && (
                    <button
                      type="button"
                      onClick={() => setZoomed((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                      <span>{zoomed ? 'Fit' : 'Zoom'}</span>
                    </button>
                  )}
                </div>
                {previewUrl ? (
                  <div className={zoomed ? 'max-h-96 overflow-auto' : ''}>
                    <img
                      src={previewUrl}
                      alt="Uploaded supplier invoice preview"
                      className={
                        zoomed
                          ? 'w-[160%] max-w-none rounded-[6px] bg-[var(--surface)]'
                          : 'max-h-64 w-full rounded-[6px] object-contain bg-[var(--surface)]'
                      }
                    />
                  </div>
                ) : (
                  <div className="flex h-36 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-4 text-center">
                    <FileText
                      className="mb-2 h-6 w-6 text-[var(--text-tertiary)]"
                      aria-hidden="true"
                    />
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      {isPdf ? 'PDF invoice loaded' : 'Invoice preview'}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                      Status: Invoice uploaded
                    </p>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* Extracted editable fields */}
        <div className="min-[1200px]:col-span-8">
          <Card>
            <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
              Extracted invoice details (all editable)
            </h2>

            {scanning ? (
              <p className="py-12 text-center text-[13px] text-[var(--text-secondary)]">
                Extracting supplier details and line items...
              </p>
            ) : !proposal ? (
              <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-12 text-center text-[13px] text-[var(--text-secondary)]">
                Upload an invoice file to review extracted fields.
              </p>
            ) : (
              <div>
                <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Input
                    label="Extracted supplier"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                  />
                  <Input
                    label="Invoice date"
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                  />
                  <Input
                    label="Invoice number"
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                  />
                  <Input
                    label={`Printed total (${activeMerchant.currency})`}
                    type="number"
                    min="0"
                    value={statedInvoiceTotal}
                    onChange={(e) => setStatedInvoiceTotal(e.target.value)}
                  />
                </div>

                {duplicateInvoiceWarning && (
                  <div className="mb-3 flex items-center gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[12px] text-[var(--warning)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Possible duplicate invoice number: <strong>{invoiceRef}</strong> already exists for this supplier. Verify before saving.
                    </span>
                  </div>
                )}

                {totalMismatch && (
                  <div className="mb-3 flex items-center gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[12px] text-[var(--warning)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Printed invoice total ({formatCurrency(Number(statedInvoiceTotal), activeMerchant.currency)}) differs from sum of lines ({formatCurrency(linesCalculatedTotal, activeMerchant.currency)}). Check line quantities or unit prices.
                    </span>
                  </div>
                )}

                {unresolvedLines.length > 0 && (
                  <div className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[13px] text-[var(--warning)]">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {unresolvedLines.length} unmatched item(s) must be mapped to a Sticksmartix
                      product, marked to create a new product, or skipped before confirming delivery.
                    </span>
                  </div>
                )}

                {/* Desktop editable table */}
                <div className="hidden md:block overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                        <th className="px-3 py-2.5 font-medium">Extracted item &amp; match</th>
                        <th className="px-3 py-2.5 font-medium w-20">Qty</th>
                        <th className="px-3 py-2.5 font-medium w-24">Unit</th>
                        <th className="px-3 py-2.5 font-medium w-28">Unit cost</th>
                        <th className="px-3 py-2.5 font-medium text-right w-28">Line total</th>
                        <th className="px-3 py-2.5 font-medium text-right w-14">Skip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {proposal.items.map((item) => {
                        const isUnmatched = !item.matchedProductId && !createNewIds[item.id];
                        const lineTotal = (item.unitPrice ?? 0) * (item.suggestedQuantity ?? 0);
                        return (
                          <tr
                            key={item.id}
                            className={isUnmatched ? 'bg-[var(--warning-bg)]/25' : 'bg-[var(--surface)]'}
                          >
                            <td className="px-3 py-3 align-top">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={
                                    isUnmatched
                                      ? 'warning'
                                      : item.confidence === 'High'
                                      ? 'success'
                                      : 'info'
                                  }
                                >
                                  {isUnmatched
                                    ? 'Unmatched'
                                    : createNewIds[item.id]
                                    ? 'New product'
                                    : `${item.confidence} match`}
                                </Badge>
                                {item.uncertaintyNote && (
                                  <span className="text-[11px] font-medium text-[var(--warning)]">
                                    Low confidence — {item.uncertaintyNote}
                                  </span>
                                )}
                              </div>
                              <input
                                aria-label="Extracted description"
                                value={item.extractedLabel}
                                onChange={(e) =>
                                  updateLine(item.id, (curr) => ({
                                    ...curr,
                                    extractedLabel: e.target.value,
                                  }))
                                }
                                className="mb-2 min-h-[36px] w-full rounded-[6px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[13px] font-medium text-[var(--text-primary)]"
                              />
                              <select
                                aria-label="Matched Sticksmartix product"
                                value={
                                  createNewIds[item.id] ? '__create__' : item.matchedProductId ?? ''
                                }
                                onChange={(e) => {
                                  if (e.target.value === '__create__') {
                                    setCreateNewIds((prev) => ({ ...prev, [item.id]: true }));
                                    updateLine(item.id, (curr) => ({
                                      ...curr,
                                      matchedProductId: null,
                                    }));
                                    return;
                                  }
                                  setCreateNewIds((prev) => ({ ...prev, [item.id]: false }));
                                  updateLine(item.id, (curr) => ({
                                    ...curr,
                                    matchedProductId: e.target.value || null,
                                    confidence: e.target.value ? 'High' : 'Uncertain',
                                  }));
                                }}
                                className="min-h-[36px] w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px]"
                              >
                                <option value="">Select Sticksmartix product to match...</option>
                                {merchantProducts.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.baseUnit})
                                  </option>
                                ))}
                                <option value="__create__">
                                  + Create new product “{item.extractedLabel}” on receipt
                                </option>
                              </select>
                            </td>
                            <td className="px-3 py-3 align-top">
                              <input
                                aria-label="Quantity"
                                type="number"
                                min="1"
                                value={item.suggestedQuantity ?? ''}
                                onChange={(e) =>
                                  updateLine(item.id, (curr) => ({
                                    ...curr,
                                    suggestedQuantity: e.target.value ? Number(e.target.value) : 1,
                                  }))
                                }
                                className="min-h-[36px] w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-3 align-top">
                              <input
                                aria-label="Unit"
                                value={item.unit}
                                onChange={(e) =>
                                  updateLine(item.id, (curr) => ({ ...curr, unit: e.target.value }))
                                }
                                className="min-h-[36px] w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]"
                              />
                            </td>
                            <td className="px-3 py-3 align-top">
                              <input
                                aria-label="Price"
                                type="number"
                                min="0"
                                value={item.unitPrice ?? ''}
                                onChange={(e) =>
                                  updateLine(item.id, (curr) => ({
                                    ...curr,
                                    unitPrice: e.target.value ? Number(e.target.value) : undefined,
                                  }))
                                }
                                className="min-h-[36px] w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-3 align-top text-right font-medium tabular-nums">
                              {item.unitPrice !== undefined
                                ? formatCurrency(lineTotal, activeMerchant.currency)
                                : '—'}
                            </td>
                            <td className="px-3 py-3 align-top text-right">
                              <IconButton
                                label="Remove / skip invoice line"
                                variant="subtle"
                                onClick={() => removeLine(item.id)}
                              >
                                <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                              </IconButton>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile stacked editable cards */}
                <div className="flex flex-col gap-3 md:hidden">
                  {proposal.items.map((item) => {
                    const isUnmatched = !item.matchedProductId && !createNewIds[item.id];
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[8px] border p-4 ${
                          isUnmatched
                            ? 'border-[var(--warning)] bg-[var(--warning-bg)]/30'
                            : 'border-[var(--border)] bg-[var(--app-bg)]'
                        }`}
                      >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <Badge variant={isUnmatched ? 'warning' : 'success'}>
                            {isUnmatched ? 'Unmatched' : `${item.confidence} match`}
                          </Badge>
                          <IconButton
                            label="Remove invoice line"
                            variant="subtle"
                            onClick={() => removeLine(item.id)}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                          </IconButton>
                        </div>

                        <div className="space-y-3">
                          <Input
                            label="Extracted description"
                            value={item.extractedLabel}
                            onChange={(e) =>
                              updateLine(item.id, (curr) => ({
                                ...curr,
                                extractedLabel: e.target.value,
                              }))
                            }
                          />
                          <div className="grid grid-cols-3 gap-2">
                            <Input
                              label="Qty"
                              type="number"
                              min="1"
                              value={item.suggestedQuantity ?? ''}
                              onChange={(e) =>
                                updateLine(item.id, (curr) => ({
                                  ...curr,
                                  suggestedQuantity: e.target.value ? Number(e.target.value) : 1,
                                }))
                              }
                            />
                            <Input
                              label="Unit"
                              value={item.unit}
                              onChange={(e) =>
                                updateLine(item.id, (curr) => ({ ...curr, unit: e.target.value }))
                              }
                            />
                            <Input
                              label="Unit cost"
                              type="number"
                              min="0"
                              value={item.unitPrice ?? ''}
                              onChange={(e) =>
                                updateLine(item.id, (curr) => ({
                                  ...curr,
                                  unitPrice: e.target.value ? Number(e.target.value) : undefined,
                                }))
                              }
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`inv-match-mob-${item.id}`}
                              className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                            >
                              Matched Sticksmartix product
                            </label>
                            <select
                              id={`inv-match-mob-${item.id}`}
                              value={
                                createNewIds[item.id] ? '__create__' : item.matchedProductId ?? ''
                              }
                              onChange={(e) => {
                                if (e.target.value === '__create__') {
                                  setCreateNewIds((prev) => ({ ...prev, [item.id]: true }));
                                  updateLine(item.id, (curr) => ({ ...curr, matchedProductId: null }));
                                  return;
                                }
                                setCreateNewIds((prev) => ({ ...prev, [item.id]: false }));
                                updateLine(item.id, (curr) => ({
                                  ...curr,
                                  matchedProductId: e.target.value || null,
                                  confidence: e.target.value ? 'High' : 'Uncertain',
                                }));
                              }}
                              className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                            >
                              <option value="">Select product to match...</option>
                              {merchantProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.baseUnit})
                                </option>
                              ))}
                              <option value="__create__">
                                + Create new product “{item.extractedLabel}”
                              </option>
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Review Summary & Next Action Prompt ("Have these goods arrived?") */}
                <div className="mt-5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        Have these goods arrived?
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        Saving as awaiting delivery logs the invoice without adding inventory. Confirming delivery lets you verify exact cartons/units received.
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="text-[11px] text-[var(--text-secondary)]">Sum of lines</span>
                      <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                        {formatCurrency(linesCalculatedTotal, activeMerchant.currency)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                  <Button variant="secondary" onClick={() => navigate(ROUTES.PURCHASES)}>
                    Cancel
                  </Button>
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      variant="secondary"
                      loading={savingAwaiting}
                      disabled={proposal.items.length === 0}
                      onClick={handleSaveAwaitingDelivery}
                    >
                      Save as awaiting delivery (no stock change)
                    </Button>
                    <Button
                      variant="primary"
                      disabled={unresolvedLines.length > 0 || proposal.items.length === 0}
                      onClick={handleConfirmDeliveryNow}
                    >
                      Yes, confirm delivery line by line
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
