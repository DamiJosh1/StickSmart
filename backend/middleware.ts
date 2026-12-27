import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import firebaseConfig from '../firebase-applet-config.json';
import {
  AppDomainError,
  createReferenceId,
  errorResponse,
} from '../src/shared';
import { defaultPaystackBillingService } from './services/paystackBillingService';

export interface VerifiedRequestUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  recentAuthTimestampMs?: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedRequestUser;
  referenceId?: string;
  rawBody?: Buffer;
}

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
  fetchedAtMs: number;
}

let certCache: CertCache | null = null;

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const b64 = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  const parsed = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JWT segment is not a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const b64 = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  return Buffer.from(b64, 'base64');
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 60 ? seconds : 3600;
}

async function getGoogleCerts(forceRefresh = false): Promise<Record<string, string>> {
  const nowMs = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > nowMs) {
    return certCache.certs;
  }
  if (forceRefresh && certCache && nowMs - certCache.fetchedAtMs < 60_000) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public keys (HTTP ${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  certCache = {
    certs,
    fetchedAtMs: nowMs,
    expiresAtMs: nowMs + maxAgeSec * 1000,
  };
  return certs;
}

/**
 * Verifies a Firebase ID token strictly per Google's official specification using Node built-in
 * crypto (RS256 against Google securetoken X.509 certificates). Avoids firebase-admin/auth's
 * jwks-rsa + jose CJS/ESM incompatibility on serverless runtimes.
 */
async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedRequestUser> {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId.includes('remixed-project-id')) {
    throw new AppDomainError('INTERNAL_ERROR', 'Firebase project configuration is missing.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Malformed JWT structure.');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== 'RS256') {
    throw new Error('Unexpected JWT signing algorithm.');
  }
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid) {
    throw new Error('JWT missing key ID.');
  }

  let certs = await getGoogleCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    certs = await getGoogleCerts(true);
    certPem = certs[kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, decodeBase64UrlBuffer(sigB64));
  if (!signatureValid) {
    throw new Error('Invalid JWT signature.');
  }

  const payload = decodeBase64UrlJson(payloadB64);
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience.');
  }
  if (payload.iss !== expectedIss) {
    throw new Error('Invalid token issuer.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at time is invalid.');
  }
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300) {
    throw new Error('Token auth_time is invalid.');
  }
  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!uid || uid.length > 128) {
    throw new Error('Token subject is invalid.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
    displayName: typeof payload.name === 'string' ? payload.name : undefined,
    recentAuthTimestampMs: payload.auth_time * 1000,
  };
}

export function attachReferenceId(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const refId = createReferenceId('req');
  req.referenceId = refId;
  res.setHeader('X-Request-Id', refId);
  next();
}

export async function requireFirebaseAuthMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const refId = req.referenceId ?? createReferenceId('req');
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json(errorResponse('UNAUTHENTICATED', 'Authentication is required.', undefined, refId));
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json(errorResponse('UNAUTHENTICATED', 'Authentication token is missing.', undefined, refId));
    return;
  }

  try {
    req.authUser = await verifyFirebaseIdToken(idToken);
    next();
  } catch {
    res.status(401).json(
      errorResponse(
        'UNAUTHENTICATED',
        'Your session expired or is invalid. Please sign in again.',
        undefined,
        refId
      )
    );
  }
}

export function createPlatformAdminMiddleware(
  billing = defaultPaystackBillingService
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    await requireFirebaseAuthMiddleware(req, res, () => {
      const user = req.authUser;
      const refId = req.referenceId ?? createReferenceId('req');
      if (!user || !user.emailVerified) {
        res
          .status(403)
          .json(
            errorResponse(
              'EMAIL_NOT_VERIFIED',
              'Verified email authentication is required for platform administration.',
              undefined,
              refId
            )
          );
        return;
      }
      if (!billing.isAllowedPlatformAdminEmail(user.email)) {
        res
          .status(403)
          .json(
            errorResponse(
              'PERMISSION_DENIED',
              'Only explicitly authorized StickSmart Platform Administrators can access this endpoint.',
              undefined,
              refId
            )
          );
        return;
      }
      next();
    });
  };
}

export const requirePlatformAdminMiddleware = createPlatformAdminMiddleware();

export function sendApiError(err: unknown, req: AuthenticatedRequest, res: Response): void {
  const refId = req.referenceId ?? createReferenceId('req');
  if (err instanceof AppDomainError) {
    res.status(err.httpStatus).json(err.toResponse());
    return;
  }
  console.error(`[${refId}] Unexpected backend error:`, err);
  res
    .status(500)
    .json(
      errorResponse(
        'INTERNAL_ERROR',
        'Something went wrong while processing your request.',
        undefined,
        refId
      )
    );
}
