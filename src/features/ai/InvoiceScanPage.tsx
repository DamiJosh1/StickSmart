import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, FileText, Trash2, Upload, WifiOff } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Input } from '../../components/Input';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { assistantService } from '../../services/assistantService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import type { AIProposal, AIProposalItem } from '../../types';

export function InvoiceScanPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, connectionStatus } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPdf, setIsPdf] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [proposal, setProposal] = useState<AIProposal | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [createNewIds, setCreateNewIds] = useState<Record<string, boolean>>({});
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

  const handleCreateDraftReceipt = () => {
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
        title="AI invoice scanning"
        subtitle="Extract line items from a supplier invoice to pre-fill a draft receipt. Stock changes only after confirming goods received."
        breadcrumbs={[
          { label: 'Purchases', to: ROUTES.PURCHASES },
          { label: 'AI invoice scanning' },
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

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Upload & Preview */}
        <div className="min-[1200px]:col-span-4">
          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Invoice file
              </h2>
              <Badge variant="neutral">Prototype service</Badge>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Upload PDF, JPG, or PNG. Uploading never increases inventory by itself.
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <label
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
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

              <Button
                variant="secondary"
                size="sm"
                disabled={connectionStatus === 'Offline' || scanning}
                onClick={() => runScan('alaba_invoice_4418.pdf', null, true)}
              >
                Load sample invoice
              </Button>
            </div>

            {fileName && (
              <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                <p className="mb-2 truncate text-[12px] font-medium text-[var(--text-primary)]">
                  {fileName}
                </p>
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Uploaded supplier invoice preview"
                    className="max-h-64 w-full rounded-[6px] object-contain bg-[var(--surface)]"
                  />
                ) : (
                  <div className="flex h-36 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-4 text-center">
                    <FileText
                      className="mb-2 h-6 w-6 text-[var(--text-tertiary)]"
                      aria-hidden="true"
                    />
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      {isPdf ? 'PDF invoice loaded' : 'Invoice preview'}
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
              Extracted invoice details
            </h2>

            {scanning ? (
              <p className="py-12 text-center text-[13px] text-[var(--text-secondary)]">
                Extracting supplier details and line items...
              </p>
            ) : !proposal ? (
              <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-12 text-center text-[13px] text-[var(--text-secondary)]">
                Upload an invoice file or load the sample invoice to review extracted fields.
              </p>
            ) : (
              <div>
                <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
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
                    label="Invoice reference"
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                  />
                </div>

                {unresolvedLines.length > 0 && (
                  <div className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[13px] text-[var(--warning)]">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {unresolvedLines.length} unmatched item(s) must be mapped to a StickSmart
                      product, marked to create a new product, or removed before proceeding.
                    </span>
                  </div>
                )}

                {/* Desktop editable table */}
                <div className="hidden md:block overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                        <th className="px-3 py-2.5 font-medium">Extracted item &amp; match</th>
                        <th className="px-3 py-2.5 font-medium w-24">Qty</th>
                        <th className="px-3 py-2.5 font-medium w-28">Unit</th>
                        <th className="px-3 py-2.5 font-medium w-32">Price ({activeMerchant.currency})</th>
                        <th className="px-3 py-2.5 font-medium text-right w-14">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {proposal.items.map((item) => {
                        const isUnmatched = !item.matchedProductId && !createNewIds[item.id];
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
                                  <span className="text-[11px] text-[var(--text-secondary)]">
                                    {item.uncertaintyNote}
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
                                aria-label="Matched StickSmart product"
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
                                <option value="">Select StickSmart product to match...</option>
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
                            <td className="px-3 py-3 align-top text-right">
                              <IconButton
                                label="Remove invoice line"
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
                          <div className="flex items-center gap-2">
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
                                ? 'Will create new product'
                                : `${item.confidence} match`}
                            </Badge>
                            {item.uncertaintyNote && (
                              <span className="text-[12px] text-[var(--text-secondary)]">
                                {item.uncertaintyNote}
                              </span>
                            )}
                          </div>
                          <IconButton
                            label="Remove invoice line"
                            variant="subtle"
                            onClick={() => removeLine(item.id)}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                          </IconButton>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                          <div className="sm:col-span-5">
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
                          </div>
                          <div className="sm:col-span-2">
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
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              label="Unit"
                              value={item.unit}
                              onChange={(e) =>
                                updateLine(item.id, (curr) => ({ ...curr, unit: e.target.value }))
                              }
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <Input
                              label={`Price (${activeMerchant.currency})`}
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
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                          <div className="sm:col-span-8">
                            <label
                              htmlFor={`inv-match-${item.id}`}
                              className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                            >
                              Matched StickSmart product
                            </label>
                            <select
                              id={`inv-match-${item.id}`}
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
                              className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                            >
                              <option value="">Select product to match...</option>
                              {merchantProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.baseUnit})
                                </option>
                              ))}
                              <option value="__create__">
                                + Create new product “{item.extractedLabel}” on receipt
                              </option>
                            </select>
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
                    disabled={unresolvedLines.length > 0 || proposal.items.length === 0}
                    onClick={handleCreateDraftReceipt}
                  >
                    Create draft receipt
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
