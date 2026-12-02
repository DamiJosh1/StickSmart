import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { resolveBusinessDateRange } from '../../calculations/dailyBusinessCalculator';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { DateRangeSelector } from '../../components/DateRangeSelector';
import { PageHeader } from '../../components/PageHeader';
import { SearchInput } from '../../components/SearchInput';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { setCalculatorDateRange } from '../../services/calculatorService';
import { buildMerchantTimeline } from '../../services/timelineService';
import type { TimelineEventType } from '../../types';
import { formatDateTime } from '../../utils/formatters';
import { formatKobo } from '../../utils/money';

export function TimelinePage() {
  const navigate = useNavigate();
  const {
    activeMerchant,
    calculatorRange,
    sales,
    unallocatedSales,
    customerPayments,
    purchases,
    expenses,
    refunds,
    stockLosses,
    supplierReturns,
    stocktakes,
    reconciliations,
    closeouts,
  } = useAppStore();

  const [typeFilter, setTypeFilter] = useState<'all' | TimelineEventType>('all');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [groupByHour, setGroupByHour] = useState(false);
  const [search, setSearch] = useState('');

  const allEvents = useMemo(
    () => buildMerchantTimeline(activeMerchant.id),
    [
      activeMerchant.id,
      sales,
      unallocatedSales,
      customerPayments,
      purchases,
      expenses,
      refunds,
      stockLosses,
      supplierReturns,
      stocktakes,
      reconciliations,
      closeouts,
    ]
  );

  const resolved = resolveBusinessDateRange(
    calculatorRange.preset,
    activeMerchant.timezone,
    activeMerchant.preferences.weekStartsOn ?? 'Monday',
    calculatorRange.customStartDate,
    calculatorRange.customEndDate
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEvents.filter((ev) => {
      if (ev.businessDate < resolved.startDate || ev.businessDate > resolved.endDate) return false;
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;
      if (attentionOnly && !ev.needsAttention) return false;
      if (!q) return true;
      return (
        ev.description.toLowerCase().includes(q) ||
        ev.recordedBy.toLowerCase().includes(q) ||
        ev.type.toLowerCase().includes(q)
      );
    });
  }, [allEvents, resolved.startDate, resolved.endDate, typeFilter, attentionOnly, search]);

  const groupedByHour = useMemo(() => {
    if (!groupByHour) return null;
    const map = new Map<string, typeof filtered>();
    for (const ev of filtered) {
      const hr = new Date(ev.recordedAt).toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).slice(0, 2);
      const label = `${ev.businessDate} • ${hr}:00 – ${hr}:59`;
      const arr = map.get(label) ?? [];
      arr.push(ev);
      map.set(label, arr);
    }
    return Array.from(map.entries());
  }, [filtered, groupByHour]);

  return (
    <div>
      <PageHeader
        title="Daily activity timeline"
        subtitle="Chronological stream of sales, receipts, expenses, losses, returns, counts, and closeouts."
        breadcrumbs={[
          { label: 'Overview', to: ROUTES.DASHBOARD },
          { label: 'Activity timeline' },
        ]}
        actions={
          <DateRangeSelector
            value={calculatorRange}
            onChange={setCalculatorDateRange}
            timezone={activeMerchant.timezone}
            weekStartsOn={activeMerchant.preferences.weekStartsOn ?? 'Monday'}
          />
        }
      />

      <Card padding="none">
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] p-4">
          <div className="flex-1 min-w-[200px]">
            <SearchInput value={search} onChange={setSearch} placeholder="Search activity or staff..." />
          </div>
          <select
            aria-label="Filter by event type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | TimelineEventType)}
            className="min-h-[40px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px]"
          >
            <option value="all">All event types</option>
            <option value="Sale">Sales</option>
            <option value="Purchase received">Purchases received</option>
            <option value="Expense">Expenses</option>
            <option value="Customer payment">Credit repayments</option>
            <option value="Stock loss">Stock losses</option>
            <option value="Customer return">Customer returns</option>
            <option value="Supplier return">Supplier returns</option>
            <option value="Stock count">Stock counts</option>
            <option value="Cash reconciliation">Cash reconciliation</option>
            <option value="Closeout">Closeouts</option>
          </select>

          <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={attentionOnly}
              onChange={(e) => setAttentionOnly(e.target.checked)}
              className="rounded border-[var(--border)]"
            />
            Needs attention only
          </label>

          <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={groupByHour}
              onChange={(e) => setGroupByHour(e.target.checked)}
              className="rounded border-[var(--border)]"
            />
            Group by hour
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
            No recorded events match this period and filter.
          </div>
        ) : groupedByHour ? (
          <div className="divide-y divide-[var(--border)]">
            {groupedByHour.map(([groupLabel, items]) => (
              <div key={groupLabel}>
                <div className="bg-[var(--surface-muted)] px-4 py-2 text-[12px] font-semibold text-[var(--text-secondary)]">
                  {groupLabel} ({items.length})
                </div>
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {items.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="neutral">{ev.type}</Badge>
                          {ev.isLateEntry && <Badge variant="warning">Late entry</Badge>}
                          {ev.needsAttention && <Badge variant="warning">Needs attention</Badge>}
                        </div>
                        <p className="mt-1 text-[var(--text-primary)]">{ev.description}</p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                          {formatDateTime(ev.recordedAt)} • {ev.recordedBy}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        {ev.amountKobo !== null && (
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatKobo(ev.amountKobo, activeMerchant.currency)}
                          </span>
                        )}
                        <Button variant="tertiary" size="sm" onClick={() => navigate(ev.sourceRoute)}>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {filtered.map((ev) => (
              <li
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">{ev.type}</Badge>
                    <Badge
                      variant={
                        ev.status === 'Confirmed'
                          ? 'success'
                          : ev.status === 'Cancelled'
                          ? 'neutral'
                          : 'warning'
                      }
                    >
                      {ev.status}
                    </Badge>
                    {ev.isLateEntry && <Badge variant="warning">Late entry</Badge>}
                    {ev.needsAttention && <Badge variant="warning">Needs attention</Badge>}
                  </div>
                  <p className="mt-1 text-[var(--text-primary)]">{ev.description}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                    Business date: {ev.businessDate} • Recorded {formatDateTime(ev.recordedAt)} by{' '}
                    {ev.recordedBy}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {ev.amountKobo !== null && (
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatKobo(ev.amountKobo, activeMerchant.currency)}
                    </span>
                  )}
                  <Button variant="tertiary" size="sm" onClick={() => navigate(ev.sourceRoute)}>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
