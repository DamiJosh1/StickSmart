import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  confirmPasswordReset,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  limit,
} from 'firebase/firestore';
import {
  applyAuthPersistence,
  auth,
  db,
  hasRecentAuthentication,
  mapFirebaseAuthError,
  OperationType,
  testConnection,
  handleFirestoreError,
} from '../firebase';
import {
  AppDomainError,
  isBootstrapSuperAdminEmail,
  CreateBusinessInputSchema,
  createReferenceId,
  DEFAULT_PLANS,
  FULL_TRIAL_LIMITS,
  getCurrencyMinorUnits,
  getCurrentUsageMonth,
  mapSystemRoleToUiRole,
  normalizeEmail,
  normalizeText,
  OnboardingDraftSaveSchema,
  parseStrictInput,
  resolvePermissions,
  type AuditLogDoc,
  type InvitationDoc,
  type MembershipDoc,
  type MerchantCategory,
  type MerchantDoc,
  type PlatformAdminDoc,
  type StoreDoc,
  type UserOnboardingDraft,
  type UserProfileDoc,
} from '../shared';
import type { AuthUser, Merchant, OperatingMode, TeamMember } from '../types';
import { billingService, clearBillingSubscriptions } from './billingService';
import {
  getStoreState,
  resetToCleanState,
  setStoreState,
} from './dataStore';
import {
  clearWorkspaceOperationsSubscriptions,
  subscribeWorkspaceOperations,
} from './workspaceFirestoreService';
import { REQUIRE_EMAIL_VERIFICATION } from '../features/auth/authFlags';

let activeAuthUnsub: Unsubscribe | null = null;
let userDocUnsub: Unsubscribe | null = null;
let membershipsUnsub: Unsubscribe | null = null;
let storesUnsub: Unsubscribe | null = null;
let teamUnsub: Unsubscribe | null = null;
let invitesUnsub: Unsubscribe | null = null;
let auditLogsUnsub: Unsubscribe | null = null;
let activeObservedMerchantId = '';

function clearWorkspaceSubscriptions(): void {
  storesUnsub?.();
  storesUnsub = null;
  teamUnsub?.();
  teamUnsub = null;
  invitesUnsub?.();
  invitesUnsub = null;
  auditLogsUnsub?.();
  auditLogsUnsub = null;
  clearWorkspaceOperationsSubscriptions();
  activeObservedMerchantId = '';
}

function clearAllFirestoreSubscriptions(): void {
  userDocUnsub?.();
  userDocUnsub = null;
  membershipsUnsub?.();
  membershipsUnsub = null;
  clearBillingSubscriptions();
  clearWorkspaceSubscriptions();
}

export function tsToIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function initialsFor(name: string, email: string): string {
  const source = name.trim() || email.split('@')[0] || 'US';
  const letters = source
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return letters || 'US';
}

function mapOperatingModeFromBackend(
  mode?: MerchantDoc['operatingMode']
): OperatingMode {
  if (mode === 'advanced_retail') return 'Advanced retail';
  if (mode === 'growing_business') return 'Growing business';
  return 'Simple shop';
}

export function mapOperatingModeToBackend(
  mode: OperatingMode
): 'simple_shop' | 'growing_business' | 'advanced_retail' {
  if (mode === 'Advanced retail') return 'advanced_retail';
  if (mode === 'Growing business') return 'growing_business';
  return 'simple_shop';
}

function mapCategoryFromBusinessType(businessType: string): MerchantCategory {
  const lower = businessType.toLowerCase();
  if (lower.includes('pharmacy') || lower.includes('health')) return 'pharmacy';
  if (lower.includes('wholesale')) return 'wholesale';
  if (lower.includes('restaurant') || lower.includes('food')) return 'restaurant';
  if (lower.includes('grocery') || lower.includes('retail') || lower.includes('kiosk')) {
    return 'retail';
  }
  return 'other';
}

function mapMerchantDocToUi(m: MerchantDoc, stores: StoreDoc[]): Merchant {
  const primary = stores.find((s) => s.merchantId === m.merchantId && s.isPrimary);
  return {
    id: m.merchantId,
    name: m.businessName,
    businessType:
      m.category === 'pharmacy'
        ? 'Pharmacy / Health Store'
        : m.category === 'wholesale'
        ? 'Beverages & Wholesale'
        : m.category === 'restaurant'
        ? 'Restaurant & Food'
        : 'Retail & Provisions',
    location: primary?.address || m.country,
    country: m.country,
    currency: m.currency,
    timezone: m.timezone,
    operatingMode: mapOperatingModeFromBackend(m.operatingMode),
    onboardingCompleted: m.onboardingComplete,
    status: m.status,
    preferences: {
      lowStockDefaultThreshold: 10,
      preferredUnits: ['pieces', 'packs', 'cartons', 'bottles', 'kg'],
      allowNegativeStock: false,
      defaultPaymentMethods: ['Cash', 'Transfer', 'POS', 'Credit / unpaid', 'Other'],
      requireUnitPricesOnSales: false,
      weekStartsOn: 'Monday',
      stockLossReducesOperatingResult: false,
      notifications: {
        lowStockAlerts: true,
        verificationDueReminders: true,
        syncIssueAlerts: true,
      },
    },
  };
}

function mapMembershipToTeamMember(m: MembershipDoc): TeamMember {
  return {
    id: m.membershipId,
    uid: m.uid,
    merchantId: m.merchantId,
    name: m.displayName,
    contact: m.email,
    role: mapSystemRoleToUiRole(m.roleId),
    systemRoleId: m.roleId,
    permissions: m.permissions,
    storeAccess: m.storeAccess,
    storeIds: m.storeIds,
    status:
      m.status === 'active'
        ? 'Active'
        : m.status === 'suspended'
        ? 'Suspended'
        : 'Removed',
    joinedAt: tsToIso(m.joinedAt || m.createdAt),
  };
}

function subscribeMerchantWorkspaceResources(
  merchantId: string,
  uid: string,
  options?: { force?: boolean }
): void {
  if (!merchantId) return;
  if (!options?.force && activeObservedMerchantId === merchantId) return;
  clearWorkspaceSubscriptions();
  activeObservedMerchantId = merchantId;

  const myMem = getStoreState().memberships.find(
    (m) => m.merchantId === merchantId && m.uid === uid
  );

  // 1. Stores subcollection (explicit merchantId filter satisfies Firestore list rule check)
  const storesPath = `merchants/${merchantId}/stores`;
  const restrictedStoreIds =
    myMem && myMem.storeAccess === 'selected' ? myMem.storeIds.slice(0, 10) : null;
  if (restrictedStoreIds === null || restrictedStoreIds.length > 0) {
    const storesQuery = restrictedStoreIds
      ? query(
          collection(db, storesPath),
          where('merchantId', '==', merchantId),
          where('storeId', 'in', restrictedStoreIds)
        )
      : query(collection(db, storesPath), where('merchantId', '==', merchantId));
    storesUnsub = onSnapshot(
      storesQuery,
      (snap) => {
        const storeDocs: StoreDoc[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as StoreDoc),
            createdAt: tsToIso(raw.createdAt),
            updatedAt: tsToIso(raw.updatedAt),
          };
        });
        setStoreState((prev) => {
          const otherStores = prev.stores.filter((s) => s.merchantId !== merchantId);
          const mergedStores = [...otherStores, ...storeDocs];
          const firstActive = storeDocs.find((s) => s.status === 'active');
          const currentStoreStillActive = storeDocs.some(
            (s) => s.storeId === prev.activeStoreId && s.status === 'active'
          );
          return {
            ...prev,
            stores: mergedStores,
            activeStoreId: currentStoreStillActive
              ? prev.activeStoreId
              : firstActive?.storeId ?? prev.activeStoreId,
          };
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, storesPath, auth);
      }
    );
  }

  // 2. Active merchant team roster (memberships where merchantId == active)
  teamUnsub = onSnapshot(
    query(collection(db, 'memberships'), where('merchantId', '==', merchantId)),
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as MembershipDoc),
            createdAt: tsToIso(raw.createdAt),
            updatedAt: tsToIso(raw.updatedAt),
            joinedAt: tsToIso(raw.joinedAt ?? raw.createdAt),
          };
        })
        .filter((m) => m.status !== 'removed');

      const mappedTeam = rows.map(mapMembershipToTeamMember);
      const selfMember = rows.find((m) => m.uid === uid);

      setStoreState((prev) => ({
        ...prev,
        team: mappedTeam,
        user:
          prev.user && selfMember
            ? {
                ...prev.user,
                role: mapSystemRoleToUiRole(selfMember.roleId),
                systemRoleId: selfMember.roleId,
                permissions: selfMember.permissions,
              }
            : prev.user,
      }));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'memberships', auth);
    }
  );

  // 3. Pending / historical invitations (readable if actor has staff.manage)
  const canManageStaff =
    myMem?.roleId === 'owner' || myMem?.permissions?.includes('staff.manage');
  if (canManageStaff) {
    invitesUnsub = onSnapshot(
      query(collection(db, 'invitations'), where('merchantId', '==', merchantId)),
      (snap) => {
        const list: InvitationDoc[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as InvitationDoc),
            expiresAt: tsToIso(raw.expiresAt),
            createdAt: tsToIso(raw.createdAt),
            updatedAt: tsToIso(raw.updatedAt),
            ...(raw.acceptedAt ? { acceptedAt: tsToIso(raw.acceptedAt) } : {}),
          };
        });
        setStoreState((prev) => ({ ...prev, invitations: list }));
      },
      () => {
        // Silently ignore if permissions haven't synchronized yet
      }
    );
  }

  // 4. Audit logs (readable if actor has audit.view)
  const canViewAudit =
    myMem?.roleId === 'owner' || myMem?.permissions?.includes('audit.view');
  if (canViewAudit) {
    const auditPath = `merchants/${merchantId}/audit_logs`;
    auditLogsUnsub = onSnapshot(
      query(collection(db, auditPath), where('merchantId', '==', merchantId), limit(50)),
      (snap) => {
        const logs: AuditLogDoc[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              ...(raw as unknown as AuditLogDoc),
              createdAt: tsToIso(raw.createdAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setStoreState((prev) => ({ ...prev, auditLogs: logs }));
      },
      () => {
        // Ignore transient index/permission error
      }
    );
  }

  // 5. Stage 1 Shop Operations Subcollections (app_*) + Billing Subscription
  subscribeWorkspaceOperations(merchantId, options);
  billingService.subscribeMerchantBilling(merchantId);
}

const pendingProfileEnsures = new Map<string, Promise<void>>();
const pendingDisplayNamesByUid = new Map<string, string>();
const pendingAvatarUrlsByUid = new Map<string, string>();

function isTransientFirestoreOffline(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const message = error instanceof Error ? error.message : String(error);
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    /client is offline|unavailable|network/i.test(message)
  );
}

async function runEnsureUserProfileDoc(
  fbUser: User,
  explicitDisplayName?: string,
  explicitAvatarDataUrl?: string
): Promise<void> {
  const userPath = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  const resolvedExplicitName =
    explicitDisplayName?.trim() || pendingDisplayNamesByUid.get(fbUser.uid) || '';
  const resolvedAvatarUrl =
    explicitAvatarDataUrl ||
    pendingAvatarUrlsByUid.get(fbUser.uid) ||
    (fbUser.photoURL && fbUser.photoURL.startsWith('https://') ? fbUser.photoURL : '');
  try {
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (firstErr) {
      if (!isTransientFirestoreOffline(firstErr)) throw firstErr;
      // Allow Firestore one brief retry while initial connection finishes negotiating
      await new Promise((resolve) => setTimeout(resolve, 1500));
      snap = await getDoc(ref);
    }
    if (!snap.exists()) {
      const displayName =
        resolvedExplicitName ||
        fbUser.displayName?.trim() ||
        fbUser.email?.split('@')[0] ||
        'Sticksmartix User';
      await setDoc(ref, {
        uid: fbUser.uid,
        email: normalizeEmail(fbUser.email || ''),
        displayName,
        ...(resolvedAvatarUrl ? { avatarDataUrl: resolvedAvatarUrl } : {}),
        status: 'active',
        emailVerified: Boolean(fbUser.emailVerified),
        activeMerchantId: null,
        onboarding: {
          state: 'not_started',
          updatedAt: serverTimestamp(),
        },
        locale: 'en-NG',
        timezone: 'Africa/Lagos',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } else {
      const data = snap.data() as Record<string, unknown>;
      if (data.status === 'deactivated' || data.status === 'pending_deletion') {
        await signOut(auth);
        throw new Error('This account has been deactivated or scheduled for deletion.');
      }
      await updateDoc(ref, {
        emailVerified: Boolean(fbUser.emailVerified),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('deactivated')) {
      throw error;
    }
    if (isTransientFirestoreOffline(error)) {
      console.warn('[authService] Deferred user profile sync while Firestore reconnects.');
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, userPath, auth);
  }
}

async function ensureUserProfileDoc(
  fbUser: User,
  explicitDisplayName?: string,
  explicitAvatarDataUrl?: string
): Promise<void> {
  if (explicitDisplayName?.trim()) {
    pendingDisplayNamesByUid.set(fbUser.uid, explicitDisplayName.trim());
  }
  if (explicitAvatarDataUrl) {
    pendingAvatarUrlsByUid.set(fbUser.uid, explicitAvatarDataUrl);
  }
  const existing = pendingProfileEnsures.get(fbUser.uid);
  if (existing) {
    await existing;
    return;
  }
  const promise = runEnsureUserProfileDoc(fbUser, explicitDisplayName, explicitAvatarDataUrl).finally(
    () => {
      pendingProfileEnsures.delete(fbUser.uid);
      pendingDisplayNamesByUid.delete(fbUser.uid);
      pendingAvatarUrlsByUid.delete(fbUser.uid);
    }
  );
  pendingProfileEnsures.set(fbUser.uid, promise);
  await promise;
}

export function initAuthListener(): () => void {
  if (activeAuthUnsub) return activeAuthUnsub;

  void testConnection();

  const authFailsafe =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          if (!getStoreState().authReady) {
            setStoreState((prev) => ({ ...prev, authReady: true, workspacesLoaded: true }));
          }
        }, 6000)
      : null;

  activeAuthUnsub = onAuthStateChanged(
    auth,
    async (fbUser) => {
      if (authFailsafe !== null) {
        window.clearTimeout(authFailsafe);
      }
      clearAllFirestoreSubscriptions();

      if (!fbUser) {
        resetToCleanState(true);
        return;
      }

    // Authenticated real user exits any demo sandbox session cleanly
    const uid = fbUser.uid;
    const displayName = fbUser.displayName || fbUser.email?.split('@')[0] || 'Merchant';
    const email = normalizeEmail(fbUser.email || '');
    const isBootstrapAdmin = isBootstrapSuperAdminEmail(email);

    setStoreState((prev) => ({
      ...prev,
      authReady: true,
      workspacesLoaded: false,
      authError: null,
      isDemoMode: false,
      ...(isBootstrapAdmin ? { isPlatformAdmin: true } : {}),
      user: {
        id: uid,
        name: displayName,
        email,
        role: 'Owner',
        emailVerified: Boolean(fbUser.emailVerified),
        accountStatus: 'active',
        avatarInitials: initialsFor(displayName, email),
        ...(fbUser.photoURL && fbUser.photoURL.startsWith('https://')
          ? { avatarUrl: fbUser.photoURL }
          : {}),
      },
    }));

    // Ensure cached ID token reflects email_verified claim before Firestore rules evaluate reads/writes
    if (fbUser.emailVerified) {
      try {
        const tokenResult = await fbUser.getIdTokenResult();
        if (tokenResult.claims.email_verified !== true) {
          await fbUser.getIdToken(true);
        }
      } catch {
        // Non-blocking; continue restoring workspace
      }
    }

    // Resolve platform admin status before workspaces finish loading so admins route straight to /admin
    const resolvedAdmin = await resolvePlatformAdminAccess(uid, email, displayName);
    if (resolvedAdmin.isPlatformAdmin) {
      setStoreState((prev) => ({
        ...prev,
        isPlatformAdmin: true,
        platformAdminProfile: resolvedAdmin.platformAdminProfile ?? prev.platformAdminProfile,
      }));
    }

    try {
      await ensureUserProfileDoc(fbUser);
    } catch (err) {
      if (err instanceof Error && err.message.includes('deactivated')) {
        setStoreState((prev) => ({ ...prev, workspacesLoaded: true, authError: err.message }));
        return;
      }
      // Continue loading memberships/admin state even if user doc sync hit a transient rule/network issue
    }

    billingService.subscribeGlobalBillingConfig(uid, email);

    // Observe own user profile (PII-isolated)
    userDocUnsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const raw = snap.data() as Record<string, unknown>;
        const profile: UserProfileDoc = {
          ...(raw as unknown as UserProfileDoc),
          createdAt: tsToIso(raw.createdAt),
          updatedAt: tsToIso(raw.updatedAt),
          ...(raw.lastLoginAt ? { lastLoginAt: tsToIso(raw.lastLoginAt) } : {}),
          onboarding: {
            ...((raw.onboarding as UserProfileDoc['onboarding']) ?? { state: 'not_started' }),
            updatedAt: tsToIso((raw.onboarding as { updatedAt?: unknown } | undefined)?.updatedAt),
          },
        };
        setStoreState((prev) => {
          const canAdoptProfileMerchant =
            Boolean(profile.activeMerchantId) &&
            (!prev.activeMerchantId ||
              prev.merchants.some((m) => m.id === profile.activeMerchantId));
          return {
            ...prev,
            userProfile: profile,
            activeMerchantId: canAdoptProfileMerchant
              ? (profile.activeMerchantId as string)
              : prev.activeMerchantId,
            user: prev.user
              ? {
                  ...prev.user,
                  name: profile.displayName || prev.user.name,
                  email: profile.email || prev.user.email,
                  emailVerified: Boolean(fbUser.emailVerified),
                  accountStatus: profile.status,
                  avatarInitials: initialsFor(profile.displayName || prev.user.name, profile.email),
                  avatarUrl:
                    typeof profile.avatarDataUrl === 'string' && profile.avatarDataUrl
                      ? profile.avatarDataUrl
                      : fbUser.photoURL && fbUser.photoURL.startsWith('https://')
                      ? fbUser.photoURL
                      : undefined,
                }
              : null,
          };
        });
        if (
          profile.activeMerchantId &&
          profile.activeMerchantId !== activeObservedMerchantId &&
          getStoreState().merchants.some((m) => m.id === profile.activeMerchantId)
        ) {
          subscribeMerchantWorkspaceResources(profile.activeMerchantId, uid);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`, auth);
      }
    );

    // Observe caller's memberships cleanly (empty by default for new users!)
    membershipsUnsub = onSnapshot(
      query(collection(db, 'memberships'), where('uid', '==', uid)),
      async (snap) => {
        const myMemberships: MembershipDoc[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              ...(raw as unknown as MembershipDoc),
              createdAt: tsToIso(raw.createdAt),
              updatedAt: tsToIso(raw.updatedAt),
              joinedAt: tsToIso(raw.joinedAt ?? raw.createdAt),
            };
          })
          .filter((m) => m.status === 'active');

        const loadedMerchants: Merchant[] = [];
        for (const mem of myMemberships) {
          try {
            const mSnap = await getDoc(doc(db, 'merchants', mem.merchantId));
            if (mSnap.exists()) {
              const mRaw = mSnap.data() as Record<string, unknown>;
              const mDoc: MerchantDoc = {
                ...(mRaw as unknown as MerchantDoc),
                createdAt: tsToIso(mRaw.createdAt),
                updatedAt: tsToIso(mRaw.updatedAt),
              };
              if (mDoc.status !== 'archived') {
                loadedMerchants.push(mapMerchantDocToUi(mDoc, getStoreState().stores));
              }
            }
          } catch (error) {
            console.warn(
              `[authService] Unable to read merchant ${mem.merchantId}:`,
              error instanceof Error ? error.message : error
            );
          }
        }

        const currentState = getStoreState();
        const prevActiveId = currentState.activeMerchantId;
        const preferredProfileMerchantId = currentState.userProfile?.activeMerchantId ?? '';
        const resolvedActiveId =
          loadedMerchants.find((m) => m.id === prevActiveId)?.id ??
          loadedMerchants.find((m) => m.id === preferredProfileMerchantId)?.id ??
          loadedMerchants[0]?.id ??
          '';

        const activeMem = myMemberships.find((m) => m.merchantId === resolvedActiveId);
        const switchingMerchant = Boolean(resolvedActiveId) && resolvedActiveId !== activeObservedMerchantId;

        setStoreState((prev) => ({
          ...prev,
          workspacesLoaded: true,
          ...(switchingMerchant ? { workspaceDataLoaded: false, workspaceSyncError: null } : {}),
          ...(!resolvedActiveId ? { workspaceDataLoaded: true, workspaceSyncError: null } : {}),
          memberships: myMemberships,
          merchants: loadedMerchants,
          activeMerchantId: resolvedActiveId,
          user:
            prev.user && activeMem
              ? {
                  ...prev.user,
                  role: mapSystemRoleToUiRole(activeMem.roleId),
                  systemRoleId: activeMem.roleId,
                  permissions: activeMem.permissions,
                }
              : prev.user,
        }));

        if (resolvedActiveId) {
          subscribeMerchantWorkspaceResources(resolvedActiveId, uid);
        } else {
          clearWorkspaceSubscriptions();
        }
      },
      (error) => {
        setStoreState((prev) => ({ ...prev, workspacesLoaded: true }));
        handleFirestoreError(error, OperationType.LIST, 'memberships', auth);
      }
    );
  },
  () => {
    if (authFailsafe !== null) {
      window.clearTimeout(authFailsafe);
    }
    if (!getStoreState().authReady) {
      resetToCleanState(true);
    }
  });

  return activeAuthUnsub;
}

export async function getAuthIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  return auth.currentUser.getIdToken();
}

async function sendVerificationEmailWithFallback(fbUser: User): Promise<void> {
  if (typeof window !== 'undefined' && /^https?:\/\//.test(window.location.origin)) {
    try {
      await sendEmailVerification(fbUser, {
        url: `${window.location.origin}/login?verified=1`,
        handleCodeInApp: false,
      });
      return;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? '';
      if (
        code !== 'auth/unauthorized-continue-uri' &&
        code !== 'auth/invalid-continue-uri' &&
        code !== 'auth/missing-continue-uri'
      ) {
        throw err;
      }
    }
  }
  await sendEmailVerification(fbUser);
}

async function resolvePlatformAdminAccess(
  uid: string,
  email: string,
  displayName: string
): Promise<{ isPlatformAdmin: boolean; platformAdminProfile: PlatformAdminDoc | null }> {
  const normalized = normalizeEmail(email);
  const isBootstrapOwner = isBootstrapSuperAdminEmail(normalized);
  if (isBootstrapOwner) {
    return {
      isPlatformAdmin: true,
      platformAdminProfile: {
        uid,
        email: normalized,
        displayName: displayName || 'Sticksmartix Super Admin',
        role: 'platform_super_admin',
        status: 'active',
        isBootstrapOwner: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedByUid: uid,
      },
    };
  }
  try {
    const snap = await getDoc(doc(db, 'platform_admins', uid));
    if (snap.exists()) {
      const raw = snap.data() as Record<string, unknown>;
      const profile: PlatformAdminDoc = {
        ...(raw as unknown as PlatformAdminDoc),
        createdAt: tsToIso(raw.createdAt),
        updatedAt: tsToIso(raw.updatedAt),
      };
      return {
        isPlatformAdmin: profile.status === 'active',
        platformAdminProfile: profile,
      };
    }
  } catch {
    // Ordinary merchants cannot read non-existent platform_admins docs
  }
  return { isPlatformAdmin: false, platformAdminProfile: null };
}

export const authService = {
  async login(email: string, password: string, rememberMe = true): Promise<AuthUser> {
    if (!email.trim() || !password.trim()) {
      throw new Error('Please enter both your email address and password.');
    }
    try {
      await applyAuthPersistence(rememberMe);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await ensureUserProfileDoc(cred.user);
      const displayName = cred.user.displayName || email.split('@')[0];
      const normalizedEmail = normalizeEmail(cred.user.email || email);
      const adminAccess = await resolvePlatformAdminAccess(
        cred.user.uid,
        normalizedEmail,
        displayName
      );
      const mapped: AuthUser = {
        id: cred.user.uid,
        name: displayName,
        email: normalizedEmail,
        role: 'Owner',
        emailVerified: Boolean(cred.user.emailVerified),
        accountStatus: 'active',
        avatarInitials: initialsFor(displayName, normalizedEmail),
      };
      setStoreState((prev) => ({
        ...prev,
        isDemoMode: false,
        authReady: true,
        user: mapped,
        isPlatformAdmin: adminAccess.isPlatformAdmin,
        platformAdminProfile: adminAccess.platformAdminProfile ?? prev.platformAdminProfile,
      }));
      return mapped;
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'login'));
    }
  },

  async loginWithGoogle(rememberMe = true): Promise<AuthUser> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    setStoreState((prev) => ({ ...prev, authError: null }));

    try {
      // Trigger signInWithPopup synchronously in the user gesture (no preceding async awaits)
      // so Safari, iOS Chrome, and mobile browsers do not block the Google sign-in window.
      const cred = await signInWithPopup(auth, provider);
      if (!rememberMe) {
        void applyAuthPersistence(false).catch(() => {});
      }
      try {
        await ensureUserProfileDoc(cred.user);
      } catch (err) {
        if (err instanceof Error && err.message.includes('deactivated')) {
          throw err;
        }
      }
      const displayName = cred.user.displayName || cred.user.email?.split('@')[0] || 'Merchant';
      const email = normalizeEmail(cred.user.email || '');
      const adminAccess = await resolvePlatformAdminAccess(cred.user.uid, email, displayName);
      const mapped: AuthUser = {
        id: cred.user.uid,
        name: displayName,
        email,
        role: 'Owner',
        emailVerified: Boolean(cred.user.emailVerified),
        accountStatus: 'active',
        avatarInitials: initialsFor(displayName, email),
      };
      setStoreState((prev) => ({
        ...prev,
        isDemoMode: false,
        authReady: true,
        authError: null,
        user: mapped,
        isPlatformAdmin: adminAccess.isPlatformAdmin,
        platformAdminProfile: adminAccess.platformAdminProfile ?? prev.platformAdminProfile,
      }));
      return mapped;
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'oauth'));
    }
  },

  async register(
    name: string,
    email: string,
    password: string,
    avatarDataUrl?: string
  ): Promise<AuthUser> {
    if (!name.trim() || !email.trim() || password.length < 8) {
      throw new Error(
        'Enter your full name, a valid email address, and a password of at least 8 characters.'
      );
    }
    try {
      setStoreState((prev) => ({ ...prev, authError: null }));
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      pendingDisplayNamesByUid.set(cred.user.uid, name.trim());
      if (avatarDataUrl) {
        pendingAvatarUrlsByUid.set(cred.user.uid, avatarDataUrl);
      }
      try {
        await updateProfile(cred.user, { displayName: name.trim() });
      } catch {
        // Non-blocking profile display name update
      }
      let verificationEmailSent: boolean | null = null;
      let verificationEmailError: string | null = null;
      if (REQUIRE_EMAIL_VERIFICATION) {
        try {
          await sendVerificationEmailWithFallback(cred.user);
          verificationEmailSent = true;
        } catch (verifyErr) {
          verificationEmailSent = false;
          verificationEmailError = mapFirebaseAuthError(verifyErr, 'verify_email');
          console.warn('[authService] Verification email failed on signup:', verifyErr);
        }
      }
      try {
        await ensureUserProfileDoc(cred.user, name.trim(), avatarDataUrl);
      } catch (err) {
        if (err instanceof Error && err.message.includes('deactivated')) {
          throw err;
        }
      }

      const mapped: AuthUser = {
        id: cred.user.uid,
        name: name.trim(),
        email: normalizeEmail(email),
        role: 'Owner',
        emailVerified: Boolean(cred.user.emailVerified),
        accountStatus: 'active',
        avatarInitials: initialsFor(name.trim(), email),
        ...(avatarDataUrl ? { avatarUrl: avatarDataUrl } : {}),
      };
      setStoreState((prev) => ({
        ...prev,
        isDemoMode: false,
        authReady: true,
        workspacesLoaded: true,
        authError: null,
        verificationEmailSent,
        verificationEmailError,
        user: mapped,
        merchants: [],
        activeMerchantId: '',
        stores: [],
        products: [],
        sales: [],
      }));
      return mapped;
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'register'));
    }
  },

  async resendVerificationEmail(): Promise<void> {
    if (!auth.currentUser) {
      throw new Error('Sign in first to request a verification email.');
    }
    try {
      await sendVerificationEmailWithFallback(auth.currentUser);
      setStoreState((prev) => ({
        ...prev,
        verificationEmailSent: true,
        verificationEmailError: null,
      }));
    } catch (error) {
      const msg = mapFirebaseAuthError(error, 'verify_email');
      setStoreState((prev) => ({
        ...prev,
        verificationEmailSent: false,
        verificationEmailError: msg,
      }));
      throw new Error(msg);
    }
  },

  async refreshEmailVerification(): Promise<boolean> {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const verified = Boolean(auth.currentUser.emailVerified);
    if (verified) {
      await auth.currentUser.getIdToken(true);
    }
    setStoreState((prev) => ({
      ...prev,
      ...(verified ? { verificationEmailError: null, verificationEmailSent: null } : {}),
      user: prev.user ? { ...prev.user, emailVerified: verified } : null,
    }));
    if (verified) {
      try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
          emailVerified: true,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore benign race if profile doc is syncing
      }
      const state = getStoreState();
      if (state.memberships.length > 0 && state.merchants.length === 0) {
        const loadedMerchants: Merchant[] = [];
        for (const mem of state.memberships) {
          try {
            const mSnap = await getDoc(doc(db, 'merchants', mem.merchantId));
            if (mSnap.exists()) {
              const mRaw = mSnap.data() as Record<string, unknown>;
              const mDoc: MerchantDoc = {
                ...(mRaw as unknown as MerchantDoc),
                createdAt: tsToIso(mRaw.createdAt),
                updatedAt: tsToIso(mRaw.updatedAt),
              };
              if (mDoc.status !== 'archived') {
                loadedMerchants.push(mapMerchantDocToUi(mDoc, getStoreState().stores));
              }
            }
          } catch {
            // Skip unreadable merchants cleanly
          }
        }
        if (loadedMerchants.length > 0) {
          const resolvedActiveId =
            loadedMerchants.find((m) => m.id === state.activeMerchantId)?.id ??
            loadedMerchants.find((m) => m.id === state.userProfile?.activeMerchantId)?.id ??
            loadedMerchants[0].id;
          setStoreState((prev) => ({
            ...prev,
            merchants: loadedMerchants,
            activeMerchantId: resolvedActiveId,
            workspacesLoaded: true,
          }));
          subscribeMerchantWorkspaceResources(resolvedActiveId, auth.currentUser.uid, { force: true });
        }
      }
    }
    return verified;
  },

  async requestPasswordReset(email: string): Promise<void> {
    if (!email.trim() || !email.includes('@')) {
      throw new Error('Enter a valid email address.');
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      // Never leak whether email exists (neutral acceptance on user-not-found)
      if (code === 'auth/user-not-found') {
        return;
      }
      throw new Error(mapFirebaseAuthError(error, 'password_reset'));
    }
  },

  async resetPasswordWithCode(oobCode: string, newPassword: string): Promise<void> {
    if (newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'password_reset'));
    }
  },

  getSignInProviders(): string[] {
    return auth.currentUser?.providerData.map((p) => p.providerId) ?? [];
  },

  async resetPassword(newPassword: string, currentPassword?: string): Promise<'updated' | 'linked'> {
    if (newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Sign in to update your password.');
    }
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    try {
      if (!hasRecentAuthentication(user)) {
        await this.reauthenticateCurrentUser(hasPasswordProvider ? currentPassword : undefined);
      }
      if (hasPasswordProvider) {
        await updatePassword(user, newPassword);
        return 'updated';
      }
      if (!user.email) {
        throw new Error('Your account does not have an email address for password sign-in.');
      }
      await linkWithCredential(user, EmailAuthProvider.credential(user.email, newPassword));
      return 'linked';
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'password_update'));
    }
  },

  async reauthenticateCurrentUser(password?: string): Promise<number> {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Authentication session expired. Please sign in again.');
    }
    const providerId = user.providerData[0]?.providerId;
    try {
      if (providerId === 'password') {
        if (!password || !user.email) {
          throw new Error('Enter your current password to confirm this sensitive action.');
        }
        const credential = EmailAuthProvider.credential(user.email, password);
        await reauthenticateWithCredential(user, credential);
      } else {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
      }
      return Date.now();
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error, 'reauth'));
    }
  },

  async saveOnboardingDraft(draft: UserOnboardingDraft): Promise<void> {
    const validated = parseStrictInput(OnboardingDraftSaveSchema, draft);
    if (getStoreState().isDemoMode || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const cleanDraft: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(validated)) {
      if (value !== undefined) {
        cleanDraft[key] = value;
      }
    }
    try {
      await updateDoc(doc(db, 'users', uid), {
        onboarding: {
          state: 'in_progress',
          draft: cleanDraft,
          updatedAt: serverTimestamp(),
        },
        emailVerified: Boolean(auth.currentUser.emailVerified),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`, auth);
    }
  },

  async logout(): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem('sticksmart_sale_draft_v1');
        window.sessionStorage.removeItem('sticksmart_calculator_range_v1');
      }
    } catch {
      // Ignore storage access errors
    }
    clearAllFirestoreSubscriptions();
    if (auth.currentUser) {
      await signOut(auth);
    }
    resetToCleanState(true);
  },

  /**
   * Atomic, idempotent Batch 1 Business Onboarding (creates merchant, primary store, owner membership,
   * updates user profile, writes idempotency key + audit logs, with ZERO fake demo inventory).
   */
  async completeOnboarding(input: {
    clientRequestId?: string;
    businessName: string;
    businessType: string;
    country: string;
    currency: string;
    timezone?: string;
    operatingMode: OperatingMode;
    primaryStoreName?: string;
    primaryStoreAddress?: string;
  }): Promise<Merchant> {
    const state = getStoreState();
    const clientRequestId = input.clientRequestId || createReferenceId('onb');

    if (state.isDemoMode) {
      const merchantId = createReferenceId('mer');
      const newMerchant: Merchant = {
        id: merchantId,
        name: input.businessName.trim(),
        businessType: input.businessType.trim() || 'Retail & Provisions',
        location: input.primaryStoreAddress?.trim() || input.country,
        country: input.country.trim() || 'Nigeria',
        currency: input.currency.trim() || 'NGN',
        timezone: input.timezone || 'Africa/Lagos',
        operatingMode: input.operatingMode,
        onboardingCompleted: true,
        preferences: {
          lowStockDefaultThreshold: 10,
          preferredUnits: ['pieces', 'packs', 'cartons', 'bottles', 'kg'],
          allowNegativeStock: false,
          defaultPaymentMethods: ['Cash', 'Transfer', 'POS', 'Credit / unpaid', 'Other'],
          requireUnitPricesOnSales: false,
          weekStartsOn: 'Monday',
          stockLossReducesOperatingResult: false,
          notifications: {
            lowStockAlerts: true,
            verificationDueReminders: true,
            syncIssueAlerts: true,
          },
        },
      };
      setStoreState((prev) => ({
        ...prev,
        merchants: [...prev.merchants, newMerchant],
        activeMerchantId: merchantId,
      }));
      return newMerchant;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) {
      throw new Error('Sign in before setting up a business workspace.');
    }
    await fbUser.reload();
    if (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified) {
      throw new AppDomainError(
        'EMAIL_NOT_VERIFIED',
        'Please verify your email address before creating a business workspace.'
      );
    }

    const payload = parseStrictInput(CreateBusinessInputSchema, {
      clientRequestId,
      businessName: input.businessName,
      category: mapCategoryFromBusinessType(input.businessType),
      country: input.country,
      currency: input.currency.toUpperCase(),
      timezone: input.timezone || 'Africa/Lagos',
      operatingMode: mapOperatingModeToBackend(input.operatingMode),
      primaryStore: {
        name: input.primaryStoreName?.trim() || `${input.businessName.trim()} (Main Store)`,
        ...(input.primaryStoreAddress?.trim()
          ? { address: input.primaryStoreAddress.trim() }
          : {}),
      },
    });

    // Server-side schema + ID token verification (force-refresh token to capture recent email verification)
    const idToken = await fbUser.getIdToken(true);
    const validationRes = await fetch('/api/v1/validation/create-business', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!validationRes.ok) {
      const errBody = (await validationRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (errBody?.error?.message) {
        throw new Error(errBody.error.message);
      }
    }

    const uid = fbUser.uid;
    const email = normalizeEmail(fbUser.email || '');
    const keyId = `onboarding_${uid}_${payload.clientRequestId}`;
    const reqRef = createReferenceId('req');

    // Sync device clock against server time (works on both Express & static Vercel)
    await billingService.syncServerClockAndStatus();

    try {
      const createdMerchant = await runTransaction(db, async (tx) => {
        const idempRef = doc(db, 'idempotency_keys', keyId);
        const idempSnap = await tx.get(idempRef);
        if (idempSnap.exists()) {
          const existingResult = idempSnap.data().result as { merchantId?: string };
          if (existingResult?.merchantId) {
            const existingMerch = await tx.get(doc(db, 'merchants', existingResult.merchantId));
            if (existingMerch.exists()) {
              return existingMerch.data() as MerchantDoc;
            }
          }
        }

        // Read user doc inside the transaction so trialUsedMerchantId is never stale
        const userSnap = await tx.get(doc(db, 'users', uid));
        const userData = userSnap.data() as { trialUsedMerchantId?: string | null } | undefined;
        const alreadyUsedTrial = Boolean(userData?.trialUsedMerchantId);

        const merchantId = createReferenceId('mer');
        const storeId = createReferenceId('str');
        const membershipId = `${merchantId}_${uid}`;
        const displayName =
          state.user?.name || fbUser.displayName || email.split('@')[0] || 'Owner';

        const merchantDocData = {
          merchantId,
          businessName: payload.businessName,
          businessNameNormalized: normalizeText(payload.businessName),
          category: payload.category,
          currency: payload.currency,
          currencyMinorUnits: getCurrencyMinorUnits(payload.currency),
          country: payload.country,
          timezone: payload.timezone,
          operatingMode: payload.operatingMode,
          contact: { email },
          ownerUid: uid,
          status: 'active',
          onboardingComplete: true,
          primaryStoreId: storeId,
          counters: { storeCount: 1, memberCount: 1 },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          schemaVersion: 1,
        };

        const storeDocData = {
          storeId,
          merchantId,
          name: payload.primaryStore.name,
          nameNormalized: normalizeText(payload.primaryStore.name),
          ...(payload.primaryStore.address ? { address: payload.primaryStore.address } : {}),
          isPrimary: true,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdByUid: uid,
          updatedByUid: uid,
        };

        const membershipDocData = {
          membershipId,
          merchantId,
          uid,
          roleId: 'owner',
          permissions: resolvePermissions('owner'),
          storeAccess: 'all',
          storeIds: [],
          status: 'active',
          displayName,
          email,
          joinedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: uid,
        };

        const starterLimits =
          state.plans.find((p) => p.planId === 'starter')?.limits ?? DEFAULT_PLANS[0].limits;
        const preferredCurrency = payload.currency === 'USD' ? 'USD' : 'NGN';
        const serverNowMs = Date.now() + (getStoreState().serverTimeOffsetMs || 0);
        const trialExpiryTs = Timestamp.fromMillis(serverNowMs + 7 * 24 * 60 * 60 * 1000);
        const usageMonth = getCurrentUsageMonth(serverNowMs);
        const adminProfile = state.platformAdminProfile;
        const isAdminFree =
          Boolean(fbUser.emailVerified) &&
          (isBootstrapSuperAdminEmail(email) ||
            Boolean(
              adminProfile &&
                adminProfile.status === 'active' &&
                (adminProfile.role === 'platform_super_admin' ||
                  adminProfile.role === 'billing_admin')
            ));

        tx.set(doc(db, 'merchants', merchantId), merchantDocData);
        tx.set(doc(db, `merchants/${merchantId}/stores`, storeId), storeDocData);
        tx.set(doc(db, 'memberships', membershipId), membershipDocData);
        tx.set(
          doc(db, 'merchant_subscriptions', merchantId),
          isAdminFree
            ? {
                merchantId,
                planId: 'business',
                planVersion: 1,
                planNameSnapshot: 'Platform Admin (Free)',
                state: 'active',
                preferredCurrency,
                preferredInterval: 'monthly',
                provider: 'admin_comp',
                cancelAtPeriodEnd: false,
                comped: true,
                manualOverride: true,
                manualOverrideReason: 'Permanent free workspace access for Platform Admin.',
                lockedLimits: {
                  maxStores: 999,
                  maxStaff: 999,
                  maxProducts: 100000,
                  aiScansPerMonth: 99999,
                },
                aiUsageMonth: usageMonth,
                aiScansUsedThisMonth: 0,
                createdByUid: uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                updatedByUid: uid,
              }
            : alreadyUsedTrial
            ? {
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
                createdByUid: uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                updatedByUid: uid,
              }
            : {
                merchantId,
                planId: 'business',
                planVersion: 1,
                planNameSnapshot: '7-Day Free Trial',
                state: 'trialing',
                preferredCurrency,
                preferredInterval: 'monthly',
                provider: 'none',
                trialStartedAt: serverTimestamp(),
                trialExpiresAt: trialExpiryTs,
                cancelAtPeriodEnd: false,
                lockedLimits: { ...FULL_TRIAL_LIMITS },
                aiUsageMonth: usageMonth,
                aiScansUsedThisMonth: 0,
                createdByUid: uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                updatedByUid: uid,
              }
        );

        const notifId = isAdminFree ? `bnot_admin_${merchantId}` : `bnot_trial_${merchantId}`;
        tx.set(doc(db, 'billing_notifications', notifId), {
          notifId,
          merchantId,
          type: isAdminFree ? 'admin_override' : 'trial_started',
          channel: 'in_app',
          title: isAdminFree
            ? 'Admin workspace unlocked'
            : alreadyUsedTrial
            ? 'Subscription required'
            : '7-day free trial started',
          message: isAdminFree
            ? 'Your Platform Admin merchant workspace is permanently free with full access.'
            : alreadyUsedTrial
            ? 'Your account previously used its 7-day free trial on another workspace. Choose a package on Billing to unlock paid operations.'
            : 'Your 7-day free trial of StickSmart is active with full testing access (up to 10 stores, 25 staff seats, 10,000 products, and 10 voice & assistant uses). No card required.',
          deliveryStatus: 'sent',
          dedupeKey: isAdminFree ? `admin_free_${merchantId}` : `trial_start_${merchantId}`,
          createdAt: serverTimestamp(),
        });

        tx.update(doc(db, 'users', uid), {
          activeMerchantId: merchantId,
          ...(isAdminFree || alreadyUsedTrial ? {} : { trialUsedMerchantId: merchantId }),
          emailVerified: Boolean(fbUser.emailVerified),
          onboarding: {
            state: 'complete',
            merchantId,
            updatedAt: serverTimestamp(),
          },
          updatedAt: serverTimestamp(),
        });
        tx.set(idempRef, {
          keyId,
          scope: 'onboarding',
          uid,
          clientRequestId: payload.clientRequestId,
          status: 'completed',
          result: { merchantId, primaryStoreId: storeId },
          createdAt: serverTimestamp(),
          expiresAt: Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 3600 * 1000)),
        });

        const bizLogId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, bizLogId), {
          logId: bizLogId,
          merchantId,
          storeId,
          actorUid: uid,
          actorRoleId: 'owner',
          action: 'business.created',
          target: { collection: 'merchants', id: merchantId },
          summary: `Created business workspace "${payload.businessName}" (${payload.currency}).`,
          changes: { after: { businessName: payload.businessName, currency: payload.currency } },
          source: 'web',
          requestId: reqRef,
          createdAt: serverTimestamp(),
        });

        const storeLogId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, storeLogId), {
          logId: storeLogId,
          merchantId,
          storeId,
          actorUid: uid,
          actorRoleId: 'owner',
          action: 'store.created',
          target: { collection: 'stores', id: storeId },
          summary: `Created primary store "${payload.primaryStore.name}".`,
          changes: { after: { name: payload.primaryStore.name, isPrimary: true } },
          source: 'web',
          requestId: reqRef,
          createdAt: serverTimestamp(),
        });

        return {
          ...(merchantDocData as unknown as MerchantDoc),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      });

      const uiMerchant = mapMerchantDocToUi(createdMerchant, getStoreState().stores);
      setStoreState((prev) => ({
        ...prev,
        activeMerchantId: uiMerchant.id,
        activeStoreId: createdMerchant.primaryStoreId ?? prev.activeStoreId,
      }));
      subscribeMerchantWorkspaceResources(uiMerchant.id, uid);
      return uiMerchant;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'merchants', auth);
    }
  },

  async switchActiveMerchant(merchantId: string): Promise<void> {
    const state = getStoreState();
    const exists = state.merchants.some((m) => m.id === merchantId);
    if (!exists) return;

    const uid = auth.currentUser?.uid;
    const activeMem = state.memberships.find((m) => m.merchantId === merchantId && m.uid === uid);

    setStoreState((prev) => ({
      ...prev,
      activeMerchantId: merchantId,
      workspaceDataLoaded: false,
      workspaceSyncError: null,
      activeStoreId:
        prev.stores.find((s) => s.merchantId === merchantId && s.status === 'active')?.storeId ?? '',
      products: [],
      sales: [],
      unallocatedSales: [],
      customerPayments: [],
      purchases: [],
      expenses: [],
      refunds: [],
      stockLosses: [],
      supplierDiscrepancies: [],
      supplierReturns: [],
      movements: [],
      stocktakes: [],
      reconciliations: [],
      closeouts: [],
      dailySummaries: [],
      suppliers: [],
      notifications: [],
      merchantSubscription: null,
      serverSubscriptionOverlay: null,
      billingNotifications: [],
      user:
        prev.user && activeMem
          ? {
              ...prev.user,
              role: mapSystemRoleToUiRole(activeMem.roleId),
              systemRoleId: activeMem.roleId,
              permissions: activeMem.permissions,
            }
          : prev.user,
    }));

    if (uid && !state.isDemoMode) {
      subscribeMerchantWorkspaceResources(merchantId, uid);
      try {
        await updateDoc(doc(db, 'users', uid), {
          activeMerchantId: merchantId,
          emailVerified: Boolean(auth.currentUser?.emailVerified),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking UI preference update
      }
    }
  },

  switchActiveStore(storeId: string): void {
    const state = getStoreState();
    const target = state.stores.find((s) => s.storeId === storeId && s.status === 'active');
    if (target) {
      setStoreState((prev) => ({ ...prev, activeStoreId: storeId }));
    }
  },

  async retryWorkspaceSync(): Promise<void> {
    const fbUser = auth.currentUser;
    const merchantId = getStoreState().activeMerchantId;
    if (!fbUser || !merchantId) return;
    setStoreState((prev) => ({
      ...prev,
      workspaceDataLoaded: false,
      workspaceSyncError: null,
    }));
    try {
      await fbUser.reload();
      await fbUser.getIdToken(true);
    } catch {
      // Proceed to resubscribe even if reload fails while offline
    }
    subscribeMerchantWorkspaceResources(merchantId, fbUser.uid, { force: true });
  },

  async fetchPendingInvitationsForCurrentUser(): Promise<InvitationDoc[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email || (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified)) return [];
    try {
      const snaps = await getDocs(
        query(
          collection(db, 'invitations'),
          where('email', '==', normalizeEmail(fbUser.email)),
          where('status', '==', 'pending')
        )
      );
      return snaps.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          ...(raw as unknown as InvitationDoc),
          expiresAt: tsToIso(raw.expiresAt),
          createdAt: tsToIso(raw.createdAt),
          updatedAt: tsToIso(raw.updatedAt),
        };
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'invitations', auth);
    }
  },
};
