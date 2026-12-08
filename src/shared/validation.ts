// Blueprint-Synced Zod Schemas & Strict Input Validation (Batch 1 PDF Pages 39-40)
// Rejects unknown fields via .strict() and normalizes emails / names consistently.

import { z } from 'zod';
import { AppDomainError } from './errors';
import { PERMISSION_KEYS } from './permissions';

// Verbatim constants shared with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_LIMITS = {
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
  MAX_ASSIGNABLE_STORES: 50,
} as const;

export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const CURRENCY_REGEX = /^[A-Z]{3}$/;
export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export const MERCHANT_CATEGORIES = ['retail', 'wholesale', 'pharmacy', 'restaurant', 'other'] as const;
export const OPERATING_MODES = ['simple_shop', 'growing_business', 'advanced_retail'] as const;
export const ASSIGNABLE_STAFF_ROLES = [
  'administrator',
  'manager',
  'cashier',
  'inventory_staff',
  'viewer',
] as const;
export const ALL_SYSTEM_ROLES = ['owner', ...ASSIGNABLE_STAFF_ROLES] as const;
export const STORE_ACCESS_MODES = ['all', 'selected'] as const;

export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const idSchema = z
  .string()
  .trim()
  .min(BLUEPRINT_LIMITS.ID_MIN)
  .max(BLUEPRINT_LIMITS.ID_MAX)
  .regex(ID_REGEX, 'Must contain only letters, numbers, underscores, or hyphens.');

const emailSchema = z
  .string()
  .trim()
  .min(BLUEPRINT_LIMITS.EMAIL_MIN)
  .max(BLUEPRINT_LIMITS.EMAIL_MAX)
  .email('Enter a valid email address.')
  .transform(normalizeEmail);

const timezoneSchema = z
  .string()
  .trim()
  .min(BLUEPRINT_LIMITS.TIMEZONE_MIN)
  .max(BLUEPRINT_LIMITS.TIMEZONE_MAX)
  .refine(isValidIanaTimezone, 'Enter a valid IANA timezone.');

export const UserProfileUpdateSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(BLUEPRINT_LIMITS.DISPLAY_NAME_MIN)
      .max(BLUEPRINT_LIMITS.DISPLAY_NAME_MAX)
      .optional(),
    phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
    locale: z.string().trim().min(BLUEPRINT_LIMITS.LOCALE_MIN).max(BLUEPRINT_LIMITS.LOCALE_MAX).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const OnboardingDraftSaveSchema = z
  .object({
    step: z.number().int().min(1).max(4),
    businessName: z.string().trim().max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX).optional(),
    category: z.enum(MERCHANT_CATEGORIES).optional(),
    country: z.string().trim().max(BLUEPRINT_LIMITS.COUNTRY_MAX).optional(),
    currency: z.string().trim().max(3).optional(),
    timezone: z.string().trim().max(BLUEPRINT_LIMITS.TIMEZONE_MAX).optional(),
    operatingMode: z.enum(OPERATING_MODES).optional(),
    primaryStoreName: z.string().trim().max(BLUEPRINT_LIMITS.STORE_NAME_MAX).optional(),
    primaryStoreAddress: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
  })
  .strict();

export const CreateBusinessInputSchema = z
  .object({
    clientRequestId: idSchema.min(8),
    businessName: z
      .string()
      .trim()
      .min(BLUEPRINT_LIMITS.BUSINESS_NAME_MIN)
      .max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX),
    category: z.enum(MERCHANT_CATEGORIES).default('retail'),
    country: z.string().trim().min(BLUEPRINT_LIMITS.COUNTRY_MIN).max(BLUEPRINT_LIMITS.COUNTRY_MAX),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(CURRENCY_REGEX, 'Currency must be a 3-letter ISO 4217 code.'),
    timezone: timezoneSchema.default('Africa/Lagos'),
    operatingMode: z.enum(OPERATING_MODES).default('simple_shop'),
    contactPhone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
    contactEmail: emailSchema.optional(),
    primaryStore: z
      .object({
        name: z
          .string()
          .trim()
          .min(BLUEPRINT_LIMITS.STORE_NAME_MIN)
          .max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
        code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
        address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
        phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
      })
      .strict(),
  })
  .strict();

export const UpdateBusinessProfileSchema = z
  .object({
    merchantId: idSchema,
    businessName: z
      .string()
      .trim()
      .min(BLUEPRINT_LIMITS.BUSINESS_NAME_MIN)
      .max(BLUEPRINT_LIMITS.BUSINESS_NAME_MAX)
      .optional(),
    category: z.enum(MERCHANT_CATEGORIES).optional(),
    country: z.string().trim().min(BLUEPRINT_LIMITS.COUNTRY_MIN).max(BLUEPRINT_LIMITS.COUNTRY_MAX).optional(),
    timezone: timezoneSchema.optional(),
    operatingMode: z.enum(OPERATING_MODES).optional(),
    contact: z
      .object({
        phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
        email: emailSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const CreateStoreInputSchema = z
  .object({
    clientRequestId: idSchema.min(8),
    merchantId: idSchema,
    name: z.string().trim().min(BLUEPRINT_LIMITS.STORE_NAME_MIN).max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
    code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
    address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
    phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
  })
  .strict();

export const UpdateStoreInputSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    name: z.string().trim().min(BLUEPRINT_LIMITS.STORE_NAME_MIN).max(BLUEPRINT_LIMITS.STORE_NAME_MAX),
    code: z.string().trim().max(BLUEPRINT_LIMITS.STORE_CODE_MAX).optional(),
    address: z.string().trim().max(BLUEPRINT_LIMITS.STORE_ADDRESS_MAX).optional(),
    phone: z.string().trim().max(BLUEPRINT_LIMITS.PHONE_MAX).optional(),
  })
  .strict();

export const ArchiveStoreInputSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
  })
  .strict();

export const InviteStaffInputSchema = z
  .object({
    clientRequestId: idSchema.min(8),
    merchantId: idSchema,
    email: emailSchema,
    roleId: z.enum(ASSIGNABLE_STAFF_ROLES),
    storeAccess: z.enum(STORE_ACCESS_MODES).default('all'),
    storeIds: z.array(idSchema).max(BLUEPRINT_LIMITS.MAX_ASSIGNABLE_STORES).default([]),
    note: z.string().trim().max(BLUEPRINT_LIMITS.NOTE_MAX).optional(),
  })
  .strict()
  .refine((val) => val.storeAccess === 'all' || val.storeIds.length >= 1, {
    message: 'Select at least one store when store access is set to selected.',
    path: ['storeIds'],
  });

export const AcceptInvitationInputSchema = z
  .object({
    invitationId: idSchema,
    token: z.string().trim().min(16).max(256),
  })
  .strict();

export const RevokeInvitationInputSchema = z
  .object({
    merchantId: idSchema,
    invitationId: idSchema,
  })
  .strict();

export const ChangeMemberRoleInputSchema = z
  .object({
    merchantId: idSchema,
    targetUid: idSchema,
    roleId: z.enum(ASSIGNABLE_STAFF_ROLES),
    storeAccess: z.enum(STORE_ACCESS_MODES).default('all'),
    storeIds: z.array(idSchema).max(BLUEPRINT_LIMITS.MAX_ASSIGNABLE_STORES).default([]),
    permissionOverrides: z
      .object({
        grant: z.array(z.enum(Object.values(PERMISSION_KEYS) as [string, ...string[]])).max(80).optional(),
        revoke: z.array(z.enum(Object.values(PERMISSION_KEYS) as [string, ...string[]])).max(80).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((val) => val.storeAccess === 'all' || val.storeIds.length >= 1, {
    message: 'Select at least one store when restricting store access.',
    path: ['storeIds'],
  });

export const SuspendOrRemoveMemberInputSchema = z
  .object({
    merchantId: idSchema,
    targetUid: idSchema,
    action: z.enum(['suspend', 'reinstate', 'remove']),
  })
  .strict();

export const TransferOwnershipInputSchema = z
  .object({
    merchantId: idSchema,
    targetUid: idSchema,
    confirmationPhrase: z.string().trim().min(3).max(120),
    recentAuthTimestampMs: z.number().int().positive(),
  })
  .strict();

export const AccountDeletionInputSchema = z
  .object({
    confirmationText: z.literal('DELETE MY ACCOUNT'),
    recentAuthTimestampMs: z.number().int().positive(),
  })
  .strict();

export function parseStrictInput<T extends z.ZodTypeAny>(
  schema: T,
  raw: unknown
): z.infer<T> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : 'input';
    if (!fields[key]) {
      fields[key] = issue.message;
    }
  }
  throw new AppDomainError(
    'VALIDATION_ERROR',
    Object.values(fields)[0] ?? 'Please review your input and try again.',
    { fields }
  );
}
