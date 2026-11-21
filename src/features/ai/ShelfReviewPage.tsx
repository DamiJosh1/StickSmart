import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Camera, Check, HelpCircle, Upload, WifiOff, X } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { assistantService } from '../../services/assistantService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import type { AIProposal, AIProposalItem } from '../../types';
import { useToast } from '../../app/ToastContext';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function ShelfReviewPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products, connectionStatus } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [proposal, setProposal] = useState<AIProposal | null>(null);
  const [error, setError] = useState('');

  const runAnalysis = async (name: string, url: string | null) => {
    setError('');
    setFileName(name);
    setPreviewUrl(url);
    setAnalyzing(true);
    try {
      const result = await assistantService.analyzeShelfPhoto(activeMerchant.id, name);
      setProposal(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze shelf photo.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError('Unsupported file type. Upload a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('File exceeds 10 MB size limit.');
      return;
    }
    const url = URL.createObjectURL(file);
    runAnalysis(file.name, url);
  };

  const updateItem = (itemId: string, updater: (item: AIProposalItem) => AIProposalItem) => {
    setProposal((prev) =>
      prev ? { ...prev, items: prev.items.map((it) => (it.id === itemId ? updater(it) : it)) } : null
    );
  };

  const acceptedItems =
    proposal?.items.filter(
      (i) =>
        (i.decision === 'Accepted' || i.decision === 'Edited') &&
        i.matchedProductId &&
        i.suggestedQuantity !== null
    ) ?? [];

  const handleCreateDraftCount = () => {
    if (acceptedItems.length === 0) {
      showToast({
        variant: 'info',
        title: 'No accepted items yet',
        description: 'Accept or edit at least one matched item to create a draft stock count.',
      });
      return;
    }
    setStoreState((prev) => ({
      ...prev,
      draftShelfCount: acceptedItems.map((i) => ({
        productId: i.matchedProductId!,
        countedQuantity: i.suggestedQuantity!,
        note: `From shelf photo review (${proposal?.sourceFilename ?? 'photo'})`,
      })),
    }));
    navigate(ROUTES.STOCKTAKE_NEW);
  };

  return (
    <div>
      <PageHeader
        title="AI shelf photo review"
        subtitle="Assisted visible-shelf estimation. Accepted results create a draft stock count for your confirmation."
        breadcrumbs={[
          { label: 'Stocktake', to: ROUTES.STOCKTAKE },
          { label: 'AI shelf photo review' },
        ]}
      />

      {connectionStatus === 'Offline' && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            AI shelf image analysis requires an active connection and is unavailable offline. Use
            manual stocktake while offline.
          </span>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <span>
            Hidden, stacked, or partially visible products may be missed. Prototype estimation only —
            never overwrites inventory automatically.
          </span>
        </div>
        <Badge variant="neutral">Prototype sample results</Badge>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Upload / Preview */}
        <div className="min-[1200px]:col-span-5">
          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Shelf image</h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Supported types: JPG, PNG, WEBP • Max size: 10 MB.
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <label
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
                  connectionStatus === 'Offline' ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                }`}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={connectionStatus === 'Offline'}
                  onChange={handleFileChange}
                />
              </label>

              <label
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
                  connectionStatus === 'Offline' ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                }`}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Take photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  disabled={connectionStatus === 'Offline'}
                  onChange={handleFileChange}
                />
              </label>

              <Button
                variant="secondary"
                size="sm"
                disabled={connectionStatus === 'Offline' || analyzing}
                onClick={() => runAnalysis('sample_shelf_bay_2.jpg', null)}
              >
                Load sample shelf photo
              </Button>
            </div>

            {fileName && (
              <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                <p className="mb-2 text-[12px] font-medium text-[var(--text-primary)]">
                  {fileName}
                </p>
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Uploaded shelf for stock review"
                    className="max-h-64 w-full rounded-[6px] object-contain bg-[var(--surface)]"
                  />
                ) : (
                  <div className="flex h-44 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-4 text-center">
                    <Camera className="mb-2 h-6 w-6 text-[var(--text-tertiary)]" aria-hidden="true" />
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      Sample shelf image loaded
                    </p>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      Simulated front-row beverage & noodle bay
                    </p>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* Suggested quantities */}
        <div className="min-[1200px]:col-span-7">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Visible quantity suggestions
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Accept, edit, reject, or mark items you cannot identify.
                </p>
              </div>
              {proposal && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={acceptedItems.length === 0}
                  onClick={handleCreateDraftCount}
                >
                  Create draft stock count ({acceptedItems.length})
                </Button>
              )}
            </div>

            {analyzing ? (
              <p className="py-10 text-center text-[13px] text-[var(--text-secondary)]">
                Reviewing shelf image (prototype estimation)...
              </p>
            ) : !proposal ? (
              <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-10 text-center text-[13px] text-[var(--text-secondary)]">
                Upload a shelf photo or load the sample shelf photo to inspect suggested counts.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {proposal.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {item.extractedLabel}
                        </p>
                        {item.uncertaintyNote && (
                          <p className="mt-0.5 text-[12px] text-[var(--warning)]">
                            {item.uncertaintyNote}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            item.confidence === 'High'
                              ? 'success'
                              : item.confidence === 'Medium'
                              ? 'info'
                              : 'warning'
                          }
                        >
                          {item.confidence} confidence
                        </Badge>
                        {item.decision !== 'Pending' && (
                          <Badge
                            variant={
                              item.decision === 'Accepted' || item.decision === 'Edited'
                                ? 'teal'
                                : 'neutral'
                            }
                          >
                            {item.decision}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-7">
                        <label
                          htmlFor={`sr-prod-${item.id}`}
                          className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          Matched Stick Smart product
                        </label>
                        <select
                          id={`sr-prod-${item.id}`}
                          value={item.matchedProductId ?? ''}
                          onChange={(e) => {
                            const prod = merchantProducts.find((p) => p.id === e.target.value);
                            updateItem(item.id, (curr) => ({
                              ...curr,
                              matchedProductId: e.target.value || null,
                              matchedProductName: prod?.name,
                              unit: prod?.baseUnit ?? curr.unit,
                              decision: 'Edited',
                            }));
                          }}
                          className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
                        >
                          <option value="">Not matched</option>
                          {merchantProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.baseUnit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-5">
                        <label
                          htmlFor={`sr-qty-${item.id}`}
                          className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          Estimated visible qty ({item.unit})
                        </label>
                        <input
                          id={`sr-qty-${item.id}`}
                          type="number"
                          min="0"
                          value={item.suggestedQuantity ?? ''}
                          onChange={(e) =>
                            updateItem(item.id, (curr) => ({
                              ...curr,
                              suggestedQuantity: e.target.value ? Number(e.target.value) : null,
                              decision: 'Edited',
                            }))
                          }
                          className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Check className="h-3.5 w-3.5 text-[var(--success)]" />}
                        onClick={() =>
                          updateItem(item.id, (curr) => ({ ...curr, decision: 'Accepted' }))
                        }
                      >
                        Accept
                      </Button>
                      <Button
                        variant="tertiary"
                        size="sm"
                        leftIcon={<X className="h-3.5 w-3.5 text-[var(--danger)]" />}
                        onClick={() =>
                          updateItem(item.id, (curr) => ({ ...curr, decision: 'Rejected' }))
                        }
                      >
                        Reject
                      </Button>
                      <Button
                        variant="tertiary"
                        size="sm"
                        leftIcon={<HelpCircle className="h-3.5 w-3.5" />}
                        onClick={() =>
                          updateItem(item.id, (curr) => ({
                            ...curr,
                            decision: 'Cannot identify',
                          }))
                        }
                      >
                        Cannot identify
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
