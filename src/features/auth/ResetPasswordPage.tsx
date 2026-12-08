import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { authService } from '../../services/authService';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const oobCode = searchParams.get('oobCode')?.trim() || '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (oobCode) {
        await authService.resetPasswordWithCode(oobCode, password);
      } else {
        await authService.resetPassword(password);
      }
      showToast({
        variant: 'success',
        title: 'Password updated',
        description: 'Sign in with your new password.',
      });
      navigate(ROUTES.LOGIN);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      heading="Choose a new password"
      helperCopy="Set a new password of at least 8 characters for your Sticksmartix account."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2.5 text-[13px] text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <Input
          label="New password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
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

        <Input
          label="Confirm new password"
          type={showPassword ? 'text' : 'password'}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />

        <Button type="submit" variant="primary" loading={loading} className="w-full">
          Update password
        </Button>

        <Link
          to={ROUTES.LOGIN}
          className="text-center text-[13px] text-[var(--text-secondary)] hover:underline"
        >
          Back to sign in
        </Link>
      </form>
    </AuthLayout>
  );
}
