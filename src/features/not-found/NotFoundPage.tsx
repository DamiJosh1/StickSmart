import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';

export function NotFoundPage() {
  const navigate = useNavigate();
  const { user } = useAppStore();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--app-bg)] px-4 py-12">
      <Card className="w-full max-w-md text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-secondary)]">
          <FileQuestion className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
          Page not found
        </h1>
        <p className="mt-1.5 text-[13px] leading-[19px] text-[var(--text-secondary)]">
          The page you requested does not exist in Sticksmartix. Check the address or return to your
          workspace.
        </p>
        <div className="mt-5 flex justify-center">
          <Button
            variant="primary"
            onClick={() => navigate(user ? ROUTES.DASHBOARD : ROUTES.LOGIN)}
          >
            {user ? 'Return to overview' : 'Go to sign in'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
