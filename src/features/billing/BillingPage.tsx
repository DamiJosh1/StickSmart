import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Info,
  MailCheck,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { useAppStore } from '../../hooks/useAppStore';
import { useLiveNow } from '../../hooks/useLiveNow';
import { ROUTES } from '../../routes/routes';
import { authService } from '../../services/authService';
import { billingService } from '../../services/billingService';
import {
  computeTrialCountdown,
  formatMinorCurrency,
  getPlanPriceMinor,
  getVoiceAllowanceForPlan,
  type BillingCurrency,
  type BillingInterval,
  type PaymentTransactionDoc,
  type PlanDoc,
  type SubscriptionInvoiceDoc,
} from '../../shared';
import { formatDate, formatDateTime } from '../../utils/formatters';

function getStateLabel(state: string): { label: string; toneClass: string } {
  switch (state) {
    case 'active':
      return {
        label: 'Active',
        toneClass: 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/30',
      };
    case 'trialing':
      return {
        label: '7-day free trial',
        toneClass: 'bg-[var(--accent-pale)] text-[var(--accent)] border-[var(--accent)]/30',
      };
    case 'grace_period':
    case 'past_due':
      return {
        label: 'Grace period (renewal due)',
        toneClass: 'bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning)]/30',
      };
    case 'cancelled':
      return {
        label: 'Cancelled (active until period end)',
        toneClass: 'bg-[var(--surface-muted)] text-[var(--text-primary)] border-[var(--border)]',
      };
    case 'suspended':
      return {
        label: 'Suspended (read-only)',
        toneClass: 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/30',
      };
    case 'incomplete':
      return {
        label: 'Subscription required (read-only)',
        toneClass: 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/30',
      };
    default:
      return {
        label: 'Read-only (expired)',
        toneClass: 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/30',
      };
  }
}

export function BillingPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const {
    user,
    activeMerchant,
    plans,
    platformSettings,
    effectiveSubscription,
    usageSnapshot,
    entitlement,
    serverTimeOffsetMs,
    paymentTransactions,
    subscriptionInvoices,
    isDemoMode,
  } = useAppStore();
  const liveNowMs = useLiveNow(serverTimeOffsetMs);
  const trialCountdown = entitlement.isTrialing
    ? computeTrialCountdown(
        effectiveSubscription?.trialStartedAt,
        effectiveSubscription?.trialExpiresAt,
        liveNowMs,
        platformSettings.trialDays
      )
    : null;

  const [currency, setCurrency] = useState<BillingCurrency>(
    effectiveSubscription?.preferredCurrency ??
      (activeMerchant?.currency === 'USD' ? 'USD' : 'NGN')
  );
  const [interval, setInterval] = useState<BillingInterval>(
    effectiveSubscription?.preferredInterval ?? 'monthly'
  );
  const [checkingOutPlanId, setCheckingOutPlanId] = useState<string | null>(null);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<SubscriptionInvoiceDoc | null>(null);
  const [billingMessage, setBillingMessage] = useState<{
    tone: 'success' | 'warning' | 'danger' | 'info';
    text: string;
  } | null>(null);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [verifyNote, setVerifyNote] = useState('');

  const verifiedCallbackRef = useRef<string>('');
  const billingMessageRef = useRef<HTMLDivElement | null>(null);
  const needsEmailVerification = Boolean(!isDemoMode && user && !user.emailVerified);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const id = window.setInterval(() => {
      setVerifyCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [verifyCooldown]);

  useEffect(() => {
    if (!needsEmailVerification) return;
    const checkOnReturn = () => {
      if (document.visibilityState === 'visible') {
        void authService.refreshEmailVerification().catch(() => {});
      }
    };
    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => {
      window.removeEventListener('focus', checkOnReturn);
      document.removeEventListener('visibilitychange', checkOnReturn);
    };
  }, [needsEmailVerification]);

  useEffect(() => {
    if (effectiveSubscription?.preferredCurrency) {
      setCurrency(effectiveSubscription.preferredCurrency);
    }
    if (effectiveSubscription?.preferredInterval) {
      setInterval(effectiveSubscription.preferredInterval);
    }
  }, [effectiveSubscription?.preferredCurrency, effectiveSubscription?.preferredInterval]);

  const merchantId = activeMerchant?.id ?? '';

  // Handle Paystack redirect callback (?reference=... or ?trxref=...) — verify strictly on backend
  useEffect(() => {
    const refParam = searchParams.get('reference') || searchParams.get('trxref');
    if (!refParam || !merchantId || verifiedCallbackRef.current === refParam) return;
    verifiedCallbackRef.current = refParam;

    let cancelled = false;
    setVerifyingRef(refParam);
    setBillingMessage({
      tone: 'info',
      text: `Verifying Paystack payment reference ${refParam} with the server...`,
    });

    billingService
      .verifyPaystackPayment({ merchantId, reference: refParam })
      .then((res) => {
        if (cancelled) return;
        if (res.status === 'success') {
          setBillingMessage({ tone: 'success', text: res.message });
          showToast({ variant: 'success', title: 'Subscription activated', description: res.message });
        } else {
          setBillingMessage({
            tone: res.status === 'pending' ? 'warning' : 'danger',
            text: res.message,
          });
          showToast({ variant: 'error', title: 'Payment not completed', description: res.message });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Unable to verify payment.';
        setBillingMessage({ tone: 'danger', text: msg });
        showToast({ variant: 'error', title: 'Verification error', description: msg });
      })
      .finally(() => {
        if (!cancelled) {
          setVerifyingRef(null);
          navigate(ROUTES.BILLING, { replace: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, merchantId, navigate, showToast]);

  const activePlans = useMemo(
    () =>
      plans
        .filter((p) => p.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [plans]
  );

  const merchantTxs = useMemo(
    () => paymentTransactions.filter((t) => t.merchantId === merchantId),
    [paymentTransactions, merchantId]
  );

  const merchantInvoices = useMemo(
    () => subscriptionInvoices.filter((i) => i.merchantId === merchantId),
    [subscriptionInvoices, merchantId]
  );

  if (!activeMerchant) return null;

  const stateMeta = getStateLabel(entitlement.state);

  const handleCurrencyChange = async (nextCurrency: BillingCurrency) => {
    setCurrency(nextCurrency);
    try {
      await billingService.updateBillingPreferences(merchantId, { currency: nextCurrency });
    } catch {
      // Preference update will also persist on checkout initialization
    }
  };

  const handleIntervalChange = async (nextInterval: BillingInterval) => {
    setInterval(nextInterval);
    try {
      await billingService.updateBillingPreferences(merchantId, { interval: nextInterval });
    } catch {
      // Non-blocking
    }
  };

  const handleCheckout = async (plan: PlanDoc) => {
    if (checkingOutPlanId !== null) return;
    setBillingMessage(null);
    setCheckingOutPlanId(plan.planId);
    try {
      const purpose =
        entitlement.isPaidActive && entitlement.planId === plan.planId
          ? 'subscription_renewal'
          : entitlement.isPaidActive
          ? 'plan_change'
          : 'subscription_new';

      const result = await billingService.initializePaystackCheckout({
        merchantId,
        planId: plan.planId,
        interval,
        currency,
        purpose,
      });
      setBillingMessage({
        tone: 'info',
        text: `Redirecting to Paystack checkout for ${plan.name} (${formatMinorCurrency(
          result.expectedAmountMinor,
          result.currency
        )})...`,
      });
      window.location.assign(result.authorizationUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start Paystack checkout.';
      const isVerifyRequired = /verify your email|verified email/i.test(msg);
      setBillingMessage({
        tone: isVerifyRequired ? 'warning' : 'danger',
        text: isVerifyRequired
          ? 'Please confirm your email address using the box above, then tap Pay to complete your subscription.'
          : msg,
      });
      showToast({
        variant: isVerifyRequired ? 'info' : 'error',
        title: isVerifyRequired ? 'Please confirm your email first' : 'Checkout unavailable',
        description: isVerifyRequired
          ? 'Tap "Send verification email" at the top of Billing, open the link in your Inbox or Spam folder, then try again.'
          : msg,
      });
      requestAnimationFrame(() => {
        billingMessageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } finally {
      setCheckingOutPlanId(null);
    }
  };

  const handleSendBillingVerification = async () => {
    if (verifyCooldown > 0) return;
    setSendingVerify(true);
    setVerifyNote('');
    try {
      await authService.resendVerificationEmail();
      setVerifyCooldown(20);
      setVerifyNote(
        'Confirmation link sent. Check your Inbox, Spam, Junk, or Promotions folder, then tap "I\'ve verified my email".'
      );
      showToast({
        variant: 'success',
        title: 'Confirmation link sent',
        description: 'Check your Inbox, Spam, Junk, or Promotions folder.',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'We could not send the confirmation email just now. Please try again in a moment.';
      if (/already requested|too many|recently|wait/i.test(msg)) {
        setVerifyCooldown(20);
      }
      setVerifyNote(msg);
    } finally {
      setSendingVerify(false);
    }
  };

  const handleCheckBillingVerification = async () => {
    setCheckingVerify(true);
    setVerifyNote('');
    try {
      const ok = await authService.refreshEmailVerification();
      if (ok) {
        setBillingMessage({
          tone: 'success',
          text: 'Your email is confirmed. You can now proceed with payment below.',
        });
        showToast({ variant: 'success', title: 'Email confirmed', description: 'You can pay now.' });
      } else {
        setVerifyNote(
          'Your email is not confirmed yet. Open the link from your Inbox, Spam, Junk, or Promotions folder first.'
        );
      }
    } catch {
      setVerifyNote('We could not refresh your verification status right now. Please try again.');
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleVerifyTransaction = async (tx: PaymentTransactionDoc) => {
    setVerifyingRef(tx.reference);
    setBillingMessage(null);
    try {
      const res = await billingService.verifyPaystackPayment({
        merchantId,
        reference: tx.reference,
      });
      setBillingMessage({
        tone: res.status === 'success' ? 'success' : 'warning',
        text: res.message,
      });
      showToast({
        variant: res.status === 'success' ? 'success' : 'info',
        title: res.status === 'success' ? 'Payment verified' : 'Payment status checked',
        description: res.message,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed.';
      setBillingMessage({ tone: 'danger', text: msg });
      showToast({ variant: 'error', title: 'Verification failed', description: msg });
    } finally {
      setVerifyingRef(null);
    }
  };

  const handleConfirmCancel = async () => {
    setCancelling(true);
    try {
      await billingService.cancelSubscriptionAtPeriodEnd(merchantId);
      setCancelModalOpen(false);
      showToast({
        variant: 'info',
        title: 'Auto-renewal cancelled',
        description:
          'Your paid access continues until the end of the current period. All data stays preserved.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not cancel auto-renewal',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCancelling(false);
    }
  };

  const usageRows = [
    {
      label: 'Active stores',
      used: usageSnapshot.storeCount,
      limit: entitlement.limits.maxStores,
      reached: entitlement.storeLimitReached,
    },
    {
      label: 'Staff seats (active + invites)',
      used: usageSnapshot.staffCount,
      limit: entitlement.limits.maxStaff,
      reached: entitlement.staffLimitReached,
    },
    {
      label: 'Catalogue products',
      used: usageSnapshot.productCount,
      limit: entitlement.limits.maxProducts,
      reached: entitlement.productLimitReached,
    },
    {
      label: 'Voice notes & Assistant uses',
      used: usageSnapshot.aiScansUsedThisMonth,
      limit: entitlement.limits.aiScansPerMonth,
      reached: entitlement.aiLimitReached,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Billing & Subscription"
        subtitle={`Manage ${activeMerchant.name}'s package, usage limits, Paystack payments, and receipts.`}
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => navigate(ROUTES.REPORTS)}
          >
            Export records (CSV)
          </Button>
        }
      />

      {needsEmailVerification && (
        <div
          role="status"
          className="mb-5 rounded-[10px] border border-[#E7D8B6] bg-[#FFFDF7] p-4"
        >
          <div className="flex items-start gap-2.5">
            <MailCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="font-semibold text-[var(--text-primary)]">
                Please confirm your email to make a payment
              </p>
              <p className="mt-1 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                Before paying on Paystack, we need to confirm{' '}
                <strong className="text-[var(--text-primary)]">{user?.email}</strong> so your
                receipts and account stay safe. Tap below to get your link, and check your Inbox,
                Spam, Junk, or Promotions folder.
              </p>
              {verifyNote && (
                <p className="mt-2 text-[12px] leading-[18px] text-[var(--text-primary)]">
                  {verifyNote}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={sendingVerify}
                  disabled={verifyCooldown > 0}
                  onClick={handleSendBillingVerification}
                >
                  {verifyCooldown > 0
                    ? `Send again (${verifyCooldown}s)`
                    : 'Send verification email'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={checkingVerify}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={handleCheckBillingVerification}
                >
                  I&apos;ve verified my email
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {billingMessage && (
        <div
          ref={billingMessageRef}
          role="status"
          className={`mb-5 flex items-start gap-2.5 rounded-[8px] border px-4 py-3 text-[13px] ${
            billingMessage.tone === 'success'
              ? 'border-[var(--success)]/40 bg-[var(--success-bg)] text-[var(--success)]'
              : billingMessage.tone === 'danger'
              ? 'border-[var(--danger)]/40 bg-[var(--danger-bg)] text-[var(--danger)]'
              : billingMessage.tone === 'warning'
              ? 'border-[var(--warning)]/40 bg-[var(--warning-bg)] text-[var(--warning)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]'
          }`}
        >
          {billingMessage.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{billingMessage.text}</span>
        </div>
      )}

      {entitlement.isReadOnly && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-[10px] border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-4 text-[13px] text-[var(--danger)]"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">
                {entitlement.isSuspended
                  ? 'Account suspended, Read-only mode active'
                  : entitlement.reasonCode === 'SUBSCRIPTION_REQUIRED'
                  ? 'Subscription required for this workspace, Read-only mode active'
                  : 'Trial or subscription expired, Read-only mode active'}
              </p>
              <p className="mt-1 text-[var(--text-primary)]">
                {entitlement.reasonMessage} All existing products, sales, purchases, and reports
                remain intact and exportable to CSV.
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => navigate(ROUTES.REPORTS)}
          >
            Go to CSV exports
          </Button>
        </div>
      )}

      {/* Current Subscription & Usage Overview */}
      <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Current plan</p>
              <h2 className="mt-0.5 text-[20px] font-semibold text-[var(--text-primary)]">
                {entitlement.planName}
              </h2>
            </div>
            <span
              className={`inline-flex items-center rounded-[6px] border px-2.5 py-1 text-[12px] font-medium ${stateMeta.toneClass}`}
            >
              {entitlement.planName === 'Platform Admin (Free)'
                ? 'Admin Free (Active)'
                : stateMeta.label}
            </span>
          </div>

          <dl className="mt-4 divide-y divide-[var(--border-subtle)] text-[13px]">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[var(--text-secondary)]">Billing interval &amp; currency</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {effectiveSubscription?.preferredInterval === 'annual' ? 'Annual' : 'Monthly'} ·{' '}
                {effectiveSubscription?.preferredCurrency ?? currency}
              </dd>
            </div>

            {entitlement.planName !== 'Platform Admin (Free)' &&
              effectiveSubscription?.trialStartedAt && (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Free trial window</dt>
                  <dd className="text-right font-medium tabular-nums text-[var(--text-primary)]">
                    {formatDateTime(effectiveSubscription.trialStartedAt)} →{' '}
                    {effectiveSubscription.trialExpiresAt
                      ? formatDateTime(effectiveSubscription.trialExpiresAt)
                      : '—'}
                  </dd>
                </div>
              )}

            {entitlement.isTrialing && (trialCountdown || entitlement.trialDaysRemaining !== null) && (
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <dt className="text-[var(--text-secondary)]">Trial time remaining</dt>
                <dd className="font-semibold tabular-nums text-[var(--accent)]">
                  {trialCountdown
                    ? `Day ${trialCountdown.currentDay} of ${trialCountdown.totalDays} · ${trialCountdown.label} (no card required)`
                    : `${entitlement.trialDaysRemaining} day(s) remaining (no card required)`}
                </dd>
              </div>
            )}

            {effectiveSubscription?.currentPeriodEnd && (
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Current paid period ends</dt>
                <dd className="font-medium tabular-nums text-[var(--text-primary)]">
                  {formatDate(effectiveSubscription.currentPeriodEnd)}
                  {entitlement.periodDaysRemaining !== null
                    ? ` (${entitlement.periodDaysRemaining} day(s) left)`
                    : ''}
                </dd>
              </div>
            )}

            {entitlement.isInGracePeriod && effectiveSubscription?.graceEndsAt && (
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--warning)] font-medium">Grace period deadline</dt>
                <dd className="font-semibold tabular-nums text-[var(--warning)]">
                  {formatDate(effectiveSubscription.graceEndsAt)} (
                  {entitlement.graceDaysRemaining ?? 0} day(s) left)
                </dd>
              </div>
            )}

            {effectiveSubscription?.lastPaymentReference && (
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Last verified reference</dt>
                <dd className="font-mono text-[12px] text-[var(--text-primary)]">
                  {effectiveSubscription.lastPaymentReference}
                </dd>
              </div>
            )}
          </dl>

          {entitlement.isPaidActive &&
            effectiveSubscription &&
            !effectiveSubscription.cancelAtPeriodEnd &&
            effectiveSubscription.provider === 'paystack' && (
              <div className="mt-4 flex justify-end border-t border-[var(--border-subtle)] pt-4">
                <Button
                  variant="tertiary"
                  size="sm"
                  onClick={() => setCancelModalOpen(true)}
                >
                  Cancel auto-renewal
                </Button>
              </div>
            )}
        </Card>

        <Card className="lg:col-span-6">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Workspace usage vs package allowance
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
            Measured live against your active {entitlement.planName} package limits.
          </p>

          <div className="mt-4 space-y-4">
            {usageRows.map((row) => {
              const pct =
                row.limit > 0 ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 100;
              return (
                <div key={row.label}>
                  <div className="mb-1.5 flex items-center justify-between text-[13px]">
                    <span className="font-medium text-[var(--text-primary)]">{row.label}</span>
                    <span
                      className={`tabular-nums font-semibold ${
                        row.reached ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {row.used.toLocaleString()} / {row.limit.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-[4px] bg-[var(--surface-muted)]">
                    <div
                      className={`h-full transition-all ${
                        row.reached
                          ? 'bg-[var(--danger)]'
                          : pct >= 85
                          ? 'bg-[var(--warning)]'
                          : 'bg-[var(--accent)]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Plan Selection & Currency/Interval Controls */}
      <Card className="mb-6">
        <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
              Subscription packages
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              {entitlement.planName === 'Platform Admin (Free)'
                ? 'Your Platform Admin workspace is permanently free with full access. No trial or payment is required. Merchant packages are shown below for reference.'
                : entitlement.isTrialing
                ? 'You can subscribe anytime before your 7-day trial ends to activate your paid plan immediately. Annual billing grants 12 months for the price of 10 months.'
                : 'Select your preferred billing currency and cycle. Annual billing grants 12 months for the price of 10 months.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Currency selector */}
            <div
              role="group"
              aria-label="Billing currency"
              className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-1"
            >
              {(['NGN', 'USD'] as BillingCurrency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => handleCurrencyChange(cur)}
                  className={`min-h-[34px] rounded-[6px] px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                    currency === cur
                      ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cur === 'NGN' ? 'NGN (₦)' : 'USD ($)'}
                </button>
              ))}
            </div>

            {/* Interval selector */}
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-1"
            >
              <button
                type="button"
                onClick={() => handleIntervalChange('monthly')}
                className={`min-h-[34px] rounded-[6px] px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                  interval === 'monthly'
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => handleIntervalChange('annual')}
                className={`min-h-[34px] rounded-[6px] px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                  interval === 'annual'
                    ? 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Annual (2 months free)
              </button>
            </div>
          </div>
        </div>

        {currency === 'USD' && !platformSettings.usdInternationalPaymentsEnabled && (
          <div className="mt-4 flex items-start gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[12px] text-[var(--warning)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              USD prices are configured independently without FX conversion. Note: USD card
              settlement on Paystack requires merchant international-payout approval on the company
              Paystack account.
            </span>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {activePlans.map((plan) => {
            const minorAmount = getPlanPriceMinor(plan, currency, interval);
            const isCurrentPlan =
              entitlement.isPaidActive && entitlement.planId === plan.planId;
            const isThisPlanCheckingOut = checkingOutPlanId === plan.planId;
            const disabled =
              isDemoMode || entitlement.isSuspended || minorAmount <= 0 || isThisPlanCheckingOut;

            return (
              <div
                key={plan.planId}
                className={`flex flex-col justify-between rounded-[10px] border p-5 ${
                  isCurrentPlan
                    ? 'border-[var(--accent)] bg-[var(--accent-pale)]/30'
                    : 'border-[var(--border)] bg-[var(--surface)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      {plan.name}
                    </h3>
                    {isCurrentPlan && (
                      <span className="rounded-[6px] bg-[var(--accent-pale)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        Current plan
                      </span>
                    )}
                  </div>
                  <p className="mt-1 min-h-[36px] text-[12px] leading-[18px] text-[var(--text-secondary)]">
                    {plan.description}
                  </p>

                  <div className="mt-4 border-y border-[var(--border-subtle)] py-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[24px] font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatMinorCurrency(minorAmount, currency)}
                      </span>
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        /{interval === 'annual' ? 'year' : 'month'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                      {currency === 'NGN'
                        ? `USD option: ${formatMinorCurrency(
                            getPlanPriceMinor(plan, 'USD', interval),
                            'USD'
                          )}`
                        : `NGN option: ${formatMinorCurrency(
                            getPlanPriceMinor(plan, 'NGN', interval),
                            'NGN'
                          )}`}
                    </p>
                  </div>

                  <ul className="mt-4 space-y-2 text-[13px] text-[var(--text-primary)]">
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Stores / branches</span>
                      <span className="font-medium tabular-nums">{plan.limits.maxStores}</span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Staff seats</span>
                      <span className="font-medium tabular-nums">{plan.limits.maxStaff}</span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Products catalogue</span>
                      <span className="font-medium tabular-nums">
                        {plan.limits.maxProducts.toLocaleString()}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Voice notes / month</span>
                      <span className="font-medium tabular-nums">
                        {getVoiceAllowanceForPlan({
                          planId: plan.planId,
                          interval,
                          isPaidActive: true,
                        }).monthlyCount.toLocaleString()}{' '}
                        notes
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Max voice recording length</span>
                      <span className="font-medium tabular-nums">
                        {getVoiceAllowanceForPlan({
                          planId: plan.planId,
                          interval,
                          isPaidActive: true,
                        }).maxMinutesPerClip}{' '}
                        min
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Reports access</span>
                      <span className="font-medium">
                        {plan.planId === 'starter' ? '80% (Core + monthly)' : '100% (Full + yearly)'}
                      </span>
                    </li>
                    <li className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">CSV exports</span>
                      <span className="font-medium">
                        {plan.planId === 'starter'
                          ? 'Up to 1 month'
                          : 'Unlimited custom & yearly'}
                      </span>
                    </li>
                  </ul>
                  {plan.planId === 'starter' && interval === 'monthly' && (
                    <p className="mt-3 rounded-[8px] border border-[var(--warning)]/30 bg-[var(--warning-bg)] px-2.5 py-2 text-[11px] leading-[16px] text-[var(--warning)]">
                      Starter monthly includes 6 voice notes (3 min max each). Pay yearly or upgrade to Growth for up to 15 min per recording and 100% of reports.
                    </p>
                  )}
                </div>

                <div className="mt-5 pt-2">
                  <Button
                    variant={isCurrentPlan ? 'secondary' : 'primary'}
                    className="w-full"
                    disabled={disabled}
                    loading={isThisPlanCheckingOut}
                    aria-disabled={checkingOutPlanId !== null && !isThisPlanCheckingOut ? true : undefined}
                    leftIcon={<CreditCard className="h-4 w-4" />}
                    onClick={() => handleCheckout(plan)}
                  >
                    {isThisPlanCheckingOut
                      ? 'Starting checkout...'
                      : isCurrentPlan
                      ? `Renew ${plan.name} via Paystack`
                      : `Subscribe with Paystack`}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Transactions & Invoices */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Payment attempts &amp; Paystack references
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Every payment is verified server-to-server before subscription activation.
              </p>
            </div>
          </div>

          {merchantTxs.length === 0 ? (
            <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-8 text-center text-[13px] text-[var(--text-secondary)]">
              No Paystack payment transactions yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Reference</th>
                    <th className="px-3 py-2 font-medium">Package</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {merchantTxs.map((tx) => {
                    const cur = tx.actualCurrency || tx.requestedCurrency;
                    const minor = tx.actualAmountMinor ?? tx.expectedAmountMinor;
                    return (
                      <tr key={tx.reference}>
                        <td className="px-3 py-2.5">
                          <span className="block font-mono text-[12px] text-[var(--text-primary)]">
                            {tx.reference}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)]">
                            {formatDateTime(tx.createdAt)} · {tx.mode.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 capitalize">
                          {tx.planId} · {tx.interval}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatMinorCurrency(minor, cur)}
                        </td>
                        <td className="px-3 py-2.5 capitalize">{tx.status}</td>
                        <td className="px-3 py-2.5 text-right">
                          {tx.status === 'pending' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={verifyingRef === tx.reference}
                              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                              onClick={() => handleVerifyTransaction(tx)}
                            >
                              Verify
                            </Button>
                          )}
                          {(tx.status === 'failed' || tx.status === 'abandoned') && (
                            <Button
                              variant="secondary"
                              size="sm"
                              leftIcon={<ArrowRight className="h-3.5 w-3.5" />}
                              onClick={() => {
                                const plan =
                                  plans.find((p) => p.planId === tx.planId) ?? activePlans[0];
                                if (plan) handleCheckout(plan);
                              }}
                            >
                              Retry
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Invoices &amp; receipts
          </h2>
          <p className="mb-3 text-[12px] text-[var(--text-secondary)]">
            Issued automatically for settled Paystack payments.
          </p>

          {merchantInvoices.length === 0 ? (
            <p className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] py-8 text-center text-[13px] text-[var(--text-secondary)]">
              Receipts appear here once a payment is verified.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
              {merchantInvoices.map((inv) => (
                <div
                  key={inv.invoiceId}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-primary)]">{inv.invoiceNumber}</p>
                    <p className="truncate text-[12px] text-[var(--text-secondary)]">
                      {inv.planName} ({inv.interval}) · {formatDate(inv.issuedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-semibold tabular-nums">
                      {formatMinorCurrency(inv.totalMinor, inv.currency)}
                    </span>
                    <Button
                      variant="tertiary"
                      size="sm"
                      leftIcon={<FileText className="h-3.5 w-3.5" />}
                      onClick={() => setSelectedInvoice(inv)}
                    >
                      View
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Policies & Support Footer */}
      <Card>
        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
          Subscription policies &amp; billing support
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-4 text-[12px] leading-[18px] text-[var(--text-secondary)] md:grid-cols-3">
          <div>
            <p className="font-semibold text-[var(--text-primary)]">Cancellation policy</p>
            <p className="mt-1">{platformSettings.cancellationPolicySummary}</p>
          </div>
          <div>
            <p className="font-semibold text-[var(--text-primary)]">Refund policy</p>
            <p className="mt-1">{platformSettings.refundPolicySummary}</p>
          </div>
          <div>
            <p className="font-semibold text-[var(--text-primary)]">StickSmart Billing Support</p>
            <p className="mt-1">Email: {platformSettings.supportEmail}</p>
            {platformSettings.supportPhone && <p>Phone: {platformSettings.supportPhone}</p>}
            <p>Hours: {platformSettings.supportHours}</p>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        onConfirm={handleConfirmCancel}
        loading={cancelling}
        destructive
        title="Cancel subscription auto-renewal?"
        consequence="Your workspace keeps paid access until the current period ends, then switches cleanly to read-only mode. None of your business records will be deleted."
        confirmLabel="Cancel auto-renewal"
      />

      <Modal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? `Receipt ${selectedInvoice.invoiceNumber}` : 'Receipt'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelectedInvoice(null)}>
              Close
            </Button>
            <Button variant="primary" onClick={() => window.print()}>
              Print receipt
            </Button>
          </>
        }
      >
        {selectedInvoice && (
          <div className="space-y-3 text-[13px]">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <p className="font-semibold text-[var(--text-primary)]">StickSmart / Sticksmartix</p>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Billed to: {selectedInvoice.merchantName || activeMerchant.name}
              </p>
            </div>
            <dl className="divide-y divide-[var(--border-subtle)]">
              <div className="flex justify-between py-2">
                <dt className="text-[var(--text-secondary)]">Package</dt>
                <dd className="font-medium capitalize">
                  {selectedInvoice.planName} ({selectedInvoice.interval})
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--text-secondary)]">Coverage period</dt>
                <dd className="tabular-nums">
                  {formatDate(selectedInvoice.periodStart)} → {formatDate(selectedInvoice.periodEnd)}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--text-secondary)]">Payment reference</dt>
                <dd className="font-mono text-[12px]">{selectedInvoice.paymentReference}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--text-secondary)]">Status</dt>
                <dd className="font-semibold uppercase">{selectedInvoice.status}</dd>
              </div>
              <div className="flex justify-between py-2 text-[15px] font-semibold">
                <dt>Total paid</dt>
                <dd className="tabular-nums">
                  {formatMinorCurrency(selectedInvoice.totalMinor, selectedInvoice.currency)}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>
    </div>
  );
}
