import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Check,
  Eye,
  EyeOff,
  PackageCheck,
  Scale,
  Store,
} from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { authService } from '../../services/authService';
import { ROUTES } from '../../routes/routes';

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);

  const hasMinLength = password.length >= 6;
  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { name?: string; email?: string; password?: string } = {};
    if (!name.trim()) nextErrors.name = 'Enter your full name.';
    if (!email.trim() || !email.includes('@')) nextErrors.email = 'Enter a valid email address.';
    if (password.length < 6) nextErrors.password = 'Password must be at least 6 characters.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      await authService.register(name, email, password);
      navigate(ROUTES.ONBOARDING, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create your account.');
    } finally {
      setLoading(false);
    }
  };

  const asidePanel = (
    <>
      <div>
        <p className="text-[11px] leading-[16px] font-semibold tracking-[0.06em] uppercase text-[var(--accent)]">
          New Business Setup
        </p>
        <h2 className="mt-2 text-[20px] leading-[28px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Set up your shop in minutes
        </h2>
        <p className="mt-2 text-[13px] leading-[20px] text-[var(--text-secondary)]">
          Start with your shop profile and operating mode. You can add your catalogue gradually or
          import from an invoice later.
        </p>

        <ul className="mt-6 flex flex-col gap-3.5">
          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-pale)] text-[var(--accent)]">
              <Store className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Tailored to your shop workflow
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Choose full-time live POS, counter + evening closing, or periodic shelf counts.
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Explicit pack &amp; unit rules
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Receive cartons and sell singles cleanly—StickSmart never guesses pack sizes.
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-muted)] text-[var(--text-primary)]">
              <PackageCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                No upfront spreadsheet required
              </p>
              <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Begin with a handful of fast-moving items and verify the rest as you stock shelves.
              </p>
            </div>
          </li>
        </ul>
      </div>

      <div className="mt-6 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
        Next step after creating your account: guided 4-step business setup.
      </div>
    </>
  );

  return (
    <AuthLayout
      heading="Create your StickSmart account"
      helperCopy="Start setting up your business in StickSmart. You can finish adding stock later."
      asideContent={asidePanel}
    >
      {/* Segmented mode switch */}
      <nav
        aria-label="Account access mode"
        className="mb-6 grid grid-cols-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-1"
      >
        <Link
          to={ROUTES.LOGIN}
          className="flex min-h-[36px] items-center justify-center rounded-[6px] text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          Sign in
        </Link>
        <span
          aria-current="page"
          className="flex min-h-[36px] items-center justify-center rounded-[6px] bg-[var(--surface)] text-[13px] font-semibold text-[var(--text-primary)]"
        >
          Create account
        </span>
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
            placeholder="Create a password"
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

          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            <li
              className={`inline-flex items-center gap-1.5 ${
                hasMinLength ? 'text-[var(--success)] font-medium' : 'text-[var(--text-tertiary)]'
              }`}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>At least 6 characters</span>
            </li>
            <li
              className={`inline-flex items-center gap-1.5 ${
                hasLetterAndNumber
                  ? 'text-[var(--success)] font-medium'
                  : 'text-[var(--text-tertiary)]'
              }`}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Letters &amp; numbers recommended</span>
            </li>
          </ul>
        </div>

        <Button type="submit" variant="primary" loading={loading} className="mt-1 min-h-[44px] w-full">
          Continue to business setup
        </Button>

        <p className="text-center text-[12px] leading-[18px] text-[var(--text-tertiary)]">
          Already managing a shop?{' '}
          <Link to={ROUTES.LOGIN} className="font-medium text-[var(--accent)] hover:underline">
            Sign in instead
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
