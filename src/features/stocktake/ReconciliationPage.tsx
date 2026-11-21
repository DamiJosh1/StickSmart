import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Textarea } from '../../components/Textarea';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAppStore } from '../../hooks/useAppStore';
import { stocktakeService } from '../../services/stocktakeService';
import { ROUTES } from '../../routes/routes';
import { formatQuantity } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';

export function ReconciliationPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [missedSalesNote, setMissedSalesNote] = useState('');
  const [newReceiptsNote, setNewReceiptsNote] = useState('');
  const [damageLossNote, setDamageLossNote] = useState('');
  const [countedCashTotal, setCountedCashTotal] = useState('');
  const [selectedCounts, setSelectedCounts] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const countEntries = useMemo(() => {
    return merchantProducts
      .filter((p) => selectedCounts[p.id] !== undefined && selectedCounts[p.id].trim() !== '')
      .map((p) => {
        const counted = Number(selectedCounts[p.id]);
        const expected = p.expectedQuantity;
        return {
          productId: p.id,
          productName: p.name,
          baseUnit: p.baseUnit,
          expectedQuantity: expected,
          lastVerifiedAt: p.status.lastVerifiedAt,
          countedQuantity: counted,
          discrepancy: expected !== null ? counted - expected : null,
        };
      });
  }, [merchantProducts, selectedCounts]);

  const handleSave = async (confirm: boolean) => {
    setSaving(true);
    try {
      await stocktakeService.saveReconciliation({
        merchantId: activeMerchant.id,
        missedSalesNote,
        newReceiptsNote,
        damageLossNote,
        countedCashTotal: countedCashTotal.trim() !== '' ? Number(countedCashTotal) : null,
        counts: countEntries,
        confirm,
      });
      showToast({
        variant: 'success',
        title: confirm ? 'End-of-day reconciliation completed' : 'Reconciliation draft saved',
        description: confirm
          ? `${countEntries.length} counted item(s) marked Verified.`
          : 'Resume when ready.',
      });
      navigate(ROUTES.STOCKTAKE);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="End-of-day reconciliation"
        subtitle="Record missed counter activity and verify key shelf items without guessing product-level sales from cash alone."
        breadcrumbs={[
          { label: 'Stocktake', to: ROUTES.STOCKTAKE },
          { label: 'End-of-day reconciliation' },
        ]}
      />

      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
            1. Closing notes & cash check
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Textarea
              label="Were any sales missed during busy hours?"
              value={missedSalesNote}
              onChange={(e) => setMissedSalesNote(e.target.value)}
              helperText="Note items sold without logging so counts make sense."
            />
            <Textarea
              label="Were any deliveries received without a receipt entry?"
              value={newReceiptsNote}
              onChange={(e) => setNewReceiptsNote(e.target.value)}
            />
            <Textarea
              label="Any damaged, expired, or lost stock?"
              value={damageLossNote}
              onChange={(e) => setDamageLossNote(e.target.value)}
            />
            <div>
              <Input
                label={`Counted cash total (${activeMerchant.currency}, optional)`}
                type="number"
                min="0"
                value={countedCashTotal}
                onChange={(e) => setCountedCashTotal(e.target.value)}
                helperText="Recorded for reference only. Stick Smart never converts a cash total into guessed product sales."
              />
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-[16px] font-semibold text-[var(--text-primary)]">
            2. Selected physical shelf counts
          </h2>
          <p className="mb-4 text-[12px] text-[var(--text-secondary)]">
            Enter physical counts for key products you checked tonight. Leave blank to skip an item.
          </p>

          <div className="divide-y divide-[var(--border-subtle)]">
            {merchantProducts.slice(0, 8).map((prod) => (
              <div
                key={prod.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-[13px] font-medium text-[var(--text-primary)]">{prod.name}</p>
                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    Expected: {formatQuantity(prod.expectedQuantity, prod.baseUnit)}
                  </p>
                </div>
                <div className="w-full sm:w-44">
                  <Input
                    label={`Count (${prod.baseUnit})`}
                    type="number"
                    min="0"
                    value={selectedCounts[prod.id] ?? ''}
                    onChange={(e) =>
                      setSelectedCounts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                    }
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <Button variant="secondary" onClick={() => handleSave(false)} disabled={saving}>
              Save draft
            </Button>
            <Button variant="primary" onClick={() => setConfirmOpen(true)} disabled={saving}>
              Complete reconciliation
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => handleSave(true)}
        loading={saving}
        title="Confirm end-of-day reconciliation"
        consequence={`This records your closing notes and updates ${countEntries.length} physically counted product(s) to Verified.`}
        confirmLabel="Confirm reconciliation"
      />
    </div>
  );
}
