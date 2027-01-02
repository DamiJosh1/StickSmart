import React, { useState } from 'react';
import { Calendar } from 'lucide-react';
import { resolveBusinessDateRange } from '../calculations/dailyBusinessCalculator';
import type { CalculatorDateRange, CalculatorPreset } from '../types';
import { Button } from './Button';
import { Modal } from './Modal';

export interface DateRangeSelectorProps {
  value: CalculatorDateRange;
  onChange: (next: CalculatorDateRange) => void;
  timezone?: string;
  weekStartsOn?: 'Monday' | 'Sunday';
}

const PRESETS: { key: CalculatorPreset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This week' },
  { key: 'last_7_days', label: 'Last 7 days' },
  { key: 'custom', label: 'Custom' },
];

export function DateRangeSelector({
  value,
  onChange,
  timezone = 'Africa/Lagos',
  weekStartsOn = 'Monday',
}: DateRangeSelectorProps) {
  const resolved = resolveBusinessDateRange(
    value.preset,
    timezone,
    weekStartsOn,
    value.customStartDate,
    value.customEndDate
  );

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [startDraft, setStartDraft] = useState(value.customStartDate || resolved.startDate);
  const [endDraft, setEndDraft] = useState(value.customEndDate || resolved.endDate);

  const handlePresetClick = (preset: CalculatorPreset) => {
    if (preset === 'custom') {
      setStartDraft(value.customStartDate || resolved.startDate);
      setEndDraft(value.customEndDate || resolved.endDate);
      setCustomModalOpen(true);
      return;
    }
    onChange({ preset });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="group"
        aria-label="Business date period"
        className="inline-flex flex-wrap items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-1"
      >
        {PRESETS.map((p) => {
          const active = value.preset === p.key;
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => handlePresetClick(p.key)}
              aria-pressed={active}
              className={`min-h-[34px] rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              {p.key === 'custom' ? (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{p.label}</span>
                </span>
              ) : (
                p.label
              )}
            </button>
          );
        })}
      </div>
      <p className="text-[12px] text-[var(--text-secondary)]">
        Showing: <span className="font-medium text-[var(--text-primary)]">{resolved.labelInWords}</span>{' '}
        ({timezone})
      </p>

      <Modal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        title="Custom date range"
        description={`Dates use your shop timezone (${timezone}).`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCustomModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onChange({
                  preset: 'custom',
                  customStartDate: startDraft,
                  customEndDate: endDraft,
                });
                setCustomModalOpen(false);
              }}
            >
              Apply range
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="calc-custom-start" className="block text-[13px] font-medium text-[var(--text-primary)]">
              From date
            </label>
            <input
              id="calc-custom-start"
              type="date"
              value={startDraft}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                } catch {
                  // Native fallback handles focus
                }
              }}
              onChange={(e) => {
                const nextStart = e.target.value;
                setStartDraft(nextStart);
                if (nextStart && endDraft && nextStart > endDraft) {
                  setEndDraft(nextStart);
                }
              }}
              className="mt-1.5 min-h-[42px] w-full cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[14px] text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label htmlFor="calc-custom-end" className="block text-[13px] font-medium text-[var(--text-primary)]">
              To date
            </label>
            <input
              id="calc-custom-end"
              type="date"
              value={endDraft}
              min={startDraft || undefined}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                } catch {
                  // Native fallback handles focus
                }
              }}
              onChange={(e) => setEndDraft(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[14px] text-[var(--text-primary)]"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
