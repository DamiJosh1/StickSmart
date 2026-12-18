// Standard Backend Response & Safe Error Envelope (Batch 1 + Batch 2 Operations)

export type ApiErrorCode =
  // Batch 1 Foundation Errors
  | 'UNAUTHENTICATED'
  | 'EMAIL_NOT_VERIFIED'
  | 'FORBIDDEN'
  | 'PERMISSION_DENIED'
  | 'VALIDATION_ERROR'
  | 'VALIDATION_FAILED'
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
  | 'INTERNAL_ERROR'
  // Batch 2 Operations Errors
  | 'FORBIDDEN_STORE'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IN_PROGRESS'
  | 'RETRY_LATER'
  | 'INTERNAL_RETRY'
  | 'CONFLICT_REQUIRES_REVIEW'
  | 'RATE_LIMITED'
  | 'DUPLICATE_BARCODE'
  | 'DUPLICATE_SKU'
  | 'DUPLICATE_VARIANT'
  | 'VARIANT_REQUIRED'
  | 'UNIT_REQUIRED'
  | 'UNIT_NOT_FOUND'
  | 'FRACTIONAL_BASE_UNIT'
  | 'CONVERSION_UNCONFIRMED'
  | 'INVALID_FACTOR'
  | 'BASE_UNIT_FACTOR'
  | 'DUPLICATE_UNIT'
  | 'KIND_MISMATCH'
  | 'CHAINED_CONVERSION'
  | 'FACTOR_IN_USE'
  | 'BASE_UNIT_LOCKED'
  | 'AMBIGUOUS_LABEL'
  | 'FIELD_IMMUTABLE'
  | 'OPEN_REFERENCES'
  | 'OPENING_EXISTS'
  | 'COUNT_NOT_OPEN'
  | 'INSUFFICIENT_STOCK'
  | 'UNRESOLVED_LINES'
  | 'ALREADY_CONFIRMED'
  | 'ALREADY_VOIDED'
  | 'ALREADY_REVERSED'
  | 'NOT_A_DRAFT'
  | 'PERIOD_LOCKED'
  | 'PAYMENT_EXCEEDS_TOTAL'
  | 'OVERPAYMENT'
  | 'DOCUMENT_NOT_PAYABLE'
  | 'DISPOSITION_REQUIRED'
  | 'RETURN_EXCEEDS_SOLD'
  | 'RETURN_EXCEEDS_RECEIVED'
  | 'APPROVAL_REQUIRED'
  | 'SELF_APPROVAL_NOT_ALLOWED'
  | 'BALANCE_CHANGED'
  | 'REASON_REQUIRED'
  | 'INTEGRITY_MISMATCH'
  | 'OVER_RECEIPT'
  | 'PURCHASE_CANCELLED'
  | 'NOTHING_OUTSTANDING'
  | 'STOCK_ALREADY_SOLD'
  | 'SUPPLIER_ARCHIVED'
  | 'OPEN_BALANCE_ACK_REQUIRED'
  | 'EDIT_WINDOW_CLOSED'
  | 'CATEGORY_IN_USE'
  | 'RANGE_TOO_LARGE'
  | 'EXPORT_TOO_LARGE'
  | 'PARSE_FAILED'
  | 'UNIDENTIFIED_ONLY'
  // Monetization & Entitlement Errors
  | 'SUBSCRIPTION_REQUIRED'
  | 'SUBSCRIPTION_EXPIRED_READ_ONLY'
  | 'MERCHANT_SUSPENDED'
  | 'PAYMENT_PAST_DUE'
  | 'PLAN_LIMIT_REACHED'
  | 'AI_QUOTA_REACHED'
  | 'TRIAL_ALREADY_CLAIMED'
  | 'PAYMENT_NOT_CONFIGURED'
  | 'PAYMENT_VERIFICATION_FAILED'
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'INVALID_WEBHOOK_SIGNATURE'
  | 'ASSISTANT_UNAVAILABLE';

export interface AppWarning {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  requestId?: string;
}

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  fields?: Record<string, string>;
  details?: Record<string, unknown>;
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

export function okResponse<T>(data: T, requestId?: string): ApiSuccess<T> {
  return requestId ? { ok: true, data, requestId } : { ok: true, data };
}

export function errorResponse(
  code: ApiErrorCode,
  message: string,
  fields?: Record<string, string>,
  referenceId = createReferenceId(),
  details?: Record<string, unknown>
): ApiFailure {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
      ...(details && Object.keys(details).length > 0 ? { details } : {}),
      referenceId,
    },
  };
}

export class AppDomainError extends Error {
  public readonly code: ApiErrorCode;
  public readonly httpStatus: number;
  public readonly fields?: Record<string, string>;
  public readonly details?: Record<string, unknown>;
  public readonly referenceId: string;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: {
      httpStatus?: number;
      fields?: Record<string, string>;
      details?: Record<string, unknown>;
      referenceId?: string;
    }
  ) {
    super(message);
    this.name = 'AppDomainError';
    this.code = code;
    this.httpStatus = options?.httpStatus ?? defaultHttpStatusForCode(code);
    this.fields = options?.fields;
    this.details = options?.details;
    this.referenceId = options?.referenceId ?? createReferenceId();
  }

  toResponse(): ApiFailure {
    return errorResponse(this.code, this.message, this.fields, this.referenceId, this.details);
  }
}

export function defaultHttpStatusForCode(code: ApiErrorCode): number {
  switch (code) {
    case 'UNAUTHENTICATED':
    case 'RECENT_AUTH_REQUIRED':
      return 401;
    case 'EMAIL_NOT_VERIFIED':
    case 'FORBIDDEN':
    case 'FORBIDDEN_STORE':
    case 'PERMISSION_DENIED':
    case 'INVITATION_EMAIL_MISMATCH':
    case 'ACCOUNT_DEACTIVATED':
    case 'SELF_APPROVAL_NOT_ALLOWED':
      return 403;
    case 'NOT_FOUND':
    case 'UNIT_NOT_FOUND':
      return 404;
    case 'VALIDATION_ERROR':
    case 'VALIDATION_FAILED':
    case 'VARIANT_REQUIRED':
    case 'UNIT_REQUIRED':
    case 'FRACTIONAL_BASE_UNIT':
    case 'CONVERSION_UNCONFIRMED':
    case 'INVALID_FACTOR':
    case 'BASE_UNIT_FACTOR':
    case 'KIND_MISMATCH':
    case 'CHAINED_CONVERSION':
    case 'AMBIGUOUS_LABEL':
    case 'DISPOSITION_REQUIRED':
    case 'REASON_REQUIRED':
    case 'RANGE_TOO_LARGE':
    case 'EXPORT_TOO_LARGE':
      return 400;
    case 'RATE_LIMITED':
      return 429;
    case 'CONFLICT':
    case 'IDEMPOTENCY_CONFLICT':
    case 'IDEMPOTENCY_KEY_REUSED':
    case 'IN_PROGRESS':
    case 'CONFLICT_REQUIRES_REVIEW':
    case 'SOLE_OWNER_BLOCKED':
    case 'LAST_ACTIVE_STORE_BLOCKED':
    case 'INVITATION_EXPIRED':
    case 'INVITATION_REVOKED':
    case 'INVALID_TOKEN':
    case 'CURRENCY_IMMUTABLE':
    case 'DUPLICATE_BARCODE':
    case 'DUPLICATE_SKU':
    case 'DUPLICATE_VARIANT':
    case 'DUPLICATE_UNIT':
    case 'FACTOR_IN_USE':
    case 'BASE_UNIT_LOCKED':
    case 'FIELD_IMMUTABLE':
    case 'OPEN_REFERENCES':
    case 'OPENING_EXISTS':
    case 'COUNT_NOT_OPEN':
    case 'INSUFFICIENT_STOCK':
    case 'UNRESOLVED_LINES':
    case 'ALREADY_CONFIRMED':
    case 'ALREADY_VOIDED':
    case 'ALREADY_REVERSED':
    case 'NOT_A_DRAFT':
    case 'PERIOD_LOCKED':
    case 'PAYMENT_EXCEEDS_TOTAL':
    case 'OVERPAYMENT':
    case 'DOCUMENT_NOT_PAYABLE':
    case 'RETURN_EXCEEDS_SOLD':
    case 'RETURN_EXCEEDS_RECEIVED':
    case 'APPROVAL_REQUIRED':
    case 'BALANCE_CHANGED':
    case 'INTEGRITY_MISMATCH':
    case 'OVER_RECEIPT':
    case 'PURCHASE_CANCELLED':
    case 'NOTHING_OUTSTANDING':
    case 'STOCK_ALREADY_SOLD':
    case 'SUPPLIER_ARCHIVED':
    case 'OPEN_BALANCE_ACK_REQUIRED':
    case 'EDIT_WINDOW_CLOSED':
    case 'CATEGORY_IN_USE':
    case 'UNIDENTIFIED_ONLY':
    case 'TRIAL_ALREADY_CLAIMED':
    case 'PAYMENT_AMOUNT_MISMATCH':
      return 409;
    case 'SUBSCRIPTION_REQUIRED':
    case 'SUBSCRIPTION_EXPIRED_READ_ONLY':
    case 'PAYMENT_PAST_DUE':
      return 402;
    case 'MERCHANT_SUSPENDED':
    case 'PLAN_LIMIT_REACHED':
    case 'AI_QUOTA_REACHED':
      return 403;
    case 'INVALID_WEBHOOK_SIGNATURE':
      return 401;
    case 'PAYMENT_VERIFICATION_FAILED':
      return 422;
    case 'PAYMENT_NOT_CONFIGURED':
    case 'ASSISTANT_UNAVAILABLE':
    case 'RETRY_LATER':
    case 'INTERNAL_RETRY':
      return 503;
    case 'PARSE_FAILED':
      return 422;
    default:
      return 500;
  }
}
