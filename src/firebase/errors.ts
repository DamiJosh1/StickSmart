import type { Auth } from 'firebase/auth';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Mandated structured Firestore error formatter capturing Auth & path context without PII leaks in UI.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  authInstance?: Auth | null
): never {
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type AuthErrorContext =
  | 'login'
  | 'register'
  | 'password_reset'
  | 'password_update'
  | 'reauth'
  | 'verify_email'
  | 'oauth';

/**
 * Single-module safe Firebase Auth error mapper (Batch 1 PDF Page 31).
 * Never leaks raw auth/* codes and never reveals whether an email exists during sign-in or reset.
 */
export function mapFirebaseAuthError(error: unknown, context: AuthErrorContext = 'login'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      if (context === 'reauth') {
        return 'The current password you entered is incorrect. Please try again.';
      }
      if (context === 'password_reset') {
        // Silent privacy-preserving UX handled by caller
        return 'If an account matches that email address, reset instructions have been sent.';
      }
      return 'Invalid email or password. Please check your credentials and try again.';

    case 'auth/invalid-email':
      return 'Please enter a valid email address.';

    case 'auth/email-already-in-use':
      return 'An account with this email address already exists. Sign in instead or reset your password.';

    case 'auth/weak-password':
      return 'Choose a stronger password with at least 8 characters, including letters and numbers.';

    case 'auth/too-many-requests':
      if (context === 'verify_email') {
        return 'A verification link was requested recently, so please check your Inbox, Spam, Junk, or Promotions folder first. If you still do not see it, wait 20 seconds and tap Resend email.';
      }
      return 'Too many attempts right now. Please wait a moment and try again.';

    case 'auth/user-disabled':
      return 'This account has been deactivated. Contact support or your business administrator.';

    case 'auth/requires-recent-login':
      return 'For your security, please verify your password or sign in again before completing this action.';

    case 'auth/network-request-failed':
      return 'Network connection unavailable. Check your internet access and try again.';

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled before completion.';

    case 'auth/popup-blocked':
      return 'Pop-up sign-in was blocked by your browser. Allow pop-ups for this site and tap Google again, or sign in with your email and password.';

    case 'auth/operation-not-supported-in-this-environment':
      return 'Google pop-up sign-in is not supported in this browser view. Open Sticksmartix directly in Safari or Chrome, or sign in with your email and password.';

    case 'auth/missing-initial-state':
    case 'auth/bad-request': {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      return `Google sign-in could not complete on "${host}". Confirm "${host}" is added under Firebase Console → Authentication → Settings → Authorized domains, allow pop-ups, and try again (or use email and password).`;
    }

    case 'auth/unauthorized-domain': {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      return `This domain (${host}) is not authorized for sign-in in Firebase yet. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`;
    }

    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with your email and password instead.';

    case 'auth/operation-not-allowed':
      if (context === 'oauth') {
        return 'Google sign-in is not enabled on this Firebase project yet. Enable Google under Firebase Console → Authentication → Sign-in method.';
      }
      return 'Email/password sign-in is not yet enabled on this Firebase project. Use Google sign-in or enable Email/Password under Firebase Console → Authentication → Sign-in method.';

    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This verification or reset link has expired or already been used. Request a new link.';

    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
    case 'auth/missing-continue-uri':
      return 'This site domain is not allowlisted for verification links yet. Add this domain under Firebase Console → Authentication → Settings → Authorized domains.';

    case 'auth/internal-error': {
      if (context === 'oauth') {
        const host =
          typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : 'this domain';
        return `Google sign-in was interrupted on "${host}". Allow pop-ups for this site and verify "${host}" is in Firebase Authorized domains, or sign in with email and password.`;
      }
      return 'Unable to complete your request right now. Please try again.';
    }

    default:
      if (
        context === 'oauth' &&
        error instanceof Error &&
        /requested action is invalid/i.test(error.message)
      ) {
        const host =
          typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : 'this domain';
        return `Google sign-in could not verify "${host}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, allow pop-ups, and try again.`;
      }
      if (
        error instanceof Error &&
        error.message &&
        !error.message.includes('auth/') &&
        !error.message.trim().startsWith('{')
      ) {
        return error.message;
      }
      if (context === 'register') {
        return 'Could not create your account right now. Please try again.';
      }
      if (context === 'verify_email') {
        return 'We could not send the confirmation link just now. Please check your internet connection and try again in a moment.';
      }
      if (context === 'password_reset') {
        return 'Unable to process your reset request right now. Please try again.';
      }
      return 'Unable to sign in right now. Please try again.';
  }
}
