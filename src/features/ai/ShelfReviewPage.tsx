import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  Check,
  HelpCircle,
  Plus,
  Tag,
  Upload,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { assistantService } from '../../services/assistantService';
import { inventoryService } from '../../services/inventoryService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import type { AIProposal, AIProposalItem } from '../../types';
import { useToast } from '../../app/ToastContext';

const MAX_FILE_BYTES = 15 * 1024 * 1024;

export function ShelfReviewPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products, connectionStatus, entitlement, isReadOnly, isDemoMode } =
    useAppStore();
  const aiBlocked = !isDemoMode && (isReadOnly || entitlement.aiLimitReached);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [captureLocation, setCaptureLocation] = useState('Beverages shelf 2');
  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [qualityWarning, setQualityWarning] = useState<string | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{
    name: string;
    url: string | null;
    video: boolean;
  } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [proposal, setProposal] = useState<AIProposal | null>(null);
  const [creatingForItemId, setCreatingForItemId] = useState<string | null>(null);
  const [newProdName, setNewProdName] = useState('');
  const [newProdUnit, setNewProdUnit] = useState('pieces');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [error, setError] = useState('');

  const runAnalysis = async (name: string, url: string | null, video = false) => {
    setError('');
    setQualityWarning(null);
    setPendingUpload(null);
    setFileName(name);
    setPreviewUrl(url);
    setIsVideo(video);
    setAnalyzing(true);
    try {
      const result = await assistantService.analyzeShelfPhoto(activeMerchant.id, name);
      setProposal({
        ...result,
        captureLocation: captureLocation.trim() || 'Shelf review',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze shelf capture.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, videoMode = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedImages = ['image/jpeg', 'image/png', 'image/webp'];
    const allowedVideo = ['video/mp4', 'video/webm', 'video/quicktime'];
    const isVid = videoMode || file.type.startsWith('video/');
    if (!isVid && !allowedImages.includes(file.type)) {
      setError('Unsupported file type. Upload a JPG, PNG, WEBP image or MP4/WEBM shelf video.');
      return;
    }
    if (isVid && !allowedVideo.includes(file.type) && !file.type.startsWith('video/')) {
      setError('Unsupported video format.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('File exceeds 15 MB size limit.');
      return;
    }
    const url = isVid ? null : URL.createObjectURL(file);
    // Simulated quality pre-check (very small image < 15KB or filename hint)
    if (file.size < 15 * 1024 || /blur|dark|dim/i.test(file.name)) {
      setFileName(file.name);
      setPreviewUrl(url);
      setIsVideo(isVid);
      setPendingUpload({ name: file.name, url, video: isVid });
      setQualityWarning(
        'This capture appears dark or low resolution. Retaking in brighter light improves matching accuracy.'
      );
      return;
    }
    runAnalysis(file.name, url, isVid);
  };

  const updateItem = (itemId: string, updater: (item: AIProposalItem) => AIProposalItem) => {
    setProposal((prev) =>
      prev ? { ...prev, items: prev.items.map((it) => (it.id === itemId ? updater(it) : it)) } : null
    );
  };

  const handleSaveAsAlias = async (item: AIProposalItem) => {
    if (!item.matchedProductId) return;
    const prod = merchantProducts.find((p) => p.id === item.matchedProductId);
    if (!prod) return;
    if (!prod.aliases.some((a) => a.toLowerCase() === item.extractedLabel.toLowerCase())) {
      await inventoryService.updateProduct(prod.id, {
        aliases: [...prod.aliases, item.extractedLabel],
      });
    }
    showToast({
      variant: 'success',
      title: 'Alias saved',
      description: `Saved “${item.extractedLabel}” as an alias for ${prod.name}.`,
    });
  };

  const handleCreateInlineProduct = async (itemId: string) => {
    if (!newProdName.trim()) return;
    const created = await inventoryService.createProduct(activeMerchant.id, {
      name: newProdName.trim(),
      baseUnit: newProdUnit,
      initialQuantity: null,
      lowStockThreshold: activeMerchant.preferences.lowStockDefaultThreshold,
      defaultSellingPrice: newProdPrice.trim() ? Number(newProdPrice) : undefined,
      currentCost: null,
      aliases: [],
    });
    updateItem(itemId, (curr) => ({
      ...curr,
      matchedProductId: created.id,
      matchedProductName: created.name,
      unit: created.baseUnit,
      decision: 'Edited',
      confidence: 'High',
    }));
    setCreatingForItemId(null);
    setNewProdName('');
    setNewProdPrice('');
    showToast({
      variant: 'success',
      title: 'Product created',
      description: `${created.name} added to inventory (Unknown until applied).`,
    });
  };

  const handleAcceptHighConfidence = () => {
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) =>
              it.confidence === 'High' && it.matchedProductId && it.decision === 'Pending'
                ? { ...it, decision: 'Accepted' }
                : it
            ),
          }
        : null
    );
  };

  const acceptedItems =
    proposal?.items.filter(
      (i) =>
        (i.decision === 'Accepted' || i.decision === 'Edited') &&
        i.matchedProductId &&
        i.suggestedQuantity !== null
    ) ?? [];

  const handleApplyConfirmedLines = () => {
    if (acceptedItems.length === 0) {
      showToast({
        variant: 'info',
        title: 'No confirmed lines yet',
        description: 'Confirm or edit at least one matched item before creating a draft stocktake.',
      });
      return;
    }
    setStoreState((prev) => ({
      ...prev,
      draftShelfCount: acceptedItems.map((i) => ({
        productId: i.matchedProductId!,
        countedQuantity: i.suggestedQuantity!,
        note: `Estimated from ${captureLocation || 'shelf'} capture (${proposal?.sourceFilename ?? 'media'})`,
      })),
    }));
    navigate(ROUTES.STOCKTAKE_NEW);
  };

  // Group uncertain/unmatched items at the top (Page 27)
  const sortedItems = useMemo(() => {
    if (!proposal) return [];
    return [...proposal.items].sort((a, b) => {
      const aTop = a.confidence === 'Uncertain' || !a.matchedProductId ? 0 : 1;
      const bTop = b.confidence === 'Uncertain' || !b.matchedProductId ? 0 : 1;
      return aTop - bTop;
    });
  }, [proposal]);

  return (
    <div>
      <PageHeader
        title="Sticksmartix shelf photo & video review"
        subtitle="Photos give an estimate, not an exact count. For an exact figure, do a physical count."
        breadcrumbs={[
          { label: 'Stocktake', to: ROUTES.STOCKTAKE },
          { label: 'Sticksmartix shelf review' },
        ]}
      />

      {connectionStatus === 'Offline' && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Sticksmartix shelf image analysis requires an active connection and is unavailable offline. Use
            manual stocktake while offline.
          </span>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <div>
            <p className="font-medium text-[var(--text-primary)]">
              Photos give an estimate, not an exact count. For an exact figure, do a physical count.
            </p>
            <p className="mt-0.5 text-[12px]">
              Overlapping items, back rows, similar sizes/flavours, lighting blur, or repeated video frames can cause differences. Applied lines are stored as Estimated only.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="neutral">
            Sticksmartix scans left: {entitlement.aiScansRemaining} / {entitlement.limits.aiScansPerMonth}
          </Badge>
          <Badge variant="neutral">Estimated Sticksmartix review</Badge>
        </div>
      </div>

      {aiBlocked && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. Sticksmartix shelf scans are blocked until subscription is restored.'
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
        {/* Capture / Upload */}
        <div className="min-[1200px]:col-span-5 flex flex-col gap-4">
          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Shelf capture</h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              One shelf or section per photo/video. Straight-on, good lighting, no hands blocking products.
            </p>

            <div className="mt-3">
              <Input
                label="Shelf or bay name"
                value={captureLocation}
                onChange={(e) => setCaptureLocation(e.target.value)}
                placeholder="e.g. Beverages shelf 2"
              />
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <label
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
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
                  onChange={(e) => handleFileChange(e, false)}
                />
              </label>

              <label
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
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
                  onChange={(e) => handleFileChange(e, false)}
                />
              </label>

              <label
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] ${
                  connectionStatus === 'Offline' ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                }`}
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                <span>Shelf video (10–20s pan)</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  disabled={connectionStatus === 'Offline'}
                  onChange={(e) => handleFileChange(e, true)}
                />
              </label>
            </div>

            {qualityWarning && pendingUpload && (
              <div className="mt-4 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] p-3 text-[12px] text-[var(--warning)]">
                <p className="font-semibold">Image quality warning</p>
                <p className="mt-1">{qualityWarning}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setPendingUpload(null);
                      setQualityWarning(null);
                      setFileName(null);
                      setPreviewUrl(null);
                    }}
                  >
                    Retake / choose clearer file
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      runAnalysis(pendingUpload.name, pendingUpload.url, pendingUpload.video)
                    }
                  >
                    Continue anyway
                  </Button>
                </div>
              </div>
            )}

            {fileName && (
              <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                <p className="mb-2 text-[12px] font-medium text-[var(--text-primary)]">
                  {fileName} {captureLocation ? `• ${captureLocation}` : ''}
                </p>
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Uploaded shelf for stock review"
                    className="max-h-64 w-full rounded-[6px] object-contain bg-[var(--surface)]"
                  />
                ) : (
                  <div className="flex h-44 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-4 text-center">
                    {isVideo ? (
                      <Video className="mb-2 h-6 w-6 text-[var(--text-tertiary)]" aria-hidden="true" />
                    ) : (
                      <Camera className="mb-2 h-6 w-6 text-[var(--text-tertiary)]" aria-hidden="true" />
                    )}
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      {isVideo ? 'Shelf pan video queued' : 'Shelf image loaded'}
                    </p>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      {isVideo
                        ? 'Ready for slow-pan frame review'
                        : 'Shelf capture queued for visual review'}
                    </p>
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card>
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
              Capture guidance &amp; limits
            </h3>
            <ul className="mt-2 space-y-1 text-[12px] text-[var(--text-secondary)]">
              <li>• Photo: hold straight-on so labels and pack sizes are readable.</li>
              <li>• Video: pan slowly left to right for 10–20s along one shelf at a time.</li>
              <li>• Hidden back rows, stacked cartons, and closed boxes are never assumed.</li>
            </ul>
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
                  Uncertain items appear first. Nothing changes until you click Apply confirmed lines.
                </p>
              </div>
              {proposal && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={handleAcceptHighConfidence}>
                    Accept high confidence only
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={acceptedItems.length === 0}
                    onClick={handleApplyConfirmedLines}
                  >
                    Apply confirmed lines ({acceptedItems.length})
                  </Button>
                </div>
              )}
            </div>

            {analyzing ? (
              <p className="py-10 text-center text-[13px] text-[var(--text-secondary)]">
                Reviewing shelf capture with Sticksmartix...
              </p>
            ) : !proposal ? (
              <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-10 text-center text-[13px] text-[var(--text-secondary)]">
                Upload a shelf photo or video to inspect suggested counts.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {sortedItems.map((item) => {
                  const matchedProd = item.matchedProductId
                    ? merchantProducts.find((p) => p.id === item.matchedProductId)
                    : null;
                  const dupProd = item.possibleDuplicateOf
                    ? merchantProducts.find((p) => p.id === item.possibleDuplicateOf)
                    : null;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-[8px] border p-4 ${
                        item.confidence === 'Uncertain' || !item.matchedProductId
                          ? 'border-[var(--warning)]/50 bg-[var(--warning-bg)]/20'
                          : 'border-[var(--border)] bg-[var(--app-bg)]'
                      }`}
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
                        <div className="flex flex-wrap items-center gap-1.5">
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
                          <Badge variant="neutral">Estimated</Badge>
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

                      {dupProd && (
                        <div className="mt-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12px]">
                          <p className="font-semibold text-[var(--text-primary)]">
                            Possible duplicate / similar size comparison
                          </p>
                          <div className="mt-1.5 grid grid-cols-2 gap-2 text-[var(--text-secondary)]">
                            <div className="rounded bg-[var(--app-bg)] p-2">
                              <span className="font-medium text-[var(--text-primary)]">Sticksmartix saw: </span>
                              {item.extractedLabel} ({item.suggestedQuantity ?? '?'} {item.unit})
                            </div>
                            <div className="rounded bg-[var(--app-bg)] p-2">
                              <span className="font-medium text-[var(--text-primary)]">Catalogue: </span>
                              {dupProd.name} ({dupProd.baseUnit})
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-7">
                          <label
                            htmlFor={`sr-prod-${item.id}`}
                            className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                          >
                            Matched Sticksmartix product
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
                            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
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
                            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] tabular-nums"
                          />
                        </div>
                      </div>

                      {creatingForItemId === item.id && (
                        <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
                          <p className="mb-2 text-[12px] font-semibold text-[var(--text-primary)]">
                            Create new product
                          </p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <Input
                              label="Name & size"
                              value={newProdName}
                              onChange={(e) => setNewProdName(e.target.value)}
                            />
                            <Select
                              label="Unit"
                              value={newProdUnit}
                              onChange={(e) => setNewProdUnit(e.target.value)}
                              options={[
                                { value: 'pieces', label: 'pieces' },
                                { value: 'packs', label: 'packs' },
                                { value: 'bottles', label: 'bottles' },
                                { value: 'tins', label: 'tins' },
                                { value: 'cartons', label: 'cartons' },
                                { value: 'kg', label: 'kg' },
                              ]}
                            />
                            <Input
                              label="Selling price (opt.)"
                              type="number"
                              min="0"
                              value={newProdPrice}
                              onChange={(e) => setNewProdPrice(e.target.value)}
                            />
                          </div>
                          <div className="mt-2 flex gap-2">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => handleCreateInlineProduct(item.id)}
                            >
                              Save &amp; link
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setCreatingForItemId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<Check className="h-3.5 w-3.5 text-[var(--success)]" />}
                          disabled={!item.matchedProductId}
                          onClick={() =>
                            updateItem(item.id, (curr) => ({ ...curr, decision: 'Accepted' }))
                          }
                        >
                          Confirm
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
                          Skip for later
                        </Button>
                        {!item.matchedProductId && (
                          <Button
                            variant="tertiary"
                            size="sm"
                            leftIcon={<Plus className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setCreatingForItemId(item.id);
                              setNewProdName(item.extractedLabel);
                              setNewProdUnit(item.unit || 'pieces');
                            }}
                          >
                            Create new product
                          </Button>
                        )}
                        {matchedProd && (
                          <Button
                            variant="tertiary"
                            size="sm"
                            leftIcon={<Tag className="h-3.5 w-3.5" />}
                            onClick={() => handleSaveAsAlias(item)}
                          >
                            Add as alias
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
