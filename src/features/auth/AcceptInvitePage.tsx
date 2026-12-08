import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Button } from '../../components/Button';
import { useAppStore } from '../../hooks/useAppStore';
import { authService } from '../../services/authService';
import { teamService } from '../../services/teamService';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, authReady } = useAppStore();

  const invitationId = searchParams.get('invitationId')?.trim() || '';
  const token = searchParams.get('token')?.trim() || '';
  const hasValidParams = Boolean(invitationId && token);

  const [accepting, setAccepting] = useState(false);
  const [resending, setResending] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [error, setError] = useState('');

  const returnUrl = `${ROUTES.ACCEPT_INVITE}?invitationId=${encodeURIComponent(
    invitationId
  )}&token=${encodeURIComponent(token)}`;

  const handleResendVerification = async () => {
    setResending(true);
    setError('');
    try {
      await authService.resendVerificationEmail();
      showToast({
        variant: 'success',
        title: 'Verification email sent',
        description: 'Open the verification link in your inbox, then click refresh.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  const handleRefreshVerification = async () => {
    setCheckingVerify(true);
    setError('');
    try {
      const ok = await authService.refreshEmailVerification();
      if (ok) {
        showToast({ variant: 'success', title: 'Email verified' });
      } else {
        setError('Email is still unverified. Click the link sent to your inbox first.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check verification status.');
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleAccept = async () => {
    setAccepting(true);
    setError('');
    try {
      await teamService.acceptInvitation(invitationId, token);
      showToast({
        variant: 'success',
        title: 'Workspace joined',
        description: 'Your role and store access are now active.',
      });
      navigate(ROUTES.DASHBOARD, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept this invitation.');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <AuthLayout
      heading="Team workspace invitation"
      helperCopy="Join an existing Sticksmartix business workspace using your verified email address."
    >
      {!hasValidParams ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3.5 text-[13px] text-[var(--danger)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>This invitation link is incomplete or malformed. Request a fresh link from your shop owner.</span>
          </div>
          <Link to={ROUTES.LOGIN} className="text-center text-[13px] font-medium text-[var(--accent)] hover:underline">
            Return to sign in
          </Link>
        </div>
      ) : !authReady ? (
        <p className="text-[13px] text-[var(--text-secondary)]">Checking account session...</p>
      ) : !user ? (
        <div className="flex flex-col gap-4">
          <p className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            Sign in with the email address your invitation was sent to, or create a new Sticksmartix account to accept access.
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Button
              variant="primary"
              onClick={() => navigate(`${ROUTES.LOGIN}?redirect=${encodeURIComponent(returnUrl)}`)}
            >
              Sign in
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate(`${ROUTES.REGISTER}?redirect=${encodeURIComponent(returnUrl)}`)}
            >
              Create account
            </Button>
          </div>
        </div>
      ) : !user.emailVerified ? (
        <div className="flex flex-col gap-4">
          {error && (
            <div role="alert" className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}
          <div className="flex items-start gap-2.5 rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] p-3.5 text-[13px] text-[var(--text-primary)]">
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
            <div>
              <p className="font-semibold">Verify {user.email} before joining</p>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Staff invitations require a verified email address matching the invited recipient.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={checkingVerify}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={handleRefreshVerification}
            >
              I've verified my email
            </Button>
            <Button variant="secondary" loading={resending} onClick={handleResendVerification}>
              Resend verification email
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {error && (
            <div role="alert" className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}
          <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5 text-[13px]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
            <div>
              <p className="font-semibold text-[var(--text-primary)]">Ready to join workspace</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                Signed in as <span className="font-medium text-[var(--text-primary)]">{user.email}</span>
              </p>
            </div>
          </div>
          <Button variant="primary" loading={accepting} onClick={handleAccept} className="w-full min-h-[44px]">
            Accept invitation
          </Button>
          <Button
            variant="tertiary"
            onClick={async () => {
              await authService.logout();
            }}
          >
            Switch account
          </Button>
        </div>
      )}
    </AuthLayout>
  );
}
