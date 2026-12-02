import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Wallet } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { SearchInput } from '../../components/SearchInput';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { buildSaleDetailRoute, ROUTES } from '../../routes/routes';
import { creditService, type CreditAccountSummary } from '../../services/creditService';
import type { PaymentMethod } from '../../types';
import { formatDate } from '../../utils/formatters';
import { formatKobo, toBusinessDate } from '../../utils/money';

export function CustomerCreditPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, sales, customerPayments } = useAppStore();

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'open' | 'settled'>('open');
  const [activeAccount, setActiveAccount] = useState<CreditAccountSummary | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMethod, setRepayMethod] =
    useState<Exclude<PaymentMethod, 'Credit / unpaid'>>('Cash');
  const [repayNote, setRepayNote] = useState('');
  const [repayKey, setRepayKey] = useState(() => `repay_${Date.now()}`);
  const [repayError, setRepayError] = useState('');
  const [saving, setSaving] = useState(false);

  const accounts = useMemo(
    () => creditService.listCreditAccounts(activeMerchant.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeMerchant.id, sales, customerPayments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (filterStatus === 'open' && a.isSettled) return false;
      if (filterStatus === 'settled' && !a.isSettled) return false;
      if (!q) return true;
      return (
        a.customerLabel.toLowerCase().includes(q) ||
        a.sale.reference.toLowerCase().includes(q)
      );
    });
  }, [accounts, search, filterStatus]);

  const totalOpenKobo = accounts.reduce((acc, a) => acc + a.remainingBalanceKobo, 0);
  const openCount = accounts.filter((a) => !a.isSettled).length;

  const openModalFor = (acc: CreditAccountSummary) => {
    setActiveAccount(acc);
    setRepayAmount(String(acc.remainingBalanceKobo / 100));
    setRepayMethod('Cash');
    setRepayNote('');
    setRepayError('');
    setRepayKey(`repay_${acc.sale.id}_${Date.now()}`);
  };

  const handleRecordRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount) return;
    setRepayError('');
    setSaving(true);
    try {
      await creditService.recordRepayment({
        merchantId: activeMerchant.id,
        saleId: activeAccount.sale.id,
        amount: Number(repayAmount),
        method: repayMethod,
        businessDate: toBusinessDate(new Date(), activeMerchant.timezone),
        notes: repayNote,
        idempotencyKey: repayKey,
      });
      showToast({
        variant: 'success',
        title: 'Repayment recorded',
        description: `Linked to ${activeAccount.sale.reference}. Money collected updated without creating duplicate revenue.`,
      });
      setActiveAccount(null);
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : 'Could not record repayment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Customer credit & repayments"
        subtitle="Track confirmed credit balances owed by customers and collect partial or full repayments."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Customer credit' },
        ]}
        actions={
          <Button variant="primary" onClick={() => navigate(ROUTES.SALES_NEW)}>
            New credit sale
          </Button>
        }
      />

      {/* Top Metrics */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Confirmed open balance</p>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
            {formatKobo(totalOpenKobo, activeMerchant.currency)}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Open credit sales</p>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
            {openCount}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Total repayments logged</p>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
            {customerPayments.filter((p) => p.merchantId === activeMerchant.id).length}
          </p>
        </Card>
      </div>

      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] p-4">
          <div className="w-full sm:w-72">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search customer name or sale ref..."
            />
          </div>
          <div className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5 text-[12px]">
            {(['open', 'settled', 'all'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilterStatus(status)}
                className={`rounded-[6px] px-3 py-1.5 font-medium capitalize cursor-pointer ${
                  filterStatus === status
                    ? 'bg-[var(--surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
            No customer credit accounts match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                  <th className="px-4 py-3 font-medium">Customer & Sale</th>
                  <th className="px-4 py-3 text-right font-medium">Original sale</th>
                  <th className="px-4 py-3 text-right font-medium">Paid so far</th>
                  <th className="px-4 py-3 text-right font-medium">Remaining balance</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((acc) => (
                  <tr key={acc.sale.id}>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-[var(--text-primary)]">{acc.customerLabel}</p>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        <button
                          type="button"
                          onClick={() => navigate(buildSaleDetailRoute(acc.sale.id))}
                          className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {acc.sale.reference}
                        </button>{' '}
                        • {formatDate(acc.sale.recordedAt)}
                        {acc.sale.dueDate && ` • Due ${acc.sale.dueDate}`}
                      </p>
                      {acc.repayments.length > 0 && (
                        <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                          Last payment: {formatKobo(acc.repayments[0].amount * 100, activeMerchant.currency)} via{' '}
                          {acc.repayments[0].method} ({acc.repayments[0].businessDate})
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[var(--text-primary)]">
                      {formatKobo(acc.originalAmountKobo, activeMerchant.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatKobo(acc.paidSoFarKobo, activeMerchant.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatKobo(acc.remainingBalanceKobo, activeMerchant.currency)}
                    </td>
                    <td className="px-4 py-3.5">
                      {acc.isSettled ? (
                        <Badge variant="success">Settled</Badge>
                      ) : (
                        <Badge variant="warning">Confirmed balance</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {acc.isSettled ? (
                        <span className="inline-flex items-center gap-1 text-[12px] text-[var(--success)]">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Paid
                        </span>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<Wallet className="h-3.5 w-3.5" />}
                          onClick={() => openModalFor(acc)}
                        >
                          Record payment
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(activeAccount)}
        onClose={() => setActiveAccount(null)}
        title={`Collect repayment — ${activeAccount?.customerLabel ?? ''}`}
        description={
          activeAccount
            ? `Linked to ${activeAccount.sale.reference} • Remaining balance: ${formatKobo(
                activeAccount.remainingBalanceKobo,
                activeMerchant.currency
              )}`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setActiveAccount(null)}>
              Cancel
            </Button>
            <Button type="submit" form="repay-form" variant="primary" loading={saving}>
              Save repayment
            </Button>
          </>
        }
      >
        <form id="repay-form" onSubmit={handleRecordRepayment} className="space-y-4">
          {repayError && (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[12px] text-[var(--danger)]"
            >
              {repayError}
            </div>
          )}
          <Input
            label={`Amount received (${activeMerchant.currency})`}
            type="number"
            min="1"
            step="any"
            value={repayAmount}
            onChange={(e) => setRepayAmount(e.target.value)}
            required
          />
          <Select
            label="Payment method"
            value={repayMethod}
            onChange={(e) =>
              setRepayMethod(e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'>)
            }
            options={[
              { value: 'Cash', label: 'Cash' },
              { value: 'Transfer', label: 'Transfer' },
              { value: 'POS', label: 'POS' },
              { value: 'Other', label: 'Other' },
            ]}
          />
          <Input
            label="Note (optional)"
            placeholder="e.g. Paid at counter by brother"
            value={repayNote}
            onChange={(e) => setRepayNote(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
}
