import React from 'react';

export type BadgeVariant = 'neutral' | 'teal' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps {
  variant?: BadgeVariant;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

const badgeClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
  teal: 'bg-[var(--accent-pale)] text-[var(--accent)] border-transparent',
  success: 'bg-[var(--success-bg)] text-[var(--success)] border-transparent',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning)] border-transparent',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger)] border-transparent',
  info: 'bg-[var(--info-bg)] text-[var(--info)] border-transparent',
};

export function Badge({ variant = 'neutral', children, icon, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] leading-[16px] font-medium whitespace-nowrap ${badgeClasses[variant]} ${className}`}
    >
      {icon && <span className="inline-flex shrink-0" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
