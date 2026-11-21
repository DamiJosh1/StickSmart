import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string;
  error?: string;
  rightAdornment?: React.ReactNode;
}

export function Input({
  label,
  helperText,
  error,
  rightAdornment,
  className = '',
  id,
  required,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-[6px]">
      <label
        htmlFor={inputId}
        className="text-[12px] leading-[16px] font-medium text-[var(--text-primary)]"
      >
        {label}
        {required && <span className="ml-0.5 text-[var(--danger)]" aria-hidden="true">*</span>}
      </label>
      <div className="relative flex items-center">
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          className={`w-full min-h-[44px] md:min-h-[40px] rounded-[8px] border bg-[var(--surface)] px-3 py-2 text-[14px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors disabled:bg-[var(--surface-muted)] disabled:text-[var(--text-secondary)] ${
            error
              ? 'border-[var(--danger)]'
              : 'border-[var(--border)] focus:border-[var(--border-strong)]'
          } ${rightAdornment ? 'pr-10' : ''} ${className}`}
          required={required}
          {...props}
        />
        {rightAdornment && (
          <div className="absolute right-2 flex items-center">{rightAdornment}</div>
        )}
      </div>
      {error ? (
        <p className="text-[12px] leading-[18px] text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-[12px] leading-[18px] text-[var(--text-secondary)]">{helperText}</p>
      ) : null}
    </div>
  );
}
