// Cohesive Batch 1 Trusted Server Handlers
// Enforces Auth, Email Verification, Membership Authority, Permission Keys, Store Scope,
// Privilege Escalation Ceiling, Idempotency, Atomic Multi-Doc Writes, and Immutable Audit Logs.

import crypto from 'node:crypto';
import {
  AcceptInvitationInputSchema,
  AccountDeletionInputSchema,
  AppDomainError,
  ArchiveStoreInputSchema,
  CreateBusinessInputSchema,
  CreateStoreInputSchema,
  InviteStaffInputSchema,
  OnboardingDraftSaveSchema,
  PERMISSION_KEYS,
  RevokeInvitationInputSchema,
  SuspendOrRemoveMemberInputSchema,
  TransferOwnershipInputSchema,
  UpdateBusinessProfileSchema,
  UpdateStoreInputSchema,
  UserProfileUpdateSchema,
  canAssignRole,
  createReferenceId,
  getCurrencyMinorUnits,
  hasEffectivePermission,
  normalizeEmail,
  normalizeText,
  parseStrictInput,
  resolvePermissions,
  ChangeMemberRoleInputSchema,
  type AuditLogDoc,
  type InvitationDoc,
  type MembershipDoc,
  type MerchantDoc,
  type PermissionKey,
  type StoreDoc,
  type SystemRoleId,
  type UserProfileDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { FoundationRepository, FoundationTransaction } from '../repository';

export interface AuthCallerContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  source?: AuditLogDoc['source'];
  requestId?: string;
}

const RECENT_AUTH_WINDOW_MS = 5 * 60 * 1000;
const INVITATION_EXPIRY_HOURS = 72;

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateSecureInvitationToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
  };
}

function requireAuthenticatedCaller(ctx: AuthCallerContext | null | undefined): AuthCallerContext {
  if (!ctx || !ctx.uid) {
    throw new AppDomainError('UNAUTHENTICATED', 'Sign in to continue.');
  }
  return {
    ...ctx,
    email: normalizeEmail(ctx.email),
    source: ctx.source ?? 'server',
    requestId: ctx.requestId ?? createReferenceId('req'),
  };
}

function requireVerifiedEmail(ctx: AuthCallerContext): AuthCallerContext {
  const authed = requireAuthenticatedCaller(ctx);
  if (!authed.emailVerified) {
    throw new AppDomainError(
      'EMAIL_NOT_VERIFIED',
      'Verify your email address before performing this action.'
    );
  }
  return authed;
}

async function requireActiveMember(
  tx: FoundationTransaction,
  merchantId: string,
  uid: string,
  requiredPermission?: PermissionKey
): Promise<{ merchant: MerchantDoc; membership: MembershipDoc }> {
  const merchant = await tx.getMerchant(merchantId);
  if (!merchant || merchant.status !== 'active') {
    throw new AppDomainError('NOT_FOUND', 'Business workspace could not be found.');
  }
  const membership = await tx.getMembership(merchantId, uid);
  if (!membership || membership.status !== 'active') {
    throw new AppDomainError(
      'PERMISSION_DENIED',
      'You do not have active access to this business workspace.'
    );
  }
  if (
    requiredPermission &&
    !hasEffectivePermission(membership.roleId, membership.permissions, requiredPermission)
  ) {
    throw new AppDomainError(
      'PERMISSION_DENIED',
      'Your role does not permit this action.'
    );
  }
  return { merchant, membership };
}

export class StickSmartFoundationService {
  constructor(private readonly repo: FoundationRepository) {}

  /**
   * Creates or syncs ONLY users/{uid}. Never creates a merchant, store, or sample inventory.
   */
  async registerOrSyncUserProfile(callerCtx: AuthCallerContext): Promise<UserProfileDoc> {
    const caller = requireAuthenticatedCaller(callerCtx);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const existing = await tx.getUser(caller.uid);
      if (existing) {
        if (existing.status === 'deactivated' || existing.status === 'pending_deletion') {
          throw new AppDomainError(
            'ACCOUNT_DEACTIVATED',
            'This account is deactivated or scheduled for deletion.'
          );
        }
        const updated: UserProfileDoc = {
          ...existing,
          email: caller.email || existing.email,
          emailVerified: caller.emailVerified,
          lastLoginAt: now,
          updatedAt: now,
        };
        await tx.setUser(updated);
        return updated;
      }

      const fresh: UserProfileDoc = {
        uid: caller.uid,
        email: caller.email,
        displayName:
          (caller.displayName && caller.displayName.trim()) ||
          caller.email.split('@')[0] ||
          'StickSmart User',
        status: 'active',
        emailVerified: caller.emailVerified,
        activeMerchantId: null,
        onboarding: {
          state: 'not_started',
          updatedAt: now,
        },
        locale: 'en-NG',
        timezone: 'Africa/Lagos',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      await tx.setUser(fresh);
      return fresh;
    });
  }

  async updateUserProfile(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<UserProfileDoc> {
    const caller = requireAuthenticatedCaller(callerCtx);
    const input = parseStrictInput(UserProfileUpdateSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const user = await tx.getUser(caller.uid);
      if (!user) throw new AppDomainError('NOT_FOUND', 'User profile not found.');
      if (user.status !== 'active') {
        throw new AppDomainError('ACCOUNT_DEACTIVATED', 'Account is not active.');
      }

      const updated: UserProfileDoc = {
        ...user,
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        updatedAt: now,
      };
      await tx.setUser(updated);
      return updated;
    });
  }

  async saveOnboardingDraft(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<UserProfileDoc> {
    const caller = requireAuthenticatedCaller(callerCtx);
    const draft = parseStrictInput(OnboardingDraftSaveSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const user = await tx.getUser(caller.uid);
      if (!user) throw new AppDomainError('NOT_FOUND', 'User profile not found.');
      if (user.status !== 'active') {
        throw new AppDomainError('ACCOUNT_DEACTIVATED', 'Account is not active.');
      }

      const updated: UserProfileDoc = {
        ...user,
        onboarding: {
          ...user.onboarding,
          state: user.onboarding.state === 'complete' ? 'complete' : 'in_progress',
          draft,
          updatedAt: now,
        },
        updatedAt: now,
      };
      await tx.setUser(updated);
      return updated;
    });
  }

  /**
   * Atomic & idempotent Business Onboarding (`createBusiness`).
   * Writes: merchant + primary store + owner membership + user update + idempotency key + audit logs.
   * NEVER creates fake/sample products, sales, or stock movements.
   */
  async createBusiness(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<{
    merchant: MerchantDoc;
    primaryStore: StoreDoc;
    membership: MembershipDoc;
    replayed: boolean;
  }> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(CreateBusinessInputSchema, rawInput);
    const keyId = `onboarding_${caller.uid}_${input.clientRequestId}`;
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const user = await tx.getUser(caller.uid);
      if (!user) {
        throw new AppDomainError('NOT_FOUND', 'User account record is missing.');
      }
      if (user.status !== 'active') {
        throw new AppDomainError('ACCOUNT_DEACTIVATED', 'Account is deactivated.');
      }

      const existingKey = await tx.getIdempotencyKey(keyId);
      if (existingKey && existingKey.status === 'completed') {
        const res = existingKey.result as {
          merchantId: string;
          primaryStoreId: string;
        };
        const merchant = await tx.getMerchant(res.merchantId);
        const primaryStore = await tx.getStore(res.merchantId, res.primaryStoreId);
        const membership = await tx.getMembership(res.merchantId, caller.uid);
        if (merchant && primaryStore && membership) {
          return { merchant, primaryStore, membership, replayed: true };
        }
      }

      const merchantId = createReferenceId('mer');
      const storeId = createReferenceId('str');
      const currency = input.currency.toUpperCase();

      const merchant: MerchantDoc = {
        merchantId,
        businessName: input.businessName,
        businessNameNormalized: normalizeText(input.businessName),
        category: input.category,
        currency,
        currencyMinorUnits: getCurrencyMinorUnits(currency),
        country: input.country,
        timezone: input.timezone,
        operatingMode: input.operatingMode,
        contact: {
          ...(input.contactPhone ? { phone: input.contactPhone } : {}),
          ...(input.contactEmail ? { email: input.contactEmail } : { email: caller.email }),
        },
        ownerUid: caller.uid,
        status: 'active',
        onboardingComplete: true,
        primaryStoreId: storeId,
        counters: {
          storeCount: 1,
          memberCount: 1,
        },
        createdAt: now,
        updatedAt: now,
        schemaVersion: 1,
      };

      const primaryStore: StoreDoc = {
        storeId,
        merchantId,
        name: input.primaryStore.name,
        nameNormalized: normalizeText(input.primaryStore.name),
        ...(input.primaryStore.code ? { code: input.primaryStore.code } : {}),
        ...(input.primaryStore.address ? { address: input.primaryStore.address } : {}),
        ...(input.primaryStore.phone ? { phone: input.primaryStore.phone } : {}),
        isPrimary: true,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdByUid: caller.uid,
        updatedByUid: caller.uid,
      };

      const membership: MembershipDoc = {
        membershipId: `${merchantId}_${caller.uid}`,
        merchantId,
        uid: caller.uid,
        roleId: 'owner',
        permissions: resolvePermissions('owner'),
        storeAccess: 'all',
        storeIds: [],
        status: 'active',
        displayName: user.displayName,
        email: caller.email,
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      const updatedUser: UserProfileDoc = {
        ...user,
        activeMerchantId: merchantId,
        onboarding: {
          state: 'complete',
          merchantId,
          updatedAt: now,
        },
        updatedAt: now,
      };

      await tx.setMerchant(merchant);
      await tx.setStore(primaryStore);
      await tx.setMembership(membership);
      await tx.setUser(updatedUser);
      await tx.setIdempotencyKey({
        keyId,
        scope: 'onboarding',
        uid: caller.uid,
        clientRequestId: input.clientRequestId,
        status: 'completed',
        result: { merchantId, primaryStoreId: storeId },
        createdAt: now,
        expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      });

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId,
          storeId,
          actorUid: caller.uid,
          actorRoleId: 'owner',
          action: 'business.created',
          targetCollection: 'merchants',
          targetId: merchantId,
          summary: `Created business workspace "${merchant.businessName}" (${merchant.currency}).`,
          after: { businessName: merchant.businessName, currency: merchant.currency },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId,
          storeId,
          actorUid: caller.uid,
          actorRoleId: 'owner',
          action: 'store.created',
          targetCollection: 'stores',
          targetId: storeId,
          summary: `Created primary store "${primaryStore.name}".`,
          after: { name: primaryStore.name, isPrimary: true },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return { merchant, primaryStore, membership, replayed: false };
    });
  }

  async updateBusinessProfile(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<MerchantDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(UpdateBusinessProfileSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.BUSINESS_MANAGE
      );

      const updated: MerchantDoc = {
        ...merchant,
        ...(input.businessName
          ? {
              businessName: input.businessName,
              businessNameNormalized: normalizeText(input.businessName),
            }
          : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.country ? { country: input.country } : {}),
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.operatingMode ? { operatingMode: input.operatingMode } : {}),
        ...(input.contact ? { contact: { ...merchant.contact, ...input.contact } } : {}),
        updatedAt: now,
      };

      await tx.setMerchant(updated);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'business.updated',
          targetCollection: 'merchants',
          targetId: merchant.merchantId,
          summary: `Updated business profile for "${updated.businessName}".`,
          before: { businessName: merchant.businessName, timezone: merchant.timezone },
          after: { businessName: updated.businessName, timezone: updated.timezone },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );
      return updated;
    });
  }

  async createStore(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<{ store: StoreDoc; replayed: boolean }> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(CreateStoreInputSchema, rawInput);
    const keyId = `store_${caller.uid}_${input.clientRequestId}`;
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STORES_MANAGE
      );

      const existingKey = await tx.getIdempotencyKey(keyId);
      if (existingKey && existingKey.status === 'completed') {
        const res = existingKey.result as { storeId: string };
        const existingStore = await tx.getStore(merchant.merchantId, res.storeId);
        if (existingStore) return { store: existingStore, replayed: true };
      }

      const existingStores = await tx.listStoresForMerchant(merchant.merchantId);
      const nameNormalized = normalizeText(input.name);
      if (existingStores.some((s) => s.status === 'active' && s.nameNormalized === nameNormalized)) {
        throw new AppDomainError('CONFLICT', 'An active store with this name already exists.', {
          fields: { name: 'Store name must be unique within your business.' },
        });
      }

      const storeId = createReferenceId('str');
      const store: StoreDoc = {
        storeId,
        merchantId: merchant.merchantId,
        name: input.name,
        nameNormalized,
        ...(input.code ? { code: input.code } : {}),
        ...(input.address ? { address: input.address } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
        isPrimary: false,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdByUid: caller.uid,
        updatedByUid: caller.uid,
      };

      const activeCount = existingStores.filter((s) => s.status === 'active').length;
      await tx.setStore(store);
      await tx.setMerchant({
        ...merchant,
        counters: {
          ...merchant.counters,
          storeCount: activeCount + 1,
        },
        updatedAt: now,
      });
      await tx.setIdempotencyKey({
        keyId,
        scope: 'store',
        uid: caller.uid,
        clientRequestId: input.clientRequestId,
        status: 'completed',
        result: { storeId },
        createdAt: now,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      });
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          storeId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'store.created',
          targetCollection: 'stores',
          targetId: storeId,
          summary: `Added store "${store.name}".`,
          after: { name: store.name },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return { store, replayed: false };
    });
  }

  async updateStore(callerCtx: AuthCallerContext, rawInput: unknown): Promise<StoreDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(UpdateStoreInputSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STORES_MANAGE
      );

      const current = await tx.getStore(merchant.merchantId, input.storeId);
      if (!current) throw new AppDomainError('NOT_FOUND', 'Store not found.');

      const nameNormalized = normalizeText(input.name);
      const siblingStores = await tx.listStoresForMerchant(merchant.merchantId);
      if (
        siblingStores.some(
          (s) => s.storeId !== current.storeId && s.status === 'active' && s.nameNormalized === nameNormalized
        )
      ) {
        throw new AppDomainError('CONFLICT', 'Another active store already uses that name.', {
          fields: { name: 'Store name must be unique.' },
        });
      }

      const updated: StoreDoc = {
        ...current,
        name: input.name,
        nameNormalized,
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        updatedAt: now,
        updatedByUid: caller.uid,
      };
      await tx.setStore(updated);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          storeId: updated.storeId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'store.updated',
          targetCollection: 'stores',
          targetId: updated.storeId,
          summary: `Updated store "${updated.name}".`,
          before: { name: current.name },
          after: { name: updated.name },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );
      return updated;
    });
  }

  async archiveStore(callerCtx: AuthCallerContext, rawInput: unknown): Promise<StoreDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(ArchiveStoreInputSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STORES_MANAGE
      );

      const stores = await tx.listStoresForMerchant(merchant.merchantId);
      const target = stores.find((s) => s.storeId === input.storeId);
      if (!target) throw new AppDomainError('NOT_FOUND', 'Store not found.');

      const activeStores = stores.filter((s) => s.status === 'active');
      if (target.isPrimary || activeStores.length <= 1) {
        throw new AppDomainError(
          'LAST_ACTIVE_STORE_BLOCKED',
          'You cannot archive the primary or last remaining active store.'
        );
      }

      const archived: StoreDoc = {
        ...target,
        status: 'archived',
        updatedAt: now,
        updatedByUid: caller.uid,
      };
      await tx.setStore(archived);
      await tx.setMerchant({
        ...merchant,
        counters: {
          ...merchant.counters,
          storeCount: activeStores.length - 1,
        },
        updatedAt: now,
      });
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          storeId: archived.storeId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'store.archived',
          targetCollection: 'stores',
          targetId: archived.storeId,
          summary: `Archived store "${archived.name}".`,
          before: { status: 'active' },
          after: { status: 'archived' },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );
      return archived;
    });
  }

  async inviteStaff(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<{ invitation: InvitationDoc; rawToken: string; replayed: boolean }> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(InviteStaffInputSchema, rawInput);
    const now = new Date().toISOString();
    const keyId = `invitation_${caller.uid}_${input.clientRequestId}`;

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STAFF_MANAGE
      );

      const existingKey = await tx.getIdempotencyKey(keyId);
      if (existingKey && existingKey.status === 'completed') {
        const res = existingKey.result as { invitationId: string };
        const existingInvite = await tx.getInvitation(res.invitationId);
        if (existingInvite) {
          return { invitation: existingInvite, rawToken: '', replayed: true };
        }
      }

      const roleCheck = canAssignRole(membership.roleId, input.roleId, membership.permissions);
      if (!roleCheck.allowed) {
        throw new AppDomainError('PERMISSION_DENIED', roleCheck.reason ?? 'Cannot assign this role.');
      }

      // Verify store IDs belong to active stores of this merchant
      if (input.storeAccess === 'selected') {
        const stores = await tx.listStoresForMerchant(merchant.merchantId);
        const activeIds = new Set(stores.filter((s) => s.status === 'active').map((s) => s.storeId));
        for (const sid of input.storeIds) {
          if (!activeIds.has(sid)) {
            throw new AppDomainError('VALIDATION_ERROR', 'Selected store does not belong to this business.', {
              fields: { storeIds: `Store ${sid} is invalid or archived.` },
            });
          }
        }
      }

      // Check existing active membership by email
      const currentMembers = await tx.listMembershipsForMerchant(merchant.merchantId);
      if (currentMembers.some((m) => m.status === 'active' && m.email === input.email)) {
        throw new AppDomainError('CONFLICT', 'This user is already an active member of your team.');
      }

      // Revoke prior pending invitations for the same email
      const invites = await tx.listInvitationsForMerchant(merchant.merchantId);
      for (const prev of invites) {
        if (prev.status === 'pending' && prev.email === input.email) {
          await tx.setInvitation({
            ...prev,
            status: 'revoked',
            updatedAt: now,
          });
        }
      }

      const invitationId = createReferenceId('inv');
      const { rawToken, tokenHash } = generateSecureInvitationToken();
      const invitation: InvitationDoc = {
        invitationId,
        merchantId: merchant.merchantId,
        merchantName: merchant.businessName,
        email: input.email,
        roleId: input.roleId,
        storeAccess: input.storeAccess,
        storeIds: input.storeAccess === 'all' ? [] : input.storeIds,
        tokenHash,
        status: 'pending',
        ...(input.note ? { note: input.note } : {}),
        expiresAt: new Date(Date.now() + INVITATION_EXPIRY_HOURS * 3600 * 1000).toISOString(),
        invitedByUid: caller.uid,
        createdAt: now,
        updatedAt: now,
      };

      await tx.setInvitation(invitation);
      await tx.setIdempotencyKey({
        keyId,
        scope: 'invitation',
        uid: caller.uid,
        clientRequestId: input.clientRequestId,
        status: 'completed',
        result: { invitationId },
        createdAt: now,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      });
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'staff.invited',
          targetCollection: 'invitations',
          targetId: invitationId,
          summary: `Invited ${invitation.email} as ${invitation.roleId}.`,
          after: { email: invitation.email, roleId: invitation.roleId, storeAccess: invitation.storeAccess },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return { invitation, rawToken, replayed: false };
    });
  }

  async acceptInvitation(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<{ membership: MembershipDoc; invitation: InvitationDoc }> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(AcceptInvitationInputSchema, rawInput);
    const now = new Date().toISOString();
    const presentedHash = hashInvitationToken(input.token);

    return this.repo.runTransaction(async (tx) => {
      const invitation = await tx.getInvitation(input.invitationId);
      if (!invitation) {
        throw new AppDomainError('NOT_FOUND', 'Invitation not found.');
      }
      if (invitation.status === 'revoked') {
        throw new AppDomainError('INVITATION_REVOKED', 'This invitation was revoked by your business owner.');
      }
      if (invitation.status !== 'pending') {
        throw new AppDomainError('CONFLICT', 'This invitation has already been used.');
      }
      if (Date.parse(invitation.expiresAt) <= Date.now()) {
        await tx.setInvitation({ ...invitation, status: 'expired', updatedAt: now });
        throw new AppDomainError('INVITATION_EXPIRED', 'This invitation link has expired.');
      }
      if (invitation.tokenHash !== presentedHash) {
        throw new AppDomainError('INVALID_TOKEN', 'Invitation verification token is invalid.');
      }
      if (invitation.email !== caller.email) {
        throw new AppDomainError(
          'INVITATION_EMAIL_MISMATCH',
          'Signed-in account email does not match the invited email address.'
        );
      }

      const merchant = await tx.getMerchant(invitation.merchantId);
      if (!merchant || merchant.status !== 'active') {
        throw new AppDomainError('NOT_FOUND', 'Business workspace is no longer active.');
      }

      let user = await tx.getUser(caller.uid);
      if (!user) {
        user = {
          uid: caller.uid,
          email: caller.email,
          displayName: caller.displayName || caller.email.split('@')[0],
          status: 'active',
          emailVerified: true,
          activeMerchantId: merchant.merchantId,
          onboarding: { state: 'complete', merchantId: merchant.merchantId, updatedAt: now },
          createdAt: now,
          updatedAt: now,
        };
      } else if (!user.activeMerchantId) {
        user = {
          ...user,
          activeMerchantId: merchant.merchantId,
          onboarding:
            user.onboarding.state === 'complete'
              ? user.onboarding
              : { state: 'complete', merchantId: merchant.merchantId, updatedAt: now },
          updatedAt: now,
        };
      }

      const membership: MembershipDoc = {
        membershipId: `${merchant.merchantId}_${caller.uid}`,
        merchantId: merchant.merchantId,
        uid: caller.uid,
        roleId: invitation.roleId,
        permissions: resolvePermissions(invitation.roleId),
        storeAccess: invitation.storeAccess,
        storeIds: invitation.storeIds,
        status: 'active',
        displayName: user.displayName,
        email: caller.email,
        invitedByUid: invitation.invitedByUid,
        invitationId: invitation.invitationId,
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      const acceptedInvite: InvitationDoc = {
        ...invitation,
        status: 'accepted',
        acceptedByUid: caller.uid,
        acceptedAt: now,
        updatedAt: now,
      };

      const members = await tx.listMembershipsForMerchant(merchant.merchantId);
      const existingActive = members.filter(
        (m) => m.status === 'active' && m.uid !== caller.uid
      ).length;

      await tx.setUser(user);
      await tx.setMembership(membership);
      await tx.setInvitation(acceptedInvite);
      await tx.setMerchant({
        ...merchant,
        counters: {
          ...merchant.counters,
          memberCount: existingActive + 1,
        },
        updatedAt: now,
      });
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'staff.invitation_accepted',
          targetCollection: 'memberships',
          targetId: membership.membershipId,
          summary: `${caller.email} accepted staff invitation as ${membership.roleId}.`,
          after: { roleId: membership.roleId, email: caller.email },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return { membership, invitation: acceptedInvite };
    });
  }

  async revokeInvitation(callerCtx: AuthCallerContext, rawInput: unknown): Promise<InvitationDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(RevokeInvitationInputSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STAFF_MANAGE
      );
      const inv = await tx.getInvitation(input.invitationId);
      if (!inv || inv.merchantId !== merchant.merchantId) {
        throw new AppDomainError('NOT_FOUND', 'Invitation not found.');
      }
      if (inv.status !== 'pending') {
        throw new AppDomainError('CONFLICT', 'Only pending invitations can be revoked.');
      }

      const revoked: InvitationDoc = { ...inv, status: 'revoked', updatedAt: now };
      await tx.setInvitation(revoked);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: membership.roleId,
          action: 'staff.invitation_revoked',
          targetCollection: 'invitations',
          targetId: revoked.invitationId,
          summary: `Revoked pending invitation for ${revoked.email}.`,
          before: { status: 'pending' },
          after: { status: 'revoked' },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );
      return revoked;
    });
  }

  async changeMemberRole(callerCtx: AuthCallerContext, rawInput: unknown): Promise<MembershipDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(ChangeMemberRoleInputSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership: actorMembership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STAFF_MANAGE
      );

      if (input.targetUid === caller.uid) {
        throw new AppDomainError('FORBIDDEN', 'You cannot change your own role.');
      }

      const targetMembership = await tx.getMembership(merchant.merchantId, input.targetUid);
      if (!targetMembership || targetMembership.status === 'removed') {
        throw new AppDomainError('NOT_FOUND', 'Team member not found.');
      }
      if (targetMembership.roleId === 'owner') {
        throw new AppDomainError(
          'FORBIDDEN',
          'Owner role cannot be overwritten directly. Use Transfer Ownership instead.'
        );
      }

      const roleCheck = canAssignRole(
        actorMembership.roleId,
        input.roleId,
        actorMembership.permissions
      );
      if (!roleCheck.allowed) {
        throw new AppDomainError('PERMISSION_DENIED', roleCheck.reason ?? 'Cannot assign this role.');
      }

      const nextPermissions = resolvePermissions(
        input.roleId,
        undefined,
        input.permissionOverrides
      );

      // Ensure actor cannot grant overrides outside actor's own effective permissions (unless owner)
      if (actorMembership.roleId !== 'owner') {
        const actorSet = new Set(actorMembership.permissions);
        if (nextPermissions.some((p) => !actorSet.has(p))) {
          throw new AppDomainError(
            'PERMISSION_DENIED',
            'You cannot grant permissions you do not hold.'
          );
        }
      }

      const updated: MembershipDoc = {
        ...targetMembership,
        roleId: input.roleId,
        permissions: nextPermissions,
        ...(input.permissionOverrides ? { permissionOverrides: input.permissionOverrides } : {}),
        storeAccess: input.storeAccess,
        storeIds: input.storeAccess === 'all' ? [] : input.storeIds,
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      await tx.setMembership(updated);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: actorMembership.roleId,
          action: 'staff.role_changed',
          targetCollection: 'memberships',
          targetId: updated.membershipId,
          summary: `Changed ${updated.email} role from ${targetMembership.roleId} to ${updated.roleId}.`,
          before: {
            roleId: targetMembership.roleId,
            storeAccess: targetMembership.storeAccess,
          },
          after: {
            roleId: updated.roleId,
            storeAccess: updated.storeAccess,
          },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return updated;
    });
  }

  async suspendOrRemoveMember(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<MembershipDoc> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(SuspendOrRemoveMemberInputSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership: actorMembership } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid,
        PERMISSION_KEYS.STAFF_MANAGE
      );

      if (input.targetUid === caller.uid) {
        throw new AppDomainError('FORBIDDEN', 'You cannot suspend or remove your own account here.');
      }

      const target = await tx.getMembership(merchant.merchantId, input.targetUid);
      if (!target) {
        throw new AppDomainError('NOT_FOUND', 'Team member not found.');
      }
      if (target.roleId === 'owner') {
        throw new AppDomainError('FORBIDDEN', 'The business Owner cannot be suspended or removed.');
      }

      const nextStatus: MembershipDoc['status'] =
        input.action === 'suspend'
          ? 'suspended'
          : input.action === 'reinstate'
          ? 'active'
          : 'removed';

      const updated: MembershipDoc = {
        ...target,
        status: nextStatus,
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      await tx.setMembership(updated);

      const members = await tx.listMembershipsForMerchant(merchant.merchantId);
      const activeCount = members.filter((m) => m.status === 'active').length;
      await tx.setMerchant({
        ...merchant,
        counters: { ...merchant.counters, memberCount: Math.max(1, activeCount) },
        updatedAt: now,
      });

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: actorMembership.roleId,
          action: `staff.${input.action}`,
          targetCollection: 'memberships',
          targetId: updated.membershipId,
          summary: `${input.action} applied to ${updated.email}.`,
          before: { status: target.status },
          after: { status: updated.status },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return updated;
    });
  }

  async transferOwnership(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<{ merchant: MerchantDoc; newOwner: MembershipDoc; previousOwner: MembershipDoc }> {
    const caller = requireVerifiedEmail(callerCtx);
    const input = parseStrictInput(TransferOwnershipInputSchema, rawInput);
    const now = new Date().toISOString();

    if (Date.now() - input.recentAuthTimestampMs > RECENT_AUTH_WINDOW_MS) {
      throw new AppDomainError(
        'RECENT_AUTH_REQUIRED',
        'Please re-authenticate before transferring business ownership.'
      );
    }

    return this.repo.runTransaction(async (tx) => {
      const { merchant, membership: currentOwner } = await requireActiveMember(
        tx,
        input.merchantId,
        caller.uid
      );

      if (currentOwner.roleId !== 'owner' || merchant.ownerUid !== caller.uid) {
        throw new AppDomainError('FORBIDDEN', 'Only the current Owner can transfer ownership.');
      }

      if (input.targetUid === caller.uid) {
        throw new AppDomainError('VALIDATION_ERROR', 'Choose another active team member as the new owner.');
      }

      if (
        normalizeText(input.confirmationPhrase) !== normalizeText(merchant.businessName) &&
        input.confirmationPhrase.trim().toUpperCase() !== 'TRANSFER OWNERSHIP'
      ) {
        throw new AppDomainError(
          'VALIDATION_ERROR',
          'Confirmation text must match your business name or TRANSFER OWNERSHIP.'
        );
      }

      const candidate = await tx.getMembership(merchant.merchantId, input.targetUid);
      if (!candidate || candidate.status !== 'active') {
        throw new AppDomainError('NOT_FOUND', 'Target user must be an active member of this business.');
      }

      const newOwner: MembershipDoc = {
        ...candidate,
        roleId: 'owner',
        permissions: resolvePermissions('owner'),
        storeAccess: 'all',
        storeIds: [],
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      const previousOwner: MembershipDoc = {
        ...currentOwner,
        roleId: 'administrator',
        permissions: resolvePermissions('administrator'),
        updatedAt: now,
        updatedByUid: caller.uid,
      };

      const updatedMerchant: MerchantDoc = {
        ...merchant,
        ownerUid: candidate.uid,
        updatedAt: now,
      };

      await tx.setMembership(newOwner);
      await tx.setMembership(previousOwner);
      await tx.setMerchant(updatedMerchant);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: merchant.merchantId,
          actorUid: caller.uid,
          actorRoleId: 'owner',
          action: 'business.ownership_transferred',
          targetCollection: 'merchants',
          targetId: merchant.merchantId,
          summary: `Transferred business ownership from ${currentOwner.email} to ${candidate.email}.`,
          before: { ownerUid: currentOwner.uid },
          after: { ownerUid: candidate.uid },
          source: caller.source ?? 'server',
          requestId: caller.requestId!,
          createdAt: now,
        })
      );

      return { merchant: updatedMerchant, newOwner, previousOwner };
    });
  }

  async deactivateAccount(callerCtx: AuthCallerContext): Promise<UserProfileDoc> {
    const caller = requireAuthenticatedCaller(callerCtx);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const user = await tx.getUser(caller.uid);
      if (!user) throw new AppDomainError('NOT_FOUND', 'User profile not found.');

      const updated: UserProfileDoc = {
        ...user,
        status: 'deactivated',
        updatedAt: now,
      };
      await tx.setUser(updated);
      return updated;
    });
  }

  async requestAccountDeletion(
    callerCtx: AuthCallerContext,
    rawInput: unknown
  ): Promise<UserProfileDoc> {
    const caller = requireAuthenticatedCaller(callerCtx);
    const input = parseStrictInput(AccountDeletionInputSchema, rawInput);
    const now = new Date().toISOString();

    if (Date.now() - input.recentAuthTimestampMs > RECENT_AUTH_WINDOW_MS) {
      throw new AppDomainError(
        'RECENT_AUTH_REQUIRED',
        'For security, verify your password again before deleting your account.'
      );
    }

    return this.repo.runTransaction(async (tx) => {
      const user = await tx.getUser(caller.uid);
      if (!user) throw new AppDomainError('NOT_FOUND', 'User profile not found.');

      const ownedMerchants = await tx.listMerchantsOwnedBy(caller.uid);
      if (ownedMerchants.length > 0) {
        throw new AppDomainError(
          'SOLE_OWNER_BLOCKED',
          `Transfer ownership of "${ownedMerchants[0].businessName}" before deleting your account.`
        );
      }

      const updated: UserProfileDoc = {
        ...user,
        status: 'pending_deletion',
        updatedAt: now,
      };
      await tx.setUser(updated);
      return updated;
    });
  }
}

export type AssignableRole = Exclude<SystemRoleId, 'owner'>;
