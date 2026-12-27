import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, Check, Eye, EyeOff, Trash2 } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { UserAvatar } from '../../components/UserAvatar';
import { useAppStore } from '../../hooks/useAppStore';
import { authService } from '../../services/authService';
import {
  GOOGLE_AUTH_LOCKED_SIGN_UP_MESSAGE,
  GOOGLE_AUTH_TEMP_LOCKED,
} from './authFlags';
import { getStoreState } from '../../services/dataStore';
import { compressAvatarFile } from '../../utils/avatarImage';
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

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const nextRoute = redirectParam || ROUTES.ONBOARDING;
  const { authReady, workspacesLoaded, user, isPlatformAdmin, hasWorkspace, authError } =
    useAppStore();

  const loginHref = redirectParam
    ? `${ROUTES.LOGIN}?redirect=${encodeURIComponent(redirectParam)}`
    : ROUTES.LOGIN;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatarDataUrl, setAvatarDataUrl] = useState('');
  const [avatarLoading, setAvatarLoading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const previewInitials = name.trim()
    ? name
        .trim()
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'S';

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    setAvatarLoading(true);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarDataUrl(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not use that image.');
    } finally {
      setAvatarLoading(false);
    }
  };

  const hasMinLength = password.length >= 8;
  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);

  useEffect(() => {
    if (authError) {
      setFormError(authError);
    }
  }, [authError]);

  useEffect(() => {
    if (!authReady || !user) return;
    if (isPlatformAdmin && user.emailVerified) {
      navigate(ROUTES.ADMIN, { replace: true });
      return;
    }
    if (!isPlatformAdmin && workspacesLoaded) {
      if (redirectParam) {
        navigate(redirectParam, { replace: true });
      } else {
        navigate(hasWorkspace ? ROUTES.DASHBOARD : nextRoute, { replace: true });
      }
    }
  }, [
    authReady,
    workspacesLoaded,
    user,
    isPlatformAdmin,
    hasWorkspace,
    redirectParam,
    nextRoute,
    navigate,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { name?: string; email?: string; password?: string } = {};
    if (!name.trim()) nextErrors.name = 'Enter your full name.';
    if (!email.trim() || !email.includes('@')) nextErrors.email = 'Enter a valid email address.';
    if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      await authService.register(name, email, password, avatarDataUrl || undefined);
      const latest = getStoreState();
      if (latest.isPlatformAdmin && latest.user?.emailVerified) {
        navigate(ROUTES.ADMIN, { replace: true });
      } else {
        navigate(nextRoute, { replace: true });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create your account.');
    } finally {
      setLoading(false);
    }
  };

  const [googleNotice, setGoogleNotice] = useState('');

  const handleGoogleSignUp = async () => {
    setFormError('');
    setGoogleNotice('');
    if (GOOGLE_AUTH_TEMP_LOCKED) {
      setGoogleNotice(GOOGLE_AUTH_LOCKED_SIGN_UP_MESSAGE);
      return;
    }
    setGoogleLoading(true);
    try {
      await authService.loginWithGoogle(true);
      const latest = getStoreState();
      if (latest.isPlatformAdmin && latest.user?.emailVerified) {
        navigate(ROUTES.ADMIN, { replace: true });
      } else if (latest.workspacesLoaded) {
        navigate(latest.merchants.length > 0 && !redirectParam ? ROUTES.DASHBOARD : nextRoute, {
          replace: true,
        });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not continue with Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthLayout
      heading="Create Sticksmartix Account"
      helperCopy="Start with a clean 7-day free trial, no card required and zero fake numbers."
      asideHeading="Start Tracking Real Stock Right Away"
      asideTagline="Set up your shop in minutes with explicit pack & unit rules, guided deliveries, and a transparent counter ledger."
    >
      {/* Segmented mode switch */}
      <nav
        aria-label="Account access mode"
        className="mb-5 grid grid-cols-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface-muted)] p-1"
      >
        <Link
          to={loginHref}
          className="flex min-h-[36px] items-center justify-center rounded-[7px] text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          Sign in
        </Link>
        <span
          aria-current="page"
          className="flex min-h-[36px] items-center justify-center rounded-[7px] bg-[var(--surface)] text-[13px] font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(23,33,47,0.06)]"
        >
          Create account
        </span>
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

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
          {/* Profile picture picker */}
          <div className="flex items-center gap-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)]/50 p-3">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="relative shrink-0 rounded-full cursor-pointer"
              aria-label="Upload profile picture"
            >
              <UserAvatar
                src={avatarDataUrl}
                initials={previewInitials}
                alt="Your profile picture preview"
                size="lg"
                className="ring-2 ring-[var(--surface)]"
              />
              <span className="absolute -right-0.5 -bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#147D73] text-white ring-2 ring-[var(--surface)]">
                <Camera className="h-3 w-3" aria-hidden="true" />
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--text-primary)]">Profile picture</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Shown on your dashboard and reviews.
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarLoading}
                  className="text-[12px] font-semibold text-[#147D73] hover:underline cursor-pointer"
                >
                  {avatarLoading ? 'Preparing...' : avatarDataUrl ? 'Change photo' : 'Upload photo'}
                </button>
                {avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarDataUrl('')}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-tertiary)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Remove
                  </button>
                )}
              </div>
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarSelected}
              className="hidden"
            />
          </div>

          <Input
            label="Full name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            error={errors.name}
            placeholder="e.g. Amina Okafor"
            autoComplete="name"
            required
          />

          <Input
            label="Work email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
            }}
            error={errors.email}
            placeholder="you@yourshop.ng"
            autoComplete="email"
            required
          />

          <div>
            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
              }}
              error={errors.password}
              placeholder="Create a password (min 8 characters)"
              autoComplete="new-password"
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

            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
              <li
                className={`inline-flex items-center gap-1.5 ${
                  hasMinLength ? 'font-medium text-[var(--success)]' : 'text-[var(--text-tertiary)]'
                }`}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>8+ characters</span>
              </li>
              <li
                className={`inline-flex items-center gap-1.5 ${
                  hasLetterAndNumber
                    ? 'font-medium text-[var(--success)]'
                    : 'text-[var(--text-tertiary)]'
                }`}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Letters &amp; numbers</span>
              </li>
            </ul>
          </div>

          <Button
            type="submit"
            variant="primary"
            loading={loading}
            className="mt-1 min-h-[44px] w-full rounded-[10px]"
          >
            Sign up &amp; start 7-day trial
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
          onClick={handleGoogleSignUp}
          className={`min-h-[44px] w-full rounded-[10px] ${
            GOOGLE_AUTH_TEMP_LOCKED ? 'opacity-50' : ''
          }`}
        >
          {GOOGLE_AUTH_TEMP_LOCKED ? 'Google (Not available yet)' : 'Google'}
        </Button>
        {GOOGLE_AUTH_TEMP_LOCKED && (
          <p className="text-center text-[11px] text-[var(--text-secondary)]">
            {googleNotice || 'Please register manually with your email and password above.'}
          </p>
        )}

        <p className="text-center text-[12px] text-[var(--text-secondary)]">
          Already have an account?{' '}
          <Link to={loginHref} className="font-semibold text-[var(--text-primary)] hover:underline">
            Sign in &gt;
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
