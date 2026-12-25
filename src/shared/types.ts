// Batch 1 Firestore Document Contracts (PDF Pages 18-26)

import type { MembershipRoleId, PermissionKey, PermissionOverrides, SystemRoleId } from './permissions';

export type UserAccountStatus = 'active' | 'deactivated' | 'pending_deletion';
export type OnboardingState = 'not_started' | 'in_progress' | 'complete';

export interface UserOnboardingDraft {
  step: number;
  businessName?: string;
  category?: 'retail' | 'wholesale' | 'pharmacy' | 'restaurant' | 'other';
  country?: string;
  currency?: string;
  timezone?: string;
  operatingMode?: 'simple_shop' | 'growing_business' | 'advanced_retail';
  primaryStoreName?: string;
  primaryStoreAddress?: string;
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  avatarDataUrl?: string;
  status: UserAccountStatus;
  emailVerified: boolean;
  activeMerchantId?: string | null;
  trialUsedMerchantId?: string | null;
  onboarding: {
    state: OnboardingState;
    draft?: UserOnboardingDraft;
    merchantId?: string;
    updatedAt: string;
  };
  locale?: string;
  timezone?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type MerchantCategory = 'retail' | 'wholesale' | 'pharmacy' | 'restaurant' | 'other';
export type MerchantStatus = 'active' | 'suspended' | 'archived';

export interface MerchantDoc {
  merchantId: string;
  businessName: string;
  businessNameNormalized: string;
  category: MerchantCategory;
  currency: string;
  currencyMinorUnits: number;
  country: string;
  timezone: string;
  operatingMode?: 'simple_shop' | 'growing_business' | 'advanced_retail';
  contact?: {
    phone?: string;
    email?: string;
  };
  ownerUid: string;
  status: MerchantStatus;
  onboardingComplete: boolean;
  primaryStoreId?: string;
  counters: {
    storeCount: number;
    memberCount: number;
  };
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export type StoreStatus = 'active' | 'archived';

export interface StoreDoc {
  storeId: string;
  merchantId: string;
  name: string;
  nameNormalized: string;
  code?: string;
  address?: string;
  phone?: string;
  isPrimary: boolean;
  status: StoreStatus;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
}

export interface CustomRoleDoc {
  roleId: string;
  merchantId: string;
  name: string;
  basedOn: Exclude<SystemRoleId, 'owner'>;
  permissions: PermissionKey[];
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt?: string;
  createdByUid: string;
}

export type MembershipStatus = 'active' | 'suspended' | 'removed';
export type StoreAccessMode = 'all' | 'selected';

export interface MembershipDoc {
  membershipId: string; // deterministic: `${merchantId}_${uid}`
  merchantId: string;
  uid: string;
  roleId: MembershipRoleId;
  permissions: PermissionKey[];
  permissionOverrides?: PermissionOverrides;
  storeAccess: StoreAccessMode;
  storeIds: string[];
  status: MembershipStatus;
  displayName: string;
  email: string;
  invitedByUid?: string;
  invitationId?: string;
  joinedAt?: string;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface InvitationDoc {
  invitationId: string;
  merchantId: string;
  merchantName: string;
  email: string;
  roleId: Exclude<SystemRoleId, 'owner'>;
  storeAccess: StoreAccessMode;
  storeIds: string[];
  tokenHash: string; // SHA-256 hex digest only (raw token never persisted)
  status: InvitationStatus;
  note?: string;
  expiresAt: string;
  invitedByUid: string;
  acceptedByUid?: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDoc {
  logId: string;
  merchantId: string;
  storeId?: string | null;
  actorUid: string;
  actorRoleId: string;
  action: string;
  target: {
    collection: string;
    id: string;
  };
  summary: string;
  changes?: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
  source: 'web' | 'server' | 'function' | 'migration';
  requestId: string;
  createdAt: string;
}

export interface IdempotencyKeyDoc {
  keyId: string;
  scope: 'onboarding' | 'store' | 'invitation' | 'membership' | 'account';
  uid: string;
  clientRequestId: string;
  status: 'completed' | 'in_progress';
  result: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
}

export interface AppSettingDoc {
  settingId: string;
  limits: {
    maxStoresPerMerchant: number;
    maxStaffPerMerchant: number;
    invitationExpiryHours: number;
  };
  features: {
    emailInvitesEnabled: boolean;
    multiStoreEnabled: boolean;
  };
  systemRoles: Record<SystemRoleId, readonly PermissionKey[]>;
  updatedAt: string;
}
