import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminMerchantStatusSchema,
  AdminRefundSchema,
  AdminSubscriptionOverrideSchema,
  AdminTrialAdjustSchema,
  AppDomainError,
  isBootstrapSuperAdminEmail,
  createReferenceId,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  getCurrentUsageMonth,
  hasPlatformPermission,
  normalizeEmail,
  parseStrictInput,
  PlanUpsertInputSchema,
  PlatformAdminUpsertSchema,
  PlatformSettingsUpdateSchema,
  type BillingCurrency,
  type BillingInterval,
  type BillingNotificationDoc,
  type MembershipDoc,
  type MerchantDoc,
  type MerchantSubscriptionDoc,
  type PaymentTransactionDoc,
  type PlanDoc,
  type PlatformAdminDoc,
  type PlatformAdminPermission,
  type PlatformAdminRole,
  type PlatformAuditLogDoc,
  type PlatformSettingDoc,
  type SiteAnalyticsDailyDoc,
  type SiteAnalyticsSummary,
  type SiteClickTargetDoc,
  type StoreDoc,
  type SubscriptionInvoiceDoc,
  type UserProfileDoc,
  type WebhookEventDoc,
  summarizeSiteAnalytics,
} from '../shared';
import { getAuthIdToken, tsToIso } from './authService';
import { getStoreState, setStoreState } from './dataStore';

export interface PlatformSnapshot {
  serverTimeIso: string;
  paystackStatus: { configured: boolean; mode: 'test' | 'live'; webhookSecretConfigured?: boolean };
  registeredUsers: UserProfileDoc[];
  siteAnalytics: SiteAnalyticsSummary;
  merchants: MerchantDoc[];
  storesByMerchant: Record<string, StoreDoc[]>;
  memberships: MembershipDoc[];
  subscriptions: MerchantSubscriptionDoc[];
  plans: PlanDoc[];
  platformSettings: PlatformSettingDoc;
  admins: PlatformAdminDoc[];
  transactions: PaymentTransactionDoc[];
  webhookEvents: WebhookEventDoc[];
  invoices: SubscriptionInvoiceDoc[];
  billingNotifications: BillingNotificationDoc[];
  auditLogs: PlatformAuditLogDoc[];
}

function getCurrentAdminIdentity(): {
  uid: string;
  email: string;
  displayName: string;
  role: PlatformAdminRole;
} {
  const fbUser = auth.currentUser;
  const state = getStoreState();
  if (!fbUser || !fbUser.emailVerified) {
    throw new AppDomainError(
      'UNAUTHENTICATED',
      'Sign in with a verified platform administrator account first.'
    );
  }
  const email = normalizeEmail(fbUser.email || state.user?.email || '');
  const isBootstrap = isBootstrapSuperAdminEmail(email);
  const role: PlatformAdminRole | undefined = isBootstrap
    ? 'platform_super_admin'
    : state.platformAdminProfile?.status === 'active'
    ? state.platformAdminProfile.role
    : undefined;

  if (!role) {
    throw new AppDomainError(
      'PERMISSION_DENIED',
      'Your account is not authorized to access the StickSmart Platform Super Admin Console.'
    );
  }

  return {
    uid: fbUser.uid,
    email,
    displayName: fbUser.displayName || state.platformAdminProfile?.displayName || 'StickSmart Admin',
    role,
  };
}

function assertClientAdminPermission(permission: PlatformAdminPermission) {
  const actor = getCurrentAdminIdentity();
  if (!hasPlatformPermission(actor.role, permission)) {
    throw new AppDomainError(
      'PERMISSION_DENIED',
      `Your role (${actor.role}) does not allow "${permission}".`
    );
  }
  return actor;
}

async function fetchAdminApi<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const token = await getAuthIdToken();
  if (!token) {
    throw new AppDomainError('UNAUTHENTICATED', 'Authentication session expired.');
  }
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok || !json?.ok || json.data === undefined) {
    throw new AppDomainError(
      (json?.error?.code as AppDomainError['code']) || 'INTERNAL_ERROR',
      json?.error?.message || `Platform request failed (${res.status}).`
    );
  }
  return json.data;
}

async function appendPlatformAuditLog(entry: {
  actorUid: string;
  actorEmail: string;
  actorRole: PlatformAdminRole;
  action: string;
  targetType: PlatformAuditLogDoc['targetType'];
  targetId: string;
  merchantId?: string;
  reason?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}): Promise<void> {
  const logId = createReferenceId('palog');
  await setDoc(doc(db, 'platform_audit_logs', logId), {
    logId,
    actorUid: entry.actorUid,
    actorEmail: entry.actorEmail,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    ...(entry.merchantId ? { merchantId: entry.merchantId } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...(entry.before ? { before: entry.before } : {}),
    ...(entry.after ? { after: entry.after } : {}),
    source: 'admin_console',
    createdAt: serverTimestamp(),
  });
}

async function createBillingNotificationDoc(entry: {
  merchantId: string;
  type: BillingNotificationDoc['type'];
  title: string;
  message: string;
  dedupeKey: string;
  deliveryStatus?: BillingNotificationDoc['deliveryStatus'];
}): Promise<void> {
  const notifId = createReferenceId('bnot');
  await setDoc(doc(db, 'billing_notifications', notifId), {
    notifId,
    merchantId: entry.merchantId,
    type: entry.type,
    channel: 'in_app',
    title: entry.title,
    message: entry.message,
    deliveryStatus: entry.deliveryStatus ?? 'sent',
    dedupeKey: entry.dedupeKey,
    createdAt: serverTimestamp(),
  });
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

function isoToTimestampOrNull(iso: string | undefined): Timestamp | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return undefined;
  return Timestamp.fromMillis(ms);
}

export const superAdminService = {
  async ensureBootstrapRecordsSeeded(): Promise<void> {
    const actor = getCurrentAdminIdentity();

    if (isBootstrapSuperAdminEmail(actor.email)) {
      const adminRef = doc(db, 'platform_admins', actor.uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: actor.uid,
          email: actor.email,
          displayName: actor.displayName || 'StickSmart Super Admin',
          role: 'platform_super_admin',
          status: 'active',
          isBootstrapOwner: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: actor.uid,
        });
      }
    }

    if (hasPlatformPermission(actor.role, 'plans.manage')) {
      const plansSnap = await getDocs(collection(db, 'plans'));
      if (plansSnap.empty) {
        for (const plan of DEFAULT_PLANS) {
          await setDoc(doc(db, 'plans', plan.planId), {
            ...plan,
            effectiveAt: Timestamp.fromMillis(Date.parse(plan.effectiveAt) || Date.now()),
            updatedAt: serverTimestamp(),
            updatedByUid: actor.uid,
          });
        }
      }
    }

    if (hasPlatformPermission(actor.role, 'settings.manage')) {
      const settingsRef = doc(db, 'platform_settings', 'global');
      const settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        await setDoc(settingsRef, {
          ...DEFAULT_PLATFORM_SETTINGS,
          updatedAt: serverTimestamp(),
          updatedByUid: actor.uid,
        });
      }
    }
  },

  async loadPlatformSnapshot(): Promise<PlatformSnapshot> {
    const actor = assertClientAdminPermission('overview.view');
    await this.ensureBootstrapRecordsSeeded();

    const [
      usersSnap,
      analyticsDailySnap,
      clickTargetsSnap,
      merchantsSnap,
      membershipsSnap,
      subsSnap,
      plansSnap,
      settingsSnap,
      adminsSnap,
      txsSnap,
      webhooksSnap,
      invoicesSnap,
      notifsSnap,
      auditSnap,
      backendLedger,
    ] = await Promise.all([
      getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc'))).catch(() => null),
      getDocs(query(collection(db, 'site_analytics_daily'), orderBy('dateKey', 'desc'))).catch(
        () => null
      ),
      getDocs(collection(db, 'site_click_targets')).catch(() => null),
      getDocs(query(collection(db, 'merchants'), orderBy('createdAt', 'desc'))),
      getDocs(collection(db, 'memberships')),
      getDocs(collection(db, 'merchant_subscriptions')),
      getDocs(query(collection(db, 'plans'), orderBy('sortOrder', 'asc'))),
      getDoc(doc(db, 'platform_settings', 'global')),
      getDocs(collection(db, 'platform_admins')),
      hasPlatformPermission(actor.role, 'payments.view')
        ? getDocs(query(collection(db, 'payment_transactions'), orderBy('createdAt', 'desc')))
        : Promise.resolve(null),
      hasPlatformPermission(actor.role, 'payments.view')
        ? getDocs(query(collection(db, 'webhook_events'), orderBy('receivedAt', 'desc')))
        : Promise.resolve(null),
      hasPlatformPermission(actor.role, 'payments.view')
        ? getDocs(query(collection(db, 'subscription_invoices'), orderBy('issuedAt', 'desc')))
        : Promise.resolve(null),
      getDocs(query(collection(db, 'billing_notifications'), orderBy('createdAt', 'desc'))),
      hasPlatformPermission(actor.role, 'audit.view')
        ? getDocs(query(collection(db, 'platform_audit_logs'), orderBy('createdAt', 'desc')))
        : Promise.resolve(null),
      fetchAdminApi<{
        serverTimeIso: string;
        paystack: { configured: boolean; mode: 'test' | 'live'; webhookSecretConfigured?: boolean };
        plans: PlanDoc[];
        platformSettings: PlatformSettingDoc;
        admins: PlatformAdminDoc[];
        subscriptions: MerchantSubscriptionDoc[];
        transactions: PaymentTransactionDoc[];
        webhookEvents: WebhookEventDoc[];
        invoices: SubscriptionInvoiceDoc[];
        auditLogs: PlatformAuditLogDoc[];
      }>('/api/v1/admin/ledger').catch(() => null),
    ]);

    const registeredUsers: UserProfileDoc[] = (usersSnap?.docs ?? []).map((d) => {
      const raw = d.data() as Record<string, unknown>;
      const onboardingRaw = (raw.onboarding as Record<string, unknown> | undefined) ?? {};
      return {
        ...(raw as unknown as UserProfileDoc),
        createdAt: tsToIso(raw.createdAt),
        updatedAt: tsToIso(raw.updatedAt),
        ...(raw.lastLoginAt ? { lastLoginAt: tsToIso(raw.lastLoginAt) } : {}),
        onboarding: {
          state: (onboardingRaw.state as UserProfileDoc['onboarding']['state']) ?? 'not_started',
          ...(onboardingRaw.merchantId
            ? { merchantId: String(onboardingRaw.merchantId) }
            : {}),
          updatedAt: tsToIso(onboardingRaw.updatedAt),
        },
      };
    });

    const dailyDocs: SiteAnalyticsDailyDoc[] = (analyticsDailySnap?.docs ?? []).map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        dateKey: String(raw.dateKey || d.id),
        visits: Number(raw.visits) || 0,
        sessions: Number(raw.sessions) || 0,
        newVisitors: Number(raw.newVisitors) || 0,
        clicks: Number(raw.clicks) || 0,
        updatedAt: tsToIso(raw.updatedAt),
      };
    });

    const targetDocs: SiteClickTargetDoc[] = (clickTargetsSnap?.docs ?? []).map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        targetId: String(raw.targetId || d.id),
        routeKey: String(raw.routeKey || '/'),
        label: String(raw.label || 'Interactive control'),
        kind: raw.kind === 'click' ? 'click' : 'route',
        visits: Number(raw.visits) || 0,
        clicks: Number(raw.clicks) || 0,
        lastSeenAt: tsToIso(raw.lastSeenAt),
      };
    });

    const siteAnalytics = summarizeSiteAnalytics(dailyDocs, targetDocs);

    const merchants: MerchantDoc[] = merchantsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as MerchantDoc),
        createdAt: tsToIso(raw.createdAt),
        updatedAt: tsToIso(raw.updatedAt),
      };
    });

    // Fetch each merchant's stores cleanly via permitted merchant-scoped subcollection read
    const storesEntries = await Promise.all(
      merchants.map(async (m) => {
        try {
          const stSnap = await getDocs(
            query(
              collection(db, `merchants/${m.merchantId}/stores`),
              where('merchantId', '==', m.merchantId)
            )
          );
          const list: StoreDoc[] = stSnap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              ...(raw as unknown as StoreDoc),
              createdAt: tsToIso(raw.createdAt),
              updatedAt: tsToIso(raw.updatedAt),
            };
          });
          return [m.merchantId, list] as const;
        } catch {
          return [m.merchantId, [] as StoreDoc[]] as const;
        }
      })
    );
    const storesByMerchant: Record<string, StoreDoc[]> = Object.fromEntries(storesEntries);

    const memberships: MembershipDoc[] = membershipsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as MembershipDoc),
        createdAt: tsToIso(raw.createdAt),
        updatedAt: tsToIso(raw.updatedAt),
        ...(raw.joinedAt ? { joinedAt: tsToIso(raw.joinedAt) } : {}),
      };
    });

    const plans: PlanDoc[] = plansSnap.empty
      ? DEFAULT_PLANS
      : plansSnap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              ...(raw as unknown as PlanDoc),
              effectiveAt: tsToIso(raw.effectiveAt),
              updatedAt: tsToIso(raw.updatedAt),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder);

    const platformSettings: PlatformSettingDoc = settingsSnap.exists()
      ? {
          ...DEFAULT_PLATFORM_SETTINGS,
          ...(settingsSnap.data() as unknown as PlatformSettingDoc),
          updatedAt: tsToIso(settingsSnap.data().updatedAt),
        }
      : DEFAULT_PLATFORM_SETTINGS;

    const admins: PlatformAdminDoc[] = adminsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as PlatformAdminDoc),
        createdAt: tsToIso(raw.createdAt),
        updatedAt: tsToIso(raw.updatedAt),
      };
    });

    // Keep server billing ledger in sync with canonical Firestore config/allowlist
    if (hasPlatformPermission(actor.role, 'plans.manage') && plans.length > 0) {
      void fetchAdminApi('/api/v1/admin/plans/sync', { method: 'POST', body: { plans } }).catch(
        () => {}
      );
    }
    if (hasPlatformPermission(actor.role, 'settings.manage')) {
      void fetchAdminApi('/api/v1/admin/settings/sync', {
        method: 'POST',
        body: {
          trialDays: platformSettings.trialDays,
          gracePeriodDays: platformSettings.gracePeriodDays,
          requireCardForTrial: platformSettings.requireCardForTrial,
          paystackTestModeOnly: platformSettings.paystackTestModeOnly,
          usdInternationalPaymentsEnabled: platformSettings.usdInternationalPaymentsEnabled,
          supportEmail: platformSettings.supportEmail,
          supportPhone: platformSettings.supportPhone,
          supportHours: platformSettings.supportHours,
          refundPolicySummary: platformSettings.refundPolicySummary,
          cancellationPolicySummary: platformSettings.cancellationPolicySummary,
          notificationTriggers: platformSettings.notificationTriggers,
        },
      }).catch(() => {});
    }
    if (hasPlatformPermission(actor.role, 'admins.manage') && admins.length > 0) {
      const syncAdmins = admins.map((a) => ({
        uid: a.uid,
        email: a.email,
        displayName: a.displayName,
        role: a.role,
        status: a.status,
      }));
      void fetchAdminApi('/api/v1/admin/admins/sync', {
        method: 'POST',
        body: { admins: syncAdmins },
      }).catch(() => {});
    }

    // Merge Firestore subscriptions + Paystack backend ledger (mirroring settled backend updates if newer)
    const subMap = new Map<string, MerchantSubscriptionDoc>();
    for (const d of subsSnap.docs) {
      const mapped = mapFirestoreSubscription(d.data() as Record<string, unknown>);
      subMap.set(mapped.merchantId, mapped);
    }
    if (backendLedger?.subscriptions && hasPlatformPermission(actor.role, 'subscriptions.manage')) {
      for (const srvSub of backendLedger.subscriptions) {
        const fsSub = subMap.get(srvSub.merchantId);
        const srvUpdated = Date.parse(srvSub.updatedAt || '');
        const fsUpdated = fsSub ? Date.parse(fsSub.updatedAt || '') : 0;
        if (!fsSub || (!Number.isNaN(srvUpdated) && srvUpdated > fsUpdated && fsSub.state !== 'suspended')) {
          subMap.set(srvSub.merchantId, srvSub);
          // Mirror Paystack-activated/updated subscription state into Firestore when admin views
          const periodStart = isoToTimestampOrNull(srvSub.currentPeriodStart);
          const periodEnd = isoToTimestampOrNull(srvSub.currentPeriodEnd);
          const graceStart = isoToTimestampOrNull(srvSub.graceStartedAt);
          const graceEnd = isoToTimestampOrNull(srvSub.graceEndsAt);
          const lastVerified = isoToTimestampOrNull(srvSub.lastVerifiedAt);
          void setDoc(
            doc(db, 'merchant_subscriptions', srvSub.merchantId),
            {
              ...srvSub,
              ...(periodStart ? { currentPeriodStart: periodStart } : {}),
              ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
              ...(graceStart ? { graceStartedAt: graceStart } : {}),
              ...(graceEnd ? { graceEndsAt: graceEnd } : {}),
              ...(lastVerified ? { lastVerifiedAt: lastVerified } : {}),
              createdAt: fsSub ? isoToTimestampOrNull(fsSub.createdAt) ?? serverTimestamp() : serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedByUid: actor.uid,
            },
            { merge: true }
          ).catch(() => {});
        }
      }
    }

    // Merge Transactions
    const txMap = new Map<string, PaymentTransactionDoc>();
    if (txsSnap) {
      for (const d of txsSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        txMap.set(String(raw.reference || d.id), {
          ...(raw as unknown as PaymentTransactionDoc),
          createdAt: tsToIso(raw.createdAt),
          updatedAt: tsToIso(raw.updatedAt),
          ...(raw.verifiedAt ? { verifiedAt: tsToIso(raw.verifiedAt) } : {}),
          ...(raw.refundedAt ? { refundedAt: tsToIso(raw.refundedAt) } : {}),
        });
      }
    }
    if (backendLedger?.transactions) {
      for (const srvTx of backendLedger.transactions) {
        const cur = txMap.get(srvTx.reference);
        if (!cur || cur.updatedAt < srvTx.updatedAt || (cur.status === 'pending' && srvTx.status !== 'pending')) {
          txMap.set(srvTx.reference, srvTx);
          if (hasPlatformPermission(actor.role, 'subscriptions.manage')) {
            void setDoc(
              doc(db, 'payment_transactions', srvTx.txId),
              {
                ...srvTx,
                createdAt: isoToTimestampOrNull(srvTx.createdAt) ?? serverTimestamp(),
                updatedAt: serverTimestamp(),
                ...(srvTx.verifiedAt ? { verifiedAt: isoToTimestampOrNull(srvTx.verifiedAt) } : {}),
                ...(srvTx.refundedAt ? { refundedAt: isoToTimestampOrNull(srvTx.refundedAt) } : {}),
              },
              { merge: true }
            ).catch(() => {});
          }
        }
      }
    }

    // Merge Webhook events
    const evtMap = new Map<string, WebhookEventDoc>();
    if (webhooksSnap) {
      for (const d of webhooksSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        evtMap.set(String(raw.eventId || d.id), {
          ...(raw as unknown as WebhookEventDoc),
          receivedAt: tsToIso(raw.receivedAt),
          ...(raw.processedAt ? { processedAt: tsToIso(raw.processedAt) } : {}),
        });
      }
    }
    if (backendLedger?.webhookEvents) {
      for (const evt of backendLedger.webhookEvents) {
        if (!evtMap.has(evt.eventId)) {
          evtMap.set(evt.eventId, evt);
          if (hasPlatformPermission(actor.role, 'plans.manage')) {
            void setDoc(doc(db, 'webhook_events', evt.eventId), evt, { merge: true }).catch(
              () => {}
            );
          }
        }
      }
    }

    // Merge Invoices
    const invMap = new Map<string, SubscriptionInvoiceDoc>();
    if (invoicesSnap) {
      for (const d of invoicesSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        invMap.set(String(raw.invoiceId || d.id), {
          ...(raw as unknown as SubscriptionInvoiceDoc),
          periodStart: tsToIso(raw.periodStart),
          periodEnd: tsToIso(raw.periodEnd),
          issuedAt: tsToIso(raw.issuedAt),
        });
      }
    }
    if (backendLedger?.invoices) {
      for (const inv of backendLedger.invoices) {
        const existingInv = invMap.get(inv.invoiceId);
        if (!existingInv || existingInv.status !== inv.status) {
          invMap.set(inv.invoiceId, inv);
          if (hasPlatformPermission(actor.role, 'subscriptions.manage')) {
            void setDoc(doc(db, 'subscription_invoices', inv.invoiceId), inv, {
              merge: true,
            }).catch(() => {});
          }
        }
      }
    }

    const billingNotifications: BillingNotificationDoc[] = notifsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as BillingNotificationDoc),
        createdAt: tsToIso(raw.createdAt),
      };
    });

    const auditMap = new Map<string, PlatformAuditLogDoc>();
    if (auditSnap) {
      for (const d of auditSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const log = {
          ...(raw as unknown as PlatformAuditLogDoc),
          createdAt: tsToIso(raw.createdAt),
        };
        auditMap.set(log.logId, log);
      }
    }
    if (backendLedger?.auditLogs) {
      for (const log of backendLedger.auditLogs) {
        if (!auditMap.has(log.logId)) auditMap.set(log.logId, log);
      }
    }

    setStoreState((prev) => ({
      ...prev,
      plans,
      platformSettings,
    }));

    return {
      serverTimeIso: backendLedger?.serverTimeIso ?? new Date().toISOString(),
      paystackStatus: backendLedger?.paystack ?? { configured: false, mode: 'test' },
      registeredUsers,
      siteAnalytics,
      merchants,
      storesByMerchant,
      memberships,
      subscriptions: Array.from(subMap.values()),
      plans,
      platformSettings,
      admins,
      transactions: Array.from(txMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
      webhookEvents: Array.from(evtMap.values()).sort((a, b) =>
        b.receivedAt.localeCompare(a.receivedAt)
      ),
      invoices: Array.from(invMap.values()).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
      billingNotifications,
      auditLogs: Array.from(auditMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
    };
  },

  async setMerchantAccountStatus(input: {
    merchantId: string;
    action: 'suspend' | 'reactivate';
    reason: string;
  }): Promise<void> {
    const actor = assertClientAdminPermission('merchants.suspend');
    const validated = parseStrictInput(AdminMerchantStatusSchema, input);

    try {
      const merchantRef = doc(db, 'merchants', validated.merchantId);
      const subRef = doc(db, 'merchant_subscriptions', validated.merchantId);
      const [mSnap, sSnap] = await Promise.all([getDoc(merchantRef), getDoc(subRef)]);
      if (!mSnap.exists()) {
        throw new AppDomainError('NOT_FOUND', 'Merchant workspace was not found.');
      }

      const prevMerchantStatus = String(mSnap.data().status || 'active');
      const prevSub = sSnap.exists()
        ? mapFirestoreSubscription(sSnap.data() as Record<string, unknown>)
        : null;

      if (validated.action === 'suspend') {
        await updateDoc(merchantRef, {
          status: 'suspended',
          updatedAt: serverTimestamp(),
        });
        if (sSnap.exists()) {
          await updateDoc(subRef, {
            state: 'suspended',
            suspendedAt: serverTimestamp(),
            suspensionReason: validated.reason,
            updatedAt: serverTimestamp(),
            updatedByUid: actor.uid,
          });
        }
        await createBillingNotificationDoc({
          merchantId: validated.merchantId,
          type: 'admin_override',
          title: 'Account suspended (read-only mode)',
          message: `Account suspended by StickSmart Support: ${validated.reason}. Existing records remain readable and exportable.`,
          dedupeKey: `suspend_${validated.merchantId}_${Date.now()}`,
        });
      } else {
        // Reactivate to active period if paid period valid, or trialing if trial valid, else expired
        const nowMs = Date.now();
        let restoredState: MerchantSubscriptionDoc['state'] = 'expired';
        if (
          prevSub?.currentPeriodEnd &&
          Date.parse(prevSub.currentPeriodEnd) > nowMs &&
          prevSub.provider !== 'none'
        ) {
          restoredState = 'active';
        } else if (prevSub?.trialExpiresAt && Date.parse(prevSub.trialExpiresAt) > nowMs) {
          restoredState = 'trialing';
        }

        await updateDoc(merchantRef, {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        if (sSnap.exists()) {
          await updateDoc(subRef, {
            state: restoredState,
            suspensionReason: validated.reason,
            updatedAt: serverTimestamp(),
            updatedByUid: actor.uid,
          });
        }
        await createBillingNotificationDoc({
          merchantId: validated.merchantId,
          type: 'admin_override',
          title: 'Account reactivated',
          message: `Your StickSmart business account was reactivated (${restoredState}): ${validated.reason}`,
          dedupeKey: `reactivate_${validated.merchantId}_${Date.now()}`,
        });
      }

      const refreshedSubSnap = await getDoc(subRef);
      if (refreshedSubSnap.exists()) {
        await fetchAdminApi('/api/v1/admin/subscriptions/sync', {
          method: 'POST',
          body: {
            subscription: mapFirestoreSubscription(
              refreshedSubSnap.data() as Record<string, unknown>
            ),
          },
        }).catch(() => {});
      }

      await appendPlatformAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action:
          validated.action === 'suspend' ? 'merchant.suspended' : 'merchant.reactivated',
        targetType: 'merchant',
        targetId: validated.merchantId,
        merchantId: validated.merchantId,
        reason: validated.reason,
        before: { merchantStatus: prevMerchantStatus, subscriptionState: prevSub?.state },
        after: {
          merchantStatus: validated.action === 'suspend' ? 'suspended' : 'active',
        },
      });
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.UPDATE, `merchants/${validated.merchantId}`, auth);
    }
  },

  async deleteRegisteredUser(input: {
    uid: string;
    reason?: string;
    deleteWorkspace?: boolean;
  }): Promise<{ deletedMerchantIds: string[]; deletedMembershipCount: number }> {
    const actor = assertClientAdminPermission('merchants.suspend');
    if (actor.role !== 'platform_super_admin') {
      throw new AppDomainError(
        'FORBIDDEN',
        'Only Platform Super Admins can permanently delete user accounts.'
      );
    }
    const targetUid = String(input.uid || '').trim();
    if (!targetUid) {
      throw new AppDomainError('VALIDATION_ERROR', 'User ID is required.');
    }
    if (targetUid === actor.uid) {
      throw new AppDomainError('VALIDATION_ERROR', 'You cannot delete your own active admin account.');
    }

    const reasonText = (input.reason || '').trim() || 'Removed test account';
    const userRef = doc(db, 'users', targetUid);

    try {
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists()
        ? (userSnap.data() as Record<string, unknown>)
        : undefined;
      const targetEmail = normalizeEmail(String(userData?.email ?? ''));
      const targetVerified = Boolean(userData?.emailVerified);
      const isProtectedAdmin =
        targetEmail === 'officialdylalux@gmail.com' ||
        (targetEmail === 'sticksmartix@gmail.com' && targetVerified);
      if (isProtectedAdmin) {
        throw new AppDomainError(
          'FORBIDDEN',
          `Protected Super Admin account (${targetEmail}) cannot be deleted.`
        );
      }

      // Remove user's memberships
      const memSnap = await getDocs(
        query(collection(db, 'memberships'), where('uid', '==', targetUid))
      );
      let deletedMembershipCount = 0;
      for (const memDoc of memSnap.docs) {
        await deleteDoc(memDoc.ref);
        deletedMembershipCount += 1;
      }

      // Optionally remove any shop workspaces owned solely by this user
      const deletedMerchantIds: string[] = [];
      if (input.deleteWorkspace !== false) {
        const ownedSnap = await getDocs(
          query(collection(db, 'merchants'), where('ownerUid', '==', targetUid))
        );
        for (const mDoc of ownedSnap.docs) {
          const mId = mDoc.id;
          // Check if any OTHER active members remain on this merchant
          const otherMemSnap = await getDocs(
            query(collection(db, 'memberships'), where('merchantId', '==', mId))
          );
          const hasOtherMember = otherMemSnap.docs.some((d) => {
            const data = d.data() as Record<string, unknown>;
            return data.uid !== targetUid && data.status === 'active';
          });
          if (hasOtherMember) {
            continue;
          }

          // Delete primary/child store docs (best effort)
          const storesSnap = await getDocs(collection(db, 'merchants', mId, 'stores')).catch(
            () => null
          );
          if (storesSnap) {
            for (const stDoc of storesSnap.docs) {
              await deleteDoc(stDoc.ref).catch(() => {});
            }
          }

          // Delete subscription doc & merchant doc
          await deleteDoc(doc(db, 'merchant_subscriptions', mId)).catch(() => {});
          await deleteDoc(mDoc.ref);
          deletedMerchantIds.push(mId);
        }
      }

      // Remove any public feedback written by this test user (best effort)
      await deleteDoc(doc(db, 'public_feedback', targetUid)).catch(() => {});

      // Finally delete the user profile document
      if (userSnap.exists()) {
        await deleteDoc(userRef);
      }

      await appendPlatformAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'user.deleted',
        targetType: 'merchant',
        targetId: targetUid,
        reason: reasonText,
        before: {
          email: targetEmail || undefined,
          displayName: userData?.displayName ? String(userData.displayName) : undefined,
          deletedMerchantIds,
          deletedMembershipCount,
        },
        after: { deleted: true },
      });

      return { deletedMerchantIds, deletedMembershipCount };
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.DELETE, `users/${targetUid}`, auth);
    }
  },

  async deleteMerchantWorkspace(input: {
    merchantId: string;
    reason?: string;
  }): Promise<{ deletedMembershipCount: number }> {
    const actor = assertClientAdminPermission('merchants.suspend');
    if (actor.role !== 'platform_super_admin') {
      throw new AppDomainError(
        'FORBIDDEN',
        'Only Platform Super Admins can permanently delete workspaces.'
      );
    }
    const merchantId = String(input.merchantId || '').trim();
    if (!merchantId) {
      throw new AppDomainError('VALIDATION_ERROR', 'Merchant ID is required.');
    }
    const reasonText = (input.reason || '').trim() || 'Removed test workspace';

    try {
      const mRef = doc(db, 'merchants', merchantId);
      const mSnap = await getDoc(mRef);
      if (!mSnap.exists()) {
        throw new AppDomainError('NOT_FOUND', 'Workspace was not found.');
      }
      const mData = mSnap.data() as Record<string, unknown>;
      const ownerUid = String(mData.ownerUid || '');
      if (ownerUid) {
        const ownerSnap = await getDoc(doc(db, 'users', ownerUid)).catch(() => null);
        const ownerEmail = ownerSnap?.exists()
          ? normalizeEmail(String(ownerSnap.data()?.email ?? ''))
          : '';
        const ownerVerified = Boolean(ownerSnap?.exists() && ownerSnap.data()?.emailVerified);
        const isProtectedOwner =
          ownerEmail === 'officialdylalux@gmail.com' ||
          (ownerEmail === 'sticksmartix@gmail.com' && ownerVerified);
        if (isProtectedOwner) {
          throw new AppDomainError(
            'FORBIDDEN',
            `Workspace owned by protected Super Admin (${ownerEmail}) cannot be deleted here.`
          );
        }
      }

      const memSnap = await getDocs(
        query(collection(db, 'memberships'), where('merchantId', '==', merchantId))
      );
      let deletedMembershipCount = 0;
      for (const memDoc of memSnap.docs) {
        if (memDoc.data()?.uid === actor.uid) {
          throw new AppDomainError(
            'FORBIDDEN',
            'You cannot delete a workspace that you are currently a member of.'
          );
        }
        await deleteDoc(memDoc.ref);
        deletedMembershipCount += 1;
      }

      const storesSnap = await getDocs(collection(db, 'merchants', merchantId, 'stores')).catch(
        () => null
      );
      if (storesSnap) {
        for (const stDoc of storesSnap.docs) {
          await deleteDoc(stDoc.ref).catch(() => {});
        }
      }

      await deleteDoc(doc(db, 'merchant_subscriptions', merchantId)).catch(() => {});
      await deleteDoc(mRef);

      if (ownerUid) {
        const ownerRef = doc(db, 'users', ownerUid);
        const ownerSnapAfter = await getDoc(ownerRef).catch(() => null);
        if (ownerSnapAfter?.exists()) {
          const ownerData = ownerSnapAfter.data() as Record<string, unknown>;
          const resetFields: Record<string, unknown> = {};
          if (ownerData.activeMerchantId === merchantId) {
            resetFields.activeMerchantId = null;
          }
          if (ownerData.trialUsedMerchantId === merchantId) {
            resetFields.trialUsedMerchantId = null;
          }
          if (Object.keys(resetFields).length > 0) {
            resetFields.updatedAt = serverTimestamp();
            await updateDoc(ownerRef, resetFields).catch(() => {});
          }
        }
      }

      await appendPlatformAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'merchant.deleted',
        targetType: 'merchant',
        targetId: merchantId,
        merchantId,
        reason: reasonText,
        before: {
          businessName: mData.businessName ? String(mData.businessName) : undefined,
          ownerUid,
          deletedMembershipCount,
        },
        after: { deleted: true },
      });

      return { deletedMembershipCount };
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.DELETE, `merchants/${merchantId}`, auth);
    }
  },

  async adjustMerchantTrial(input: {
    merchantId: string;
    action: 'extend' | 'shorten' | 'end_now';
    daysDelta?: number;
    reason: string;
  }): Promise<void> {
    const actor = assertClientAdminPermission('trials.manage');
    const validated = parseStrictInput(AdminTrialAdjustSchema, input);
    const subRef = doc(db, 'merchant_subscriptions', validated.merchantId);

    try {
      const snap = await getDoc(subRef);
      if (!snap.exists()) {
        throw new AppDomainError(
          'NOT_FOUND',
          'No subscription record found for this merchant.'
        );
      }
      const prev = mapFirestoreSubscription(snap.data() as Record<string, unknown>);
      const nowMs = Date.now();
      const baseExpiryMs = prev.trialExpiresAt ? Date.parse(prev.trialExpiresAt) : nowMs;
      const daysDelta = validated.daysDelta ?? 7;

      let nextExpiresMs = nowMs;
      let nextState: MerchantSubscriptionDoc['state'] = 'trialing';
      let deltaRecorded = prev.trialExtendedByDays ?? 0;

      if (validated.action === 'extend') {
        nextExpiresMs = Math.max(nowMs, baseExpiryMs) + daysDelta * 86400000;
        nextState = 'trialing';
        deltaRecorded += daysDelta;
      } else if (validated.action === 'shorten') {
        nextExpiresMs = Math.max(nowMs + 60000, baseExpiryMs - daysDelta * 86400000);
        nextState = 'trialing';
        deltaRecorded -= daysDelta;
      } else {
        nextExpiresMs = nowMs;
        nextState = 'expired';
      }

      await updateDoc(subRef, {
        state: nextState,
        trialStartedAt: prev.trialStartedAt
          ? Timestamp.fromMillis(Date.parse(prev.trialStartedAt) || nowMs)
          : serverTimestamp(),
        trialExpiresAt: Timestamp.fromMillis(nextExpiresMs),
        trialExtendedByDays: deltaRecorded,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      });

      const refreshed = await getDoc(subRef);
      if (refreshed.exists()) {
        await fetchAdminApi('/api/v1/admin/subscriptions/sync', {
          method: 'POST',
          body: { subscription: mapFirestoreSubscription(refreshed.data() as Record<string, unknown>) },
        }).catch(() => {});
      }

      await createBillingNotificationDoc({
        merchantId: validated.merchantId,
        type: 'admin_override',
        title:
          validated.action === 'end_now'
            ? 'Free trial ended'
            : validated.action === 'extend'
            ? `Free trial extended (+${daysDelta} days)`
            : `Free trial shortened (-${daysDelta} days)`,
        message: `${validated.reason}${
          nextState === 'trialing'
            ? ` New trial expiry: ${new Date(nextExpiresMs).toISOString().slice(0, 10)}.`
            : ''
        }`,
        dedupeKey: `trial_${validated.action}_${validated.merchantId}_${nowMs}`,
      });

      await appendPlatformAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: `trial.${validated.action}`,
        targetType: 'subscription',
        targetId: validated.merchantId,
        merchantId: validated.merchantId,
        reason: validated.reason,
        before: { state: prev.state, trialExpiresAt: prev.trialExpiresAt ?? null },
        after: { state: nextState, trialExpiresAt: new Date(nextExpiresMs).toISOString() },
      });
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `merchant_subscriptions/${validated.merchantId}`,
        auth
      );
    }
  },

  async saveSupportNote(merchantId: string, note: string): Promise<void> {
    const actor = assertClientAdminPermission('trials.manage');
    const cleaned = note.trim().slice(0, 500);
    await updateDoc(doc(db, 'merchant_subscriptions', merchantId), {
      supportNotes: cleaned,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
    });
    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'merchant.support_note_updated',
      targetType: 'merchant',
      targetId: merchantId,
      merchantId,
      reason: cleaned || 'Support note cleared',
    });
  },

  async upsertPlan(input: {
    planId: string;
    name: string;
    description: string;
    ngnMonthlyMinor: number;
    ngnAnnualMinor: number;
    usdMonthlyMinor: number;
    usdAnnualMinor: number;
    limits: {
      maxStores: number;
      maxStaff: number;
      maxProducts: number;
      aiScansPerMonth: number;
    };
    features: {
      reportsExport: boolean;
      aiAssistant: boolean;
      multiStore: boolean;
      auditHistory: boolean;
    };
    sortOrder: number;
    status: 'draft' | 'active' | 'archived';
    reason: string;
  }): Promise<PlanDoc[]> {
    const actor = assertClientAdminPermission('plans.manage');
    const reason = input.reason.trim();
    if (reason.length < 4) {
      throw new AppDomainError('VALIDATION_ERROR', 'Provide a reason for package changes.');
    }

    const { reason: _ignored, ...planRaw } = input;
    const validated = parseStrictInput(PlanUpsertInputSchema, planRaw);
    const planRef = doc(db, 'plans', validated.planId);

    const existingSnap = await getDoc(planRef);
    const existingRaw = existingSnap.exists() ? (existingSnap.data() as Partial<PlanDoc>) : null;
    const nextVersion = existingRaw?.version ? Number(existingRaw.version) + 1 : 1;

    await setDoc(planRef, {
      ...validated,
      version: nextVersion,
      effectiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
    });

    const allPlansSnap = await getDocs(query(collection(db, 'plans'), orderBy('sortOrder', 'asc')));
    const plansList: PlanDoc[] = allPlansSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as PlanDoc),
        effectiveAt: tsToIso(raw.effectiveAt),
        updatedAt: tsToIso(raw.updatedAt),
      };
    });

    await fetchAdminApi('/api/v1/admin/plans/sync', {
      method: 'POST',
      body: { plans: plansList },
    });

    setStoreState((prev) => ({
      ...prev,
      plans: plansList,
    }));

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: existingSnap.exists() ? 'plan.updated' : 'plan.created',
      targetType: 'plan',
      targetId: validated.planId,
      reason,
      before: existingRaw
        ? {
            version: existingRaw.version,
            ngnMonthlyMinor: existingRaw.ngnMonthlyMinor,
            usdMonthlyMinor: existingRaw.usdMonthlyMinor,
            status: existingRaw.status,
          }
        : undefined,
      after: {
        version: nextVersion,
        ngnMonthlyMinor: validated.ngnMonthlyMinor,
        usdMonthlyMinor: validated.usdMonthlyMinor,
        status: validated.status,
      },
    });

    return plansList;
  },

  async reorderPlans(orderedIds: string[], reason = 'Reordered package display order'): Promise<PlanDoc[]> {
    const actor = assertClientAdminPermission('plans.manage');
    const plansSnap = await getDocs(collection(db, 'plans'));
    const byId = new Map<string, PlanDoc>();
    for (const d of plansSnap.docs) {
      const raw = d.data() as Record<string, unknown>;
      byId.set(d.id, {
        ...(raw as unknown as PlanDoc),
        effectiveAt: tsToIso(raw.effectiveAt),
        updatedAt: tsToIso(raw.updatedAt),
      });
    }

    for (let i = 0; i < orderedIds.length; i++) {
      const plan = byId.get(orderedIds[i]);
      if (!plan) continue;
      await updateDoc(doc(db, 'plans', plan.planId), {
        sortOrder: i + 1,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      });
    }

    const refreshedSnap = await getDocs(query(collection(db, 'plans'), orderBy('sortOrder', 'asc')));
    const refreshed: PlanDoc[] = refreshedSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        ...(raw as unknown as PlanDoc),
        effectiveAt: tsToIso(raw.effectiveAt),
        updatedAt: tsToIso(raw.updatedAt),
      };
    });

    await fetchAdminApi('/api/v1/admin/plans/sync', {
      method: 'POST',
      body: { plans: refreshed },
    });

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'plan.reordered',
      targetType: 'plan',
      targetId: 'catalogue',
      reason,
      after: { order: orderedIds },
    });

    setStoreState((prev) => ({ ...prev, plans: refreshed }));
    return refreshed;
  },

  async overrideMerchantSubscription(input: {
    merchantId: string;
    planId: string;
    interval: BillingInterval;
    durationDays: number;
    comped: boolean;
    discountNote?: string;
    reason: string;
    preferredCurrency?: BillingCurrency;
  }): Promise<void> {
    const actor = assertClientAdminPermission('subscriptions.manage');
    const { preferredCurrency, ...overrideRaw } = input;
    const validated = parseStrictInput(AdminSubscriptionOverrideSchema, overrideRaw);

    const planSnap = await getDoc(doc(db, 'plans', validated.planId));
    const plan = planSnap.exists()
      ? (planSnap.data() as PlanDoc)
      : DEFAULT_PLANS.find((p) => p.planId === validated.planId);
    if (!plan) {
      throw new AppDomainError('NOT_FOUND', 'Target subscription package does not exist.');
    }

    const subRef = doc(db, 'merchant_subscriptions', validated.merchantId);
    const prevSnap = await getDoc(subRef);
    const prev = prevSnap.exists()
      ? mapFirestoreSubscription(prevSnap.data() as Record<string, unknown>)
      : null;

    const nowMs = Date.now();
    const endMs = nowMs + validated.durationDays * 86400000;
    const usageMonth = getCurrentUsageMonth(nowMs);

    await setDoc(
      subRef,
      {
        merchantId: validated.merchantId,
        planId: plan.planId,
        planVersion: plan.version ?? 1,
        planNameSnapshot: plan.name,
        state: 'active',
        preferredCurrency: preferredCurrency ?? prev?.preferredCurrency ?? 'NGN',
        preferredInterval: validated.interval,
        provider: validated.comped ? 'admin_comp' : prev?.provider ?? 'admin_comp',
        currentPeriodStart: Timestamp.fromMillis(nowMs),
        currentPeriodEnd: Timestamp.fromMillis(endMs),
        cancelAtPeriodEnd: false,
        manualOverride: true,
        manualOverrideReason: validated.reason,
        comped: validated.comped,
        ...(validated.discountNote ? { discountNote: validated.discountNote } : {}),
        lockedLimits: { ...plan.limits },
        aiUsageMonth: prev?.aiUsageMonth ?? usageMonth,
        aiScansUsedThisMonth: prev?.aiUsageMonth === usageMonth ? prev.aiScansUsedThisMonth : 0,
        createdByUid: prev?.createdByUid ?? actor.uid,
        createdAt: prevSnap.exists() ? prevSnap.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      },
      { merge: true }
    );

    const refreshed = await getDoc(subRef);
    if (refreshed.exists()) {
      await fetchAdminApi('/api/v1/admin/subscriptions/sync', {
        method: 'POST',
        body: { subscription: mapFirestoreSubscription(refreshed.data() as Record<string, unknown>) },
      }).catch(() => {});
    }

    await createBillingNotificationDoc({
      merchantId: validated.merchantId,
      type: 'admin_override',
      title: `${plan.name} access updated by StickSmart Admin`,
      message: `${plan.name} (${validated.interval}) granted for ${validated.durationDays} day(s). Note: ${validated.reason}`,
      dedupeKey: `override_${validated.merchantId}_${nowMs}`,
    });

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'subscription.admin_override',
      targetType: 'subscription',
      targetId: validated.merchantId,
      merchantId: validated.merchantId,
      reason: validated.reason,
      before: prev ? { planId: prev.planId, state: prev.state } : undefined,
      after: {
        planId: plan.planId,
        state: 'active',
        durationDays: validated.durationDays,
        comped: validated.comped,
      },
    });
  },

  async reconcilePaystackPayment(reference: string): Promise<{ message: string; status: string }> {
    const actor = assertClientAdminPermission('payments.view');
    const result = await fetchAdminApi<{
      status: PaymentTransactionDoc['status'];
      subscription: MerchantSubscriptionDoc | null;
      invoice: SubscriptionInvoiceDoc | null;
      transaction: PaymentTransactionDoc;
      message: string;
    }>('/api/v1/admin/reconcile', {
      method: 'POST',
      body: { reference },
    });

    if (hasPlatformPermission(actor.role, 'subscriptions.manage')) {
      const tx = result.transaction;
      await setDoc(
        doc(db, 'payment_transactions', tx.txId),
        {
          ...tx,
          createdAt: isoToTimestampOrNull(tx.createdAt) ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
          ...(tx.verifiedAt ? { verifiedAt: isoToTimestampOrNull(tx.verifiedAt) } : {}),
        },
        { merge: true }
      ).catch(() => {});

      if (result.subscription) {
        const s = result.subscription;
        await setDoc(
          doc(db, 'merchant_subscriptions', s.merchantId),
          {
            ...s,
            ...(isoToTimestampOrNull(s.currentPeriodStart)
              ? { currentPeriodStart: isoToTimestampOrNull(s.currentPeriodStart) }
              : {}),
            ...(isoToTimestampOrNull(s.currentPeriodEnd)
              ? { currentPeriodEnd: isoToTimestampOrNull(s.currentPeriodEnd) }
              : {}),
            ...(isoToTimestampOrNull(s.lastVerifiedAt)
              ? { lastVerifiedAt: isoToTimestampOrNull(s.lastVerifiedAt) }
              : {}),
            updatedAt: serverTimestamp(),
            updatedByUid: actor.uid,
          },
          { merge: true }
        ).catch(() => {});
      }
      if (result.invoice) {
        await setDoc(
          doc(db, 'subscription_invoices', result.invoice.invoiceId),
          result.invoice,
          { merge: true }
        ).catch(() => {});
      }
    }

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'payment.reconciled',
      targetType: 'payment',
      targetId: reference,
      merchantId: result.transaction.merchantId,
      reason: result.message,
      after: { status: result.status },
    });

    return { message: result.message, status: result.status };
  },

  async issuePaystackRefund(input: {
    reference: string;
    merchantId: string;
    amountMinor?: number;
    reason: string;
    confirmationPhrase: string;
  }): Promise<{ message: string }> {
    const actor = assertClientAdminPermission('refunds.manage');
    const validated = parseStrictInput(AdminRefundSchema, input);

    const res = await fetchAdminApi<{ transaction: PaymentTransactionDoc; message: string }>(
      '/api/v1/admin/refunds',
      {
        method: 'POST',
        body: validated,
      }
    );

    await setDoc(
      doc(db, 'payment_transactions', res.transaction.txId),
      {
        ...res.transaction,
        createdAt: isoToTimestampOrNull(res.transaction.createdAt) ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(res.transaction.refundedAt
          ? { refundedAt: isoToTimestampOrNull(res.transaction.refundedAt) }
          : {}),
      },
      { merge: true }
    ).catch(() => {});

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'payment.refund_issued',
      targetType: 'payment',
      targetId: validated.reference,
      merchantId: validated.merchantId,
      reason: validated.reason,
      after: {
        status: 'refunded',
        refundAmountMinor: res.transaction.refundAmountMinor,
      },
    });

    return { message: res.message };
  },

  async upsertPlatformAdmin(input: {
    uid: string;
    email: string;
    displayName: string;
    role: PlatformAdminRole;
    status: 'active' | 'suspended';
    reason: string;
  }): Promise<void> {
    const actor = assertClientAdminPermission('admins.manage');
    const reason = input.reason.trim();
    if (reason.length < 4) {
      throw new AppDomainError('VALIDATION_ERROR', 'Provide an audit reason for admin changes.');
    }

    const { reason: _r, ...adminRaw } = input;
    const validated = parseStrictInput(PlatformAdminUpsertSchema, adminRaw);
    const emailNorm = normalizeEmail(validated.email);

    if (
      isBootstrapSuperAdminEmail(emailNorm) &&
      (validated.role !== 'platform_super_admin' || validated.status !== 'active')
    ) {
      throw new AppDomainError(
        'FORBIDDEN',
        `Bootstrap Super Admin (${emailNorm}) cannot be suspended or demoted.`
      );
    }

    const ref = doc(db, 'platform_admins', validated.uid);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        role: validated.role,
        status: validated.status,
        displayName: validated.displayName,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      });
    } else {
      await setDoc(ref, {
        uid: validated.uid,
        email: emailNorm,
        displayName: validated.displayName,
        role: validated.role,
        status: validated.status,
        isBootstrapOwner: isBootstrapSuperAdminEmail(emailNorm),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      });
    }

    const allAdminsSnap = await getDocs(collection(db, 'platform_admins'));
    const syncAdmins = allAdminsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        uid: String(raw.uid ?? d.id),
        email: String(raw.email ?? ''),
        displayName: String(raw.displayName ?? ''),
        role: String(raw.role ?? ''),
        status: String(raw.status ?? ''),
      };
    });

    await fetchAdminApi('/api/v1/admin/admins/sync', {
      method: 'POST',
      body: { admins: syncAdmins },
    });

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: existingSnap.exists() ? 'platform_admin.updated' : 'platform_admin.created',
      targetType: 'platform_admin',
      targetId: validated.uid,
      reason,
      after: { email: emailNorm, role: validated.role, status: validated.status },
    });
  },

  async updatePlatformSettings(
    settingsInput: Omit<PlatformSettingDoc, 'settingId' | 'trialExpiryBehavior' | 'updatedAt' | 'updatedByUid'>,
    reason: string
  ): Promise<PlatformSettingDoc> {
    const actor = assertClientAdminPermission('settings.manage');
    const cleanReason = reason.trim();
    if (cleanReason.length < 4) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Provide a reason for updating platform settings.'
      );
    }
    const validated = parseStrictInput(PlatformSettingsUpdateSchema, settingsInput);

    await setDoc(doc(db, 'platform_settings', 'global'), {
      settingId: 'global',
      ...validated,
      trialExpiryBehavior: 'read_only',
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
    });

    const syncRes = await fetchAdminApi<{ settings: PlatformSettingDoc }>(
      '/api/v1/admin/settings/sync',
      {
        method: 'POST',
        body: validated,
      }
    );

    setStoreState((prev) => ({
      ...prev,
      platformSettings: syncRes.settings,
    }));

    await appendPlatformAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'platform_settings.updated',
      targetType: 'platform_settings',
      targetId: 'global',
      reason: cleanReason,
      after: {
        trialDays: validated.trialDays,
        gracePeriodDays: validated.gracePeriodDays,
        paystackTestModeOnly: validated.paystackTestModeOnly,
        usdInternationalPaymentsEnabled: validated.usdInternationalPaymentsEnabled,
      },
    });

    return syncRes.settings;
  },
};
