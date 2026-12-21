import React from 'react';
import { HelpCircle, ChevronRight } from 'lucide-react';
import type { Kobo } from '../types';
import { formatKobo } from '../utils/money';

export interface MetricTileProps {
  title: string;
  valueKobo: Kobo | null;
  currency: string;
  subtitle: string;
  incompleteReason?: string;
  incompleteValueLabel?: string;
  supportingRecordsLabel?: string;
  explainTitle?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
  onInspectRecords: () => void;
  onExplain: () => void;
  masked?: boolean;
}

export function MetricTile({
  title,
  valueKobo,
  currency,
  subtitle,
  incompleteReason,
  incompleteValueLabel,
  supportingRecordsLabel = 'View supporting records',
  explainTitle = 'How is this calculated?',
  tone = 'neutral',
  onInspectRecords,
  onExplain,
  masked = false,
}: MetricTileProps) {
  const isIncomplete = valueKobo === null;
  const formatted = masked
    ? '••••••'
    : isIncomplete && incompleteValueLabel
    ? incompleteValueLabel
    : formatKobo(valueKobo, currency);

  const valueColorClass = isIncomplete
    ? 'text-[var(--warning)]'
    : tone === 'negative' && valueKobo !== null && valueKobo < 0
    ? 'text-[var(--danger)]'
    : tone === 'positive' && valueKobo !== null && valueKobo > 0
    ? 'text-[var(--accent)]'
    : 'text-[var(--text-primary)]';

  return (
    <div className="group flex flex-col justify-between rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--border-strong)]">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onInspectRecords}
          className="text-left text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {title}
        </button>
        <button
          type="button"
          onClick={onExplain}
          aria-label={`${explainTitle} (${title})`}
          title={explainTitle}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        onClick={onInspectRecords}
        className="mt-2 flex flex-col items-start text-left cursor-pointer"
      >
        <span
          className={`${
            isIncomplete && incompleteValueLabel ? 'text-[17px] leading-[24px]' : 'text-[22px] leading-[28px]'
          } font-semibold tabular-nums tracking-[-0.02em] ${valueColorClass}`}
        >
          {formatted}
        </span>
        <span className="mt-1 text-[12px] leading-[17px] text-[var(--text-secondary)]">
          {isIncomplete && incompleteReason ? incompleteReason : subtitle}
        </span>
        <span className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] opacity-90 group-hover:opacity-100">
          <span>{supportingRecordsLabel}</span>
          <ChevronRight className="h-3 w-3" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
