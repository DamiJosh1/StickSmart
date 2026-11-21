import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast } from '../app/ToastContext';
import { IconButton } from './IconButton';

export function ToastViewport() {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2 pl-8 sm:pl-0"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const icon =
          toast.variant === 'success' ? (
            <CheckCircle2 className="h-[18px] w-[18px] text-[var(--success)]" aria-hidden="true" />
          ) : toast.variant === 'error' ? (
            <AlertCircle className="h-[18px] w-[18px] text-[var(--danger)]" aria-hidden="true" />
          ) : (
            <Info className="h-[18px] w-[18px] text-[var(--info)]" aria-hidden="true" />
          );

        return (
          <div
            key={toast.id}
            className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-elevated)]"
          >
            <div className="mt-0.5 shrink-0">{icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-[18px] font-medium text-[var(--text-primary)]">
                {toast.title}
              </p>
              {toast.description && (
                <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                  {toast.description}
                </p>
              )}
            </div>
            <IconButton
              label="Dismiss notification"
              variant="subtle"
              onClick={() => dismissToast(toast.id)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
