// Batch 2 Business Operations, Inventory, Sales & Financial Management Contracts

export type RecordSource =
  | 'user_interface'
  | 'voice_draft_confirmed'
  | 'import'
  | 'system'
  | 'offline_sync'
  | 'end_of_day_summary'
  | 'system_reversal'
  | 'merchant_template_selection';

export type CostSource = 'unknown' | 'merchant_entered' | 'from_receipt' | 'estimated';
export type CostStatus = 'known' | 'estimated' | 'unknown';
export type ConfidenceLevel = 'unknown' | 'estimated' | 'verified';
export type StockBalanceState = 'unknown' | 'estimated' | 'verified' | 'mixed' | 'negative';
export type VerificationMethod =
  | 'manual_count'
  | 'shelf_observation'
  | 'ai_assisted_estimate'
  | 'supplier_delivery_check'
  | 'physical_count';

export type UnitKind = 'count' | 'weight' | 'volume' | 'length' | 'other';
export type ConversionRole = 'sale' | 'purchase' | 'both';

export interface UnitDoc {
  unitId: string;
  merchantId: string;
  name: string;
  normalizedName: string;
  symbol: string;
  kind: UnitKind;
  status: 'active' | 'archived';
  source: RecordSource;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CategoryDoc {
  categoryId: string;
  merchantId: string;
  name: string;
  normalizedName: string;
  parentId?: string | null;
  sortOrder: number;
  status: 'active' | 'archived';
  source: RecordSource;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface UnitConversionEntry {
  displayUnitId: string;
  displayUnitName: string;
  displayUnitKind: UnitKind;
  factorToBase: number;
  confirmedBy?: string;
  confirmedAt?: string;
  role: ConversionRole;
  status: 'active' | 'archived';
  crossKindApprovedNote?: string;
}

export interface ProductOptionGroup {
  name: string;
  values: string[];
}

export interface ProductDoc {
  productId: string;
  merchantId: string;
  name: string;
  normalizedName: string;
  categoryId?: string | null;
  categoryNameSnapshot?: string | null;
  description?: string;
  imagePaths: string[];
  sku?: string | null;
  barcode?: string | null;
  baseUnitId: string;
  baseUnitName: string;
  defaultSaleUnitId: string;
  sellingPriceMinor: number | null;
  purchaseCostMinor: number | null;
  costSource: CostSource;
  reorderThresholdBase?: number | null;
  status: 'draft' | 'active' | 'archived';
  trackStock: boolean;
  storeScope: 'all_stores' | 'selected_stores';
  allowedStoreIds: string[];
  optionGroups: ProductOptionGroup[];
  searchTokens: string[];
  hasAnyMovement?: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  archiveReason?: string | null;
  source: RecordSource;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRevisionDoc {
  revisionId: string;
  merchantId: string;
  productId: string;
  version: number;
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  actorId: string;
  source: 'user' | 'import' | 'system';
  recordedAt: string;
}

export interface ProductVariantStoreOverride {
  sellingPriceMinor?: number | null;
  reorderThresholdBase?: number | null;
}

export interface ProductVariantDoc {
  variantId: string;
  merchantId: string;
  productId: string;
  optionValues: Record<string, string>;
  label: string;
  sku?: string | null;
  barcode?: string | null;
  baseUnitId: string;
  defaultSaleUnitId: string;
  sellingPriceMinor: number | null;
  purchaseCostMinor: number | null;
  unitPrices?: Record<string, number>;
  reorderThresholdBase?: number | null;
  unitConversions: UnitConversionEntry[];
  storeOverrides?: Record<string, ProductVariantStoreOverride>;
  isDefault: boolean;
  status: 'active' | 'archived';
  source: RecordSource;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductAliasDoc {
  aliasId: string;
  merchantId: string;
  productId: string;
  variantId?: string | null;
  alias: string;
  normalizedAlias: string;
  status: 'active' | 'archived';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CodeIndexEntry {
  codeKey: string;
  merchantId: string;
  productId: string;
  variantId: string;
  rawCode: string;
  updatedAt: string;
}

export type MovementType =
  | 'opening'
  | 'receipt'
  | 'sale'
  | 'sale_return_restock'
  | 'purchase_return'
  | 'damage'
  | 'loss'
  | 'theft'
  | 'expiry'
  | 'count_adjustment'
  | 'manual_correction'
  | 'transfer_out'
  | 'transfer_in'
  | 'transfer_cancel'
  | 'reversal'
  | 'cost_revaluation'
  | 'opening_snapshot';

export interface InventoryMovementDoc {
  movementId: string;
  merchantId: string;
  storeId: string;
  productId: string;
  variantId: string;
  movementType: MovementType;
  quantityBaseSigned: number;
  unitCostMicroPerBase: number | null;
  costStatus: CostStatus;
  valueMinor: number | null;
  referenceType: string;
  referenceId: string;
  referenceLineId: string | null;
  reversesMovementId: string | null;
  reversedBy?: string | null;
  actorId: string;
  source: RecordSource;
  clientOperationId: string;
  idempotencyKey: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  confidenceLevel?: ConfidenceLevel;
  method?: VerificationMethod;
  reasonCode: string | null;
  notes: string | null;
  evidencePhotoPath?: string | null;
  aiSuggested?: boolean;
  rangeMinBase?: number;
  rangeMaxBase?: number;
  sequence: number;
}

export interface StockBalanceDoc {
  balanceId: string; // `${storeId}_${variantId}`
  merchantId: string;
  storeId: string;
  productId: string;
  variantId: string;
  quantityBase: number | null;
  state: StockBalanceState;
  lastVerifiedAt: string | null;
  lastVerifiedBy: string | null;
  lastVerificationMethod: VerificationMethod | null;
  avgCostMicroPerBase: number | null;
  costStatus: CostStatus;
  valueMinor: number | null;
  reorderThresholdBase: number | null;
  belowThreshold: boolean;
  requiresReview: boolean;
  lastSequence: number;
  lastMovementId: string | null;
  updatedAt: string;
}

export interface MovementKeyGuardDoc {
  keyId: string;
  merchantId: string;
  movementId: string;
  createdAt: string;
}

export interface StockCountDoc {
  countId: string;
  merchantId: string;
  storeId: string;
  scope: {
    type: 'all' | 'categories' | 'products';
    categoryIds?: string[];
    productIds?: string[];
  };
  status: 'open' | 'processing' | 'completed' | 'cancelled';
  startedBy: string;
  startedAt: string;
  completedBy?: string | null;
  completedAt?: string | null;
  adjustmentId?: string | null;
  version: number;
}

export interface StockCountLineDoc {
  lineId: string;
  countId: string;
  merchantId: string;
  storeId: string;
  productId: string;
  variantId: string;
  expectedBase: number | null;
  expectedAt: string;
  countedEntered?: number;
  unitEnteredId?: string;
  conversionFactorSnapshot?: number;
  countedBase?: number;
  countedAt?: string;
  countedBy?: string;
  differenceBase?: number;
  status: 'pending' | 'counted' | 'applied';
  notes?: string;
}

export type AdjustmentReasonCode =
  | 'damaged'
  | 'missing'
  | 'unexplained_loss'
  | 'theft'
  | 'expired'
  | 'count_difference'
  | 'manual_correction'
  | 'unit_configuration_error';

export interface StockAdjustmentLine {
  productId: string;
  variantId: string;
  quantityBaseSigned: number;
  unitEnteredId?: string;
  currentBalanceSeen: number | null;
  valueMinor: number | null;
  costStatus?: CostStatus;
}

export interface StockAdjustmentDoc {
  adjustmentId: string;
  merchantId: string;
  storeId: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'applied';
  reasonCode: AdjustmentReasonCode;
  lines: StockAdjustmentLine[];
  notes: string;
  incidentReference?: string;
  evidencePaths: string[];
  requestedBy: string;
  requestedAt: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  rejectedBy?: string | null;
  rejectedReason?: string | null;
  appliedAt?: string | null;
  idempotencyKey: string;
  movementIds: string[];
  version: number;
}

export type SaleStatus =
  | 'draft'
  | 'draft_ai'
  | 'processing'
  | 'confirmed'
  | 'partially_returned'
  | 'returned'
  | 'voided'
  | 'cancelled'
  | 'abandoned';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface SaleCustomerRef {
  customerId?: string;
  name?: string;
  phone?: string;
}

export interface SaleDoc {
  saleId: string;
  saleNumber?: string;
  merchantId: string;
  storeId: string;
  status: SaleStatus;
  saleType?: 'standard' | 'quick' | 'catch_up' | 'exchange';
  exchangeId?: string;
  occurredAt: string;
  recordedAt?: string;
  clientCreatedAt?: string;
  businessDate: string;
  timezone: string;
  currency: string;
  subtotalMinor: number;
  discountTotalMinor: number;
  discountBasisPoints?: number;
  taxTotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  paymentStatus: PaymentStatus;
  customer?: SaleCustomerRef | null;
  itemCount: number;
  backdated?: boolean;
  individualTransactionsNotRecorded?: boolean;
  source: RecordSource;
  sourceType?: 'voice' | 'text' | 'ui';
  sourceText?: string | null;
  parserMeta?: {
    model: string;
    parserVersion: string;
    parsedAt: string;
  } | null;
  aiDraftLines?: ParsedSaleDraftLine[];
  needsClarification?: ClarificationItem[];
  createdBy: string;
  confirmedBy?: string;
  confirmedAt?: string;
  voidedBy?: string;
  voidedAt?: string;
  voidReason?: string;
  voidNotes?: string;
  notes?: string;
  idempotencyKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaleItemDoc {
  itemId: string;
  merchantId: string;
  saleId: string;
  storeId: string;
  businessDate: string;
  productId: string;
  variantId: string;
  nameSnapshot: string;
  variantLabelSnapshot: string;
  skuSnapshot?: string | null;
  barcodeSnapshot?: string | null;
  categorySnapshot?: string | null;
  quantityEntered: number;
  unitEnteredId: string;
  unitSnapshot: string;
  conversionFactorSnapshot: number;
  quantityBase: number;
  unitPriceMinor: number;
  derivedPrice?: boolean;
  priceOverride: boolean;
  originalUnitPriceMinor?: number | null;
  reasonCode?: string | null;
  discountMinor: number;
  lineTotalMinor: number;
  currency: string;
  costBasisMicroPerBase: number | null;
  cogsMinor: number | null;
  costStatus: CostStatus;
  costApproximateReason?: string | null;
  returnedQuantityBase: number;
  productVersionAtSale?: number;
}

export interface SaleReceiptDoc {
  receiptId: string;
  merchantId: string;
  storeId: string;
  saleId: string;
  saleNumber: string;
  businessNameSnapshot: string;
  storeNameSnapshot: string;
  occurredAt: string;
  businessDate: string;
  lines: Array<{
    itemId: string;
    nameSnapshot: string;
    variantLabelSnapshot: string;
    quantityEntered: number;
    unitSnapshot: string;
    unitPriceMinor: number;
    discountMinor: number;
    lineTotalMinor: number;
  }>;
  subtotalMinor: number;
  discountTotalMinor: number;
  taxTotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  currency: string;
  createdAt: string;
}

export interface ParsedSaleDraftLine {
  lineIndex: number;
  rawPhrase: string;
  status: 'resolved' | 'ambiguous' | 'unresolved';
  productId?: string;
  variantId?: string;
  nameSnapshot?: string;
  variantLabelSnapshot?: string;
  quantityEntered?: number | null;
  unitEnteredId?: string | null;
  unitPriceMinor?: number | null;
  confidence: number;
  reason?: string;
  candidates?: Array<{
    productId: string;
    variantId: string;
    name: string;
    variantLabel: string;
    unitName: string;
    sellingPriceMinor: number | null;
  }>;
}

export interface ClarificationItem {
  lineIndex: number;
  reason: string;
  candidates: NonNullable<ParsedSaleDraftLine['candidates']>;
}

export type ReturnDisposition = 'restock' | 'damaged' | 'return_to_supplier' | 'discard';

export interface ReturnLineDoc {
  saleItemId?: string;
  purchaseItemId?: string;
  productId: string;
  variantId: string;
  quantityReturnedBase: number;
  creditMinor: number;
  costBasisMicroPerBase: number | null;
  costStatus: CostStatus;
  cogsReversedMinor: number | null;
  disposition: ReturnDisposition;
  movementId?: string;
}

export interface ReturnDoc {
  returnId: string;
  kind: 'sale' | 'purchase';
  merchantId: string;
  storeId: string;
  saleId?: string | null;
  purchaseId?: string | null;
  exchangeSaleId?: string | null;
  status: 'posted' | 'reversed';
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  reasonCode: 'customer_changed_mind' | 'wrong_item' | 'defective' | 'overcharged' | 'other';
  notes?: string;
  unlinkedReturn?: boolean;
  lines: ReturnLineDoc[];
  creditMinor: number;
  refundMinor: number;
  refundMethod?: string | null;
  refundPaymentId?: string | null;
  settlement?: 'credit' | 'cash' | 'none';
  supplierCreditNoteId?: string | null;
  createdBy: string;
  approvedBy?: string | null;
  idempotencyKey: string;
}

export interface PaymentAllocation {
  documentType: 'sale' | 'purchase';
  documentId: string;
  amountMinor: number;
}

export interface PaymentDoc {
  paymentId: string;
  merchantId: string;
  storeId?: string | null;
  direction: 'in' | 'out';
  subtype: 'sale_payment' | 'customer_refund' | 'supplier_payment' | 'supplier_refund' | 'expense_payment';
  method: string;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  allocations: PaymentAllocation[];
  allocationIds: string[];
  supplierId?: string | null;
  customerId?: string | null;
  reference?: string | null;
  status: 'posted' | 'reversed';
  reversedBy?: string | null;
  reversesPaymentId?: string | null;
  createdBy: string;
  idempotencyKey: string;
}

export interface UnallocatedIncomeDoc {
  recordId: string;
  type: 'unallocated_sales_total';
  merchantId: string;
  storeId: string;
  amountMinor: number;
  currency: string;
  method: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  status: 'posted' | 'allocated' | 'reversed';
  allocatedToSaleId?: string | null;
  notes?: string;
  createdBy: string;
  idempotencyKey: string;
}

export interface CashDifferenceDoc {
  differenceId: string;
  merchantId: string;
  storeId: string;
  businessDate: string;
  expectedCashMinor: number;
  countedCashMinor: number;
  varianceMinor: number;
  reason: string;
  status: 'posted' | 'pending_approval' | 'approved';
  createdBy: string;
  approvedBy?: string | null;
  createdAt: string;
  idempotencyKey: string;
}

export interface SupplierDoc {
  supplierId: string;
  merchantId: string;
  name: string;
  normalizedName: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  businessDetails?: {
    registeredName?: string;
    taxId?: string;
    website?: string;
  };
  paymentTerms?: {
    daysUntilDue?: number;
    preferredMethod?: string;
  };
  notes?: string;
  status: 'active' | 'archived';
  balanceMinor: number;
  unallocatedCreditMinor: number;
  purchaseCount: number;
  lastPurchaseAt?: string | null;
  archivedAt?: string | null;
  archivedBy?: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseAdditionalCost {
  label: string;
  amountMinor: number;
}

export interface PurchaseDoc {
  purchaseId: string;
  purchaseNumber: string;
  merchantId: string;
  storeId: string;
  supplierId?: string | null;
  supplierName: string;
  status: 'draft' | 'ordered' | 'partially_received' | 'received' | 'cancelled' | 'closed';
  receivedStatus: 'unreceived' | 'partial' | 'received' | 'closed_short';
  paymentStatus: PaymentStatus;
  orderedAt: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  additionalCosts: PurchaseAdditionalCost[];
  additionalCostsMinor: number;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  dueDate?: string | null;
  invoiceAttachmentPaths?: string[];
  notes?: string;
  closedShortBy?: string | null;
  closedShortAt?: string | null;
  closedShortReason?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  createdBy: string;
  idempotencyKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItemDoc {
  itemId: string;
  merchantId: string;
  purchaseId: string;
  storeId: string;
  productId: string;
  variantId: string;
  nameSnapshot: string;
  variantLabelSnapshot: string;
  quantityOrdered: number;
  unitOrderedId: string;
  unitSnapshot: string;
  conversionFactorSnapshot: number;
  quantityOrderedBase: number;
  unitCostMinor: number;
  isFreeOfCharge: boolean;
  lineDiscountMinor: number;
  lineTotalMinor: number;
  allocatedAdditionalCostMinor: number;
  effectiveCostMicroPerBase: number;
  quantityReceivedBase: number;
  quantityReturnedBase: number;
  receivedStatus: 'unreceived' | 'partial' | 'received' | 'closed_short';
  occurredAt: string;
}

export interface GoodsReceiptLineDoc {
  receiptLineId: string;
  purchaseItemId?: string | null;
  productId: string;
  variantId: string;
  quantityReceivedEntered: number;
  unitId: string;
  conversionFactorSnapshot: number;
  quantityReceivedBase: number;
  quantityRejectedBase: number;
  rejectionReason?: string | null;
  unitCostMinor: number;
  isFreeOfCharge: boolean;
  effectiveCostMicroPerBase: number;
  overReceived: boolean;
  movementId: string;
}

export interface GoodsReceiptDoc {
  receiptId: string;
  merchantId: string;
  storeId: string;
  purchaseId?: string | null;
  clientReceiptId: string;
  supplierId?: string | null;
  receivedAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  receivedBy: string;
  deliveryNoteNumber?: string | null;
  status: 'posted' | 'reversed';
  reversedBy?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
  lines: GoodsReceiptLineDoc[];
  notes?: string | null;
  evidencePhotoPaths: string[];
  idempotencyKey: string;
}

export interface ExpenseCategoryDoc {
  categoryId: string;
  merchantId: string;
  name: string;
  normalizedName: string;
  parentId?: string | null;
  kind: 'operating' | 'owner_withdrawal' | 'other';
  status: 'active' | 'archived';
  source: RecordSource;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseDoc {
  expenseId: string;
  merchantId: string;
  storeId?: string | null;
  categoryId: string;
  categoryKind: 'operating' | 'owner_withdrawal' | 'other';
  categoryNameSnapshot: string;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  recordedAt: string;
  businessDate: string;
  timezone: string;
  paymentMethod: string;
  description: string;
  receiptPaths: string[];
  recurrence?: {
    frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
    interval: number;
    nextDueDate: string;
    endDate?: string | null;
  } | null;
  correctsExpenseId?: string | null;
  status: 'posted' | 'reversed' | 'archived';
  reversalReason?: string | null;
  reversedBy?: string | null;
  reversedAt?: string | null;
  createdBy: string;
  idempotencyKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRevisionDoc {
  revisionId: string;
  merchantId: string;
  expenseId: string;
  version: number;
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  actorId: string;
  recordedAt: string;
}

export interface TransferLineDoc {
  lineId: string;
  productId: string;
  variantId: string;
  nameSnapshot: string;
  variantLabelSnapshot: string;
  unitId: string;
  unitSnapshot: string;
  conversionFactorSnapshot: number;
  quantityDispatchedBase: number;
  quantityReceivedBase: number;
  quantityCancelledBase: number;
  quantityDiscrepancyBase: number;
  costMicroPerBase: number | null;
  costStatus: CostStatus;
  movementOutIds: string[];
  movementInIds: string[];
}

export interface TransferDoc {
  transferId: string;
  transferNumber: string;
  merchantId: string;
  fromStoreId: string;
  toStoreId: string;
  status: 'draft' | 'dispatched' | 'partially_received' | 'received' | 'discrepancy' | 'cancelled';
  lines: TransferLineDoc[];
  dispatchedBy?: string | null;
  dispatchedAt?: string | null;
  receivedBy?: string | null;
  receivedAt?: string | null;
  sameActorFlagged?: boolean;
  notes?: string | null;
  discrepancyResolution?: {
    resolutionType: 'in_transit_loss' | 'return_to_source' | 'later_arrival';
    attributedStoreId?: string;
    resolvedBy: string;
    resolvedAt: string;
    notes: string;
  } | null;
  statusHistory: Array<{ status: string; actorId: string; at: string; note?: string }>;
  idempotencyKey: string;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialSummaryDoc {
  summaryId: string; // `${storeId}_${businessDate}`
  merchantId: string;
  storeId: string;
  businessDate: string;
  salesMinor: number;
  returnsMinor: number;
  cogsMinor: number;
  cogsUnknownCount: number;
  cogsEstimatedCount: number;
  revenueKnownCostMinor: number;
  expensesMinor: number;
  cashInMinor: number;
  cashOutMinor: number;
  goodsReceivedValueMinor: number;
  goodsReceivedBase: number;
  goodsInvoicedMinor: number;
  unitsSoldBase: number;
  salesCount: number;
  backdatedCount: number;
  unidentifiedSalesMinor: number;
  sourceVersion: number;
  computedAt: string;
}

export interface OperationJournalDoc {
  operationKey: string;
  idempotencyKey: string;
  merchantId: string;
  operationType: string;
  scopeIds: Record<string, string>;
  status: 'in_progress' | 'completed' | 'failed' | 'partially_applied' | 'compensated';
  requestHash: string;
  resultRef?: Record<string, unknown>;
  steps?: Array<{ chunkIndex: number; applied: boolean; movementIds?: string[]; updatedAt: string }>;
  actorId: string;
  startedAt: string;
  heartbeatAt: string;
  completedAt?: string;
  expiresAt: string;
}

export interface IntegrityIssueDoc {
  issueId: string;
  merchantId: string;
  storeId?: string | null;
  issueType: 'balance_mismatch' | 'sequence_gap' | 'sale_invariant_failure' | 'orphan_guard';
  severity: 'warning' | 'critical';
  targetCollection: string;
  targetId: string;
  expectedSummary: Record<string, unknown>;
  actualSummary: Record<string, unknown>;
  status: 'open' | 'resolved';
  resolutionNotes?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  detectedAt: string;
}

export interface MerchantOperationalSettingsDoc {
  settingId: 'default';
  merchantId: string;
  negativeStockPolicy: 'block' | 'allow_with_warning' | 'allow_with_approval' | 'unknown_stock_exempt';
  storeNegativeStockOverrides?: Record<
    string,
    'block' | 'allow_with_warning' | 'allow_with_approval' | 'unknown_stock_exempt'
  >;
  requireKnownStockBeforeSelling: boolean;
  goodsBoughtBasis: 'received' | 'invoiced';
  additionalCostAllocationBasis: 'by_value' | 'by_quantity';
  allowOverReceipt: boolean;
  backdateWarningHours: number;
  maxDiscountBasisPoints: number;
  expenseEditWindowDays: number;
  returnWindowDays: number;
  returnApprovalThresholdMinor: number;
  adjustmentApprovalQuantityThreshold: number;
  adjustmentApprovalValueThresholdMinor: number;
  cashDifferenceApprovalThresholdMinor: number;
  fourEyesTransferReview: boolean;
  enableCustomerCredits: boolean;
  weekStartsOn: 'Monday' | 'Sunday';
  paymentMethods: Array<{
    id: string;
    label: string;
    kind: 'cash_like' | 'bank_like' | 'other';
    enabled: boolean;
  }>;
  lockedPeriods: Array<{
    fromDate: string;
    toDate: string;
    lockedBy: string;
    lockedAt: string;
    reason?: string;
  }>;
  financialRetentionYears: number;
  updatedAt: string;
  updatedBy: string;
}

export interface StoreCounterDoc {
  counterId: string; // `${storeId}_${type}`
  merchantId: string;
  storeId: string;
  type: 'sale' | 'purchase' | 'transfer';
  nextSeq: number;
  updatedAt: string;
}

// Daily Business Calculator Response Contract (PDF p.27-28)
export type CalculatorMetricStatus = 'ok' | 'incomplete' | 'unavailable' | 'not_applicable';

export interface CalculatorMoneyMetric {
  valueMinor: number | null;
  status: CalculatorMetricStatus;
  reasons: string[];
}

export interface CalculatorQuantityMetric {
  valueBase: number | null;
  status: CalculatorMetricStatus;
  reasons: string[];
}

export interface BusinessSummaryResponse {
  period: {
    from: string;
    to: string;
    timezone: string;
    generatedAt: string;
    sourceRecordedUntil: string;
  };
  basis: {
    goodsBought: 'received' | 'invoiced';
    storesIncluded: string[];
  };
  currency: string;
  metrics: {
    totalSales: CalculatorMoneyMetric;
    goodsBought: CalculatorMoneyMetric & { quantityBase?: number };
    goodsSoldBase: CalculatorQuantityMetric;
    totalExpenses: CalculatorMoneyMetric;
    cogs: CalculatorMoneyMetric;
    grossProfit: CalculatorMoneyMetric;
    netOperatingResult: CalculatorMoneyMetric;
    cashReceived: CalculatorMoneyMetric;
    outstandingCustomer: CalculatorMoneyMetric;
    supplierObligations: CalculatorMoneyMetric;
    openOrdersValueMinor?: number;
  };
  quality: {
    salesCount: number;
    itemsMissingCost: number;
    itemsEstimatedCost: number;
    revenueWithKnownCostPct: number;
    unknownStockVariants: number;
    estimatedStockVariants: number;
    unidentifiedSalesMinor: number;
    backdatedEntriesInRange: number;
    openDraftSales: number;
    flags: string[];
  };
}

// Batch 3 Offline Synchronization Preparation Contracts (PDF p.45)
export type OfflineOperationState =
  | 'locally_queued'
  | 'sending'
  | 'server_confirmed'
  | 'failed_sync'
  | 'conflict_review';

export interface OperationEnvelope<TPayload = Record<string, unknown>> {
  operationId: string; // client UUID v4 (also idempotencyKey base)
  operationType:
    | 'quickSale'
    | 'confirmSale'
    | 'recordPayment'
    | 'receiveGoods'
    | 'recordExpense'
    | 'applyAdjustment'
    | string;
  merchantId: string;
  storeId: string;
  deviceId: string;
  userId: string;
  clientCreatedAt: string;
  occurredAt: string;
  payloadVersion: number;
  payload: TPayload;
  baseVersions?: {
    productVersions?: Record<string, number>;
    variantVersions?: Record<string, number>;
    priceListVersion?: number;
  };
}

export interface MutationResultEnvelope<TData = unknown> {
  status: 'applied' | 'pending_approval' | 'queued' | 'rejected';
  resourceId: string;
  replayed: boolean;
  warnings: Array<{ code: string; message: string; details?: Record<string, unknown> }>;
  requestId: string;
  data: TData;
}
