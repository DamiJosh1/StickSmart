import { defaultPaystackBillingService } from './services/paystackBillingService';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json';
import {
  AppDomainError,
  createReferenceId,
  errorResponse,
} from '../src/shared';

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

/**
 * Verifies Firebase ID tokens using projectId only (requires ZERO IAM on Starter Tier projects).
 */
function getAdminAuth() {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId.includes('remixed-project-id')) {
    throw new AppDomainError('INTERNAL_ERROR', 'Firebase project configuration is missing.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  return getAuth(app);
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
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: (decoded.email ?? '').toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
      recentAuthTimestampMs: typeof decoded.auth_time === 'number' ? decoded.auth_time * 1000 : undefined,
    };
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
