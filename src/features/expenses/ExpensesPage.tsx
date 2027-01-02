import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, FileText, Plus, RotateCcw, Truck } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { SearchInput } from '../../components/SearchInput';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { expenseService, isStockPurchaseDescription } from '../../services/expenseService';
import type {
  Expense,
  ExpenseCategory,
  PaymentMethod,
  PurchaseFundingSource,
} from '../../types';
import { formatDateTime } from '../../utils/formatters';
import { formatKobo, nairaToKobo, toBusinessDate } from '../../utils/money';
import { readImageAsCompactDataUrl } from '../../utils/imageDataUrl';

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Transportation',
  'Fuel',
  'Electricity',
  'Packaging',
  'Rent',
  'Staff-related operating costs',
  'Repairs',
  'Other',
];

const EXPENSE_PAYMENT_METHODS: Exclude<PaymentMethod, 'Credit / unpaid'>[] = [
  'Cash',
  'Transfer',
  'POS',
  'Other',
];

const EXPENSE_FUNDING_OPTIONS: Array<{ value: '' | PurchaseFundingSource; label: string }> = [
  { value: '', label: 'Shop cash (reduces Cash & Profit)' },
  { value: 'profit', label: 'From shop profit (reduces Cash & Profit left)' },
  { value: 'goods_capital', label: 'From goods capital (reduces Cash & Capital)' },
  { value: 'owner_capital', label: 'From owner personal pocket (outside shop cash)' },
];

function formatExpenseFundingLabel(source?: PurchaseFundingSource): string | null {
  if (source === 'profit') return 'From profit';
  if (source === 'goods_capital') return 'From goods capital';
  if (source === 'owner_capital') return 'Owner money';
  return null;
}

export function ExpensesPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, expenses } = useAppStore();

  const tz = activeMerchant.timezone || 'Africa/Lagos';
  const todayStr = toBusinessDate(new Date(), tz);

  const [category, setCategory] = useState<ExpenseCategory>('Fuel');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<PaymentMethod, 'Credit / unpaid'>>('Cash');
  const [businessDate, setBusinessDate] = useState(todayStr);
  const [fundingSource, setFundingSource] = useState<'' | PurchaseFundingSource>('');
  const [counterparty, setCounterparty] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [isRentAllocation, setIsRentAllocation] = useState(false);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');

  const [error, setError] = useState('');
  const [stockGuardTriggered, setStockGuardTriggered] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dupCandidate, setDupCandidate] = useState<Expense | null>(null);
  const [draftKey, setDraftKey] = useState(() => `exp_form_${Date.now()}`);

  // Reversal edit state
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState<ExpenseCategory>('Fuel');
  const [editMethod, setEditMethod] =
    useState<Exclude<PaymentMethod, 'Credit / unpaid'>>('Cash');
  const [editFundingSource, setEditFundingSource] = useState<'' | PurchaseFundingSource>('');
  const [editCounterparty, setEditCounterparty] = useState('');
  const [editReason, setEditReason] = useState('');

  const merchantExpenses = useMemo(
    () => expenses.filter((e) => e.merchantId === activeMerchant.id),
    [expenses, activeMerchant.id]
  );

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchantExpenses.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false;
      if (methodFilter !== 'all' && e.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [merchantExpenses, search, catFilter, methodFilter]);

  const categorySubtotals = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const e of filteredExpenses) {
      if (e.recordStatus === 'Reversed' || e.recordStatus === 'Cancelled') continue;
      map.set(e.category, (map.get(e.category) ?? 0) + nairaToKobo(e.amount));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const totalKobo = useMemo(
    () => categorySubtotals.reduce((acc, [, val]) => acc + val, 0),
    [categorySubtotals]
  );

  const submitExpenseInternal = async (forceDuplicate = false) => {
    setError('');
    setStockGuardTriggered(false);

    if (isStockPurchaseDescription(description)) {
      setStockGuardTriggered(true);
      setError(
        'Stock purchases belong in Receive Stock, not Operating Expenses, so your stock counts and cost of goods remain accurate.'
      );
      return;
    }

    const numAmount = Number(amount);
    if (!description.trim() || Number.isNaN(numAmount) || numAmount <= 0) {
      setError('Enter a description and an amount greater than ₦0.');
      return;
    }

    if (!forceDuplicate) {
      const dup = expenseService.findRecentDuplicate(activeMerchant.id, category, numAmount);
      if (dup) {
        setDupCandidate(dup);
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await expenseService.createExpense({
        merchantId: activeMerchant.id,
        category,
        description,
        amount: numAmount,
        paymentMethod,
        businessDate,
        fundingSource: fundingSource || undefined,
        counterparty: counterparty.trim() || undefined,
        receiptAttachmentName: receiptName || undefined,
        receiptPreviewUrl: receiptUrl || undefined,
        isMonthlyRentAllocation: isRentAllocation,
        idempotencyKey: draftKey,
      });

      setDescription('');
      setAmount('');
      setFundingSource('');
      setCounterparty('');
      setReceiptName('');
      setReceiptUrl('');
      setIsRentAllocation(false);
      setDraftKey(`exp_form_${Date.now()}`);
      setDupCandidate(null);
      showToast({
        variant: 'success',
        title: created.syncState === 'Pending sync' ? 'Expense saved offline' : 'Expense recorded',
        description: `${created.reference} (${formatKobo(nairaToKobo(created.amount), activeMerchant.currency)})`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAllocateDailyRent = () => {
    const monthlyRent = activeMerchant.preferences.monthlyRentAllocationNaira ?? 150000;
    const dailyShare = Math.round(monthlyRent / 30);
    setCategory('Rent');
    setDescription(`Daily rent allocation (₦${monthlyRent.toLocaleString()} / 30 days)`);
    setAmount(String(dailyShare));
    setIsRentAllocation(true);
  };

  const handleConfirmReversalEdit = async () => {
    if (!editingExpense) return;
    try {
      await expenseService.reverseAndReplaceExpense(editingExpense.id, {
        category: editCategory,
        description: editDesc,
        amount: Number(editAmount),
        paymentMethod: editMethod,
        fundingSource: editFundingSource || undefined,
        counterparty: editCounterparty.trim() || undefined,
        reason: editReason || 'Amount or category corrected',
      });
      showToast({
        variant: 'success',
        title: 'Expense amended via reversal',
        description: `Reversed ${editingExpense.reference} and recorded replacement entry.`,
      });
      setEditingExpense(null);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Amendment blocked',
        description: err instanceof Error ? err.message : 'Invalid correction.',
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Operating expenses"
        subtitle="Track day-to-day running costs separately from inventory stock purchases."
        actions={
          <Button
            variant="secondary"
            leftIcon={<Truck className="h-4 w-4" />}
            onClick={() => navigate(ROUTES.PURCHASES_NEW)}
          >
            Buying stock? Receive stock
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Record Operating Expense */}
        <div className="lg:col-span-5">
          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Record expense
              </h2>
              <Button variant="tertiary" size="sm" onClick={handleAllocateDailyRent}>
                Allocate monthly rent
              </Button>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Do not enter stock purchases for resale here, use Receive Stock for goods bought.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[12px] text-[var(--danger)]"
              >
                <p className="font-medium">{error}</p>
                {stockGuardTriggered && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2"
                    onClick={() => navigate(ROUTES.PURCHASES_NEW)}
                  >
                    Go to Receive Stock
                  </Button>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitExpenseInternal(false);
              }}
              className="mt-4 space-y-3.5"
            >
              <Select
                label="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />

              <Input
                label="Description"
                placeholder="e.g. Generator fuel 10L, nylon bags, NEPA bill"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={`Amount (${activeMerchant.currency})`}
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
                <Select
                  label="Payment method"
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'>)
                  }
                  options={EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Taken from (money bucket)"
                  value={fundingSource}
                  onChange={(e) => setFundingSource(e.target.value as '' | PurchaseFundingSource)}
                  options={EXPENSE_FUNDING_OPTIONS}
                />
                <Input
                  label="Paid to (optional)"
                  placeholder="e.g. NEPA, Mechanic, Alhaji Musa"
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                />
              </div>
              {fundingSource === '' && (
                <p className="rounded-[8px] bg-[var(--app-bg)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  Deducts from your <strong>Cash Available</strong> (chosen payment method) and reduces your <strong>Profit</strong>. Does not touch Capital.
                </p>
              )}
              {fundingSource === 'profit' && (
                <p className="rounded-[8px] bg-[var(--app-bg)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  Deducts from your <strong>Cash Available</strong> and reduces the <strong>Profit bucket</strong> left to spend.
                </p>
              )}
              {fundingSource === 'goods_capital' && (
                <p className="rounded-[8px] bg-[var(--app-bg)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  Deducts directly from your <strong>Cash Available</strong> and <strong>Capital Remaining</strong>, leaving your profit bucket untouched.
                </p>
              )}
              {fundingSource === 'owner_capital' && (
                <p className="rounded-[8px] bg-[var(--app-bg)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  Paid from your personal pocket outside the shop, so shop cash drawer is not reduced.
                </p>
              )}

              <Input
                label="Business date"
                type="date"
                value={businessDate}
                onChange={(e) => setBusinessDate(e.target.value)}
                helperText={businessDate !== todayStr ? 'Will be tagged as Late entry.' : undefined}
              />

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                  Receipt photo
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setReceiptName(file.name);
                      void readImageAsCompactDataUrl(file).then((dataUrl) => {
                        setReceiptUrl(dataUrl ?? '');
                      });
                    }
                  }}
                  className="block w-full text-[12px] text-[var(--text-secondary)]"
                />
                {receiptName && (
                  <p className="mt-1 text-[11px] text-[var(--accent)]">Attached: {receiptName}</p>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                leftIcon={<Plus className="h-4 w-4" />}
                className="w-full"
              >
                Save operating expense
              </Button>
            </form>
          </Card>
        </div>

        {/* Right: Subtotals & Expense Ledger */}
        <div className="space-y-4 lg:col-span-7">
          <Card padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Filtered operating expenses total
                </p>
                <p className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(totalKobo, activeMerchant.currency)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categorySubtotals.map(([cat, kobo]) => (
                  <Badge key={cat} variant="neutral">
                    {cat}: {formatKobo(kobo, activeMerchant.currency)}
                  </Badge>
                ))}
              </div>
            </div>
          </Card>

          <Card padding="none">
            <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] p-4">
              <div className="flex-1 min-w-[180px]">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="Search reference or description..."
                />
              </div>
              <select
                aria-label="Filter by category"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px]"
              >
                <option value="all">All categories</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by payment method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px]"
              >
                <option value="all">All methods</option>
                {EXPENSE_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
                No operating expenses match these filters.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredExpenses.map((exp) => {
                  const isReversed = exp.recordStatus === 'Reversed';
                  return (
                    <li
                      key={exp.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px] ${
                        isReversed ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {exp.reference}
                          </span>
                          <Badge variant="neutral">{exp.category}</Badge>
                          <Badge variant={exp.paymentMethod === 'Cash' ? 'warning' : 'neutral'}>
                            {exp.paymentMethod}
                          </Badge>
                          {formatExpenseFundingLabel(exp.fundingSource) && (
                            <Badge variant={exp.fundingSource === 'profit' ? 'success' : 'info'}>
                              {formatExpenseFundingLabel(exp.fundingSource)}
                            </Badge>
                          )}
                          {exp.entryType === 'Late entry' && (
                            <Badge variant="warning">Late entry</Badge>
                          )}
                          {exp.amendedAfterClose && (
                            <Badge variant="warning">Amended after close</Badge>
                          )}
                          {isReversed && <Badge variant="neutral">Reversed</Badge>}
                          {exp.syncState === 'Pending sync' && (
                            <Badge variant="warning">Pending sync</Badge>
                          )}
                        </div>
                        <p className="mt-1 text-[13px] text-[var(--text-primary)]">
                          {exp.description}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                          Business date: {exp.businessDate} • By {exp.recordedBy} ({formatDateTime(exp.recordedAt)})
                          {exp.counterparty && (
                            <span className="ml-2 font-medium text-[var(--text-secondary)]">
                              • Paid to: {exp.counterparty}
                            </span>
                          )}
                          {exp.receiptAttachmentName && (
                            <span className="ml-2 inline-flex items-center gap-1 text-[var(--accent)]">
                              <FileText className="h-3 w-3" /> {exp.receiptAttachmentName}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`font-semibold tabular-nums ${
                            exp.amount < 0 ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {formatKobo(nairaToKobo(exp.amount), activeMerchant.currency)}
                        </span>
                        {!isReversed && !exp.reversalOf && (
                          <Button
                            variant="tertiary"
                            size="sm"
                            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setEditingExpense(exp);
                              setEditCategory(exp.category);
                              setEditDesc(exp.description);
                              setEditAmount(String(exp.amount));
                              setEditMethod(exp.paymentMethod);
                              setEditFundingSource(exp.fundingSource ?? '');
                              setEditCounterparty(exp.counterparty ?? '');
                              setEditReason('');
                            }}
                          >
                            Amend
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {/* Duplicate Confirmation */}
      <ConfirmDialog
        open={Boolean(dupCandidate)}
        onClose={() => setDupCandidate(null)}
        onConfirm={() => void submitExpenseInternal(true)}
        title="Possible duplicate expense"
        consequence={
          dupCandidate
            ? `You already entered ${formatKobo(nairaToKobo(dupCandidate.amount), activeMerchant.currency)} for ${dupCandidate.category} (${dupCandidate.reference}) in the last 2 minutes. Save this second entry too?`
            : ''
        }
        confirmLabel="Yes, record both"
      />

      {/* Reversal-based Amendment Modal */}
      <Modal
        open={Boolean(editingExpense)}
        onClose={() => setEditingExpense(null)}
        title="Amend expense (reversal & replacement)"
        description="To keep audit logs clean, the original entry is reversed and a corrected entry is added."
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingExpense(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleConfirmReversalEdit}>
              Confirm reversal & update
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3 text-[12px]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
            <span>
              Original record <strong>{editingExpense?.reference}</strong> will be marked Reversed.
            </span>
          </div>
          <Select
            label="Corrected category"
            value={editCategory}
            onChange={(e) => setEditCategory(e.target.value as ExpenseCategory)}
            options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
          <Input
            label="Corrected description"
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={`Corrected amount (${activeMerchant.currency})`}
              type="number"
              min="1"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
            />
            <Select
              label="Payment method"
              value={editMethod}
              onChange={(e) =>
                setEditMethod(e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'>)
              }
              options={EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Taken from"
              value={editFundingSource}
              onChange={(e) => setEditFundingSource(e.target.value as '' | PurchaseFundingSource)}
              options={EXPENSE_FUNDING_OPTIONS}
            />
            <Input
              label="Paid to (optional)"
              value={editCounterparty}
              onChange={(e) => setEditCounterparty(e.target.value)}
            />
          </div>
          <Input
            label="Reason for amendment"
            placeholder="e.g. Typed 10,500 instead of 1,050"
            value={editReason}
            onChange={(e) => setEditReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
