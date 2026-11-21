import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'destructive';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-white border border-transparent hover:bg-[var(--accent-hover)] active:bg-[#0D574F] disabled:opacity-50',
  secondary:
    'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] active:bg-[#E7ECEA] disabled:opacity-50',
  tertiary:
    'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] active:bg-[#E7ECEA] disabled:opacity-50',
  destructive:
    'bg-[var(--danger)] text-white border border-transparent hover:bg-[#AE3732] active:bg-[#962E29] disabled:opacity-50',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] md:min-h-[36px] px-3 py-1.5 text-[13px] leading-[18px]',
  md: 'min-h-[44px] md:min-h-[40px] px-4 py-2 text-[14px] leading-[20px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  leftIcon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-[8px] font-medium transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap select-none ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {loading ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
    </button>
  );
}
