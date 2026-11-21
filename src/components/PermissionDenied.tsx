import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from './Button';
import { ROUTES } from '../routes/routes';

export function PermissionDenied({
  title = 'Access restricted',
  description = 'Your current role does not have permission to open this page. Ask the business owner if you need access.',
}: {
  title?: string;
  description?: string;
}) {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-lg py-12">
      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-[var(--shadow-card)]">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--warning-bg)] text-[var(--warning)]">
          <ShieldAlert className="h-[18px] w-[18px]" aria-hidden="true" />
        </div>
        <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--text-primary)]">
          {title}
        </h2>
        <p className="mt-1.5 text-[13px] leading-[18px] text-[var(--text-secondary)]">
          {description}
        </p>
        <div className="mt-5">
          <Button variant="secondary" onClick={() => navigate(ROUTES.DASHBOARD)}>
            Return to overview
          </Button>
        </div>
      </div>
    </div>
  );
}
