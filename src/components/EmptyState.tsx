import React from 'react';
import { Package } from 'lucide-react';
import { Button } from './Button';

export interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-secondary)]">
        {icon ?? <Package className="h-[18px] w-[18px]" aria-hidden="true" />}
      </div>
      <h3 className="text-[14px] leading-[20px] font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] leading-[18px] text-[var(--text-secondary)]">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button variant="primary" size="md" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
