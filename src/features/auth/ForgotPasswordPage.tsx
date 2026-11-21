import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { authService } from '../../services/authService';
import { ROUTES } from '../../routes/routes';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      await authService.requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset instructions.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      heading="Reset your password"
      helperCopy="Enter your account email and we will prepare password reset instructions."
    >
      {sent ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-[8px] border border-[var(--success)]/30 bg-[var(--success-bg)] px-4 py-3 text-[13px] leading-[19px] text-[var(--success)]">
            If an account exists for <span className="font-medium">{email}</span>, a reset link
            has been prepared.
          </div>
          <Link
            to={ROUTES.RESET_PASSWORD}
            className="text-center text-[13px] font-medium text-[var(--accent)] hover:underline"
          >
            Open password reset screen (prototype preview)
          </Link>
          <Link
            to={ROUTES.LOGIN}
            className="text-center text-[13px] text-[var(--text-secondary)] hover:underline"
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Input
            label="Email address"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={error}
            autoComplete="email"
            required
          />
          <Button type="submit" variant="primary" loading={loading} className="w-full">
            Send reset link
          </Button>
          <Link
            to={ROUTES.LOGIN}
            className="text-center text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Back to sign in
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}
