import {
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  collection,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, sha256Hex } from '../firebase';
import { REQUIRE_EMAIL_VERIFICATION } from '../features/auth/authFlags';
import {
  AcceptInvitationInputSchema,
  AppDomainError,
  canAssignRole,
  ChangeMemberRoleInputSchema,
  createReferenceId,
  InviteStaffInputSchema,
  mapSystemRoleToUiRole,
  mapUiRoleToSystemRole,
  normalizeEmail,
  normalizeText,
  parseStrictInput,
  resolvePermissions,
  RevokeInvitationInputSchema,
  SuspendOrRemoveMemberInputSchema,
  TransferOwnershipInputSchema,
  type InvitationDoc,
  type MembershipDoc,
  type SystemRoleId,
} from '../shared';
import { authService, getAuthIdToken, tsToIso } from './authService';
import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { TeamMember, UserRole } from '../types';

export interface InviteTeamResult {
  invitationId: string;
  inviteLink: string;
  email: string;
  roleId: Exclude<SystemRoleId, 'owner'>;
}

export const teamService = {
  async listTeam(merchantId: string): Promise<TeamMember[]> {
    const state = getStoreState();
    if (state.isDemoMode) {
      await simulateDelay(100);
      return state.team.filter((t) => t.merchantId === merchantId);
    }
    return state.team.filter((t) => t.merchantId === merchantId);
  },

  async inviteMember(
    merchantId: string,
    input: {
      contact: string;
      role?: UserRole;
      roleId?: Exclude<SystemRoleId, 'owner'>;
      storeAccess?: 'all' | 'selected';
      storeIds?: string[];
      note?: string;
    }
  ): Promise<InviteTeamResult> {
    const state = getStoreState();
    const resolvedRoleId: Exclude<SystemRoleId, 'owner'> =
      input.roleId ??
      (input.role ? (mapUiRoleToSystemRole(input.role) as Exclude<SystemRoleId, 'owner'>) : 'cashier');

    if (state.isDemoMode) {
      await simulateDelay(160);
      if (!input.contact.trim()) {
        throw new Error('Enter a valid email address.');
      }
      const created: TeamMember = {
        id: `tm_${Date.now()}`,
        merchantId,
        name: input.contact.includes('@') ? input.contact.split('@')[0] : input.contact.trim(),
        contact: input.contact.trim(),
        role: input.role ?? mapSystemRoleToUiRole(resolvedRoleId),
        systemRoleId: resolvedRoleId,
        storeAccess: input.storeAccess ?? 'all',
        storeIds: input.storeIds ?? [],
        status: 'Pending invitation',
        invitedNote: input.note?.trim() || undefined,
        joinedAt: new Date().toISOString(),
      };
      setStoreState((prev) => ({
        ...prev,
        team: [...prev.team, created],
      }));
      return {
        invitationId: created.id,
        inviteLink: `${window.location.origin}/accept-invite?invitationId=${created.id}&token=demo`,
        email: created.contact,
        roleId: resolvedRoleId,
      };
    }

    const fbUser = auth.currentUser;
    if (!fbUser || (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified)) {
      throw new AppDomainError(
        'EMAIL_NOT_VERIFIED',
        'Verify your email address before inviting team members.'
      );
    }
    billingService.assertWithinQuota(merchantId, 'staff');

    const payload = parseStrictInput(InviteStaffInputSchema, {
      clientRequestId: createReferenceId('invreq'),
      merchantId,
      email: input.contact,
      roleId: resolvedRoleId,
      storeAccess: input.storeAccess ?? 'all',
      storeIds: input.storeAccess === 'selected' ? input.storeIds ?? [] : [],
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    });

    const actorMem = state.memberships.find((m) => m.merchantId === merchantId && m.uid === fbUser.uid);
    if (!actorMem) {
      throw new AppDomainError('PERMISSION_DENIED', 'Active membership is required to invite staff.');
    }
    const check = canAssignRole(actorMem.roleId, payload.roleId, actorMem.permissions);
    if (!check.allowed) {
      throw new AppDomainError('PERMISSION_DENIED', check.reason ?? 'Role assignment not permitted.');
    }

    // Mint cryptographic raw token + SHA-256 hash on Express server when available;
    // on static hosting (e.g., Vercel where /api/v1/* returns 404), mint via Web Crypto
    // so only the SHA-256 hash is ever stored in Firestore.
    let rawToken = '';
    let tokenHash = '';
    try {
      const idToken = await getAuthIdToken();
      const prepRes = await fetch('/api/v1/invitations/prepare', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
      const contentType = prepRes.headers.get('content-type') || '';
      if (prepRes.status !== 404 && contentType.includes('application/json')) {
        const prepJson = (await prepRes.json()) as {
          ok: boolean;
          data?: { rawToken: string; tokenHash: string; expiresAt: string };
          error?: { message: string };
        };
        if (!prepRes.ok || !prepJson.ok || !prepJson.data) {
          throw new Error(prepJson.error?.message || 'Unable to generate secure invitation link.');
        }
        rawToken = prepJson.data.rawToken;
        tokenHash = prepJson.data.tokenHash;
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('fetch') && !(err instanceof SyntaxError)) {
        throw err;
      }
    }

    if (!rawToken || !tokenHash) {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      rawToken = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      tokenHash = await sha256Hex(rawToken);
    }
    const merchantName =
      state.merchants.find((m) => m.id === merchantId)?.name ?? 'Sticksmartix Business';
    const invitationId = createReferenceId('inv');

    try {
      // Check existing prior pending invites for this email and revoke cleanly inside transaction
      const priorSnaps = await getDocs(
        query(
          collection(db, 'invitations'),
          where('merchantId', '==', merchantId),
          where('email', '==', payload.email),
          where('status', '==', 'pending')
        )
      );

      await runTransaction(db, async (tx) => {
        for (const pDoc of priorSnaps.docs) {
          tx.update(pDoc.ref, {
            status: 'revoked',
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(db, 'invitations', invitationId), {
          invitationId,
          merchantId,
          merchantName,
          email: payload.email,
          roleId: payload.roleId,
          storeAccess: payload.storeAccess,
          storeIds: payload.storeIds,
          tokenHash,
          status: 'pending',
          ...(payload.note ? { note: payload.note } : {}),
          expiresAt: Timestamp.fromDate(new Date(Date.now() + 72 * 3600 * 1000)),
          invitedByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, logId), {
          logId,
          merchantId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem.roleId,
          action: 'staff.invited',
          target: { collection: 'invitations', id: invitationId },
          summary: `Invited ${payload.email} as ${payload.roleId}.`,
          changes: { after: { email: payload.email, roleId: payload.roleId } },
          source: 'web',
          requestId: payload.clientRequestId,
          createdAt: serverTimestamp(),
        });
      });

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      return {
        invitationId,
        inviteLink: `${origin}/accept-invite?invitationId=${encodeURIComponent(invitationId)}&token=${encodeURIComponent(rawToken)}`,
        email: payload.email,
        roleId: payload.roleId,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'invitations', auth);
    }
  },

  async acceptInvitation(invitationId: string, token: string): Promise<{ merchantId: string }> {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      throw new AppDomainError('UNAUTHENTICATED', 'Sign in first to accept this invitation.');
    }
    await fbUser.reload();
    if (!fbUser.email || (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified)) {
      throw new AppDomainError(
        'EMAIL_NOT_VERIFIED',
        'Verify your email address before accepting a staff invitation.'
      );
    }

    const input = parseStrictInput(AcceptInvitationInputSchema, { invitationId, token });
    const invRef = doc(db, 'invitations', input.invitationId);

    try {
      const invSnap = await getDoc(invRef);
      if (!invSnap.exists()) {
        throw new AppDomainError('NOT_FOUND', 'Invitation not found.');
      }
      const inv = invSnap.data() as Record<string, unknown>;
      const status = String(inv.status || '');
      if (status === 'revoked') {
        throw new AppDomainError('INVITATION_REVOKED', 'This invitation has been revoked.');
      }
      if (status !== 'pending') {
        throw new AppDomainError('CONFLICT', 'This invitation has already been accepted.');
      }
      const expiresIso = tsToIso(inv.expiresAt);
      if (Date.parse(expiresIso) <= Date.now()) {
        throw new AppDomainError('INVITATION_EXPIRED', 'This invitation link has expired.');
      }
      if (normalizeEmail(String(inv.email || '')) !== normalizeEmail(fbUser.email)) {
        throw new AppDomainError(
          'INVITATION_EMAIL_MISMATCH',
          'Signed-in account email does not match the invited address.'
        );
      }

      const presentedHash = await sha256Hex(input.token);
      if (presentedHash !== inv.tokenHash) {
        throw new AppDomainError('INVALID_TOKEN', 'This invitation link token is invalid.');
      }

      const merchantId = String(inv.merchantId);
      const roleId = String(inv.roleId) as Exclude<SystemRoleId, 'owner'>;
      const storeAccess = (inv.storeAccess as 'all' | 'selected') || 'all';
      const storeIds = Array.isArray(inv.storeIds) ? (inv.storeIds as string[]) : [];
      const membershipId = `${merchantId}_${fbUser.uid}`;
      const displayName = fbUser.displayName || fbUser.email.split('@')[0];

      await runTransaction(db, async (tx) => {
        const freshInv = await tx.get(invRef);
        if (!freshInv.exists() || freshInv.data().status !== 'pending') {
          throw new AppDomainError('CONFLICT', 'Invitation is no longer pending.');
        }

        const membershipPayload = {
          membershipId,
          merchantId,
          uid: fbUser.uid,
          roleId,
          permissions: resolvePermissions(roleId),
          storeAccess,
          storeIds,
          status: 'active',
          displayName,
          email: normalizeEmail(fbUser.email!),
          invitedByUid: String(inv.invitedByUid),
          invitationId: input.invitationId,
          joinedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        };

        tx.set(doc(db, 'memberships', membershipId), membershipPayload);
        tx.update(invRef, {
          status: 'accepted',
          acceptedByUid: fbUser.uid,
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'users', fbUser.uid), {
          activeMerchantId: merchantId,
          emailVerified: Boolean(fbUser.emailVerified),
          onboarding: {
            state: 'complete',
            merchantId,
            updatedAt: serverTimestamp(),
          },
          updatedAt: serverTimestamp(),
        });

        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, logId), {
          logId,
          merchantId,
          actorUid: fbUser.uid,
          actorRoleId: roleId,
          action: 'staff.invitation_accepted',
          target: { collection: 'memberships', id: membershipId },
          summary: `${normalizeEmail(fbUser.email!)} accepted invitation as ${roleId}.`,
          changes: { after: { roleId, status: 'active' } },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });

      return { merchantId };
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.WRITE, `invitations/${invitationId}`, auth);
    }
  },

  async revokeInvitation(merchantId: string, invitationId: string): Promise<void> {
    if (getStoreState().isDemoMode) {
      setStoreState((prev) => ({
        ...prev,
        team: prev.team.filter((t) => t.id !== invitationId),
      }));
      return;
    }
    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    const input = parseStrictInput(RevokeInvitationInputSchema, { merchantId, invitationId });
    const actorMem = getStoreState().memberships.find(
      (m) => m.merchantId === merchantId && m.uid === fbUser.uid
    );
    try {
      await runTransaction(db, async (tx) => {
        tx.update(doc(db, 'invitations', input.invitationId), {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, logId), {
          logId,
          merchantId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: 'staff.invitation_revoked',
          target: { collection: 'invitations', id: input.invitationId },
          summary: `Revoked pending staff invitation.`,
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `invitations/${invitationId}`, auth);
    }
  },

  async updateMemberRole(
    memberId: string,
    roleOrId: UserRole | Exclude<SystemRoleId, 'owner'>,
    options?: { storeAccess?: 'all' | 'selected'; storeIds?: string[] }
  ): Promise<void> {
    const state = getStoreState();
    const mappedSystemRole = (
      ['administrator', 'manager', 'cashier', 'inventory_staff'].includes(roleOrId)
        ? roleOrId
        : mapUiRoleToSystemRole(roleOrId as UserRole)
    ) as Exclude<SystemRoleId, 'owner'>;

    if (state.isDemoMode) {
      await simulateDelay(140);
      setStoreState((prev) => ({
        ...prev,
        team: prev.team.map((m) =>
          m.id === memberId
            ? {
                ...m,
                role: mapSystemRoleToUiRole(mappedSystemRole),
                systemRoleId: mappedSystemRole,
                ...(options?.storeAccess ? { storeAccess: options.storeAccess } : {}),
                ...(options?.storeIds ? { storeIds: options.storeIds } : {}),
              }
            : m
        ),
      }));
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    const targetMember = state.team.find((t) => t.id === memberId);
    if (!targetMember || !targetMember.uid) {
      throw new AppDomainError('NOT_FOUND', 'Team member not found.');
    }
    billingService.assertWritable(targetMember.merchantId, 'update team member roles');

    const input = parseStrictInput(ChangeMemberRoleInputSchema, {
      merchantId: targetMember.merchantId,
      targetUid: targetMember.uid,
      roleId: mappedSystemRole,
      storeAccess: options?.storeAccess ?? targetMember.storeAccess ?? 'all',
      storeIds: options?.storeIds ?? targetMember.storeIds ?? [],
    });

    const actorMem = state.memberships.find(
      (m) => m.merchantId === input.merchantId && m.uid === fbUser.uid
    );
    if (!actorMem) {
      throw new AppDomainError('PERMISSION_DENIED', 'Active membership required.');
    }
    const roleCheck = canAssignRole(actorMem.roleId, input.roleId, actorMem.permissions);
    if (!roleCheck.allowed) {
      throw new AppDomainError('PERMISSION_DENIED', roleCheck.reason ?? 'Not permitted.');
    }

    const nextPermissions = resolvePermissions(input.roleId);
    try {
      await runTransaction(db, async (tx) => {
        tx.update(doc(db, 'memberships', memberId), {
          roleId: input.roleId,
          permissions: nextPermissions,
          storeAccess: input.storeAccess,
          storeIds: input.storeAccess === 'all' ? [] : input.storeIds,
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${input.merchantId}/audit_logs`, logId), {
          logId,
          merchantId: input.merchantId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem.roleId,
          action: 'staff.role_changed',
          target: { collection: 'memberships', id: memberId },
          summary: `Changed ${targetMember.contact} role to ${input.roleId}.`,
          changes: {
            before: { roleId: targetMember.systemRoleId },
            after: { roleId: input.roleId, storeAccess: input.storeAccess },
          },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `memberships/${memberId}`, auth);
    }
  },

  async suspendOrRemoveMember(
    memberId: string,
    action: 'suspend' | 'reinstate' | 'remove'
  ): Promise<void> {
    const state = getStoreState();
    if (state.isDemoMode) {
      await simulateDelay(140);
      setStoreState((prev) => ({
        ...prev,
        team:
          action === 'remove'
            ? prev.team.filter((m) => m.id !== memberId)
            : prev.team.map((m) =>
                m.id === memberId
                  ? { ...m, status: action === 'suspend' ? 'Suspended' : 'Active' }
                  : m
              ),
      }));
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    const target = state.team.find((t) => t.id === memberId);
    if (!target || !target.uid) throw new AppDomainError('NOT_FOUND', 'Team member not found.');
    billingService.assertWritable(target.merchantId, 'manage team access');

    const input = parseStrictInput(SuspendOrRemoveMemberInputSchema, {
      merchantId: target.merchantId,
      targetUid: target.uid,
      action,
    });
    const actorMem = state.memberships.find(
      (m) => m.merchantId === input.merchantId && m.uid === fbUser.uid
    );
    const nextStatus: MembershipDoc['status'] =
      action === 'suspend' ? 'suspended' : action === 'reinstate' ? 'active' : 'removed';

    try {
      await runTransaction(db, async (tx) => {
        tx.update(doc(db, 'memberships', memberId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${input.merchantId}/audit_logs`, logId), {
          logId,
          merchantId: input.merchantId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: `staff.${action}`,
          target: { collection: 'memberships', id: memberId },
          summary: `${action} applied to ${target.contact}.`,
          changes: { before: { status: target.status }, after: { status: nextStatus } },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `memberships/${memberId}`, auth);
    }
  },

  async removeMember(memberId: string): Promise<void> {
    return this.suspendOrRemoveMember(memberId, 'remove');
  },

  async transferOwnership(
    merchantId: string,
    targetUid: string,
    confirmationPhrase: string,
    currentPassword?: string
  ): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');

    const recentTs = await authService.reauthenticateCurrentUser(currentPassword);
    const input = parseStrictInput(TransferOwnershipInputSchema, {
      merchantId,
      targetUid,
      confirmationPhrase,
      recentAuthTimestampMs: recentTs,
    });

    const merchantName =
      getStoreState().merchants.find((m) => m.id === merchantId)?.name ?? '';
    if (
      normalizeText(input.confirmationPhrase) !== normalizeText(merchantName) &&
      input.confirmationPhrase.trim().toUpperCase() !== 'TRANSFER OWNERSHIP'
    ) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        `Enter "${merchantName}" or "TRANSFER OWNERSHIP" to confirm.`
      );
    }

    try {
      await runTransaction(db, async (tx) => {
        const merchantRef = doc(db, 'merchants', merchantId);
        const ownerMemRef = doc(db, 'memberships', `${merchantId}_${fbUser.uid}`);
        const targetMemRef = doc(db, 'memberships', `${merchantId}_${targetUid}`);

        const targetSnap = await tx.get(targetMemRef);
        if (!targetSnap.exists() || targetSnap.data().status !== 'active') {
          throw new AppDomainError('NOT_FOUND', 'Selected team member must be active.');
        }

        tx.update(targetMemRef, {
          roleId: 'owner',
          permissions: resolvePermissions('owner'),
          storeAccess: 'all',
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        tx.update(ownerMemRef, {
          roleId: 'administrator',
          permissions: resolvePermissions('administrator'),
          storeAccess: 'all',
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        tx.update(merchantRef, {
          ownerUid: targetUid,
          updatedAt: serverTimestamp(),
        });

        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, logId), {
          logId,
          merchantId,
          actorUid: fbUser.uid,
          actorRoleId: 'owner',
          action: 'business.ownership_transferred',
          target: { collection: 'merchants', id: merchantId },
          summary: `Transferred business ownership to member ${targetSnap.data().email}.`,
          changes: { before: { ownerUid: fbUser.uid }, after: { ownerUid: targetUid } },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.UPDATE, `merchants/${merchantId}`, auth);
    }
  },
};
