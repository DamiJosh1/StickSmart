// Strict .strict() Zod Validation Schemas for Batch 2 Server Operations
// Rejects unknown keys, client status/total injections, card PANs, and out-of-range values.

import { z } from 'zod';
import { MAX_SAFE_MONEY_MINOR, MAX_SAFE_QUANTITY_BASE, isLuhnValidCardSequence } from './money';
import { BLUEPRINT_LIMITS, CURRENCY_REGEX, ID_REGEX } from './validation';

const idSchema = z
  .string()
  .trim()
  .min(BLUEPRINT_LIMITS.ID_MIN)
  .max(BLUEPRINT_LIMITS.ID_MAX)
  .regex(ID_REGEX, 'Identifier contains unsupported characters.');

const optionalIdSchema = idSchema.nullable().optional();

const dateStrSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.');

const isoTimestampSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Must be a valid ISO timestamp.');

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(160)
  .regex(/^[a-zA-Z0-9_:\-]+$/, 'Invalid idempotencyKey format.');

const safeNonNegInt = z.number().int().min(0).max(MAX_SAFE_MONEY_MINOR);
const safePosInt = z.number().int().min(1).max(MAX_SAFE_MONEY_MINOR);
const safeSignedBaseInt = z
  .number()
  .int()
  .min(-MAX_SAFE_QUANTITY_BASE)
  .max(MAX_SAFE_QUANTITY_BASE)
  .refine((v) => v !== 0, 'Quantity change cannot be zero.');

const safeEnteredQty = z.number().finite().positive().max(MAX_SAFE_QUANTITY_BASE);

const safePlainText = (maxLen: number, minLen = 0) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, '').trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(minLen).max(maxLen));

const paymentReferenceSchema = safePlainText(120, 0).refine(
  (val) => !isLuhnValidCardSequence(val),
  'Card numbers must never be stored in reference fields.'
);

const currencySchema = z.string().trim().toUpperCase().regex(CURRENCY_REGEX);

export const UNIT_KINDS = ['count', 'weight', 'volume', 'length', 'other'] as const;
export const CONVERSION_ROLES = ['sale', 'purchase', 'both'] as const;
export const RECORD_SOURCES = [
  'user_interface',
  'voice_draft_confirmed',
  'import',
  'system',
  'offline_sync',
  'end_of_day_summary',
  'merchant_template_selection',
] as const;

// ---------------- Catalogue Schemas ----------------

export const CreateUnitSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    name: safePlainText(60, 1),
    symbol: safePlainText(16, 1),
    kind: z.enum(UNIT_KINDS),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const CreateCategorySchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    name: safePlainText(80, 1),
    parentId: optionalIdSchema,
    sortOrder: z.number().int().min(0).max(10000).optional(),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const CreateProductSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    name: safePlainText(120, 1),
    baseUnitId: idSchema,
    defaultSaleUnitId: optionalIdSchema,
    trackStock: z.boolean().default(true),
    categoryId: optionalIdSchema,
    description: safePlainText(1000, 0).optional(),
    imagePaths: z.array(safePlainText(300, 3)).max(5).optional(),
    sku: safePlainText(64, 1).optional(),
    barcode: safePlainText(128, 1).optional(),
    sellingPriceMinor: safeNonNegInt.nullable().optional(),
    purchaseCostMinor: safeNonNegInt.nullable().optional(),
    costSource: z.enum(['unknown', 'merchant_entered', 'estimated']).optional(),
    reorderThresholdBase: safeNonNegInt.nullable().optional(),
    storeScope: z.enum(['all_stores', 'selected_stores']).default('all_stores'),
    allowedStoreIds: z.array(idSchema).max(50).optional(),
    aliases: z.array(safePlainText(120, 1)).max(20).optional(),
    acknowledgeDuplicates: z.boolean().optional(),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const UpdateProductSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    productId: idSchema,
    expectedVersion: z.number().int().min(1),
    name: safePlainText(120, 1).optional(),
    categoryId: optionalIdSchema,
    description: safePlainText(1000, 0).optional(),
    imagePaths: z.array(safePlainText(300, 3)).max(5).optional(),
    sku: safePlainText(64, 1).nullable().optional(),
    barcode: safePlainText(128, 1).nullable().optional(),
    baseUnitId: idSchema.optional(),
    defaultSaleUnitId: idSchema.optional(),
    sellingPriceMinor: safeNonNegInt.nullable().optional(),
    purchaseCostMinor: safeNonNegInt.nullable().optional(),
    reorderThresholdBase: safeNonNegInt.nullable().optional(),
    storeScope: z.enum(['all_stores', 'selected_stores']).optional(),
    allowedStoreIds: z.array(idSchema).max(50).optional(),
    acknowledgeDuplicates: z.boolean().optional(),
  })
  .strict();

export const ArchiveOrRestoreProductSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    productId: idSchema,
    action: z.enum(['archive', 'restore', 'delete']),
    reason: safePlainText(240, 1).optional(),
    acknowledgeStock: z.boolean().optional(),
  })
  .strict();

export const MergeProductsSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    survivorProductId: idSchema,
    duplicateProductId: idSchema,
    recentAuthTimestampMs: z.number().int().positive(),
    reason: safePlainText(240, 3).optional(),
  })
  .strict();

export const ListProductsSchema = z
  .object({
    merchantId: idSchema,
    query: safePlainText(120, 0).optional(),
    categoryId: optionalIdSchema,
    status: z.enum(['draft', 'active', 'archived']).optional(),
    storeId: optionalIdSchema,
    includeArchived: z.boolean().optional(),
    pageSize: z.number().int().min(1).max(100).default(25),
    cursor: z.string().max(256).optional(),
    includeTotal: z.boolean().optional(),
  })
  .strict();

export const ConfigureUnitConversionSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    variantId: idSchema,
    displayUnitId: idSchema,
    factorToBase: z.number().int(),
    role: z.enum(CONVERSION_ROLES).default('both'),
    confirm: z.boolean().default(false),
    chainedFromUnitId: optionalIdSchema,
    crossKindApprovedNote: safePlainText(240, 3).optional(),
    explicitUnitPriceMinor: safeNonNegInt.optional(),
  })
  .strict();

export const CreateVariantSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    productId: idSchema,
    optionValues: z.record(safePlainText(40, 1), safePlainText(60, 1)),
    sku: safePlainText(64, 1).optional(),
    barcode: safePlainText(128, 1).optional(),
    sellingPriceMinor: safeNonNegInt.nullable().optional(),
    purchaseCostMinor: safeNonNegInt.nullable().optional(),
    reorderThresholdBase: safeNonNegInt.nullable().optional(),
    defaultSaleUnitId: idSchema.optional(),
    existingVariantMappings: z.record(idSchema, safePlainText(60, 1)).optional(),
  })
  .strict();

export const UpdateVariantSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    variantId: idSchema,
    expectedVersion: z.number().int().min(1),
    sku: safePlainText(64, 1).nullable().optional(),
    barcode: safePlainText(128, 1).nullable().optional(),
    sellingPriceMinor: safeNonNegInt.nullable().optional(),
    purchaseCostMinor: safeNonNegInt.nullable().optional(),
    reorderThresholdBase: safeNonNegInt.nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();

// ---------------- Inventory, Opening Stock, Counts, Adjustments, Transfers ----------------

export const RecordOpeningStockSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    variantId: idSchema,
    quantityEntered: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
    unitId: idSchema,
    confidence: z.enum(['verified', 'estimated']),
    method: z.enum(['manual_count', 'shelf_observation', 'ai_assisted_estimate']),
    unitCostMinor: safeNonNegInt.nullable().optional(),
    rangeMinEntered: z.number().finite().min(0).optional(),
    rangeMaxEntered: z.number().finite().min(0).optional(),
    occurredAt: isoTimestampSchema.optional(),
    notes: safePlainText(500, 0).optional(),
    evidencePhotoPath: safePlainText(300, 3).optional(),
    approveRestatement: z.boolean().optional(),
    aiSuggested: z.boolean().optional(),
    confirmAiEstimate: z.boolean().optional(),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const RecordOpeningStockBulkSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    lines: z
      .array(
        z
          .object({
            lineSubKey: idSchema,
            variantId: idSchema,
            quantityEntered: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
            unitId: idSchema,
            confidence: z.enum(['verified', 'estimated']),
            method: z.enum(['manual_count', 'shelf_observation', 'ai_assisted_estimate']),
            unitCostMinor: safeNonNegInt.nullable().optional(),
            occurredAt: isoTimestampSchema.optional(),
            notes: safePlainText(500, 0).optional(),
          })
          .strict()
      )
      .min(1)
      .max(200),
  })
  .strict();

export const RequestStockAdjustmentSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    reasonCode: z.enum([
      'damaged',
      'missing',
      'unexplained_loss',
      'theft',
      'expired',
      'count_difference',
      'manual_correction',
      'unit_configuration_error',
    ]),
    lines: z
      .array(
        z
          .object({
            productId: idSchema.optional(),
            variantId: idSchema,
            quantityBaseSigned: safeSignedBaseInt,
            unitEnteredId: idSchema.optional(),
          })
          .strict()
      )
      .min(1)
      .max(100),
    notes: safePlainText(500, 0).default(''),
    incidentReference: safePlainText(80, 1).optional(),
    evidencePaths: z.array(safePlainText(300, 3)).max(5).optional(),
    occurredAt: isoTimestampSchema.optional(),
  })
  .strict();

export const ApproveStockAdjustmentSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    adjustmentId: idSchema,
    decision: z.enum(['approve', 'reject']),
    comment: safePlainText(300, 0).optional(),
    recentAuthTimestampMs: z.number().int().positive().optional(),
  })
  .strict();

export const CreateStockCountSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    scope: z
      .object({
        type: z.enum(['all', 'categories', 'products']),
        categoryIds: z.array(idSchema).max(50).optional(),
        productIds: z.array(idSchema).max(300).optional(),
      })
      .strict(),
  })
  .strict();

export const RecordCountLineSchema = z
  .object({
    merchantId: idSchema,
    countId: idSchema,
    variantId: idSchema,
    countedEntered: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
    unitId: idSchema,
    countedAt: isoTimestampSchema.optional(),
    notes: safePlainText(300, 0).optional(),
  })
  .strict();

export const CompleteStockCountSchema = z
  .object({
    merchantId: idSchema,
    countId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    notes: safePlainText(500, 0).optional(),
  })
  .strict();

export const CreateTransferDraftSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    fromStoreId: idSchema,
    toStoreId: idSchema,
    lines: z
      .array(
        z
          .object({
            variantId: idSchema,
            quantity: safeEnteredQty,
            unitId: idSchema,
          })
          .strict()
      )
      .min(1)
      .max(200),
    notes: safePlainText(400, 0).optional(),
  })
  .strict();

export const DispatchTransferSchema = z
  .object({
    merchantId: idSchema,
    transferId: idSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const ReceiveTransferSchema = z
  .object({
    merchantId: idSchema,
    transferId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    lines: z
      .array(
        z
          .object({
            lineId: idSchema,
            quantityReceived: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
            unitId: idSchema,
          })
          .strict()
      )
      .min(1),
    closeWithDiscrepancy: z.boolean().optional(),
  })
  .strict();

export const ResolveTransferDiscrepancySchema = z
  .object({
    merchantId: idSchema,
    transferId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    resolutionType: z.enum(['in_transit_loss', 'return_to_source', 'later_arrival']),
    attributedStoreId: idSchema.optional(),
    notes: safePlainText(300, 2),
  })
  .strict();

export const CancelTransferSchema = z
  .object({
    merchantId: idSchema,
    transferId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    reason: safePlainText(240, 2),
  })
  .strict();

// ---------------- Sales, AI Drafts, Catch-Up, Returns, Payments ----------------

export const SaleDraftLineInputSchema = z
  .object({
    clientLineId: optionalIdSchema,
    productId: optionalIdSchema,
    variantId: optionalIdSchema,
    barcode: safePlainText(128, 1).optional(),
    quantity: safeEnteredQty,
    unitId: optionalIdSchema,
    unitPriceMinor: safeNonNegInt.optional(),
    overrideReasonCode: safePlainText(64, 1).optional(),
    discountMinor: safeNonNegInt.default(0),
    confirmDerivedPrice: z.boolean().optional(),
  })
  .strict();

export const CreateOrUpdateSaleDraftSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    saleId: optionalIdSchema,
    idempotencyKey: idempotencyKeySchema,
    lines: z.array(SaleDraftLineInputSchema).max(200),
    customer: z
      .object({
        customerId: optionalIdSchema,
        name: safePlainText(120, 1).optional(),
        phone: safePlainText(32, 0).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    occurredAt: isoTimestampSchema.optional(),
    clientCreatedAt: isoTimestampSchema.optional(),
    notes: safePlainText(500, 0).optional(),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const ConfirmSaleSchema = z
  .object({
    merchantId: idSchema,
    saleId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    negativeApprovalToken: z
      .object({
        approvedBy: idSchema,
        approvedAt: isoTimestampSchema,
        reason: safePlainText(200, 2).optional(),
      })
      .strict()
      .optional(),
    acknowledgeBackdatedUnavailableProduct: z.boolean().optional(),
    initialPayment: z
      .object({
        method: safePlainText(64, 1),
        amountMinor: safePosInt,
        reference: paymentReferenceSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const QuickSaleSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    clientSaleId: optionalIdSchema,
    lines: z.array(SaleDraftLineInputSchema).min(1).max(200),
    paymentMethod: safePlainText(64, 1).optional(),
    paidMinor: safeNonNegInt.optional(),
    isCreditSale: z.boolean().optional(),
    reference: paymentReferenceSchema.optional(),
    customer: z
      .object({
        customerId: optionalIdSchema,
        name: safePlainText(120, 1).optional(),
        phone: safePlainText(32, 0).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    occurredAt: isoTimestampSchema.optional(),
    clientCreatedAt: isoTimestampSchema.optional(),
    notes: safePlainText(500, 0).optional(),
    negativeApprovalToken: ConfirmSaleSchema.shape.negativeApprovalToken,
    acknowledgeBackdatedUnavailableProduct: z.boolean().optional(),
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const ParseSaleTextSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    text: safePlainText(2000, 1),
    sourceType: z.enum(['voice', 'text']).default('text'),
  })
  .strict();

export const EndOfDayCatchUpSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    businessDate: dateStrSchema,
    mode: z.enum(['preview', 'confirm']).default('confirm'),
    grouping: z.enum(['per_payment_method', 'per_line_group']).default('per_payment_method'),
    lines: z
      .array(
        z
          .object({
            variantId: idSchema,
            quantity: safeEnteredQty,
            unitId: idSchema,
            unitPriceMinor: safeNonNegInt.optional(),
            paymentMethod: safePlainText(64, 1).default('cash'),
          })
          .strict()
      )
      .default([]),
    unallocatedCashTotalMinor: safeNonNegInt.optional(),
    unallocatedPaymentMethod: safePlainText(64, 1).optional(),
    notes: safePlainText(400, 0).optional(),
  })
  .strict();

export const AllocateUnallocatedIncomeSchema = z
  .object({
    merchantId: idSchema,
    recordId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    lines: z.array(SaleDraftLineInputSchema).min(1).max(200),
    notes: safePlainText(300, 0).optional(),
  })
  .strict();

export const RecordPaymentSchema = z
  .object({
    merchantId: idSchema,
    storeId: optionalIdSchema,
    idempotencyKey: idempotencyKeySchema,
    documentType: z.enum(['sale', 'purchase']),
    documentId: idSchema.optional(),
    supplierId: idSchema.optional(),
    allocations: z
      .array(
        z
          .object({
            documentType: z.enum(['sale', 'purchase']),
            documentId: idSchema,
            amountMinor: safePosInt,
          })
          .strict()
      )
      .optional(),
    amountMinor: safePosInt,
    method: safePlainText(64, 1),
    occurredAt: isoTimestampSchema.optional(),
    reference: paymentReferenceSchema.optional(),
  })
  .strict();

export const CreateSaleReturnSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    saleId: idSchema.nullable().optional(),
    storeId: idSchema,
    lines: z
      .array(
        z
          .object({
            saleItemId: idSchema.optional(),
            variantId: idSchema,
            quantityBase: z.number().int().min(1).max(MAX_SAFE_QUANTITY_BASE),
            disposition: z.enum(['restock', 'damaged', 'return_to_supplier', 'discard']),
          })
          .strict()
      )
      .min(1)
      .max(200),
    reasonCode: z.enum(['customer_changed_mind', 'wrong_item', 'defective', 'overcharged', 'other']),
    notes: safePlainText(500, 0).optional(),
    refundMinor: safeNonNegInt.default(0),
    refundMethod: safePlainText(64, 1).nullable().optional(),
    occurredAt: isoTimestampSchema.optional(),
    restateOriginalPeriod: z.boolean().optional(),
  })
  .strict();

export const VoidSaleSchema = z
  .object({
    merchantId: idSchema,
    saleId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    reasonCode: safePlainText(64, 2),
    note: safePlainText(400, 2),
    refundMethod: safePlainText(64, 1).optional(),
    postLossInsteadOfRestock: z.boolean().optional(),
    recentAuthTimestampMs: z.number().int().positive().optional(),
  })
  .strict();

export const RecordCashDifferenceSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    businessDate: dateStrSchema,
    expectedCashMinor: safeNonNegInt,
    countedCashMinor: safeNonNegInt,
    reason: safePlainText(300, 2),
  })
  .strict();

// ---------------- Purchasing, Suppliers, Expenses ----------------

export const CreateSupplierSchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    name: safePlainText(120, 1),
    contactPerson: safePlainText(100, 0).optional(),
    phone: safePlainText(32, 0).optional(),
    email: z.string().trim().email().max(254).optional(),
    address: safePlainText(240, 0).optional(),
    businessDetails: z
      .object({
        registeredName: safePlainText(120, 0).optional(),
        taxId: safePlainText(64, 0).optional(),
        website: safePlainText(200, 0).optional(),
      })
      .strict()
      .optional(),
    paymentTerms: z
      .object({
        daysUntilDue: z.number().int().min(0).max(365).optional(),
        preferredMethod: safePlainText(64, 0).optional(),
      })
      .strict()
      .optional(),
    notes: safePlainText(2000, 0).optional(),
  })
  .strict();

export const CreateOrUpdatePurchaseSchema = z
  .object({
    merchantId: idSchema,
    purchaseId: optionalIdSchema,
    storeId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    expectedVersion: z.number().int().min(1).optional(),
    status: z.enum(['draft', 'ordered']).default('ordered'),
    supplierId: optionalIdSchema,
    supplierName: safePlainText(120, 1).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: idSchema,
            quantity: safeEnteredQty,
            unitId: idSchema,
            unitCostMinor: safeNonNegInt,
            isFreeOfCharge: z.boolean().optional(),
            lineDiscountMinor: safeNonNegInt.default(0),
          })
          .strict()
      )
      .min(1)
      .max(300),
    discountMinor: safeNonNegInt.default(0),
    additionalCosts: z
      .array(
        z
          .object({
            label: safePlainText(60, 1),
            amountMinor: safeNonNegInt,
          })
          .strict()
      )
      .max(20)
      .default([]),
    invoiceNumber: safePlainText(80, 1).optional(),
    invoiceDate: dateStrSchema.optional(),
    dueDate: dateStrSchema.optional(),
    invoiceAttachmentPaths: z.array(safePlainText(300, 3)).max(10).optional(),
    acknowledgeDuplicateInvoice: z.boolean().optional(),
    occurredAt: isoTimestampSchema.optional(),
    notes: safePlainText(500, 0).optional(),
  })
  .strict();

export const ReceiveGoodsSchema = z
  .object({
    merchantId: idSchema,
    storeId: idSchema,
    purchaseId: optionalIdSchema,
    clientReceiptId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    supplierId: optionalIdSchema,
    receivedAt: isoTimestampSchema.optional(),
    deliveryNoteNumber: safePlainText(80, 0).optional(),
    lines: z
      .array(
        z
          .object({
            purchaseItemId: optionalIdSchema,
            variantId: idSchema,
            quantityReceived: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE),
            quantityRejected: z.number().finite().min(0).max(MAX_SAFE_QUANTITY_BASE).default(0),
            rejectionReason: safePlainText(200, 1).optional(),
            unitId: idSchema,
            unitCostMinor: safeNonNegInt.optional(),
            isFreeOfCharge: z.boolean().optional(),
          })
          .strict()
      )
      .min(1)
      .max(300),
    notes: safePlainText(500, 0).optional(),
    evidencePhotoPaths: z.array(safePlainText(300, 3)).max(10).optional(),
  })
  .strict();

export const ClosePurchaseShortSchema = z
  .object({
    merchantId: idSchema,
    purchaseId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    reason: safePlainText(240, 2),
  })
  .strict();

export const CreatePurchaseReturnSchema = z
  .object({
    merchantId: idSchema,
    purchaseId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    lines: z
      .array(
        z
          .object({
            purchaseItemId: idSchema,
            quantityBase: z.number().int().min(1).max(MAX_SAFE_QUANTITY_BASE),
          })
          .strict()
      )
      .min(1)
      .max(200),
    reason: safePlainText(240, 2),
    settlement: z.enum(['credit', 'cash']),
    refundMethod: safePlainText(64, 1).optional(),
    approveNegativeBalance: z.boolean().optional(),
    occurredAt: isoTimestampSchema.optional(),
  })
  .strict();

export const CreateExpenseCategorySchema = z
  .object({
    merchantId: idSchema,
    idempotencyKey: idempotencyKeySchema,
    categoryId: optionalIdSchema,
    action: z.enum(['create', 'rename', 'archive']).default('create'),
    name: safePlainText(80, 1).optional(),
    kind: z.enum(['operating', 'owner_withdrawal', 'other']).default('operating'),
    parentId: optionalIdSchema,
    source: z.enum(RECORD_SOURCES).optional(),
  })
  .strict();

export const CreateExpenseSchema = z
  .object({
    merchantId: idSchema,
    storeId: optionalIdSchema,
    idempotencyKey: idempotencyKeySchema,
    categoryId: idSchema,
    amountMinor: safePosInt,
    currency: currencySchema.optional(),
    occurredAt: isoTimestampSchema.optional(),
    paymentMethod: safePlainText(64, 1),
    description: safePlainText(500, 1),
    receiptPaths: z.array(safePlainText(300, 3)).max(10).optional(),
    correctsExpenseId: optionalIdSchema,
    recurrence: z
      .object({
        frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
        interval: z.number().int().min(1).max(365),
        nextDueDate: dateStrSchema,
        endDate: dateStrSchema.nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

export const UpdateExpenseSchema = z
  .object({
    merchantId: idSchema,
    expenseId: idSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
    expectedVersion: z.number().int().min(1),
    categoryId: idSchema.optional(),
    amountMinor: safePosInt.optional(),
    occurredAt: isoTimestampSchema.optional(),
    paymentMethod: safePlainText(64, 1).optional(),
    description: safePlainText(500, 1).optional(),
    receiptPaths: z.array(safePlainText(300, 3)).max(10).optional(),
  })
  .strict();

// ---------------- Calculator & Reports ----------------

export const GetBusinessSummarySchema = z
  .object({
    merchantId: idSchema,
    storeIds: z.union([z.literal('all_permitted'), z.array(idSchema).min(1).max(50)]).default('all_permitted'),
    range: z.enum(['today', 'yesterday', 'current_week', 'current_month', 'custom']).default('today'),
    fromDate: dateStrSchema.optional(),
    toDate: dateStrSchema.optional(),
    goodsBoughtBasis: z.enum(['received', 'invoiced']).optional(),
  })
  .strict();

export const GetFinancialReportSchema = z
  .object({
    merchantId: idSchema,
    reportType: z.enum([
      'sales_summary',
      'product_performance',
      'stock_movement_history',
      'low_stock',
      'purchase_report',
      'expense_report',
      'gross_profit',
      'net_operating_result',
      'outstanding_payments',
      'stock_discrepancies',
    ]),
    storeIds: z.union([z.literal('all_permitted'), z.array(idSchema).min(1).max(50)]).default('all_permitted'),
    fromDate: dateStrSchema.optional(),
    toDate: dateStrSchema.optional(),
    categoryId: optionalIdSchema,
    variantId: optionalIdSchema,
    supplierId: optionalIdSchema,
    paymentStatus: z.enum(['unpaid', 'partial', 'paid']).optional(),
    movementType: safePlainText(40, 1).optional(),
    paymentMethod: safePlainText(64, 1).optional(),
    reasonCode: safePlainText(64, 1).optional(),
    pageSize: z.number().int().min(1).max(200).default(50),
    cursor: z.string().max(256).optional(),
    includeTotal: z.boolean().optional(),
  })
  .strict();
