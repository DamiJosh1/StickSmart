import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppDomainError,
  APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL,
  AdminRefundSchema,
  CheckoutInitializeSchema,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  PlatformAdminUpsertSchema,
  PlatformSettingsUpdateSchema,
  PlanUpsertInputSchema,
  VerifyPaymentInputSchema,
  createReferenceId,
  evaluateSubscriptionEntitlement,
  getCurrentUsageMonth,
  getPlanPriceMinor,
  hasPlatformPermission,
  normalizeEmail,
  parseStrictInput,
  type BillingCurrency,
  type BillingInterval,
  type MerchantSubscriptionDoc,
  type PaymentTransactionDoc,
  type PlanDoc,
  type PlatformAdminDoc,
  type PlatformAdminPermission,
  type PlatformAdminRole,
  type PlatformAuditLogDoc,
  type PlatformSettingDoc,
  type SubscriptionInvoiceDoc,
  type WebhookEventDoc,
} from '../../src/shared';

export interface PaystackLedgerState {
  plans: PlanDoc[];
  platformSettings: PlatformSettingDoc;
  admins: Record<string, PlatformAdminDoc>;
  merchantSubscriptions: Record<string, MerchantSubscriptionDoc>;
  transactions: Record<string, PaymentTransactionDoc>;
  webhookEvents: Record<string, WebhookEventDoc>;
  invoices: Record<string, SubscriptionInvoiceDoc>;
  auditLogs: PlatformAuditLogDoc[];
  merchantOwners: Record<string, string[]>;
}

export interface PaystackHttpResult {
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
}

export type PaystackHttpFetcher = (
  url: string,
  init: {
    method: 'GET' | 'POST';
    headers: Record<string, string>;
    body?: string;
  }
) => Promise<PaystackHttpResult>;

export interface PaystackBillingConfig {
  secretKey?: string;
  webhookSecret?: string;
  baseUrl?: string;
  ledgerFilePath?: string | null;
  fetcher?: PaystackHttpFetcher;
}

const DEFAULT_LEDGER_PATH = '/tmp/sticksmart_paystack_ledger.json';

function cloneDefaults(): PaystackLedgerState {
  return {
    plans: DEFAULT_PLANS.map((p) => ({
      ...p,
      limits: { ...p.limits },
      features: { ...p.features },
    })),
    platformSettings: {
      ...DEFAULT_PLATFORM_SETTINGS,
      notificationTriggers: { ...DEFAULT_PLATFORM_SETTINGS.notificationTriggers },
    },
    admins: {},
    merchantSubscriptions: {},
    transactions: {},
    webhookEvents: {},
    invoices: {},
    auditLogs: [],
    merchantOwners: {},
  };
}

async function defaultPaystackFetch(
  url: string,
  init: {
    method: 'GET' | 'POST';
    headers: Record<string, string>;
    body?: string;
  }
): Promise<PaystackHttpResult> {
  const res = await fetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = { status: false, message: text || 'Non-JSON response from Paystack.' };
  }
  return {
    status: res.status,
    ok: res.ok,
    body: parsed,
  };
}

export function verifyPaystackWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!secret || !signatureHeader) return false;
  const trimmedSig = signatureHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(trimmedSig)) return false;

  const expectedHex = crypto
    .createHmac('sha512', secret)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(trimmedSig, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function addIntervalToIso(startMs: number, interval: BillingInterval): string {
  const days = interval === 'annual' ? 365 : 30;
  return new Date(startMs + days * 24 * 60 * 60 * 1000).toISOString();
}

function validateSafeCallbackUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppDomainError('VALIDATION_ERROR', 'Callback URL must be a valid HTTP or HTTPS URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppDomainError('VALIDATION_ERROR', 'Callback URL must use http or https.');
  }
  return parsed.toString();
}

export class PaystackBillingService {
  private readonly ledgerFilePath: string | null;
  private readonly fetcher: PaystackHttpFetcher;
  private readonly overrideSecretKey?: string;
  private readonly overrideWebhookSecret?: string;
  private readonly overrideBaseUrl?: string;
  private state: PaystackLedgerState;

  constructor(config: PaystackBillingConfig = {}) {
    this.ledgerFilePath =
      config.ledgerFilePath === undefined ? DEFAULT_LEDGER_PATH : config.ledgerFilePath;
    this.fetcher = config.fetcher ?? defaultPaystackFetch;
    this.overrideSecretKey = config.secretKey;
    this.overrideWebhookSecret = config.webhookSecret;
    this.overrideBaseUrl = config.baseUrl;
    this.state = this.loadLedger();
  }

  private getSecretKey(): string {
    const key = (this.overrideSecretKey ?? process.env.PAYSTACK_SECRET_KEY ?? '').trim();
    if (!key || key.startsWith('REPLACE_') || key.startsWith('MY_')) return '';
    return key;
  }

  private getWebhookSecret(): string {
    const explicit = (this.overrideWebhookSecret ?? process.env.PAYSTACK_WEBHOOK_SECRET ?? '').trim();
    if (explicit && !explicit.startsWith('REPLACE_') && !explicit.startsWith('MY_')) {
      return explicit;
    }
    return this.getSecretKey();
  }

  private getBaseUrl(): string {
    return (this.overrideBaseUrl ?? process.env.PAYSTACK_BASE_URL ?? 'https://api.paystack.co').replace(
      /\/+$/,
      ''
    );
  }

  public getPaystackStatus(): {
    configured: boolean;
    webhookSecretConfigured: boolean;
    mode: 'test' | 'live';
  } {
    const key = this.getSecretKey();
    const webhookSecret = this.getWebhookSecret();
    return {
      configured: Boolean(key),
      webhookSecretConfigured: Boolean(webhookSecret),
      mode: key.startsWith('sk_live_') ? 'live' : 'test',
    };
  }

  private loadLedger(): PaystackLedgerState {
    if (!this.ledgerFilePath) return cloneDefaults();
    try {
      if (!fs.existsSync(this.ledgerFilePath)) {
        return cloneDefaults();
      }
      const raw = fs.readFileSync(this.ledgerFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PaystackLedgerState>;
      const defaults = cloneDefaults();
      return {
        plans: Array.isArray(parsed.plans) && parsed.plans.length > 0 ? parsed.plans : defaults.plans,
        platformSettings: parsed.platformSettings
          ? {
              ...defaults.platformSettings,
              ...parsed.platformSettings,
              paystackTestModeOnly: parsed.platformSettings.updatedByUid
                ? Boolean(parsed.platformSettings.paystackTestModeOnly)
                : false,
              notificationTriggers: {
                ...defaults.platformSettings.notificationTriggers,
                ...(parsed.platformSettings.notificationTriggers ?? {}),
              },
            }
          : defaults.platformSettings,
        admins: parsed.admins ?? {},
        merchantSubscriptions: parsed.merchantSubscriptions ?? {},
        transactions: parsed.transactions ?? {},
        webhookEvents: parsed.webhookEvents ?? {},
        invoices: parsed.invoices ?? {},
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        merchantOwners: parsed.merchantOwners ?? {},
      };
    } catch {
      return cloneDefaults();
    }
  }

  private saveLedger(): void {
    if (!this.ledgerFilePath) return;
    try {
      const dir = path.dirname(this.ledgerFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.ledgerFilePath, JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Non-fatal in ephemeral read-only containers
    }
  }

  private recordAudit(entry: Omit<PlatformAuditLogDoc, 'logId' | 'createdAt'>): void {
    const log: PlatformAuditLogDoc = {
      ...entry,
      logId: createReferenceId('palog'),
      createdAt: new Date().toISOString(),
    };
    this.state.auditLogs = [log, ...this.state.auditLogs].slice(0, 500);
  }

  public isAllowedPlatformAdminEmail(email: string): boolean {
    const normalized = normalizeEmail(email);
    if (!normalized) return false;
    if (normalized === APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL) return true;
    return Object.values(this.state.admins).some(
      (a) => normalizeEmail(a.email) === normalized && a.status === 'active'
    );
  }

  public getAdminRoleForUser(uid: string, email: string): PlatformAdminRole | null {
    const normalized = normalizeEmail(email);
    if (normalized === APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL) {
      return 'platform_super_admin';
    }
    const byUid = this.state.admins[uid];
    if (byUid && byUid.status === 'active') return byUid.role;
    const byEmail = Object.values(this.state.admins).find(
      (a) => normalizeEmail(a.email) === normalized && a.status === 'active'
    );
    return byEmail ? byEmail.role : null;
  }

  public assertPlatformPermission(
    uid: string,
    email: string,
    permission: PlatformAdminPermission
  ): PlatformAdminRole {
    const role = this.getAdminRoleForUser(uid, email);
    if (!role || !hasPlatformPermission(role, permission)) {
      throw new AppDomainError(
        'PERMISSION_DENIED',
        `Platform admin permission "${permission}" is required for this action.`
      );
    }
    return role;
  }

  public getPublicStatus(): {
    serverTimeIso: string;
    plans: PlanDoc[];
    platformSettings: Pick<
      PlatformSettingDoc,
      | 'trialDays'
      | 'gracePeriodDays'
      | 'requireCardForTrial'
      | 'paystackTestModeOnly'
      | 'usdInternationalPaymentsEnabled'
      | 'supportEmail'
      | 'supportPhone'
      | 'supportHours'
      | 'refundPolicySummary'
      | 'cancellationPolicySummary'
    >;
    paystack: { configured: boolean; mode: 'test' | 'live' };
  } {
    const paystack = this.getPaystackStatus();
    const s = this.state.platformSettings;
    return {
      serverTimeIso: new Date().toISOString(),
      plans: this.state.plans
        .filter((p) => p.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder),
      platformSettings: {
        trialDays: s.trialDays,
        gracePeriodDays: s.gracePeriodDays,
        requireCardForTrial: s.requireCardForTrial,
        paystackTestModeOnly: s.paystackTestModeOnly,
        usdInternationalPaymentsEnabled: s.usdInternationalPaymentsEnabled,
        supportEmail: s.supportEmail,
        supportPhone: s.supportPhone,
        supportHours: s.supportHours,
        refundPolicySummary: s.refundPolicySummary,
        cancellationPolicySummary: s.cancellationPolicySummary,
      },
      paystack: {
        configured: paystack.configured,
        mode: paystack.mode,
      },
    };
  }

  public getMerchantBillingState(
    merchantId: string,
    callerUid: string,
    callerEmail: string
  ): {
    serverTimeIso: string;
    subscription: MerchantSubscriptionDoc | null;
    transactions: PaymentTransactionDoc[];
    invoices: SubscriptionInvoiceDoc[];
  } {
    const isAdmin = this.isAllowedPlatformAdminEmail(callerEmail);
    const knownOwners = this.state.merchantOwners[merchantId] ?? [];
    if (!isAdmin && knownOwners.length > 0 && !knownOwners.includes(callerUid)) {
      throw new AppDomainError(
        'FORBIDDEN',
        'You are not authorized to inspect billing records for this merchant.'
      );
    }

    return {
      serverTimeIso: new Date().toISOString(),
      subscription: this.state.merchantSubscriptions[merchantId] ?? null,
      transactions: Object.values(this.state.transactions)
        .filter((tx) => tx.merchantId === merchantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      invoices: Object.values(this.state.invoices)
        .filter((inv) => inv.merchantId === merchantId)
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    };
  }

  public evaluateMerchantBackendEntitlement(merchantId: string) {
    const sub = this.state.merchantSubscriptions[merchantId];
    if (!sub) return null;
    return evaluateSubscriptionEntitlement(
      sub,
      this.state.plans,
      this.state.platformSettings,
      {
        storeCount: 1,
        staffCount: 1,
        productCount: 0,
        aiScansUsedThisMonth: sub.aiScansUsedThisMonth ?? 0,
      },
      sub.state === 'suspended' ? 'suspended' : 'active',
      Date.now()
    );
  }

  private registerMerchantMember(merchantId: string, uid: string): void {
    const existing = this.state.merchantOwners[merchantId] ?? [];
    if (!existing.includes(uid)) {
      this.state.merchantOwners[merchantId] = [...existing, uid];
    }
  }

  public async initializeCheckout(
    caller: { uid: string; email: string; emailVerified: boolean },
    rawBody: unknown
  ): Promise<{
    reference: string;
    authorizationUrl: string;
    mode: 'test' | 'live';
    expectedAmountMinor: number;
    currency: BillingCurrency;
    txDoc: PaymentTransactionDoc;
  }> {
    if (!caller.emailVerified) {
      throw new AppDomainError(
        'EMAIL_NOT_VERIFIED',
        'Verify your email address before initiating subscription checkout.'
      );
    }

    // Never trust client-supplied prices or plan snapshots — strip before strict Zod check
    const rawObj = (rawBody && typeof rawBody === 'object' ? { ...rawBody } : {}) as Record<
      string,
      unknown
    >;
    const merchantName =
      typeof rawObj.merchantName === 'string' ? rawObj.merchantName.trim().slice(0, 120) : undefined;
    delete rawObj.merchantName;
    delete rawObj.planSnapshot;

    const validated = parseStrictInput(CheckoutInitializeSchema, rawObj);
    const safeCallbackUrl = validateSafeCallbackUrl(validated.callbackUrl);

    const existingSub = this.state.merchantSubscriptions[validated.merchantId];
    if (existingSub?.state === 'suspended') {
      throw new AppDomainError(
        'MERCHANT_SUSPENDED',
        'This business account is suspended. Contact StickSmart Support before paying for renewal.'
      );
    }

    const plan = this.state.plans.find(
      (p) => p.planId === validated.planId && p.status === 'active'
    );
    if (!plan) {
      throw new AppDomainError('NOT_FOUND', 'Selected subscription package is not active.');
    }

    const expectedAmountMinor = getPlanPriceMinor(plan, validated.currency, validated.interval);
    if (!Number.isInteger(expectedAmountMinor) || expectedAmountMinor <= 0) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        `No valid ${validated.currency} price is configured for ${plan.name} (${validated.interval}).`
      );
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      throw new AppDomainError(
        'PAYMENT_NOT_CONFIGURED',
        'Paystack server secret key (PAYSTACK_SECRET_KEY) is not configured yet. Configure live or test credentials on the server before initiating checkout.'
      );
    }

    const mode: 'test' | 'live' = secretKey.startsWith('sk_live_') ? 'live' : 'test';
    if (this.state.platformSettings.paystackTestModeOnly && mode === 'live') {
      throw new AppDomainError(
        'PAYMENT_NOT_CONFIGURED',
        'Platform settings currently lock checkout to Paystack Test Mode. Disable "Lock Paystack checkout to Test Mode" in Super Admin settings to accept live payments.'
      );
    }

    const reference = createReferenceId('psk');
    const nowIso = new Date().toISOString();

    const paystackPayload = {
      email: caller.email,
      amount: expectedAmountMinor,
      currency: validated.currency,
      reference,
      ...(safeCallbackUrl ? { callback_url: safeCallbackUrl } : {}),
      metadata: {
        merchantId: validated.merchantId,
        merchantName,
        planId: plan.planId,
        planVersion: plan.version,
        interval: validated.interval,
        purpose: validated.purpose ?? 'subscription_new',
        initiatedByUid: caller.uid,
      },
    };

    let response: PaystackHttpResult;
    try {
      response = await this.fetcher(`${this.getBaseUrl()}/transaction/initialize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(paystackPayload),
      });
    } catch {
      throw new AppDomainError(
        'RETRY_LATER',
        'Could not reach Paystack to initialize checkout. Please try again.'
      );
    }

    const dataObj = (response.body.data ?? {}) as Record<string, unknown>;
    const authUrl = typeof dataObj.authorization_url === 'string' ? dataObj.authorization_url : '';
    if (!response.ok || response.body.status !== true || !authUrl) {
      const msg =
        typeof response.body.message === 'string'
          ? response.body.message
          : 'Paystack checkout initialization failed.';
      throw new AppDomainError('PAYMENT_VERIFICATION_FAILED', msg);
    }

    this.registerMerchantMember(validated.merchantId, caller.uid);

    const txDoc: PaymentTransactionDoc = {
      txId: `tx_${reference}`,
      reference,
      provider: 'paystack',
      providerReference: reference,
      merchantId: validated.merchantId,
      ...(merchantName ? { merchantName } : {}),
      planId: plan.planId,
      planVersion: plan.version,
      interval: validated.interval,
      requestedCurrency: validated.currency,
      expectedAmountMinor,
      status: 'pending',
      purpose: validated.purpose ?? 'subscription_new',
      customerEmail: caller.email,
      authorizationUrl: authUrl,
      mode,
      initiatedByUid: caller.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.transactions[reference] = txDoc;
    this.saveLedger();

    return {
      reference,
      authorizationUrl: authUrl,
      mode,
      expectedAmountMinor,
      currency: validated.currency,
      txDoc,
    };
  }

  public async verifyCheckoutReference(
    caller: { uid: string; email: string; emailVerified: boolean },
    rawBody: unknown
  ): Promise<{
    status: PaymentTransactionDoc['status'];
    subscription: MerchantSubscriptionDoc | null;
    invoice: SubscriptionInvoiceDoc | null;
    transaction: PaymentTransactionDoc;
    message: string;
  }> {
    if (!caller.emailVerified) {
      throw new AppDomainError('EMAIL_NOT_VERIFIED', 'Verified email required.');
    }
    const validated = parseStrictInput(VerifyPaymentInputSchema, rawBody);
    return this.verifyAndApplyTransaction(
      validated.reference,
      validated.merchantId,
      caller.uid,
      caller.email,
      false
    );
  }

  public async reconcileReferenceByAdmin(
    caller: { uid: string; email: string },
    reference: string
  ): Promise<{
    status: PaymentTransactionDoc['status'];
    subscription: MerchantSubscriptionDoc | null;
    invoice: SubscriptionInvoiceDoc | null;
    transaction: PaymentTransactionDoc;
    message: string;
  }> {
    this.assertPlatformPermission(caller.uid, caller.email, 'payments.view');
    const existingTx = this.state.transactions[reference];
    if (!existingTx) {
      throw new AppDomainError('NOT_FOUND', `Transaction reference "${reference}" was not found.`);
    }
    return this.verifyAndApplyTransaction(
      reference,
      existingTx.merchantId,
      caller.uid,
      caller.email,
      true
    );
  }

  private async verifyAndApplyTransaction(
    reference: string,
    merchantId: string,
    actorUid: string,
    actorEmail: string,
    isAdminReconcile: boolean
  ): Promise<{
    status: PaymentTransactionDoc['status'];
    subscription: MerchantSubscriptionDoc | null;
    invoice: SubscriptionInvoiceDoc | null;
    transaction: PaymentTransactionDoc;
    message: string;
  }> {
    const existingTx = this.state.transactions[reference];
    if (!existingTx || existingTx.merchantId !== merchantId) {
      throw new AppDomainError(
        'NOT_FOUND',
        'Payment reference was not initialized for this merchant workspace.'
      );
    }

    // Already verified & settled cleanly -> idempotent return
    if (existingTx.status === 'success' || existingTx.status === 'refunded') {
      const existingInv =
        Object.values(this.state.invoices).find((i) => i.paymentReference === reference) ?? null;
      return {
        status: existingTx.status,
        subscription: this.state.merchantSubscriptions[merchantId] ?? null,
        invoice: existingInv,
        transaction: existingTx,
        message:
          existingTx.status === 'refunded'
            ? 'This transaction has already been refunded.'
            : 'Payment already verified and subscription is active.',
      };
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      throw new AppDomainError(
        'PAYMENT_NOT_CONFIGURED',
        'Paystack secret key is not configured on the server.'
      );
    }

    let response: PaystackHttpResult;
    try {
      response = await this.fetcher(
        `${this.getBaseUrl()}/transaction/verify/${encodeURIComponent(reference)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secretKey}`,
          },
        }
      );
    } catch {
      throw new AppDomainError(
        'RETRY_LATER',
        'Could not reach Paystack verification API. Please retry shortly.'
      );
    }

    if (!response.ok || response.body.status !== true || !response.body.data) {
      const msg =
        typeof response.body.message === 'string'
          ? response.body.message
          : 'Paystack verification failed.';
      throw new AppDomainError('PAYMENT_VERIFICATION_FAILED', msg);
    }

    const pData = response.body.data as Record<string, unknown>;
    const applied = this.applyPaystackChargeOutcome(
      existingTx,
      pData,
      isAdminReconcile ? 'admin_console' : 'server',
      actorUid,
      actorEmail
    );
    this.saveLedger();

    return applied;
  }

  private applyPaystackChargeOutcome(
    tx: PaymentTransactionDoc,
    pData: Record<string, unknown>,
    source: 'server' | 'webhook' | 'admin_console',
    actorUid: string,
    actorEmail: string
  ): {
    status: PaymentTransactionDoc['status'];
    subscription: MerchantSubscriptionDoc | null;
    invoice: SubscriptionInvoiceDoc | null;
    transaction: PaymentTransactionDoc;
    message: string;
  } {
    const nowIso = new Date().toISOString();
    const paystackStatus = String(pData.status ?? '').toLowerCase();
    const returnedAmountMinor =
      typeof pData.amount === 'number' ? Math.round(pData.amount) : Number(pData.amount ?? 0);
    const returnedCurrency = String(pData.currency ?? '').trim().toUpperCase();
    const providerRef = String(pData.id ?? pData.reference ?? tx.reference);
    const channel = typeof pData.channel === 'string' ? pData.channel : tx.channel;
    const gatewayResponse =
      typeof pData.gateway_response === 'string' ? pData.gateway_response : tx.gatewayResponse;

    if (paystackStatus === 'abandoned') {
      const updatedTx: PaymentTransactionDoc = {
        ...tx,
        providerReference: providerRef,
        status: 'abandoned',
        gatewayResponse: gatewayResponse || 'Checkout abandoned before payment',
        channel,
        updatedAt: nowIso,
      };
      this.state.transactions[tx.reference] = updatedTx;
      return {
        status: 'abandoned',
        subscription: this.state.merchantSubscriptions[tx.merchantId] ?? null,
        invoice: null,
        transaction: updatedTx,
        message: 'Checkout was abandoned before payment completed. Subscription remains unchanged.',
      };
    }

    if (paystackStatus === 'failed' || paystackStatus === 'reversed') {
      const updatedTx: PaymentTransactionDoc = {
        ...tx,
        providerReference: providerRef,
        status: 'failed',
        actualCurrency: returnedCurrency || tx.requestedCurrency,
        actualAmountMinor: Number.isFinite(returnedAmountMinor) ? returnedAmountMinor : undefined,
        gatewayResponse: gatewayResponse || 'Payment declined or failed',
        channel,
        updatedAt: nowIso,
      };
      this.state.transactions[tx.reference] = updatedTx;

      if (tx.purpose === 'subscription_renewal') {
        const curSub = this.state.merchantSubscriptions[tx.merchantId];
        if (curSub && curSub.state !== 'suspended') {
          const graceDays = this.state.platformSettings.gracePeriodDays;
          const graceEndsAt = new Date(
            Date.now() + Math.max(1, graceDays) * 24 * 60 * 60 * 1000
          ).toISOString();
          this.state.merchantSubscriptions[tx.merchantId] = {
            ...curSub,
            state: 'grace_period',
            graceStartedAt: nowIso,
            graceEndsAt,
            updatedAt: nowIso,
            updatedByUid: actorUid,
          };
        }
      }

      return {
        status: 'failed',
        subscription: this.state.merchantSubscriptions[tx.merchantId] ?? null,
        invoice: null,
        transaction: updatedTx,
        message: `Payment was not successful (${gatewayResponse || paystackStatus}). Retry payment to activate your plan.`,
      };
    }

    if (paystackStatus !== 'success') {
      const updatedTx: PaymentTransactionDoc = {
        ...tx,
        providerReference: providerRef,
        status: 'pending',
        gatewayResponse: gatewayResponse || `Gateway status: ${paystackStatus || 'pending'}`,
        channel,
        updatedAt: nowIso,
      };
      this.state.transactions[tx.reference] = updatedTx;
      return {
        status: 'pending',
        subscription: this.state.merchantSubscriptions[tx.merchantId] ?? null,
        invoice: null,
        transaction: updatedTx,
        message: 'Payment confirmation is still pending at Paystack. Check again shortly.',
      };
    }

    // Strict integrity checks: exact minor amount AND exact requested currency
    if (
      !Number.isInteger(returnedAmountMinor) ||
      returnedAmountMinor !== tx.expectedAmountMinor ||
      returnedCurrency !== tx.requestedCurrency
    ) {
      const mismatchTx: PaymentTransactionDoc = {
        ...tx,
        providerReference: providerRef,
        status: 'mismatch',
        actualCurrency: returnedCurrency || 'UNKNOWN',
        actualAmountMinor: returnedAmountMinor,
        gatewayResponse: `Mismatch: expected ${tx.requestedCurrency} ${tx.expectedAmountMinor}, got ${returnedCurrency} ${returnedAmountMinor}`,
        channel,
        updatedAt: nowIso,
      };
      this.state.transactions[tx.reference] = mismatchTx;
      this.recordAudit({
        actorUid,
        actorEmail,
        actorRole: 'platform_super_admin',
        action: 'payment.amount_or_currency_mismatch',
        targetType: 'payment',
        targetId: tx.reference,
        merchantId: tx.merchantId,
        reason: mismatchTx.gatewayResponse,
        source: source === 'webhook' ? 'webhook' : 'server',
      });
      throw new AppDomainError(
        'PAYMENT_AMOUNT_MISMATCH',
        `Payment verification aborted: paid amount or currency (${returnedCurrency} ${returnedAmountMinor}) did not match the invoice (${tx.requestedCurrency} ${tx.expectedAmountMinor}).`
      );
    }

    // Verified success -> mark tx settled, activate/renew subscription idempotently, create invoice once
    const verifiedTx: PaymentTransactionDoc = {
      ...tx,
      providerReference: providerRef,
      status: 'success',
      actualCurrency: returnedCurrency as BillingCurrency,
      actualAmountMinor: returnedAmountMinor,
      gatewayResponse: gatewayResponse || 'Approved',
      channel,
      verifiedAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.transactions[tx.reference] = verifiedTx;

    const plan =
      this.state.plans.find((p) => p.planId === tx.planId) ?? DEFAULT_PLANS[0];
    const prevSub = this.state.merchantSubscriptions[tx.merchantId];

    // If renewing before period ends, extend from existing end; otherwise start from now
    const nowMs = Date.now();
    const prevEndMs = prevSub?.currentPeriodEnd ? Date.parse(prevSub.currentPeriodEnd) : NaN;
    const periodStartMs =
      tx.purpose === 'subscription_renewal' && !Number.isNaN(prevEndMs) && prevEndMs > nowMs
        ? prevEndMs
        : nowMs;
    const periodStartIso = new Date(periodStartMs).toISOString();
    const periodEndIso = addIntervalToIso(periodStartMs, tx.interval);

    const nextSub: MerchantSubscriptionDoc = {
      ...(prevSub ?? {
        merchantId: tx.merchantId,
        createdAt: nowIso,
        aiUsageMonth: getCurrentUsageMonth(nowMs),
        aiScansUsedThisMonth: 0,
      }),
      merchantId: tx.merchantId,
      planId: plan.planId,
      planVersion: tx.planVersion,
      planNameSnapshot: plan.name,
      state: 'active',
      preferredCurrency: returnedCurrency as BillingCurrency,
      preferredInterval: tx.interval,
      provider: 'paystack',
      currentPeriodStart: periodStartIso,
      currentPeriodEnd: periodEndIso,
      graceStartedAt: undefined,
      graceEndsAt: undefined,
      cancelAtPeriodEnd: false,
      cancelledAt: undefined,
      pendingPaymentReference: undefined,
      lastPaymentReference: tx.reference,
      lastPaymentAmountMinor: returnedAmountMinor,
      lastPaymentCurrency: returnedCurrency as BillingCurrency,
      lastVerifiedAt: nowIso,
      manualOverride: false,
      comped: false,
      lockedLimits: { ...plan.limits },
      updatedAt: nowIso,
      updatedByUid: actorUid,
    };
    this.state.merchantSubscriptions[tx.merchantId] = nextSub;

    let invoice = Object.values(this.state.invoices).find(
      (inv) => inv.paymentReference === tx.reference
    );
    if (!invoice) {
      const seq = Object.keys(this.state.invoices).length + 1;
      const invoiceNumber = `INV-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`;
      invoice = {
        invoiceId: `inv_${tx.reference}`,
        invoiceNumber,
        merchantId: tx.merchantId,
        merchantName: tx.merchantName,
        paymentReference: tx.reference,
        planId: plan.planId,
        planName: plan.name,
        interval: tx.interval,
        currency: returnedCurrency as BillingCurrency,
        subtotalMinor: returnedAmountMinor,
        taxMinor: 0,
        totalMinor: returnedAmountMinor,
        status: 'paid',
        periodStart: periodStartIso,
        periodEnd: periodEndIso,
        issuedAt: nowIso,
      };
      this.state.invoices[invoice.invoiceId] = invoice;
    }

    return {
      status: 'success',
      subscription: nextSub,
      invoice,
      transaction: verifiedTx,
      message: `${plan.name} (${tx.interval}) activated through ${periodEndIso.slice(0, 10)}.`,
    };
  }

  public async handlePaystackWebhook(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
    payload: Record<string, unknown>
  ): Promise<{
    received: true;
    duplicate: boolean;
    processed: boolean;
    eventId: string;
    eventType: string;
  }> {
    const secret = this.getWebhookSecret();
    if (!secret) {
      throw new AppDomainError(
        'PAYMENT_NOT_CONFIGURED',
        'Paystack webhook signing secret is not configured.'
      );
    }

    if (!verifyPaystackWebhookSignature(rawBody, signatureHeader, secret)) {
      throw new AppDomainError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Paystack webhook signature verification failed.'
      );
    }

    const eventType = String(payload.event ?? 'unknown').trim();
    const dataObj =
      payload.data && typeof payload.data === 'object'
        ? (payload.data as Record<string, unknown>)
        : {};
    const reference =
      typeof dataObj.reference === 'string'
        ? dataObj.reference.trim()
        : typeof (dataObj.transaction as Record<string, unknown> | undefined)?.reference === 'string'
        ? String((dataObj.transaction as Record<string, unknown>).reference).trim()
        : undefined;

    const rawId = dataObj.id !== undefined ? String(dataObj.id) : crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16);
    const eventId = `evt_${eventType}_${rawId}`;

    // Idempotent duplicate check BEFORE applying any side effects
    const existingEvent = this.state.webhookEvents[eventId];
    if (existingEvent && existingEvent.processingStatus === 'processed') {
      return {
        received: true,
        duplicate: true,
        processed: false,
        eventId,
        eventType,
      };
    }

    const nowIso = new Date().toISOString();
    const existingTx = reference ? this.state.transactions[reference] : undefined;
    const eventDoc: WebhookEventDoc = {
      eventId,
      provider: 'paystack',
      eventType,
      ...(reference ? { reference } : {}),
      ...(existingTx?.merchantId ? { merchantId: existingTx.merchantId } : {}),
      verifiedSignature: true,
      processingStatus: 'received',
      receivedAt: nowIso,
    };
    this.state.webhookEvents[eventId] = eventDoc;
    this.saveLedger();

    let processed = false;
    let summary = 'Ignored unsupported or unmatched event';

    try {
      if (eventType === 'charge.success' && existingTx) {
        if (existingTx.status !== 'success' && existingTx.status !== 'refunded') {
          this.applyPaystackChargeOutcome(
            existingTx,
            { ...dataObj, status: 'success' },
            'webhook',
            'paystack_webhook',
            'paystack@webhook'
          );
          processed = true;
          summary = `Verified charge.success for ${reference}`;
        } else {
          processed = true;
          summary = `Transaction ${reference} already marked ${existingTx.status}`;
        }
      } else if (eventType === 'invoice.payment_failed' && existingTx) {
        this.applyPaystackChargeOutcome(
          existingTx,
          { ...dataObj, status: 'failed', gateway_response: 'Recurring invoice payment failed' },
          'webhook',
          'paystack_webhook',
          'paystack@webhook'
        );
        processed = true;
        summary = `Moved ${existingTx.merchantId} into grace period after failed renewal`;
      } else if (eventType === 'subscription.disable') {
        const meta =
          dataObj.metadata && typeof dataObj.metadata === 'object'
            ? (dataObj.metadata as Record<string, unknown>)
            : {};
        const merchantId =
          typeof meta.merchantId === 'string'
            ? meta.merchantId
            : existingTx?.merchantId;
        if (merchantId && this.state.merchantSubscriptions[merchantId]) {
          this.state.merchantSubscriptions[merchantId] = {
            ...this.state.merchantSubscriptions[merchantId],
            cancelAtPeriodEnd: true,
            cancelledAt: nowIso,
            updatedAt: nowIso,
            updatedByUid: 'paystack_webhook',
          };
          processed = true;
          summary = `Recorded Paystack subscription cancellation for ${merchantId}`;
        }
      } else if (eventType === 'refund.processed' && existingTx) {
        this.state.transactions[existingTx.reference] = {
          ...existingTx,
          status: 'refunded',
          refundedAt: nowIso,
          updatedAt: nowIso,
        };
        const inv = Object.values(this.state.invoices).find(
          (i) => i.paymentReference === existingTx.reference
        );
        if (inv) {
          this.state.invoices[inv.invoiceId] = { ...inv, status: 'refunded' };
        }
        processed = true;
        summary = `Marked ${existingTx.reference} refunded from webhook`;
      }

      this.state.webhookEvents[eventId] = {
        ...eventDoc,
        processingStatus: processed ? 'processed' : 'ignored',
        summary,
        processedAt: new Date().toISOString(),
      };
      this.saveLedger();
    } catch (err) {
      this.state.webhookEvents[eventId] = {
        ...eventDoc,
        processingStatus: 'failed',
        summary: err instanceof Error ? err.message : 'Webhook processing failed',
        processedAt: new Date().toISOString(),
      };
      this.saveLedger();
      throw err;
    }

    return {
      received: true,
      duplicate: false,
      processed,
      eventId,
      eventType,
    };
  }

  public async initiateAdminRefund(
    caller: { uid: string; email: string },
    rawBody: unknown
  ): Promise<{ transaction: PaymentTransactionDoc; message: string }> {
    const role = this.assertPlatformPermission(caller.uid, caller.email, 'refunds.manage');
    const validated = parseStrictInput(AdminRefundSchema, rawBody);
    if (validated.confirmationPhrase !== 'REFUND PAYMENT') {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Type REFUND PAYMENT exactly to confirm issuing a refund.'
      );
    }

    const tx = this.state.transactions[validated.reference];
    if (!tx || tx.merchantId !== validated.merchantId) {
      throw new AppDomainError('NOT_FOUND', 'Transaction record could not be found.');
    }
    if (tx.status !== 'success') {
      throw new AppDomainError(
        'CONFLICT',
        `Only successful transactions can be refunded (current status: ${tx.status}).`
      );
    }

    const maxRefundMinor = tx.actualAmountMinor ?? tx.expectedAmountMinor;
    const refundMinor = validated.amountMinor ?? maxRefundMinor;
    if (refundMinor > maxRefundMinor) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Refund amount cannot exceed the settled payment amount.'
      );
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      throw new AppDomainError(
        'PAYMENT_NOT_CONFIGURED',
        'Paystack secret key is not configured on the server.'
      );
    }

    let response: PaystackHttpResult;
    try {
      response = await this.fetcher(`${this.getBaseUrl()}/refund`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transaction: tx.providerReference || tx.reference,
          amount: refundMinor,
          currency: tx.actualCurrency || tx.requestedCurrency,
          merchant_note: validated.reason,
        }),
      });
    } catch {
      throw new AppDomainError('RETRY_LATER', 'Could not reach Paystack refund API.');
    }

    if (!response.ok || response.body.status !== true) {
      const msg =
        typeof response.body.message === 'string'
          ? response.body.message
          : 'Paystack refund request was declined.';
      throw new AppDomainError('PAYMENT_VERIFICATION_FAILED', msg);
    }

    const nowIso = new Date().toISOString();
    const rData = (response.body.data ?? {}) as Record<string, unknown>;
    const refundRef = String(rData.id ?? createReferenceId('rfnd'));

    const updatedTx: PaymentTransactionDoc = {
      ...tx,
      status: 'refunded',
      refundReference: refundRef,
      refundAmountMinor: refundMinor,
      refundReason: validated.reason,
      refundedAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.transactions[tx.reference] = updatedTx;

    const inv = Object.values(this.state.invoices).find(
      (i) => i.paymentReference === tx.reference
    );
    if (inv) {
      this.state.invoices[inv.invoiceId] = { ...inv, status: 'refunded' };
    }

    const curSub = this.state.merchantSubscriptions[tx.merchantId];
    if (curSub && curSub.lastPaymentReference === tx.reference && refundMinor >= maxRefundMinor) {
      this.state.merchantSubscriptions[tx.merchantId] = {
        ...curSub,
        state: 'expired',
        cancelAtPeriodEnd: false,
        currentPeriodEnd: nowIso,
        updatedAt: nowIso,
        updatedByUid: caller.uid,
      };
    }

    this.recordAudit({
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: role,
      action: 'payment.refund_issued',
      targetType: 'payment',
      targetId: tx.reference,
      merchantId: tx.merchantId,
      reason: validated.reason,
      before: { status: tx.status },
      after: { status: 'refunded', refundAmountMinor: refundMinor, refundReference: refundRef },
      source: 'admin_console',
    });
    this.saveLedger();

    return {
      transaction: updatedTx,
      message: `Refund ${refundRef} submitted for ${tx.reference}.`,
    };
  }

  public syncPlansFromAdmin(
    caller: { uid: string; email: string },
    plansInput: unknown
  ): PlanDoc[] {
    const role = this.assertPlatformPermission(caller.uid, caller.email, 'plans.manage');
    const arr = Array.isArray(plansInput) ? plansInput : [];
    const nextPlans: PlanDoc[] = arr.map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const parsed = parseStrictInput(PlanUpsertInputSchema, {
        planId: obj.planId,
        name: obj.name,
        description: obj.description,
        ngnMonthlyMinor: obj.ngnMonthlyMinor,
        ngnAnnualMinor: obj.ngnAnnualMinor,
        usdMonthlyMinor: obj.usdMonthlyMinor,
        usdAnnualMinor: obj.usdAnnualMinor,
        limits: obj.limits,
        features: obj.features,
        sortOrder: obj.sortOrder,
        status: obj.status,
      });
      const prev = this.state.plans.find((p) => p.planId === parsed.planId);
      const version =
        typeof obj.version === 'number' && Number.isInteger(obj.version)
          ? obj.version
          : (prev?.version ?? 0) + 1;
      const nowIso = new Date().toISOString();
      return {
        ...parsed,
        version,
        effectiveAt: typeof obj.effectiveAt === 'string' ? obj.effectiveAt : nowIso,
        updatedAt: nowIso,
        updatedByUid: caller.uid,
      };
    });

    if (nextPlans.length === 0) {
      throw new AppDomainError('VALIDATION_ERROR', 'At least one plan is required.');
    }

    this.state.plans = nextPlans.sort((a, b) => a.sortOrder - b.sortOrder);
    this.recordAudit({
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: role,
      action: 'plan.catalogue_synced',
      targetType: 'plan',
      targetId: 'catalogue',
      after: { planIds: nextPlans.map((p) => `${p.planId}@v${p.version}`) },
      source: 'admin_console',
    });
    this.saveLedger();
    return this.state.plans;
  }

  public syncSettingsFromAdmin(
    caller: { uid: string; email: string },
    rawBody: unknown
  ): PlatformSettingDoc {
    const role = this.assertPlatformPermission(caller.uid, caller.email, 'settings.manage');
    const parsed = parseStrictInput(PlatformSettingsUpdateSchema, rawBody);
    const nowIso = new Date().toISOString();
    const updated: PlatformSettingDoc = {
      settingId: 'global',
      ...parsed,
      trialExpiryBehavior: 'read_only',
      updatedAt: nowIso,
      updatedByUid: caller.uid,
    };
    this.state.platformSettings = updated;
    this.recordAudit({
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: role,
      action: 'platform_settings.updated',
      targetType: 'platform_settings',
      targetId: 'global',
      after: {
        trialDays: updated.trialDays,
        gracePeriodDays: updated.gracePeriodDays,
        paystackTestModeOnly: updated.paystackTestModeOnly,
      },
      source: 'admin_console',
    });
    this.saveLedger();
    return updated;
  }

  public syncAdminAllowlist(
    caller: { uid: string; email: string },
    rawBody: unknown
  ): PlatformAdminDoc[] {
    const role = this.assertPlatformPermission(caller.uid, caller.email, 'admins.manage');
    const rows = Array.isArray(rawBody) ? rawBody : [];
    const nowIso = new Date().toISOString();
    const nextMap: Record<string, PlatformAdminDoc> = {};

    for (const row of rows) {
      const parsed = parseStrictInput(PlatformAdminUpsertSchema, row);
      const emailNorm = normalizeEmail(parsed.email);
      nextMap[parsed.uid] = {
        uid: parsed.uid,
        email: emailNorm,
        displayName: parsed.displayName,
        role:
          emailNorm === APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL
            ? 'platform_super_admin'
            : parsed.role,
        status:
          emailNorm === APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL ? 'active' : parsed.status,
        isBootstrapOwner: emailNorm === APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL,
        createdAt: this.state.admins[parsed.uid]?.createdAt ?? nowIso,
        updatedAt: nowIso,
        updatedByUid: caller.uid,
      };
    }

    this.state.admins = nextMap;
    this.recordAudit({
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: role,
      action: 'platform_admins.updated',
      targetType: 'platform_admin',
      targetId: 'allowlist',
      after: { adminCount: Object.keys(nextMap).length },
      source: 'admin_console',
    });
    this.saveLedger();
    return Object.values(nextMap);
  }

  public syncMerchantSubscriptionFromAdmin(
    caller: { uid: string; email: string },
    sub: MerchantSubscriptionDoc
  ): MerchantSubscriptionDoc {
    this.assertPlatformPermission(caller.uid, caller.email, 'subscriptions.view');
    this.state.merchantSubscriptions[sub.merchantId] = {
      ...sub,
      updatedAt: new Date().toISOString(),
      updatedByUid: caller.uid,
    };
    this.saveLedger();
    return this.state.merchantSubscriptions[sub.merchantId];
  }

  public getAdminLedgerSnapshot(caller: { uid: string; email: string }) {
    this.assertPlatformPermission(caller.uid, caller.email, 'overview.view');
    return {
      serverTimeIso: new Date().toISOString(),
      paystack: this.getPaystackStatus(),
      plans: this.state.plans,
      platformSettings: this.state.platformSettings,
      admins: Object.values(this.state.admins),
      subscriptions: Object.values(this.state.merchantSubscriptions),
      transactions: Object.values(this.state.transactions).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
      webhookEvents: Object.values(this.state.webhookEvents).sort((a, b) =>
        b.receivedAt.localeCompare(a.receivedAt)
      ),
      invoices: Object.values(this.state.invoices).sort((a, b) =>
        b.issuedAt.localeCompare(a.issuedAt)
      ),
      auditLogs: this.state.auditLogs,
    };
  }
}

export const defaultPaystackBillingService = new PaystackBillingService();
