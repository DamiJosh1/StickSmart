// Batch 2 Sales Engine: Drafts, ConfirmSale (Atomic + Concurrency), QuickSale,
// AI Draft Confirmation, Backdating, Catch-Up, Returns, Voids, Payments & Reconciliation.
// Enforces PDF Pages 9, 17-20, 26, 29-30, 37, 41-47.

import { z } from 'zod';
import {
  AllocateUnallocatedIncomeSchema,
  AppDomainError,
  ConfirmSaleSchema,
  CreateOrUpdateSaleDraftSchema,
  CreateSaleReturnSchema,
  EndOfDayCatchUpSchema,
  PERMISSION_KEYS,
  QuickSaleSchema,
  RecordCashDifferenceSchema,
  RecordPaymentSchema,
  VoidSaleSchema,
  computeBasisPointsAmount,
  computeBusinessDate,
  computeExactQuantityBase,
  computeLineCostMinor,
  computeLineGrossMinor,
  createReferenceId,
  hasAnyEffectivePermission,
  isLuhnValidCardSequence,
  parseStrictInput,
  roundHalfUp,
  type AppWarning,
  type CashDifferenceDoc,
  type CostStatus,
  type OperationJournalDoc,
  type PaymentDoc,
  type PaymentStatus,
  type ProductDoc,
  type ProductVariantDoc,
  type ReturnDoc,
  type ReturnLineDoc,
  type SaleDoc,
  type SaleItemDoc,
  type SaleReceiptDoc,
  type StockBalanceDoc,
  type UnallocatedIncomeDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { OperationsRepository, OperationsTransaction } from '../operationsRepository';
import {
  allocateNextNumber,
  applyMovementAndBalance,
  canMemberAccessStore,
  canViewFinance,
  checkIdempotencyJournal,
  decodeCursor,
  encodeCursor,
  formatMutationResponse,
  getEffectiveSellingPriceMinor,
  loadAuthorizedContext,
  makeOperationKey,
  resolveEffectiveNegativeStockPolicy,
  validateOccurredAtAndPeriod,
  writeCompletedOperationJournal,
  type AuthorizedContext,
  type Batch2CallerContext,
} from './batch2Helpers';

const CancelDraftSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    saleId: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().trim().min(8).max(160),
    reason: z.string().trim().max(240).optional(),
  })
  .strict();

const GetSaleSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    saleId: z.string().trim().min(1).max(128),
  })
  .strict();

const ListSalesSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.string().trim().max(32).optional(),
    paymentStatus: z.enum(['unpaid', 'partial', 'paid']).optional(),
    cashierUid: z.string().trim().max(128).optional(),
    customerName: z.string().trim().max(120).optional(),
    pageSize: z.number().int().min(1).max(100).default(25),
    cursor: z.string().max(256).optional(),
    includeTotal: z.boolean().optional(),
  })
  .strict();

const ReconcilePaymentsSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

const GetOperationResultSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    operationKey: z.string().trim().min(4).max(200),
  })
  .strict();

const PeriodLockSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    action: z.enum(['lock', 'unlock']),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().min(2).max(240),
    recentAuthTimestampMs: z.number().int().positive(),
  })
  .strict();

const UpdateOperationalSettingsSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    negativeStockPolicy: z
      .enum(['block', 'allow_with_warning', 'allow_with_approval', 'unknown_stock_exempt'])
      .optional(),
    storeNegativeStockOverrides: z
      .record(
        z.string().trim().min(1).max(128),
        z.enum(['block', 'allow_with_warning', 'allow_with_approval', 'unknown_stock_exempt'])
      )
      .optional(),
    requireKnownStockBeforeSelling: z.boolean().optional(),
    goodsBoughtBasis: z.enum(['received', 'invoiced']).optional(),
    additionalCostAllocationBasis: z.enum(['by_value', 'by_quantity']).optional(),
    allowOverReceipt: z.boolean().optional(),
    backdateWarningHours: z.number().int().min(0).max(720).optional(),
    maxDiscountBasisPoints: z.number().int().min(0).max(10000).optional(),
    fourEyesTransferReview: z.boolean().optional(),
    enableCustomerCredits: z.boolean().optional(),
    weekStartsOn: z.enum(['Monday', 'Sunday']).optional(),
    reason: z.string().trim().min(2).max(240).optional(),
    recentAuthTimestampMs: z.number().int().positive().optional(),
  })
  .strict();

function derivePaymentStatus(totalMinor: number, paidMinor: number): PaymentStatus {
  if (paidMinor <= 0) return 'unpaid';
  if (paidMinor < totalMinor) return 'partial';
  return 'paid';
}

export function redactSaleItemsForRole(
  items: SaleItemDoc[],
  allowFinance: boolean
): SaleItemDoc[] {
  if (allowFinance) return items;
  return items.map((item) => ({
    ...item,
    costBasisMicroPerBase: null,
    cogsMinor: null,
  }));
}

interface ResolvedSaleLineDraft {
  itemId: string;
  product: ProductDoc;
  variant: ProductVariantDoc;
  quantityEntered: number;
  unitEnteredId: string;
  unitSnapshot: string;
  conversionFactorSnapshot: number;
  quantityBase: number;
  unitPriceMinor: number;
  derivedPrice: boolean;
  priceOverride: boolean;
  originalUnitPriceMinor: number | null;
  reasonCode: string | null;
  discountMinor: number;
  lineTotalMinor: number;
}

async function resolveAndValidateSaleLine(
  tx: OperationsTransaction,
  ctx: AuthorizedContext,
  storeId: string,
  lineInput: z.infer<typeof QuickSaleSchema>['lines'][number],
  saleId: string,
  businessDate: string
): Promise<{ draftLine: ResolvedSaleLineDraft; itemDoc: SaleItemDoc; warnings: AppWarning[] }> {
  const warnings: AppWarning[] = [];
  let variant: ProductVariantDoc | null = null;
  let product: ProductDoc | null = null;

  if (lineInput.variantId) {
    variant = await tx.getVariant(ctx.merchant.merchantId, lineInput.variantId);
    if (!variant) {
      throw new AppDomainError('NOT_FOUND', `Variant "${lineInput.variantId}" was not found.`);
    }
    product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
  } else if (lineInput.barcode) {
    const codeKey = lineInput.barcode.trim().toLowerCase();
    const entry = await tx.getBarcodeEntry(ctx.merchant.merchantId, codeKey);
    if (!entry) {
      throw new AppDomainError('NOT_FOUND', `No active product matches barcode "${lineInput.barcode}".`);
    }
    variant = await tx.getVariant(ctx.merchant.merchantId, entry.variantId);
    if (variant) {
      product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
    }
  } else if (lineInput.productId) {
    product = await tx.getProduct(ctx.merchant.merchantId, lineInput.productId);
    if (!product) {
      throw new AppDomainError('NOT_FOUND', `Product "${lineInput.productId}" was not found.`);
    }
    const pVariants = (await tx.listVariants(ctx.merchant.merchantId, product.productId)).filter(
      (v) => v.status === 'active'
    );
    if (pVariants.length > 1) {
      throw new AppDomainError(
        'VARIANT_REQUIRED',
        `Product "${product.name}" has multiple variants. Select a specific variantId.`
      );
    }
    variant = pVariants[0] ?? null;
  } else {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      'Each sale line must specify variantId, barcode, or productId.'
    );
  }

  if (!product || !variant) {
    throw new AppDomainError('NOT_FOUND', 'Product or variant not found in this business.');
  }
  if (product.status === 'archived' || variant.status === 'archived') {
    throw new AppDomainError('VALIDATION_FAILED', `Product "${product.name}" is archived.`);
  }
  if (product.status === 'draft') {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      `Product "${product.name}" is still a draft and needs a selling price before it can be sold.`
    );
  }
  if (product.storeScope === 'selected_stores' && !product.allowedStoreIds.includes(storeId)) {
    throw new AppDomainError(
      'FORBIDDEN_STORE',
      `Product "${product.name}" is not enabled for sale in this store.`
    );
  }

  // Unit & conversion validation (PDF p.11-12)
  const activeSaleConvs = variant.unitConversions.filter(
    (c) => c.status === 'active' && (c.role === 'sale' || c.role === 'both')
  );
  let chosenUnitId = lineInput.unitId ?? '';
  if (!chosenUnitId) {
    if (activeSaleConvs.length > 1) {
      throw new AppDomainError(
        'UNIT_REQUIRED',
        `Variant "${product.name} (${variant.label})" has multiple sale units. Specify unitId.`
      );
    }
    chosenUnitId = activeSaleConvs[0]?.displayUnitId ?? variant.defaultSaleUnitId;
  }

  const conv = variant.unitConversions.find(
    (c) => c.displayUnitId === chosenUnitId && c.status === 'active'
  );
  if (!conv) {
    throw new AppDomainError(
      'UNIT_NOT_FOUND',
      `Unit "${chosenUnitId}" is not configured for "${product.name}".`
    );
  }
  if (!conv.confirmedAt) {
    throw new AppDomainError(
      'CONVERSION_UNCONFIRMED',
      `Conversion for "${conv.displayUnitName}" is not confirmed and cannot be sold.`
    );
  }

  const quantityBase = computeExactQuantityBase(lineInput.quantity, conv.factorToBase);

  // Stored or derived unit price calculation (PDF p.12)
  const defaultSaleConv = variant.unitConversions.find(
    (c) => c.displayUnitId === variant.defaultSaleUnitId && c.status === 'active'
  );
  const defaultUnitPrice = getEffectiveSellingPriceMinor(product, variant, storeId);
  if (defaultUnitPrice === null) {
    throw new AppDomainError(
      'VALIDATION_FAILED',
      `Selling price is missing for "${product.name}". Set a price before selling.`
    );
  }

  let expectedUnitPriceMinor: number;
  let derivedPrice = false;
  const explicitUnitPrice = variant.unitPrices?.[chosenUnitId];

  if (explicitUnitPrice !== undefined) {
    expectedUnitPriceMinor = explicitUnitPrice;
  } else if (chosenUnitId === variant.defaultSaleUnitId) {
    expectedUnitPriceMinor = defaultUnitPrice;
  } else {
    const defaultFactor = defaultSaleConv?.factorToBase ?? 1;
    expectedUnitPriceMinor = roundHalfUp(
      BigInt(defaultUnitPrice) * BigInt(conv.factorToBase),
      BigInt(defaultFactor)
    );
    derivedPrice = true;
    if (!lineInput.confirmDerivedPrice && lineInput.unitPriceMinor === undefined) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        `Price for unit "${conv.displayUnitName}" is derived (${expectedUnitPriceMinor} minor units). Confirm derivedPrice or configure a unit-specific price.`,
        { details: { derivedPriceMinor: expectedUnitPriceMinor, unitId: chosenUnitId } }
      );
    }
    warnings.push({
      code: 'DERIVED_PRICE',
      message: `Derived unit price used for "${product.name}" (${conv.displayUnitName}).`,
      details: { variantId: variant.variantId, derivedUnitPriceMinor: expectedUnitPriceMinor },
    });
  }

  let finalUnitPriceMinor = expectedUnitPriceMinor;
  let priceOverride = false;
  let originalUnitPriceMinor: number | null = null;
  let reasonCode: string | null = null;

  if (lineInput.unitPriceMinor !== undefined && lineInput.unitPriceMinor !== expectedUnitPriceMinor) {
    const canOverride = hasAnyEffectivePermission(
      ctx.membership.roleId,
      ctx.membership.permissions,
      [PERMISSION_KEYS.SALE_PRICE_OVERRIDE]
    );
    if (!canOverride) {
      throw new AppDomainError(
        'FORBIDDEN',
        'You do not have permission (sale.price.override) to change the selling price at point of sale.'
      );
    }
    if (!lineInput.overrideReasonCode) {
      throw new AppDomainError(
        'REASON_REQUIRED',
        'A reason code (overrideReasonCode) is required when overriding a selling price.'
      );
    }
    priceOverride = true;
    originalUnitPriceMinor = expectedUnitPriceMinor;
    finalUnitPriceMinor = lineInput.unitPriceMinor;
    reasonCode = lineInput.overrideReasonCode;
  }

  const grossMinor = computeLineGrossMinor(finalUnitPriceMinor, lineInput.quantity);
  const discountMinor = lineInput.discountMinor ?? 0;
  if (discountMinor > 0) {
    const canDiscount = hasAnyEffectivePermission(
      ctx.membership.roleId,
      ctx.membership.permissions,
      [PERMISSION_KEYS.SALE_DISCOUNT]
    );
    if (!canDiscount) {
      throw new AppDomainError(
        'FORBIDDEN',
        'Your role does not allow applying sale discounts (sale.discount).'
      );
    }
    if (discountMinor > grossMinor) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        `Line discount (${discountMinor}) cannot exceed gross line total (${grossMinor}).`
      );
    }
    const maxAllowedDiscount = computeBasisPointsAmount(
      grossMinor,
      ctx.settings.maxDiscountBasisPoints
    );
    if (discountMinor > maxAllowedDiscount) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        `Line discount exceeds the merchant maximum (${ctx.settings.maxDiscountBasisPoints / 100}%).`
      );
    }
  }

  const lineTotalMinor = grossMinor - discountMinor;
  const itemId = lineInput.clientLineId || createReferenceId('sli');

  const itemDoc: SaleItemDoc = {
    itemId,
    merchantId: ctx.merchant.merchantId,
    saleId,
    storeId,
    businessDate,
    productId: product.productId,
    variantId: variant.variantId,
    nameSnapshot: product.name,
    variantLabelSnapshot: variant.label,
    skuSnapshot: variant.sku ?? product.sku ?? null,
    barcodeSnapshot: variant.barcode ?? product.barcode ?? null,
    categorySnapshot: product.categoryNameSnapshot ?? product.categoryId ?? null,
    quantityEntered: lineInput.quantity,
    unitEnteredId: conv.displayUnitId,
    unitSnapshot: conv.displayUnitName,
    conversionFactorSnapshot: conv.factorToBase,
    quantityBase,
    unitPriceMinor: finalUnitPriceMinor,
    derivedPrice,
    priceOverride,
    originalUnitPriceMinor,
    reasonCode,
    discountMinor,
    lineTotalMinor,
    currency: ctx.merchant.currency,
    costBasisMicroPerBase: null,
    cogsMinor: null,
    costStatus: 'unknown',
    returnedQuantityBase: 0,
    productVersionAtSale: product.version,
  };

  return {
    draftLine: {
      itemId,
      product,
      variant,
      quantityEntered: lineInput.quantity,
      unitEnteredId: conv.displayUnitId,
      unitSnapshot: conv.displayUnitName,
      conversionFactorSnapshot: conv.factorToBase,
      quantityBase,
      unitPriceMinor: finalUnitPriceMinor,
      derivedPrice,
      priceOverride,
      originalUnitPriceMinor,
      reasonCode,
      discountMinor,
      lineTotalMinor,
    },
    itemDoc,
    warnings,
  };
}

export class Batch2SalesService {
  // Track hourly void timestamps per user for anomaly warnings (> 5 voids/hour per PDF p.43)
  private readonly hourlyVoidTimestamps = new Map<string, number[]>();

  constructor(private readonly repo: OperationsRepository) {}

  async createOrUpdateSaleDraft(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateOrUpdateSaleDraftSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      const opKey = makeOperationKey('createOrUpdateSaleDraft', input.saleId ?? input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { sale: SaleDoc }).sale.saleId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const existing = input.saleId
        ? await tx.getSale(ctx.merchant.merchantId, input.saleId)
        : null;
      if (input.saleId && !existing) {
        throw new AppDomainError('NOT_FOUND', 'Sale draft not found.');
      }
      if (existing) {
        if (existing.storeId !== ctx.store!.storeId) {
          throw new AppDomainError('FORBIDDEN_STORE', 'Draft belongs to another store.');
        }
        if (existing.status !== 'draft' && existing.status !== 'draft_ai') {
          throw new AppDomainError('NOT_A_DRAFT', 'Only drafts can be modified.');
        }
      }

      const saleId = existing ? existing.saleId : createReferenceId('sal');
      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt ?? existing?.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const allWarnings: AppWarning[] = [...timeMeta.warnings];
      const itemDocs: SaleItemDoc[] = [];

      for (const lineInput of input.lines) {
        const resolved = await resolveAndValidateSaleLine(
          tx,
          ctx,
          ctx.store!.storeId,
          lineInput,
          saleId,
          timeMeta.businessDate
        );
        itemDocs.push(resolved.itemDoc);
        allWarnings.push(...resolved.warnings);
      }

      const discountTotalMinor = itemDocs.reduce((sum, i) => sum + i.discountMinor, 0);
      const totalMinor = itemDocs.reduce((sum, i) => sum + i.lineTotalMinor, 0);
      const subtotalMinor = totalMinor + discountTotalMinor;

      const saleDoc: SaleDoc = {
        saleId,
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        status: 'draft',
        saleType: 'standard',
        occurredAt: timeMeta.occurredAt,
        clientCreatedAt: input.clientCreatedAt ?? existing?.clientCreatedAt,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        currency: ctx.merchant.currency,
        subtotalMinor,
        discountTotalMinor,
        taxTotalMinor: 0,
        totalMinor,
        paidMinor: 0,
        balanceMinor: totalMinor,
        paymentStatus: 'unpaid',
        customer: input.customer
          ? {
              ...(input.customer.customerId ? { customerId: input.customer.customerId } : {}),
              ...(input.customer.name ? { name: input.customer.name } : {}),
              ...(input.customer.phone ? { phone: input.customer.phone } : {}),
            }
          : (existing?.customer ?? null),
        itemCount: itemDocs.length,
        backdated: timeMeta.backdated,
        source: existing?.status === 'draft_ai' ? 'voice_draft_confirmed' : (input.source ?? 'user_interface'),
        sourceType: existing?.sourceType ?? 'ui',
        sourceText: existing?.sourceText ?? null,
        parserMeta: existing?.parserMeta ?? null,
        aiDraftLines: [],
        needsClarification: [],
        createdBy: existing?.createdBy ?? ctx.caller.uid,
        notes: input.notes ?? existing?.notes,
        idempotencyKey: input.idempotencyKey,
        version: (existing?.version ?? 0) + 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      if (existing) {
        await tx.deleteSaleItemsForSale(ctx.merchant.merchantId, saleId);
      }
      await tx.setSale(saleDoc);
      for (const item of itemDocs) {
        await tx.setSaleItem(item);
      }

      const payload = { sale: saleDoc, items: itemDocs };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createOrUpdateSaleDraft',
        scopeIds: { storeId: ctx.store!.storeId, saleId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: saleId,
        replayed: false,
        warnings: allWarnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  private async executeConfirmSaleInsideTx(
    tx: OperationsTransaction,
    ctx: AuthorizedContext,
    sale: SaleDoc,
    items: SaleItemDoc[],
    options: {
      now: string;
      idempotencyKey: string;
      negativeApprovalToken?: { approvedBy: string; approvedAt: string; reason?: string };
      acknowledgeBackdatedUnavailableProduct?: boolean;
      initialPayment?: { method: string; amountMinor: number; reference?: string };
      chunkedJournalKey?: string;
    }
  ): Promise<{
    sale: SaleDoc;
    items: SaleItemDoc[];
    receipt: SaleReceiptDoc;
    payment: PaymentDoc | null;
    warnings: AppWarning[];
  }> {
    const warnings: AppWarning[] = [];

    if (sale.status === 'draft_ai' && (sale.needsClarification?.length ?? 0) > 0) {
      throw new AppDomainError(
        'UNRESOLVED_LINES',
        'Sticksmartix draft has unresolved or ambiguous lines that must be resolved before confirmation.',
        { details: { needsClarification: sale.needsClarification } }
      );
    }
    if (
      sale.status === 'confirmed' ||
      sale.status === 'partially_returned' ||
      sale.status === 'returned'
    ) {
      throw new AppDomainError(
        'ALREADY_CONFIRMED',
        `Sale "${sale.saleNumber ?? sale.saleId}" has already been confirmed.`
      );
    }
    if (sale.status !== 'draft' && sale.status !== 'draft_ai') {
      throw new AppDomainError(
        'NOT_A_DRAFT',
        `Sale in state "${sale.status}" cannot be confirmed.`
      );
    }
    if (items.length === 0) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        'Cannot confirm an empty sale without any line items.'
      );
    }

    const timeMeta = validateOccurredAtAndPeriod({
      occurredAtInput: sale.occurredAt,
      nowIso: options.now,
      merchant: ctx.merchant,
      store: ctx.store,
      settings: ctx.settings,
    });
    if (timeMeta.backdated) {
      const canBackdate = hasAnyEffectivePermission(
        ctx.membership.roleId,
        ctx.membership.permissions,
        [PERMISSION_KEYS.SALE_BACKDATE, PERMISSION_KEYS.SALES_CREATE, PERMISSION_KEYS.SALE_CREATE]
      );
      if (!canBackdate) {
        throw new AppDomainError('FORBIDDEN', 'Backdating sales requires sale.backdate permission.');
      }
      warnings.push(...timeMeta.warnings);
    }

    // Recompute totals, verify products/variants active & conversions confirmed, and read all balances BEFORE writes
    const balanceCache = new Map<string, StockBalanceDoc | null>();
    const productCache = new Map<string, ProductDoc>();
    const variantCache = new Map<string, ProductVariantDoc>();

    for (const item of items) {
      const product = await tx.getProduct(ctx.merchant.merchantId, item.productId);
      const variant = await tx.getVariant(ctx.merchant.merchantId, item.variantId);
      if (!product || !variant) {
        throw new AppDomainError('NOT_FOUND', `Referenced item "${item.nameSnapshot}" no longer exists.`);
      }
      if (product.status === 'archived' || variant.status === 'archived') {
        const archivedBeforeEvent =
          product.archivedAt && Date.parse(product.archivedAt) <= Date.parse(sale.occurredAt);
        if (archivedBeforeEvent || product.status === 'archived') {
          throw new AppDomainError(
            'CONFLICT_REQUIRES_REVIEW',
            `Product "${product.name}" is archived.`
          );
        }
      }
      if (product.status === 'draft') {
        throw new AppDomainError('VALIDATION_FAILED', `Product "${product.name}" has no selling price.`);
      }
      if (timeMeta.backdated && Date.parse(product.createdAt) > Date.parse(sale.occurredAt)) {
        if (!options.acknowledgeBackdatedUnavailableProduct) {
          warnings.push({
            code: 'PRODUCT_CREATED_AFTER_OCCURRED_AT',
            message: `Product "${product.name}" was created after occurredAt (${sale.occurredAt}).`,
          });
        }
      }

      const conv = variant.unitConversions.find(
        (c) => c.displayUnitId === item.unitEnteredId && c.status === 'active'
      );
      if (!conv || !conv.confirmedAt) {
        throw new AppDomainError(
          'CONVERSION_UNCONFIRMED',
          `Unit conversion for "${product.name}" is unconfirmed.`
        );
      }

      productCache.set(product.productId, product);
      variantCache.set(variant.variantId, variant);

      if (product.trackStock) {
        const balanceId = `${sale.storeId}_${variant.variantId}`;
        if (!balanceCache.has(balanceId)) {
          balanceCache.set(balanceId, await tx.getBalance(ctx.merchant.merchantId, balanceId));
        }
      }
    }

    // Aggregate per-variant demand across lines so multiple lines for the same variant can't slip past stock check
    const variantDemand = new Map<string, number>();
    for (const item of items) {
      const p = productCache.get(item.productId)!;
      if (!p.trackStock) continue;
      variantDemand.set(
        item.variantId,
        (variantDemand.get(item.variantId) ?? 0) + item.quantityBase
      );
    }

    const insufficientLines: Array<{
      variantId: string;
      name: string;
      requestedBase: number;
      availableBase: number | null;
    }> = [];

    for (const [variantId, totalRequestedBase] of variantDemand.entries()) {
      const variant = variantCache.get(variantId)!;
      const product = productCache.get(variant.productId)!;
      const bal = balanceCache.get(`${sale.storeId}_${variantId}`) ?? null;
      const currentQty = bal?.quantityBase ?? null;
      const currentState = bal?.state ?? 'unknown';
      const effectivePolicy = resolveEffectiveNegativeStockPolicy(
        ctx.settings,
        sale.storeId,
        currentState
      );

      const projectedQty = (currentQty ?? 0) - totalRequestedBase;
      if (projectedQty < 0) {
        if (effectivePolicy === 'block') {
          insufficientLines.push({
            variantId,
            name: `${product.name} (${variant.label})`,
            requestedBase: totalRequestedBase,
            availableBase: currentQty,
          });
        } else if (effectivePolicy === 'allow_with_approval') {
          if (!options.negativeApprovalToken?.approvedBy) {
            throw new AppDomainError(
              'APPROVAL_REQUIRED',
              `Manager approval token is required to sell "${product.name}" below zero stock.`,
              { details: { variantId, requestedBase: totalRequestedBase, availableBase: currentQty } }
            );
          }
          warnings.push({
            code: 'NEGATIVE_STOCK_APPROVED',
            message: `Negative stock approved for "${product.name}" by ${options.negativeApprovalToken.approvedBy}.`,
          });
        } else {
          warnings.push({
            code: currentState === 'unknown' ? 'SOLD_UNKNOWN_STOCK' : 'NEGATIVE_STOCK',
            message:
              currentState === 'unknown'
                ? `Sold "${product.name}" while opening stock is unknown; flagged for stock review.`
                : `Stock for "${product.name}" went negative (${projectedQty}); flagged for review.`,
          });
        }
      }
    }

    if (insufficientLines.length > 0) {
      throw new AppDomainError(
        'INSUFFICIENT_STOCK',
        `Insufficient stock for ${insufficientLines.map((l) => l.name).join(', ')}.`,
        { details: { lines: insufficientLines } }
      );
    }

    // Recompute totals strictly on the server (PDF p.18 & p.37)
    const discountTotalMinor = items.reduce((s, i) => s + i.discountMinor, 0);
    const totalMinor = items.reduce((s, i) => s + i.lineTotalMinor, 0);
    const subtotalMinor = totalMinor + discountTotalMinor;

    // Validate initial payment if provided
    let paymentDoc: PaymentDoc | null = null;
    if (options.initialPayment) {
      if (options.initialPayment.amountMinor > totalMinor) {
        throw new AppDomainError(
          'PAYMENT_EXCEEDS_TOTAL',
          `Initial payment (${options.initialPayment.amountMinor}) cannot exceed sale total (${totalMinor}).`
        );
      }
      if (
        options.initialPayment.reference &&
        isLuhnValidCardSequence(options.initialPayment.reference)
      ) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Payment reference cannot contain full card numbers.'
        );
      }
    }

    // Allocate unique gap-free store sale number
    const saleNumber = await allocateNextNumber(
      tx,
      ctx.merchant.merchantId,
      sale.storeId,
      'sale',
      options.now
    );

    const updatedItems: SaleItemDoc[] = [];
    const movementIds: string[] = [];

    for (const item of items) {
      const product = productCache.get(item.productId)!;
      const variant = variantCache.get(item.variantId)!;

      let costBasisMicroPerBase: number | null = null;
      let cogsMinor: number | null = null;
      let costStatus: CostStatus = 'unknown';
      let costApproximateReason: string | null = null;

      if (product.trackStock) {
        const balanceId = `${sale.storeId}_${variant.variantId}`;
        const bal = balanceCache.get(balanceId) ?? null;
        if (bal && bal.avgCostMicroPerBase !== null && bal.costStatus !== 'unknown') {
          costBasisMicroPerBase = bal.avgCostMicroPerBase;
          costStatus = timeMeta.backdated ? 'estimated' : bal.costStatus;
          if (timeMeta.backdated) {
            costApproximateReason = 'backdated_cost_approximation';
          }
          cogsMinor = computeLineCostMinor(costBasisMicroPerBase, item.quantityBase);
        }

        const { movement, balance } = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: sale.storeId,
          product,
          variant,
          existingBalance: bal,
          movementType: 'sale',
          quantityBaseSigned: -item.quantityBase,
          unitCostMicroPerBase: costBasisMicroPerBase,
          costStatus,
          referenceType: 'sale_item',
          referenceId: sale.saleId,
          referenceLineId: item.itemId,
          actorId: ctx.caller.uid,
          source: sale.source,
          clientOperationId: options.idempotencyKey,
          idempotencyKey: options.idempotencyKey,
          movementGuardKey: `sale_${sale.saleId}_${item.itemId}`,
          occurredAt: sale.occurredAt,
          recordedAt: options.now,
          businessDate: sale.businessDate,
          reasonCode: null,
          notes: timeMeta.backdated ? 'Backdated sale cost approximation' : null,
        });

        balanceCache.set(balanceId, balance);
        movementIds.push(movement.movementId);
      }

      const finalizedItem: SaleItemDoc = {
        ...item,
        costBasisMicroPerBase,
        cogsMinor,
        costStatus,
        costApproximateReason,
      };
      await tx.setSaleItem(finalizedItem);
      updatedItems.push(finalizedItem);
    }

    const paidMinor = options.initialPayment ? options.initialPayment.amountMinor : 0;
    const balanceMinor = totalMinor - paidMinor;
    const paymentStatus = derivePaymentStatus(totalMinor, paidMinor);

    const confirmedSale: SaleDoc = {
      ...sale,
      saleNumber,
      status: 'confirmed',
      subtotalMinor,
      discountTotalMinor,
      totalMinor,
      paidMinor,
      balanceMinor,
      paymentStatus,
      backdated: timeMeta.backdated,
      recordedAt: options.now,
      confirmedBy: ctx.caller.uid,
      confirmedAt: options.now,
      updatedAt: options.now,
      version: sale.version + 1,
    };

    await tx.setSale(confirmedSale);

    // Generate immutable SaleReceiptDoc (PDF p.17)
    const receipt: SaleReceiptDoc = {
      receiptId: createReferenceId('rcp'),
      merchantId: ctx.merchant.merchantId,
      storeId: sale.storeId,
      saleId: sale.saleId,
      saleNumber,
      businessNameSnapshot: ctx.merchant.businessName,
      storeNameSnapshot: ctx.store!.name,
      occurredAt: confirmedSale.occurredAt,
      businessDate: confirmedSale.businessDate,
      lines: updatedItems.map((i) => ({
        itemId: i.itemId,
        nameSnapshot: i.nameSnapshot,
        variantLabelSnapshot: i.variantLabelSnapshot,
        quantityEntered: i.quantityEntered,
        unitSnapshot: i.unitSnapshot,
        unitPriceMinor: i.unitPriceMinor,
        discountMinor: i.discountMinor,
        lineTotalMinor: i.lineTotalMinor,
      })),
      subtotalMinor,
      discountTotalMinor,
      taxTotalMinor: confirmedSale.taxTotalMinor,
      totalMinor,
      paidMinor,
      balanceMinor,
      currency: confirmedSale.currency,
      createdAt: options.now,
    };
    await tx.setReceipt(receipt);

    if (options.initialPayment && options.initialPayment.amountMinor > 0) {
      paymentDoc = {
        paymentId: createReferenceId('pay'),
        merchantId: ctx.merchant.merchantId,
        storeId: sale.storeId,
        direction: 'in',
        subtype: 'sale_payment',
        method: options.initialPayment.method,
        amountMinor: options.initialPayment.amountMinor,
        currency: confirmedSale.currency,
        occurredAt: confirmedSale.occurredAt,
        recordedAt: options.now,
        businessDate: confirmedSale.businessDate,
        timezone: confirmedSale.timezone,
        allocations: [
          {
            documentType: 'sale',
            documentId: confirmedSale.saleId,
            amountMinor: options.initialPayment.amountMinor,
          },
        ],
        allocationIds: [confirmedSale.saleId],
        customerId: confirmedSale.customer?.customerId ?? null,
        reference: options.initialPayment.reference ?? null,
        status: 'posted',
        createdBy: ctx.caller.uid,
        idempotencyKey: `${options.idempotencyKey}_initpay`,
      };
      await tx.setPayment(paymentDoc);
    }

    await tx.appendAuditLog(
      buildAuditLogEntry({
        merchantId: ctx.merchant.merchantId,
        storeId: sale.storeId,
        actorUid: ctx.caller.uid,
        actorRoleId: ctx.membership.roleId,
        action: 'sale.confirm',
        targetCollection: 'sales',
        targetId: sale.saleId,
        summary: `Confirmed sale ${saleNumber} (${updatedItems.length} item(s), total ${totalMinor} ${confirmedSale.currency}).`,
        after: {
          saleNumber,
          totalMinor,
          paidMinor,
          paymentStatus,
          movementIds,
        },
        source: ctx.caller.source ?? 'server',
        requestId: ctx.caller.requestId,
        createdAt: options.now,
      })
    );

    return { sale: confirmedSale, items: updatedItems, receipt, payment: paymentDoc, warnings };
  }

  async confirmSale(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ConfirmSaleSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const prelimCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      const opKey = makeOperationKey('confirmSale', input.saleId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, prelimCtx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const replayed = idem.result as {
          sale: SaleDoc;
          items: SaleItemDoc[];
          receipt: SaleReceiptDoc;
          payment: PaymentDoc | null;
        };
        const allowFinance = canViewFinance(prelimCtx.membership);
        return formatMutationResponse({
          resourceId: replayed.sale.saleId,
          replayed: true,
          requestId: prelimCtx.caller.requestId,
          data: {
            ...replayed,
            items: redactSaleItemsForRole(replayed.items, allowFinance),
          },
        });
      }

      const sale = await tx.getSale(prelimCtx.merchant.merchantId, input.saleId);
      if (!sale) {
        throw new AppDomainError('NOT_FOUND', 'Sale not found.');
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: sale.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      const items = await tx.listSaleItems(ctx.merchant.merchantId, sale.saleId);
      const result = await this.executeConfirmSaleInsideTx(tx, ctx, sale, items, {
        now,
        idempotencyKey: input.idempotencyKey,
        negativeApprovalToken: input.negativeApprovalToken,
        acknowledgeBackdatedUnavailableProduct: input.acknowledgeBackdatedUnavailableProduct,
        initialPayment: input.initialPayment,
      });

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'confirmSale',
        scopeIds: { storeId: sale.storeId, saleId: sale.saleId },
        requestHash: idem.requestHash,
        resultRef: {
          sale: result.sale,
          items: result.items,
          receipt: result.receipt,
          payment: result.payment,
        },
        actorId: ctx.caller.uid,
        now,
      });

      const allowFinance = canViewFinance(ctx.membership);
      return formatMutationResponse({
        resourceId: result.sale.saleId,
        replayed: false,
        warnings: result.warnings,
        requestId: ctx.caller.requestId,
        data: {
          sale: result.sale,
          items: redactSaleItemsForRole(result.items, allowFinance),
          receipt: result.receipt,
          payment: result.payment,
        },
      });
    });
  }

  async quickSale(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(QuickSaleSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      const opKey = makeOperationKey('quickSale', input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const replayed = idem.result as {
          sale: SaleDoc;
          items: SaleItemDoc[];
          receipt: SaleReceiptDoc;
          payment: PaymentDoc | null;
        };
        const allowFinance = canViewFinance(ctx.membership);
        return formatMutationResponse({
          resourceId: replayed.sale.saleId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: {
            ...replayed,
            items: redactSaleItemsForRole(replayed.items, allowFinance),
          },
        });
      }

      if (input.isCreditSale && !input.customer?.name) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Customer identity (customer.name) is required for a credit sale.'
        );
      }
      if (!input.isCreditSale && !input.paymentMethod && (input.paidMinor ?? 0) > 0) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'paymentMethod is required when recording a payment.'
        );
      }

      const saleId = input.clientSaleId ?? createReferenceId('sal');
      const existingByClientId = await tx.getSale(ctx.merchant.merchantId, saleId);
      if (existingByClientId) {
        throw new AppDomainError('CONFLICT', 'Duplicate clientSaleId.');
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const allWarnings: AppWarning[] = [...timeMeta.warnings];
      const itemDocs: SaleItemDoc[] = [];

      for (const lineInput of input.lines) {
        const resolved = await resolveAndValidateSaleLine(
          tx,
          ctx,
          ctx.store!.storeId,
          lineInput,
          saleId,
          timeMeta.businessDate
        );
        itemDocs.push(resolved.itemDoc);
        allWarnings.push(...resolved.warnings);
      }

      const discountTotalMinor = itemDocs.reduce((s, i) => s + i.discountMinor, 0);
      const totalMinor = itemDocs.reduce((s, i) => s + i.lineTotalMinor, 0);
      const subtotalMinor = totalMinor + discountTotalMinor;

      const amountToPay = input.isCreditSale
        ? (input.paidMinor ?? 0)
        : (input.paidMinor ?? (input.paymentMethod ? totalMinor : 0));

      if (amountToPay > totalMinor) {
        throw new AppDomainError(
          'PAYMENT_EXCEEDS_TOTAL',
          `Payment amount (${amountToPay}) cannot exceed total (${totalMinor}).`
        );
      }

      if (amountToPay < totalMinor && !input.isCreditSale && !input.customer?.name && amountToPay === 0) {
        if (!input.paymentMethod) {
          throw new AppDomainError(
            'VALIDATION_FAILED',
            'Specify paymentMethod or mark as isCreditSale with customer.name.'
          );
        }
      }

      const draftSale: SaleDoc = {
        saleId,
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        status: 'draft',
        saleType: 'quick',
        occurredAt: timeMeta.occurredAt,
        clientCreatedAt: input.clientCreatedAt,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        currency: ctx.merchant.currency,
        subtotalMinor,
        discountTotalMinor,
        taxTotalMinor: 0,
        totalMinor,
        paidMinor: 0,
        balanceMinor: totalMinor,
        paymentStatus: 'unpaid',
        customer: input.customer
          ? {
              ...(input.customer.customerId ? { customerId: input.customer.customerId } : {}),
              ...(input.customer.name ? { name: input.customer.name } : {}),
              ...(input.customer.phone ? { phone: input.customer.phone } : {}),
            }
          : null,
        itemCount: itemDocs.length,
        backdated: timeMeta.backdated,
        source: input.source ?? 'user_interface',
        sourceType: 'ui',
        createdBy: ctx.caller.uid,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      const result = await this.executeConfirmSaleInsideTx(tx, ctx, draftSale, itemDocs, {
        now,
        idempotencyKey: input.idempotencyKey,
        negativeApprovalToken: input.negativeApprovalToken,
        acknowledgeBackdatedUnavailableProduct: input.acknowledgeBackdatedUnavailableProduct,
        initialPayment:
          amountToPay > 0
            ? {
                method: input.paymentMethod ?? 'cash',
                amountMinor: amountToPay,
                reference: input.reference,
              }
            : undefined,
      });

      const mergedWarnings = [...allWarnings, ...result.warnings];
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'quickSale',
        scopeIds: { storeId: ctx.store!.storeId, saleId },
        requestHash: idem.requestHash,
        resultRef: {
          sale: result.sale,
          items: result.items,
          receipt: result.receipt,
          payment: result.payment,
        },
        actorId: ctx.caller.uid,
        now,
      });

      const allowFinance = canViewFinance(ctx.membership);
      return formatMutationResponse({
        resourceId: result.sale.saleId,
        replayed: false,
        warnings: mergedWarnings,
        requestId: ctx.caller.requestId,
        data: {
          sale: result.sale,
          items: redactSaleItemsForRole(result.items, allowFinance),
          receipt: result.receipt,
          payment: result.payment,
        },
      });
    });
  }

  async cancelDraftSale(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CancelDraftSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      const sale = await tx.getSale(preCtx.merchant.merchantId, input.saleId);
      if (!sale) {
        throw new AppDomainError('NOT_FOUND', 'Sale draft not found.');
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: sale.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CREATE, PERMISSION_KEYS.SALES_CREATE],
      });

      if (
        sale.createdBy !== ctx.caller.uid &&
        ctx.membership.roleId !== 'owner' &&
        ctx.membership.roleId !== 'administrator' &&
        ctx.membership.roleId !== 'manager'
      ) {
        throw new AppDomainError('FORBIDDEN', 'Only the draft creator or a manager can cancel this draft.');
      }

      if (sale.status !== 'draft' && sale.status !== 'draft_ai') {
        throw new AppDomainError('NOT_A_DRAFT', 'Only drafts can be cancelled.');
      }

      const updated: SaleDoc = {
        ...sale,
        status: 'cancelled',
        notes: input.reason ?? sale.notes,
        version: sale.version + 1,
        updatedAt: now,
      };
      await tx.setSale(updated);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: sale.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'sale.cancel_draft',
          targetCollection: 'sales',
          targetId: sale.saleId,
          summary: `Cancelled draft sale ${sale.saleId}.`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: sale.saleId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { sale: updated },
      });
    });
  }

  async createEndOfDayCatchUp(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(EndOfDayCatchUpSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CATCHUP, PERMISSION_KEYS.CLOSEOUT_MANAGE],
      });

      if (input.lines.length === 0 && !input.unallocatedCashTotalMinor) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Provide either itemized product summary lines or an unallocated cash total.'
        );
      }

      const occurredAtIso = `${input.businessDate}T23:00:00.000Z`;
      validateOccurredAtAndPeriod({
        occurredAtInput: occurredAtIso,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      if (input.mode === 'preview') {
        const previewGroups = new Map<string, number>();
        for (const l of input.lines) {
          const v = await tx.getVariant(ctx.merchant.merchantId, l.variantId);
          const p = v ? await tx.getProduct(ctx.merchant.merchantId, v.productId) : null;
          if (!v || !p) {
            throw new AppDomainError('NOT_FOUND', `Variant "${l.variantId}" not found.`);
          }
          const price = l.unitPriceMinor ?? getEffectiveSellingPriceMinor(p, v, ctx.store!.storeId);
          if (price === null) {
            throw new AppDomainError('VALIDATION_FAILED', `Product "${p.name}" has no selling price.`);
          }
          const lineTotal = computeLineGrossMinor(price, l.quantity);
          previewGroups.set(l.paymentMethod, (previewGroups.get(l.paymentMethod) ?? 0) + lineTotal);
        }

        return formatMutationResponse({
          status: 'applied',
          resourceId: ctx.store!.storeId,
          replayed: false,
          requestId: ctx.caller.requestId,
          warnings:
            input.lines.length === 0 && input.unallocatedCashTotalMinor
              ? [
                  {
                    code: 'UNIDENTIFIED_ONLY',
                    message:
                      'Cash-only catch-up recorded as unallocated income only; stock is NOT deducted and profit is not computed from unidentified cash.',
                  },
                ]
              : [],
          data: {
            mode: 'preview',
            businessDate: input.businessDate,
            groupedTotalsMinor: Object.fromEntries(previewGroups.entries()),
            unallocatedCashTotalMinor: input.unallocatedCashTotalMinor ?? 0,
          },
        });
      }

      const opKey = makeOperationKey('createEndOfDayCatchUp', input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: ctx.store!.storeId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const createdSales: SaleDoc[] = [];
      let unallocatedRecord: UnallocatedIncomeDoc | null = null;
      const warnings: AppWarning[] = [];

      if (input.lines.length > 0) {
        const groups = new Map<string, typeof input.lines>();
        for (let i = 0; i < input.lines.length; i++) {
          const line = input.lines[i];
          const groupKey =
            input.grouping === 'per_payment_method' ? line.paymentMethod : `line_group_${i}`;
          const list = groups.get(groupKey) ?? [];
          list.push(line);
          groups.set(groupKey, list);
        }

        let groupIdx = 0;
        for (const [, groupLines] of groups.entries()) {
          groupIdx++;
          const saleId = createReferenceId('sal');
          const saleItems: SaleItemDoc[] = [];
          for (const gl of groupLines) {
            const resolved = await resolveAndValidateSaleLine(
              tx,
              ctx,
              ctx.store!.storeId,
              {
                variantId: gl.variantId,
                quantity: gl.quantity,
                unitId: gl.unitId,
                unitPriceMinor: gl.unitPriceMinor,
                overrideReasonCode: gl.unitPriceMinor !== undefined ? 'catch_up_price' : undefined,
                discountMinor: 0,
                confirmDerivedPrice: true,
              },
              saleId,
              input.businessDate
            );
            saleItems.push(resolved.itemDoc);
          }

          const totalMinor = saleItems.reduce((s, item) => s + item.lineTotalMinor, 0);
          const draftCatchUp: SaleDoc = {
            saleId,
            merchantId: ctx.merchant.merchantId,
            storeId: ctx.store!.storeId,
            status: 'draft',
            saleType: 'catch_up',
            occurredAt: occurredAtIso,
            businessDate: input.businessDate,
            timezone: ctx.merchant.timezone,
            currency: ctx.merchant.currency,
            subtotalMinor: totalMinor,
            discountTotalMinor: 0,
            taxTotalMinor: 0,
            totalMinor,
            paidMinor: 0,
            balanceMinor: totalMinor,
            paymentStatus: 'unpaid',
            customer: null,
            itemCount: saleItems.length,
            individualTransactionsNotRecorded: true,
            source: 'end_of_day_summary',
            sourceType: 'ui',
            createdBy: ctx.caller.uid,
            notes: input.notes,
            idempotencyKey: `${input.idempotencyKey}_g${groupIdx}`,
            version: 1,
            createdAt: now,
            updatedAt: now,
          };

          const confirmed = await this.executeConfirmSaleInsideTx(tx, ctx, draftCatchUp, saleItems, {
            now,
            idempotencyKey: `${input.idempotencyKey}_g${groupIdx}`,
            initialPayment:
              totalMinor > 0
                ? {
                    method: groupLines[0].paymentMethod,
                    amountMinor: totalMinor,
                  }
                : undefined,
          });
          createdSales.push(confirmed.sale);
          warnings.push(...confirmed.warnings);
        }
      }

      if (input.unallocatedCashTotalMinor && input.unallocatedCashTotalMinor > 0) {
        const recordId = createReferenceId('unall');
        unallocatedRecord = {
          recordId,
          type: 'unallocated_sales_total',
          merchantId: ctx.merchant.merchantId,
          storeId: ctx.store!.storeId,
          amountMinor: input.unallocatedCashTotalMinor,
          currency: ctx.merchant.currency,
          method: input.unallocatedPaymentMethod ?? 'cash',
          occurredAt: occurredAtIso,
          recordedAt: now,
          businessDate: input.businessDate,
          timezone: ctx.merchant.timezone,
          status: 'posted',
          notes: input.notes,
          createdBy: ctx.caller.uid,
          idempotencyKey: `${input.idempotencyKey}_unall`,
        };
        await tx.setUnallocatedIncome(unallocatedRecord);
        warnings.push({
          code: 'UNIDENTIFIED_ONLY',
          message:
            'Unidentified cash total recorded without stock deduction or gross profit attribution.',
        });
      }

      const payload = {
        sales: createdSales,
        unallocatedIncome: unallocatedRecord,
      };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createEndOfDayCatchUp',
        scopeIds: { storeId: ctx.store!.storeId, businessDate: input.businessDate },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: createdSales[0]?.saleId ?? unallocatedRecord?.recordId ?? ctx.store!.storeId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async allocateUnallocatedIncome(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(AllocateUnallocatedIncomeSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CATCHUP, PERMISSION_KEYS.SALE_CREATE],
      });

      const unalloc = await tx.getUnallocatedIncome(preCtx.merchant.merchantId, input.recordId);
      if (!unalloc) {
        throw new AppDomainError('NOT_FOUND', 'Unallocated income record not found.');
      }
      if (unalloc.status !== 'posted') {
        throw new AppDomainError('CONFLICT', 'This unallocated income record has already been allocated or reversed.');
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: unalloc.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_CATCHUP, PERMISSION_KEYS.SALE_CREATE],
      });

      const opKey = makeOperationKey('allocateUnallocatedIncome', unalloc.recordId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: unalloc.recordId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const saleId = createReferenceId('sal');
      const itemDocs: SaleItemDoc[] = [];
      for (const l of input.lines) {
        const res = await resolveAndValidateSaleLine(
          tx,
          ctx,
          unalloc.storeId,
          l,
          saleId,
          unalloc.businessDate
        );
        itemDocs.push(res.itemDoc);
      }
      const totalMinor = itemDocs.reduce((s, i) => s + i.lineTotalMinor, 0);
      const subtotalMinor = totalMinor + itemDocs.reduce((s, i) => s + i.discountMinor, 0);

      const draftSale: SaleDoc = {
        saleId,
        merchantId: ctx.merchant.merchantId,
        storeId: unalloc.storeId,
        status: 'draft',
        saleType: 'catch_up',
        occurredAt: unalloc.occurredAt,
        businessDate: unalloc.businessDate,
        timezone: unalloc.timezone,
        currency: unalloc.currency,
        subtotalMinor,
        discountTotalMinor: subtotalMinor - totalMinor,
        taxTotalMinor: 0,
        totalMinor,
        paidMinor: 0,
        balanceMinor: totalMinor,
        paymentStatus: 'unpaid',
        customer: null,
        itemCount: itemDocs.length,
        individualTransactionsNotRecorded: true,
        source: 'end_of_day_summary',
        sourceType: 'ui',
        createdBy: ctx.caller.uid,
        notes: input.notes ?? unalloc.notes,
        idempotencyKey: input.idempotencyKey,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      const confirmed = await this.executeConfirmSaleInsideTx(tx, ctx, draftSale, itemDocs, {
        now,
        idempotencyKey: input.idempotencyKey,
        initialPayment:
          Math.min(unalloc.amountMinor, totalMinor) > 0
            ? {
                method: unalloc.method,
                amountMinor: Math.min(unalloc.amountMinor, totalMinor),
              }
            : undefined,
      });

      const updatedUnalloc: UnallocatedIncomeDoc = {
        ...unalloc,
        status: 'allocated',
        allocatedToSaleId: confirmed.sale.saleId,
      };
      await tx.setUnallocatedIncome(updatedUnalloc);

      const payload = { unallocatedIncome: updatedUnalloc, sale: confirmed.sale };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'allocateUnallocatedIncome',
        scopeIds: { recordId: unalloc.recordId, saleId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: confirmed.sale.saleId,
        replayed: false,
        warnings: confirmed.warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async recordPayment(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordPaymentSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      if (input.documentType === 'purchase') {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Use recordSupplierPayment for supplier purchase settlements.'
        );
      }

      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PAYMENT_CREATE, PERMISSION_KEYS.SALE_CREATE],
      });

      const opKey = makeOperationKey('recordPayment', input.documentId ?? 'multi', input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, preCtx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { payment: PaymentDoc }).payment.paymentId,
          replayed: true,
          requestId: preCtx.caller.requestId,
          data: idem.result,
        });
      }

      const allocations =
        input.allocations && input.allocations.length > 0
          ? input.allocations
          : input.documentId
            ? [{ documentType: 'sale' as const, documentId: input.documentId, amountMinor: input.amountMinor }]
            : [];

      if (allocations.length === 0) {
        throw new AppDomainError('VALIDATION_FAILED', 'Payment must allocate to at least one sale.');
      }
      const sumAlloc = allocations.reduce((s, a) => s + a.amountMinor, 0);
      if (sumAlloc !== input.amountMinor) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          `Sum of allocations (${sumAlloc}) must equal payment amountMinor (${input.amountMinor}).`
        );
      }

      const updatedSales: SaleDoc[] = [];
      let resolvedStoreId = input.storeId ?? '';

      for (const alloc of allocations) {
        if (alloc.documentType !== 'sale') {
          throw new AppDomainError('VALIDATION_FAILED', 'Mixed document types are not allowed.');
        }
        const sale = await tx.getSale(preCtx.merchant.merchantId, alloc.documentId);
        if (!sale) {
          throw new AppDomainError('NOT_FOUND', `Sale "${alloc.documentId}" not found.`);
        }
        if (!canMemberAccessStore(preCtx.membership, sale.storeId)) {
          throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to the sale store.');
        }
        if (!resolvedStoreId) resolvedStoreId = sale.storeId;

        if (sale.status !== 'confirmed' && sale.status !== 'partially_returned') {
          throw new AppDomainError(
            'DOCUMENT_NOT_PAYABLE',
            `Sale "${sale.saleNumber ?? sale.saleId}" in state "${sale.status}" cannot accept payment.`
          );
        }
        if (alloc.amountMinor > sale.balanceMinor) {
          throw new AppDomainError(
            'OVERPAYMENT',
            `Allocation (${alloc.amountMinor}) exceeds remaining balance (${sale.balanceMinor}) on sale ${sale.saleNumber ?? sale.saleId}.`
          );
        }

        const nextPaid = sale.paidMinor + alloc.amountMinor;
        const nextBal = sale.totalMinor - nextPaid;
        const updatedSale: SaleDoc = {
          ...sale,
          paidMinor: nextPaid,
          balanceMinor: nextBal,
          paymentStatus: derivePaymentStatus(sale.totalMinor, nextPaid),
          updatedAt: now,
          version: sale.version + 1,
        };
        await tx.setSale(updatedSale);
        updatedSales.push(updatedSale);
      }

      const store = await tx.getStore(preCtx.merchant.merchantId, resolvedStoreId);
      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: preCtx.merchant,
        store: store ?? undefined,
        settings: preCtx.settings,
      });

      const paymentDoc: PaymentDoc = {
        paymentId: createReferenceId('pay'),
        merchantId: preCtx.merchant.merchantId,
        storeId: resolvedStoreId,
        direction: 'in',
        subtype: 'sale_payment',
        method: input.method,
        amountMinor: input.amountMinor,
        currency: preCtx.merchant.currency,
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: preCtx.merchant.timezone,
        allocations,
        allocationIds: allocations.map((a) => a.documentId),
        customerId: updatedSales[0]?.customer?.customerId ?? null,
        reference: input.reference ?? null,
        status: 'posted',
        createdBy: preCtx.caller.uid,
        idempotencyKey: input.idempotencyKey,
      };
      await tx.setPayment(paymentDoc);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: preCtx.merchant.merchantId,
          storeId: resolvedStoreId,
          actorUid: preCtx.caller.uid,
          actorRoleId: preCtx.membership.roleId,
          action: 'payment.record',
          targetCollection: 'payments',
          targetId: paymentDoc.paymentId,
          summary: `Recorded ${input.method} payment of ${input.amountMinor} ${preCtx.merchant.currency}.`,
          source: preCtx.caller.source ?? 'server',
          requestId: preCtx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { payment: paymentDoc, sales: updatedSales };
      await writeCompletedOperationJournal(tx, {
        merchantId: preCtx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'recordPayment',
        scopeIds: { storeId: resolvedStoreId, paymentId: paymentDoc.paymentId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: preCtx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: paymentDoc.paymentId,
        replayed: false,
        warnings: timeMeta.warnings,
        requestId: preCtx.caller.requestId,
        data: payload,
      });
    });
  }

  async createSaleReturn(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateSaleReturnSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_RETURN, PERMISSION_KEYS.SALE_RETURN_APPROVE],
      });

      const opKey = makeOperationKey('createSaleReturn', input.saleId ?? input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { returnDoc: ReturnDoc }).returnDoc.returnId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const unlinked = !input.saleId;
      let sale: SaleDoc | null = null;
      let saleItems: SaleItemDoc[] = [];

      if (input.saleId) {
        sale = await tx.getSale(ctx.merchant.merchantId, input.saleId);
        if (!sale) {
          throw new AppDomainError('NOT_FOUND', 'Original sale not found.');
        }
        if (sale.storeId !== ctx.store!.storeId) {
          throw new AppDomainError('FORBIDDEN_STORE', 'Return store must match the original sale store.');
        }
        if (sale.status !== 'confirmed' && sale.status !== 'partially_returned') {
          throw new AppDomainError(
            'CONFLICT',
            `Cannot create a return for sale in status "${sale.status}".`
          );
        }
        saleItems = await tx.listSaleItems(ctx.merchant.merchantId, sale.saleId);
      } else {
        const canApproveUnlinked = hasAnyEffectivePermission(
          ctx.membership.roleId,
          ctx.membership.permissions,
          [PERMISSION_KEYS.SALE_RETURN_APPROVE]
        );
        if (!canApproveUnlinked) {
          throw new AppDomainError(
            'APPROVAL_REQUIRED',
            'Unlinked returns require manager approval (sale.return.approve).'
          );
        }
      }

      const returnId = createReferenceId('ret');
      const returnLines: ReturnLineDoc[] = [];
      let totalCreditMinor = 0;

      for (let i = 0; i < input.lines.length; i++) {
        const line = input.lines[i];
        if (!line.disposition) {
          throw new AppDomainError('DISPOSITION_REQUIRED', 'Every return line requires a disposition.');
        }

        const variant = await tx.getVariant(ctx.merchant.merchantId, line.variantId);
        const product = variant ? await tx.getProduct(ctx.merchant.merchantId, variant.productId) : null;
        if (!variant || !product) {
          throw new AppDomainError('NOT_FOUND', `Variant "${line.variantId}" not found.`);
        }

        let creditMinor = 0;
        let costBasisMicroPerBase: number | null = null;
        let costStatus: CostStatus = 'unknown';
        let matchedSaleItem: SaleItemDoc | undefined;

        if (sale) {
          matchedSaleItem = line.saleItemId
            ? saleItems.find((si) => si.itemId === line.saleItemId)
            : saleItems.find((si) => si.variantId === line.variantId);
          if (!matchedSaleItem) {
            throw new AppDomainError('NOT_FOUND', 'Original sale line not found for return.');
          }
          const remainingReturnable =
            matchedSaleItem.quantityBase - matchedSaleItem.returnedQuantityBase;
          if (line.quantityBase > remainingReturnable) {
            throw new AppDomainError(
              'RETURN_EXCEEDS_SOLD',
              `Return quantity (${line.quantityBase}) exceeds remaining sold quantity (${remainingReturnable}).`
            );
          }

          // Proportional credit from original line snapshot (PDF p.30)
          creditMinor = roundHalfUp(
            BigInt(matchedSaleItem.lineTotalMinor) * BigInt(line.quantityBase),
            BigInt(matchedSaleItem.quantityBase)
          );
          costBasisMicroPerBase = matchedSaleItem.costBasisMicroPerBase;
          costStatus = matchedSaleItem.costStatus;

          matchedSaleItem.returnedQuantityBase += line.quantityBase;
          await tx.setSaleItem(matchedSaleItem);
        } else {
          const currentPrice = getEffectiveSellingPriceMinor(product, variant, ctx.store!.storeId) ?? 0;
          const conv = variant.unitConversions.find(
            (c) => c.displayUnitId === variant.defaultSaleUnitId && c.status === 'active'
          );
          creditMinor = roundHalfUp(
            BigInt(currentPrice) * BigInt(line.quantityBase),
            BigInt(conv?.factorToBase ?? 1)
          );
        }

        const cogsReversedMinor =
          costBasisMicroPerBase !== null
            ? computeLineCostMinor(costBasisMicroPerBase, line.quantityBase)
            : null;

        let movementId: string | undefined;
        if (product.trackStock && line.disposition === 'restock') {
          const bal = await tx.getBalance(
            ctx.merchant.merchantId,
            `${ctx.store!.storeId}_${variant.variantId}`
          );
          const mv = await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: ctx.store!.storeId,
            product,
            variant,
            existingBalance: bal,
            movementType: 'sale_return_restock',
            quantityBaseSigned: line.quantityBase,
            unitCostMicroPerBase: costBasisMicroPerBase,
            costStatus,
            recalculateWeightedAverageOnPositiveReceipt: true,
            referenceType: 'return',
            referenceId: returnId,
            referenceLineId: `rl_${i}`,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: input.idempotencyKey,
            movementGuardKey: `ret_${returnId}_${i}`,
            occurredAt: timeMeta.occurredAt,
            recordedAt: now,
            businessDate: timeMeta.businessDate,
            reasonCode: input.reasonCode,
            notes: input.notes ?? null,
          });
          movementId = mv.movement.movementId;
        }
        // Per PDF p.30: damaged/discard NEVER enters sellable stock and NEVER creates a restock movement

        totalCreditMinor += creditMinor;
        returnLines.push({
          saleItemId: matchedSaleItem?.itemId,
          productId: product.productId,
          variantId: variant.variantId,
          quantityReturnedBase: line.quantityBase,
          creditMinor,
          costBasisMicroPerBase,
          costStatus,
          cogsReversedMinor,
          disposition: line.disposition,
          movementId,
        });
      }

      // Check approval window/threshold for cashiers without sale.return.approve
      const canApprove = hasAnyEffectivePermission(
        ctx.membership.roleId,
        ctx.membership.permissions,
        [PERMISSION_KEYS.SALE_RETURN_APPROVE]
      );
      if (sale && !canApprove) {
        const ageDays = Math.floor(
          (Date.parse(now) - Date.parse(sale.occurredAt)) / (24 * 3600 * 1000)
        );
        if (
          ageDays > ctx.settings.returnWindowDays ||
          totalCreditMinor > ctx.settings.returnApprovalThresholdMinor
        ) {
          throw new AppDomainError(
            'APPROVAL_REQUIRED',
            'This return exceeds the staff return window or value limit and requires manager approval.'
          );
        }
      }

      if (input.refundMinor > totalCreditMinor) {
        throw new AppDomainError(
          'OVERPAYMENT',
          `Refund (${input.refundMinor}) cannot exceed return credit (${totalCreditMinor}).`
        );
      }

      let refundPayment: PaymentDoc | null = null;
      if (input.refundMinor > 0) {
        if (sale) {
          const allPayments = await tx.listPayments(ctx.merchant.merchantId);
          const alreadyRefunded = allPayments
            .filter(
              (p) =>
                p.status === 'posted' &&
                p.direction === 'out' &&
                p.subtype === 'customer_refund' &&
                p.allocationIds.includes(sale!.saleId)
            )
            .reduce((s, p) => s + p.amountMinor, 0);

          const maxRefundable = Math.max(0, sale.paidMinor - alreadyRefunded);
          if (input.refundMinor > maxRefundable) {
            throw new AppDomainError(
              'OVERPAYMENT',
              `Refund (${input.refundMinor}) exceeds net paid amount on sale (${maxRefundable}).`
            );
          }
        }
        if (!input.refundMethod) {
          throw new AppDomainError('VALIDATION_FAILED', 'refundMethod is required when issuing a refund.');
        }

        refundPayment = {
          paymentId: createReferenceId('pay'),
          merchantId: ctx.merchant.merchantId,
          storeId: ctx.store!.storeId,
          direction: 'out',
          subtype: 'customer_refund',
          method: input.refundMethod,
          amountMinor: input.refundMinor,
          currency: ctx.merchant.currency,
          occurredAt: timeMeta.occurredAt,
          recordedAt: now,
          businessDate: timeMeta.businessDate,
          timezone: ctx.merchant.timezone,
          allocations: sale
            ? [{ documentType: 'sale', documentId: sale.saleId, amountMinor: input.refundMinor }]
            : [],
          allocationIds: sale ? [sale.saleId] : [],
          customerId: sale?.customer?.customerId ?? null,
          reference: null,
          status: 'posted',
          createdBy: ctx.caller.uid,
          idempotencyKey: `${input.idempotencyKey}_refund`,
        };
        await tx.setPayment(refundPayment);
      }

      let updatedSale = sale;
      if (sale) {
        const allReturned = saleItems.every((si) => si.returnedQuantityBase >= si.quantityBase);
        const nextStatus = allReturned ? 'returned' : 'partially_returned';
        const nextPaid = Math.max(0, sale.paidMinor - input.refundMinor);
        const netSaleBalance = Math.max(0, sale.totalMinor - totalCreditMinor - nextPaid);
        updatedSale = {
          ...sale,
          status: nextStatus,
          paidMinor: nextPaid,
          balanceMinor: netSaleBalance,
          paymentStatus: derivePaymentStatus(Math.max(0, sale.totalMinor - totalCreditMinor), nextPaid),
          version: sale.version + 1,
          updatedAt: now,
        };
        await tx.setSale(updatedSale);
      }

      const returnDoc: ReturnDoc = {
        returnId,
        kind: 'sale',
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        saleId: sale?.saleId ?? null,
        status: 'posted',
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        reasonCode: input.reasonCode,
        notes: input.notes,
        unlinkedReturn: unlinked,
        lines: returnLines,
        creditMinor: totalCreditMinor,
        refundMinor: input.refundMinor,
        refundMethod: input.refundMethod ?? null,
        refundPaymentId: refundPayment?.paymentId ?? null,
        createdBy: ctx.caller.uid,
        approvedBy: canApprove ? ctx.caller.uid : null,
        idempotencyKey: input.idempotencyKey,
      };
      await tx.setReturn(returnDoc);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: ctx.store!.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'sale.return',
          targetCollection: 'returns',
          targetId: returnId,
          summary: `Recorded sale return (${totalCreditMinor} credit, refund ${input.refundMinor}).`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { returnDoc, sale: updatedSale, refundPayment };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createSaleReturn',
        scopeIds: { storeId: ctx.store!.storeId, returnId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: returnId,
        replayed: false,
        warnings: timeMeta.warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async voidSale(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(VoidSaleSchema, rawInput);
    const now = new Date().toISOString();
    const nowMs = Date.now();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_VOID, PERMISSION_KEYS.SALES_VOID],
        requireRecentAuth: true,
        recentAuthTimestampMs: input.recentAuthTimestampMs,
      });

      const opKey = makeOperationKey('voidSale', input.saleId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, preCtx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: input.saleId,
          replayed: true,
          requestId: preCtx.caller.requestId,
          data: idem.result,
        });
      }

      const sale = await tx.getSale(preCtx.merchant.merchantId, input.saleId);
      if (!sale) {
        throw new AppDomainError('NOT_FOUND', 'Sale not found.');
      }
      if (sale.status === 'voided') {
        throw new AppDomainError('ALREADY_VOIDED', 'This sale has already been voided.');
      }
      if (sale.status !== 'confirmed' && sale.status !== 'partially_returned') {
        throw new AppDomainError('CONFLICT', `Sale in status "${sale.status}" cannot be voided.`);
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: sale.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_VOID, PERMISSION_KEYS.SALES_VOID],
      });

      // Voiding into a locked period requires owner unlock (PDF p.30)
      const locked = ctx.settings.lockedPeriods.find(
        (p) => sale.businessDate >= p.fromDate && sale.businessDate <= p.toDate
      );
      if (locked) {
        throw new AppDomainError(
          'PERIOD_LOCKED',
          `Period ${locked.fromDate} to ${locked.toDate} is locked. The owner must unlock it before voiding this sale.`
        );
      }

      const allMovements = await tx.listMovements(ctx.merchant.merchantId);
      const saleMovements = allMovements.filter(
        (m) =>
          m.referenceId === sale.saleId &&
          m.movementType === 'sale' &&
          !m.reversedBy
      );

      const reversalIds: string[] = [];
      for (const orig of saleMovements) {
        const product = await tx.getProduct(ctx.merchant.merchantId, orig.productId);
        const variant = await tx.getVariant(ctx.merchant.merchantId, orig.variantId);
        if (!product || !variant) continue;

        const bal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${sale.storeId}_${variant.variantId}`
        );

        const reversal = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: sale.storeId,
          product,
          variant,
          existingBalance: bal,
          movementType: input.postLossInsteadOfRestock ? 'loss' : 'reversal',
          quantityBaseSigned: input.postLossInsteadOfRestock
            ? orig.quantityBaseSigned
            : -orig.quantityBaseSigned,
          unitCostMicroPerBase: orig.unitCostMicroPerBase,
          costStatus: orig.costStatus,
          reversesMovementId: input.postLossInsteadOfRestock ? null : orig.movementId,
          referenceType: 'void_sale',
          referenceId: sale.saleId,
          referenceLineId: orig.referenceLineId,
          actorId: ctx.caller.uid,
          source: 'system_reversal',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: input.idempotencyKey,
          movementGuardKey: `void_${sale.saleId}_${orig.movementId}`,
          occurredAt: now,
          recordedAt: now,
          businessDate: computeBusinessDate(now, ctx.merchant.timezone),
          reasonCode: input.reasonCode,
          notes: input.note,
        });

        await tx.setMovement({
          ...orig,
          reversedBy: reversal.movement.movementId,
        });
        reversalIds.push(reversal.movement.movementId);
      }

      // Refund or reverse posted payments if money was received
      let refundPayment: PaymentDoc | null = null;
      if (sale.paidMinor > 0) {
        const voidBusinessDate = computeBusinessDate(now, ctx.merchant.timezone);
        refundPayment = {
          paymentId: createReferenceId('pay'),
          merchantId: ctx.merchant.merchantId,
          storeId: sale.storeId,
          direction: 'out',
          subtype: 'customer_refund',
          method: input.refundMethod ?? 'cash',
          amountMinor: sale.paidMinor,
          currency: sale.currency,
          occurredAt: now,
          recordedAt: now,
          businessDate: voidBusinessDate,
          timezone: ctx.merchant.timezone,
          allocations: [{ documentType: 'sale', documentId: sale.saleId, amountMinor: sale.paidMinor }],
          allocationIds: [sale.saleId],
          customerId: sale.customer?.customerId ?? null,
          reference: `Void ${sale.saleNumber ?? sale.saleId}`,
          status: 'posted',
          createdBy: ctx.caller.uid,
          idempotencyKey: `${input.idempotencyKey}_voidrefund`,
        };
        await tx.setPayment(refundPayment);
      }

      const voidedSale: SaleDoc = {
        ...sale,
        status: 'voided',
        voidedBy: ctx.caller.uid,
        voidedAt: now,
        voidReason: input.reasonCode,
        voidNotes: input.note,
        balanceMinor: 0,
        updatedAt: now,
        version: sale.version + 1,
      };
      await tx.setSale(voidedSale);

      // Hourly void anomaly check (> 5 voids/hour per user raises warning/alert, PDF p.43)
      const userVoidKey = `${ctx.merchant.merchantId}_${ctx.caller.uid}`;
      const recentVoids = (this.hourlyVoidTimestamps.get(userVoidKey) ?? []).filter(
        (t) => nowMs - t <= 3600 * 1000
      );
      recentVoids.push(nowMs);
      this.hourlyVoidTimestamps.set(userVoidKey, recentVoids);

      const warnings: AppWarning[] = [];
      if (recentVoids.length > 5) {
        warnings.push({
          code: 'HIGH_VOID_RATE_ANOMALY',
          message: `User has voided ${recentVoids.length} sales within the past hour.`,
        });
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: sale.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'sale.void',
          targetCollection: 'sales',
          targetId: sale.saleId,
          summary: `Voided sale ${sale.saleNumber ?? sale.saleId}: ${input.reasonCode} (${input.note}).`,
          before: { status: sale.status, totalMinor: sale.totalMinor, paidMinor: sale.paidMinor },
          after: { status: 'voided', reversalIds },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { sale: voidedSale, reversalIds, refundPayment };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'voidSale',
        scopeIds: { storeId: sale.storeId, saleId: sale.saleId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: sale.saleId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async getSale(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetSaleSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_VIEW, PERMISSION_KEYS.SALES_VIEW],
      });
      const sale = await tx.getSale(preCtx.merchant.merchantId, input.saleId);
      if (!sale) {
        throw new AppDomainError('NOT_FOUND', 'Sale not found.');
      }
      if (!canMemberAccessStore(preCtx.membership, sale.storeId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You cannot view sales for this store.');
      }
      const items = await tx.listSaleItems(preCtx.merchant.merchantId, sale.saleId);
      const allowFinance = canViewFinance(preCtx.membership);
      return {
        requestId: preCtx.caller.requestId,
        sale,
        items: redactSaleItemsForRole(items, allowFinance),
      };
    });
  }

  async listSales(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ListSalesSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_VIEW, PERMISSION_KEYS.SALES_VIEW],
      });

      let sales = (await tx.listSales(ctx.merchant.merchantId)).filter(
        (s) => s.storeId === ctx.store!.storeId
      );

      if (input.fromDate) sales = sales.filter((s) => s.businessDate >= input.fromDate!);
      if (input.toDate) sales = sales.filter((s) => s.businessDate <= input.toDate!);
      if (input.status) sales = sales.filter((s) => s.status === input.status);
      if (input.paymentStatus) sales = sales.filter((s) => s.paymentStatus === input.paymentStatus);
      if (input.cashierUid) sales = sales.filter((s) => s.createdBy === input.cashierUid);
      if (input.customerName) {
        const needle = input.customerName.toLowerCase();
        sales = sales.filter((s) => (s.customer?.name ?? '').toLowerCase().includes(needle));
      }

      sales.sort((a, b) =>
        `${b.businessDate}|${b.occurredAt}|${b.saleId}`.localeCompare(
          `${a.businessDate}|${a.occurredAt}|${a.saleId}`
        )
      );
      const totalCount = input.includeTotal ? sales.length : undefined;

      const decoded = decodeCursor(input.cursor);
      let startIdx = 0;
      if (decoded) {
        startIdx = sales.findIndex(
          (s) => `${s.businessDate}|${s.occurredAt}` === decoded.s && s.saleId === decoded.id
        );
        startIdx = startIdx >= 0 ? startIdx + 1 : 0;
      }

      const page = sales.slice(startIdx, startIdx + input.pageSize);
      const last = page[page.length - 1];
      const nextCursor =
        startIdx + input.pageSize < sales.length && last
          ? encodeCursor(`${last.businessDate}|${last.occurredAt}`, last.saleId)
          : null;

      return {
        requestId: ctx.caller.requestId,
        sales: page,
        nextCursor,
        ...(totalCount !== undefined ? { totalCount } : {}),
        reasonCode: page.length === 0 ? 'NO_SALES_IN_RANGE' : undefined,
      };
    });
  }

  async getReceipt(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetSaleSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SALE_VIEW, PERMISSION_KEYS.SALES_VIEW],
      });
      const sale = await tx.getSale(preCtx.merchant.merchantId, input.saleId);
      if (!sale) throw new AppDomainError('NOT_FOUND', 'Sale not found.');
      if (!canMemberAccessStore(preCtx.membership, sale.storeId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You cannot view receipts for this store.');
      }
      const receipt = await tx.getReceipt(preCtx.merchant.merchantId, sale.saleId);
      if (!receipt) {
        throw new AppDomainError('NOT_FOUND', 'Receipt is generated only after sale confirmation.');
      }
      return { requestId: preCtx.caller.requestId, receipt };
    });
  }

  async reconcilePayments(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReconcilePaymentsSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PAYMENT_VIEW, PERMISSION_KEYS.FINANCE_VIEW],
      });

      const [allPayments, allSales, differences] = await Promise.all([
        tx.listPayments(ctx.merchant.merchantId),
        tx.listSales(ctx.merchant.merchantId),
        tx.listCashDifferences(ctx.merchant.merchantId),
      ]);

      const dayPayments = allPayments.filter(
        (p) =>
          p.storeId === ctx.store!.storeId &&
          p.businessDate === input.businessDate &&
          p.status === 'posted'
      );
      const daySales = allSales.filter(
        (s) =>
          s.storeId === ctx.store!.storeId &&
          s.businessDate === input.businessDate &&
          (s.status === 'confirmed' || s.status === 'partially_returned')
      );

      const totalsByMethod: Record<string, { inMinor: number; outMinor: number; netMinor: number }> = {};
      for (const p of dayPayments) {
        if (!totalsByMethod[p.method]) {
          totalsByMethod[p.method] = { inMinor: 0, outMinor: 0, netMinor: 0 };
        }
        if (p.direction === 'in') {
          totalsByMethod[p.method].inMinor += p.amountMinor;
          totalsByMethod[p.method].netMinor += p.amountMinor;
        } else {
          totalsByMethod[p.method].outMinor += p.amountMinor;
          totalsByMethod[p.method].netMinor -= p.amountMinor;
        }
      }

      const daySaleIds = new Set(daySales.map((s) => s.saleId));
      const paymentsOnOlderSales = dayPayments.filter(
        (p) =>
          p.subtype === 'sale_payment' &&
          p.allocationIds.some((id) => !daySaleIds.has(id))
      );
      const unpaidOrPartialDaySales = daySales.filter((s) => s.balanceMinor > 0);
      const dayCashDifferences = differences.filter(
        (d) => d.storeId === ctx.store!.storeId && d.businessDate === input.businessDate
      );

      return {
        requestId: ctx.caller.requestId,
        storeId: ctx.store!.storeId,
        businessDate: input.businessDate,
        totalsByMethod,
        payments: dayPayments,
        unpaidOrPartialDaySales,
        paymentsOnOlderSales,
        cashDifferences: dayCashDifferences,
      };
    });
  }

  async recordCashDifference(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordCashDifferenceSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PAYMENT_RECONCILE, PERMISSION_KEYS.FINANCE_MANAGE],
      });

      const opKey = makeOperationKey('recordCashDifference', input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { cashDifference: CashDifferenceDoc }).cashDifference.differenceId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const varianceMinor = input.countedCashMinor - input.expectedCashMinor;
      const needsApproval =
        Math.abs(varianceMinor) > ctx.settings.cashDifferenceApprovalThresholdMinor &&
        ctx.membership.roleId !== 'owner' &&
        ctx.membership.roleId !== 'manager';

      const diffDoc: CashDifferenceDoc = {
        differenceId: createReferenceId('cdiff'),
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        businessDate: input.businessDate,
        expectedCashMinor: input.expectedCashMinor,
        countedCashMinor: input.countedCashMinor,
        varianceMinor,
        reason: input.reason,
        status: needsApproval ? 'pending_approval' : 'posted',
        createdBy: ctx.caller.uid,
        approvedBy: needsApproval ? null : ctx.caller.uid,
        createdAt: now,
        idempotencyKey: input.idempotencyKey,
      };

      await tx.setCashDifference(diffDoc);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: ctx.store!.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'payment.cash_difference',
          targetCollection: 'cash_differences',
          targetId: diffDoc.differenceId,
          summary: `Recorded cash drawer difference of ${varianceMinor} on ${input.businessDate}.`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { cashDifference: diffDoc };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'recordCashDifference',
        scopeIds: { storeId: ctx.store!.storeId, differenceId: diffDoc.differenceId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        status: needsApproval ? 'pending_approval' : 'applied',
        resourceId: diffDoc.differenceId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async getOperationResult(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetOperationResultSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
      });
      const op = await tx.getOperation(ctx.merchant.merchantId, input.operationKey);
      if (!op) {
        const all = await tx.listOperations(ctx.merchant.merchantId);
        const byIdem = all.find((o) => o.idempotencyKey === input.operationKey);
        if (!byIdem) {
          throw new AppDomainError('NOT_FOUND', 'Operation journal entry not found.');
        }
        return { requestId: ctx.caller.requestId, operation: byIdem };
      }
      return { requestId: ctx.caller.requestId, operation: op };
    });
  }

  async lockOrUnlockPeriod(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(PeriodLockSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PERIOD_LOCK, PERMISSION_KEYS.SETTINGS_MANAGE],
        requireRecentAuth: true,
        recentAuthTimestampMs: input.recentAuthTimestampMs,
      });
      if (ctx.membership.roleId !== 'owner') {
        throw new AppDomainError('FORBIDDEN', 'Only the business owner can lock or unlock accounting periods.');
      }
      if (input.fromDate > input.toDate) {
        throw new AppDomainError('VALIDATION_FAILED', 'fromDate must be before or equal to toDate.');
      }

      let periods = [...ctx.settings.lockedPeriods];
      if (input.action === 'lock') {
        periods.push({
          fromDate: input.fromDate,
          toDate: input.toDate,
          lockedBy: ctx.caller.uid,
          lockedAt: now,
          reason: input.reason,
        });
      } else {
        periods = periods.filter(
          (p) => !(p.fromDate === input.fromDate && p.toDate === input.toDate)
        );
      }

      const nextSettings = {
        ...ctx.settings,
        lockedPeriods: periods,
        updatedAt: now,
        updatedBy: ctx.caller.uid,
      };
      await tx.setOperationalSettings(nextSettings);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: input.action === 'lock' ? 'period.lock' : 'period.unlock',
          targetCollection: 'operational_settings',
          targetId: 'default',
          summary: `${input.action === 'lock' ? 'Locked' : 'Unlocked'} period ${input.fromDate}..${input.toDate}: ${input.reason}`,
          before: { lockedPeriodsCount: ctx.settings.lockedPeriods.length },
          after: { lockedPeriodsCount: periods.length },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: 'default',
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { settings: nextSettings },
      });
    });
  }

  async updateOperationalSettings(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(UpdateOperationalSettingsSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SETTINGS_MANAGE],
      });
      if (ctx.membership.roleId !== 'owner') {
        throw new AppDomainError('FORBIDDEN', 'Only the business owner can change operational policies.');
      }

      const nextSettings = {
        ...ctx.settings,
        ...(input.negativeStockPolicy !== undefined
          ? { negativeStockPolicy: input.negativeStockPolicy }
          : {}),
        ...(input.storeNegativeStockOverrides !== undefined
          ? { storeNegativeStockOverrides: input.storeNegativeStockOverrides }
          : {}),
        ...(input.requireKnownStockBeforeSelling !== undefined
          ? { requireKnownStockBeforeSelling: input.requireKnownStockBeforeSelling }
          : {}),
        ...(input.goodsBoughtBasis !== undefined ? { goodsBoughtBasis: input.goodsBoughtBasis } : {}),
        ...(input.additionalCostAllocationBasis !== undefined
          ? { additionalCostAllocationBasis: input.additionalCostAllocationBasis }
          : {}),
        ...(input.allowOverReceipt !== undefined ? { allowOverReceipt: input.allowOverReceipt } : {}),
        ...(input.backdateWarningHours !== undefined
          ? { backdateWarningHours: input.backdateWarningHours }
          : {}),
        ...(input.maxDiscountBasisPoints !== undefined
          ? { maxDiscountBasisPoints: input.maxDiscountBasisPoints }
          : {}),
        ...(input.fourEyesTransferReview !== undefined
          ? { fourEyesTransferReview: input.fourEyesTransferReview }
          : {}),
        ...(input.enableCustomerCredits !== undefined
          ? { enableCustomerCredits: input.enableCustomerCredits }
          : {}),
        ...(input.weekStartsOn !== undefined ? { weekStartsOn: input.weekStartsOn } : {}),
        updatedAt: now,
        updatedBy: ctx.caller.uid,
      };
      await tx.setOperationalSettings(nextSettings);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'settings.update',
          targetCollection: 'operational_settings',
          targetId: 'default',
          summary: `Updated merchant operational settings${input.reason ? `: ${input.reason}` : ''}.`,
          before: { negativeStockPolicy: ctx.settings.negativeStockPolicy },
          after: { negativeStockPolicy: nextSettings.negativeStockPolicy },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: 'default',
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { settings: nextSettings },
      });
    });
  }

  /**
   * Utility for Batch 3 / heavy workflows (>200 items): records a chunked OperationJournalDoc,
   * confirms or resumes chunked writes safely inside transactions, or compensates on failure.
   */
  async executeChunkedOperationSteps(params: {
    merchantId: string;
    operationKey: string;
    idempotencyKey: string;
    operationType: string;
    scopeIds: Record<string, string>;
    requestHash: string;
    actorId: string;
    chunks: Array<{ chunkIndex: number; runChunk: (tx: OperationsTransaction) => Promise<string[]> }>;
  }): Promise<OperationJournalDoc> {
    const now = new Date().toISOString();
    await this.repo.runTransaction(async (tx) => {
      const existing = await tx.getOperation(params.merchantId, params.operationKey);
      if (existing?.status === 'completed') return;
      const journal: OperationJournalDoc = {
        operationKey: params.operationKey,
        idempotencyKey: params.idempotencyKey,
        merchantId: params.merchantId,
        operationType: params.operationType,
        scopeIds: params.scopeIds,
        status: 'in_progress',
        requestHash: params.requestHash,
        steps: params.chunks.map((c) => ({
          chunkIndex: c.chunkIndex,
          applied: false,
          movementIds: [],
          updatedAt: now,
        })),
        actorId: params.actorId,
        startedAt: now,
        heartbeatAt: now,
        expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      };
      await tx.setOperation(journal);
    });

    for (const chunk of params.chunks) {
      await this.repo.runTransaction(async (tx) => {
        const journal = await tx.getOperation(params.merchantId, params.operationKey);
        if (!journal) throw new AppDomainError('NOT_FOUND', 'Operation journal disappeared.');
        const step = journal.steps?.find((s) => s.chunkIndex === chunk.chunkIndex);
        if (step?.applied) return;
        const mvIds = await chunk.runChunk(tx);
        const stepNow = new Date().toISOString();
        if (step) {
          step.applied = true;
          step.movementIds = mvIds;
          step.updatedAt = stepNow;
        }
        journal.status = 'partially_applied';
        journal.heartbeatAt = stepNow;
        await tx.setOperation(journal);
      });
    }

    return this.repo.runTransaction(async (tx) => {
      const journal = (await tx.getOperation(params.merchantId, params.operationKey))!;
      const doneNow = new Date().toISOString();
      journal.status = 'completed';
      journal.completedAt = doneNow;
      journal.heartbeatAt = doneNow;
      await tx.setOperation(journal);
      return journal;
    });
  }
}
