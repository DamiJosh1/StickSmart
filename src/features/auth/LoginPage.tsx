import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { authService } from '../../services/authService';
import { DEMO_AUTH_USER } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? ROUTES.DASHBOARD;

  const [email, setEmail] = useState(DEMO_AUTH_USER.email);
  const [password, setPassword] = useState('sticksmart123');
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setPasswordError('');
    setFormError('');

    let hasError = false;
    if (!email.trim() || !email.includes('@')) {
      setEmailError('Enter a valid email address.');
      hasError = true;
    }
    if (!password.trim() || password.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      hasError = true;
    }
    if (hasError) return;

    setLoading(true);
    try {
      await authService.login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const asidePanel = (
    <>
      <div>
        <p className="text-[11px] leading-[16px] font-semibold tracking-[0.06em] uppercase text-[var(--accent)]">
          Merchant Workspace
        </p>
        <h2 className="mt-2 text-[20px] leading-[28px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Operational clarity for every shelf
        </h2>
        <p className="mt-2 text-[13px] leading-[20px] text-[var(--text-secondary)]">
          Keep physical stock counts, daily counter sales, and supplier deliveries aligned without
          guesswork.
        </p>

        <ul className="mt-6 flex flex-col gap-3.5">
          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Transparent stock confidence
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Distinguish Verified physical counts from Estimated and Unknown stock at a glance.
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Guided receiving &amp; stocktakes
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Drafts never alter inventory until you explicitly confirm quantities and units.
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Immutable movement ledger
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Every sale, receipt, and count correction is recorded with user and timestamp.
              </p>
            </div>
          </li>
        </ul>
      </div>

      <div className="mt-6 flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span>Offline-capable counter entry with explicit sync visibility.</span>
      </div>
    </>
  );

  return (
    <AuthLayout
      heading="Sign in to StickSmart"
      helperCopy="Access your shop inventory, daily sales, and stock verification workspace."
      asideContent={asidePanel}
    >
      {/* Segmented mode switch */}
      <nav
        aria-label="Account access mode"
        className="mb-6 grid grid-cols-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-1"
      >
        <span
          aria-current="page"
          className="flex min-h-[36px] items-center justify-center rounded-[6px] bg-[var(--surface)] text-[13px] font-semibold text-[var(--text-primary)]"
        >
          Sign in
        </span>
        <Link
          to={ROUTES.REGISTER}
          className="flex min-h-[36px] items-center justify-center rounded-[6px] text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          Create account
        </Link>
      </nav>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
          >
            {formError}
          </div>
        )}

        <Input
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError) setEmailError('');
          }}
          error={emailError}
          placeholder="you@yourshop.ng"
          autoComplete="email"
          required
        />

        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) setPasswordError('');
          }}
          error={passwordError}
          autoComplete="current-password"
          required
          rightAdornment={
            <IconButton
              label={showPassword ? 'Hide password' : 'Show password'}
              variant="subtle"
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </IconButton>
          }
        />

        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-tertiary)]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Role-based access enabled
          </span>
          <Link
            to={ROUTES.FORGOT_PASSWORD}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" variant="primary" loading={loading} className="mt-1 min-h-[44px] w-full">
          Sign in to workspace
        </Button>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
          <span>
            Demo merchant: <span className="font-medium text-[var(--text-primary)]">{DEMO_AUTH_USER.email}</span>
          </span>
          {(email !== DEMO_AUTH_USER.email || password !== 'sticksmart123') && (
            <button
              type="button"
              onClick={() => {
                setEmail(DEMO_AUTH_USER.email);
                setPassword('sticksmart123');
                setEmailError('');
                setPasswordError('');
                setFormError('');
              }}
              className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              Use demo credentials
            </button>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
