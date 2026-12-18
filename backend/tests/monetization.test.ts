import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL,
  AppDomainError,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  evaluateSubscriptionEntitlement,
  getCurrentUsageMonth,
  getPlanPriceMinor,
  type MerchantSubscriptionDoc,
} from '../../src/shared';
import {
  PaystackBillingService,
  verifyPaystackWebhookSignature,
  type PaystackHttpFetcher,
} from '../services/paystackBillingService';
import { createApp } from '../../server';

function signWebhookPayload(body: string, secret: string): string {
  return crypto.createHmac('sha512', secret).update(body).digest('hex');
}

async function runTests(): Promise<void> {
  // -------------------------------------------------------------------------
  // 1. Default Packages & Independent NGN/USD Minor-Unit Pricing (10x Annual)
  // -------------------------------------------------------------------------
  {
    const starter = DEFAULT_PLANS.find((p) => p.planId === 'starter')!;
    const growth = DEFAULT_PLANS.find((p) => p.planId === 'growth')!;
    const business = DEFAULT_PLANS.find((p) => p.planId === 'business')!;
    assert.ok(starter && growth && business);

    assert.equal(getPlanPriceMinor(starter, 'NGN', 'monthly'), 450000);
    assert.equal(getPlanPriceMinor(starter, 'NGN', 'annual'), 4500000);
    assert.equal(getPlanPriceMinor(starter, 'USD', 'monthly'), 500);
    assert.equal(getPlanPriceMinor(starter, 'USD', 'annual'), 5000);
    assert.deepEqual(starter.limits, {
      maxStores: 1,
      maxStaff: 2,
      maxProducts: 500,
      aiScansPerMonth: 20,
    });

    assert.equal(getPlanPriceMinor(growth, 'NGN', 'monthly'), 990000);
    assert.equal(getPlanPriceMinor(growth, 'NGN', 'annual'), 9900000);
    assert.equal(getPlanPriceMinor(growth, 'USD', 'monthly'), 1200);
    assert.equal(getPlanPriceMinor(growth, 'USD', 'annual'), 12000);
    assert.deepEqual(growth.limits, {
      maxStores: 3,
      maxStaff: 8,
      maxProducts: 3000,
      aiScansPerMonth: 100,
    });

    assert.equal(getPlanPriceMinor(business, 'NGN', 'monthly'), 1990000);
    assert.equal(getPlanPriceMinor(business, 'NGN', 'annual'), 19900000);
    assert.equal(getPlanPriceMinor(business, 'USD', 'monthly'), 2500);
    assert.equal(getPlanPriceMinor(business, 'USD', 'annual'), 25000);
    assert.deepEqual(business.limits, {
      maxStores: 10,
      maxStaff: 25,
      maxProducts: 10000,
      aiScansPerMonth: 300,
    });
  }

  // -------------------------------------------------------------------------
  // 2. 7-Day Free Trial, Expiry Read-Only Mode, Grace Period & Plan Quotas
  // -------------------------------------------------------------------------
  {
    const baseMs = Date.parse('2026-12-01T10:00:00.000Z');
    const trialExpiresIso = new Date(baseMs + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sub: MerchantSubscriptionDoc = {
      merchantId: 'm_trial_1',
      planId: 'starter',
      planVersion: 1,
      state: 'trialing',
      preferredCurrency: 'NGN',
      preferredInterval: 'monthly',
      provider: 'none',
      trialStartedAt: new Date(baseMs).toISOString(),
      trialExpiresAt: trialExpiresIso,
      cancelAtPeriodEnd: false,
      aiUsageMonth: getCurrentUsageMonth(baseMs),
      aiScansUsedThisMonth: 4,
      createdAt: new Date(baseMs).toISOString(),
      updatedAt: new Date(baseMs).toISOString(),
    };

    // Active trial at Day 1
    const activeTrial = evaluateSubscriptionEntitlement(
      sub,
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 1, staffCount: 2, productCount: 50, aiScansUsedThisMonth: 4 },
      'active',
      baseMs + 2 * 60 * 60 * 1000
    );
    assert.equal(activeTrial.state, 'trialing');
    assert.equal(activeTrial.isTrialing, true);
    assert.equal(activeTrial.isReadOnly, false);
    assert.equal(activeTrial.canWrite, true);
    assert.equal(activeTrial.canExport, true);
    assert.equal(activeTrial.canUseAi, true);
    assert.equal(activeTrial.trialDaysRemaining, 7);
    assert.equal(activeTrial.storeLimitReached, true);
    assert.equal(activeTrial.staffLimitReached, true);
    assert.equal(activeTrial.productLimitReached, false);
    assert.equal(activeTrial.aiScansRemaining, 16);

    // Expired trial -> read-only lock, exports remain open, writes/AI blocked
    const expiredTrial = evaluateSubscriptionEntitlement(
      sub,
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 1, staffCount: 1, productCount: 50, aiScansUsedThisMonth: 4 },
      'active',
      Date.parse(trialExpiresIso) + 1000
    );
    assert.equal(expiredTrial.state, 'expired');
    assert.equal(expiredTrial.isReadOnly, true);
    assert.equal(expiredTrial.canWrite, false);
    assert.equal(expiredTrial.canUseAi, false);
    assert.equal(expiredTrial.canExport, true);
    assert.equal(expiredTrial.reasonCode, 'SUBSCRIPTION_EXPIRED_READ_ONLY');

    // Suspended merchant -> read-only regardless of active payment period
    const suspended = evaluateSubscriptionEntitlement(
      {
        ...sub,
        state: 'active',
        currentPeriodEnd: new Date(baseMs + 30 * 86400_000).toISOString(),
      },
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 1, staffCount: 1, productCount: 10, aiScansUsedThisMonth: 0 },
      'suspended',
      baseMs
    );
    assert.equal(suspended.isSuspended, true);
    assert.equal(suspended.isReadOnly, true);
    assert.equal(suspended.canWrite, false);
    assert.equal(suspended.canExport, true);
    assert.equal(suspended.reasonCode, 'MERCHANT_SUSPENDED');

    // Grace period allows writes while graceEndsAt is in future, locks once passed
    const graceEndIso = new Date(baseMs + 3 * 86400_000).toISOString();
    const graceSub: MerchantSubscriptionDoc = {
      ...sub,
      state: 'grace_period',
      graceStartedAt: new Date(baseMs).toISOString(),
      graceEndsAt: graceEndIso,
    };
    const inGrace = evaluateSubscriptionEntitlement(
      graceSub,
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 1, staffCount: 1, productCount: 10, aiScansUsedThisMonth: 0 },
      'active',
      baseMs + 86400_000
    );
    assert.equal(inGrace.isInGracePeriod, true);
    assert.equal(inGrace.canWrite, true);
    assert.equal(inGrace.graceDaysRemaining, 2);

    const postGrace = evaluateSubscriptionEntitlement(
      graceSub,
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 1, staffCount: 1, productCount: 10, aiScansUsedThisMonth: 0 },
      'active',
      Date.parse(graceEndIso) + 1000
    );
    assert.equal(postGrace.state, 'expired');
    assert.equal(postGrace.isReadOnly, true);
    assert.equal(postGrace.canWrite, false);

    // Locked limits protect historical terms even if plan catalogue limits decrease
    const grandfathered = evaluateSubscriptionEntitlement(
      {
        ...sub,
        state: 'active',
        planId: 'growth',
        currentPeriodEnd: new Date(baseMs + 20 * 86400_000).toISOString(),
        lockedLimits: { maxStores: 5, maxStaff: 12, maxProducts: 5000, aiScansPerMonth: 200 },
      },
      DEFAULT_PLANS,
      DEFAULT_PLATFORM_SETTINGS,
      { storeCount: 3, staffCount: 8, productCount: 100, aiScansUsedThisMonth: 100 },
      'active',
      baseMs
    );
    assert.equal(grandfathered.storeLimitReached, false);
    assert.equal(grandfathered.staffLimitReached, false);
    assert.equal(grandfathered.aiLimitReached, false);
  }

  // -------------------------------------------------------------------------
  // 3. Paystack Checkout, Amount Integrity, Webhooks, Idempotency & Refunds
  // -------------------------------------------------------------------------
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticksmart-billing-test-'));
  const ledgerPath = path.join(tmpDir, 'ledger.json');
  const testSecret = 'sk_test_sticksmart_unit_secret';
  const testWebhookSecret = 'whsec_test_sticksmart_unit_webhook';

  const verifyOutcomes = new Map<
    string,
    { status: string; amount: number; currency: string; channel?: string; gateway_response?: string }
  >();
  const capturedCheckoutInitBody: { amount?: number; currency?: string } = {};
  let refundCalls = 0;

  const mockFetcher: PaystackHttpFetcher = async (url, init) => {
    if (url.endsWith('/transaction/initialize') && init.method === 'POST') {
      const payload = JSON.parse(init.body || '{}') as Record<string, unknown>;
      Object.assign(capturedCheckoutInitBody, payload);
      return {
        status: 200,
        ok: true,
        body: {
          status: true,
          message: 'Authorization URL created',
          data: {
            authorization_url: `https://checkout.paystack.com/test-${payload.reference}`,
            reference: payload.reference,
          },
        },
      };
    }

    if (url.includes('/transaction/verify/') && init.method === 'GET') {
      const ref = decodeURIComponent(url.split('/transaction/verify/')[1]);
      const outcome = verifyOutcomes.get(ref);
      if (!outcome) {
        return { status: 404, ok: false, body: { status: false, message: 'Transaction not found' } };
      }
      return {
        status: 200,
        ok: true,
        body: {
          status: true,
          data: {
            id: 9001,
            reference: ref,
            status: outcome.status,
            amount: outcome.amount,
            currency: outcome.currency,
            channel: outcome.channel ?? 'card',
            gateway_response: outcome.gateway_response ?? outcome.status,
          },
        },
      };
    }

    if (url.endsWith('/refund') && init.method === 'POST') {
      refundCalls += 1;
      return {
        status: 200,
        ok: true,
        body: {
          status: true,
          message: 'Refund queued',
          data: { id: `rfnd_test_${refundCalls}` },
        },
      };
    }

    return { status: 500, ok: false, body: { status: false, message: 'Unexpected mock route' } };
  };

  const billingSvc = new PaystackBillingService({
    secretKey: testSecret,
    webhookSecret: testWebhookSecret,
    ledgerFilePath: ledgerPath,
    fetcher: mockFetcher,
  });

  const merchantCaller = {
    uid: 'uid_merchant_owner_1',
    email: 'owner@alabashop.ng',
    emailVerified: true,
  };
  const adminCaller = {
    uid: 'uid_super_admin_1',
    email: APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL,
    emailVerified: true,
  };

  try {
    // 3a. Browser-supplied price or snapshot cannot alter server-computed NGN amount
    const initNgn = await billingSvc.initializeCheckout(merchantCaller, {
      merchantId: 'm_pay_1',
      merchantName: 'Alaba Drinks Depot',
      planId: 'growth',
      interval: 'monthly',
      currency: 'NGN',
      callbackUrl: 'https://sticksmart.app/billing',
      planSnapshot: { ngnMonthlyMinor: 100 }, // stripped / ignored
    });
    assert.equal(initNgn.expectedAmountMinor, 990000);
    assert.equal(initNgn.currency, 'NGN');
    assert.equal(initNgn.mode, 'test');
    assert.equal(capturedCheckoutInitBody.amount, 990000);
    assert.equal(capturedCheckoutInitBody.currency, 'NGN');

    // Forged extra unknown field (e.g. amount) fails strict Zod schema
    await assert.rejects(
      () =>
        billingSvc.initializeCheckout(merchantCaller, {
          merchantId: 'm_pay_1',
          planId: 'growth',
          interval: 'monthly',
          currency: 'NGN',
          amount: 1,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'VALIDATION_ERROR'
    );

    // 3b. Failed payment does NOT activate subscription
    verifyOutcomes.set(initNgn.reference, {
      status: 'failed',
      amount: 990000,
      currency: 'NGN',
      gateway_response: 'Insufficient funds',
    });
    const failedVerify = await billingSvc.verifyCheckoutReference(merchantCaller, {
      merchantId: 'm_pay_1',
      reference: initNgn.reference,
    });
    assert.equal(failedVerify.status, 'failed');
    assert.equal(failedVerify.invoice, null);
    assert.equal(failedVerify.subscription, null);

    // 3c. Amount mismatch fails cleanly and writes mismatch + audit log
    const mismatchInit = await billingSvc.initializeCheckout(merchantCaller, {
      merchantId: 'm_pay_1',
      planId: 'starter',
      interval: 'monthly',
      currency: 'NGN',
    });
    verifyOutcomes.set(mismatchInit.reference, {
      status: 'success',
      amount: 10000, // short paid
      currency: 'NGN',
    });
    await assert.rejects(
      () =>
        billingSvc.verifyCheckoutReference(merchantCaller, {
          merchantId: 'm_pay_1',
          reference: mismatchInit.reference,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'PAYMENT_AMOUNT_MISMATCH'
    );
    const ledgerAfterMismatch = billingSvc.getMerchantBillingState(
      'm_pay_1',
      merchantCaller.uid,
      merchantCaller.email
    );
    assert.equal(ledgerAfterMismatch.subscription, null);
    assert.equal(
      ledgerAfterMismatch.transactions.find((t) => t.reference === mismatchInit.reference)?.status,
      'mismatch'
    );

    // 3d. USD Annual checkout (10x monthly = $120.00 = 12,000 cents) verified server-to-server
    const usdAnnualInit = await billingSvc.initializeCheckout(merchantCaller, {
      merchantId: 'm_pay_1',
      planId: 'growth',
      interval: 'annual',
      currency: 'USD',
    });
    assert.equal(usdAnnualInit.expectedAmountMinor, 12000);
    verifyOutcomes.set(usdAnnualInit.reference, {
      status: 'success',
      amount: 12000,
      currency: 'USD',
      channel: 'card',
      gateway_response: 'Approved',
    });
    const verifiedSuccess = await billingSvc.verifyCheckoutReference(merchantCaller, {
      merchantId: 'm_pay_1',
      reference: usdAnnualInit.reference,
    });
    assert.equal(verifiedSuccess.status, 'success');
    assert.equal(verifiedSuccess.subscription?.state, 'active');
    assert.equal(verifiedSuccess.subscription?.planId, 'growth');
    assert.equal(verifiedSuccess.subscription?.preferredCurrency, 'USD');
    assert.equal(verifiedSuccess.transaction.actualCurrency, 'USD');
    assert.equal(verifiedSuccess.transaction.actualAmountMinor, 12000);
    assert.equal(verifiedSuccess.invoice?.totalMinor, 12000);

    // Duplicate client verify does NOT create duplicate invoice
    const repeatVerify = await billingSvc.verifyCheckoutReference(merchantCaller, {
      merchantId: 'm_pay_1',
      reference: usdAnnualInit.reference,
    });
    assert.equal(repeatVerify.status, 'success');
    assert.equal(
      billingSvc.getMerchantBillingState('m_pay_1', merchantCaller.uid, merchantCaller.email)
        .invoices.length,
      1
    );

    // 3e. Real Express server webhook test: invalid signature 401, valid raw-body HMAC + idempotency
    const app = createApp(billingSvc);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const pendingInit = await billingSvc.initializeCheckout(merchantCaller, {
        merchantId: 'm_webhook_merchant',
        planId: 'business',
        interval: 'monthly',
        currency: 'NGN',
      });

      const chargeSuccessBody = JSON.stringify({
        event: 'charge.success',
        data: {
          id: 778899,
          reference: pendingInit.reference,
          status: 'success',
          amount: 1990000,
          currency: 'NGN',
          channel: 'bank_transfer',
          gateway_response: 'Approved',
        },
      });

      // Invalid signature rejected with 401
      const badSigRes = await fetch(`${baseUrl}/api/v1/webhooks/paystack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': 'deadbeef'.repeat(16),
        },
        body: chargeSuccessBody,
      });
      assert.equal(badSigRes.status, 401);

      // Valid signature activates subscription cleanly
      const validSig = signWebhookPayload(chargeSuccessBody, testWebhookSecret);
      assert.equal(
        verifyPaystackWebhookSignature(chargeSuccessBody, validSig, testWebhookSecret),
        true
      );
      const firstWebhookRes = await fetch(`${baseUrl}/api/v1/webhooks/paystack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': validSig,
        },
        body: chargeSuccessBody,
      });
      assert.equal(firstWebhookRes.status, 200);
      const firstWebhookJson = (await firstWebhookRes.json()) as {
        ok: boolean;
        data: { duplicate: boolean; processed: boolean };
      };
      assert.equal(firstWebhookJson.ok, true);
      assert.equal(firstWebhookJson.data.duplicate, false);
      assert.equal(firstWebhookJson.data.processed, true);

      const postWebhookState = billingSvc.getMerchantBillingState(
        'm_webhook_merchant',
        merchantCaller.uid,
        merchantCaller.email
      );
      assert.equal(postWebhookState.subscription?.state, 'active');
      assert.equal(postWebhookState.subscription?.planId, 'business');
      assert.equal(postWebhookState.invoices.length, 1);

      // Duplicate webhook delivery is deduplicated without adding duplicate invoice
      const dupWebhookRes = await fetch(`${baseUrl}/api/v1/webhooks/paystack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': validSig,
        },
        body: chargeSuccessBody,
      });
      assert.equal(dupWebhookRes.status, 200);
      const dupWebhookJson = (await dupWebhookRes.json()) as {
        data: { duplicate: boolean; processed: boolean };
      };
      assert.equal(dupWebhookJson.data.duplicate, true);
      assert.equal(dupWebhookJson.data.processed, false);
      assert.equal(
        billingSvc.getMerchantBillingState(
          'm_webhook_merchant',
          merchantCaller.uid,
          merchantCaller.email
        ).invoices.length,
        1
      );

      // Unauthenticated request to Admin endpoint is rejected cleanly
      const unauthAdminRes = await fetch(`${baseUrl}/api/v1/admin/ledger`);
      assert.equal(unauthAdminRes.status, 401);

      // Failed renewal webhook moves subscription into grace_period
      const renewInit = await billingSvc.initializeCheckout(merchantCaller, {
        merchantId: 'm_webhook_merchant',
        planId: 'business',
        interval: 'monthly',
        currency: 'NGN',
        purpose: 'subscription_renewal',
      });
      const failedRenewBody = JSON.stringify({
        event: 'invoice.payment_failed',
        data: {
          id: 778900,
          reference: renewInit.reference,
          amount: 1990000,
          currency: 'NGN',
        },
      });
      const failedRenewRes = await fetch(`${baseUrl}/api/v1/webhooks/paystack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': signWebhookPayload(failedRenewBody, testWebhookSecret),
        },
        body: failedRenewBody,
      });
      assert.equal(failedRenewRes.status, 200);
      assert.equal(
        billingSvc.getMerchantBillingState(
          'm_webhook_merchant',
          merchantCaller.uid,
          merchantCaller.email
        ).subscription?.state,
        'grace_period'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 3f. Super Admin RBAC, Plan Versioning & Refund Authorization
    assert.equal(billingSvc.isAllowedPlatformAdminEmail(APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAIL), true);
    assert.equal(billingSvc.isAllowedPlatformAdminEmail('random.merchant@gmail.com'), false);
    assert.throws(
      () =>
        billingSvc.assertPlatformPermission(
          merchantCaller.uid,
          merchantCaller.email,
          'plans.manage'
        ),
      (err: unknown) => err instanceof AppDomainError && err.code === 'PERMISSION_DENIED'
    );

    // Sync independent NGN price change -> version bumps while USD remains untouched
    const updatedPlans = billingSvc.syncPlansFromAdmin(adminCaller, [
      {
        ...DEFAULT_PLANS[0],
        ngnMonthlyMinor: 500000,
        ngnAnnualMinor: 5000000,
        version: undefined, // trigger version increment
      },
      DEFAULT_PLANS[1],
      DEFAULT_PLANS[2],
    ]);
    assert.equal(updatedPlans[0].ngnMonthlyMinor, 500000);
    assert.equal(updatedPlans[0].usdMonthlyMinor, 500);
    assert.equal(updatedPlans[0].version, 2);

    // Add support_admin & verify least privilege cannot issue refunds
    billingSvc.syncAdminAllowlist(adminCaller, [
      {
        uid: adminCaller.uid,
        email: adminCaller.email,
        displayName: 'StickSmart Super Admin',
        role: 'platform_super_admin',
        status: 'active',
      },
      {
        uid: 'uid_support_1',
        email: 'support@sticksmart.app',
        displayName: 'Support Agent',
        role: 'support_admin',
        status: 'active',
      },
    ]);
    await assert.rejects(
      () =>
        billingSvc.initiateAdminRefund(
          { uid: 'uid_support_1', email: 'support@sticksmart.app' },
          {
            reference: usdAnnualInit.reference,
            merchantId: 'm_pay_1',
            reason: 'Customer double charge request',
            confirmationPhrase: 'REFUND PAYMENT',
          }
        ),
      (err: unknown) => err instanceof AppDomainError && err.code === 'PERMISSION_DENIED'
    );

    // Super Admin refund requires exact phrase & marks tx/invoice refunded + expires subscription
    await assert.rejects(
      () =>
        billingSvc.initiateAdminRefund(adminCaller, {
          reference: usdAnnualInit.reference,
          merchantId: 'm_pay_1',
          reason: 'Customer duplicate checkout',
          confirmationPhrase: 'WRONG PHRASE',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'VALIDATION_ERROR'
    );

    const refunded = await billingSvc.initiateAdminRefund(adminCaller, {
      reference: usdAnnualInit.reference,
      merchantId: 'm_pay_1',
      reason: 'Customer duplicate checkout approved by finance',
      confirmationPhrase: 'REFUND PAYMENT',
    });
    assert.equal(refunded.transaction.status, 'refunded');
    assert.equal(refundCalls, 1);

    const adminLedger = billingSvc.getAdminLedgerSnapshot(adminCaller);
    assert.ok(adminLedger.auditLogs.some((l) => l.action === 'payment.refund_issued'));
    assert.ok(adminLedger.auditLogs.some((l) => l.action === 'plan.catalogue_synced'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // -------------------------------------------------------------------------
  // 4. Static Security Rules & Starter-Tier Backend Integrity Assertions
  // -------------------------------------------------------------------------
  {
    const rootDir = process.cwd();
    const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    assert.ok(rulesText.includes('trialUsedMerchantId'), 'Single-trial marker must be enforced in firestore.rules');
    assert.ok(rulesText.includes('sticksmartix@gmail.com'), 'Bootstrap admin email must be anchored in firestore.rules');
    assert.ok(rulesText.includes('platform_audit_logs'), 'platform_audit_logs rules must exist');
    assert.ok(
      /match \/platform_audit_logs[\s\S]*allow update, delete: if false/.test(rulesText),
      'platform_audit_logs must forbid update/delete'
    );
    assert.ok(rulesText.includes('hasWritableSubscription'), 'Server-rule subscription write enforcement must exist');
    assert.ok(rulesText.includes('merchant_subscriptions'), 'merchant_subscriptions rules must exist');

    const serverText = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
    const middlewareText = fs.readFileSync(path.join(rootDir, 'backend/middleware.ts'), 'utf8');
    assert.equal(
      serverText.includes('admin.firestore') || middlewareText.includes('admin.firestore'),
      false,
      'Starter Tier backend must not invoke admin.firestore()'
    );
    assert.equal(
      serverText.includes('setCustomUserClaims') || middlewareText.includes('setCustomUserClaims'),
      false,
      'Starter Tier backend must not invoke setCustomUserClaims()'
    );
  }

  console.log('All monetization, trial, Paystack webhook, Super Admin, and security rules checks passed.');
}

runTests().catch((err) => {
  console.error('Monetization tests failed:', err);
  process.exit(1);
});
