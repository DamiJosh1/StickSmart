import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { useAppStore } from '../../hooks/useAppStore';
import { stocktakeService } from '../../services/stocktakeService';
import { setStoreState } from '../../services/dataStore';
import { buildInventoryEditRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate, formatQuantity } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { DiscrepancySplit, DiscrepancySplitReason, StocktakeEntry, StocktakeSession } from '../../types';

const DISCREPANCY_REASONS: DiscrepancySplitReason[] = [
  'Counting correction',
  'Sale not recorded',
  'Supplier delivered fewer goods',
  'Damaged goods',
  'Expired goods',
  'Missing / lost goods',
  'Internal business use',
  'Customer return',
  'Unit conversion problem',
  'Other',
];

export function StocktakeFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, stocktakes, movements, draftShelfCount } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const resumeSessionId = (location.state as { resumeSessionId?: string; focusProductId?: string } | null)
    ?.resumeSessionId;
  const focusProductId = (location.state as { focusProductId?: string } | null)?.focusProductId;

  const [sessionStartIso] = useState<string>(() => new Date().toISOString());
  const [title, setTitle] = useState(
    `Physical count — ${new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}`
  );
  const [scope, setScope] = useState<NonNullable<StocktakeSession['scope']>>('Selected products');
  const [scopeDetail, setScopeDetail] = useState('');
  const [blindCount, setBlindCount] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [splitsMap, setSplitsMap] = useState<Record<string, DiscrepancySplit[]>>({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    merchantProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [merchantProducts]);

  useEffect(() => {
    if (resumeSessionId) {
      const existing = stocktakes.find((s) => s.id === resumeSessionId);
      if (existing) {
        setTitle(existing.title);
        setScope(existing.scope ?? 'Selected products');
        setScopeDetail(existing.scopeDetail ?? '');
        setBlindCount(existing.blindCount ?? false);
        setSelectedIds(existing.entries.map((e) => e.productId));
        const counts: Record<string, string> = {};
        const notes: Record<string, string> = {};
        const splits: Record<string, DiscrepancySplit[]> = {};
        existing.entries.forEach((e) => {
          if (e.countedQuantity !== null) counts[e.productId] = String(e.countedQuantity);
          if (e.notes) notes[e.productId] = e.notes;
          if (e.splitReasons) splits[e.productId] = e.splitReasons;
        });
        setCountedMap(counts);
        setNotesMap(notes);
        setSplitsMap(splits);
        return;
      }
    }

    if (draftShelfCount && draftShelfCount.length > 0) {
      setTitle('Shelf photo review count (draft)');
      setScope('Shelf or section');
      setSelectedIds(draftShelfCount.map((d) => d.productId));
      const counts: Record<string, string> = {};
      const notes: Record<string, string> = {};
      draftShelfCount.forEach((d) => {
        counts[d.productId] = String(d.countedQuantity);
        if (d.note) notes[d.productId] = d.note;
      });
      setCountedMap(counts);
      setNotesMap(notes);
      setStoreState((prev) => ({ ...prev, draftShelfCount: null }));
      return;
    }

    if (focusProductId) {
      setScope('Selected products');
      setSelectedIds([focusProductId]);
    } else if (selectedIds.length === 0) {
      const priority = merchantProducts
        .filter((p) => p.status.confidence !== 'Verified')
        .map((p) => p.id);
      setSelectedIds(
        priority.length > 0 ? priority : merchantProducts.slice(0, 6).map((p) => p.id)
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyScopeSelection = (
    nextScope: NonNullable<StocktakeSession['scope']>,
    detail?: string
  ) => {
    setScope(nextScope);
    if (nextScope === 'Whole shop') {
      setSelectedIds(merchantProducts.map((p) => p.id));
    } else if (nextScope === 'Category' && detail) {
      setSelectedIds(merchantProducts.filter((p) => p.category === detail).map((p) => p.id));
    }
  };

  // Movements recorded after the count session began
  const movementsDuringCount = useMemo(() => {
    const startMs = new Date(sessionStartIso).getTime();
    return movements.filter(
      (m) =>
        m.merchantId === activeMerchant.id &&
        selectedIds.includes(m.productId) &&
        new Date(m.recordedAt).getTime() >= startMs
    );
  }, [movements, activeMerchant.id, selectedIds, sessionStartIso]);

  const entries: StocktakeEntry[] = useMemo(() => {
    return selectedIds
      .map((id) => merchantProducts.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => {
        const raw = countedMap[p.id];
        const counted = raw !== undefined && raw.trim() !== '' ? Number(raw) : null;
        const expected = p.expectedQuantity;
        const discrepancy =
          counted !== null && expected !== null ? counted - expected : null;
        const defaultSplits: DiscrepancySplit[] | undefined =
          discrepancy !== null && discrepancy !== 0
            ? splitsMap[p.id] ?? [{ reason: 'Counting correction', quantity: discrepancy }]
            : undefined;
        return {
          productId: p.id,
          productName: p.name,
          baseUnit: p.baseUnit,
          expectedQuantity: expected,
          lastVerifiedAt: p.status.lastVerifiedAt,
          countedQuantity: counted,
          discrepancy,
          splitReasons: defaultSplits,
          notes: notesMap[p.id],
        };
      });
  }, [selectedIds, merchantProducts, countedMap, notesMap, splitsMap]);

  const toggleProduct = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const addSplitReason = (productId: string, defaultQty: number) => {
    setSplitsMap((prev) => {
      const existing = prev[productId] ?? [
        { reason: 'Counting correction', quantity: defaultQty },
      ];
      return {
        ...prev,
        [productId]: [...existing, { reason: 'Damaged goods', quantity: 0 }],
      };
    });
  };

  const updateSplit = (
    productId: string,
    index: number,
    patch: Partial<DiscrepancySplit>,
    fallbackTotal: number
  ) => {
    setSplitsMap((prev) => {
      const base = prev[productId] ?? [
        { reason: 'Counting correction', quantity: fallbackTotal },
      ];
      return {
        ...prev,
        [productId]: base.map((sp, i) => (i === index ? { ...sp, ...patch } : sp)),
      };
    });
  };

  const removeSplit = (productId: string, index: number, fallbackTotal: number) => {
    setSplitsMap((prev) => {
      const base = prev[productId] ?? [
        { reason: 'Counting correction', quantity: fallbackTotal },
      ];
      const next = base.filter((_, i) => i !== index);
      return {
        ...prev,
        [productId]: next.length > 0 ? next : [{ reason: 'Counting correction', quantity: fallbackTotal }],
      };
    });
  };

  const validateForConfirm = (): boolean => {
    setError('');
    for (const entry of entries) {
      if (entry.countedQuantity === null) continue;
      if (entry.discrepancy !== null && entry.discrepancy !== 0 && entry.splitReasons) {
        const sumSplits = entry.splitReasons.reduce((s, r) => s + Number(r.quantity || 0), 0);
        if (sumSplits !== entry.discrepancy) {
          setError(
            `${entry.productName}: split reasons total (${sumSplits}) must equal the difference (${entry.discrepancy}).`
          );
          return false;
        }
        if (entry.splitReasons.some((s) => s.reason === 'Other' && !s.note?.trim())) {
          setError(`${entry.productName}: add a short note when selecting "Other" reason.`);
          return false;
        }
      }
    }
    return true;
  };

  const handleSave = async (confirm: boolean) => {
    if (confirm && !validateForConfirm()) {
      setPreviewOpen(false);
      return;
    }
    setSaving(true);
    try {
      await stocktakeService.saveStocktake({
        merchantId: activeMerchant.id,
        title,
        scope,
        scopeDetail,
        blindCount,
        entries,
        confirm,
        sessionId: resumeSessionId,
      });
      showToast({
        variant: 'success',
        title: confirm ? 'Stock count confirmed' : 'Draft stocktake saved',
        description: confirm
          ? 'Counted items are now marked Verified and adjustments recorded.'
          : 'You can return to complete this draft anytime. Uncounted items remain unchanged.',
      });
      navigate(ROUTES.STOCKTAKE);
    } finally {
      setSaving(false);
      setPreviewOpen(false);
    }
  };

  const countedItemCount = entries.filter((e) => e.countedQuantity !== null).length;
  const discrepancyEntries = entries.filter(
    (e) => e.countedQuantity !== null && e.discrepancy !== null && e.discrepancy !== 0
  );

  return (
    <div>
      <PageHeader
        title="Physical stocktake"
        subtitle="Counts are pausable so your shop stays open. Items left blank remain Not counted and never turn into zero."
        breadcrumbs={[
          { label: 'Stocktake', to: ROUTES.STOCKTAKE },
          { label: 'Physical stocktake' },
        ]}
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={blindCount ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            onClick={() => setBlindCount((v) => !v)}
          >
            {blindCount ? 'Show expected stock' : 'Blind count mode'}
          </Button>
        }
      />

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {movementsDuringCount.length > 0 && (
        <div className="mb-4 rounded-[8px] border border-[var(--info)]/30 bg-[var(--info-bg)] px-4 py-3 text-[12px] text-[var(--info)]">
          <strong>Movements since count start:</strong> {movementsDuringCount.length} sale or receipt
          movement(s) happened while counting. Expected quantities reflect the latest confirmed ledger.
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Scope & product selection */}
        <div className="min-[1200px]:col-span-4">
          <Card>
            <div className="flex flex-col gap-3.5">
              <Input
                label="Session title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />

              <Select
                label="Count scope"
                value={scope}
                onChange={(e) =>
                  applyScopeSelection(e.target.value as NonNullable<StocktakeSession['scope']>, scopeDetail)
                }
                options={[
                  { value: 'Selected products', label: 'Selected products' },
                  { value: 'Whole shop', label: 'Whole shop' },
                  { value: 'Category', label: 'Category' },
                  { value: 'Shelf or section', label: 'Shelf or section' },
                ]}
              />

              {scope === 'Category' && (
                <Select
                  label="Choose category"
                  value={scopeDetail}
                  onChange={(e) => {
                    setScopeDetail(e.target.value);
                    applyScopeSelection('Category', e.target.value);
                  }}
                  options={[
                    { value: '', label: 'Select category...' },
                    ...categories.map((c) => ({ value: c, label: c })),
                  ]}
                />
              )}

              {scope === 'Shelf or section' && (
                <Input
                  label="Shelf or section name"
                  value={scopeDetail}
                  onChange={(e) => setScopeDetail(e.target.value)}
                  placeholder="e.g. Beverages shelf 2"
                />
              )}
            </div>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-primary)]">
                  Products in scope ({selectedIds.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === merchantProducts.length
                        ? []
                        : merchantProducts.map((p) => p.id)
                    )
                  }
                  className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {selectedIds.length === merchantProducts.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <ul className="max-h-80 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[8px] border border-[var(--border)]">
                {merchantProducts.map((p) => (
                  <li key={p.id}>
                    <label className="flex items-center gap-2.5 px-3 py-2.5 text-[13px] hover:bg-[var(--surface-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={() => toggleProduct(p.id)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span className="flex-1 truncate text-[var(--text-primary)]">{p.name}</span>
                      <span className="text-[11px] text-[var(--text-tertiary)]">
                        {p.status.confidence}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </div>

        {/* Count entry & discrepancy review */}
        <div className="min-[1200px]:col-span-8">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Physical counts &amp; discrepancy reasons
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {blindCount
                    ? 'Blind count active: expected quantities are hidden while entering counts.'
                    : 'Enter physical quantities. Use "Counted: 0" if a shelf is genuinely empty.'}
                </p>
              </div>
              <Badge variant="neutral" className="tabular-nums">
                {countedItemCount} of {entries.length} counted
              </Badge>
            </div>

            {entries.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-[var(--text-secondary)]">
                Select one or more products on the left to enter counts.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {entries.map((entry) => {
                  const isCountedZero = entry.countedQuantity === 0;
                  const isNotCounted = entry.countedQuantity === null;
                  const splits = entry.splitReasons ?? [];
                  const splitSum = splits.reduce((s, r) => s + Number(r.quantity || 0), 0);

                  return (
                    <div
                      key={entry.productId}
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                            {entry.productName}
                          </p>
                          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                            {blindCount
                              ? `Unit: ${entry.baseUnit} • Expected hidden (blind count)`
                              : `Expected: ${formatQuantity(entry.expectedQuantity, entry.baseUnit)}`}
                            {' • '}Last verified: {formatDate(entry.lastVerifiedAt)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {isNotCounted ? (
                            <Badge variant="neutral">Not counted</Badge>
                          ) : isCountedZero ? (
                            <Badge variant="warning">Counted: 0</Badge>
                          ) : null}

                          {!blindCount && entry.discrepancy !== null && (
                            <Badge
                              variant={
                                entry.discrepancy === 0
                                  ? 'success'
                                  : entry.discrepancy > 0
                                  ? 'info'
                                  : 'warning'
                              }
                              className="tabular-nums"
                            >
                              {entry.discrepancy === 0
                                ? 'Matches expected'
                                : `Difference: ${
                                    entry.discrepancy > 0
                                      ? `+${entry.discrepancy}`
                                      : entry.discrepancy
                                  } ${entry.baseUnit}`}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-4">
                          <Input
                            label={`Physical count (${entry.baseUnit})`}
                            type="number"
                            min="0"
                            placeholder="Not counted"
                            value={countedMap[entry.productId] ?? ''}
                            onChange={(e) =>
                              setCountedMap((prev) => ({
                                ...prev,
                                [entry.productId]: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Button
                            type="button"
                            variant={isCountedZero ? 'primary' : 'secondary'}
                            size="sm"
                            className="w-full min-h-[44px]"
                            onClick={() =>
                              setCountedMap((prev) => ({ ...prev, [entry.productId]: '0' }))
                            }
                          >
                            Counted: 0
                          </Button>
                        </div>
                        <div className="sm:col-span-6">
                          <Input
                            label="Count note (optional)"
                            value={notesMap[entry.productId] ?? ''}
                            onChange={(e) =>
                              setNotesMap((prev) => ({
                                ...prev,
                                [entry.productId]: e.target.value,
                              }))
                            }
                          />
                        </div>
                      </div>

                      {/* Discrepancy split reasons (Page 30) */}
                      {!blindCount && entry.discrepancy !== null && entry.discrepancy !== 0 && (
                        <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                              Explain difference ({entry.discrepancy > 0 ? `+${entry.discrepancy}` : entry.discrepancy} {entry.baseUnit})
                            </span>
                            <span
                              className={`text-[11px] font-medium tabular-nums ${
                                splitSum === entry.discrepancy
                                  ? 'text-[var(--success)]'
                                  : 'text-[var(--danger)]'
                              }`}
                            >
                              Allocated: {splitSum} / {entry.discrepancy}
                            </span>
                          </div>

                          <div className="flex flex-col gap-2">
                            {splits.map((sp, sIdx) => (
                              <div key={sIdx} className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                                <div className="sm:col-span-5">
                                  <select
                                    aria-label="Discrepancy reason"
                                    value={sp.reason}
                                    onChange={(e) =>
                                      updateSplit(
                                        entry.productId,
                                        sIdx,
                                        { reason: e.target.value as DiscrepancySplitReason },
                                        entry.discrepancy!
                                      )
                                    }
                                    className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px]"
                                  >
                                    {DISCREPANCY_REASONS.map((r) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="sm:col-span-2">
                                  <input
                                    aria-label="Reason quantity"
                                    type="number"
                                    value={sp.quantity}
                                    onChange={(e) =>
                                      updateSplit(
                                        entry.productId,
                                        sIdx,
                                        { quantity: Number(e.target.value) },
                                        entry.discrepancy!
                                      )
                                    }
                                    className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2 text-[12px] tabular-nums"
                                  />
                                </div>
                                <div className="sm:col-span-4">
                                  <input
                                    aria-label="Reason note"
                                    placeholder={sp.reason === 'Other' ? 'Note required' : 'Optional note'}
                                    value={sp.note ?? ''}
                                    onChange={(e) =>
                                      updateSplit(
                                        entry.productId,
                                        sIdx,
                                        { note: e.target.value },
                                        entry.discrepancy!
                                      )
                                    }
                                    className="min-h-[38px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px]"
                                  />
                                </div>
                                <div className="flex justify-end sm:col-span-1">
                                  {splits.length > 1 && (
                                    <button
                                      type="button"
                                      aria-label="Remove split reason"
                                      onClick={() => removeSplit(entry.productId, sIdx, entry.discrepancy!)}
                                      className="p-1.5 text-[var(--danger)] hover:bg-[var(--danger-bg)] rounded cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="tertiary"
                              leftIcon={<Plus className="h-3.5 w-3.5" />}
                              onClick={() => addSplitReason(entry.productId, entry.discrepancy!)}
                            >
                              Split across reasons
                            </Button>
                            {splits.some((s) => s.reason === 'Sale not recorded') && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => navigate(ROUTES.SALES_CATCH_UP)}
                              >
                                Record catch-up sale instead
                              </Button>
                            )}
                            {splits.some((s) => s.reason === 'Unit conversion problem') && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => navigate(buildInventoryEditRoute(entry.productId))}
                              >
                                Open unit conversion editor
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <Button variant="secondary" onClick={() => handleSave(false)} disabled={saving}>
                Continue later (save draft)
              </Button>
              <Button
                variant="primary"
                disabled={countedItemCount === 0 || saving}
                onClick={() => {
                  if (validateForConfirm()) setPreviewOpen(true);
                }}
              >
                Review adjustment preview ({countedItemCount})
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Adjustment Preview Modal (Page 30) */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Adjustment preview"
        description="Confirming marks counted items Verified and writes stock movements. Items left Not counted remain unchanged."
        maxWidthClass="max-w-xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPreviewOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={() => handleSave(true)}>
              Confirm adjustment
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="text-[var(--text-secondary)]">
            Counted products: <strong className="text-[var(--text-primary)]">{countedItemCount}</strong>{' '}
            • With difference: <strong className="text-[var(--text-primary)]">{discrepancyEntries.length}</strong>
          </p>

          <div className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3">
            {entries
              .filter((e) => e.countedQuantity !== null)
              .map((entry) => {
                const prod = merchantProducts.find((p) => p.id === entry.productId);
                const costImpact =
                  entry.discrepancy !== null &&
                  entry.discrepancy < 0 &&
                  prod?.currentCost != null
                    ? Math.abs(entry.discrepancy) * prod.currentCost
                    : null;

                return (
                  <div key={entry.productId} className="py-2.5">
                    <div className="flex justify-between gap-2 font-medium text-[var(--text-primary)]">
                      <span>{entry.productName}</span>
                      <span className="tabular-nums">
                        {entry.countedQuantity} {entry.baseUnit} (Verified)
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                      Expected: {entry.expectedQuantity ?? 'Unknown'} → Counted:{' '}
                      {entry.countedQuantity}{' '}
                      {entry.discrepancy !== null && entry.discrepancy !== 0
                        ? `• Difference: ${entry.discrepancy > 0 ? `+${entry.discrepancy}` : entry.discrepancy}`
                        : '• No difference'}
                    </p>
                    {entry.splitReasons && entry.discrepancy !== 0 && (
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        Reasons:{' '}
                        {entry.splitReasons
                          .map((r) => `${r.reason} (${r.quantity > 0 ? `+${r.quantity}` : r.quantity})`)
                          .join(', ')}
                      </p>
                    )}
                    {costImpact !== null && (
                      <p className="mt-0.5 text-[11px] text-[var(--warning)]">
                        Recorded cost impact: {formatCurrency(costImpact, activeMerchant.currency)}{' '}
                        (stock loss, not an operating expense)
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
