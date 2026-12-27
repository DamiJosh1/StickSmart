import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, LogOut, MailCheck } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { useAppStore } from '../../hooks/useAppStore';
import { authService } from '../../services/authService';
import {
  GOOGLE_AUTH_LOCKED_SIGN_IN_MESSAGE,
  GOOGLE_AUTH_TEMP_LOCKED,
} from './authFlags';
import { getStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';

function GoogleLogoSvg() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.84z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28V6.62H1.28A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4.01-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.28 6.62l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z"
      />
    </svg>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const from =
    (location.state as { from?: string } | null)?.from ?? redirectParam ?? ROUTES.DASHBOARD;
  const { authReady, workspacesLoaded, user, isPlatformAdmin, hasWorkspace, authError } =
    useAppStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [formError, setFormError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const registerHref = redirectParam
    ? `${ROUTES.REGISTER}?redirect=${encodeURIComponent(redirectParam)}`
    : ROUTES.REGISTER;

  useEffect(() => {
    if (authError) {
      setFormError(authError);
    }
  }, [authError]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('verified') !== '1') return;
    if (user) {
      void authService.refreshEmailVerification().catch(() => {});
    } else {
      setInfoMsg('Your email is confirmed. Sign in below to go straight to your dashboard.');
    }
  }, [location.search, user]);

  useEffect(() => {
    if (!authReady || !user) return;
    if (isPlatformAdmin) {
      if (user.emailVerified) {
        navigate(ROUTES.ADMIN, { replace: true });
      }
      return;
    }
    if (!workspacesLoaded) return;
    if (redirectParam || (location.state as { from?: string } | null)?.from) {
      navigate(from, { replace: true });
    } else {
      navigate(hasWorkspace ? from : ROUTES.ONBOARDING, { replace: true });
    }
  }, [
    authReady,
    workspacesLoaded,
    user,
    isPlatformAdmin,
    hasWorkspace,
    from,
    redirectParam,
    location.state,
    navigate,
  ]);

  const navigateAfterAuth = () => {
    const latest = getStoreState();
    if (latest.isPlatformAdmin) {
      if (latest.user?.emailVerified) {
        navigate(ROUTES.ADMIN, { replace: true });
      }
      return;
    }
    if (latest.workspacesLoaded) {
      navigate(from, { replace: true });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setPasswordError('');
    setFormError('');
    setInfoMsg('');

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
      await authService.login(email, password, rememberMe);
      navigateAfterAuth();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError('');
    setInfoMsg('');
    if (GOOGLE_AUTH_TEMP_LOCKED) {
      setInfoMsg(GOOGLE_AUTH_LOCKED_SIGN_IN_MESSAGE);
      return;
    }
    setGoogleLoading(true);
    try {
      await authService.loginWithGoogle(rememberMe);
      navigateAfterAuth();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to sign in with Google right now.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setFormError('');
    setInfoMsg('');
    try {
      await authService.resendVerificationEmail();
      setResendCooldown(20);
      setInfoMsg(
        'Verification link sent. Check your Inbox, Spam, or Junk folder for your Sticksmartix confirmation link, then click "I\'ve verified my email".'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send verification email.';
      if (/already requested|too many|rate-limited|wait/i.test(msg)) {
        setResendCooldown(20);
      }
      setFormError(msg);
    }
  };

  const handleCheckVerification = async () => {
    setFormError('');
    setInfoMsg('');
    const verified = await authService.refreshEmailVerification();
    if (!verified) {
      setFormError('Your email address is not verified yet. Open the link in your inbox first.');
      return;
    }
    navigateAfterAuth();
  };

  const showAdminVerificationCard = Boolean(user && isPlatformAdmin && !user.emailVerified);

  useEffect(() => {
    if (!showAdminVerificationCard) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void authService
          .refreshEmailVerification()
          .then((verified) => {
            if (verified) navigateAfterAuth();
          })
          .catch(() => {});
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [showAdminVerificationCard]);

  return (
    <AuthLayout
      heading="Sign in to Sticksmartix"
      helperCopy="Access your shop inventory, daily counter sales, and stock verification workspace."
      asideHeading="Run Every Counter & Shelf With Clarity"
      asideTagline="Keep physical stock counts, daily sales, expenses, and multi-branch closeouts aligned without guesswork."
    >
      {/* Segmented mode switch */}
      <nav
        aria-label="Account access mode"
        className="mb-5 grid grid-cols-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface-muted)] p-1"
      >
        <span
          aria-current="page"
          className="flex min-h-[36px] items-center justify-center rounded-[7px] bg-[var(--surface)] text-[13px] font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(23,33,47,0.06)]"
        >
          Sign in
        </span>
        <Link
          to={registerHref}
          className="flex min-h-[36px] items-center justify-center rounded-[7px] text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          Create account
        </Link>
      </nav>

      <div className="flex flex-col gap-4">
        {formError && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
          >
            {formError}
          </div>
        )}

        {infoMsg && (
          <div
            role="status"
            className="rounded-[8px] border border-[var(--accent)]/30 bg-[var(--accent-pale)] px-3.5 py-2.5 text-[13px] text-[var(--accent)]"
          >
            {infoMsg}
          </div>
        )}

        {showAdminVerificationCard && user ? (
          <div className="flex flex-col gap-3 rounded-[10px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] p-4 text-[13px] text-[var(--text-primary)]">
            <div className="flex items-start gap-2.5">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
              <div>
                <p className="font-semibold">Email verification required</p>
                <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                  Signed in as <span className="font-medium text-[var(--text-primary)]">{user.email}</span>. Verify your email address to continue to your dashboard.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="primary" size="sm" onClick={handleCheckVerification}>
                I&apos;ve verified my email
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={resendCooldown > 0}
                onClick={handleResendVerification}
              >
                {resendCooldown > 0
                  ? `Resend email (${resendCooldown}s)`
                  : 'Resend verification email'}
              </Button>
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
                onClick={() => authService.logout()}
              >
                Sign out
              </Button>
            </div>
          </div>
        ) : (
          <>
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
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
                placeholder="Enter your password"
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

              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>Keep me signed in</span>
                </label>
                <Link
                  to={ROUTES.FORGOT_PASSWORD}
                  className="text-[12px] font-medium text-[var(--accent)] hover:underline"
                >
                  Forgot password?
                </Link>
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={loading}
                className="mt-1 min-h-[44px] w-full rounded-[10px]"
              >
                Sign in to workspace
              </Button>
            </form>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
              <span className="mx-3 shrink text-[11px] font-medium tracking-[0.04em] uppercase text-[var(--text-tertiary)]">
                or continue with
              </span>
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
            </div>

            <Button
              type="button"
              variant="secondary"
              loading={googleLoading}
              aria-disabled={GOOGLE_AUTH_TEMP_LOCKED || undefined}
              leftIcon={<GoogleLogoSvg />}
              onClick={handleGoogleSignIn}
              className={`min-h-[44px] w-full rounded-[10px] ${
                GOOGLE_AUTH_TEMP_LOCKED ? 'opacity-50' : ''
              }`}
            >
              {GOOGLE_AUTH_TEMP_LOCKED ? 'Google (Not available yet)' : 'Google'}
            </Button>
            {GOOGLE_AUTH_TEMP_LOCKED && (
              <p className="text-center text-[11px] text-[var(--text-tertiary)]">
                Please sign in manually with your email and password above.
              </p>
            )}

            <p className="pt-1 text-center text-[12px] text-[var(--text-secondary)]">
              New to Sticksmartix?{' '}
              <Link to={registerHref} className="font-semibold text-[var(--text-primary)] hover:underline">
                Create account
              </Link>
            </p>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
