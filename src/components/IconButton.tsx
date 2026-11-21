import React from 'react';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: 'default' | 'subtle';
  children: React.ReactNode;
}

export function IconButton({
  label,
  variant = 'default',
  children,
  className = '',
  type = 'button',
  ...props
}: IconButtonProps) {
  const variantStyle =
    variant === 'default'
      ? 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
      : 'border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]';

  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] items-center justify-center rounded-[8px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variantStyle} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
