import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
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

  return (
    <AuthLayout
      heading="Create your account"
      helperCopy="Start setting up your business in Stick Smart. You can finish adding stock later."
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
          label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          autoComplete="name"
          required
        />

        <Input
          label="Email address"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          autoComplete="email"
          required
        />

        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          helperText="Minimum 6 characters."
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

        <Button type="submit" variant="primary" loading={loading} className="mt-1 w-full">
          Continue to setup
        </Button>

        <p className="mt-1 text-center text-[13px] text-[var(--text-secondary)]">
          Already have an account?{' '}
          <Link to={ROUTES.LOGIN} className="font-medium text-[var(--accent)] hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
