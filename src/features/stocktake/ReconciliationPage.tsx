import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Textarea } from '../../components/Textarea';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAppStore } from '../../hooks/useAppStore';
import { stocktakeService } from '../../services/stocktakeService';
import { reconciliationService } from '../../services/reconciliationService';
import { ROUTES } from '../../routes/routes';
import { formatDateTime, formatQuantity } from '../../utils/formatters';
import { formatKobo, nairaToKobo, toBusinessDate } from '../../utils/money';
import { useToast } from '../../app/ToastContext';

const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10];

export function ReconciliationPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products, reconciliations } = useAppStore();

  const businessDate = toBusinessDate(new Date().toISOString(), activeMerchant.timezone);
  const previousClosingCash = useMemo(
    () => reconciliationService.getPreviousClosingCashNaira(activeMerchant.id),
    [activeMerchant.id, reconciliations]
  );

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [openingFloat, setOpeningFloat] = useState(
    previousClosingCash > 0 ? String(previousClosingCash) : '10000'
  );
  const [cashWithdrawals, setCashWithdrawals] = useState('0');
  const [countedCashTotal, setCountedCashTotal] = useState('');
  const [showDenomHelper, setShowDenomHelper] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, string>>({});
  const [missedSalesNote, setMissedSalesNote] = useState('');
  const [newReceiptsNote, setNewReceiptsNote] = useState('');
  const [damageLossNote, setDamageLossNote] = useState('');
  const [selectedCounts, setSelectedCounts] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const drawerSummary = useMemo(
    () =>
      reconciliationService.computeCashDrawerSummary(
        activeMerchant.id,
        businessDate,
        Number(openingFloat) || 0,
        Number(cashWithdrawals) || 0
      ),
    [activeMerchant.id, businessDate, openingFloat, cashWithdrawals]
  );

  const denomTotalNaira = useMemo(() => {
    return DENOMINATIONS.reduce(
      (sum, denom) => sum + denom * Math.max(0, Number(denomCounts[denom] || 0)),
      0
    );
  }, [denomCounts]);

  const countedKobo =
    countedCashTotal.trim() !== '' ? nairaToKobo(Number(countedCashTotal) || 0) : null;
  const differenceKobo =
    countedKobo !== null ? countedKobo - drawerSummary.expectedClosingCashKobo : null;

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
        openingFloat: Number(openingFloat) || 0,
        cashWithdrawals: Number(cashWithdrawals) || 0,
        expectedClosingCash: reconciliationService.koboToDisplayNaira(
          drawerSummary.expectedClosingCashKobo
        ),
        countedCashTotal: countedCashTotal.trim() !== '' ? Number(countedCashTotal) : null,
        cashDifference:
          differenceKobo !== null ? reconciliationService.koboToDisplayNaira(differenceKobo) : null,
        counts: countEntries,
        confirm,
      });
      showToast({
        variant: 'success',
        title: confirm ? 'Cash & daily reconciliation saved' : 'Reconciliation draft saved',
        description: confirm
          ? 'Cash count and closing notes recorded with actor and timestamp.'
          : 'Resume when ready.',
      });
      navigate(ROUTES.CLOSEOUT);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Cash drawer reconciliation"
        subtitle="Only physical cash flows are reconciled here. Bank transfers and card payments are listed separately below."
        breadcrumbs={[
          { label: 'Daily closeout', to: ROUTES.CLOSEOUT },
          { label: 'Cash reconciliation' },
        ]}
      />

      {/* 1. Cash Drawer Breakdown (Page 38) */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              1. Physical cash drawer calculation ({businessDate})
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Formula: Opening float + Confirmed cash sales &amp; repayments − Cash expenses − Cash refunds − Owner withdrawals
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowDenomHelper((v) => !v)}
          >
            {showDenomHelper ? 'Hide cash note counter' : 'Count notes by denomination'}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Input
            label={`Opening cash float (${activeMerchant.currency})`}
            type="number"
            min="0"
            value={openingFloat}
            onChange={(e) => setOpeningFloat(e.target.value)}
          />
          <Input
            label={`Owner cash withdrawals (${activeMerchant.currency})`}
            type="number"
            min="0"
            value={cashWithdrawals}
            onChange={(e) => setCashWithdrawals(e.target.value)}
            helperText="Recorded separately — never treated as a business expense."
          />
          <Input
            label={`Actual counted cash (${activeMerchant.currency})`}
            type="number"
            min="0"
            placeholder="Enter counted cash"
            value={countedCashTotal}
            onChange={(e) => setCountedCashTotal(e.target.value)}
          />
        </div>

        {showDenomHelper && (
          <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                Naira note denomination helper
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-semibold tabular-nums">
                  Counted: {formatKobo(nairaToKobo(denomTotalNaira), activeMerchant.currency)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => setCountedCashTotal(String(denomTotalNaira))}
                >
                  Use this total
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
              {DENOMINATIONS.map((denom) => (
                <Input
                  key={denom}
                  label={`₦${denom.toLocaleString()} qty`}
                  type="number"
                  min="0"
                  placeholder="0"
                  value={denomCounts[denom] ?? ''}
                  onChange={(e) =>
                    setDenomCounts((prev) => ({ ...prev, [denom]: e.target.value }))
                  }
                />
              ))}
            </div>
          </div>
        )}

        {/* Exact reconciliation ledger summary */}
        <dl className="mt-5 divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4 text-[13px]">
          <div className="flex justify-between py-2.5">
            <dt className="text-[var(--text-secondary)]">Opening cash float</dt>
            <dd className="font-medium tabular-nums">
              {formatKobo(drawerSummary.openingFloatKobo, activeMerchant.currency)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[var(--text-secondary)]">+ Confirmed cash sales &amp; repayments</dt>
            <dd className="font-medium tabular-nums">
              +{formatKobo(drawerSummary.cashSalesAndRepaymentsKobo, activeMerchant.currency)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[var(--text-secondary)]">− Cash operating expenses</dt>
            <dd className="font-medium tabular-nums">
              −{formatKobo(drawerSummary.cashExpensesKobo, activeMerchant.currency)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[var(--text-secondary)]">− Cash refunds paid out</dt>
            <dd className="font-medium tabular-nums">
              −{formatKobo(drawerSummary.cashRefundsKobo, activeMerchant.currency)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[var(--text-secondary)]">− Owner cash withdrawals</dt>
            <dd className="font-medium tabular-nums">
              −{formatKobo(drawerSummary.cashWithdrawalsKobo, activeMerchant.currency)}
            </dd>
          </div>
          <div className="flex justify-between py-3 font-semibold text-[var(--text-primary)]">
            <dt>= Expected closing cash</dt>
            <dd className="tabular-nums">
              {formatKobo(drawerSummary.expectedClosingCashKobo, activeMerchant.currency)}
            </dd>
          </div>
          {countedKobo !== null && (
            <>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Actual counted cash</dt>
                <dd className="font-medium tabular-nums">
                  {formatKobo(countedKobo, activeMerchant.currency)}
                </dd>
              </div>
              <div className="flex justify-between py-3 font-semibold">
                <dt>Difference (Counted − Expected)</dt>
                <dd className="tabular-nums">
                  {differenceKobo === 0
                    ? '₦0 (Matches expected)'
                    : formatKobo(differenceKobo!, activeMerchant.currency)}
                </dd>
              </div>
            </>
          )}
        </dl>

        {differenceKobo !== null && differenceKobo !== 0 && (
          <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-[13px]">
            <p className="font-medium text-[var(--text-primary)]">
              A {formatKobo(Math.abs(differenceKobo), activeMerchant.currency)} difference was found
              between expected cash and counted cash.
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Common causes include unrecorded sales or expenses, change given, or counting errors.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.SALES_CATCH_UP)}>
                Catch up on missed sales
              </Button>
              <Button size="sm" variant="secondary" onClick={() => navigate(ROUTES.EXPENSES)}>
                Add an operating expense
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Read-only Bank Transfers list (never mixed with cash) */}
      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              2. Bank transfers today (read-only matching list)
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Shown separately for checking your bank alert history. Never combined into physical cash totals.
            </p>
          </div>
          <Badge variant="neutral">Separate from cash</Badge>
        </div>

        {drawerSummary.bankTransfers.length === 0 ? (
          <p className="py-4 text-[12px] text-[var(--text-secondary)]">
            No confirmed bank transfers recorded for {businessDate}.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] text-[13px]">
            {drawerSummary.bankTransfers.map((tr) => (
              <li key={tr.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-medium text-[var(--text-primary)]">
                    {tr.reference} — {tr.description}
                  </span>
                  <p className="text-[11px] text-[var(--text-tertiary)]">
                    {formatDateTime(tr.recordedAt)}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">
                  {tr.direction === 'out' ? '−' : '+'}
                  {formatKobo(tr.amountKobo, activeMerchant.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Closing notes & optional shelf verification */}
      <Card>
        <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
          3. Closing notes &amp; spot shelf check (optional)
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Textarea
            label="Missed sales notes"
            value={missedSalesNote}
            onChange={(e) => setMissedSalesNote(e.target.value)}
            helperText="Note items sold without logging so counts stay clear."
          />
          <Textarea
            label="Unlogged delivery notes"
            value={newReceiptsNote}
            onChange={(e) => setNewReceiptsNote(e.target.value)}
          />
          <Textarea
            label="Damage or loss notes"
            value={damageLossNote}
            onChange={(e) => setDamageLossNote(e.target.value)}
          />
        </div>

        <div className="mt-5 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-3">
          {merchantProducts.slice(0, 5).map((prod) => (
            <div
              key={prod.id}
              className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-[13px] font-medium text-[var(--text-primary)]">{prod.name}</p>
                <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                  Expected: {formatQuantity(prod.expectedQuantity, prod.baseUnit)}
                </p>
              </div>
              <div className="w-full sm:w-44">
                <Input
                  label={`Spot count (${prod.baseUnit})`}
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
            Save cash reconciliation
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => handleSave(true)}
        loading={saving}
        title="Confirm cash reconciliation"
        consequence={`Records who counted, the time, cash drawer summary${
          countEntries.length > 0 ? `, and marks ${countEntries.length} shelf item(s) Verified` : ''
        }.`}
        confirmLabel="Confirm reconciliation"
      />
    </div>
  );
}
