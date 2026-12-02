// Firebase Cloud Functions v2 Callable Entrypoint Reference (Deployable Production Target)
// Reuses exact cohesive StickSmartFoundationService without duplicating business logic.

import { AppDomainError, okResponse } from '../../src/shared';
import { createFirestoreAdminRepository } from '../../backend/firestoreAdminRepository';
import {
  StickSmartFoundationService,
  type AuthCallerContext,
} from '../../backend/services/foundationHandlers';

export interface CallableRequestLike<T = unknown> {
  auth?: {
    uid: string;
    token?: {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
  } | null;
  data: T;
}

function extractCaller(req: CallableRequestLike): AuthCallerContext {
  if (!req.auth?.uid) {
    throw new AppDomainError('UNAUTHENTICATED', 'Authentication is required.');
  }
  return {
    uid: req.auth.uid,
    email: (req.auth.token?.email ?? '').toLowerCase(),
    emailVerified: Boolean(req.auth.token?.email_verified),
    displayName: req.auth.token?.name,
    source: 'function',
  };
}

function wrapCallable<T>(fn: (service: StickSmartFoundationService, caller: AuthCallerContext, data: unknown) => Promise<T>) {
  return async (req: CallableRequestLike) => {
    try {
      const caller = extractCaller(req);
      const service = new StickSmartFoundationService(createFirestoreAdminRepository());
      const result = await fn(service, caller, req.data);
      return okResponse(result);
    } catch (err) {
      if (err instanceof AppDomainError) {
        return err.toResponse();
      }
      return new AppDomainError('INTERNAL_ERROR', 'Request could not be completed.').toResponse();
    }
  };
}

export const callableHandlers = {
  registerOrSyncUserProfile: wrapCallable((s, c) => s.registerOrSyncUserProfile(c)),
  updateUserProfile: wrapCallable((s, c, d) => s.updateUserProfile(c, d)),
  saveOnboardingDraft: wrapCallable((s, c, d) => s.saveOnboardingDraft(c, d)),
  createBusiness: wrapCallable((s, c, d) => s.createBusiness(c, d)),
  updateBusinessProfile: wrapCallable((s, c, d) => s.updateBusinessProfile(c, d)),
  createStore: wrapCallable((s, c, d) => s.createStore(c, d)),
  updateStore: wrapCallable((s, c, d) => s.updateStore(c, d)),
  archiveStore: wrapCallable((s, c, d) => s.archiveStore(c, d)),
  inviteStaff: wrapCallable((s, c, d) => s.inviteStaff(c, d)),
  acceptInvitation: wrapCallable((s, c, d) => s.acceptInvitation(c, d)),
  revokeInvitation: wrapCallable((s, c, d) => s.revokeInvitation(c, d)),
  changeMemberRole: wrapCallable((s, c, d) => s.changeMemberRole(c, d)),
  suspendOrRemoveMember: wrapCallable((s, c, d) => s.suspendOrRemoveMember(c, d)),
  transferOwnership: wrapCallable((s, c, d) => s.transferOwnership(c, d)),
  deactivateAccount: wrapCallable((s, c) => s.deactivateAccount(c)),
  requestAccountDeletion: wrapCallable((s, c, d) => s.requestAccountDeletion(c, d)),
};
