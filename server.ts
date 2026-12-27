import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  AcceptInvitationInputSchema,
  AppDomainError,
  CreateBusinessInputSchema,
  InviteStaffInputSchema,
  okResponse,
  parseStrictInput,
} from './src/shared';
import {
  attachReferenceId,
  createPlatformAdminMiddleware,
  requireFirebaseAuthMiddleware,
  sendApiError,
  type AuthenticatedRequest,
} from './backend/middleware';
import { generateSecureInvitationToken, hashInvitationToken } from './backend/services/foundationHandlers';
import {
  defaultPaystackBillingService,
  type PaystackBillingService,
} from './backend/services/paystackBillingService';
import { defaultSticksmartixAssistantService } from './backend/services/sticksmartixAssistantService';
import { defaultVoiceNoteService } from './backend/services/voiceNoteService';
import { executeDemoCleanupPlan, runDemoCleanupDryRun, type CleanupCandidateRecord } from './backend/domain/cleanup';
import firebaseConfig from './firebase-applet-config.json';
import { REQUIRE_EMAIL_VERIFICATION } from './src/features/auth/authFlags';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const READ_ONLY_OPS = new Set([
  'getBusinessSummary',
  'listProducts',
  'getSale',
  'getReceipt',
  'getStockBalance',
  'listMovements',
  'getFinancialReport',
  'exportReport',
]);

export function createApp(billingService: PaystackBillingService = defaultPaystackBillingService) {
  const app = express();
  const defaultJsonParser = express.json({
    limit: '512kb',
    verify: (req, _res, buf) => {
      (req as AuthenticatedRequest).rawBody = buf;
    },
  });
  const voiceJsonParser = express.json({ limit: '15mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/v1/voice/analyze' || req.path === '/api/v1/voice/analyze-text') {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });
  app.use(attachReferenceId);
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  const requireAdmin = createPlatformAdminMiddleware(billingService);

  let operationsServicePromise: Promise<
    InstanceType<(typeof import('./backend/services/batch2Service'))['StickSmartOperationsService']>
  > | null = null;
  const getOperationsService = () => {
    if (!operationsServicePromise) {
      operationsServicePromise = Promise.all([
        import('./backend/firestoreAdminOperationsRepository'),
        import('./backend/services/batch2Service'),
      ]).then(
        ([{ createFirestoreAdminOperationsRepository }, { StickSmartOperationsService }]) =>
          new StickSmartOperationsService(createFirestoreAdminOperationsRepository())
      );
    }
    return operationsServicePromise;
  };

  // Public health check (never exposes secrets or keys)
  app.get('/api/v1/health', (_req, res) => {
    const geminiKey = (process.env.GEMINI_API_KEY ?? '').trim();
    res.json(
      okResponse({
        service: 'StickSmart Backend Operations',
        batch: 2,
        projectId: firebaseConfig.projectId,
        databaseConfigured: Boolean(firebaseConfig.firestoreDatabaseId),
        geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
        paystackConfigured: billingService.getPaystackStatus().configured,
        timestamp: new Date().toISOString(),
      })
    );
  });

  // Public billing status, server clock & active plan catalogue (zero secrets)
  app.get('/api/v1/billing/status', (_req, res) => {
    res.json(okResponse(billingService.getPublicStatus()));
  });

  // Authenticated merchant billing ledger read
  app.get(
    '/api/v1/billing/merchant-state/:merchantId',
    requireFirebaseAuthMiddleware,
    (req: AuthenticatedRequest, res) => {
      try {
        const merchantId = String(req.params.merchantId || '').trim();
        res.json(
          okResponse(
            billingService.getMerchantBillingState(
              merchantId,
              req.authUser!.uid,
              req.authUser!.email
            )
          )
        );
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Server-authoritative Paystack checkout session initialization
  app.post(
    '/api/v1/billing/checkout',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await billingService.initializeCheckout(req.authUser!, req.body);
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Server-to-server Paystack payment verification (never trusts browser success redirects)
  app.post(
    '/api/v1/billing/verify',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await billingService.verifyCheckoutReference(req.authUser!, req.body);
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Public Paystack Webhook endpoint (raw-body HMAC-SHA512 verified + idempotent)
  app.post('/api/v1/webhooks/paystack', async (req: AuthenticatedRequest, res) => {
    try {
      const signature = req.headers['x-paystack-signature'];
      const sigStr = Array.isArray(signature) ? signature[0] : signature;
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await billingService.handlePaystackWebhook(rawBody, sigStr, payload);
      res.status(200).json(okResponse(result));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  // Super Admin Billing & Ledger Endpoints (strict emailVerified + allowlist RBAC)
  app.get('/api/v1/admin/ledger', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      res.json(okResponse(billingService.getAdminLedgerSnapshot(req.authUser!)));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/plans/sync', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const plans = billingService.syncPlansFromAdmin(req.authUser!, req.body?.plans ?? req.body);
      res.json(okResponse({ plans }));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/settings/sync', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const settings = billingService.syncSettingsFromAdmin(req.authUser!, req.body);
      res.json(okResponse({ settings }));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/admins/sync', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const admins = billingService.syncAdminAllowlist(req.authUser!, req.body?.admins ?? req.body);
      res.json(okResponse({ admins }));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/subscriptions/sync', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const subscription = billingService.syncMerchantSubscriptionFromAdmin(
        req.authUser!,
        req.body?.subscription ?? req.body
      );
      res.json(okResponse({ subscription }));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/reconcile', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const ref = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
      const result = await billingService.reconcileReferenceByAdmin(req.authUser!, ref);
      res.json(okResponse(result));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  app.post('/api/v1/admin/refunds', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await billingService.initiateAdminRefund(req.authUser!, req.body);
      res.json(okResponse(result));
    } catch (err) {
      sendApiError(err, req, res);
    }
  });

  // Verify caller's Firebase ID token cleanly (requires zero IAM)
  app.post(
    '/api/v1/auth/verify',
    requireFirebaseAuthMiddleware,
    (req: AuthenticatedRequest, res) => {
      res.json(
        okResponse({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          emailVerified: req.authUser!.emailVerified,
        })
      );
    }
  );

  // Strict payload pre-flight validation for Create Business
  app.post(
    '/api/v1/validation/create-business',
    requireFirebaseAuthMiddleware,
    (req: AuthenticatedRequest, res) => {
      try {
        if (REQUIRE_EMAIL_VERIFICATION && !req.authUser!.emailVerified) {
          throw new AppDomainError(
            'EMAIL_NOT_VERIFIED',
            'Verify your email address before creating a business workspace.'
          );
        }
        const validated = parseStrictInput(CreateBusinessInputSchema, req.body);
        res.json(okResponse({ valid: true, normalized: validated }));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Cryptographic invitation token minting + SHA-256 hashing (raw token never stored in Firestore)
  app.post(
    '/api/v1/invitations/prepare',
    requireFirebaseAuthMiddleware,
    (req: AuthenticatedRequest, res) => {
      try {
        if (REQUIRE_EMAIL_VERIFICATION && !req.authUser!.emailVerified) {
          throw new AppDomainError(
            'EMAIL_NOT_VERIFIED',
            'Verify your email address before inviting staff.'
          );
        }
        const validated = parseStrictInput(InviteStaffInputSchema, req.body);
        const { rawToken, tokenHash } = generateSecureInvitationToken();
        res.json(
          okResponse({
            validated,
            rawToken,
            tokenHash,
            expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
          })
        );
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Constant-time invitation token verification against SHA-256 hash
  app.post(
    '/api/v1/invitations/verify-token',
    requireFirebaseAuthMiddleware,
    (req: AuthenticatedRequest, res) => {
      try {
        if (REQUIRE_EMAIL_VERIFICATION && !req.authUser!.emailVerified) {
          throw new AppDomainError(
            'EMAIL_NOT_VERIFIED',
            'Verify your email address before accepting an invitation.'
          );
        }
        const body = req.body as { invitationId?: unknown; token?: unknown; expectedTokenHash?: unknown };
        const parsed = parseStrictInput(AcceptInvitationInputSchema, {
          invitationId: body.invitationId,
          token: body.token,
        });
        const expectedHash = typeof body.expectedTokenHash === 'string' ? body.expectedTokenHash : '';
        if (!/^[a-f0-9]{64}$/.test(expectedHash)) {
          throw new AppDomainError('INVALID_TOKEN', 'Invitation verification hash is invalid.');
        }
        const presentedHash = hashInvitationToken(parsed.token);
        const match = crypto.timingSafeEqual(
          Buffer.from(presentedHash, 'hex'),
          Buffer.from(expectedHash, 'hex')
        );
        if (!match) {
          throw new AppDomainError('INVALID_TOKEN', 'Invitation verification token is invalid.');
        }
        res.json(okResponse({ verified: true, tokenHash: presentedHash }));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Stage 1-3 Demo Cleanup classifier endpoint (dry-run by default) — strictly Platform Admin only
  app.post(
    '/api/v1/admin/demo-cleanup',
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          records?: CleanupCandidateRecord[];
          stage?: 'dry_run' | 'quarantine' | 'purge';
          allowListedMerchantIds?: string[];
          confirmPhrase?: string;
        };
        const records = Array.isArray(body.records) ? body.records : [];
        if (!body.stage || body.stage === 'dry_run') {
          res.json(okResponse(runDemoCleanupDryRun(records)));
          return;
        }
        res.json(
          okResponse(
            executeDemoCleanupPlan(records, {
              stage: body.stage,
              allowListedMerchantIds: body.allowListedMerchantIds,
              confirmPhrase: body.confirmPhrase,
            })
          )
        );
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Server-side Sticksmartix unstructured sale parser (never returns secrets, creates draft_ai with zero stock effect)
  app.post(
    '/api/v1/sales/parse-text',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId : '';
        if (merchantId) {
          const ent = billingService.evaluateMerchantBackendEntitlement(merchantId);
          if (ent && !ent.canWrite) {
            throw new AppDomainError(
              ent.reasonCode ?? 'SUBSCRIPTION_EXPIRED_READ_ONLY',
              ent.reasonMessage ?? 'Subscription is in read-only mode.'
            );
          }
          if (ent && !ent.canUseAi) {
            throw new AppDomainError(
              'AI_QUOTA_REACHED',
              `Monthly Sticksmartix scan allowance reached on ${ent.planName}.`
            );
          }
        }
        const operationsService = await getOperationsService();
        const result = await operationsService.parseSaleText(
          {
            uid: req.authUser!.uid,
            email: req.authUser!.email,
            emailVerified: req.authUser!.emailVerified,
            displayName: req.authUser!.displayName,
            recentAuthTimestampMs: req.authUser!.recentAuthTimestampMs,
            source: 'client',
            requestId: req.referenceId,
          },
          req.body
        );
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Authenticated & privacy-hardened Sticksmartix Assistant endpoint
  app.post(
    '/api/v1/assistant/ask',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const merchantId =
          typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
        if (merchantId) {
          const ent = billingService.evaluateMerchantBackendEntitlement(merchantId);
          if (ent && !ent.canWrite) {
            throw new AppDomainError(
              ent.reasonCode ?? 'SUBSCRIPTION_EXPIRED_READ_ONLY',
              ent.reasonMessage ?? 'Subscription is in read-only mode.'
            );
          }
          if (ent && !ent.canUseAi) {
            throw new AppDomainError(
              'AI_QUOTA_REACHED',
              `Monthly Sticksmartix scan allowance reached on ${ent.planName}.`
            );
          }
        }

        const result = await defaultSticksmartixAssistantService.ask(req.authUser!.uid, {
          merchantId: merchantId || undefined,
          question: req.body?.question,
          workspaceContext: req.body?.workspaceContext,
          language: req.body?.language,
          history: req.body?.history,
        });
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Authenticated multilingual voice note transcription & smart record routing (Yoruba / Pidgin / English)
  app.post(
    '/api/v1/voice/analyze',
    requireFirebaseAuthMiddleware,
    voiceJsonParser,
    async (req: AuthenticatedRequest, res) => {
      try {
        const merchantId =
          typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
        if (merchantId) {
          const ent = billingService.evaluateMerchantBackendEntitlement(merchantId);
          if (ent && !ent.canWrite) {
            throw new AppDomainError(
              ent.reasonCode ?? 'SUBSCRIPTION_EXPIRED_READ_ONLY',
              ent.reasonMessage ?? 'Subscription is in read-only mode.'
            );
          }
          if (ent && !ent.canUseAi) {
            throw new AppDomainError(
              'AI_QUOTA_REACHED',
              `Monthly Sticksmartix scan allowance reached on ${ent.planName}.`
            );
          }
        }

        const result = await defaultVoiceNoteService.analyzeVoiceNote(
          req.authUser!.uid,
          req.body
        );
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  app.post(
    '/api/v1/voice/analyze-text',
    requireFirebaseAuthMiddleware,
    voiceJsonParser,
    async (req: AuthenticatedRequest, res) => {
      try {
        const merchantId =
          typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
        if (merchantId) {
          const ent = billingService.evaluateMerchantBackendEntitlement(merchantId);
          if (ent && !ent.canWrite) {
            throw new AppDomainError(
              ent.reasonCode ?? 'SUBSCRIPTION_EXPIRED_READ_ONLY',
              ent.reasonMessage ?? 'Subscription is in read-only mode.'
            );
          }
          if (ent && !ent.canUseAi) {
            throw new AppDomainError(
              'AI_QUOTA_REACHED',
              `Monthly Sticksmartix scan allowance reached on ${ent.planName}.`
            );
          }
        }

        const result = await defaultVoiceNoteService.analyzeTextNote(
          req.authUser!.uid,
          req.body
        );
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Unified Batch 2 server operation endpoint (verified against Firebase Auth, membership, store & state)
  app.post(
    '/api/v1/ops/:operation',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const opName = String(req.params.operation || '');
        const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId : '';
        if (merchantId && !READ_ONLY_OPS.has(opName)) {
          const ent = billingService.evaluateMerchantBackendEntitlement(merchantId);
          if (ent && !ent.canWrite) {
            throw new AppDomainError(
              ent.reasonCode ?? 'SUBSCRIPTION_EXPIRED_READ_ONLY',
              ent.reasonMessage ?? 'Subscription is in read-only mode.'
            );
          }
        }
        const operationsService = await getOperationsService();
        const result = await operationsService.executeOperation(
          opName,
          {
            uid: req.authUser!.uid,
            email: req.authUser!.email,
            emailVerified: req.authUser!.emailVerified,
            displayName: req.authUser!.displayName,
            recentAuthTimestampMs: req.authUser!.recentAuthTimestampMs,
            source: 'client',
            requestId: req.referenceId,
          },
          req.body
        );
        res.json(okResponse(result));
      } catch (err) {
        sendApiError(err, req, res);
      }
    }
  );

  // Strictly allowlisted asset download endpoint (forces attachment headers cleanly in dev & prod)
  app.get('/api/v1/assets/download', (req, res) => {
    const rawFile = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    const match = /^(brand|videos)\/([a-zA-Z0-9._-]+)$/.exec(rawFile);
    if (!match) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_ASSET_PATH', message: 'Invalid downloadable asset path.' },
      });
      return;
    }

    const [, folder, filename] = match;
    if (filename.includes('..') || !/\.(svg|png|mp4)$/i.test(filename)) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_ASSET_NAME', message: 'Unsupported asset file type.' },
      });
      return;
    }

    const publicCandidate = path.resolve(__dirname, 'public', folder, filename);
    const distCandidate = path.resolve(__dirname, 'dist', folder, filename);
    const resolvedPath = fs.existsSync(publicCandidate)
      ? publicCandidate
      : fs.existsSync(distCandidate)
      ? distCandidate
      : null;

    if (!resolvedPath || !fs.statSync(resolvedPath).isFile()) {
      res.status(404).json({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Requested file was not found.' },
      });
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    const mimeType =
      ext === '.mp4'
        ? 'video/mp4'
        : ext === '.svg'
        ? 'image/svg+xml; charset=utf-8'
        : 'image/png';

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolvedPath);
  });

  // Unknown API routes return clean JSON 404 envelope
  app.use('/api', (req: AuthenticatedRequest, res) => {
    res.status(404).json({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
        referenceId: req.referenceId,
      },
    });
  });

  // Ensure body-parser errors (e.g. 413 payload too large, 400 invalid JSON) always return JSON
  app.use(
    (
      err: unknown,
      req: AuthenticatedRequest,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const typed = err as { status?: number; type?: string; message?: string } | null;
      if (typed?.type === 'entity.too.large' || typed?.status === 413) {
        res.status(413).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'That recording is too large to send. Please keep voice notes shorter and try again.',
            referenceId: req.referenceId,
          },
        });
        return;
      }
      if (typed?.status === 400 && typed?.type === 'entity.parse.failed') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'The request payload could not be read. Please try again.',
            referenceId: req.referenceId,
          },
        });
        return;
      }
      sendApiError(err, req, res);
    }
  );

  return app;
}

async function startServer() {
  if (!process.env.VERCEL) {
    await import('dotenv/config');
  }
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`StickSmart server listening on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start StickSmart server:', err);
    process.exit(1);
  });
}
