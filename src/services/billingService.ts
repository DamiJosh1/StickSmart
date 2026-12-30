import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { REQUIRE_EMAIL_VERIFICATION } from '../features/auth/authFlags';
import {
  AppDomainError,
  isBootstrapSuperAdminEmail,
  CheckoutInitializeSchema,
  createReferenceId,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  evaluateSubscriptionEntitlement,
  FULL_TRIAL_LIMITS,
  getCurrentUsageMonth,
  getPlanPriceMinor,
  normalizeEmail,
  parseStrictInput,
  VerifyPaymentInputSchema,
  type BillingCurrency,
  type BillingInterval,
  type BillingNotificationDoc,
  type EvaluatedEntitlement,
  type MerchantSubscriptionDoc,
  type PaymentTransactionDoc,
  type PlanDoc,
  type PlatformAdminDoc,
  type PlatformSettingDoc,
  type SubscriptionInvoiceDoc,
  type UsageSnapshot,
} from '../shared';
import { getAuthIdToken, tsToIso } from './authService';
import { getStoreState, setStoreState, type AppStateSnapshot } from './dataStore';

let plansUnsub: Unsubscribe | null = null;
let platformSettingsUnsub: Unsubscribe | null = null;
let adminDocUnsub: Unsubscribe | null = null;
let merchantSubUnsub: Unsubscribe | null = null;
let merchantTxUnsub: Unsubscribe | null = null;
let merchantInvUnsub: Unsubscribe | null = null;
let merchantBillingNotifUnsub: Unsubscribe | null = null;
let observedBillingMerchantId = '';
const upgradedAdminMerchants = new Set<string>();

export const ADMIN_FREE_PLAN_NAME = 'Platform Admin (Free)';
export const ADMIN_FREE_LIMITS = {
  maxStores: 999,
  maxStaff: 999,
  maxProducts: 100000,
  aiScansPerMonth: 99999,
} as const;

export function isAdminFreeUser(snapshot: AppStateSnapshot = getStoreState()): boolean {
  if (snapshot.isDemoMode) return false;
  if (snapshot.isPlatformAdmin) return true;
  const fbUser = auth.currentUser;
  const email = snapshot.user?.email || fbUser?.email;
  const verified = Boolean(fbUser?.emailVerified || snapshot.user?.emailVerified);
  return verified && isBootstrapSuperAdminEmail(email);
}

export function canManageCompSubscription(
  snapshot: AppStateSnapshot = getStoreState(),
  emailVerified = Boolean(auth.currentUser?.emailVerified || snapshot.user?.emailVerified)
): boolean {
  if (snapshot.isDemoMode || !emailVerified) return false;
  const email = snapshot.user?.email || auth.currentUser?.email;
  if (isBootstrapSuperAdminEmail(email)) return true;
  const profile = snapshot.platformAdminProfile;
  return Boolean(
    profile &&
      profile.status === 'active' &&
      (profile.role === 'platform_super_admin' || profile.role === 'billing_admin')
  );
}

export function clearBillingSubscriptions(): void {
  plansUnsub?.();
  plansUnsub = null;
  platformSettingsUnsub?.();
  platformSettingsUnsub = null;
  adminDocUnsub?.();
  adminDocUnsub = null;
  merchantSubUnsub?.();
  merchantSubUnsub = null;
  merchantTxUnsub?.();
  merchantTxUnsub = null;
  merchantInvUnsub?.();
  merchantInvUnsub = null;
  merchantBillingNotifUnsub?.();
  merchantBillingNotifUnsub = null;
  observedBillingMerchantId = '';
  upgradedAdminMerchants.clear();
}

export function getServerNowMs(snapshot: AppStateSnapshot = getStoreState()): number {
  return Date.now() + (snapshot.serverTimeOffsetMs || 0);
}

export function computeUsageSnapshot(
  snapshot: AppStateSnapshot,
  merchantId: string
): UsageSnapshot {
  const storeCount = snapshot.stores.filter(
    (s) => s.merchantId === merchantId && s.status === 'active'
  ).length;
  const activeMembers = snapshot.team.filter(
    (m) => m.merchantId === merchantId && m.status !== 'Removed'
  ).length;
  const pendingInvites = snapshot.invitations.filter(
    (inv) => inv.merchantId === merchantId && inv.status === 'pending'
  ).length;
  const staffCount = Math.max(1, activeMembers + pendingInvites);
  const productCount = snapshot.products.filter((p) => p.merchantId === merchantId).length;
  const sub = resolveEffectiveSubscription(snapshot);
  const currentMonth = getCurrentUsageMonth(getServerNowMs(snapshot));
  const aiScansUsedThisMonth =
    sub && sub.aiUsageMonth === currentMonth ? sub.aiScansUsedThisMonth : 0;

  return {
    storeCount,
    staffCount,
    productCount,
    aiScansUsedThisMonth,
  };
}

export function resolveEffectiveSubscription(
  snapshot: AppStateSnapshot = getStoreState()
): MerchantSubscriptionDoc | null {
  const fsSub = snapshot.merchantSubscription;
  const srvSub = snapshot.serverSubscriptionOverlay;
  if (!fsSub) return srvSub;
  if (!srvSub) return fsSub;
  if (fsSub.merchantId !== srvSub.merchantId) return fsSub;

  // Admin suspension in Firestore always wins immediately
  if (fsSub.state === 'suspended') return fsSub;

  const fsUpdated = Date.parse(fsSub.updatedAt || '');
  const srvUpdated = Date.parse(srvSub.updatedAt || '');
  const srvPeriodEnd = Date.parse(srvSub.currentPeriodEnd || '');
  const srvHasActivePaidPeriod =
    srvSub.state === 'active' &&
    Boolean(srvSub.lastPaymentReference) &&
    !Number.isNaN(srvPeriodEnd) &&
    srvPeriodEnd > getServerNowMs(snapshot);
  const fsHasOwnPaidOrOverride =
    fsSub.manualOverride ||
    fsSub.comped ||
    (fsSub.state === 'active' &&
      Boolean(fsSub.lastPaymentReference) &&
      fsSub.lastPaymentReference !== srvSub.lastPaymentReference &&
      !Number.isNaN(fsUpdated) &&
      (Number.isNaN(srvUpdated) || fsUpdated > srvUpdated));

  if (
    (srvHasActivePaidPeriod && !fsHasOwnPaidOrOverride) ||
    (!Number.isNaN(srvUpdated) && (Number.isNaN(fsUpdated) || srvUpdated >= fsUpdated))
  ) {
    return {
      ...fsSub,
      ...srvSub,
      aiUsageMonth: fsSub.aiUsageMonth || srvSub.aiUsageMonth,
      aiScansUsedThisMonth: Math.max(
        fsSub.aiScansUsedThisMonth || 0,
        srvSub.aiScansUsedThisMonth || 0
      ),
    };
  }
  return fsSub;
}

export function getEvaluatedEntitlementForState(
  snapshot: AppStateSnapshot = getStoreState(),
  merchantId = snapshot.activeMerchantId
): EvaluatedEntitlement {
  const merchant = snapshot.merchants.find((m) => m.id === merchantId);
  const myMembership = snapshot.memberships.find(
    (m) => m.merchantId === merchantId && m.uid === snapshot.user?.id
  );
  const isAdminWorkspace = !myMembership || myMembership.roleId === 'owner';
  if (
    isAdminFreeUser(snapshot) &&
    isAdminWorkspace &&
    merchant?.status !== 'suspended'
  ) {
    return {
      state: 'active',
      planId: 'business',
      planName: ADMIN_FREE_PLAN_NAME,
      limits: { ...ADMIN_FREE_LIMITS },
      isTrialing: false,
      isPaidActive: true,
      isInGracePeriod: false,
      isSuspended: false,
      isExpired: false,
      isReadOnly: false,
      canWrite: true,
      canExport: true,
      canUseAi: true,
      trialDaysRemaining: null,
      graceDaysRemaining: null,
      periodDaysRemaining: null,
      storeLimitReached: false,
      staffLimitReached: false,
      productLimitReached: false,
      aiLimitReached: false,
      aiScansRemaining: ADMIN_FREE_LIMITS.aiScansPerMonth,
    };
  }

  const effectiveSub =
    merchantId === snapshot.activeMerchantId
      ? resolveEffectiveSubscription(snapshot)
      : null;
  const usage = computeUsageSnapshot(snapshot, merchantId);
  return evaluateSubscriptionEntitlement(
    effectiveSub,
    snapshot.plans,
    snapshot.platformSettings,
    usage,
    merchant?.status ?? 'active',
    getServerNowMs(snapshot)
  );
}

function mapFirestoreSubscription(raw: Record<string, unknown>): MerchantSubscriptionDoc {
  return {
    ...(raw as unknown as MerchantSubscriptionDoc),
    ...(raw.trialStartedAt ? { trialStartedAt: tsToIso(raw.trialStartedAt) } : {}),
    ...(raw.trialExpiresAt ? { trialExpiresAt: tsToIso(raw.trialExpiresAt) } : {}),
    ...(raw.currentPeriodStart ? { currentPeriodStart: tsToIso(raw.currentPeriodStart) } : {}),
    ...(raw.currentPeriodEnd ? { currentPeriodEnd: tsToIso(raw.currentPeriodEnd) } : {}),
    ...(raw.graceStartedAt ? { graceStartedAt: tsToIso(raw.graceStartedAt) } : {}),
    ...(raw.graceEndsAt ? { graceEndsAt: tsToIso(raw.graceEndsAt) } : {}),
    ...(raw.cancelledAt ? { cancelledAt: tsToIso(raw.cancelledAt) } : {}),
    ...(raw.suspendedAt ? { suspendedAt: tsToIso(raw.suspendedAt) } : {}),
    ...(raw.lastVerifiedAt ? { lastVerifiedAt: tsToIso(raw.lastVerifiedAt) } : {}),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export const billingService = {
  async syncServerClockAndStatus(): Promise<void> {
    try {
      const res = await fetch('/api/v1/billing/status', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          data?: {
            serverTimeIso?: string;
            plans?: PlanDoc[];
          };
        };
        const serverIso = json.data?.serverTimeIso;
        if (serverIso) {
          const parsed = Date.parse(serverIso);
          if (!Number.isNaN(parsed)) {
            setStoreState((prev) => ({
              ...prev,
              serverTimeOffsetMs: parsed - Date.now(),
            }));
            return;
          }
        }
      }
    } catch {
      // Fall through to same-origin HTTP Date header sync
    }

    // Works on static hosting (e.g., Vercel) where /api/v1/billing/status may not exist
    try {
      const headRes = await fetch('/', { method: 'HEAD', cache: 'no-store' });
      const dateHeader = headRes.headers.get('date');
      if (dateHeader) {
        const parsed = Date.parse(dateHeader);
        if (!Number.isNaN(parsed)) {
          setStoreState((prev) => ({
            ...prev,
            serverTimeOffsetMs: parsed - Date.now(),
          }));
        }
      }
    } catch {
      // Non-blocking fallback when offline
    }
  },

  async syncServerMerchantLedger(merchantId: string): Promise<void> {
    if (!merchantId || getStoreState().isDemoMode) return;
    const token = await getAuthIdToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/v1/billing/merchant-state/${encodeURIComponent(merchantId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: {
          serverTimeIso?: string;
          subscription?: MerchantSubscriptionDoc | null;
          transactions?: PaymentTransactionDoc[];
          invoices?: SubscriptionInvoiceDoc[];
        };
      } | null;
      if (!json?.ok || !json.data) return;

      const serverIso = json.data.serverTimeIso;
      const offsetMs = serverIso && !Number.isNaN(Date.parse(serverIso))
        ? Date.parse(serverIso) - Date.now()
        : getStoreState().serverTimeOffsetMs;

      setStoreState((prev) => {
        const txByRef = new Map<string, PaymentTransactionDoc>();
        for (const tx of prev.paymentTransactions) {
          txByRef.set(tx.reference, tx);
        }
        for (const srvTx of json.data?.transactions ?? []) {
          txByRef.set(srvTx.reference, srvTx);
        }

        const invById = new Map<string, SubscriptionInvoiceDoc>();
        for (const inv of prev.subscriptionInvoices) {
          invById.set(inv.invoiceId, inv);
        }
        for (const srvInv of json.data?.invoices ?? []) {
          invById.set(srvInv.invoiceId, srvInv);
        }

        return {
          ...prev,
          serverTimeOffsetMs: offsetMs,
          serverSubscriptionOverlay: json.data?.subscription ?? prev.serverSubscriptionOverlay,
          paymentTransactions: Array.from(txByRef.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          ),
          subscriptionInvoices: Array.from(invById.values()).sort((a, b) =>
            b.issuedAt.localeCompare(a.issuedAt)
          ),
        };
      });
    } catch {
      // Non-blocking fallback when offline
    }
  },

  subscribeGlobalBillingConfig(uid: string, email: string): void {
    if (getStoreState().isDemoMode) return;

    void this.syncServerClockAndStatus();

    const normalized = normalizeEmail(email);
    const isBootstrapEmail = isBootstrapSuperAdminEmail(normalized);

    if (isBootstrapEmail) {
      setStoreState((prev) => ({
        ...prev,
        isPlatformAdmin: true,
        platformAdminProfile:
          prev.platformAdminProfile ?? {
            uid,
            email: normalized,
            displayName: prev.user?.name || 'StickSmart Super Admin',
            role: 'platform_super_admin',
            status: 'active',
            isBootstrapOwner: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedByUid: uid,
          },
      }));
    }

    if (!adminDocUnsub) {
      adminDocUnsub = onSnapshot(
        doc(db, 'platform_admins', uid),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as Record<string, unknown>;
            const profile: PlatformAdminDoc = {
              ...(raw as unknown as PlatformAdminDoc),
              createdAt: tsToIso(raw.createdAt),
              updatedAt: tsToIso(raw.updatedAt),
            };
            setStoreState((prev) => ({
              ...prev,
              platformAdminProfile: profile,
              isPlatformAdmin: profile.status === 'active' || isBootstrapEmail,
            }));
          } else {
            setStoreState((prev) => ({
              ...prev,
              platformAdminProfile: null,
              isPlatformAdmin: isBootstrapEmail,
            }));
          }
        },
        () => {
          // Ordinary merchants do not need a platform_admins doc
        }
      );
    }

    if (!plansUnsub) {
      plansUnsub = onSnapshot(
        query(collection(db, 'plans'), orderBy('sortOrder', 'asc')),
        (snap) => {
          if (snap.empty) return;
          const loaded: PlanDoc[] = snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              ...(raw as unknown as PlanDoc),
              effectiveAt: tsToIso(raw.effectiveAt),
              updatedAt: tsToIso(raw.updatedAt),
            };
          });
          setStoreState((prev) => ({
            ...prev,
            plans: loaded.sort((a, b) => a.sortOrder - b.sortOrder),
          }));
        },
        () => {
          // Keep DEFAULT_PLANS fallback until plans collection is seeded by Super Admin
        }
      );
    }

    if (!platformSettingsUnsub) {
      platformSettingsUnsub = onSnapshot(
        doc(db, 'platform_settings', 'global'),
        (snap) => {
          if (!snap.exists()) return;
          const raw = snap.data() as Record<string, unknown>;
          setStoreState((prev) => ({
            ...prev,
            platformSettings: {
              ...DEFAULT_PLATFORM_SETTINGS,
              ...(raw as unknown as PlatformSettingDoc),
              paystackTestModeOnly: false,
              updatedAt: tsToIso(raw.updatedAt),
            },
          }));
        },
        () => {
          // Keep DEFAULT_PLATFORM_SETTINGS fallback
        }
      );
    }
  },

  subscribeMerchantBilling(merchantId: string): void {
    if (!merchantId || getStoreState().isDemoMode || observedBillingMerchantId === merchantId) {
      return;
    }
    merchantSubUnsub?.();
    merchantTxUnsub?.();
    merchantInvUnsub?.();
    merchantBillingNotifUnsub?.();
    observedBillingMerchantId = merchantId;

    void this.syncServerMerchantLedger(merchantId);

    merchantSubUnsub = onSnapshot(
      doc(db, 'merchant_subscriptions', merchantId),
      (snap) => {
        if (!snap.exists()) {
          void this.ensureLegacyMerchantSubscription(merchantId);
          return;
        }
        const sub = mapFirestoreSubscription(snap.data() as Record<string, unknown>);
        setStoreState((prev) => ({ ...prev, merchantSubscription: sub }));
        void this.upgradeAdminWorkspaceSubscriptionIfNeeded(merchantId, sub);
      },
      (error) => {
        console.warn('[billingService] Unable to read merchant subscription:', error.message);
      }
    );

    merchantTxUnsub = onSnapshot(
      query(
        collection(db, 'payment_transactions'),
        where('merchantId', '==', merchantId),
        orderBy('createdAt', 'desc')
      ),
      (snap) => {
        const fsTxs: PaymentTransactionDoc[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as PaymentTransactionDoc),
            createdAt: tsToIso(raw.createdAt),
            updatedAt: tsToIso(raw.updatedAt),
            ...(raw.verifiedAt ? { verifiedAt: tsToIso(raw.verifiedAt) } : {}),
            ...(raw.refundedAt ? { refundedAt: tsToIso(raw.refundedAt) } : {}),
          };
        });
        setStoreState((prev) => {
          const merged = new Map<string, PaymentTransactionDoc>();
          for (const existing of prev.paymentTransactions) {
            if (existing.merchantId === merchantId) merged.set(existing.reference, existing);
          }
          for (const item of fsTxs) {
            const cur = merged.get(item.reference);
            if (!cur || cur.status === 'pending' || item.status !== 'pending') {
              merged.set(item.reference, item);
            }
          }
          return {
            ...prev,
            paymentTransactions: Array.from(merged.values()).sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt)
            ),
          };
        });
      },
      () => {
        // Requires billing.manage permission; staff without billing.manage ignore
      }
    );

    merchantInvUnsub = onSnapshot(
      query(
        collection(db, 'subscription_invoices'),
        where('merchantId', '==', merchantId),
        orderBy('issuedAt', 'desc')
      ),
      (snap) => {
        const fsInvs: SubscriptionInvoiceDoc[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as SubscriptionInvoiceDoc),
            periodStart: tsToIso(raw.periodStart),
            periodEnd: tsToIso(raw.periodEnd),
            issuedAt: tsToIso(raw.issuedAt),
          };
        });
        setStoreState((prev) => {
          const merged = new Map<string, SubscriptionInvoiceDoc>();
          for (const inv of prev.subscriptionInvoices) {
            if (inv.merchantId === merchantId) merged.set(inv.invoiceId, inv);
          }
          for (const item of fsInvs) {
            merged.set(item.invoiceId, item);
          }
          return {
            ...prev,
            subscriptionInvoices: Array.from(merged.values()).sort((a, b) =>
              b.issuedAt.localeCompare(a.issuedAt)
            ),
          };
        });
      },
      () => {
        // Requires billing.manage
      }
    );

    merchantBillingNotifUnsub = onSnapshot(
      query(
        collection(db, 'billing_notifications'),
        where('merchantId', '==', merchantId),
        orderBy('createdAt', 'desc')
      ),
      (snap) => {
        const rows: BillingNotificationDoc[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as BillingNotificationDoc),
            createdAt: tsToIso(raw.createdAt),
          };
        });
        setStoreState((prev) => ({ ...prev, billingNotifications: rows }));
      },
      () => {
        // Ignore transient permission errors
      }
    );
  },

  async ensureLegacyMerchantSubscription(merchantId: string): Promise<void> {
    const fbUser = auth.currentUser;
    if (
      !fbUser ||
      (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified) ||
      getStoreState().isDemoMode
    ) {
      return;
    }
    const state = getStoreState();
    const myMembership = state.memberships.find(
      (m) => m.merchantId === merchantId && m.uid === fbUser.uid
    );
    if (!myMembership) return;

    const subRef = doc(db, 'merchant_subscriptions', merchantId);
    try {
      const existing = await getDoc(subRef);
      if (existing.exists()) return;

      const userSnap = await getDoc(doc(db, 'users', fbUser.uid));
      const userData = userSnap.data() as Record<string, unknown> | undefined;
      const alreadyUsedTrial = Boolean(userData?.trialUsedMerchantId);
      const merchantCurrency = state.merchants.find((m) => m.id === merchantId)?.currency;
      const preferredCurrency: BillingCurrency = merchantCurrency === 'USD' ? 'USD' : 'NGN';
      await this.syncServerClockAndStatus();
      const serverNowMs = getServerNowMs(getStoreState());
      const starterLimits = DEFAULT_PLANS[0].limits;
      const usageMonth = getCurrentUsageMonth(serverNowMs);

      if (
        myMembership.roleId === 'owner' &&
        canManageCompSubscription(state, Boolean(fbUser.emailVerified))
      ) {
        await setDoc(subRef, {
          merchantId,
          planId: 'business',
          planVersion: 1,
          planNameSnapshot: ADMIN_FREE_PLAN_NAME,
          state: 'active',
          preferredCurrency,
          preferredInterval: 'monthly',
          provider: 'admin_comp',
          cancelAtPeriodEnd: false,
          comped: true,
          manualOverride: true,
          manualOverrideReason: 'Permanent free workspace access for Platform Admin.',
          lockedLimits: { ...ADMIN_FREE_LIMITS },
          aiUsageMonth: usageMonth,
          aiScansUsedThisMonth: 0,
          createdByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
      } else if (!alreadyUsedTrial) {
        const trialExpiry = Timestamp.fromMillis(serverNowMs + 7 * 24 * 60 * 60 * 1000);
        await setDoc(subRef, {
          merchantId,
          planId: 'business',
          planVersion: 1,
          planNameSnapshot: '7-Day Free Trial',
          state: 'trialing',
          preferredCurrency,
          preferredInterval: 'monthly',
          provider: 'none',
          trialStartedAt: serverTimestamp(),
          trialExpiresAt: trialExpiry,
          cancelAtPeriodEnd: false,
          lockedLimits: { ...FULL_TRIAL_LIMITS },
          aiUsageMonth: usageMonth,
          aiScansUsedThisMonth: 0,
          createdByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        await updateDoc(doc(db, 'users', fbUser.uid), {
          trialUsedMerchantId: merchantId,
          emailVerified: Boolean(fbUser.emailVerified),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(subRef, {
          merchantId,
          planId: 'starter',
          planVersion: 1,
          planNameSnapshot: 'Starter',
          state: 'incomplete',
          preferredCurrency,
          preferredInterval: 'monthly',
          provider: 'none',
          cancelAtPeriodEnd: false,
          lockedLimits: starterLimits,
          aiUsageMonth: usageMonth,
          aiScansUsedThisMonth: 0,
          createdByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
      }
    } catch {
      // Non-fatal if another member created it concurrently
    }
  },

  async upgradeAdminWorkspaceSubscriptionIfNeeded(
    merchantId: string,
    sub: MerchantSubscriptionDoc
  ): Promise<void> {
    if (upgradedAdminMerchants.has(merchantId)) return;
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) return;
    const state = getStoreState();
    if (state.isDemoMode) return;
    if (!canManageCompSubscription(state, Boolean(fbUser.emailVerified))) return;
    const myMembership = state.memberships.find(
      (m) => m.merchantId === merchantId && m.uid === fbUser.uid
    );
    if (!myMembership || myMembership.roleId !== 'owner') return;
    if (sub.state === 'suspended' || sub.provider === 'paystack') return;
    const needsUpgrade =
      sub.state === 'trialing' ||
      sub.state === 'incomplete' ||
      sub.state === 'expired' ||
      (sub.provider === 'admin_comp' && sub.planNameSnapshot !== ADMIN_FREE_PLAN_NAME);
    if (!needsUpgrade) return;

    upgradedAdminMerchants.add(merchantId);
    try {
      await updateDoc(doc(db, 'merchant_subscriptions', merchantId), {
        planId: 'business',
        planNameSnapshot: ADMIN_FREE_PLAN_NAME,
        state: 'active',
        provider: 'admin_comp',
        cancelAtPeriodEnd: false,
        comped: true,
        manualOverride: true,
        manualOverrideReason: 'Permanent free workspace access for Platform Admin.',
        lockedLimits: { ...ADMIN_FREE_LIMITS },
        updatedAt: serverTimestamp(),
        updatedByUid: fbUser.uid,
      });
    } catch {
      // Allow retry later if a transient network/rules issue occurred
      upgradedAdminMerchants.delete(merchantId);
    }
  },

  assertWritable(merchantId: string, actionLabel = 'modify shop records'): void {
    const state = getStoreState();
    if (state.isDemoMode) return;
    const entitlement = getEvaluatedEntitlementForState(state, merchantId);
    if (!entitlement.canWrite) {
      throw new AppDomainError(
        entitlement.reasonCode === 'MERCHANT_SUSPENDED'
          ? 'MERCHANT_SUSPENDED'
          : entitlement.reasonCode === 'SUBSCRIPTION_REQUIRED'
          ? 'SUBSCRIPTION_REQUIRED'
          : 'SUBSCRIPTION_EXPIRED_READ_ONLY',
        entitlement.reasonMessage ||
          `Subscription is required to ${actionLabel}. Existing records and CSV exports remain accessible in read-only mode.`
      );
    }
  },

  assertWithinQuota(
    merchantId: string,
    quotaType: 'stores' | 'staff' | 'products' | 'ai'
  ): void {
    const state = getStoreState();
    if (state.isDemoMode) return;
    this.assertWritable(merchantId);

    const entitlement = getEvaluatedEntitlementForState(state, merchantId);
    const usage = computeUsageSnapshot(state, merchantId);

    if (quotaType === 'stores' && usage.storeCount >= entitlement.limits.maxStores) {
      throw new AppDomainError(
        'PLAN_LIMIT_REACHED',
        `Your ${entitlement.planName} package allows up to ${entitlement.limits.maxStores} active store(s). Upgrade your plan on the Billing page to add another branch.`
      );
    }
    if (quotaType === 'staff' && usage.staffCount >= entitlement.limits.maxStaff) {
      throw new AppDomainError(
        'PLAN_LIMIT_REACHED',
        `Your ${entitlement.planName} package allows up to ${entitlement.limits.maxStaff} staff seats (including pending invites). Upgrade your plan to invite more team members.`
      );
    }
    if (quotaType === 'products' && usage.productCount >= entitlement.limits.maxProducts) {
      throw new AppDomainError(
        'PLAN_LIMIT_REACHED',
        `Your ${entitlement.planName} package allows up to ${entitlement.limits.maxProducts.toLocaleString()} products. Upgrade your plan to expand your catalogue.`
      );
    }
    if (quotaType === 'ai' && usage.aiScansUsedThisMonth >= entitlement.limits.aiScansPerMonth) {
      throw new AppDomainError(
        'AI_QUOTA_REACHED',
        `Voice notes & Assistant allowance (${entitlement.limits.aiScansPerMonth} uses) reached on ${entitlement.planName}. Upgrade your package or record entries manually.`
      );
    }
  },

  async consumeAiScanQuota(merchantId: string): Promise<void> {
    const state = getStoreState();
    if (state.isDemoMode) return;
    this.assertWithinQuota(merchantId, 'ai');
    const fbUser = auth.currentUser;
    if (!fbUser) return;

    const currentMonth = getCurrentUsageMonth(getServerNowMs(state));
    const currentSub = state.merchantSubscription;
    if (!currentSub) return;

    const nextCount =
      currentSub.aiUsageMonth === currentMonth ? currentSub.aiScansUsedThisMonth + 1 : 1;

    try {
      await updateDoc(doc(db, 'merchant_subscriptions', merchantId), {
        aiUsageMonth: currentMonth,
        aiScansUsedThisMonth: nextCount,
        updatedAt: serverTimestamp(),
        updatedByUid: fbUser.uid,
      });
    } catch {
      // Do not fail AI response if usage counter raced slightly
    }
  },

  async updateBillingPreferences(
    merchantId: string,
    prefs: { currency?: BillingCurrency; interval?: BillingInterval }
  ): Promise<void> {
    const state = getStoreState();
    if (state.isDemoMode) {
      setStoreState((prev) => ({
        ...prev,
        merchantSubscription: prev.merchantSubscription
          ? {
              ...prev.merchantSubscription,
              preferredCurrency: prefs.currency ?? prev.merchantSubscription.preferredCurrency,
              preferredInterval: prefs.interval ?? prev.merchantSubscription.preferredInterval,
            }
          : null,
      }));
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Sign in first.');
    const subRef = doc(db, 'merchant_subscriptions', merchantId);
    try {
      await updateDoc(subRef, {
        ...(prefs.currency ? { preferredCurrency: prefs.currency } : {}),
        ...(prefs.interval ? { preferredInterval: prefs.interval } : {}),
        updatedAt: serverTimestamp(),
        updatedByUid: fbUser.uid,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `merchant_subscriptions/${merchantId}`, auth);
    }
  },

  async initializePaystackCheckout(input: {
    merchantId: string;
    planId: string;
    interval: BillingInterval;
    currency: BillingCurrency;
    purpose?: 'subscription_new' | 'subscription_renewal' | 'plan_change';
  }): Promise<{
    reference: string;
    authorizationUrl: string;
    mode: 'test' | 'live';
    expectedAmountMinor: number;
    currency: BillingCurrency;
  }> {
    const validated = parseStrictInput(CheckoutInitializeSchema, {
      ...input,
      callbackUrl:
        typeof window !== 'undefined'
          ? `${window.location.origin}/billing`
          : undefined,
    });

    const state = getStoreState();
    if (state.isDemoMode) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Demo preview mode does not process live or test Paystack checkouts.'
      );
    }
    const token = await getAuthIdToken();
    const fbUser = auth.currentUser;
    if (!token || !fbUser) {
      throw new AppDomainError('UNAUTHENTICATED', 'Authentication is required.');
    }

    const plan = state.plans.find((p) => p.planId === validated.planId && p.status === 'active');
    if (!plan) {
      throw new AppDomainError('NOT_FOUND', 'Selected subscription package is not active.');
    }
    const expectedMinor = getPlanPriceMinor(plan, validated.currency, validated.interval);
    if (expectedMinor <= 0) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        `No valid ${validated.currency} price is configured for this package.`
      );
    }

    const merchantName = state.merchants.find((m) => m.id === validated.merchantId)?.name;

    const res = await fetch('/api/v1/billing/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...validated,
        merchantName,
        planSnapshot: plan,
      }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      data?: {
        reference: string;
        authorizationUrl: string;
        mode: 'test' | 'live';
        expectedAmountMinor: number;
        currency: BillingCurrency;
        txDoc: PaymentTransactionDoc;
      };
      error?: { code?: string; message?: string };
    } | null;

    if (!res.ok || !json?.ok || !json.data) {
      throw new AppDomainError(
        (json?.error?.code as AppDomainError['code']) || 'PAYMENT_NOT_CONFIGURED',
        json?.error?.message || 'Unable to initialize Paystack checkout.'
      );
    }

    // Persist pending reference in Firestore so merchant audit & admin logs track initialized checkouts
    const txId = json.data.txDoc.txId;
    try {
      await setDoc(doc(db, 'payment_transactions', txId), {
        ...json.data.txDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'merchant_subscriptions', validated.merchantId), {
        pendingPaymentReference: json.data.reference,
        preferredCurrency: validated.currency,
        preferredInterval: validated.interval,
        updatedAt: serverTimestamp(),
        updatedByUid: fbUser.uid,
      });
    } catch {
      // Server ledger still preserves the canonical pending tx
    }

    await this.syncServerMerchantLedger(validated.merchantId);
    return {
      reference: json.data.reference,
      authorizationUrl: json.data.authorizationUrl,
      mode: json.data.mode,
      expectedAmountMinor: json.data.expectedAmountMinor,
      currency: json.data.currency,
    };
  },

  async verifyPaystackPayment(input: {
    merchantId: string;
    reference: string;
  }): Promise<{
    status: PaymentTransactionDoc['status'];
    subscription: MerchantSubscriptionDoc | null;
    invoice: SubscriptionInvoiceDoc | null;
    message: string;
  }> {
    const validated = parseStrictInput(VerifyPaymentInputSchema, input);
    const token = await getAuthIdToken();
    const fbUser = auth.currentUser;
    if (!token || !fbUser) {
      throw new AppDomainError('UNAUTHENTICATED', 'Sign in first to verify payment.');
    }

    const res = await fetch('/api/v1/billing/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(validated),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      data?: {
        status: PaymentTransactionDoc['status'];
        subscription: MerchantSubscriptionDoc | null;
        invoice: SubscriptionInvoiceDoc | null;
        message: string;
      };
      error?: { code?: string; message?: string };
    } | null;

    if (!res.ok || !json?.ok || !json.data) {
      throw new AppDomainError(
        (json?.error?.code as AppDomainError['code']) || 'PAYMENT_VERIFICATION_FAILED',
        json?.error?.message || 'Unable to verify Paystack transaction.'
      );
    }

    // Record clear billing notification on confirmed activation
    if (json.data.status === 'success') {
      const notifId = `bnot_pay_${validated.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      try {
        await setDoc(doc(db, 'billing_notifications', notifId), {
          notifId,
          merchantId: validated.merchantId,
          type: 'payment_succeeded',
          channel: 'in_app',
          title: 'Payment verified & subscription active',
          message: `Paystack reference ${validated.reference} verified.`,
          deliveryStatus: 'sent',
          dedupeKey: `pay_ok_${validated.reference}`,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking notification log
      }
    }

    await this.syncServerMerchantLedger(validated.merchantId);
    return json.data;
  },

  async cancelSubscriptionAtPeriodEnd(merchantId: string): Promise<void> {
    const state = getStoreState();
    const fbUser = auth.currentUser;
    if (state.isDemoMode) {
      setStoreState((prev) => ({
        ...prev,
        merchantSubscription: prev.merchantSubscription
          ? {
              ...prev.merchantSubscription,
              cancelAtPeriodEnd: true,
              cancelledAt: new Date().toISOString(),
            }
          : null,
      }));
      return;
    }
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    try {
      await updateDoc(doc(db, 'merchant_subscriptions', merchantId), {
        cancelAtPeriodEnd: true,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: fbUser.uid,
      });

      const notifId = createReferenceId('bnot');
      await setDoc(doc(db, 'billing_notifications', notifId), {
        notifId,
        merchantId,
        type: 'subscription_cancelled',
        channel: 'in_app',
        title: 'Auto-renewal cancelled',
        message:
          'Your subscription will remain active until the end of the current paid period, after which your business switches to read-only mode with all records preserved.',
        deliveryStatus: 'sent',
        dedupeKey: `cancel_${merchantId}_${new Date().toISOString().slice(0, 10)}`,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `merchant_subscriptions/${merchantId}`, auth);
    }
  },
};
