import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAppStore } from '../../hooks/useAppStore';
import { stocktakeService } from '../../services/stocktakeService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import { formatDate, formatQuantity } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { StocktakeEntry } from '../../types';

export function StocktakeFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, stocktakes, draftShelfCount } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const resumeSessionId = (location.state as { resumeSessionId?: string; focusProductId?: string } | null)
    ?.resumeSessionId;
  const focusProductId = (location.state as { focusProductId?: string } | null)?.focusProductId;

  const [title, setTitle] = useState(
    `Physical count — ${new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}`
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (resumeSessionId) {
      const existing = stocktakes.find((s) => s.id === resumeSessionId);
      if (existing) {
        setTitle(existing.title);
        setSelectedIds(existing.entries.map((e) => e.productId));
        const counts: Record<string, string> = {};
        const notes: Record<string, string> = {};
        existing.entries.forEach((e) => {
          if (e.countedQuantity !== null) counts[e.productId] = String(e.countedQuantity);
          if (e.notes) notes[e.productId] = e.notes;
        });
        setCountedMap(counts);
        setNotesMap(notes);
        return;
      }
    }

    if (draftShelfCount && draftShelfCount.length > 0) {
      setTitle('Shelf photo review count (draft)');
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
      setSelectedIds([focusProductId]);
    } else if (selectedIds.length === 0) {
      // Default to unverified or low-stock products first, or first 5 products
      const priority = merchantProducts
        .filter((p) => p.status.confidence !== 'Verified')
        .map((p) => p.id);
      setSelectedIds(
        priority.length > 0 ? priority : merchantProducts.slice(0, 6).map((p) => p.id)
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        return {
          productId: p.id,
          productName: p.name,
          baseUnit: p.baseUnit,
          expectedQuantity: expected,
          lastVerifiedAt: p.status.lastVerifiedAt,
          countedQuantity: counted,
          discrepancy,
          notes: notesMap[p.id],
        };
      });
  }, [selectedIds, merchantProducts, countedMap, notesMap]);

  const toggleProduct = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async (confirm: boolean) => {
    setSaving(true);
    try {
      await stocktakeService.saveStocktake({
        merchantId: activeMerchant.id,
        title,
        entries,
        confirm,
        sessionId: resumeSessionId,
      });
      showToast({
        variant: 'success',
        title: confirm ? 'Stock count confirmed' : 'Draft stocktake saved',
        description: confirm
          ? 'Counted items are now marked Verified and discrepancies logged.'
          : 'You can return to complete this draft anytime.',
      });
      navigate(ROUTES.STOCKTAKE);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  const countedItemCount = entries.filter((e) => e.countedQuantity !== null).length;

  return (
    <div>
      <PageHeader
        title="New stocktake"
        subtitle="Compare expected quantities against physical shelf counts. Results are recorded neutrally as counted."
        breadcrumbs={[
          { label: 'Stocktake', to: ROUTES.STOCKTAKE },
          { label: 'New stocktake' },
        ]}
      />

      <div className="mb-6 grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Product selection */}
        <div className="min-[1200px]:col-span-4">
          <Card>
            <Input
              label="Session title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-primary)]">
                  Select products to count ({selectedIds.length})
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
              <ul className="max-h-96 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[8px] border border-[var(--border)]">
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
            <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
              Physical counts & discrepancy review
            </h2>

            {entries.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-[var(--text-secondary)]">
                Select one or more products on the left to enter counts.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {entries.map((entry) => (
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
                          Expected: {formatQuantity(entry.expectedQuantity, entry.baseUnit)} • Last
                          verified: {formatDate(entry.lastVerifiedAt)}
                        </p>
                      </div>

                      {entry.discrepancy !== null && (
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
                            : `Counted difference: ${
                                entry.discrepancy > 0
                                  ? `+${entry.discrepancy}`
                                  : entry.discrepancy
                              } ${entry.baseUnit}`}
                        </Badge>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <Input
                          label={`New physical count (${entry.baseUnit})`}
                          type="number"
                          min="0"
                          value={countedMap[entry.productId] ?? ''}
                          onChange={(e) =>
                            setCountedMap((prev) => ({
                              ...prev,
                              [entry.productId]: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="sm:col-span-8">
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
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <Button variant="secondary" onClick={() => handleSave(false)} disabled={saving}>
                Save draft
              </Button>
              <Button
                variant="primary"
                disabled={countedItemCount === 0 || saving}
                onClick={() => setConfirmOpen(true)}
              >
                Confirm count ({countedItemCount})
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => handleSave(true)}
        loading={saving}
        title="Confirm physical stock count"
        consequence={`This will mark ${countedItemCount} counted product(s) as Verified and record Count correction movements for any discrepancies.`}
        confirmLabel="Confirm count"
      />
    </div>
  );
}
