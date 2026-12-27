import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, LogOut, MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { BrandWordmark } from '../../components/BrandWordmark';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { useAppStore } from '../../hooks/useAppStore';
import { authService, mapOperatingModeToBackend } from '../../services/authService';
import { createReferenceId, type UserOnboardingDraft } from '../../shared';
import { ROUTES } from '../../routes/routes';
import type { OperatingMode } from '../../types';
import { useToast } from '../../app/ToastContext';
import { REQUIRE_EMAIL_VERIFICATION } from '../auth/authFlags';

const OPERATING_MODES: { value: OperatingMode; title: string; desc: string }[] = [
  {
    value: 'Simple shop',
    title: 'Simple shop',
    desc: 'Fast counter sales, quick stock checks, and minimal setup for a single shop.',
  },
  {
    value: 'Growing business',
    title: 'Growing business',
    desc: 'Track suppliers, partial purchase receipts, staff permissions, and regular stocktakes.',
  },
  {
    value: 'Advanced retail',
    title: 'Advanced retail',
    desc: 'Full audit trail, multi-branch store oversight, end-of-day reconciliation, and reports.',
  },
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    authReady,
    user,
    userProfile,
    hasWorkspace,
    isDemoMode,
    isPlatformAdmin,
    verificationEmailSent,
    verificationEmailError,
  } = useAppStore();

  useEffect(() => {
    if (!authReady || !user || !isPlatformAdmin || hasWorkspace) return;
    navigate(user.emailVerified ? ROUTES.ADMIN : ROUTES.LOGIN, { replace: true });
  }, [authReady, user, isPlatformAdmin, hasWorkspace, navigate]);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('Grocery & Provisions');
  const [country, setCountry] = useState('Nigeria');
  const [currency, setCurrency] = useState('NGN');
  const [timezone, setTimezone] = useState('Africa/Lagos');
  const [primaryStoreName, setPrimaryStoreName] = useState('');
  const [primaryStoreAddress, setPrimaryStoreAddress] = useState('');
  const [operatingMode, setOperatingMode] = useState<OperatingMode>('Simple shop');

  const [stepError, setStepError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verifyingCheck, setVerifyingCheck] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const clientRequestIdRef = useRef<string>(createReferenceId('onb'));
  const hydratedDraftRef = useRef(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const startedCooldownForSentRef = useRef(false);
  useEffect(() => {
    if (verificationEmailSent === true && !startedCooldownForSentRef.current) {
      startedCooldownForSentRef.current = true;
      setResendCooldown((prev) => (prev > 0 ? prev : 20));
    }
  }, [verificationEmailSent]);

  const isRateLimitedVerifyError = Boolean(
    verificationEmailError &&
      /already requested|too many|rate-limited|wait/i.test(verificationEmailError)
  );

  useEffect(() => {
    if (hydratedDraftRef.current) return;
    const draft = userProfile?.onboarding?.draft;
    if (!draft) return;
    hydratedDraftRef.current = true;
    if (draft.businessName) setBusinessName(draft.businessName);
    if (draft.country) setCountry(draft.country);
    if (draft.currency) setCurrency(draft.currency);
    if (draft.timezone) setTimezone(draft.timezone);
    if (draft.primaryStoreName) setPrimaryStoreName(draft.primaryStoreName);
    if (draft.primaryStoreAddress) setPrimaryStoreAddress(draft.primaryStoreAddress);
    if (draft.operatingMode === 'advanced_retail') setOperatingMode('Advanced retail');
    else if (draft.operatingMode === 'growing_business') setOperatingMode('Growing business');
    else if (draft.operatingMode === 'simple_shop') setOperatingMode('Simple shop');
  }, [userProfile]);

  const persistDraft = (targetStep: number, storeNameOverride?: string) => {
    const draft: UserOnboardingDraft = {
      operatingMode: mapOperatingModeToBackend(operatingMode),
      step: targetStep,
      ...(businessName.trim() ? { businessName: businessName.trim() } : {}),
      ...(country.trim() ? { country: country.trim() } : {}),
      ...(currency.trim() ? { currency: currency.trim() } : {}),
      ...(timezone.trim() ? { timezone: timezone.trim() } : {}),
      ...((storeNameOverride ?? primaryStoreName).trim()
        ? { primaryStoreName: (storeNameOverride ?? primaryStoreName).trim() }
        : {}),
      ...(primaryStoreAddress.trim() ? { primaryStoreAddress: primaryStoreAddress.trim() } : {}),
    };
    void authService.saveOnboardingDraft(draft).catch(() => {
      // Non-blocking background draft save
    });
  };

  const handleNext = () => {
    setStepError('');
    if (step === 1 && !businessName.trim()) {
      setStepError('Enter your business name to continue.');
      return;
    }
    let resolvedStoreName = primaryStoreName;
    if (step === 2 && !primaryStoreName.trim()) {
      resolvedStoreName = `${businessName.trim()} (Main Store)`;
      setPrimaryStoreName(resolvedStoreName);
    }
    if (step < 4) {
      const nextStep = (step + 1) as 1 | 2 | 3 | 4;
      setStep(nextStep);
      persistDraft(nextStep, resolvedStoreName);
    }
  };

  const handleBack = () => {
    setStepError('');
    if (step > 1) {
      setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setResendingVerify(true);
    setStepError('');
    try {
      await authService.resendVerificationEmail();
      setResendCooldown(20);
      showToast({
        variant: 'success',
        title: 'Verification email sent',
        description:
          'Check your Inbox as well as Spam, Junk, or Promotions for your Sticksmartix confirmation link.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send verification email.';
      if (/already requested|too many|rate-limited|wait/i.test(msg)) {
        setResendCooldown(20);
      }
      // Shown in the verification banner via store verificationEmailError
    } finally {
      setResendingVerify(false);
    }
  };

  const handleCheckVerification = async () => {
    setVerifyingCheck(true);
    setStepError('');
    try {
      const verified = await authService.refreshEmailVerification();
      if (verified) {
        showToast({ variant: 'success', title: 'Email verified' });
      } else {
        setStepError('Email is not verified yet. Open the verification email in your inbox first.');
      }
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to refresh verification status.');
    } finally {
      setVerifyingCheck(false);
    }
  };

  const handleFinish = async () => {
    setStepError('');
    setSubmitting(true);
    try {
      await authService.completeOnboarding({
        clientRequestId: clientRequestIdRef.current,
        businessName,
        businessType,
        country,
        currency,
        timezone,
        operatingMode,
        primaryStoreName: primaryStoreName.trim() || `${businessName.trim()} (Main Store)`,
        primaryStoreAddress: primaryStoreAddress.trim() || undefined,
      });

      showToast({
        variant: 'success',
        title: 'Business ready',
        description: `${businessName.trim()} and your primary store are set up cleanly.`,
      });
      navigate(ROUTES.DASHBOARD, { replace: true });
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to finish setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const stepLabels = ['Business details', 'Primary store', 'Operating mode', 'Review & launch'];
  const effectiveStoreName = primaryStoreName.trim() || `${businessName.trim() || 'Business'} (Main Store)`;
  const emailVerified =
    Boolean(user?.emailVerified) || !REQUIRE_EMAIL_VERIFICATION || isDemoMode;
  const autoLaunchingRef = useRef(false);

  // Immediately send already-verified users who have a workspace straight to dashboard.
  useEffect(() => {
    if (!authReady || !user || !hasWorkspace || !emailVerified) return;
    navigate(ROUTES.DASHBOARD, { replace: true });
  }, [authReady, user, hasWorkspace, emailVerified, navigate]);

  // As soon as a new user confirms their email, launch their clean workspace and open the dashboard immediately.
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      isPlatformAdmin ||
      hasWorkspace ||
      !emailVerified ||
      isDemoMode ||
      autoLaunchingRef.current
    ) {
      return;
    }
    autoLaunchingRef.current = true;
    setSubmitting(true);
    setStepError('');

    const fallbackBusiness =
      businessName.trim() ||
      userProfile?.onboarding?.draft?.businessName?.trim() ||
      (user.name?.trim() ? `${user.name.trim()}'s Shop` : 'My Shop');
    const resolvedStore =
      primaryStoreName.trim() ||
      userProfile?.onboarding?.draft?.primaryStoreName?.trim() ||
      `${fallbackBusiness} (Main Store)`;
    const resolvedAddress =
      primaryStoreAddress.trim() ||
      userProfile?.onboarding?.draft?.primaryStoreAddress?.trim() ||
      undefined;

    void authService
      .completeOnboarding({
        clientRequestId: clientRequestIdRef.current,
        businessName: fallbackBusiness,
        businessType,
        country: country.trim() || 'Nigeria',
        currency: currency.trim() || 'NGN',
        timezone: timezone.trim() || 'Africa/Lagos',
        operatingMode,
        primaryStoreName: resolvedStore,
        primaryStoreAddress: resolvedAddress,
      })
      .then(() => {
        showToast({
          variant: 'success',
          title: REQUIRE_EMAIL_VERIFICATION ? 'Email verified' : 'Welcome to Sticksmartix',
          description: `${fallbackBusiness} is ready. Welcome to your dashboard.`,
        });
        navigate(ROUTES.DASHBOARD, { replace: true });
      })
      .catch((err) => {
        autoLaunchingRef.current = false;
        setSubmitting(false);
        setStepError(err instanceof Error ? err.message : 'Unable to launch your dashboard.');
      });
  }, [
    authReady,
    user,
    userProfile,
    isPlatformAdmin,
    hasWorkspace,
    emailVerified,
    isDemoMode,
    businessName,
    businessType,
    country,
    currency,
    timezone,
    operatingMode,
    primaryStoreName,
    primaryStoreAddress,
    navigate,
    showToast,
  ]);

  useEffect(() => {
    if (emailVerified || isDemoMode) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void authService.refreshEmailVerification().catch(() => {});
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void authService.refreshEmailVerification().catch(() => {});
      }
    }, 4000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(pollId);
    };
  }, [emailVerified, isDemoMode]);

  if (emailVerified && !isDemoMode && !hasWorkspace && submitting && !stepError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--app-bg)] px-4">
        <Card className="w-full max-w-md text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-pale)] text-[var(--accent)]">
            <MailCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
            {REQUIRE_EMAIL_VERIFICATION ? 'Email confirmed' : 'Setting up your workspace'}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Opening your dashboard now...
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--app-bg)] px-4 py-8 md:px-6">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <BrandWordmark />
          <div className="flex items-center gap-2">
            {hasWorkspace ? (
              <Button variant="tertiary" size="sm" onClick={() => navigate(ROUTES.DASHBOARD)}>
                Back to workspace
              </Button>
            ) : (
              <Button
                variant="tertiary"
                size="sm"
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
                onClick={async () => {
                  await authService.logout();
                  navigate(ROUTES.LOGIN);
                }}
              >
                Sign out
              </Button>
            )}
          </div>
        </div>

        {/* 4-step indicator */}
        <nav aria-label="Onboarding progress" className="mb-6">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stepLabels.map((label, idx) => {
              const stepNum = idx + 1;
              const isCurrent = step === stepNum;
              const isDone = step > stepNum;
              return (
                <li
                  key={label}
                  className={`flex items-center gap-2 rounded-[8px] border px-3 py-2 text-[12px] leading-[16px] font-medium ${
                    isCurrent
                      ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                      : isDone
                      ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-tertiary)]'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      isCurrent
                        ? 'bg-[var(--accent)] text-white'
                        : isDone
                        ? 'bg-[var(--success-bg)] text-[var(--success)]'
                        : 'bg-[var(--surface-muted)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : stepNum}
                  </span>
                  <span className="truncate">{label}</span>
                </li>
              );
            })}
          </ol>
        </nav>

        {!emailVerified && (
          <div
            role={verificationEmailError && !isRateLimitedVerifyError ? 'alert' : 'status'}
            className={`mb-5 rounded-[10px] border p-4 ${
              verificationEmailError && !isRateLimitedVerifyError
                ? 'border-[var(--danger)]/35 bg-[var(--danger-bg)]'
                : 'border-[#E7D8B6] bg-[#FFFDF7]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <MailCheck
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  verificationEmailError && !isRateLimitedVerifyError
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--warning)]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="font-semibold text-[var(--text-primary)]">
                  {isRateLimitedVerifyError
                    ? `Verification email delayed for ${user?.email}`
                    : verificationEmailError
                    ? `Verification email could not be sent to ${user?.email}`
                    : `Confirm ${user?.email} to launch your workspace`}
                </p>
                <p className="mt-1 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                  {verificationEmailError
                    ? verificationEmailError
                    : verificationEmailSent === false
                    ? 'The confirmation email did not go through automatically. Click Resend below to try again.'
                    : 'We sent a confirmation link to your email. If you do not see it right away, check your Spam, Junk, or Promotions folder or tap Resend below.'}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={verifyingCheck}
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={handleCheckVerification}
                  >
                    I&apos;ve verified my email
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={resendingVerify}
                    disabled={resendCooldown > 0}
                    onClick={handleResendVerification}
                  >
                    {resendCooldown > 0
                      ? `Resend email (${resendCooldown}s)`
                      : 'Resend verification email'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        <Card>
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Tell us about your business
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Set your core business identity and immutable ledger currency.
                </p>
              </div>

              <Input
                label="Business name"
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  if (stepError) setStepError('');
                }}
                placeholder="e.g. Okafor Provisions & Goods"
                error={stepError}
                required
              />

              <Select
                label="Business category"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                options={[
                  { value: 'Grocery & Provisions', label: 'Grocery & Provisions' },
                  { value: 'Convenience Kiosk', label: 'Convenience Kiosk' },
                  { value: 'Pharmacy / Health Store', label: 'Pharmacy / Health Store' },
                  { value: 'Beverages & Wholesale', label: 'Beverages & Wholesale' },
                  { value: 'General Retail', label: 'General Retail' },
                ]}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                />
                <Select
                  label="Ledger currency (permanent)"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  options={[
                    { value: 'NGN', label: 'Nigeria Naira (NGN / ₦)' },
                    { value: 'GHS', label: 'Ghana Cedi (GHS)' },
                    { value: 'KES', label: 'Kenya Shilling (KES)' },
                    { value: 'USD', label: 'US Dollar (USD)' },
                  ]}
                />
              </div>

              <Select
                label="Business timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                options={[
                  { value: 'Africa/Lagos', label: 'Africa/Lagos (WAT)' },
                  { value: 'Africa/Accra', label: 'Africa/Accra (GMT)' },
                  { value: 'Africa/Nairobi', label: 'Africa/Nairobi (EAT)' },
                ]}
              />
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Set up your primary store
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Every business starts with one primary store branch. You can add more branches later in Settings.
                </p>
              </div>

              <Input
                label="Primary store name"
                value={primaryStoreName}
                onChange={(e) => setPrimaryStoreName(e.target.value)}
                placeholder={`${businessName.trim() || 'Shop'} (Main Store)`}
              />

              <Input
                label="Store address or market location"
                value={primaryStoreAddress}
                onChange={(e) => setPrimaryStoreAddress(e.target.value)}
                placeholder="e.g. Plot 14 Admiralty Way, Lekki"
              />
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Choose your operating mode
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  These are setup preferences to tailor defaults, not locked plans. You can change
                  preferences later.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {OPERATING_MODES.map((mode) => {
                  const selected = operatingMode === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => setOperatingMode(mode.value)}
                      className={`flex flex-col gap-1 rounded-[10px] border p-4 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-pale)]/50'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {mode.title}
                        </span>
                        <span
                          className={`h-4 w-4 rounded-full border ${
                            selected
                              ? 'border-[5px] border-[var(--accent)] bg-white'
                              : 'border-[var(--border-strong)]'
                          }`}
                        />
                      </div>
                      <p className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                        {mode.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span>
                  <strong className="text-[var(--text-primary)]">Clean-start guarantee:</strong>{' '}
                  Sticksmartix will create your workspace and primary store with zero sample products,
                  zero fake sales, and zero prefilled inventory counts.
                </span>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Review &amp; launch workspace
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Confirm these workspace details. Base currency ({currency}) cannot be changed after creation.
                </p>
              </div>

              {!emailVerified && (
                <div className="rounded-[8px] border border-[#E7D8B6] bg-[#FFFDF7] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                  Complete email verification using the banner above to enable{' '}
                  <strong className="text-[var(--text-primary)]">Create workspace</strong>.
                </div>
              )}

              {stepError && (
                <div
                  role="alert"
                  className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
                >
                  {stepError}
                </div>
              )}

              <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4">
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Business name</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{businessName.trim()}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Primary store</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{effectiveStoreName}</dd>
                </div>
                {primaryStoreAddress.trim() && (
                  <div className="flex justify-between gap-4 py-3 text-[13px]">
                    <dt className="text-[var(--text-secondary)]">Store location</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {primaryStoreAddress.trim()}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Category</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{businessType}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Country &amp; currency</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {country} ({currency})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Operating mode</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{operatingMode}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Initial state</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    Clean start (0 products, 0 sales)
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
            <Button variant="secondary" onClick={handleBack} disabled={step === 1 || submitting}>
              Back
            </Button>
            {step < 4 ? (
              <Button variant="primary" onClick={handleNext}>
                Continue
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleFinish}
                loading={submitting}
                disabled={!emailVerified}
              >
                Create workspace
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
