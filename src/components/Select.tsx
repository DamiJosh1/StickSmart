import React, { useId } from 'react';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  helperText?: string;
  error?: string;
}

export function Select({
  label,
  options,
  helperText,
  error,
  className = '',
  id,
  required,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-[6px]">
      <label
        htmlFor={selectId}
        className="text-[12px] leading-[16px] font-medium text-[var(--text-primary)]"
      >
        {label}
        {required && <span className="ml-0.5 text-[var(--danger)]" aria-hidden="true">*</span>}
      </label>
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        required={required}
        className={`w-full min-h-[44px] md:min-h-[40px] rounded-[8px] border bg-[var(--surface)] px-3 py-2 text-[14px] leading-[20px] text-[var(--text-primary)] transition-colors disabled:bg-[var(--surface-muted)] ${
          error
            ? 'border-[var(--danger)]'
            : 'border-[var(--border)] focus:border-[var(--border-strong)]'
        } ${className}`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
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
