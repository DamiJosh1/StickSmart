import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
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

  return (
    <AuthLayout
      heading="Sign in to Stick Smart"
      helperCopy="Access your shop inventory, daily sales, and stock verification workspace."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2.5 text-[13px] text-[var(--danger)]"
          >
            {formError}
          </div>
        )}

        <Input
          label="Email address"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
          autoComplete="email"
          required
        />

        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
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

        <div className="flex items-center justify-end">
          <Link
            to={ROUTES.FORGOT_PASSWORD}
            className="text-[13px] font-medium text-[var(--accent)] hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" variant="primary" loading={loading} className="w-full">
          Sign in
        </Button>

        <p className="rounded-[8px] bg-[var(--surface-muted)] px-3 py-2 text-[12px] leading-[18px] text-[var(--text-secondary)]">
          Prototype workspace pre-filled with demo merchant credentials ({DEMO_AUTH_USER.email}).
        </p>

        <p className="mt-1 text-center text-[13px] text-[var(--text-secondary)]">
          New to Stick Smart?{' '}
          <Link to={ROUTES.REGISTER} className="font-medium text-[var(--accent)] hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
