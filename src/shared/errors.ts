// Standard Backend Response & Safe Error Envelope (Batch 1 PDF Page 46)

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'EMAIL_NOT_VERIFIED'
  | 'FORBIDDEN'
  | 'PERMISSION_DENIED'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'RECENT_AUTH_REQUIRED'
  | 'SOLE_OWNER_BLOCKED'
  | 'LAST_ACTIVE_STORE_BLOCKED'
  | 'INVITATION_EXPIRED'
  | 'INVITATION_EMAIL_MISMATCH'
  | 'INVITATION_REVOKED'
  | 'INVALID_TOKEN'
  | 'ACCOUNT_DEACTIVATED'
  | 'CURRENCY_IMMUTABLE'
  | 'INTERNAL_ERROR';

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  fields?: Record<string, string>;
  referenceId: string;
}

export interface ApiFailure {
  ok: false;
  error: ApiErrorPayload;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export function createReferenceId(prefix = 'ref'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function okResponse<T>(data: T): ApiSuccess<T> {
  return { ok: true, data };
}

export function errorResponse(
  code: ApiErrorCode,
  message: string,
  fields?: Record<string, string>,
  referenceId = createReferenceId()
): ApiFailure {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
      referenceId,
    },
  };
}

export class AppDomainError extends Error {
  public readonly code: ApiErrorCode;
  public readonly httpStatus: number;
  public readonly fields?: Record<string, string>;
  public readonly referenceId: string;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: {
      httpStatus?: number;
      fields?: Record<string, string>;
      referenceId?: string;
    }
  ) {
    super(message);
    this.name = 'AppDomainError';
    this.code = code;
    this.httpStatus = options?.httpStatus ?? defaultHttpStatusForCode(code);
    this.fields = options?.fields;
    this.referenceId = options?.referenceId ?? createReferenceId();
  }

  toResponse(): ApiFailure {
    return errorResponse(this.code, this.message, this.fields, this.referenceId);
  }
}

export function defaultHttpStatusForCode(code: ApiErrorCode): number {
  switch (code) {
    case 'UNAUTHENTICATED':
    case 'RECENT_AUTH_REQUIRED':
      return 401;
    case 'EMAIL_NOT_VERIFIED':
    case 'FORBIDDEN':
    case 'PERMISSION_DENIED':
    case 'INVITATION_EMAIL_MISMATCH':
    case 'ACCOUNT_DEACTIVATED':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'VALIDATION_ERROR':
      return 400;
    case 'CONFLICT':
    case 'IDEMPOTENCY_CONFLICT':
    case 'SOLE_OWNER_BLOCKED':
    case 'LAST_ACTIVE_STORE_BLOCKED':
    case 'INVITATION_EXPIRED':
    case 'INVITATION_REVOKED':
    case 'INVALID_TOKEN':
    case 'CURRENCY_IMMUTABLE':
      return 409;
    default:
      return 500;
  }
}
