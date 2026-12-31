import { z } from 'zod';

export const APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL = 'officialdylalux@gmail.com';
export const APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS = [
  'officialdylalux@gmail.com',
  'sticksmartix@gmail.com',
] as const;

export function isBootstrapSuperAdminEmail(email?: string | null): boolean {
  const normalized = String(email ?? '').trim().toLowerCase();
  return (APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export type BillingCurrency = 'NGN' | 'USD';
export type BillingInterval = 'monthly' | 'annual';

export type SubscriptionState =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'cancelled'
  | 'expired'
  | 'suspended'
  | 'incomplete';

export type PlatformAdminRole =
  | 'platform_super_admin'
  | 'billing_admin'
  | 'support_admin'
  | 'readonly_analyst';

export type PlatformAdminPermission =
  | 'overview.view'
  | 'merchants.view'
  | 'merchants.suspend'
  | 'trials.manage'
  | 'plans.manage'
  | 'subscriptions.view'
  | 'subscriptions.manage'
  | 'payments.view'
  | 'refunds.manage'
  | 'usage.view'
  | 'admins.manage'
  | 'notifications.manage'
  | 'audit.view'
  | 'settings.manage';

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformAdminRole, readonly PlatformAdminPermission[]> = {
  platform_super_admin: [
    'overview.view',
    'merchants.view',
    'merchants.suspend',
    'trials.manage',
    'plans.manage',
    'subscriptions.view',
    'subscriptions.manage',
    'payments.view',
    'refunds.manage',
    'usage.view',
    'admins.manage',
    'notifications.manage',
    'audit.view',
    'settings.manage',
  ],
  billing_admin: [
    'overview.view',
    'merchants.view',
    'trials.manage',
    'plans.manage',
    'subscriptions.view',
    'subscriptions.manage',
    'payments.view',
    'refunds.manage',
    'usage.view',
    'notifications.manage',
    'audit.view',
  ],
  support_admin: [
    'overview.view',
    'merchants.view',
    'merchants.suspend',
    'trials.manage',
    'subscriptions.view',
    'usage.view',
    'audit.view',
  ],
  readonly_analyst: [
    'overview.view',
    'merchants.view',
    'subscriptions.view',
    'payments.view',
    'usage.view',
    'audit.view',
  ],
};

export function hasPlatformPermission(
  role: PlatformAdminRole | undefined,
  perm: PlatformAdminPermission
): boolean {
  if (!role) return false;
  return PLATFORM_ROLE_PERMISSIONS[role]?.includes(perm) ?? false;
}

export interface PlanLimits {
  maxStores: number;
  maxStaff: number;
  maxProducts: number;
  aiScansPerMonth: number;
}

export interface PlanFeatures {
  reportsExport: boolean;
  aiAssistant: boolean;
  multiStore: boolean;
  auditHistory: boolean;
}

export interface PlanDoc {
  planId: string;
  name: string;
  description: string;
  ngnMonthlyMinor: number; // kobo (e.g. 450000 = ₦4,500)
  ngnAnnualMinor: number; // kobo (10 * monthly = ₦45,000)
  usdMonthlyMinor: number; // cents (e.g. 500 = $5.00)
  usdAnnualMinor: number; // cents (10 * monthly = $50.00)
  limits: PlanLimits;
  features: PlanFeatures;
  sortOrder: number;
  status: 'draft' | 'active' | 'archived';
  version: number;
  effectiveAt: string;
  updatedAt: string;
  updatedByUid?: string;
}

const DEFAULT_PLAN_TIMESTAMP = '2026-12-01T00:00:00.000Z';

export const DEFAULT_PLANS: PlanDoc[] = [
  {
    planId: 'starter',
    name: 'Starter',
    description: 'Essential stock, daily sales, and profit tracker for a single shop. 6 voice notes/month on monthly plans.',
    ngnMonthlyMinor: 450000, // ₦4,500
    ngnAnnualMinor: 4800000, // ₦48,000 (saves ₦6,000/yr)
    usdMonthlyMinor: 500, // $5
    usdAnnualMinor: 5400, // $54 (saves $6/yr)
    limits: {
      maxStores: 1,
      maxStaff: 2,
      maxProducts: 500,
      aiScansPerMonth: 6,
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: false,
      auditHistory: true,
    },
    sortOrder: 1,
    status: 'active',
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP,
  },
  {
    planId: 'growth',
    name: 'Growth',
    description: 'Full reports, custom CSV exports, 30 voice notes/month (up to 15 min on annual), and up to 3 stores.',
    ngnMonthlyMinor: 990000, // ₦9,900
    ngnAnnualMinor: 10800000, // ₦108,000 (saves ₦10,800/yr)
    usdMonthlyMinor: 1200, // $12
    usdAnnualMinor: 13000, // $130 (saves $14/yr)
    limits: {
      maxStores: 3,
      maxStaff: 8,
      maxProducts: 3000,
      aiScansPerMonth: 30,
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: true,
      auditHistory: true,
    },
    sortOrder: 2,
    status: 'active',
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP,
  },
  {
    planId: 'business',
    name: 'Business',
    description: 'High-volume retail & wholesale across 10 stores with 100 voice notes/month (250/mo & 15 min on annual).',
    ngnMonthlyMinor: 1990000, // ₦19,900
    ngnAnnualMinor: 21600000, // ₦216,000 (saves ₦22,800/yr)
    usdMonthlyMinor: 2500, // $25
    usdAnnualMinor: 27000, // $270 (saves $30/yr)
    limits: {
      maxStores: 10,
      maxStaff: 25,
      maxProducts: 10000,
      aiScansPerMonth: 100,
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: true,
      auditHistory: true,
    },
    sortOrder: 3,
    status: 'active',
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP,
  },
];

export type CsvExportScope = 'none' | 'monthly' | 'full';
export type ReportAccessLevel = 'free_preview' | 'starter_80' | 'full_100';

export interface VoiceAllowance {
  monthlyCount: number;
  maxMinutesPerClip: number;
  maxSecondsPerClip: number;
  warningMessage: string | null;
}

/**
 * Computes plan- and billing-interval-aware voice note limits.
 * Monthly plans keep tighter minute caps; yearly plans unlock 10 to 15 minute clips
 * and higher monthly note allowances.
 */
export function getVoiceAllowanceForPlan(params: {
  planId: string;
  interval?: BillingInterval | null;
  isTrialing?: boolean;
  isPaidActive?: boolean;
  isSuperAdmin?: boolean;
}): VoiceAllowance {
  const { planId, interval, isTrialing, isPaidActive, isSuperAdmin } = params;
  if (isSuperAdmin) {
    return {
      monthlyCount: 99999,
      maxMinutesPerClip: 15,
      maxSecondsPerClip: 900,
      warningMessage: null,
    };
  }
  const annual = interval === 'annual';
  if (isTrialing && !isPaidActive) {
    return {
      monthlyCount: 6,
      maxMinutesPerClip: 3,
      maxSecondsPerClip: 180,
      warningMessage:
        'Free trial limit: 6 voice notes (up to 3 minutes each). Speak clearly and check your words before saving so you do not waste a use.',
    };
  }
  if (!isPaidActive) {
    return {
      monthlyCount: 0,
      maxMinutesPerClip: 0,
      maxSecondsPerClip: 0,
      warningMessage: 'Upgrade your plan to continue recording voice notes.',
    };
  }
  if (planId === 'business') {
    const maxMin = annual ? 15 : 10;
    return {
      monthlyCount: annual ? 250 : 100,
      maxMinutesPerClip: maxMin,
      maxSecondsPerClip: maxMin * 60,
      warningMessage: null,
    };
  }
  if (planId === 'growth') {
    const maxMin = annual ? 15 : 6;
    return {
      monthlyCount: annual ? 60 : 30,
      maxMinutesPerClip: maxMin,
      maxSecondsPerClip: maxMin * 60,
      warningMessage: annual
        ? null
        : 'Growth monthly limit: up to 6 minutes per voice note. Switch to yearly for 15-minute recordings and 60 notes/month.',
    };
  }
  // Starter (default lowest tier)
  const maxMin = annual ? 10 : 3;
  return {
    monthlyCount: annual ? 15 : 6,
    maxMinutesPerClip: maxMin,
    maxSecondsPerClip: maxMin * 60,
    warningMessage: annual
      ? 'Starter yearly plan: 15 voice notes/month (up to 10 minutes each). Speak clearly and check your words so every note counts.'
      : 'Starter plan warning: you only have 6 voice notes per month (up to 3 minutes each). Speak clearly and organize your words fast so your minutes and uses do not finish early. Pay yearly or upgrade to Growth for up to 15-minute recordings.',
  };
}

/**
 * Determines how much of the Reports screen is unlocked:
 * - Expired/free users: basic snapshot preview only.
 * - Starter users: ~80% (core sales, cash, capital, profit, expenses, monthly report).
 * - Growth / Business / Trial / Super Admin: 100% unlocked.
 */
export function getReportAccessForPlan(params: {
  planId: string;
  isTrialing?: boolean;
  isPaidActive?: boolean;
  isSuperAdmin?: boolean;
}): ReportAccessLevel {
  const { planId, isTrialing, isPaidActive, isSuperAdmin } = params;
  if (isSuperAdmin) return 'full_100';
  if (isTrialing && !isPaidActive) return 'full_100';
  if (!isPaidActive) return 'free_preview';
  if (planId === 'growth' || planId === 'business') return 'full_100';
  return 'starter_80';
}

/**
 * Determines CSV export access by plan tier:
 * - Free/expired: locked ('none')
 * - Starter: current-day / week / month exports ('monthly')
 * - Growth / Business / Trial / Super Admin: full custom/yearly/all-time exports ('full')
 */
export function getCsvExportScopeForPlan(params: {
  planId: string;
  isTrialing?: boolean;
  isPaidActive?: boolean;
  isSuperAdmin?: boolean;
}): CsvExportScope {
  const { planId, isTrialing, isPaidActive, isSuperAdmin } = params;
  if (isSuperAdmin) return 'full';
  if (isTrialing && !isPaidActive) return 'monthly';
  if (!isPaidActive) return 'none';
  if (planId === 'growth' || planId === 'business') return 'full';
  return 'monthly';
}

export interface NotificationTriggerConfig {
  trialStarted: boolean;
  trialExpiryReminderDays: number[]; // e.g. [3, 1]
  paymentSucceeded: boolean;
  paymentFailed: boolean;
  subscriptionRenewed: boolean;
  subscriptionCancelled: boolean;
  planOrLimitChanged: boolean;
  adminOverrideNotice: boolean;
}

export interface PlatformSettingDoc {
  settingId: string; // 'global'
  trialDays: number;
  gracePeriodDays: number;
  requireCardForTrial: boolean;
  trialExpiryBehavior: 'read_only';
  paystackTestModeOnly: boolean;
  usdInternationalPaymentsEnabled: boolean;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  refundPolicySummary: string;
  cancellationPolicySummary: string;
  notificationTriggers: NotificationTriggerConfig;
  updatedAt: string;
  updatedByUid?: string;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettingDoc = {
  settingId: 'global',
  trialDays: 7,
  gracePeriodDays: 3,
  requireCardForTrial: false,
  trialExpiryBehavior: 'read_only',
  paystackTestModeOnly: false,
  usdInternationalPaymentsEnabled: false,
  supportEmail: 'sticksmartix@gmail.com',
  supportPhone: '',
  supportHours: 'Mon - Sat, 8:00 AM - 6:00 PM WAT',
  refundPolicySummary:
    'Refunds for duplicate or failed-activation charges are reviewed and initiated by StickSmart Billing Admins via Paystack.',
  cancellationPolicySummary:
    'Cancellations take effect at the end of the current paid billing cycle. Merchant data remains readable and exportable.',
  notificationTriggers: {
    trialStarted: true,
    trialExpiryReminderDays: [3, 1],
    paymentSucceeded: true,
    paymentFailed: true,
    subscriptionRenewed: true,
    subscriptionCancelled: true,
    planOrLimitChanged: true,
    adminOverrideNotice: true,
  },
  updatedAt: DEFAULT_PLAN_TIMESTAMP,
};

export interface MerchantSubscriptionDoc {
  merchantId: string;
  planId: string;
  planVersion: number;
  planNameSnapshot?: string;
  state: SubscriptionState;
  preferredCurrency: BillingCurrency;
  preferredInterval: BillingInterval;
  provider: 'none' | 'paystack' | 'admin_comp';
  trialStartedAt?: string;
  trialExpiresAt?: string;
  trialExtendedByDays?: number;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  graceStartedAt?: string;
  graceEndsAt?: string;
  cancelAtPeriodEnd: boolean;
  cancelledAt?: string;
  suspendedAt?: string;
  suspensionReason?: string;
  pendingPaymentReference?: string;
  lastPaymentReference?: string;
  lastPaymentAmountMinor?: number;
  lastPaymentCurrency?: BillingCurrency;
  lastVerifiedAt?: string;
  manualOverride?: boolean;
  manualOverrideReason?: string;
  comped?: boolean;
  discountNote?: string;
  lockedLimits?: PlanLimits;
  aiUsageMonth: string; // YYYY-MM
  aiScansUsedThisMonth: number;
  supportNotes?: string;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
  updatedByUid?: string;
}

export interface PaymentTransactionDoc {
  txId: string;
  reference: string;
  provider: 'paystack';
  providerReference?: string;
  merchantId: string;
  merchantName?: string;
  planId: string;
  planVersion: number;
  interval: BillingInterval;
  requestedCurrency: BillingCurrency;
  expectedAmountMinor: number;
  actualCurrency?: BillingCurrency | string;
  actualAmountMinor?: number;
  status: 'pending' | 'success' | 'failed' | 'abandoned' | 'refunded' | 'mismatch';
  purpose: 'subscription_new' | 'subscription_renewal' | 'plan_change';
  channel?: string;
  customerEmail?: string;
  authorizationUrl?: string;
  gatewayResponse?: string;
  mode: 'test' | 'live';
  refundReference?: string;
  refundAmountMinor?: number;
  refundReason?: string;
  refundedAt?: string;
  initiatedByUid: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEventDoc {
  eventId: string;
  provider: 'paystack';
  eventType: string;
  reference?: string;
  merchantId?: string;
  verifiedSignature: boolean;
  processingStatus: 'received' | 'processed' | 'ignored' | 'failed' | 'duplicate';
  summary?: string;
  receivedAt: string;
  processedAt?: string;
}

export interface SubscriptionInvoiceDoc {
  invoiceId: string;
  invoiceNumber: string;
  merchantId: string;
  merchantName?: string;
  paymentReference: string;
  planId: string;
  planName: string;
  interval: BillingInterval;
  currency: BillingCurrency;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  status: 'paid' | 'void' | 'refunded';
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
}

export interface PlatformAdminDoc {
  uid: string;
  email: string;
  displayName: string;
  role: PlatformAdminRole;
  status: 'active' | 'suspended';
  isBootstrapOwner?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface PlatformAuditLogDoc {
  logId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: PlatformAdminRole;
  action: string;
  targetType:
    | 'merchant'
    | 'subscription'
    | 'plan'
    | 'payment'
    | 'platform_admin'
    | 'platform_settings'
    | 'notification';
  targetId: string;
  merchantId?: string;
  reason?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  source: 'admin_console' | 'server' | 'webhook';
  createdAt: string;
}

export interface BillingNotificationDoc {
  notifId: string;
  merchantId: string;
  type:
    | 'trial_started'
    | 'trial_expiring'
    | 'trial_expired'
    | 'payment_succeeded'
    | 'payment_failed'
    | 'subscription_renewed'
    | 'subscription_cancelled'
    | 'plan_changed'
    | 'admin_override';
  channel: 'in_app' | 'email_queued';
  title: string;
  message: string;
  deliveryStatus: 'sent' | 'queued' | 'skipped' | 'failed';
  dedupeKey: string;
  createdAt: string;
}

export interface UsageSnapshot {
  storeCount: number;
  staffCount: number;
  productCount: number;
  aiScansUsedThisMonth: number;
}

export interface EvaluatedEntitlement {
  state: SubscriptionState;
  planId: string;
  planName: string;
  limits: PlanLimits;
  isTrialing: boolean;
  isPaidActive: boolean;
  isInGracePeriod: boolean;
  isSuspended: boolean;
  isExpired: boolean;
  isReadOnly: boolean;
  canWrite: boolean;
  canExport: boolean;
  canUseAi: boolean;
  trialDaysRemaining: number | null;
  graceDaysRemaining: number | null;
  periodDaysRemaining: number | null;
  storeLimitReached: boolean;
  staffLimitReached: boolean;
  productLimitReached: boolean;
  aiLimitReached: boolean;
  aiScansRemaining: number;
  reasonCode?:
    | 'SUBSCRIPTION_REQUIRED'
    | 'SUBSCRIPTION_EXPIRED_READ_ONLY'
    | 'MERCHANT_SUSPENDED'
    | 'PAYMENT_PAST_DUE';
  reasonMessage?: string;
}

// -----------------------------------------------------------------------
// Pure Deterministic Pricing & Entitlement Functions
// -----------------------------------------------------------------------

export function getPlanPriceMinor(
  plan: Pick<PlanDoc, 'ngnMonthlyMinor' | 'ngnAnnualMinor' | 'usdMonthlyMinor' | 'usdAnnualMinor'>,
  currency: BillingCurrency,
  interval: BillingInterval
): number {
  if (currency === 'USD') {
    return interval === 'annual' ? plan.usdAnnualMinor : plan.usdMonthlyMinor;
  }
  return interval === 'annual' ? plan.ngnAnnualMinor : plan.ngnMonthlyMinor;
}

export function formatMinorCurrency(minor: number, currency: BillingCurrency | string): string {
  const major = (Number.isFinite(minor) ? minor : 0) / 100;
  if (currency === 'USD') {
    return `$${major.toLocaleString('en-US', {
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `₦${major.toLocaleString('en-NG', {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getCurrentUsageMonth(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

export const FULL_TRIAL_LIMITS: PlanLimits = {
  maxStores: 10,
  maxStaff: 25,
  maxProducts: 10000,
  aiScansPerMonth: 10,
};

export interface TrialCountdown {
  isExpired: boolean;
  daysLeft: number;
  hoursLeft: number;
  minutesLeft: number;
  currentDay: number;
  totalDays: number;
  label: string;
}

export function computeDaysRemaining(targetIso: string | undefined, nowMs: number): number | null {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return null;
  const diff = targetMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function computeTrialCountdown(
  trialStartedAtIso: string | undefined,
  trialExpiresAtIso: string | undefined,
  nowMs: number,
  fallbackTotalDays = 7
): TrialCountdown | null {
  if (!trialExpiresAtIso) return null;
  const endMs = Date.parse(trialExpiresAtIso);
  if (Number.isNaN(endMs)) return null;

  const startMsRaw = trialStartedAtIso ? Date.parse(trialStartedAtIso) : NaN;
  const totalMs =
    !Number.isNaN(startMsRaw) && endMs > startMsRaw
      ? endMs - startMsRaw
      : Math.max(1, fallbackTotalDays) * 24 * 60 * 60 * 1000;
  const totalDays = Math.max(1, Math.round(totalMs / (24 * 60 * 60 * 1000)));
  const effectiveStartMs = !Number.isNaN(startMsRaw) ? startMsRaw : endMs - totalMs;

  const remainingMs = endMs - nowMs;
  if (remainingMs <= 0) {
    return {
      isExpired: true,
      daysLeft: 0,
      hoursLeft: 0,
      minutesLeft: 0,
      currentDay: totalDays,
      totalDays,
      label: 'Expired',
    };
  }

  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const daysLeft = Math.floor(totalMinutes / (24 * 60));
  const hoursLeft = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutesLeft = totalMinutes % 60;

  const elapsedMs = Math.max(0, nowMs - effectiveStartMs);
  const currentDay = Math.min(totalDays, Math.floor(elapsedMs / (24 * 60 * 60 * 1000)) + 1);

  const label =
    daysLeft > 0
      ? `${daysLeft}d ${hoursLeft}h left`
      : hoursLeft > 0
      ? `${hoursLeft}h ${minutesLeft}m left`
      : `${Math.max(1, minutesLeft)}m left`;

  return {
    isExpired: false,
    daysLeft,
    hoursLeft,
    minutesLeft,
    currentDay,
    totalDays,
    label,
  };
}

export function evaluateSubscriptionEntitlement(
  subscription: MerchantSubscriptionDoc | null | undefined,
  plans: readonly PlanDoc[],
  platformSettings: PlatformSettingDoc,
  usage: UsageSnapshot,
  merchantStatus: 'active' | 'suspended' | 'archived' = 'active',
  nowMs = Date.now()
): EvaluatedEntitlement {
  const starterPlan = plans.find((p) => p.planId === 'starter') ?? DEFAULT_PLANS[0];
  const matchedPlan =
    plans.find((p) => p.planId === subscription?.planId) ?? starterPlan;
  const rawLimits = subscription?.lockedLimits ?? matchedPlan.limits;
  const isUncappedTrial =
    subscription?.state === 'trialing' &&
    !subscription.manualOverride &&
    !subscription.comped;
  const limits: PlanLimits = isUncappedTrial
    ? {
        ...rawLimits,
        aiScansPerMonth: Math.min(rawLimits.aiScansPerMonth, FULL_TRIAL_LIMITS.aiScansPerMonth),
      }
    : rawLimits;

  const usageMonth = getCurrentUsageMonth(nowMs);
  const aiUsed =
    subscription && subscription.aiUsageMonth === usageMonth
      ? subscription.aiScansUsedThisMonth
      : 0;
  const aiScansRemaining = Math.max(0, limits.aiScansPerMonth - aiUsed);

  if (merchantStatus === 'suspended' || subscription?.state === 'suspended') {
    return {
      state: 'suspended',
      planId: matchedPlan.planId,
      planName: subscription?.planNameSnapshot || matchedPlan.name,
      limits,
      isTrialing: false,
      isPaidActive: false,
      isInGracePeriod: false,
      isSuspended: true,
      isExpired: false,
      isReadOnly: true,
      canWrite: false,
      canExport: true,
      canUseAi: false,
      trialDaysRemaining: null,
      graceDaysRemaining: null,
      periodDaysRemaining: null,
      storeLimitReached: usage.storeCount >= limits.maxStores,
      staffLimitReached: usage.staffCount >= limits.maxStaff,
      productLimitReached: usage.productCount >= limits.maxProducts,
      aiLimitReached: true,
      aiScansRemaining: 0,
      reasonCode: 'MERCHANT_SUSPENDED',
      reasonMessage:
        subscription?.suspensionReason ||
        'This business account is currently suspended. Read and export access remains available while support reviews the account.',
    };
  }

  // Legacy or freshly created subscription not yet recorded
  if (!subscription) {
    const trialAiCap = Math.min(
      starterPlan.limits.aiScansPerMonth,
      FULL_TRIAL_LIMITS.aiScansPerMonth
    );
    const trialLimits: PlanLimits = {
      ...starterPlan.limits,
      aiScansPerMonth: trialAiCap,
    };
    return {
      state: 'trialing',
      planId: starterPlan.planId,
      planName: starterPlan.name,
      limits: trialLimits,
      isTrialing: true,
      isPaidActive: false,
      isInGracePeriod: false,
      isSuspended: false,
      isExpired: false,
      isReadOnly: false,
      canWrite: true,
      canExport: true,
      canUseAi: aiUsed < trialAiCap,
      trialDaysRemaining: platformSettings.trialDays,
      graceDaysRemaining: null,
      periodDaysRemaining: null,
      storeLimitReached: usage.storeCount >= starterPlan.limits.maxStores,
      staffLimitReached: usage.staffCount >= starterPlan.limits.maxStaff,
      productLimitReached: usage.productCount >= starterPlan.limits.maxProducts,
      aiLimitReached: aiUsed >= trialAiCap,
      aiScansRemaining: Math.max(0, trialAiCap - aiUsed),
    };
  }

  let effectiveState: SubscriptionState = subscription.state;
  const trialEndMs = subscription.trialExpiresAt ? Date.parse(subscription.trialExpiresAt) : NaN;
  const periodEndMs = subscription.currentPeriodEnd
    ? Date.parse(subscription.currentPeriodEnd)
    : NaN;
  const graceEndMs = subscription.graceEndsAt ? Date.parse(subscription.graceEndsAt) : NaN;

  if (effectiveState === 'trialing' && !Number.isNaN(trialEndMs) && trialEndMs <= nowMs) {
    effectiveState = 'expired';
  }
  if (
    effectiveState === 'active' &&
    !subscription.manualOverride &&
    !Number.isNaN(periodEndMs) &&
    periodEndMs <= nowMs
  ) {
    if (!Number.isNaN(graceEndMs) && graceEndMs > nowMs) {
      effectiveState = 'grace_period';
    } else {
      effectiveState = subscription.cancelAtPeriodEnd ? 'cancelled' : 'expired';
    }
  }
  if (
    (effectiveState === 'grace_period' || effectiveState === 'past_due') &&
    !Number.isNaN(graceEndMs) &&
    graceEndMs <= nowMs
  ) {
    effectiveState = 'expired';
  }
  if (effectiveState === 'cancelled' && !Number.isNaN(periodEndMs) && periodEndMs <= nowMs) {
    effectiveState = 'expired';
  }

  const isTrialing = effectiveState === 'trialing';
  const isPaidActive =
    effectiveState === 'active' ||
    (effectiveState === 'cancelled' && !Number.isNaN(periodEndMs) && periodEndMs > nowMs);
  const isInGracePeriod = effectiveState === 'grace_period' || effectiveState === 'past_due';
  const canWrite = isTrialing || isPaidActive || isInGracePeriod;
  const isExpired = !canWrite;
  const isReadOnly = !canWrite;

  const reasonCode =
    effectiveState === 'past_due' || effectiveState === 'grace_period'
      ? 'PAYMENT_PAST_DUE'
      : isReadOnly
      ? subscription.state === 'incomplete'
        ? 'SUBSCRIPTION_REQUIRED'
        : 'SUBSCRIPTION_EXPIRED_READ_ONLY'
      : undefined;

  const reasonMessage =
    effectiveState === 'grace_period' || effectiveState === 'past_due'
      ? 'Your renewal payment is past due. Renew before the grace period ends to avoid read-only mode.'
      : isReadOnly
      ? subscription.state === 'incomplete'
        ? 'This workspace does not have an active free trial because your account already used its 7-day free trial on another workspace. Choose a package on Billing to unlock writing, your existing records and CSV exports remain available.'
        : 'Your 7-day free trial or subscription period has ended. Your business is in read-only mode, your records are preserved and CSV exports remain available. Renew or subscribe to continue recording sales, purchases, and expenses.'
      : undefined;

  return {
    state: effectiveState,
    planId: matchedPlan.planId,
    planName: subscription.planNameSnapshot || matchedPlan.name,
    limits,
    isTrialing,
    isPaidActive,
    isInGracePeriod,
    isSuspended: false,
    isExpired,
    isReadOnly,
    canWrite,
    canExport: true,
    canUseAi: canWrite && matchedPlan.features.aiAssistant && aiUsed < limits.aiScansPerMonth,
    trialDaysRemaining: isTrialing
      ? computeDaysRemaining(subscription.trialExpiresAt, nowMs)
      : null,
    graceDaysRemaining: isInGracePeriod
      ? computeDaysRemaining(subscription.graceEndsAt, nowMs)
      : null,
    periodDaysRemaining: isPaidActive
      ? computeDaysRemaining(subscription.currentPeriodEnd, nowMs)
      : null,
    storeLimitReached: usage.storeCount >= limits.maxStores,
    staffLimitReached: usage.staffCount >= limits.maxStaff,
    productLimitReached: usage.productCount >= limits.maxProducts,
    aiLimitReached: aiUsed >= limits.aiScansPerMonth,
    aiScansRemaining,
    reasonCode,
    reasonMessage,
  };
}

// -----------------------------------------------------------------------
// Strict Zod Schemas for Checkout, Plans, Trials, Admin Actions
// -----------------------------------------------------------------------

export const PlanUpsertInputSchema = z
  .object({
    planId: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9_]+$/, 'Plan ID must use lowercase letters, numbers, or underscores.'),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().min(4).max(280),
    ngnMonthlyMinor: z.number().int().min(0).max(500_000_000),
    ngnAnnualMinor: z.number().int().min(0).max(5_000_000_000),
    usdMonthlyMinor: z.number().int().min(0).max(50_000_000),
    usdAnnualMinor: z.number().int().min(0).max(500_000_000),
    limits: z
      .object({
        maxStores: z.number().int().min(1).max(500),
        maxStaff: z.number().int().min(1).max(1000),
        maxProducts: z.number().int().min(10).max(500_000),
        aiScansPerMonth: z.number().int().min(0).max(100_000),
      })
      .strict(),
    features: z
      .object({
        reportsExport: z.boolean(),
        aiAssistant: z.boolean(),
        multiStore: z.boolean(),
        auditHistory: z.boolean(),
      })
      .strict(),
    sortOrder: z.number().int().min(1).max(100),
    status: z.enum(['draft', 'active', 'archived']),
  })
  .strict();

export const CheckoutInitializeSchema = z
  .object({
    merchantId: z.string().trim().min(3).max(128),
    planId: z.string().trim().min(2).max(64),
    interval: z.enum(['monthly', 'annual']),
    currency: z.enum(['NGN', 'USD']),
    callbackUrl: z.string().trim().url().optional(),
    purpose: z.enum(['subscription_new', 'subscription_renewal', 'plan_change']).optional(),
  })
  .strict();

export const VerifyPaymentInputSchema = z
  .object({
    merchantId: z.string().trim().min(3).max(128),
    reference: z.string().trim().min(4).max(160),
  })
  .strict();

export const AdminTrialAdjustSchema = z
  .object({
    merchantId: z.string().trim().min(3).max(128),
    action: z.enum(['extend', 'shorten', 'end_now']),
    daysDelta: z.number().int().min(1).max(90).optional(),
    reason: z.string().trim().min(5, 'Enter a clear audit reason (min 5 characters).').max(300),
  })
  .strict();

export const AdminMerchantStatusSchema = z
  .object({
    merchantId: z.string().trim().min(3).max(128),
    action: z.enum(['suspend', 'reactivate']),
    reason: z.string().trim().min(5, 'Enter a clear audit reason (min 5 characters).').max(300),
  })
  .strict();

export const AdminSubscriptionOverrideSchema = z
  .object({
    merchantId: z.string().trim().min(3).max(128),
    planId: z.string().trim().min(2).max(64),
    interval: z.enum(['monthly', 'annual']),
    durationDays: z.number().int().min(1).max(730),
    comped: z.boolean(),
    discountNote: z.string().trim().max(200).optional(),
    reason: z.string().trim().min(5, 'Enter a clear audit reason (min 5 characters).').max(300),
  })
  .strict();

export const AdminRefundSchema = z
  .object({
    reference: z.string().trim().min(4).max(160),
    merchantId: z.string().trim().min(3).max(128),
    amountMinor: z.number().int().positive().optional(),
    reason: z.string().trim().min(5, 'Enter a clear audit reason (min 5 characters).').max(300),
    confirmationPhrase: z.string().trim().min(3).max(60),
  })
  .strict();

export const PlatformAdminUpsertSchema = z
  .object({
    uid: z.string().trim().min(3).max(128),
    email: z.string().trim().email().max(254),
    displayName: z.string().trim().min(2).max(100),
    role: z.enum(['platform_super_admin', 'billing_admin', 'support_admin', 'readonly_analyst']),
    status: z.enum(['active', 'suspended']),
  })
  .strict();

export const PlatformSettingsUpdateSchema = z
  .object({
    trialDays: z.number().int().min(1).max(60),
    gracePeriodDays: z.number().int().min(0).max(30),
    requireCardForTrial: z.boolean(),
    paystackTestModeOnly: z.boolean(),
    usdInternationalPaymentsEnabled: z.boolean(),
    supportEmail: z.string().trim().email().max(254),
    supportPhone: z.string().trim().max(40),
    supportHours: z.string().trim().min(2).max(120),
    refundPolicySummary: z.string().trim().min(10).max(600),
    cancellationPolicySummary: z.string().trim().min(10).max(600),
    notificationTriggers: z
      .object({
        trialStarted: z.boolean(),
        trialExpiryReminderDays: z.array(z.number().int().min(1).max(30)).max(5),
        paymentSucceeded: z.boolean(),
        paymentFailed: z.boolean(),
        subscriptionRenewed: z.boolean(),
        subscriptionCancelled: z.boolean(),
        planOrLimitChanged: z.boolean(),
        adminOverrideNotice: z.boolean(),
      })
      .strict(),
  })
  .strict();
