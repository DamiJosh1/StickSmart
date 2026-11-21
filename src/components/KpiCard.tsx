import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

export interface KpiCardProps {
  title: string;
  value: string | number;
  context: string;
  to: string;
  badge?: React.ReactNode;
  timestamp?: string;
}

export function KpiCard({ title, value, context, to, badge, timestamp }: KpiCardProps) {
  return (
    <Link
      to={to}
      className="group flex flex-col justify-between rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/35"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[12px] leading-[16px] font-medium text-[var(--text-secondary)]">
          {title}
        </span>
        <span className="flex items-center gap-1.5">
          {badge}
          <ArrowUpRight
            className="h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--accent)]"
            aria-hidden="true"
          />
        </span>
      </div>

      <p className="mt-2.5 text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] tabular-nums">
        {value}
      </p>

      <div className="mt-2 flex items-center justify-between gap-2 text-[12px] leading-[16px] text-[var(--text-secondary)]">
        <span className="truncate">{context}</span>
        {timestamp && (
          <span className="shrink-0 text-[11px] text-[var(--text-tertiary)]">{timestamp}</span>
        )}
      </div>
    </Link>
  );
}
