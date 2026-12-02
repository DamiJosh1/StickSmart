import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppDomainError,
  CreateBusinessInputSchema,
  PERMISSION_KEYS,
  assertValidAmountMinor,
  classifyCountMetric,
  formatMinorUnits,
  fromMinorUnits,
  parseStrictInput,
  resolvePermissions,
  toMinorUnits,
} from '../../src/shared';
import { buildAuditLogEntry, sanitizeAuditRecord } from '../domain/audit';
import { executeDemoCleanupPlan, runDemoCleanupDryRun } from '../domain/cleanup';
import { createInMemoryFoundationRepository } from '../repository';
import {
  StickSmartFoundationService,
  hashInvitationToken,
} from '../services/foundationHandlers';

async function runTests(): Promise<void> {
  const { repo, store } = createInMemoryFoundationRepository();
  const svc = new StickSmartFoundationService(repo);

  const ownerCtx = {
    uid: 'uid_owner_1',
    email: 'owner@realkiosk.ng',
    emailVerified: true,
    displayName: 'Chidi Obi',
    source: 'server' as const,
  };

  // 1. Clean registration creates ONLY users/{uid} with zero fake data
  {
    const user = await svc.registerOrSyncUserProfile(ownerCtx);
    assert.equal(user.uid, ownerCtx.uid);
    assert.equal(user.activeMerchantId, null);
    assert.equal(user.onboarding.state, 'not_started');
    assert.equal(store.merchants.size, 0);
    assert.equal(store.stores.size, 0);
    assert.equal(store.memberships.size, 0);
    assert.equal(classifyCountMetric(0, null).status, 'no_data');
    assert.equal(classifyCountMetric(0, null).value, null);
    assert.equal(classifyCountMetric(2, null).status, 'incomplete');
    assert.equal(classifyCountMetric(2, 0).status, 'zero');
    assert.equal(classifyCountMetric(2, 0).value, 0);
  }

  // 2. Onboarding draft + unverified guard + strict validation + atomic/idempotent createBusiness
  let merchantId = '';
  let primaryStoreId = '';
  {
    await svc.saveOnboardingDraft(ownerCtx, {
      businessName: 'Obi Minimart',
      currency: 'NGN',
      step: 2,
    });
    assert.equal(store.users.get(ownerCtx.uid)?.onboarding.state, 'in_progress');

    // Unverified email blocked
    await assert.rejects(
      () =>
        svc.createBusiness(
          { ...ownerCtx, emailVerified: false },
          {
            clientRequestId: 'onb_unverified',
            businessName: 'Obi Minimart',
            category: 'retail',
            country: 'Nigeria',
            currency: 'NGN',
            timezone: 'Africa/Lagos',
            operatingMode: 'simple_shop',
            primaryStore: { name: 'Main Branch' },
          }
        ),
      (err: unknown) => err instanceof AppDomainError && err.code === 'EMAIL_NOT_VERIFIED'
    );

    // Unknown privilege escalation field rejected by .strict()
    assert.throws(
      () =>
        parseStrictInput(CreateBusinessInputSchema, {
          clientRequestId: 'onb_bad',
          businessName: 'Obi Minimart',
          category: 'retail',
          country: 'Nigeria',
          currency: 'NGN',
          timezone: 'Africa/Lagos',
          operatingMode: 'simple_shop',
          primaryStore: { name: 'Main Branch' },
          ownerUid: 'someone_else',
          role: 'owner',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'VALIDATION_ERROR'
    );

    const reqId = 'onb_req_001';
    const created = await svc.createBusiness(ownerCtx, {
      clientRequestId: reqId,
      businessName: 'Obi Minimart',
      category: 'retail',
      country: 'Nigeria',
      currency: 'NGN',
      timezone: 'Africa/Lagos',
      operatingMode: 'growing_business',
      primaryStore: { name: 'Main Branch', address: '12 Market Rd' },
    });

    assert.equal(created.replayed, false);
    merchantId = created.merchant.merchantId;
    primaryStoreId = created.primaryStore.storeId;

    assert.equal(created.merchant.currencyMinorUnits, 2);
    assert.equal(created.primaryStore.isPrimary, true);
    assert.equal(created.membership.roleId, 'owner');
    assert.equal(created.membership.permissions.length, Object.keys(PERMISSION_KEYS).length);
    assert.equal(store.users.get(ownerCtx.uid)?.activeMerchantId, merchantId);
    assert.equal(store.users.get(ownerCtx.uid)?.onboarding.state, 'complete');
    assert.equal(store.auditLogs.get(merchantId)?.length, 2);

    // Idempotent retry replays without duplicate merchants/stores/logs
    const retry = await svc.createBusiness(ownerCtx, {
      clientRequestId: reqId,
      businessName: 'Obi Minimart',
      category: 'retail',
      country: 'Nigeria',
      currency: 'NGN',
      timezone: 'Africa/Lagos',
      operatingMode: 'growing_business',
      primaryStore: { name: 'Main Branch', address: '12 Market Rd' },
    });
    assert.equal(retry.replayed, true);
    assert.equal(retry.merchant.merchantId, merchantId);
    assert.equal(store.merchants.size, 1);
    assert.equal(store.stores.get(merchantId)?.size, 1);
    assert.equal(store.auditLogs.get(merchantId)?.length, 2);
  }

  // 3. Store CRUD + Primary / Last Active Archive Guard
  let branchStoreId = '';
  {
    // Duplicate normalized name rejected
    await assert.rejects(
      () =>
        svc.createStore(ownerCtx, {
          clientRequestId: 'str_dup_001',
          merchantId,
          name: '  main   branch ',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'CONFLICT'
    );

    // Primary store cannot be archived
    await assert.rejects(
      () => svc.archiveStore(ownerCtx, { merchantId, storeId: primaryStoreId }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'LAST_ACTIVE_STORE_BLOCKED'
    );

    const branch = await svc.createStore(ownerCtx, {
      clientRequestId: 'str_branch_1',
      merchantId,
      name: 'Ikeja Annex',
      address: '44 Allen Ave',
    });
    branchStoreId = branch.store.storeId;
    assert.equal(branch.store.isPrimary, false);
    assert.equal(store.merchants.get(merchantId)?.counters.storeCount, 2);

    const updatedBranch = await svc.updateStore(ownerCtx, {
      merchantId,
      storeId: branchStoreId,
      name: 'Ikeja Flagship',
    });
    assert.equal(updatedBranch.name, 'Ikeja Flagship');

    const archived = await svc.archiveStore(ownerCtx, { merchantId, storeId: branchStoreId });
    assert.equal(archived.status, 'archived');
    assert.equal(store.merchants.get(merchantId)?.counters.storeCount, 1);
  }

  // 4. Invitations: SHA-256 tokenHash only, privilege escalation guards, revoke/expiry/mismatch/accept
  const adminCtx = {
    uid: 'uid_admin_2',
    email: 'ada@realkiosk.ng',
    emailVerified: true,
    displayName: 'Ada Eze',
  };
  await svc.registerOrSyncUserProfile(adminCtx);

  const cashierCtx = {
    uid: 'uid_cashier_3',
    email: 'musa@realkiosk.ng',
    emailVerified: true,
    displayName: 'Musa Bello',
  };
  await svc.registerOrSyncUserProfile(cashierCtx);

  {
    // First invite with same email gets revoked when re-invited
    const firstInv = await svc.inviteStaff(ownerCtx, {
      clientRequestId: 'inv_req_001',
      merchantId,
      email: 'ada@realkiosk.ng',
      roleId: 'manager',
      storeAccess: 'all',
      storeIds: [],
    });

    const secondInv = await svc.inviteStaff(ownerCtx, {
      clientRequestId: 'inv_req_002',
      merchantId,
      email: 'ada@realkiosk.ng',
      roleId: 'administrator',
      storeAccess: 'all',
      storeIds: [],
    });

    assert.equal(store.invitations.get(firstInv.invitation.invitationId)?.status, 'revoked');
    assert.ok(secondInv.rawToken.length >= 24);
    assert.notEqual(secondInv.invitation.tokenHash, secondInv.rawToken);
    assert.equal(secondInv.invitation.tokenHash, hashInvitationToken(secondInv.rawToken));

    // Wrong email blocked
    await assert.rejects(
      () =>
        svc.acceptInvitation(cashierCtx, {
          invitationId: secondInv.invitation.invitationId,
          token: secondInv.rawToken,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'INVITATION_EMAIL_MISMATCH'
    );

    // Wrong token blocked
    await assert.rejects(
      () =>
        svc.acceptInvitation(adminCtx, {
          invitationId: secondInv.invitation.invitationId,
          token: 'invalid_token_value_1234567890',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'INVALID_TOKEN'
    );

    // Valid accept works atomically
    const accepted = await svc.acceptInvitation(adminCtx, {
      invitationId: secondInv.invitation.invitationId,
      token: secondInv.rawToken,
    });
    assert.equal(accepted.membership.roleId, 'administrator');
    assert.equal(accepted.invitation.status, 'accepted');
    assert.equal(store.merchants.get(merchantId)?.counters.memberCount, 2);

    // Administrator cannot invite another Administrator (escalation ceiling)
    await assert.rejects(
      () =>
        svc.inviteStaff(adminCtx, {
          clientRequestId: 'inv_esc_001',
          merchantId,
          email: 'musa@realkiosk.ng',
          roleId: 'administrator',
          storeAccess: 'all',
          storeIds: [],
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'PERMISSION_DENIED'
    );

    // Administrator CAN invite cashier
    const cashierInv = await svc.inviteStaff(adminCtx, {
      clientRequestId: 'inv_cashier',
      merchantId,
      email: 'musa@realkiosk.ng',
      roleId: 'cashier',
      storeAccess: 'selected',
      storeIds: [primaryStoreId],
    });
    const acceptedCashier = await svc.acceptInvitation(cashierCtx, {
      invitationId: cashierInv.invitation.invitationId,
      token: cashierInv.rawToken,
    });
    assert.equal(acceptedCashier.membership.roleId, 'cashier');

    // Cashier cannot invite or change roles
    await assert.rejects(
      () =>
        svc.inviteStaff(cashierCtx, {
          clientRequestId: 'inv_fail_cashier',
          merchantId,
          email: 'someone@realkiosk.ng',
          roleId: 'cashier',
          storeAccess: 'all',
          storeIds: [],
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'PERMISSION_DENIED'
    );

    // Expired & Revoked checks
    const invToRevoke = await svc.inviteStaff(ownerCtx, {
      clientRequestId: 'inv_revoke_test',
      merchantId,
      email: 'revoked@realkiosk.ng',
      roleId: 'inventory_staff',
      storeAccess: 'all',
      storeIds: [],
    });
    await svc.revokeInvitation(ownerCtx, {
      merchantId,
      invitationId: invToRevoke.invitation.invitationId,
    });
    await assert.rejects(
      () =>
        svc.acceptInvitation(
          { uid: 'u_rev', email: 'revoked@realkiosk.ng', emailVerified: true },
          {
            invitationId: invToRevoke.invitation.invitationId,
            token: invToRevoke.rawToken,
          }
        ),
      (err: unknown) => err instanceof AppDomainError && err.code === 'INVITATION_REVOKED'
    );

    const invExpired = await svc.inviteStaff(ownerCtx, {
      clientRequestId: 'inv_exp_test',
      merchantId,
      email: 'expired@realkiosk.ng',
      roleId: 'cashier',
      storeAccess: 'all',
      storeIds: [],
    });
    const storedExp = store.invitations.get(invExpired.invitation.invitationId)!;
    store.invitations.set(storedExp.invitationId, {
      ...storedExp,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    await assert.rejects(
      () =>
        svc.acceptInvitation(
          { uid: 'u_exp', email: 'expired@realkiosk.ng', emailVerified: true },
          {
            invitationId: invExpired.invitation.invitationId,
            token: invExpired.rawToken,
          }
        ),
      (err: unknown) => err instanceof AppDomainError && err.code === 'INVITATION_EXPIRED'
    );
  }

  // 5. Role changes, Suspend, Reinstate, Self-edit guard, Owner protection
  {
    await assert.rejects(
      () =>
        svc.changeMemberRole(adminCtx, {
          merchantId,
          targetUid: ownerCtx.uid,
          roleId: 'cashier',
          storeAccess: 'all',
          storeIds: [],
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );

    const updatedCashier = await svc.changeMemberRole(ownerCtx, {
      merchantId,
      targetUid: cashierCtx.uid,
      roleId: 'manager',
      storeAccess: 'selected',
      storeIds: [primaryStoreId],
    });
    assert.equal(updatedCashier.roleId, 'manager');
    assert.deepEqual(updatedCashier.permissions, resolvePermissions('manager'));

    const suspended = await svc.suspendOrRemoveMember(ownerCtx, {
      merchantId,
      targetUid: cashierCtx.uid,
      action: 'suspend',
    });
    assert.equal(suspended.status, 'suspended');
    assert.equal(store.merchants.get(merchantId)?.counters.memberCount, 2);

    const reinstated = await svc.suspendOrRemoveMember(ownerCtx, {
      merchantId,
      targetUid: cashierCtx.uid,
      action: 'reinstate',
    });
    assert.equal(reinstated.status, 'active');
    assert.equal(store.merchants.get(merchantId)?.counters.memberCount, 3);
  }

  // 6. Transfer Ownership + Sole-Owner Deletion Block + Deletion after transfer
  {
    // Sole owner deletion blocked while still owner
    await assert.rejects(
      () =>
        svc.requestAccountDeletion(ownerCtx, {
          confirmationText: 'DELETE MY ACCOUNT',
          recentAuthTimestampMs: Date.now(),
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'SOLE_OWNER_BLOCKED'
    );

    // Stale recentAuthTimestampMs rejected
    await assert.rejects(
      () =>
        svc.transferOwnership(ownerCtx, {
          merchantId,
          targetUid: adminCtx.uid,
          confirmationPhrase: 'TRANSFER OWNERSHIP',
          recentAuthTimestampMs: Date.now() - 10 * 60 * 1000,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'RECENT_AUTH_REQUIRED'
    );

    const transferred = await svc.transferOwnership(ownerCtx, {
      merchantId,
      targetUid: adminCtx.uid,
      confirmationPhrase: 'TRANSFER OWNERSHIP',
      recentAuthTimestampMs: Date.now(),
    });
    assert.equal(transferred.merchant.ownerUid, adminCtx.uid);
    assert.equal(transferred.newOwner.roleId, 'owner');
    assert.equal(transferred.previousOwner.roleId, 'administrator');

    // Now former owner can request account deletion cleanly
    const deletedUser = await svc.requestAccountDeletion(ownerCtx, {
      confirmationText: 'DELETE MY ACCOUNT',
      recentAuthTimestampMs: Date.now(),
    });
    assert.equal(deletedUser.status, 'pending_deletion');
  }

  // 7. Minor-unit Money Helpers & Audit Log Redaction
  {
    const minor = toMinorUnits(1450.5, 'NGN');
    assert.equal(minor, 145050);
    assert.equal(fromMinorUnits(minor, 'NGN'), 1450.5);
    assert.equal(formatMinorUnits(minor, 'NGN'), '₦1,450.50');
    assert.throws(() => assertValidAmountMinor(12.34));

    const redacted = sanitizeAuditRecord({
      email: 'ada@realkiosk.ng',
      password: 'mySecretPassword',
      rawToken: 'raw_abc',
      nested: { tokenHash: 'hash_xyz', role: 'manager' },
    });
    assert.equal(redacted?.password, '[REDACTED]');
    assert.equal(redacted?.rawToken, '[REDACTED]');
    assert.equal((redacted?.nested as Record<string, unknown>).tokenHash, '[REDACTED]');
    assert.equal((redacted?.nested as Record<string, unknown>).role, 'manager');

    const logEntry = buildAuditLogEntry({
      merchantId,
      actorUid: adminCtx.uid,
      actorRoleId: 'owner',
      action: 'test.redaction',
      targetCollection: 'merchants',
      targetId: merchantId,
      summary: 'Test redaction',
      after: { secret: 'hidden' },
      source: 'server',
      requestId: 'req_1',
      createdAt: new Date().toISOString(),
    });
    assert.equal(logEntry.changes?.after?.secret, '[REDACTED]');
  }

  // 8. 3-Stage Demo-Data Cleanup Safety Verification
  {
    const dataset = [
      { collection: 'merchants', id: 'mer_okafor', businessName: 'Okafor Provisions' },
      { collection: 'users', id: 'u_demo', email: 'staff@sticksmart.demo', seedTag: 'demo-seed-v1' },
      { collection: 'merchants', id: merchantId, businessName: 'Obi Minimart', hasRealUserTraffic: true },
      { collection: 'users', id: adminCtx.uid, email: adminCtx.email },
    ];

    const dryRun = runDemoCleanupDryRun(dataset);
    assert.equal(dryRun.flaggedDemoIds.length, 2);
    assert.equal(dryRun.preservedRealIds.length, 2);

    const blockedPurge = executeDemoCleanupPlan(dataset, {
      stage: 'purge',
      allowListedMerchantIds: ['mer_okafor'],
      confirmPhrase: 'WRONG',
    });
    assert.equal(blockedPurge.purgedIds.length, 0);

    const executedPurge = executeDemoCleanupPlan(dataset, {
      stage: 'purge',
      allowListedMerchantIds: ['mer_okafor', 'u_demo'],
      confirmPhrase: 'PURGE_ALLOWLISTED_DEMO_DATA',
    });
    assert.equal(executedPurge.purgedIds.length, 2);
    assert.equal(executedPurge.preservedRealIds.length, 2);
  }

  // 9. Static Verification of Firestore & Storage Rules against Security Spec
  {
    const rootDir = path.resolve(process.cwd());
    const rulesSrc = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    const storageRulesSrc = fs.readFileSync(path.join(rootDir, 'storage.rules'), 'utf8');
    assert.ok(rulesSrc.includes('function isVerifiedEmail()'));
    assert.ok(rulesSrc.includes('function isActiveMember(merchantId)'));
    assert.ok(rulesSrc.includes('function hasPermission(merchantId, permKey)'));
    assert.ok(rulesSrc.includes('allow update, delete: if false;'));
    assert.ok(
      rulesSrc.includes(
        "getAfter(/databases/$(database)/documents/invitations/$(incoming().invitationId)).data.status == 'accepted'"
      )
    );
    assert.ok(storageRulesSrc.includes('request.resource.size <= 5 * 1024 * 1024'));
    assert.ok(storageRulesSrc.includes("contentType.matches('image/(jpeg|png|webp)')"));
  }

  console.log('All StickSmart Batch 1 backend foundation, RBAC, clean-start & security tests passed!');
}

void runTests();
