import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  Package,
  Plus,
  Receipt,
  RefreshCcw,
  RotateCcw,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { PlanLockCard } from '../../components/PlanLockCard';
import { Select } from '../../components/Select';
import { getReportAccessForPlan } from '../../shared/monetization';
import {
  computeContinuousBalance,
  computePeriodMoneySummary,
  type ReportPeriodKey,
} from '../../calculations/continuousBalance';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { MONEY_ENTRY_LABELS, moneyService } from '../../services/moneyService';
import { formatDate } from '../../utils/formatters';
import { formatKobo } from '../../utils/money';
import { formatMaybeMaskedKobo } from '../../utils/stockValuation';
import { useToast } from '../../app/ToastContext';
import type { MoneyChannel, MoneyEntryType, PurchaseFundingSource } from '../../types';

const PERIOD_OPTIONS: Array<{ id: ReportPeriodKey; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'all', label: 'All time' },
];

const ENTRY_TYPE_OPTIONS: Array<{ value: MoneyEntryType; label: string; hint: string }> = [
  {
    value: 'personal_withdrawal',
    label: 'Personal spend / withdrawal (school fees, party, family)',
    hint: 'For school fees, parties, clothes, bags, shoes, or family needs. Deducts from Cash and either Profit or Capital (never mixed into shop expenses).',
  },
  {
    value: 'profit_added',
    label: 'Extra money / Gift (add to Profit)',
    hint: 'For cash gifts (like party spray/gift money) you want added to your Profit bucket instead of sales or Capital.',
  },
  {
    value: 'capital_added',
    label: 'Add to Capital (new money / gift)',
    hint: 'Fresh owner money or cash gift you want put into your business Capital.',
  },
  {
    value: 'opening_capital',
    label: 'Starting capital',
    hint: 'Optional: enter the cash you started the shop with (overrides auto-tracked goods capital).',
  },
  {
    value: 'capital_withdrawn',
    label: 'Withdraw capital',
    hint: 'Capital permanently taken back by the owner (deducts from Capital & Cash).',
  },
  {
    value: 'reinvested_allocation',
    label: 'Retained / reinvested funds',
    hint: 'Tracks profit set aside to grow the business (does not double-count cash).',
  },
];

const CHANNEL_OPTIONS: Array<{ value: MoneyChannel; label: string }> = [
  { value: 'Cash', label: 'Cash at hand' },
  { value: 'Transfer', label: 'Bank transfer' },
  { value: 'POS', label: 'POS / Card' },
  { value: 'Other', label: 'Other' },
];

const MONEY_FUNDING_OPTIONS: Array<{ value: '' | PurchaseFundingSource; label: string }> = [
  { value: '', label: 'Not specified (uses profit bucket)' },
  { value: 'profit', label: 'From shop profit (reduces profit left)' },
  { value: 'goods_capital', label: 'From goods capital (deducts from Capital)' },
  { value: 'owner_capital', label: 'From owner personal money' },
];

export function MoneyManagementPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    activeMerchant,
    products,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    moneyEntries,
    refunds,
    stockLosses,
    balancesHidden,
    entitlement,
    isSuperAdmin,
    can,
  } = useAppStore();

  const canManageMoney = can('finance.view') || can('expenses.manage');
  const reportAccess = useMemo(
    () =>
      getReportAccessForPlan({
        planId: entitlement.planId,
        isTrialing: entitlement.isTrialing,
        isPaidActive: entitlement.isPaidActive,
        isSuperAdmin,
      }),
    [entitlement.planId, entitlement.isTrialing, entitlement.isPaidActive, isSuperAdmin]
  );

  const [period, setPeriod] = useState<ReportPeriodKey>('monthly');
  const [filterType, setFilterType] = useState<'all' | MoneyEntryType>('all');

  const [entryType, setEntryType] = useState<MoneyEntryType>('capital_added');
  const [amount, setAmount] = useState('');
  const [channel, setChannel] = useState<MoneyChannel>('Cash');
  const [businessDate, setBusinessDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [fundingSource, setFundingSource] = useState<'' | PurchaseFundingSource>('');
  const [accountCredited, setAccountCredited] = useState(true);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const mId = activeMerchant.id;
  const currency = activeMerchant.currency;

  const merchantData = useMemo(
    () => ({
      products: products.filter((p) => p.merchantId === mId),
      sales: sales.filter((s) => s.merchantId === mId),
      unallocatedSales: unallocatedSales.filter((u) => u.merchantId === mId),
      customerPayments: customerPayments.filter((c) => c.merchantId === mId),
      purchases: purchases.filter((p) => p.merchantId === mId),
      expenses: expenses.filter((e) => e.merchantId === mId),
      moneyEntries: moneyEntries.filter((e) => e.merchantId === mId),
      refunds: refunds.filter((r) => r.merchantId === mId),
      stockLosses: stockLosses.filter((l) => l.merchantId === mId),
      timezone: activeMerchant.timezone || 'Africa/Lagos',
      weekStartsOn: activeMerchant.preferences.weekStartsOn ?? 'Monday',
      stockLossReducesOperatingResult: Boolean(
        activeMerchant.preferences.stockLossReducesOperatingResult
      ),
    }),
    [
      mId,
      products,
      sales,
      unallocatedSales,
      customerPayments,
      purchases,
      expenses,
      moneyEntries,
      refunds,
      stockLosses,
      activeMerchant.timezone,
      activeMerchant.preferences.weekStartsOn,
      activeMerchant.preferences.stockLossReducesOperatingResult,
    ]
  );

  const continuous = useMemo(
    () => computeContinuousBalance(merchantData),
    [merchantData]
  );

  const periodReport = useMemo(
    () => computePeriodMoneySummary(merchantData, period),
    [merchantData, period]
  );

  const filteredEntries = useMemo(() => {
    const base = merchantData.moneyEntries;
    if (filterType === 'all') return base;
    return base.filter((e) => e.type === filterType);
  }, [merchantData.moneyEntries, filterType]);

  const activeTypeInfo = ENTRY_TYPE_OPTIONS.find((opt) => opt.value === entryType);

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    if (!reason.trim()) {
      setError('Enter a clear reason (for example: Owner top-up, Family upkeep, or Opening shop cash).');
      return;
    }
    setSubmitting(true);
    try {
      await moneyService.createEntry({
        merchantId: mId,
        type: entryType,
        amount: parsedAmount,
        channel,
        reason: reason.trim(),
        counterparty: counterparty.trim() || undefined,
        fundingSource: fundingSource || undefined,
        accountCredited:
          entryType === 'opening_capital' ||
          entryType === 'capital_added' ||
          entryType === 'profit_added'
            ? accountCredited
            : undefined,
        note: note.trim() || undefined,
        businessDate,
      });
      setAmount('');
      setReason('');
      setCounterparty('');
      setFundingSource('');
      setAccountCredited(true);
      setNote('');
      showToast({
        variant: 'success',
        title: `${MONEY_ENTRY_LABELS[entryType]} saved`,
        description: 'Your continuous running balances updated immediately.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (id: string) => {
    setReversingId(id);
    try {
      await moneyService.reverseEntry(id, 'Corrected by owner');
      showToast({
        variant: 'info',
        title: 'Entry reversed',
        description: 'A reversal line was added so your history stays auditable.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not reverse entry',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setReversingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Money Management & Capital"
        subtitle="Continuous running balances that never reset at end of day, week, or month. Keep goods worth, cash, capital, profit, expenses, and personal withdrawals strictly separate."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Truck className="h-4 w-4" />}
              onClick={() => navigate(ROUTES.PURCHASES_NEW)}
            >
              Restock goods
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Receipt className="h-4 w-4" />}
              onClick={() => navigate(ROUTES.EXPENSES)}
            >
              Expenses
            </Button>
          </div>
        }
      />

      {/* Continuous Never-Resetting Core Balances */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Card>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <Package className="h-4 w-4 text-[var(--accent)]" />
            <span>Total Worth of Goods</span>
          </div>
          <p className="mt-2 text-[20px] font-semibold tabular-nums text-[var(--text-primary)]">
            {formatMaybeMaskedKobo(
              continuous.stockValuation.retailValueKobo ?? continuous.stockValuation.primaryValueKobo,
              currency,
              balancesHidden,
              { incompleteLabel: 'Add stock' }
            )}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            Cost value:{' '}
            <strong className="text-[var(--text-primary)]">
              {formatMaybeMaskedKobo(
                continuous.stockValuation.costValueKobo,
                currency,
                balancesHidden,
                { incompleteLabel: 'Not set' }
              )}
            </strong>
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <Wallet className="h-4 w-4 text-[var(--accent)]" />
            <span>Total Cash Available</span>
          </div>
          <p
            className={`mt-2 text-[20px] font-semibold tabular-nums ${
              continuous.availableCash.totalKobo < 0
                ? 'text-[var(--danger)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {formatMaybeMaskedKobo(continuous.availableCash.totalKobo, currency, balancesHidden)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            Cash {formatMaybeMaskedKobo(continuous.availableCash.cashKobo, currency, balancesHidden, { compact: true })} · Bank{' '}
            {formatMaybeMaskedKobo(continuous.availableCash.transferKobo, currency, balancesHidden, { compact: true })} · POS{' '}
            {formatMaybeMaskedKobo(continuous.availableCash.posKobo, currency, balancesHidden, { compact: true })}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <Building2 className="h-4 w-4 text-[var(--accent)]" />
            <span>Capital Remaining</span>
          </div>
          <p className="mt-2 text-[20px] font-semibold tabular-nums text-[var(--text-primary)]">
            {continuous.hasRecordedCapital
              ? formatMaybeMaskedKobo(continuous.remainingCapitalKobo, currency, balancesHidden)
              : 'Not recorded'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            {continuous.hasRecordedCapital
              ? continuous.capitalIsAutoTracked
                ? `Auto from goods · Out ${formatMaybeMaskedKobo(continuous.totalCapitalOutKobo, currency, balancesHidden, { compact: true })}`
                : `In ${formatMaybeMaskedKobo(continuous.totalCapitalInKobo, currency, balancesHidden, { compact: true })} · Out ${formatMaybeMaskedKobo(continuous.totalCapitalOutKobo, currency, balancesHidden, { compact: true })}`
              : 'Auto-tracks when you buy goods'}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <TrendingUp className="h-4 w-4 text-[var(--success)]" />
            <span>Total Profit</span>
          </div>
          <p
            className={`mt-2 text-[20px] font-semibold tabular-nums ${
              continuous.totalProfitKobo === null
                ? 'text-[var(--text-secondary)]'
                : continuous.totalProfitKobo < 0
                ? 'text-[var(--danger)]'
                : 'text-[var(--success)]'
            }`}
          >
            {continuous.totalProfitKobo !== null
              ? formatMaybeMaskedKobo(continuous.totalProfitKobo, currency, balancesHidden)
              : 'Set cost prices'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            Separate from cash &amp; capital
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <Receipt className="h-4 w-4 text-[var(--danger)]" />
            <span>Operating Expenses</span>
          </div>
          <p className="mt-2 text-[20px] font-semibold tabular-nums text-[var(--danger)]">
            {formatMaybeMaskedKobo(continuous.totalExpensesKobo, currency, balancesHidden)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            {continuous.expenseCount} record(s) · Withdrawals:{' '}
            {formatMaybeMaskedKobo(continuous.personalWithdrawalsKobo, currency, balancesHidden, { compact: true })}
          </p>
        </Card>
      </div>

      {/* Record Money Entry + Live Channel & Funding Split */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card className="xl:col-span-6">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Record Capital, Withdrawal, or Reinvestment
            </h2>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Record school fees, party spending (aso ebi, clothes, bag, shoes), gifts received, or capital changes.
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEntryType('personal_withdrawal');
                setFundingSource('profit');
                if (!reason.trim()) setReason("Children's school fees");
              }}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              School fees / Family
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('personal_withdrawal');
                setFundingSource('profit');
                if (!reason.trim()) setReason('Party / event (clothes, bag, shoes)');
              }}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              Party / Event
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('profit_added');
                setAccountCredited(true);
                if (!reason.trim()) setReason('Gift / money received at party');
              }}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              Gift → Profit
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('capital_added');
                setAccountCredited(true);
                if (!reason.trim()) setReason('Gift / money received at party');
              }}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              Gift → Capital
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--danger)]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSaveEntry} className="mt-4 space-y-3.5">
            <Select
              label="Entry type"
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as MoneyEntryType)}
              options={ENTRY_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
            {activeTypeInfo && (
              <p className="rounded-[8px] bg-[var(--app-bg)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
                {activeTypeInfo.hint}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={`Amount (${currency})`}
                type="number"
                min="1"
                step="0.01"
                inputMode="decimal"
                placeholder="e.g. 50000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
              <Select
                label="Payment channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as MoneyChannel)}
                options={CHANNEL_OPTIONS}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Date"
                type="date"
                value={businessDate}
                onChange={(e) => setBusinessDate(e.target.value)}
                required
              />
              <Input
                label="Reason"
                placeholder={
                  entryType === 'personal_withdrawal'
                    ? 'e.g. School fees, party clothes, bag, shoes'
                    : entryType === 'profit_added'
                    ? 'e.g. Cash gift at wedding party'
                    : entryType === 'capital_added' || entryType === 'opening_capital'
                    ? 'e.g. Initial shop funds or gift for capital'
                    : 'e.g. Set aside for December restock'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={
                  entryType === 'opening_capital' ||
                  entryType === 'capital_added' ||
                  entryType === 'profit_added'
                    ? 'Received from (optional)'
                    : 'Paid to / Event (optional)'
                }
                placeholder={
                  entryType === 'opening_capital' ||
                  entryType === 'capital_added' ||
                  entryType === 'profit_added'
                    ? 'e.g. Uncle, Friend at party, Partner'
                    : 'e.g. School, Tailor, Sister wedding'
                }
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
              />
              {(entryType === 'personal_withdrawal' || entryType === 'capital_withdrawn') ? (
                <Select
                  label="Taken from (money bucket)"
                  value={fundingSource}
                  onChange={(e) => setFundingSource(e.target.value as '' | PurchaseFundingSource)}
                  options={MONEY_FUNDING_OPTIONS}
                />
              ) : (
                <Input
                  label="Extra note (optional)"
                  placeholder="Optional details (e.g. bag ₦15k, shoe ₦20k)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </div>

            {(entryType === 'opening_capital' ||
              entryType === 'capital_added' ||
              entryType === 'profit_added') && (
              <label className="flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] px-3 py-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={accountCredited}
                  onChange={(e) => setAccountCredited(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)]"
                />
                <span>Money was added into the shop cash box / bank account</span>
              </label>
            )}

            {(entryType === 'personal_withdrawal' || entryType === 'capital_withdrawn') && (
              <Input
                label="Extra note (optional)"
                placeholder="Optional reference or details"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}

            <div className="flex justify-end pt-1">
              <Button type="submit" variant="primary" loading={submitting} disabled={!canManageMoney}>
                Save entry
              </Button>
            </div>
          </form>
        </Card>

        <Card className="xl:col-span-6">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Where Your Business Money Sits (All-Time)
          </h2>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Continuous balances across every payment channel and restock funding source.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <Banknote className="h-3.5 w-3.5 text-[var(--accent)]" />
                Cash at hand
              </p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.cashKobo, currency, balancesHidden)}
              </p>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Bank transfer balance</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.transferKobo, currency, balancesHidden)}
              </p>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">POS / Card balance</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.availableCash.posKobo, currency, balancesHidden)}
              </p>
            </div>
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Personal withdrawals</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums text-amber-700">
                {formatMaybeMaskedKobo(continuous.personalWithdrawalsKobo, currency, balancesHidden)}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-3 text-[12px]">
            <p className="font-semibold text-[var(--text-primary)]">Restocks by funding source</p>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Goods capital (sales money)</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.restocksFromCapitalKobo, currency, balancesHidden)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Paid from shop profit</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMaybeMaskedKobo(continuous.restocksFromProfitKobo, currency, balancesHidden)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">New owner capital brought in</span>
              <span className="font-semibold tabular-nums text-emerald-700">
                {formatMaybeMaskedKobo(continuous.restocksFromOwnerCapitalKobo, currency, balancesHidden)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Supplier credit (unpaid)</span>
              <span className="font-semibold tabular-nums text-amber-700">
                {formatMaybeMaskedKobo(continuous.restocksOnCreditKobo, currency, balancesHidden)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
              <span className="text-[var(--text-secondary)]">Reinvested profit allocations</span>
              <span className="font-semibold tabular-nums text-[var(--accent)]">
                {formatMaybeMaskedKobo(continuous.reinvestedAllocationsKobo, currency, balancesHidden)}
              </span>
            </div>
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
              <p className="font-semibold text-[var(--text-primary)]">How sales split (Capital vs Profit)</p>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Total sales made</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatMaybeMaskedKobo(continuous.netSalesRevenueKobo, currency, balancesHidden)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Capital back from sold goods (cost)</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatMaybeMaskedKobo(continuous.knownCogsKobo, currency, balancesHidden)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Profit made from sales (gain)</span>
                <span className="font-semibold tabular-nums text-emerald-700">
                  {continuous.grossProfitKobo !== null
                    ? formatMaybeMaskedKobo(continuous.grossProfitKobo, currency, balancesHidden)
                    : 'Set cost prices'}
                </span>
              </div>
              {continuous.profitAddedKobo > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Extra money / gifts added to Profit (+)</span>
                  <span className="font-semibold tabular-nums text-emerald-700">
                    +{formatMaybeMaskedKobo(continuous.profitAddedKobo, currency, balancesHidden)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Profit bucket left to spend</span>
                <span className="font-semibold tabular-nums text-[var(--accent)]">
                  {continuous.profitRetainedKobo !== null
                    ? formatMaybeMaskedKobo(continuous.profitRetainedKobo, currency, balancesHidden)
                    : 'Set cost prices'}
                </span>
              </div>
            </div>
            {(continuous.totalCapitalOutKobo > 0 ||
              continuous.capitalAddedFromRestocksKobo > 0 ||
              continuous.autoCapitalFromPurchasesKobo > 0) && (
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                <p className="font-semibold text-[var(--text-primary)]">Direct changes to Capital</p>
                {continuous.autoCapitalFromPurchasesKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Auto capital from goods bought (+)</span>
                    <span className="font-semibold tabular-nums text-emerald-700">
                      +{formatMaybeMaskedKobo(continuous.autoCapitalFromPurchasesKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.capitalAddedFromRestocksKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">New goods paid by owner money (+)</span>
                    <span className="font-semibold tabular-nums text-emerald-700">
                      +{formatMaybeMaskedKobo(continuous.capitalAddedFromRestocksKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.capitalWithdrawnKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Capital withdrawn by owner (−)</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      −{formatMaybeMaskedKobo(continuous.capitalWithdrawnKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.capitalOutFromExpensesKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Expenses paid from capital (−)</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      −{formatMaybeMaskedKobo(continuous.capitalOutFromExpensesKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.capitalOutFromWithdrawalsKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Personal withdrawals from capital (−)</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      −{formatMaybeMaskedKobo(continuous.capitalOutFromWithdrawalsKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
              </div>
            )}
            {(continuous.expensesFromProfitKobo > 0 ||
              continuous.expensesFromCapitalKobo > 0 ||
              continuous.expensesFromOwnerCapitalKobo > 0) && (
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                <p className="font-semibold text-[var(--text-primary)]">Expenses tagged by bucket</p>
                {continuous.expensesFromProfitKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Expenses paid from profit</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      {formatMaybeMaskedKobo(continuous.expensesFromProfitKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.expensesFromCapitalKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Expenses paid from goods capital</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      {formatMaybeMaskedKobo(continuous.expensesFromCapitalKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
                {continuous.expensesFromOwnerCapitalKobo > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Expenses from owner pocket</span>
                    <span className="font-semibold tabular-nums text-[var(--danger)]">
                      {formatMaybeMaskedKobo(continuous.expensesFromOwnerCapitalKobo, currency, balancesHidden)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Period Financial Report (Daily / Weekly / Monthly / Yearly / All time) */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Financial Report by Period
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {periodReport.label} · Running totals above never reset.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[32px] rounded-[7px] px-3 text-[12px] font-medium cursor-pointer ${
                  period === opt.id
                    ? 'bg-[var(--surface)] font-semibold text-[var(--accent)] shadow-[0_1px_2px_rgba(23,33,47,0.06)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <PlanLockCard
          locked={
            (reportAccess === 'free_preview' && period !== 'daily') ||
            (reportAccess === 'starter_80' && (period === 'yearly' || period === 'all'))
          }
          requiredPlanLabel={reportAccess === 'free_preview' ? 'Paid plan required' : 'Growth / Business'}
          title={
            reportAccess === 'free_preview'
              ? 'Pay for a plan to open full period reports'
              : 'Yearly & all-time money reports are locked'
          }
          description={
            reportAccess === 'free_preview'
              ? 'Free view shows today only. Upgrade to see weekly, monthly, yearly, and all-time money flow.'
              : 'Starter includes Daily, Weekly, and Monthly reports. Upgrade to Growth or Business for Yearly and All-time financial reports.'
          }
          ctaLabel={reportAccess === 'free_preview' ? 'See plans' : 'Upgrade to Growth'}
          className="mt-4"
        >
        <div className="grid grid-cols-2 gap-3 p-1 md:grid-cols-4">
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Sales revenue</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
              {formatKobo(periodReport.salesRevenueKobo, currency)}
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)]">{periodReport.saleCount} sale(s)</p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Operating expenses</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--danger)]">
              −{formatKobo(periodReport.operatingExpensesKobo, currency)}
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)]">{periodReport.expenseCount} expense(s)</p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Actual profit / loss</p>
            <p
              className={`mt-1 text-[16px] font-semibold tabular-nums ${
                periodReport.actualProfitKobo === null
                  ? 'text-[var(--text-secondary)]'
                  : periodReport.actualProfitKobo < 0
                  ? 'text-[var(--danger)]'
                  : 'text-emerald-700'
              }`}
            >
              {periodReport.actualProfitKobo !== null
                ? formatKobo(periodReport.actualProfitKobo, currency)
                : 'Add cost prices'}
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)]">Sales − COGS − Expenses</p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Personal withdrawals</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums text-amber-700">
              {formatKobo(periodReport.personalWithdrawalsKobo, currency)}
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)]">{periodReport.withdrawalCount} withdrawal(s)</p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Restocks bought</p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
              {formatKobo(periodReport.restocksTotalKobo, currency)}
            </p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Capital added</p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-emerald-700">
              +{formatKobo(periodReport.capitalAddedKobo, currency)}
            </p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Capital withdrawn</p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-[var(--danger)]">
              −{formatKobo(periodReport.capitalWithdrawnKobo, currency)}
            </p>
          </div>
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--app-bg)] p-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Net cash movement</p>
            <p
              className={`mt-1 text-[15px] font-semibold tabular-nums ${
                periodReport.netCashFlowKobo < 0 ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
              }`}
            >
              {formatKobo(periodReport.netCashFlowKobo, currency)}
            </p>
          </div>
        </div>
        </PlanLockCard>
      </Card>

      {/* Complete Continuous History */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Capital &amp; Withdrawal History
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Every addition, capital withdrawal, personal withdrawal, and reinvestment is preserved permanently.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { value: 'all', label: 'All' },
                { value: 'opening_capital', label: 'Starting' },
                { value: 'capital_added', label: 'Cap. in' },
                { value: 'profit_added', label: 'Gifts → Profit' },
                { value: 'capital_withdrawn', label: 'Cap. out' },
                { value: 'personal_withdrawal', label: 'Personal' },
                { value: 'reinvested_allocation', label: 'Reinvested' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilterType(opt.value)}
                className={`rounded-[7px] border px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  filterType === opt.value
                    ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="mt-4 rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-4 py-8 text-center">
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              No capital or withdrawal records yet
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Use the form above to enter your starting capital, new top-ups, or personal withdrawals.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Type</th>
                  <th className="py-2.5 pr-3">Reason</th>
                  <th className="py-2.5 pr-3">Channel</th>
                  <th className="py-2.5 pr-3 text-right">Amount</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredEntries.map((item) => {
                  const isInflow =
                    item.type === 'opening_capital' ||
                    item.type === 'capital_added' ||
                    item.type === 'profit_added';
                  const isReinvested = item.type === 'reinvested_allocation';
                  const isReversed = item.recordStatus === 'Reversed' || Boolean(item.reversalOf);
                  return (
                    <tr key={item.id} className={isReversed ? 'opacity-65' : ''}>
                      <td className="py-3 pr-3 whitespace-nowrap text-[12px] text-[var(--text-secondary)]">
                        {formatDate(item.businessDate)}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <Badge
                          variant={
                            isReversed
                              ? 'neutral'
                              : isInflow
                              ? 'success'
                              : isReinvested
                              ? 'info'
                              : 'warning'
                          }
                        >
                          <span className="inline-flex items-center gap-1">
                            {isInflow ? (
                              <ArrowDownLeft className="h-3 w-3" />
                            ) : isReinvested ? (
                              <RefreshCcw className="h-3 w-3" />
                            ) : (
                              <ArrowUpRight className="h-3 w-3" />
                            )}
                            {MONEY_ENTRY_LABELS[item.type]}
                          </span>
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-medium text-[var(--text-primary)]">{item.reason}</p>
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          {item.reference} · {item.recordedBy}
                          {item.counterparty ? ` · ${isInflow ? 'From' : 'To'}: ${item.counterparty}` : ''}
                          {item.fundingSource
                            ? ` · ${
                                item.fundingSource === 'profit'
                                  ? 'From profit'
                                  : item.fundingSource === 'owner_capital'
                                  ? 'Owner money'
                                  : 'Goods capital'
                              }`
                            : ''}
                          {isInflow && item.accountCredited === false ? ' · Not in shop account' : ''}
                          {isInflow && item.accountCredited === true ? ' · Added to account' : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-[12px] text-[var(--text-secondary)]">
                        {item.channel === 'Cash' ? 'Cash at hand' : item.channel}
                      </td>
                      <td
                        className={`py-3 pr-3 whitespace-nowrap text-right font-semibold tabular-nums ${
                          isInflow ? 'text-emerald-700' : isReinvested ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                        }`}
                      >
                        {item.amount < 0 ? '−' : isInflow ? '+' : ''}
                        {currency === 'NGN' ? '₦' : `${currency} `}
                        {Math.abs(item.amount).toLocaleString('en-NG')}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {item.recordStatus === 'Confirmed' && !item.reversalOf ? (
                          <button
                            type="button"
                            disabled={reversingId === item.id || !canManageMoney}
                            onClick={() => void handleReverse(item.id)}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Reverse
                          </button>
                        ) : (
                          <span className="text-[11px] text-[var(--text-tertiary)]">
                            {item.reversalOf ? 'Reversal' : 'Reversed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
