import React, { useId } from 'react';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helperText?: string;
  error?: string;
}

export function Textarea({
  label,
  helperText,
  error,
  className = '',
  id,
  required,
  rows = 3,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-[6px]">
      <label
        htmlFor={textareaId}
        className="text-[12px] leading-[16px] font-medium text-[var(--text-primary)]"
      >
        {label}
        {required && <span className="ml-0.5 text-[var(--danger)]" aria-hidden="true">*</span>}
      </label>
      <textarea
        id={textareaId}
        rows={rows}
        aria-invalid={Boolean(error)}
        required={required}
        className={`w-full rounded-[8px] border bg-[var(--surface)] px-3 py-2 text-[14px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors disabled:bg-[var(--surface-muted)] ${
          error
            ? 'border-[var(--danger)]'
            : 'border-[var(--border)] focus:border-[var(--border-strong)]'
        } ${className}`}
        {...props}
      />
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
