// src/shared/errors.ts
function createReferenceId(prefix = "ref") {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}
function okResponse(data, requestId) {
  return requestId ? { ok: true, data, requestId } : { ok: true, data };
}
function errorResponse(code, message, fields, referenceId = createReferenceId(), details) {
  return {
    ok: false,
    error: {
      code,
      message,
      ...fields && Object.keys(fields).length > 0 ? { fields } : {},
      ...details && Object.keys(details).length > 0 ? { details } : {},
      referenceId
    }
  };
}
var AppDomainError = class extends Error {
  constructor(code, message, options) {
    super(message);
    this.name = "AppDomainError";
    this.code = code;
    this.httpStatus = options?.httpStatus ?? defaultHttpStatusForCode(code);
    this.fields = options?.fields;
    this.details = options?.details;
    this.referenceId = options?.referenceId ?? createReferenceId();
  }
  toResponse() {
    return errorResponse(this.code, this.message, this.fields, this.referenceId, this.details);
  }
};
function defaultHttpStatusForCode(code) {
  switch (code) {
    case "UNAUTHENTICATED":
    case "RECENT_AUTH_REQUIRED":
      return 401;
    case "EMAIL_NOT_VERIFIED":
    case "FORBIDDEN":
    case "FORBIDDEN_STORE":
    case "PERMISSION_DENIED":
    case "INVITATION_EMAIL_MISMATCH":
    case "ACCOUNT_DEACTIVATED":
    case "SELF_APPROVAL_NOT_ALLOWED":
      return 403;
    case "NOT_FOUND":
    case "UNIT_NOT_FOUND":
      return 404;
    case "VALIDATION_ERROR":
    case "VALIDATION_FAILED":
    case "VARIANT_REQUIRED":
    case "UNIT_REQUIRED":
    case "FRACTIONAL_BASE_UNIT":
    case "CONVERSION_UNCONFIRMED":
    case "INVALID_FACTOR":
    case "BASE_UNIT_FACTOR":
    case "KIND_MISMATCH":
    case "CHAINED_CONVERSION":
    case "AMBIGUOUS_LABEL":
    case "DISPOSITION_REQUIRED":
    case "REASON_REQUIRED":
    case "RANGE_TOO_LARGE":
    case "EXPORT_TOO_LARGE":
      return 400;
    case "RATE_LIMITED":
      return 429;
    case "CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
    case "IDEMPOTENCY_KEY_REUSED":
    case "IN_PROGRESS":
    case "CONFLICT_REQUIRES_REVIEW":
    case "SOLE_OWNER_BLOCKED":
    case "LAST_ACTIVE_STORE_BLOCKED":
    case "INVITATION_EXPIRED":
    case "INVITATION_REVOKED":
    case "INVALID_TOKEN":
    case "CURRENCY_IMMUTABLE":
    case "DUPLICATE_BARCODE":
    case "DUPLICATE_SKU":
    case "DUPLICATE_VARIANT":
    case "DUPLICATE_UNIT":
    case "FACTOR_IN_USE":
    case "BASE_UNIT_LOCKED":
    case "FIELD_IMMUTABLE":
    case "OPEN_REFERENCES":
    case "OPENING_EXISTS":
    case "COUNT_NOT_OPEN":
    case "INSUFFICIENT_STOCK":
    case "UNRESOLVED_LINES":
    case "ALREADY_CONFIRMED":
    case "ALREADY_VOIDED":
    case "ALREADY_REVERSED":
    case "NOT_A_DRAFT":
    case "PERIOD_LOCKED":
    case "PAYMENT_EXCEEDS_TOTAL":
    case "OVERPAYMENT":
    case "DOCUMENT_NOT_PAYABLE":
    case "RETURN_EXCEEDS_SOLD":
    case "RETURN_EXCEEDS_RECEIVED":
    case "APPROVAL_REQUIRED":
    case "BALANCE_CHANGED":
    case "INTEGRITY_MISMATCH":
    case "OVER_RECEIPT":
    case "PURCHASE_CANCELLED":
    case "NOTHING_OUTSTANDING":
    case "STOCK_ALREADY_SOLD":
    case "SUPPLIER_ARCHIVED":
    case "OPEN_BALANCE_ACK_REQUIRED":
    case "EDIT_WINDOW_CLOSED":
    case "CATEGORY_IN_USE":
    case "UNIDENTIFIED_ONLY":
    case "TRIAL_ALREADY_CLAIMED":
    case "PAYMENT_AMOUNT_MISMATCH":
      return 409;
    case "SUBSCRIPTION_REQUIRED":
    case "SUBSCRIPTION_EXPIRED_READ_ONLY":
    case "PAYMENT_PAST_DUE":
      return 402;
    case "MERCHANT_SUSPENDED":
    case "PLAN_LIMIT_REACHED":
    case "AI_QUOTA_REACHED":
      return 403;
    case "INVALID_WEBHOOK_SIGNATURE":
      return 401;
    case "PAYMENT_VERIFICATION_FAILED":
      return 422;
    case "PAYMENT_NOT_CONFIGURED":
    case "ASSISTANT_UNAVAILABLE":
    case "RETRY_LATER":
    case "INTERNAL_RETRY":
      return 503;
    case "PARSE_FAILED":
      return 422;
    default:
      return 500;
  }
}

// src/shared/validation.ts
import { z } from "zod";

// src/shared/permissions.ts
var PERMISSION_KEYS = {
  // Batch 1 Foundation Permissions
  BUSINESS_VIEW: "business.view",
  BUSINESS_MANAGE: "business.manage",
  STORES_VIEW: "stores.view",
  STORES_MANAGE: "stores.manage",
  PRODUCTS_VIEW: "products.view",
  PRODUCTS_MANAGE: "products.manage",
  INVENTORY_VIEW: "inventory.view",
  INVENTORY_ADJUST: "inventory.adjust",
  SALES_CREATE: "sales.create",
  SALES_VIEW: "sales.view",
  SALES_VOID: "sales.void",
  PURCHASES_MANAGE: "purchases.manage",
  EXPENSES_MANAGE: "expenses.manage",
  SUPPLIERS_MANAGE: "suppliers.manage",
  STOCKTAKE_MANAGE: "stocktake.manage",
  CLOSEOUT_MANAGE: "closeout.manage",
  REPORTS_VIEW: "reports.view",
  AI_USE: "ai.use",
  STAFF_VIEW: "staff.view",
  STAFF_MANAGE: "staff.manage",
  AUDIT_VIEW: "audit.view",
  BILLING_MANAGE: "billing.manage",
  // Batch 2 Catalogue Permissions
  PRODUCT_VIEW: "product.view",
  PRODUCT_CREATE: "product.create",
  PRODUCT_EDIT: "product.edit",
  PRODUCT_PRICE_CHANGE: "product.price.change",
  PRODUCT_ARCHIVE: "product.archive",
  PRODUCT_DELETE: "product.delete",
  PRODUCT_MANAGE: "product.manage",
  // Batch 2 Inventory Permissions
  STOCK_VIEW: "stock.view",
  STOCK_OPENING: "stock.opening",
  STOCK_ADJUST: "stock.adjust",
  STOCK_ADJUST_APPROVE: "stock.adjust.approve",
  STOCK_COUNT: "stock.count",
  STOCK_COUNT_COMPLETE: "stock.count.complete",
  STOCK_RECONCILE: "stock.reconcile",
  // Batch 2 Sales & Returns Permissions
  SALE_VIEW: "sale.view",
  SALE_CREATE: "sale.create",
  SALE_DISCOUNT: "sale.discount",
  SALE_PRICE_OVERRIDE: "sale.price.override",
  SALE_BACKDATE: "sale.backdate",
  SALE_CATCHUP: "sale.catchup",
  SALE_RETURN: "sale.return",
  SALE_RETURN_APPROVE: "sale.return.approve",
  SALE_VOID: "sale.void",
  // Batch 2 Payments Permissions
  PAYMENT_VIEW: "payment.view",
  PAYMENT_CREATE: "payment.create",
  PAYMENT_RECONCILE: "payment.reconcile",
  // Batch 2 Purchasing & Supplier Permissions
  PURCHASE_VIEW: "purchase.view",
  PURCHASE_CREATE: "purchase.create",
  PURCHASE_RECEIVE: "purchase.receive",
  PURCHASE_RECEIVE_REVERSE: "purchase.receive.reverse",
  PURCHASE_MANAGE: "purchase.manage",
  PURCHASE_RETURN: "purchase.return",
  SUPPLIER_VIEW: "supplier.view",
  SUPPLIER_MANAGE: "supplier.manage",
  SUPPLIER_PAY: "supplier.pay",
  // Batch 2 Expenses Permissions
  EXPENSE_VIEW: "expense.view",
  EXPENSE_CREATE: "expense.create",
  EXPENSE_EDIT: "expense.edit",
  EXPENSE_MANAGE: "expense.manage",
  // Batch 2 Transfers Permissions
  TRANSFER_VIEW: "transfer.view",
  TRANSFER_CREATE: "transfer.create",
  TRANSFER_DISPATCH: "transfer.dispatch",
  TRANSFER_RECEIVE: "transfer.receive",
  // Batch 2 Finance, Settings & Owner Safeguards
  FINANCE_VIEW: "finance.view",
  FINANCE_MANAGE: "finance.manage",
  SETTINGS_MANAGE: "settings.manage",
  PERIOD_LOCK: "period.lock",
  BALANCE_REBUILD: "balance.rebuild"
};
var ALL_PERMISSION_KEYS = Object.values(PERMISSION_KEYS);
var OWNER_ONLY_PERMISSIONS = /* @__PURE__ */ new Set([
  PERMISSION_KEYS.BILLING_MANAGE,
  PERMISSION_KEYS.SETTINGS_MANAGE,
  PERMISSION_KEYS.PERIOD_LOCK,
  PERMISSION_KEYS.BALANCE_REBUILD,
  PERMISSION_KEYS.FINANCE_MANAGE
]);
var SYSTEM_ROLE_PERMISSIONS = {
  owner: [...ALL_PERMISSION_KEYS],
  administrator: ALL_PERMISSION_KEYS.filter((perm) => !OWNER_ONLY_PERMISSIONS.has(perm)),
  manager: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.STORES_MANAGE,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCTS_MANAGE,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.INVENTORY_ADJUST,
    PERMISSION_KEYS.SALES_CREATE,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.SALES_VOID,
    PERMISSION_KEYS.PURCHASES_MANAGE,
    PERMISSION_KEYS.EXPENSES_MANAGE,
    PERMISSION_KEYS.SUPPLIERS_MANAGE,
    PERMISSION_KEYS.STOCKTAKE_MANAGE,
    PERMISSION_KEYS.CLOSEOUT_MANAGE,
    PERMISSION_KEYS.REPORTS_VIEW,
    PERMISSION_KEYS.AI_USE,
    PERMISSION_KEYS.STAFF_VIEW,
    PERMISSION_KEYS.AUDIT_VIEW,
    // Batch 2 Manager defaults (finance.view & owner settings excluded by default per PDF p.43)
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.PRODUCT_CREATE,
    PERMISSION_KEYS.PRODUCT_EDIT,
    PERMISSION_KEYS.PRODUCT_PRICE_CHANGE,
    PERMISSION_KEYS.PRODUCT_ARCHIVE,
    PERMISSION_KEYS.PRODUCT_MANAGE,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_OPENING,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_ADJUST_APPROVE,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.STOCK_COUNT_COMPLETE,
    PERMISSION_KEYS.STOCK_RECONCILE,
    PERMISSION_KEYS.SALE_VIEW,
    PERMISSION_KEYS.SALE_CREATE,
    PERMISSION_KEYS.SALE_DISCOUNT,
    PERMISSION_KEYS.SALE_PRICE_OVERRIDE,
    PERMISSION_KEYS.SALE_BACKDATE,
    PERMISSION_KEYS.SALE_CATCHUP,
    PERMISSION_KEYS.SALE_RETURN,
    PERMISSION_KEYS.SALE_RETURN_APPROVE,
    PERMISSION_KEYS.SALE_VOID,
    PERMISSION_KEYS.PAYMENT_VIEW,
    PERMISSION_KEYS.PAYMENT_CREATE,
    PERMISSION_KEYS.PAYMENT_RECONCILE,
    PERMISSION_KEYS.PURCHASE_VIEW,
    PERMISSION_KEYS.PURCHASE_CREATE,
    PERMISSION_KEYS.PURCHASE_RECEIVE,
    PERMISSION_KEYS.PURCHASE_RECEIVE_REVERSE,
    PERMISSION_KEYS.PURCHASE_MANAGE,
    PERMISSION_KEYS.PURCHASE_RETURN,
    PERMISSION_KEYS.SUPPLIER_VIEW,
    PERMISSION_KEYS.SUPPLIER_MANAGE,
    PERMISSION_KEYS.SUPPLIER_PAY,
    PERMISSION_KEYS.EXPENSE_VIEW,
    PERMISSION_KEYS.EXPENSE_CREATE,
    PERMISSION_KEYS.EXPENSE_EDIT,
    PERMISSION_KEYS.EXPENSE_MANAGE,
    PERMISSION_KEYS.TRANSFER_VIEW,
    PERMISSION_KEYS.TRANSFER_CREATE,
    PERMISSION_KEYS.TRANSFER_DISPATCH,
    PERMISSION_KEYS.TRANSFER_RECEIVE
  ],
  cashier: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.SALES_CREATE,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.AI_USE,
    // Batch 2 Cashier defaults (no void, no price change, no approval, no finance.view per PDF p.43)
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.SALE_VIEW,
    PERMISSION_KEYS.SALE_CREATE,
    PERMISSION_KEYS.SALE_DISCOUNT,
    PERMISSION_KEYS.SALE_RETURN,
    PERMISSION_KEYS.PAYMENT_VIEW,
    PERMISSION_KEYS.PAYMENT_CREATE,
    PERMISSION_KEYS.TRANSFER_VIEW
  ],
  inventory_staff: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCTS_MANAGE,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.INVENTORY_ADJUST,
    PERMISSION_KEYS.PURCHASES_MANAGE,
    PERMISSION_KEYS.STOCKTAKE_MANAGE,
    PERMISSION_KEYS.AI_USE,
    // Batch 2 Inventory Staff defaults
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.PRODUCT_CREATE,
    PERMISSION_KEYS.PRODUCT_EDIT,
    PERMISSION_KEYS.PRODUCT_MANAGE,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.STOCK_OPENING,
    PERMISSION_KEYS.STOCK_ADJUST,
    PERMISSION_KEYS.STOCK_COUNT,
    PERMISSION_KEYS.STOCK_COUNT_COMPLETE,
    PERMISSION_KEYS.PURCHASE_VIEW,
    PERMISSION_KEYS.PURCHASE_CREATE,
    PERMISSION_KEYS.PURCHASE_RECEIVE,
    PERMISSION_KEYS.SUPPLIER_VIEW,
    PERMISSION_KEYS.TRANSFER_VIEW,
    PERMISSION_KEYS.TRANSFER_CREATE,
    PERMISSION_KEYS.TRANSFER_DISPATCH,
    PERMISSION_KEYS.TRANSFER_RECEIVE
  ],
  viewer: [
    PERMISSION_KEYS.BUSINESS_VIEW,
    PERMISSION_KEYS.STORES_VIEW,
    PERMISSION_KEYS.PRODUCTS_VIEW,
    PERMISSION_KEYS.PRODUCT_VIEW,
    PERMISSION_KEYS.INVENTORY_VIEW,
    PERMISSION_KEYS.STOCK_VIEW,
    PERMISSION_KEYS.SALES_VIEW,
    PERMISSION_KEYS.SALE_VIEW
  ]
};
function hasAnyEffectivePermission(roleId, permissions, requiredAny) {
  if (!roleId) return false;
  if (roleId === "owner") return true;
  if (!Array.isArray(permissions)) return false;
  return requiredAny.some((p) => permissions.includes(p));
}

// src/shared/validation.ts
var BLUEPRINT_LIMITS = {
  ID_MIN: 1,
  ID_MAX: 128,
  EMAIL_MIN: 3,
  EMAIL_MAX: 254,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 100,
  PHONE_MAX: 32,
  LOCALE_MIN: 2,
  LOCALE_MAX: 16,
  TIMEZONE_MIN: 2,
  TIMEZONE_MAX: 64,
  BUSINESS_NAME_MIN: 2,
  BUSINESS_NAME_MAX: 120,
  COUNTRY_MIN: 2,
  COUNTRY_MAX: 80,
  STORE_NAME_MIN: 2,
  STORE_NAME_MAX: 100,
  STORE_CODE_MAX: 24,
  STORE_ADDRESS_MAX: 240,
  NOTE_MAX: 200,
  MAX_ASSIGNABLE_STORES: 50
};
var ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
var CURRENCY_REGEX = /^[A-Z]{3}$/;
var MERCHANT_CATEGORIES = ["retail", "wholesale", "pharmacy", "restaurant", "other"];
var OPERATING_MODES = ["simple_shop", "growing_business", "advanced_retail"];
var ASSIGNABLE_STAFF_ROLES = [
  "administrator",
  "manager",
  "cashier",
  "inventory_staff",
  "viewer"
];
var ALL_SYSTEM_ROLES = ["owner", ...ASSIGNABLE_STAFF_ROLES];
var STORE_ACCESS_MODES = ["all", "selected"];
function normalizeEmail(email) {
  return email.trim().toLowerCase();
}
function isValidIanaTimezone(tz) {
  try {
    Intl.DateTimeFormat(void 0, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
var idSchema = z.string().trim().min(BLUEPRINT_LIMITS.ID_MIN).max(BLUEPRINT_LIMITS.ID_MAX).regex(ID_REGEX, "Must contain only letters, numbers, underscores, or hyphens.");
var emailSchema = z.string().trim().min(BLUEPRINT_LIMITS.EMAIL_MIN).max(BLUEPRINT_LIMITS.EMAIL_MAX).email("Enter a valid email address.").transform(normalizeEmail);
var timezoneSchema = z.string().trim().min(BLUEPRINT_LIMITS.TIMEZONE_MIN).max(BLUEPRINT_LIMITS.TIMEZONE_MAX).refine(isValidIanaTimezone, "Enter a valid IANA timezone.");
var UserProfileUpdateSchema = z.object({
  displayName: z.string().trim().min(BLUEPRINT_LIMITS.DISPLAY_NAME_MIN).max(BLUEPRINT_LIMITS.DISPLAY_NAME_MAX).optional(),
  phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
  locale: z.string().trim().min(BLUEPRINT_LIMITS.LOCALE_MIN).max(BLUEPRINT_LIMITS.LOCALE_MAX).optional(),
  timezone: timezoneSchema.optional()
}).strict();
var OnboardingDraftSaveSchema = z.object({
  step: z.number().int().min(1).max(4),
  businessName: z.string().trim().max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX).optional(),
  category: z.enum(MERCHANT_CATEGORIES).optional(),
  country: z.string().trim().max(BLUEPRINT_LIMITS.COUNTRY_MAX).optional(),
  currency: z.string().trim().max(3).optional(),
  timezone: z.string().trim().max(BLUEPRINT_LIMITS.TIMEZONE_MAX).optional(),
  operatingMode: z.enum(OPERATING_MODES).optional(),
  primaryStoreName: z.string().trim().max(BLUEPRINT_LIMITS.STORE_NAME_MAX).optional(),
  primaryStoreAddress: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional()
}).strict();
var CreateBusinessInputSchema = z.object({
  clientRequestId: idSchema.min(8),
  businessName: z.string().trim().min(BLUEPRINT_LIMITS.BUSINESS_NAME_MIN).max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX),
  category: z.enum(MERCHANT_CATEGORIES).default("retail"),
  country: z.string().trim().min(BLUEPRINT_LIMITS.COUNTRY_MIN).max(BLUEPRINT_LIMITS.COUNTRY_MAX),
  currency: z.string().trim().toUpperCase().regex(CURRENCY_REGEX, "Currency must be a 3-letter ISO 4217 code."),
  timezone: timezoneSchema.default("Africa/Lagos"),
  operatingMode: z.enum(OPERATING_MODES).default("simple_shop"),
  contactPhone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
  contactEmail: emailSchema.optional(),
  primaryStore: z.object({
    name: z.string().trim().min(BLUEPRINT_LIMITS.STORE_NAME_MIN).max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
    code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
    address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
    phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional()
  }).strict()
}).strict();
var UpdateBusinessProfileSchema = z.object({
  merchantId: idSchema,
  businessName: z.string().trim().min(BLUEPRINT_LIMITS.BUSINESS_NAME_MIN).max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX).optional(),
  category: z.enum(MERCHANT_CATEGORIES).optional(),
  country: z.string().trim().min(BLUEPRINT_LIMITS.COUNTRY_MIN).max(BLUEPRINT_LIMITS.COUNTRY_MAX).optional(),
  timezone: timezoneSchema.optional(),
  operatingMode: z.enum(OPERATING_MODES).optional(),
  contact: z.object({
    phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
    email: emailSchema.optional()
  }).strict().optional()
}).strict();
var CreateStoreInputSchema = z.object({
  clientRequestId: idSchema.min(8),
  merchantId: idSchema,
  name: z.string().trim().min(BLUEPRINT_LIMITS.STORE_NAME_MIN).max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
  code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
  address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
  phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional()
}).strict();
var UpdateStoreInputSchema = z.object({
  merchantId: idSchema,
  storeId: idSchema,
  name: z.string().trim().min(BLUEPRINT_LIMITS.STORE_NAME_MIN).max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
  code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
  address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
  phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional()
}).strict();
var ArchiveStoreInputSchema = z.object({
  merchantId: idSchema,
  storeId: idSchema
}).strict();
var InviteStaffInputSchema = z.object({
  clientRequestId: idSchema.min(8),
  merchantId: idSchema,
  email: emailSchema,
  roleId: z.enum(ASSIGNABLE_STAFF_ROLES),
  storeAccess: z.enum(STORE_ACCESS_MODES).default("all"),
  storeIds: z.array(idSchema).max(BLUEPRINT_LIMITS.MAX_ASSIGNABLE_STORES).default([]),
  note: z.string().trim().max(BLUEPRINT_LIMITS.NOTE_MAX).optional()
}).strict().refine((val) => val.storeAccess === "all" || val.storeIds.length >= 1, {
  message: "Select at least one store when store access is set to selected.",
  path: ["storeIds"]
});
var AcceptInvitationInputSchema = z.object({
  invitationId: idSchema,
  token: z.string().trim().min(16).max(256)
}).strict();
var RevokeInvitationInputSchema = z.object({
  merchantId: idSchema,
  invitationId: idSchema
}).strict();
var ChangeMemberRoleInputSchema = z.object({
  merchantId: idSchema,
  targetUid: idSchema,
  roleId: z.enum(ASSIGNABLE_STAFF_ROLES),
  storeAccess: z.enum(STORE_ACCESS_MODES).default("all"),
  storeIds: z.array(idSchema).max(BLUEPRINT_LIMITS.MAX_ASSIGNABLE_STORES).default([]),
  permissionOverrides: z.object({
    grant: z.array(z.enum(Object.values(PERMISSION_KEYS))).max(80).optional(),
    revoke: z.array(z.enum(Object.values(PERMISSION_KEYS))).max(80).optional()
  }).strict().optional()
}).strict().refine((val) => val.storeAccess === "all" || val.storeIds.length >= 1, {
  message: "Select at least one store when restricting store access.",
  path: ["storeIds"]
});
var SuspendOrRemoveMemberInputSchema = z.object({
  merchantId: idSchema,
  targetUid: idSchema,
  action: z.enum(["suspend", "reinstate", "remove"])
}).strict();
var TransferOwnershipInputSchema = z.object({
  merchantId: idSchema,
  targetUid: idSchema,
  confirmationPhrase: z.string().trim().min(3).max(120),
  recentAuthTimestampMs: z.number().int().positive()
}).strict();
var AccountDeletionInputSchema = z.object({
  confirmationText: z.literal("DELETE MY ACCOUNT"),
  recentAuthTimestampMs: z.number().int().positive()
}).strict();
function parseStrictInput(schema, raw) {
  const parsed = schema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const fields = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "input";
    if (!fields[key]) {
      fields[key] = issue.message;
    }
  }
  throw new AppDomainError(
    "VALIDATION_ERROR",
    Object.values(fields)[0] ?? "Please review your input and try again.",
    { fields }
  );
}

// src/shared/money.ts
var COST_MICRO_SCALE = 1e6;
var MAX_SAFE_MONEY_MINOR = 1e12;
var MAX_SAFE_QUANTITY_BASE = 1e9;
function assertValidAmountMinor(amountMinor, fieldName = "amountMinor") {
  if (typeof amountMinor !== "number" || !Number.isFinite(amountMinor) || !Number.isSafeInteger(amountMinor) || Math.abs(amountMinor) > MAX_SAFE_MONEY_MINOR) {
    throw new AppDomainError(
      "VALIDATION_ERROR",
      `${fieldName} must be a valid safe integer minor-unit amount.`,
      { fields: { [fieldName]: "Must be a valid integer minor unit within safe limits." } }
    );
  }
  return amountMinor;
}
function assertValidNonNegativeMinor(amountMinor, fieldName = "amountMinor") {
  const val = assertValidAmountMinor(amountMinor, fieldName);
  if (val < 0) {
    throw new AppDomainError("VALIDATION_ERROR", `${fieldName} cannot be negative.`, {
      fields: { [fieldName]: "Cannot be negative." }
    });
  }
  return val;
}
function roundHalfUp(numerator, denominator) {
  const num = typeof numerator === "bigint" ? numerator : BigInt(Math.trunc(numerator));
  const den = typeof denominator === "bigint" ? denominator : BigInt(Math.trunc(denominator));
  if (den === 0n) {
    throw new AppDomainError("VALIDATION_ERROR", "Division by zero in integer calculation.");
  }
  const positiveSign = num >= 0n === den >= 0n;
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const roundedAbs = remainder * 2n >= absDen ? quotient + 1n : quotient;
  const result = positiveSign ? roundedAbs : -roundedAbs;
  return Number(result);
}
function decimalToRational(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new AppDomainError("VALIDATION_ERROR", "Quantity must be a finite number.");
  }
  const str = value.toString();
  if (str.includes("e") || str.includes("E")) {
    const fixed = value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
    return decimalToRational(Number(fixed));
  }
  const [intPart, fracPart = ""] = str.split(".");
  if (fracPart.length > 6) {
    throw new AppDomainError("FRACTIONAL_BASE_UNIT", "Quantity precision cannot exceed 6 decimal places.");
  }
  const scale = BigInt(10 ** fracPart.length);
  const combined = BigInt(`${intPart}${fracPart}`);
  return { numerator: combined, denominator: scale };
}
function computeExactQuantityBase(quantityEntered, factorToBase) {
  if (typeof quantityEntered !== "number" || !Number.isFinite(quantityEntered) || quantityEntered <= 0) {
    throw new AppDomainError("VALIDATION_ERROR", "Quantity entered must be greater than zero.");
  }
  if (!Number.isSafeInteger(factorToBase) || factorToBase < 1 || factorToBase > 1e7) {
    throw new AppDomainError("INVALID_FACTOR", "Conversion factor must be an integer between 1 and 10,000,000.");
  }
  const { numerator, denominator } = decimalToRational(quantityEntered);
  const scaled = numerator * BigInt(factorToBase);
  if (scaled % denominator !== 0n) {
    throw new AppDomainError(
      "FRACTIONAL_BASE_UNIT",
      `${quantityEntered} x factor ${factorToBase} does not produce a whole base unit.`
    );
  }
  const baseQty = Number(scaled / denominator);
  if (!Number.isSafeInteger(baseQty) || baseQty <= 0 || baseQty > MAX_SAFE_QUANTITY_BASE) {
    throw new AppDomainError("VALIDATION_ERROR", "Resulting base quantity exceeds configured safe bounds.");
  }
  return baseQty;
}
function computeLineGrossMinor(unitPriceMinor, quantityEntered) {
  assertValidNonNegativeMinor(unitPriceMinor, "unitPriceMinor");
  const { numerator, denominator } = decimalToRational(quantityEntered);
  const total = roundHalfUp(BigInt(unitPriceMinor) * numerator, denominator);
  return assertValidNonNegativeMinor(total, "lineTotalMinor");
}
function computeBasisPointsAmount(amountMinor, basisPoints) {
  assertValidAmountMinor(amountMinor, "amountMinor");
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 1e4) {
    throw new AppDomainError("VALIDATION_ERROR", "Basis points must be an integer between 0 and 10000.");
  }
  return roundHalfUp(BigInt(amountMinor) * BigInt(basisPoints), 10000n);
}
function computeLineCostMinor(costBasisMicroPerBase, quantityBase) {
  if (!Number.isSafeInteger(costBasisMicroPerBase) || costBasisMicroPerBase < 0) {
    throw new AppDomainError("VALIDATION_ERROR", "costBasisMicroPerBase must be a non-negative integer.");
  }
  if (!Number.isSafeInteger(quantityBase) || quantityBase < 0) {
    throw new AppDomainError("VALIDATION_ERROR", "quantityBase must be a non-negative integer.");
  }
  return roundHalfUp(BigInt(costBasisMicroPerBase) * BigInt(quantityBase), BigInt(COST_MICRO_SCALE));
}
function calculateWeightedAverageCostMicro(params) {
  const { oldQtyBase, oldAvgCostMicro, oldCostStatus, receivedQtyBase, receivedUnitCostMicro } = params;
  if (receivedQtyBase <= 0) {
    return {
      avgCostMicroPerBase: oldAvgCostMicro ?? 0,
      costStatus: oldCostStatus
    };
  }
  if (oldQtyBase <= 0 || oldAvgCostMicro === null || oldCostStatus === "unknown") {
    if (oldQtyBase > 0 && (oldAvgCostMicro === null || oldCostStatus === "unknown")) {
      return {
        avgCostMicroPerBase: receivedUnitCostMicro,
        costStatus: "unknown"
      };
    }
    return {
      avgCostMicroPerBase: receivedUnitCostMicro,
      costStatus: "known"
    };
  }
  const totalQty = BigInt(oldQtyBase) + BigInt(receivedQtyBase);
  const totalCostMicro = BigInt(oldQtyBase) * BigInt(oldAvgCostMicro) + BigInt(receivedQtyBase) * BigInt(receivedUnitCostMicro);
  const newAvg = roundHalfUp(totalCostMicro, totalQty);
  return {
    avgCostMicroPerBase: newAvg,
    costStatus: oldCostStatus === "estimated" ? "estimated" : "known"
  };
}
function allocateProportionalCosts(totalAdditionalMinor, weights) {
  assertValidNonNegativeMinor(totalAdditionalMinor, "totalAdditionalMinor");
  if (weights.length === 0) return [];
  if (totalAdditionalMinor === 0) return weights.map(() => 0);
  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    const equal = Math.floor(totalAdditionalMinor / weights.length);
    const out = weights.map(() => equal);
    out[0] += totalAdditionalMinor - equal * weights.length;
    return out;
  }
  let allocatedSum = 0;
  let largestIdx = 0;
  const allocations = weights.map((w, idx) => {
    if (w > weights[largestIdx]) largestIdx = idx;
    const share = Number(BigInt(totalAdditionalMinor) * BigInt(Math.max(0, w)) / BigInt(totalWeight));
    allocatedSum += share;
    return share;
  });
  const remainder = totalAdditionalMinor - allocatedSum;
  if (remainder !== 0) {
    allocations[largestIdx] += remainder;
  }
  return allocations;
}
function isLuhnValidCardSequence(text) {
  if (!text) return false;
  const candidates = text.match(/[\d][\d\s\-]{11,25}[\d]/g) ?? [];
  for (const raw of candidates) {
    const digits = raw.replace(/[\s\-]/g, "");
    if (digits.length < 13 || digits.length > 19 || !/^\d+$/.test(digits)) continue;
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let digit = digits.charCodeAt(i) - 48;
      if (shouldDouble) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      shouldDouble = !shouldDouble;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}
function normalizeSearchText(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").trim().replace(/\s+/g, " ");
}
function buildSearchTokens(input) {
  const tokens = /* @__PURE__ */ new Set();
  const addWords = (text) => {
    const norm = normalizeSearchText(text);
    if (!norm) return;
    const words = norm.split(" ").filter(Boolean);
    for (const word of words) {
      tokens.add(word);
      const maxPref = Math.min(6, word.length);
      for (let len = 2; len <= maxPref; len++) {
        tokens.add(word.slice(0, len));
      }
    }
  };
  addWords(input.name);
  for (const alias of input.aliases ?? []) {
    addWords(alias);
  }
  if (input.sku?.trim()) {
    tokens.add(input.sku.trim().toLowerCase());
  }
  if (input.barcode?.trim()) {
    tokens.add(input.barcode.trim().toLowerCase());
  }
  return Array.from(tokens).slice(0, 120);
}
function computeBusinessDate(isoTimestamp, timezone = "Africa/Lagos") {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    throw new AppDomainError("VALIDATION_ERROR", "Invalid timestamp supplied for businessDate.");
  }
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(date);
}
function addDaysToDateString(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
}
function enumerateBusinessDates(fromDate, toDate) {
  const result = [];
  let cursor = fromDate;
  while (cursor <= toDate && result.length <= 2e3) {
    result.push(cursor);
    cursor = addDaysToDateString(cursor, 1);
  }
  return result;
}
function dayDiffInclusive(fromDate, toDate) {
  const start = Date.parse(`${fromDate}T00:00:00Z`);
  const end = Date.parse(`${toDate}T00:00:00Z`);
  return Math.floor((end - start) / 864e5) + 1;
}

// src/shared/batch2Validation.ts
import { z as z2 } from "zod";
var idSchema2 = z2.string().trim().min(BLUEPRINT_LIMITS.ID_MIN).max(BLUEPRINT_LIMITS.ID_MAX).regex(ID_REGEX, "Identifier contains unsupported characters.");
var optionalIdSchema = idSchema2.nullable().optional();
var dateStrSchema = z2.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");
var isoTimestampSchema = z2.string().trim().refine((val) => !Number.isNaN(Date.parse(val)), "Must be a valid ISO timestamp.");
var idempotencyKeySchema = z2.string().trim().min(8).max(160).regex(/^[a-zA-Z0-9_:\-]+$/, "Invalid idempotencyKey format.");
var safeNonNegInt = z2.number().int().min(0).max(MAX_SAFE_MONEY_MINOR);
var safePosInt = z2.number().int().min(1).max(MAX_SAFE_MONEY_MINOR);
var safeSignedBaseInt = z2.number().int().min(-MAX_SAFE_QUANTITY_BASE).max(MAX_SAFE_QUANTITY_BASE).refine((v) => v !== 0, "Quantity change cannot be zero.");
var safeEnteredQty = z2.number().finite().positive().max(MAX_SAFE_QUANTITY_BASE);
var safePlainText = (maxLen, minLen = 0) => z2.string().transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, "").trim().replace(/\s+/g, " ")).pipe(z2.string().min(minLen).max(maxLen));
var paymentReferenceSchema = safePlainText(120, 0).refine(
  (val) => !isLuhnValidCardSequence(val),
  "Card numbers must never be stored in reference fields."
);
var currencySchema = z2.string().trim().toUpperCase().regex(CURRENCY_REGEX);
var UNIT_KINDS = ["count", "weight", "volume", "length", "other"];
var CONVERSION_ROLES = ["sale", "purchase", "both"];
var RECORD_SOURCES = [
  "user_interface",
  "voice_draft_confirmed",
  "import",
  "system",
  "offline_sync",
  "end_of_day_summary",
  "merchant_template_selection"
];
var CreateUnitSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  name: safePlainText(60, 1),
  symbol: safePlainText(16, 1),
  kind: z2.enum(UNIT_KINDS),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var CreateCategorySchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  name: safePlainText(80, 1),
  parentId: optionalIdSchema,
  sortOrder: z2.number().int().min(0).max(1e4).optional(),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var CreateProductSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  name: safePlainText(120, 1),
  baseUnitId: idSchema2,
  defaultSaleUnitId: optionalIdSchema,
  trackStock: z2.boolean().default(true),
  categoryId: optionalIdSchema,
  description: safePlainText(1e3, 0).optional(),
  imagePaths: z2.array(safePlainText(300, 3)).max(5).optional(),
  sku: safePlainText(64, 1).optional(),
  barcode: safePlainText(128, 1).optional(),
  sellingPriceMinor: safeNonNegInt.nullable().optional(),
  purchaseCostMinor: safeNonNegInt.nullable().optional(),
  costSource: z2.enum(["unknown", "merchant_entered", "estimated"]).optional(),
  reorderThresholdBase: safeNonNegInt.nullable().optional(),
  storeScope: z2.enum(["all_stores", "selected_stores"]).default("all_stores"),
  allowedStoreIds: z2.array(idSchema2).max(50).optional(),
  aliases: z2.array(safePlainText(120, 1)).max(20).optional(),
  acknowledgeDuplicates: z2.boolean().optional(),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var UpdateProductSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  productId: idSchema2,
  expectedVersion: z2.number().int().min(1),
  name: safePlainText(120, 1).optional(),
  categoryId: optionalIdSchema,
  description: safePlainText(1e3, 0).optional(),
  imagePaths: z2.array(safePlainText(300, 3)).max(5).optional(),
  sku: safePlainText(64, 1).nullable().optional(),
  barcode: safePlainText(128, 1).nullable().optional(),
  baseUnitId: idSchema2.optional(),
  defaultSaleUnitId: idSchema2.optional(),
  sellingPriceMinor: safeNonNegInt.nullable().optional(),
  purchaseCostMinor: safeNonNegInt.nullable().optional(),
  reorderThresholdBase: safeNonNegInt.nullable().optional(),
  storeScope: z2.enum(["all_stores", "selected_stores"]).optional(),
  allowedStoreIds: z2.array(idSchema2).max(50).optional(),
  acknowledgeDuplicates: z2.boolean().optional()
}).strict();
var ArchiveOrRestoreProductSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  productId: idSchema2,
  action: z2.enum(["archive", "restore", "delete"]),
  reason: safePlainText(240, 1).optional(),
  acknowledgeStock: z2.boolean().optional()
}).strict();
var MergeProductsSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  survivorProductId: idSchema2,
  duplicateProductId: idSchema2,
  recentAuthTimestampMs: z2.number().int().positive(),
  reason: safePlainText(240, 3).optional()
}).strict();
var ListProductsSchema = z2.object({
  merchantId: idSchema2,
  query: safePlainText(120, 0).optional(),
  categoryId: optionalIdSchema,
  status: z2.enum(["draft", "active", "archived"]).optional(),
  storeId: optionalIdSchema,
  includeArchived: z2.boolean().optional(),
  pageSize: z2.number().int().min(1).max(100).default(25),
  cursor: z2.string().max(256).optional(),
  includeTotal: z2.boolean().optional()
}).strict();
var ConfigureUnitConversionSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  variantId: idSchema2,
  displayUnitId: idSchema2,
  factorToBase: z2.number().int(),
  role: z2.enum(CONVERSION_ROLES).default("both"),
  confirm: z2.boolean().default(false),
  chainedFromUnitId: optionalIdSchema,
  crossKindApprovedNote: safePlainText(240, 3).optional(),
  explicitUnitPriceMinor: safeNonNegInt.optional()
}).strict();
var CreateVariantSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  productId: idSchema2,
  optionValues: z2.record(safePlainText(40, 1), safePlainText(60, 1)),
  sku: safePlainText(64, 1).optional(),
  barcode: safePlainText(128, 1).optional(),
  sellingPriceMinor: safeNonNegInt.nullable().optional(),
  purchaseCostMinor: safeNonNegInt.nullable().optional(),
  reorderThresholdBase: safeNonNegInt.nullable().optional(),
  defaultSaleUnitId: idSchema2.optional(),
  existingVariantMappings: z2.record(idSchema2, safePlainText(60, 1)).optional()
}).strict();
var UpdateVariantSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  variantId: idSchema2,
  expectedVersion: z2.number().int().min(1),
  sku: safePlainText(64, 1).nullable().optional(),
  barcode: safePlainText(128, 1).nullable().optional(),
  sellingPriceMinor: safeNonNegInt.nullable().optional(),
  purchaseCostMinor: safeNonNegInt.nullable().optional(),
  reorderThresholdBase: safeNonNegInt.nullable().optional(),
  status: z2.enum(["active", "archived"]).optional()
}).strict();
var RecordOpeningStockSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  variantId: idSchema2,
  quantityEntered: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
  unitId: idSchema2,
  confidence: z2.enum(["verified", "estimated"]),
  method: z2.enum(["manual_count", "shelf_observation", "ai_assisted_estimate"]),
  unitCostMinor: safeNonNegInt.nullable().optional(),
  rangeMinEntered: z2.number().finite().min(0).optional(),
  rangeMaxEntered: z2.number().finite().min(0).optional(),
  occurredAt: isoTimestampSchema.optional(),
  notes: safePlainText(500, 0).optional(),
  evidencePhotoPath: safePlainText(300, 3).optional(),
  approveRestatement: z2.boolean().optional(),
  aiSuggested: z2.boolean().optional(),
  confirmAiEstimate: z2.boolean().optional(),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var RecordOpeningStockBulkSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  lines: z2.array(
    z2.object({
      lineSubKey: idSchema2,
      variantId: idSchema2,
      quantityEntered: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
      unitId: idSchema2,
      confidence: z2.enum(["verified", "estimated"]),
      method: z2.enum(["manual_count", "shelf_observation", "ai_assisted_estimate"]),
      unitCostMinor: safeNonNegInt.nullable().optional(),
      occurredAt: isoTimestampSchema.optional(),
      notes: safePlainText(500, 0).optional()
    }).strict()
  ).min(1).max(200)
}).strict();
var RequestStockAdjustmentSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  reasonCode: z2.enum([
    "damaged",
    "missing",
    "unexplained_loss",
    "theft",
    "expired",
    "count_difference",
    "manual_correction",
    "unit_configuration_error"
  ]),
  lines: z2.array(
    z2.object({
      productId: idSchema2.optional(),
      variantId: idSchema2,
      quantityBaseSigned: safeSignedBaseInt,
      unitEnteredId: idSchema2.optional()
    }).strict()
  ).min(1).max(100),
  notes: safePlainText(500, 0).default(""),
  incidentReference: safePlainText(80, 1).optional(),
  evidencePaths: z2.array(safePlainText(300, 3)).max(5).optional(),
  occurredAt: isoTimestampSchema.optional()
}).strict();
var ApproveStockAdjustmentSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  adjustmentId: idSchema2,
  decision: z2.enum(["approve", "reject"]),
  comment: safePlainText(300, 0).optional(),
  recentAuthTimestampMs: z2.number().int().positive().optional()
}).strict();
var CreateStockCountSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  scope: z2.object({
    type: z2.enum(["all", "categories", "products"]),
    categoryIds: z2.array(idSchema2).max(50).optional(),
    productIds: z2.array(idSchema2).max(300).optional()
  }).strict()
}).strict();
var RecordCountLineSchema = z2.object({
  merchantId: idSchema2,
  countId: idSchema2,
  variantId: idSchema2,
  countedEntered: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
  unitId: idSchema2,
  countedAt: isoTimestampSchema.optional(),
  notes: safePlainText(300, 0).optional()
}).strict();
var CompleteStockCountSchema = z2.object({
  merchantId: idSchema2,
  countId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  notes: safePlainText(500, 0).optional()
}).strict();
var CreateTransferDraftSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  fromStoreId: idSchema2,
  toStoreId: idSchema2,
  lines: z2.array(
    z2.object({
      variantId: idSchema2,
      quantity: safeEnteredQty,
      unitId: idSchema2
    }).strict()
  ).min(1).max(200),
  notes: safePlainText(400, 0).optional()
}).strict();
var DispatchTransferSchema = z2.object({
  merchantId: idSchema2,
  transferId: idSchema2,
  idempotencyKey: idempotencyKeySchema
}).strict();
var ReceiveTransferSchema = z2.object({
  merchantId: idSchema2,
  transferId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  lines: z2.array(
    z2.object({
      lineId: idSchema2,
      quantityReceived: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
      unitId: idSchema2
    }).strict()
  ).min(1),
  closeWithDiscrepancy: z2.boolean().optional()
}).strict();
var ResolveTransferDiscrepancySchema = z2.object({
  merchantId: idSchema2,
  transferId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  resolutionType: z2.enum(["in_transit_loss", "return_to_source", "later_arrival"]),
  attributedStoreId: idSchema2.optional(),
  notes: safePlainText(300, 2)
}).strict();
var CancelTransferSchema = z2.object({
  merchantId: idSchema2,
  transferId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  reason: safePlainText(240, 2)
}).strict();
var SaleDraftLineInputSchema = z2.object({
  clientLineId: optionalIdSchema,
  productId: optionalIdSchema,
  variantId: optionalIdSchema,
  barcode: safePlainText(128, 1).optional(),
  quantity: safeEnteredQty,
  unitId: optionalIdSchema,
  unitPriceMinor: safeNonNegInt.optional(),
  overrideReasonCode: safePlainText(64, 1).optional(),
  discountMinor: safeNonNegInt.default(0),
  confirmDerivedPrice: z2.boolean().optional()
}).strict();
var CreateOrUpdateSaleDraftSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  saleId: optionalIdSchema,
  idempotencyKey: idempotencyKeySchema,
  lines: z2.array(SaleDraftLineInputSchema).max(200),
  customer: z2.object({
    customerId: optionalIdSchema,
    name: safePlainText(120, 1).optional(),
    phone: safePlainText(32, 0).optional()
  }).strict().nullable().optional(),
  occurredAt: isoTimestampSchema.optional(),
  clientCreatedAt: isoTimestampSchema.optional(),
  notes: safePlainText(500, 0).optional(),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var ConfirmSaleSchema = z2.object({
  merchantId: idSchema2,
  saleId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  negativeApprovalToken: z2.object({
    approvedBy: idSchema2,
    approvedAt: isoTimestampSchema,
    reason: safePlainText(200, 2).optional()
  }).strict().optional(),
  acknowledgeBackdatedUnavailableProduct: z2.boolean().optional(),
  initialPayment: z2.object({
    method: safePlainText(64, 1),
    amountMinor: safePosInt,
    reference: paymentReferenceSchema.optional()
  }).strict().optional()
}).strict();
var QuickSaleSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  clientSaleId: optionalIdSchema,
  lines: z2.array(SaleDraftLineInputSchema).min(1).max(200),
  paymentMethod: safePlainText(64, 1).optional(),
  paidMinor: safeNonNegInt.optional(),
  isCreditSale: z2.boolean().optional(),
  reference: paymentReferenceSchema.optional(),
  customer: z2.object({
    customerId: optionalIdSchema,
    name: safePlainText(120, 1).optional(),
    phone: safePlainText(32, 0).optional()
  }).strict().nullable().optional(),
  occurredAt: isoTimestampSchema.optional(),
  clientCreatedAt: isoTimestampSchema.optional(),
  notes: safePlainText(500, 0).optional(),
  negativeApprovalToken: ConfirmSaleSchema.shape.negativeApprovalToken,
  acknowledgeBackdatedUnavailableProduct: z2.boolean().optional(),
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var ParseSaleTextSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  text: safePlainText(2e3, 1),
  sourceType: z2.enum(["voice", "text"]).default("text")
}).strict();
var EndOfDayCatchUpSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  businessDate: dateStrSchema,
  mode: z2.enum(["preview", "confirm"]).default("confirm"),
  grouping: z2.enum(["per_payment_method", "per_line_group"]).default("per_payment_method"),
  lines: z2.array(
    z2.object({
      variantId: idSchema2,
      quantity: safeEnteredQty,
      unitId: idSchema2,
      unitPriceMinor: safeNonNegInt.optional(),
      paymentMethod: safePlainText(64, 1).default("cash")
    }).strict()
  ).default([]),
  unallocatedCashTotalMinor: safeNonNegInt.optional(),
  unallocatedPaymentMethod: safePlainText(64, 1).optional(),
  notes: safePlainText(400, 0).optional()
}).strict();
var AllocateUnallocatedIncomeSchema = z2.object({
  merchantId: idSchema2,
  recordId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  lines: z2.array(SaleDraftLineInputSchema).min(1).max(200),
  notes: safePlainText(300, 0).optional()
}).strict();
var RecordPaymentSchema = z2.object({
  merchantId: idSchema2,
  storeId: optionalIdSchema,
  idempotencyKey: idempotencyKeySchema,
  documentType: z2.enum(["sale", "purchase"]),
  documentId: idSchema2.optional(),
  supplierId: idSchema2.optional(),
  allocations: z2.array(
    z2.object({
      documentType: z2.enum(["sale", "purchase"]),
      documentId: idSchema2,
      amountMinor: safePosInt
    }).strict()
  ).optional(),
  amountMinor: safePosInt,
  method: safePlainText(64, 1),
  occurredAt: isoTimestampSchema.optional(),
  reference: paymentReferenceSchema.optional()
}).strict();
var CreateSaleReturnSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  saleId: idSchema2.nullable().optional(),
  storeId: idSchema2,
  lines: z2.array(
    z2.object({
      saleItemId: idSchema2.optional(),
      variantId: idSchema2,
      quantityBase: z2.number().int().min(1).max(MAX_SAFE_QUANTITY_BASE),
      disposition: z2.enum(["restock", "damaged", "return_to_supplier", "discard"])
    }).strict()
  ).min(1).max(200),
  reasonCode: z2.enum(["customer_changed_mind", "wrong_item", "defective", "overcharged", "other"]),
  notes: safePlainText(500, 0).optional(),
  refundMinor: safeNonNegInt.default(0),
  refundMethod: safePlainText(64, 1).nullable().optional(),
  occurredAt: isoTimestampSchema.optional(),
  restateOriginalPeriod: z2.boolean().optional()
}).strict();
var VoidSaleSchema = z2.object({
  merchantId: idSchema2,
  saleId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  reasonCode: safePlainText(64, 2),
  note: safePlainText(400, 2),
  refundMethod: safePlainText(64, 1).optional(),
  postLossInsteadOfRestock: z2.boolean().optional(),
  recentAuthTimestampMs: z2.number().int().positive().optional()
}).strict();
var RecordCashDifferenceSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  businessDate: dateStrSchema,
  expectedCashMinor: safeNonNegInt,
  countedCashMinor: safeNonNegInt,
  reason: safePlainText(300, 2)
}).strict();
var CreateSupplierSchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  name: safePlainText(120, 1),
  contactPerson: safePlainText(100, 0).optional(),
  phone: safePlainText(32, 0).optional(),
  email: z2.string().trim().email().max(254).optional(),
  address: safePlainText(240, 0).optional(),
  businessDetails: z2.object({
    registeredName: safePlainText(120, 0).optional(),
    taxId: safePlainText(64, 0).optional(),
    website: safePlainText(200, 0).optional()
  }).strict().optional(),
  paymentTerms: z2.object({
    daysUntilDue: z2.number().int().min(0).max(365).optional(),
    preferredMethod: safePlainText(64, 0).optional()
  }).strict().optional(),
  notes: safePlainText(2e3, 0).optional()
}).strict();
var CreateOrUpdatePurchaseSchema = z2.object({
  merchantId: idSchema2,
  purchaseId: optionalIdSchema,
  storeId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  expectedVersion: z2.number().int().min(1).optional(),
  status: z2.enum(["draft", "ordered"]).default("ordered"),
  supplierId: optionalIdSchema,
  supplierName: safePlainText(120, 1).optional(),
  lines: z2.array(
    z2.object({
      variantId: idSchema2,
      quantity: safeEnteredQty,
      unitId: idSchema2,
      unitCostMinor: safeNonNegInt,
      isFreeOfCharge: z2.boolean().optional(),
      lineDiscountMinor: safeNonNegInt.default(0)
    }).strict()
  ).min(1).max(300),
  discountMinor: safeNonNegInt.default(0),
  additionalCosts: z2.array(
    z2.object({
      label: safePlainText(60, 1),
      amountMinor: safeNonNegInt
    }).strict()
  ).max(20).default([]),
  invoiceNumber: safePlainText(80, 1).optional(),
  invoiceDate: dateStrSchema.optional(),
  dueDate: dateStrSchema.optional(),
  invoiceAttachmentPaths: z2.array(safePlainText(300, 3)).max(10).optional(),
  acknowledgeDuplicateInvoice: z2.boolean().optional(),
  occurredAt: isoTimestampSchema.optional(),
  notes: safePlainText(500, 0).optional()
}).strict();
var ReceiveGoodsSchema = z2.object({
  merchantId: idSchema2,
  storeId: idSchema2,
  purchaseId: optionalIdSchema,
  clientReceiptId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  supplierId: optionalIdSchema,
  receivedAt: isoTimestampSchema.optional(),
  deliveryNoteNumber: safePlainText(80, 0).optional(),
  lines: z2.array(
    z2.object({
      purchaseItemId: optionalIdSchema,
      variantId: idSchema2,
      quantityReceived: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
      quantityRejected: z2.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE).default(0),
      rejectionReason: safePlainText(200, 1).optional(),
      unitId: idSchema2,
      unitCostMinor: safeNonNegInt.optional(),
      isFreeOfCharge: z2.boolean().optional()
    }).strict()
  ).min(1).max(300),
  notes: safePlainText(500, 0).optional(),
  evidencePhotoPaths: z2.array(safePlainText(300, 3)).max(10).optional()
}).strict();
var ClosePurchaseShortSchema = z2.object({
  merchantId: idSchema2,
  purchaseId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  reason: safePlainText(240, 2)
}).strict();
var CreatePurchaseReturnSchema = z2.object({
  merchantId: idSchema2,
  purchaseId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  lines: z2.array(
    z2.object({
      purchaseItemId: idSchema2,
      quantityBase: z2.number().int().min(1).max(MAX_SAFE_QUANTITY_BASE)
    }).strict()
  ).min(1).max(200),
  reason: safePlainText(240, 2),
  settlement: z2.enum(["credit", "cash"]),
  refundMethod: safePlainText(64, 1).optional(),
  approveNegativeBalance: z2.boolean().optional(),
  occurredAt: isoTimestampSchema.optional()
}).strict();
var CreateExpenseCategorySchema = z2.object({
  merchantId: idSchema2,
  idempotencyKey: idempotencyKeySchema,
  categoryId: optionalIdSchema,
  action: z2.enum(["create", "rename", "archive"]).default("create"),
  name: safePlainText(80, 1).optional(),
  kind: z2.enum(["operating", "owner_withdrawal", "other"]).default("operating"),
  parentId: optionalIdSchema,
  source: z2.enum(RECORD_SOURCES).optional()
}).strict();
var CreateExpenseSchema = z2.object({
  merchantId: idSchema2,
  storeId: optionalIdSchema,
  idempotencyKey: idempotencyKeySchema,
  categoryId: idSchema2,
  amountMinor: safePosInt,
  currency: currencySchema.optional(),
  occurredAt: isoTimestampSchema.optional(),
  paymentMethod: safePlainText(64, 1),
  description: safePlainText(500, 1),
  receiptPaths: z2.array(safePlainText(300, 3)).max(10).optional(),
  correctsExpenseId: optionalIdSchema,
  recurrence: z2.object({
    frequency: z2.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z2.number().int().min(1).max(365),
    nextDueDate: dateStrSchema,
    endDate: dateStrSchema.nullable().optional()
  }).strict().nullable().optional()
}).strict();
var UpdateExpenseSchema = z2.object({
  merchantId: idSchema2,
  expenseId: idSchema2,
  idempotencyKey: idempotencyKeySchema.optional(),
  expectedVersion: z2.number().int().min(1),
  categoryId: idSchema2.optional(),
  amountMinor: safePosInt.optional(),
  occurredAt: isoTimestampSchema.optional(),
  paymentMethod: safePlainText(64, 1).optional(),
  description: safePlainText(500, 1).optional(),
  receiptPaths: z2.array(safePlainText(300, 3)).max(10).optional()
}).strict();
var GetBusinessSummarySchema = z2.object({
  merchantId: idSchema2,
  storeIds: z2.union([z2.literal("all_permitted"), z2.array(idSchema2).min(1).max(50)]).default("all_permitted"),
  range: z2.enum(["today", "yesterday", "current_week", "current_month", "custom"]).default("today"),
  fromDate: dateStrSchema.optional(),
  toDate: dateStrSchema.optional(),
  goodsBoughtBasis: z2.enum(["received", "invoiced"]).optional()
}).strict();
var GetFinancialReportSchema = z2.object({
  merchantId: idSchema2,
  reportType: z2.enum([
    "sales_summary",
    "product_performance",
    "stock_movement_history",
    "low_stock",
    "purchase_report",
    "expense_report",
    "gross_profit",
    "net_operating_result",
    "outstanding_payments",
    "stock_discrepancies"
  ]),
  storeIds: z2.union([z2.literal("all_permitted"), z2.array(idSchema2).min(1).max(50)]).default("all_permitted"),
  fromDate: dateStrSchema.optional(),
  toDate: dateStrSchema.optional(),
  categoryId: optionalIdSchema,
  variantId: optionalIdSchema,
  supplierId: optionalIdSchema,
  paymentStatus: z2.enum(["unpaid", "partial", "paid"]).optional(),
  movementType: safePlainText(40, 1).optional(),
  paymentMethod: safePlainText(64, 1).optional(),
  reasonCode: safePlainText(64, 1).optional(),
  pageSize: z2.number().int().min(1).max(200).default(50),
  cursor: z2.string().max(256).optional(),
  includeTotal: z2.boolean().optional()
}).strict();

// src/shared/monetization.ts
import { z as z3 } from "zod";
var APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS = [
  "officialdylalux@gmail.com",
  "sticksmartix@gmail.com"
];
function isBootstrapSuperAdminEmail(email) {
  const normalized = String(email ?? "").trim().toLowerCase();
  return APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(normalized);
}
var PLATFORM_ROLE_PERMISSIONS = {
  platform_super_admin: [
    "overview.view",
    "merchants.view",
    "merchants.suspend",
    "trials.manage",
    "plans.manage",
    "subscriptions.view",
    "subscriptions.manage",
    "payments.view",
    "refunds.manage",
    "usage.view",
    "admins.manage",
    "notifications.manage",
    "audit.view",
    "settings.manage"
  ],
  billing_admin: [
    "overview.view",
    "merchants.view",
    "trials.manage",
    "plans.manage",
    "subscriptions.view",
    "subscriptions.manage",
    "payments.view",
    "refunds.manage",
    "usage.view",
    "notifications.manage",
    "audit.view"
  ],
  support_admin: [
    "overview.view",
    "merchants.view",
    "merchants.suspend",
    "trials.manage",
    "subscriptions.view",
    "usage.view",
    "audit.view"
  ],
  readonly_analyst: [
    "overview.view",
    "merchants.view",
    "subscriptions.view",
    "payments.view",
    "usage.view",
    "audit.view"
  ]
};
function hasPlatformPermission(role, perm) {
  if (!role) return false;
  return PLATFORM_ROLE_PERMISSIONS[role]?.includes(perm) ?? false;
}
var DEFAULT_PLAN_TIMESTAMP = "2026-12-01T00:00:00.000Z";
var DEFAULT_PLANS = [
  {
    planId: "starter",
    name: "Starter",
    description: "Essential stock, daily sales, and profit tracker for a single shop. 6 voice notes/month on monthly plans.",
    ngnMonthlyMinor: 45e4,
    // ₦4,500
    ngnAnnualMinor: 48e5,
    // ₦48,000 (saves ₦6,000/yr)
    usdMonthlyMinor: 500,
    // $5
    usdAnnualMinor: 5400,
    // $54 (saves $6/yr)
    limits: {
      maxStores: 1,
      maxStaff: 2,
      maxProducts: 500,
      aiScansPerMonth: 6
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: false,
      auditHistory: true
    },
    sortOrder: 1,
    status: "active",
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP
  },
  {
    planId: "growth",
    name: "Growth",
    description: "Full reports, custom CSV exports, 30 voice notes/month (up to 15 min on annual), and up to 3 stores.",
    ngnMonthlyMinor: 99e4,
    // ₦9,900
    ngnAnnualMinor: 108e5,
    // ₦108,000 (saves ₦10,800/yr)
    usdMonthlyMinor: 1200,
    // $12
    usdAnnualMinor: 13e3,
    // $130 (saves $14/yr)
    limits: {
      maxStores: 3,
      maxStaff: 8,
      maxProducts: 3e3,
      aiScansPerMonth: 30
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: true,
      auditHistory: true
    },
    sortOrder: 2,
    status: "active",
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP
  },
  {
    planId: "business",
    name: "Business",
    description: "High-volume retail & wholesale across 10 stores with 100 voice notes/month (250/mo & 15 min on annual).",
    ngnMonthlyMinor: 199e4,
    // ₦19,900
    ngnAnnualMinor: 216e5,
    // ₦216,000 (saves ₦22,800/yr)
    usdMonthlyMinor: 2500,
    // $25
    usdAnnualMinor: 27e3,
    // $270 (saves $30/yr)
    limits: {
      maxStores: 10,
      maxStaff: 25,
      maxProducts: 1e4,
      aiScansPerMonth: 100
    },
    features: {
      reportsExport: true,
      aiAssistant: true,
      multiStore: true,
      auditHistory: true
    },
    sortOrder: 3,
    status: "active",
    version: 1,
    effectiveAt: DEFAULT_PLAN_TIMESTAMP,
    updatedAt: DEFAULT_PLAN_TIMESTAMP
  }
];
var DEFAULT_PLATFORM_SETTINGS = {
  settingId: "global",
  trialDays: 7,
  gracePeriodDays: 3,
  requireCardForTrial: false,
  trialExpiryBehavior: "read_only",
  paystackTestModeOnly: false,
  usdInternationalPaymentsEnabled: false,
  supportEmail: "sticksmartix@gmail.com",
  supportPhone: "",
  supportHours: "Mon - Sat, 8:00 AM - 6:00 PM WAT",
  refundPolicySummary: "Refunds for duplicate or failed-activation charges are reviewed and initiated by StickSmart Billing Admins via Paystack.",
  cancellationPolicySummary: "Cancellations take effect at the end of the current paid billing cycle. Merchant data remains readable and exportable.",
  notificationTriggers: {
    trialStarted: true,
    trialExpiryReminderDays: [3, 1],
    paymentSucceeded: true,
    paymentFailed: true,
    subscriptionRenewed: true,
    subscriptionCancelled: true,
    planOrLimitChanged: true,
    adminOverrideNotice: true
  },
  updatedAt: DEFAULT_PLAN_TIMESTAMP
};
function getPlanPriceMinor(plan, currency, interval) {
  if (currency === "USD") {
    return interval === "annual" ? plan.usdAnnualMinor : plan.usdMonthlyMinor;
  }
  return interval === "annual" ? plan.ngnAnnualMinor : plan.ngnMonthlyMinor;
}
function getCurrentUsageMonth(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 7);
}
var FULL_TRIAL_LIMITS = {
  maxStores: 10,
  maxStaff: 25,
  maxProducts: 1e4,
  aiScansPerMonth: 10
};
function computeDaysRemaining(targetIso, nowMs) {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return null;
  const diff = targetMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1e3));
}
function evaluateSubscriptionEntitlement(subscription, plans, platformSettings, usage, merchantStatus = "active", nowMs = Date.now()) {
  const starterPlan = plans.find((p) => p.planId === "starter") ?? DEFAULT_PLANS[0];
  const matchedPlan = plans.find((p) => p.planId === subscription?.planId) ?? starterPlan;
  const rawLimits = subscription?.lockedLimits ?? matchedPlan.limits;
  const isUncappedTrial = subscription?.state === "trialing" && !subscription.manualOverride && !subscription.comped;
  const limits = isUncappedTrial ? {
    ...rawLimits,
    aiScansPerMonth: Math.min(rawLimits.aiScansPerMonth, FULL_TRIAL_LIMITS.aiScansPerMonth)
  } : rawLimits;
  const usageMonth = getCurrentUsageMonth(nowMs);
  const aiUsed = subscription && subscription.aiUsageMonth === usageMonth ? subscription.aiScansUsedThisMonth : 0;
  const aiScansRemaining = Math.max(0, limits.aiScansPerMonth - aiUsed);
  if (merchantStatus === "suspended" || subscription?.state === "suspended") {
    return {
      state: "suspended",
      planId: matchedPlan.planId,
      planName: subscription?.planNameSnapshot || matchedPlan.name,
      limits,
      isTrialing: false,
      isPaidActive: false,
      isInGracePeriod: false,
      isSuspended: true,
      isExpired: false,
      isReadOnly: true,
      canWrite: false,
      canExport: true,
      canUseAi: false,
      trialDaysRemaining: null,
      graceDaysRemaining: null,
      periodDaysRemaining: null,
      storeLimitReached: usage.storeCount >= limits.maxStores,
      staffLimitReached: usage.staffCount >= limits.maxStaff,
      productLimitReached: usage.productCount >= limits.maxProducts,
      aiLimitReached: true,
      aiScansRemaining: 0,
      reasonCode: "MERCHANT_SUSPENDED",
      reasonMessage: subscription?.suspensionReason || "This business account is currently suspended. Read and export access remains available while support reviews the account."
    };
  }
  if (!subscription) {
    const trialAiCap = Math.min(
      starterPlan.limits.aiScansPerMonth,
      FULL_TRIAL_LIMITS.aiScansPerMonth
    );
    const trialLimits = {
      ...starterPlan.limits,
      aiScansPerMonth: trialAiCap
    };
    return {
      state: "trialing",
      planId: starterPlan.planId,
      planName: starterPlan.name,
      limits: trialLimits,
      isTrialing: true,
      isPaidActive: false,
      isInGracePeriod: false,
      isSuspended: false,
      isExpired: false,
      isReadOnly: false,
      canWrite: true,
      canExport: true,
      canUseAi: aiUsed < trialAiCap,
      trialDaysRemaining: platformSettings.trialDays,
      graceDaysRemaining: null,
      periodDaysRemaining: null,
      storeLimitReached: usage.storeCount >= starterPlan.limits.maxStores,
      staffLimitReached: usage.staffCount >= starterPlan.limits.maxStaff,
      productLimitReached: usage.productCount >= starterPlan.limits.maxProducts,
      aiLimitReached: aiUsed >= trialAiCap,
      aiScansRemaining: Math.max(0, trialAiCap - aiUsed)
    };
  }
  let effectiveState = subscription.state;
  const trialEndMs = subscription.trialExpiresAt ? Date.parse(subscription.trialExpiresAt) : NaN;
  const periodEndMs = subscription.currentPeriodEnd ? Date.parse(subscription.currentPeriodEnd) : NaN;
  const graceEndMs = subscription.graceEndsAt ? Date.parse(subscription.graceEndsAt) : NaN;
  if (effectiveState === "trialing" && !Number.isNaN(trialEndMs) && trialEndMs <= nowMs) {
    effectiveState = "expired";
  }
  if (effectiveState === "active" && !subscription.manualOverride && !Number.isNaN(periodEndMs) && periodEndMs <= nowMs) {
    if (!Number.isNaN(graceEndMs) && graceEndMs > nowMs) {
      effectiveState = "grace_period";
    } else {
      effectiveState = subscription.cancelAtPeriodEnd ? "cancelled" : "expired";
    }
  }
  if ((effectiveState === "grace_period" || effectiveState === "past_due") && !Number.isNaN(graceEndMs) && graceEndMs <= nowMs) {
    effectiveState = "expired";
  }
  if (effectiveState === "cancelled" && !Number.isNaN(periodEndMs) && periodEndMs <= nowMs) {
    effectiveState = "expired";
  }
  const isTrialing = effectiveState === "trialing";
  const isPaidActive = effectiveState === "active" || effectiveState === "cancelled" && !Number.isNaN(periodEndMs) && periodEndMs > nowMs;
  const isInGracePeriod = effectiveState === "grace_period" || effectiveState === "past_due";
  const canWrite = isTrialing || isPaidActive || isInGracePeriod;
  const isExpired = !canWrite;
  const isReadOnly = !canWrite;
  const reasonCode = effectiveState === "past_due" || effectiveState === "grace_period" ? "PAYMENT_PAST_DUE" : isReadOnly ? subscription.state === "incomplete" ? "SUBSCRIPTION_REQUIRED" : "SUBSCRIPTION_EXPIRED_READ_ONLY" : void 0;
  const reasonMessage = effectiveState === "grace_period" || effectiveState === "past_due" ? "Your renewal payment is past due. Renew before the grace period ends to avoid read-only mode." : isReadOnly ? subscription.state === "incomplete" ? "This workspace does not have an active free trial because your account already used its 7-day free trial on another workspace. Choose a package on Billing to unlock writing, your existing records and CSV exports remain available." : "Your 7-day free trial or subscription period has ended. Your business is in read-only mode, your records are preserved and CSV exports remain available. Renew or subscribe to continue recording sales, purchases, and expenses." : void 0;
  return {
    state: effectiveState,
    planId: matchedPlan.planId,
    planName: subscription.planNameSnapshot || matchedPlan.name,
    limits,
    isTrialing,
    isPaidActive,
    isInGracePeriod,
    isSuspended: false,
    isExpired,
    isReadOnly,
    canWrite,
    canExport: true,
    canUseAi: canWrite && matchedPlan.features.aiAssistant && aiUsed < limits.aiScansPerMonth,
    trialDaysRemaining: isTrialing ? computeDaysRemaining(subscription.trialExpiresAt, nowMs) : null,
    graceDaysRemaining: isInGracePeriod ? computeDaysRemaining(subscription.graceEndsAt, nowMs) : null,
    periodDaysRemaining: isPaidActive ? computeDaysRemaining(subscription.currentPeriodEnd, nowMs) : null,
    storeLimitReached: usage.storeCount >= limits.maxStores,
    staffLimitReached: usage.staffCount >= limits.maxStaff,
    productLimitReached: usage.productCount >= limits.maxProducts,
    aiLimitReached: aiUsed >= limits.aiScansPerMonth,
    aiScansRemaining,
    reasonCode,
    reasonMessage
  };
}
var PlanUpsertInputSchema = z3.object({
  planId: z3.string().trim().min(2).max(64).regex(/^[a-z0-9_]+$/, "Plan ID must use lowercase letters, numbers, or underscores."),
  name: z3.string().trim().min(2).max(60),
  description: z3.string().trim().min(4).max(280),
  ngnMonthlyMinor: z3.number().int().min(0).max(5e8),
  ngnAnnualMinor: z3.number().int().min(0).max(5e9),
  usdMonthlyMinor: z3.number().int().min(0).max(5e7),
  usdAnnualMinor: z3.number().int().min(0).max(5e8),
  limits: z3.object({
    maxStores: z3.number().int().min(1).max(500),
    maxStaff: z3.number().int().min(1).max(1e3),
    maxProducts: z3.number().int().min(10).max(5e5),
    aiScansPerMonth: z3.number().int().min(0).max(1e5)
  }).strict(),
  features: z3.object({
    reportsExport: z3.boolean(),
    aiAssistant: z3.boolean(),
    multiStore: z3.boolean(),
    auditHistory: z3.boolean()
  }).strict(),
  sortOrder: z3.number().int().min(1).max(100),
  status: z3.enum(["draft", "active", "archived"])
}).strict();
var CheckoutInitializeSchema = z3.object({
  merchantId: z3.string().trim().min(3).max(128),
  planId: z3.string().trim().min(2).max(64),
  interval: z3.enum(["monthly", "annual"]),
  currency: z3.enum(["NGN", "USD"]),
  callbackUrl: z3.string().trim().url().optional(),
  purpose: z3.enum(["subscription_new", "subscription_renewal", "plan_change"]).optional()
}).strict();
var VerifyPaymentInputSchema = z3.object({
  merchantId: z3.string().trim().min(3).max(128),
  reference: z3.string().trim().min(4).max(160)
}).strict();
var AdminTrialAdjustSchema = z3.object({
  merchantId: z3.string().trim().min(3).max(128),
  action: z3.enum(["extend", "shorten", "end_now"]),
  daysDelta: z3.number().int().min(1).max(90).optional(),
  reason: z3.string().trim().min(5, "Enter a clear audit reason (min 5 characters).").max(300)
}).strict();
var AdminMerchantStatusSchema = z3.object({
  merchantId: z3.string().trim().min(3).max(128),
  action: z3.enum(["suspend", "reactivate"]),
  reason: z3.string().trim().min(5, "Enter a clear audit reason (min 5 characters).").max(300)
}).strict();
var AdminSubscriptionOverrideSchema = z3.object({
  merchantId: z3.string().trim().min(3).max(128),
  planId: z3.string().trim().min(2).max(64),
  interval: z3.enum(["monthly", "annual"]),
  durationDays: z3.number().int().min(1).max(730),
  comped: z3.boolean(),
  discountNote: z3.string().trim().max(200).optional(),
  reason: z3.string().trim().min(5, "Enter a clear audit reason (min 5 characters).").max(300)
}).strict();
var AdminRefundSchema = z3.object({
  reference: z3.string().trim().min(4).max(160),
  merchantId: z3.string().trim().min(3).max(128),
  amountMinor: z3.number().int().positive().optional(),
  reason: z3.string().trim().min(5, "Enter a clear audit reason (min 5 characters).").max(300),
  confirmationPhrase: z3.string().trim().min(3).max(60)
}).strict();
var PlatformAdminUpsertSchema = z3.object({
  uid: z3.string().trim().min(3).max(128),
  email: z3.string().trim().email().max(254),
  displayName: z3.string().trim().min(2).max(100),
  role: z3.enum(["platform_super_admin", "billing_admin", "support_admin", "readonly_analyst"]),
  status: z3.enum(["active", "suspended"])
}).strict();
var PlatformSettingsUpdateSchema = z3.object({
  trialDays: z3.number().int().min(1).max(60),
  gracePeriodDays: z3.number().int().min(0).max(30),
  requireCardForTrial: z3.boolean(),
  paystackTestModeOnly: z3.boolean(),
  usdInternationalPaymentsEnabled: z3.boolean(),
  supportEmail: z3.string().trim().email().max(254),
  supportPhone: z3.string().trim().max(40),
  supportHours: z3.string().trim().min(2).max(120),
  refundPolicySummary: z3.string().trim().min(10).max(600),
  cancellationPolicySummary: z3.string().trim().min(10).max(600),
  notificationTriggers: z3.object({
    trialStarted: z3.boolean(),
    trialExpiryReminderDays: z3.array(z3.number().int().min(1).max(30)).max(5),
    paymentSucceeded: z3.boolean(),
    paymentFailed: z3.boolean(),
    subscriptionRenewed: z3.boolean(),
    subscriptionCancelled: z3.boolean(),
    planOrLimitChanged: z3.boolean(),
    adminOverrideNotice: z3.boolean()
  }).strict()
}).strict();

// backend/domain/audit.ts
var SENSITIVE_KEYS = /* @__PURE__ */ new Set([
  "password",
  "newpassword",
  "currentpassword",
  "token",
  "rawtoken",
  "tokenhash",
  "secret",
  "apikey",
  "authorization",
  "idtoken",
  "refreshtoken"
]);
function sanitizeAuditRecord(input) {
  if (!input) return void 0;
  const output = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      output[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      output[k] = sanitizeAuditRecord(v);
    } else {
      output[k] = v;
    }
  }
  return output;
}
function buildAuditLogEntry(params) {
  const sanitizedBefore = sanitizeAuditRecord(params.before);
  const sanitizedAfter = sanitizeAuditRecord(params.after);
  const normalizedSource = params.source === "client" ? "web" : params.source === "job" ? "function" : params.source;
  return {
    logId: params.logId ?? createReferenceId("log"),
    merchantId: params.merchantId,
    ...params.storeId ? { storeId: params.storeId } : {},
    actorUid: params.actorUid,
    actorRoleId: params.actorRoleId,
    action: params.action,
    target: {
      collection: params.targetCollection,
      id: params.targetId
    },
    summary: params.summary.slice(0, 280),
    ...sanitizedBefore || sanitizedAfter ? {
      changes: {
        ...sanitizedBefore ? { before: sanitizedBefore } : {},
        ...sanitizedAfter ? { after: sanitizedAfter } : {}
      }
    } : {},
    source: normalizedSource,
    requestId: params.requestId,
    createdAt: params.createdAt
  };
}

export {
  PERMISSION_KEYS,
  hasAnyEffectivePermission,
  createReferenceId,
  okResponse,
  errorResponse,
  AppDomainError,
  COST_MICRO_SCALE,
  roundHalfUp,
  computeExactQuantityBase,
  computeLineGrossMinor,
  computeBasisPointsAmount,
  computeLineCostMinor,
  calculateWeightedAverageCostMicro,
  allocateProportionalCosts,
  isLuhnValidCardSequence,
  normalizeSearchText,
  buildSearchTokens,
  computeBusinessDate,
  addDaysToDateString,
  enumerateBusinessDates,
  dayDiffInclusive,
  normalizeEmail,
  CreateBusinessInputSchema,
  InviteStaffInputSchema,
  AcceptInvitationInputSchema,
  parseStrictInput,
  CreateUnitSchema,
  CreateCategorySchema,
  CreateProductSchema,
  UpdateProductSchema,
  ArchiveOrRestoreProductSchema,
  MergeProductsSchema,
  ListProductsSchema,
  ConfigureUnitConversionSchema,
  CreateVariantSchema,
  UpdateVariantSchema,
  RecordOpeningStockSchema,
  RecordOpeningStockBulkSchema,
  RequestStockAdjustmentSchema,
  ApproveStockAdjustmentSchema,
  CreateStockCountSchema,
  RecordCountLineSchema,
  CompleteStockCountSchema,
  CreateTransferDraftSchema,
  DispatchTransferSchema,
  ReceiveTransferSchema,
  ResolveTransferDiscrepancySchema,
  CancelTransferSchema,
  CreateOrUpdateSaleDraftSchema,
  ConfirmSaleSchema,
  QuickSaleSchema,
  ParseSaleTextSchema,
  EndOfDayCatchUpSchema,
  AllocateUnallocatedIncomeSchema,
  RecordPaymentSchema,
  CreateSaleReturnSchema,
  VoidSaleSchema,
  RecordCashDifferenceSchema,
  CreateSupplierSchema,
  CreateOrUpdatePurchaseSchema,
  ReceiveGoodsSchema,
  ClosePurchaseShortSchema,
  CreatePurchaseReturnSchema,
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  UpdateExpenseSchema,
  GetBusinessSummarySchema,
  GetFinancialReportSchema,
  isBootstrapSuperAdminEmail,
  hasPlatformPermission,
  DEFAULT_PLANS,
  DEFAULT_PLATFORM_SETTINGS,
  getPlanPriceMinor,
  getCurrentUsageMonth,
  evaluateSubscriptionEntitlement,
  PlanUpsertInputSchema,
  CheckoutInitializeSchema,
  VerifyPaymentInputSchema,
  AdminRefundSchema,
  PlatformAdminUpsertSchema,
  PlatformSettingsUpdateSchema,
  buildAuditLogEntry
};
