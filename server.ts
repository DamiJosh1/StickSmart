import 'dotenv/config';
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
  requireFirebaseAuthMiddleware,
  sendApiError,
  type AuthenticatedRequest,
} from './backend/middleware';
import { generateSecureInvitationToken, hashInvitationToken } from './backend/services/foundationHandlers';
import { createFirestoreAdminOperationsRepository } from './backend/firestoreAdminOperationsRepository';
import { StickSmartOperationsService } from './backend/services/batch2Service';
import { executeDemoCleanupPlan, runDemoCleanupDryRun, type CleanupCandidateRecord } from './backend/domain/cleanup';
import firebaseConfig from './firebase-applet-config.json';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));
  app.use(attachReferenceId);

  const operationsService = new StickSmartOperationsService(
    createFirestoreAdminOperationsRepository()
  );

  // Public health check (never exposes secrets or keys)
  app.get('/api/v1/health', (_req, res) => {
    res.json(
      okResponse({
        service: 'StickSmart Backend Operations',
        batch: 2,
        projectId: firebaseConfig.projectId,
        databaseConfigured: Boolean(firebaseConfig.firestoreDatabaseId),
        timestamp: new Date().toISOString(),
      })
    );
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
        if (!req.authUser!.emailVerified) {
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
        if (!req.authUser!.emailVerified) {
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
        if (!req.authUser!.emailVerified) {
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

  // Stage 1-3 Demo Cleanup classifier endpoint (dry-run by default)
  app.post(
    '/api/v1/admin/demo-cleanup',
    requireFirebaseAuthMiddleware,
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

  // Server-side Gemini AI unstructured sale parser (never returns secrets, creates draft_ai with zero stock effect)
  app.post(
    '/api/v1/sales/parse-text',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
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

  // Unified Batch 2 server operation endpoint (verified against Firebase Auth, membership, store & state)
  app.post(
    '/api/v1/ops/:operation',
    requireFirebaseAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      try {
        const opName = String(req.params.operation || '');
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

  return app;
}

async function startServer() {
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
