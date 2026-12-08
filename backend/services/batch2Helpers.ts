// Shared Batch 2 Server Authorization, Idempotency, Validation, Period Lock & Ledger Helpers
// Enforces PDF Pages 5, 13-15, 18, 25-26, 41-44.

import crypto from 'node:crypto';
import {
  AppDomainError,
  COST_MICRO_SCALE,
  PERMISSION_KEYS,
  calculateWeightedAverageCostMicro,
  computeBusinessDate,
  computeLineCostMinor,
  createReferenceId,
  hasAnyEffectivePermission,
  normalizeEmail,
  roundHalfUp,
  type AppWarning,
  type AuditLogDoc,
  type CostStatus,
  type InventoryMovementDoc,
  type MembershipDoc,
  type MerchantDoc,
  type MerchantOperationalSettingsDoc,
  type MovementType,
  type OperationJournalDoc,
  type PermissionKey,
  type ProductDoc,
  type ProductVariantDoc,
  type RecordSource,
  type StockBalanceDoc,
  type StoreCounterDoc,
  type StoreDoc,
  type VerificationMethod,
} from '../../src/shared';
import type { OperationsTransaction } from '../operationsRepository';

export interface Batch2CallerContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  source?: AuditLogDoc['source'] | 'client' | 'job';
  requestId?: string;
  recentAuthTimestampMs?: number;
}

export interface AuthorizedContext {
  caller: Batch2CallerContext & { requestId: string };
  merchant: MerchantDoc;
  membership: MembershipDoc;
  settings: MerchantOperationalSettingsDoc;
  store?: StoreDoc;
  secondStore?: StoreDoc;
}

const RECENT_AUTH_WINDOW_MS = 5 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
const IDEMPOTENCY_TTL_DAYS = 90;

export function buildDefaultOperationalSettings(
  merchant: MerchantDoc
): MerchantOperationalSettingsDoc {
  const now = merchant.createdAt || new Date().toISOString();
  return {
    settingId: 'default',
    merchantId: merchant.merchantId,
    // PDF p.18: if owner has not chosen a policy, known stock blocks & unknown stock is exempt
    negativeStockPolicy: 'unknown_stock_exempt',
    storeNegativeStockOverrides: {},
    requireKnownStockBeforeSelling: false,
    goodsBoughtBasis: 'received',
    additionalCostAllocationBasis: 'by_value',
    allowOverReceipt: false,
    backdateWarningHours: 6,
    maxDiscountBasisPoints: 10000,
    expenseEditWindowDays: 7,
    returnWindowDays: 30,
    returnApprovalThresholdMinor: 500_000,
    adjustmentApprovalQuantityThreshold: 10,
    adjustmentApprovalValueThresholdMinor: 500_000,
    cashDifferenceApprovalThresholdMinor: 100_000,
    fourEyesTransferReview: true,
    enableCustomerCredits: false,
    weekStartsOn: 'Monday',
    paymentMethods: [
      { id: 'cash', label: 'Cash', kind: 'cash_like', enabled: true },
      { id: 'bank_transfer', label: 'Bank Transfer', kind: 'bank_like', enabled: true },
      { id: 'card', label: 'Card / POS', kind: 'bank_like', enabled: true },
    ],
    lockedPeriods: [],
    financialRetentionYears: 7,
    updatedAt: now,
    updatedBy: merchant.ownerUid,
  };
}

export async function getEffectiveOperationalSettings(
  tx: OperationsTransaction,
  merchant: MerchantDoc
): Promise<MerchantOperationalSettingsDoc> {
  const stored = await tx.getOperationalSettings(merchant.merchantId);
  if (!stored) {
    return buildDefaultOperationalSettings(merchant);
  }
  return {
    ...buildDefaultOperationalSettings(merchant),
    ...stored,
  };
}

export function canMemberAccessStore(membership: MembershipDoc, storeId: string): boolean {
  if (membership.roleId === 'owner' || membership.storeAccess === 'all') {
    return true;
  }
  return Array.isArray(membership.storeIds) && membership.storeIds.includes(storeId);
}

export function canViewFinance(membership: MembershipDoc): boolean {
  return hasAnyEffectivePermission(membership.roleId, membership.permissions, [
    PERMISSION_KEYS.FINANCE_VIEW,
    PERMISSION_KEYS.FINANCE_MANAGE,
  ]);
}

export async function loadAuthorizedContext(
  tx: OperationsTransaction,
  callerInput: Batch2CallerContext | null | undefined,
  options: {
    merchantId: string;
    requiredPermissionsAny?: readonly PermissionKey[];
    storeId?: string | null;
    secondStoreId?: string | null;
    checkSecondStoreAccess?: boolean;
    requireRecentAuth?: boolean;
    recentAuthTimestampMs?: number;
    allowArchivedStore?: boolean;
  }
): Promise<AuthorizedContext> {
  if (!callerInput || !callerInput.uid) {
    throw new AppDomainError('UNAUTHENTICATED', 'Authentication is required.');
  }
  if (!callerInput.emailVerified) {
    throw new AppDomainError(
      'EMAIL_NOT_VERIFIED',
      'Verify your email address before performing business operations.'
    );
  }

  const caller: Batch2CallerContext & { requestId: string } = {
    ...callerInput,
    email: normalizeEmail(callerInput.email ?? ''),
    source: callerInput.source ?? 'server',
    requestId: callerInput.requestId ?? createReferenceId('req'),
  };

  if (options.requireRecentAuth) {
    const ts = options.recentAuthTimestampMs ?? caller.recentAuthTimestampMs;
    if (typeof ts !== 'number' || Date.now() - ts > RECENT_AUTH_WINDOW_MS) {
      throw new AppDomainError(
        'RECENT_AUTH_REQUIRED',
        'Please re-authenticate within the last 5 minutes for this sensitive action.'
      );
    }
  }

  // Check membership before merchant existence to avoid cross-tenant probing (T-17)
  const membership = await tx.getMembership(options.merchantId, caller.uid);
  if (!membership || membership.status !== 'active') {
    throw new AppDomainError(
      'FORBIDDEN',
      'You do not have active access to this business workspace.'
    );
  }

  const merchant = await tx.getMerchant(options.merchantId);
  if (!merchant || merchant.status !== 'active') {
    throw new AppDomainError('NOT_FOUND', 'Business workspace not found.');
  }

  if (options.requiredPermissionsAny && options.requiredPermissionsAny.length > 0) {
    const allowed = hasAnyEffectivePermission(
      membership.roleId,
      membership.permissions,
      options.requiredPermissionsAny
    );
    if (!allowed) {
      throw new AppDomainError(
        'FORBIDDEN',
        'Your role does not permit this operation.'
      );
    }
  }

  const settings = await getEffectiveOperationalSettings(tx, merchant);

  let store: StoreDoc | undefined;
  if (options.storeId) {
    const found = await tx.getStore(merchant.merchantId, options.storeId);
    if (!found) {
      throw new AppDomainError('NOT_FOUND', 'Store not found in this business.');
    }
    if (!options.allowArchivedStore && found.status !== 'active') {
      throw new AppDomainError('VALIDATION_FAILED', 'Store is archived and cannot accept new operations.');
    }
    if (!canMemberAccessStore(membership, found.storeId)) {
      throw new AppDomainError(
        'FORBIDDEN_STORE',
        'Your membership does not grant access to this store.'
      );
    }
    store = found;
  }

  let secondStore: StoreDoc | undefined;
  if (options.secondStoreId) {
    const found = await tx.getStore(merchant.merchantId, options.secondStoreId);
    if (!found) {
      throw new AppDomainError('NOT_FOUND', 'Destination store not found in this business.');
    }
    if (!options.allowArchivedStore && found.status !== 'active') {
      throw new AppDomainError('VALIDATION_FAILED', 'Destination store is archived.');
    }
    if (options.checkSecondStoreAccess && !canMemberAccessStore(membership, found.storeId)) {
      throw new AppDomainError(
        'FORBIDDEN_STORE',
        'Your membership does not grant access to the destination store.'
      );
    }
    secondStore = found;
  }

  return {
    caller,
    merchant,
    membership,
    settings,
    store,
    secondStore,
  };
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

export function computeRequestHash(payload: unknown): string {
  return crypto.createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}

export function makeOperationKey(operationType: string, scope: string, idempotencyKey: string): string {
  const prefix = `${operationType}:`;
  if (idempotencyKey.startsWith(prefix)) {
    return idempotencyKey;
  }
  return scope ? `${operationType}:${scope}:${idempotencyKey}` : `${operationType}:${idempotencyKey}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function checkIdempotencyJournal<TResult = any>(
  tx: OperationsTransaction,
  merchantId: string,
  operationKey: string,
  requestPayload: unknown
): Promise<{ hit: true; result: TResult } | { hit: false; requestHash: string }> {
  const requestHash = computeRequestHash(requestPayload);
  const existing = await tx.getOperation(merchantId, operationKey);
  if (!existing) {
    return { hit: false, requestHash };
  }
  if (existing.requestHash !== requestHash) {
    throw new AppDomainError(
      'IDEMPOTENCY_KEY_REUSED',
      'This idempotencyKey was already used with a different request payload.'
    );
  }
  if (existing.status === 'in_progress' || existing.status === 'partially_applied') {
    throw new AppDomainError('IN_PROGRESS', 'This operation is already executing.');
  }
  if (existing.status === 'completed' && existing.resultRef !== undefined) {
    return { hit: true, result: existing.resultRef as TResult };
  }
  return { hit: false, requestHash };
}

export async function writeCompletedOperationJournal(
  tx: OperationsTransaction,
  params: {
    merchantId: string;
    operationKey: string;
    idempotencyKey: string;
    operationType: string;
    scopeIds: Record<string, string>;
    requestHash: string;
    resultRef: Record<string, unknown>;
    actorId: string;
    now: string;
  }
): Promise<void> {
  const expiresAt = new Date(
    Date.now() + IDEMPOTENCY_TTL_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const doc: OperationJournalDoc = {
    operationKey: params.operationKey,
    idempotencyKey: params.idempotencyKey,
    merchantId: params.merchantId,
    operationType: params.operationType,
    scopeIds: params.scopeIds,
    status: 'completed',
    requestHash: params.requestHash,
    resultRef: params.resultRef,
    actorId: params.actorId,
    startedAt: params.now,
    heartbeatAt: params.now,
    completedAt: params.now,
    expiresAt,
  };
  await tx.setOperation(doc);
}

export function validateOccurredAtAndPeriod(params: {
  occurredAtInput?: string;
  nowIso: string;
  merchant: MerchantDoc;
  store?: StoreDoc;
  settings: MerchantOperationalSettingsDoc;
  allowLockedPeriodOverride?: boolean;
  isBackdateWarningHours?: number;
}): {
  occurredAt: string;
  businessDate: string;
  backdated: boolean;
  warnings: AppWarning[];
} {
  const { occurredAtInput, nowIso, merchant, store, settings } = params;
  const nowMs = Date.parse(nowIso);
  const occurredAt = occurredAtInput ? new Date(occurredAtInput).toISOString() : nowIso;
  const occurredMs = Date.parse(occurredAt);

  if (Number.isNaN(occurredMs)) {
    throw new AppDomainError('VALIDATION_FAILED', 'Invalid occurredAt timestamp.');
  }

  if (occurredMs > nowMs + CLOCK_SKEW_TOLERANCE_MS) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      'occurredAt cannot be in the future beyond clock-skew tolerance.',
      { fields: { occurredAt: 'Future timestamps are not allowed.' } }
    );
  }

  const earliestAllowed = store ? Date.parse(store.createdAt) : Date.parse(merchant.createdAt);
  if (!Number.isNaN(earliestAllowed) && occurredMs < earliestAllowed - CLOCK_SKEW_TOLERANCE_MS) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      'occurredAt cannot be earlier than the store creation date.',
      { fields: { occurredAt: 'Date precedes store creation.' } }
    );
  }

  const businessDate = computeBusinessDate(occurredAt, merchant.timezone);

  const locked = settings.lockedPeriods.find(
    (p) => businessDate >= p.fromDate && businessDate <= p.toDate
  );
  if (locked && !params.allowLockedPeriodOverride) {
    throw new AppDomainError(
      'PERIOD_LOCKED',
      `Accounting period (${locked.fromDate} to ${locked.toDate}) is locked by the business owner.`
    );
  }

  const thresholdHours = params.isBackdateWarningHours ?? settings.backdateWarningHours ?? 6;
  const backdated = nowMs - occurredMs > thresholdHours * 3600 * 1000;
  const warnings: AppWarning[] = [];
  if (backdated) {
    warnings.push({
      code: 'BACKDATED',
      message: `Entry occurred more than ${thresholdHours} hours ago and was assigned to businessDate ${businessDate}.`,
      details: { businessDate, occurredAt, recordedAt: nowIso },
    });
  }

  return { occurredAt, businessDate, backdated, warnings };
}

export async function allocateNextNumber(
  tx: OperationsTransaction,
  merchantId: string,
  storeId: string,
  type: 'sale' | 'purchase' | 'transfer',
  now: string
): Promise<string> {
  const counterId = `${storeId}_${type}`;
  const existing = await tx.getCounter(merchantId, counterId);
  const seq = existing ? existing.nextSeq : 1;
  const nextDoc: StoreCounterDoc = {
    counterId,
    merchantId,
    storeId,
    type,
    nextSeq: seq + 1,
    updatedAt: now,
  };
  await tx.setCounter(nextDoc);

  const prefix = type === 'sale' ? 'SAL' : type === 'purchase' ? 'PUR' : 'TRF';
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

export function resolveEffectiveNegativeStockPolicy(
  settings: MerchantOperationalSettingsDoc,
  storeId: string,
  currentState: StockBalanceDoc['state']
): 'block' | 'allow_with_warning' | 'allow_with_approval' {
  const storeOverride = settings.storeNegativeStockOverrides?.[storeId];
  const policy = storeOverride ?? settings.negativeStockPolicy;

  if (settings.requireKnownStockBeforeSelling && currentState === 'unknown') {
    return 'block';
  }
  if (policy === 'unknown_stock_exempt') {
    return currentState === 'unknown' ? 'allow_with_warning' : 'block';
  }
  return policy;
}

const POSITIVE_ONLY_MOVEMENTS = new Set<MovementType>([
  'receipt',
  'sale_return_restock',
  'transfer_in',
  'transfer_cancel',
]);

const NEGATIVE_ONLY_MOVEMENTS = new Set<MovementType>([
  'sale',
  'purchase_return',
  'damage',
  'loss',
  'theft',
  'expiry',
  'transfer_out',
]);

export function assertMovementSignAllowed(movementType: MovementType, qtySigned: number): void {
  if (!Number.isSafeInteger(qtySigned) || qtySigned === 0) {
    throw new AppDomainError('VALIDATION_FAILED', 'Movement quantityBaseSigned must be a non-zero integer.');
  }
  if (POSITIVE_ONLY_MOVEMENTS.has(movementType) && qtySigned < 0) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      `Movement type "${movementType}" must be positive.`
    );
  }
  if (NEGATIVE_ONLY_MOVEMENTS.has(movementType) && qtySigned > 0) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      `Movement type "${movementType}" must be negative.`
    );
  }
}

export function getStoreReorderThreshold(
  product: ProductDoc,
  variant: ProductVariantDoc,
  storeId: string
): number | null {
  const override = variant.storeOverrides?.[storeId]?.reorderThresholdBase;
  if (override !== undefined) return override;
  if (variant.reorderThresholdBase !== undefined) return variant.reorderThresholdBase;
  return product.reorderThresholdBase ?? null;
}

export function getEffectiveSellingPriceMinor(
  product: ProductDoc,
  variant: ProductVariantDoc,
  storeId: string
): number | null {
  const override = variant.storeOverrides?.[storeId]?.sellingPriceMinor;
  if (override !== undefined && override !== null) return override;
  if (variant.sellingPriceMinor !== undefined && variant.sellingPriceMinor !== null) {
    return variant.sellingPriceMinor;
  }
  return product.sellingPriceMinor;
}

export interface ApplyMovementParams {
  merchant: MerchantDoc;
  storeId: string;
  product: ProductDoc;
  variant: ProductVariantDoc;
  existingBalance: StockBalanceDoc | null;
  movementType: MovementType;
  quantityBaseSigned: number;
  unitCostMicroPerBase: number | null;
  costStatus: CostStatus;
  recalculateWeightedAverageOnPositiveReceipt?: boolean;
  referenceType: string;
  referenceId: string;
  referenceLineId: string | null;
  reversesMovementId?: string | null;
  actorId: string;
  source: RecordSource;
  clientOperationId: string;
  idempotencyKey: string;
  movementGuardKey: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  confidenceLevel?: 'unknown' | 'estimated' | 'verified';
  method?: VerificationMethod;
  reasonCode: string | null;
  notes: string | null;
  evidencePhotoPath?: string | null;
  aiSuggested?: boolean;
  rangeMinBase?: number;
  rangeMaxBase?: number;
}

export async function applyMovementAndBalance(
  tx: OperationsTransaction,
  params: ApplyMovementParams
): Promise<{ movement: InventoryMovementDoc; balance: StockBalanceDoc }> {
  assertMovementSignAllowed(params.movementType, params.quantityBaseSigned);

  const balanceId = `${params.storeId}_${params.variant.variantId}`;
  const current = params.existingBalance;
  const nextSeq = (current?.lastSequence ?? 0) + 1;
  const movementId = createReferenceId('mov');

  // Create atomic guard document to guarantee single-application even under retry
  await tx.createMovementKey({
    keyId: params.movementGuardKey,
    merchantId: params.merchant.merchantId,
    movementId,
    createdAt: params.recordedAt,
  });

  const oldQty = current?.quantityBase ?? null;
  const newQty =
    oldQty === null ? params.quantityBaseSigned : oldQty + params.quantityBaseSigned;

  // Weighted average recalculation when positive receipt/opening/transfer_in carries known or estimated cost
  let nextAvgCostMicro: number | null = current?.avgCostMicroPerBase ?? null;
  let nextCostStatus: CostStatus = current?.costStatus ?? 'unknown';

  if (
    params.recalculateWeightedAverageOnPositiveReceipt &&
    params.quantityBaseSigned > 0 &&
    params.unitCostMicroPerBase !== null &&
    params.costStatus !== 'unknown'
  ) {
    const calc = calculateWeightedAverageCostMicro({
      oldQtyBase: oldQty ?? 0,
      oldAvgCostMicro: current?.avgCostMicroPerBase ?? null,
      oldCostStatus: current?.costStatus ?? 'unknown',
      receivedQtyBase: params.quantityBaseSigned,
      receivedUnitCostMicro: params.unitCostMicroPerBase,
    });
    nextAvgCostMicro = calc.avgCostMicroPerBase;
    nextCostStatus =
      params.costStatus === 'estimated' && calc.costStatus === 'known'
        ? 'estimated'
        : calc.costStatus;
  } else if (
    params.movementType === 'opening' &&
    params.unitCostMicroPerBase !== null &&
    params.costStatus !== 'unknown'
  ) {
    nextAvgCostMicro = params.unitCostMicroPerBase;
    nextCostStatus = params.costStatus;
  } else if (
    (params.movementType === 'transfer_in' || params.movementType === 'receipt') &&
    params.costStatus === 'unknown'
  ) {
    if (oldQty !== null && oldQty > 0 && current?.costStatus !== 'unknown') {
      nextCostStatus = 'unknown';
    } else if (oldQty === null || oldQty <= 0) {
      nextAvgCostMicro = null;
      nextCostStatus = 'unknown';
    }
  }

  let nextState: StockBalanceDoc['state'] = current?.state ?? 'unknown';
  let lastVerifiedAt = current?.lastVerifiedAt ?? null;
  let lastVerifiedBy = current?.lastVerifiedBy ?? null;
  let lastVerificationMethod = current?.lastVerificationMethod ?? null;
  let requiresReview = current?.requiresReview ?? false;

  if (newQty < 0) {
    nextState = 'negative';
    requiresReview = true;
  } else if (params.movementType === 'opening') {
    if (params.confidenceLevel === 'verified') {
      nextState = 'verified';
      lastVerifiedAt = params.occurredAt;
      lastVerifiedBy = params.actorId;
      lastVerificationMethod = params.method ?? 'manual_count';
    } else {
      nextState = 'estimated';
    }
    requiresReview = oldQty !== null && oldQty < 0 ? true : false;
  } else if (params.movementType === 'count_adjustment') {
    nextState = params.confidenceLevel === 'estimated' ? 'estimated' : 'verified';
    if (nextState === 'verified') {
      lastVerifiedAt = params.occurredAt;
      lastVerifiedBy = params.actorId;
      lastVerificationMethod = params.method ?? 'physical_count';
      requiresReview = false;
    }
  } else if (params.movementType === 'receipt') {
    if (!current || current.state === 'unknown') {
      nextState = 'verified';
      lastVerifiedAt = params.occurredAt;
      lastVerifiedBy = params.actorId;
      lastVerificationMethod = 'supplier_delivery_check';
    } else if (current.state === 'negative') {
      nextState = 'mixed';
      requiresReview = false;
    }
  } else if (current?.state === 'negative' && newQty >= 0) {
    nextState = 'mixed';
    requiresReview = false;
  }

  const threshold = getStoreReorderThreshold(params.product, params.variant, params.storeId);
  const belowThreshold =
    nextState !== 'unknown' && threshold !== null && newQty <= threshold;

  const valueMinor =
    params.unitCostMicroPerBase !== null
      ? computeLineCostMinor(params.unitCostMicroPerBase, Math.abs(params.quantityBaseSigned))
      : null;

  const balanceValueMinor =
    nextAvgCostMicro !== null
      ? newQty >= 0
        ? computeLineCostMinor(nextAvgCostMicro, newQty)
        : -computeLineCostMinor(nextAvgCostMicro, Math.abs(newQty))
      : null;

  const movement: InventoryMovementDoc = {
    movementId,
    merchantId: params.merchant.merchantId,
    storeId: params.storeId,
    productId: params.product.productId,
    variantId: params.variant.variantId,
    movementType: params.movementType,
    quantityBaseSigned: params.quantityBaseSigned,
    unitCostMicroPerBase: params.unitCostMicroPerBase,
    costStatus: params.costStatus,
    valueMinor,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    referenceLineId: params.referenceLineId,
    reversesMovementId: params.reversesMovementId ?? null,
    reversedBy: null,
    actorId: params.actorId,
    source: params.source,
    clientOperationId: params.clientOperationId,
    idempotencyKey: params.idempotencyKey,
    occurredAt: params.occurredAt,
    recordedAt: params.recordedAt,
    businessDate: params.businessDate,
    timezone: params.merchant.timezone,
    ...(params.confidenceLevel ? { confidenceLevel: params.confidenceLevel } : {}),
    ...(params.method ? { method: params.method } : {}),
    reasonCode: params.reasonCode,
    notes: params.notes,
    ...(params.evidencePhotoPath ? { evidencePhotoPath: params.evidencePhotoPath } : {}),
    ...(params.aiSuggested !== undefined ? { aiSuggested: params.aiSuggested } : {}),
    ...(params.rangeMinBase !== undefined ? { rangeMinBase: params.rangeMinBase } : {}),
    ...(params.rangeMaxBase !== undefined ? { rangeMaxBase: params.rangeMaxBase } : {}),
    sequence: nextSeq,
  };

  const balance: StockBalanceDoc = {
    balanceId,
    merchantId: params.merchant.merchantId,
    storeId: params.storeId,
    productId: params.product.productId,
    variantId: params.variant.variantId,
    quantityBase: newQty,
    state: nextState,
    lastVerifiedAt,
    lastVerifiedBy,
    lastVerificationMethod,
    avgCostMicroPerBase: nextAvgCostMicro,
    costStatus: nextCostStatus,
    valueMinor: balanceValueMinor,
    reorderThresholdBase: threshold,
    belowThreshold,
    requiresReview,
    lastSequence: nextSeq,
    lastMovementId: movementId,
    updatedAt: params.recordedAt,
  };

  await tx.setMovement(movement);
  await tx.setBalance(balance);

  if (!params.product.hasAnyMovement) {
    await tx.setProduct({
      ...params.product,
      hasAnyMovement: true,
      updatedAt: params.recordedAt,
    });
  }

  return { movement, balance };
}

export function buildUnknownStockBalance(
  merchantId: string,
  storeId: string,
  productId: string,
  variantId: string,
  reorderThresholdBase: number | null,
  updatedAt: string
): StockBalanceDoc {
  return {
    balanceId: `${storeId}_${variantId}`,
    merchantId,
    storeId,
    productId,
    variantId,
    quantityBase: null,
    state: 'unknown',
    lastVerifiedAt: null,
    lastVerifiedBy: null,
    lastVerificationMethod: null,
    avgCostMicroPerBase: null,
    costStatus: 'unknown',
    valueMinor: null,
    reorderThresholdBase,
    belowThreshold: false,
    requiresReview: false,
    lastSequence: 0,
    lastMovementId: null,
    updatedAt,
  };
}

export function redactBalanceForRole(
  balance: StockBalanceDoc,
  allowFinance: boolean
): StockBalanceDoc {
  if (allowFinance) return balance;
  return {
    ...balance,
    avgCostMicroPerBase: null,
    valueMinor: null,
  };
}

export function redactProductCostFields(product: ProductDoc, allowFinance: boolean): ProductDoc {
  if (allowFinance) return product;
  return {
    ...product,
    purchaseCostMinor: null,
  };
}

export function redactVariantCostFields(
  variant: ProductVariantDoc,
  allowFinance: boolean
): ProductVariantDoc {
  if (allowFinance) return variant;
  return {
    ...variant,
    purchaseCostMinor: null,
  };
}

export function computeEffectiveCostMicroFromMinor(
  costMinor: number,
  quantityBase: number
): number {
  if (quantityBase <= 0) return 0;
  return roundHalfUp(BigInt(costMinor) * BigInt(COST_MICRO_SCALE), BigInt(quantityBase));
}

export function encodeCursor(sortKey: string, docId: string): string {
  return Buffer.from(JSON.stringify({ s: sortKey, id: docId }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor?: string): { s: string; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      s?: unknown;
      id?: unknown;
    };
    if (typeof parsed.s === 'string' && typeof parsed.id === 'string') {
      return { s: parsed.s, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatMutationResponse<T>(params: {
  status?: 'applied' | 'pending_approval' | 'queued' | 'rejected';
  resourceId: string;
  replayed: boolean;
  warnings?: AppWarning[];
  requestId: string;
  data: T;
}) {
  return {
    status: params.status ?? 'applied',
    resourceId: params.resourceId,
    replayed: params.replayed,
    warnings: params.warnings ?? [],
    requestId: params.requestId,
    data: params.data,
  };
}
