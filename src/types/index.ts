// Shared domain types & status vocabularies (Blueprint Pages 6, 17, 44, 48)

export type Kobo = number; // Integer kobo internally (₦1 = 100 kobo)

export interface Money {
  kobo: Kobo;
}

export type RecordStatus =
  | 'Draft'
  | 'Pending confirmation'
  | 'Pending sync'
  | 'Confirmed'
  | 'Failed sync'
  | 'Cancelled'
  | 'Reversed';

export type BackendRecordStatus =
  | 'draft'
  | 'pending_confirmation'
  | 'pending_sync'
  | 'confirmed'
  | 'failed_sync'
  | 'cancelled'
  | 'reversed';

export type StockConfidence = 'Verified' | 'Estimated' | 'Unknown';
export type StockQuantityState = 'In stock' | 'Low stock' | 'Out of stock';

export type DataCompletenessLevel = 'Empty' | 'Complete' | 'Partial' | 'Incomplete';

export interface DataCompleteness {
  level: DataCompletenessLevel;
  reasons: string[];
  excludedRecordIds: string[];
}

export type EntryType = 'Live' | 'Late entry';
export type PeriodCovered = 'Morning' | 'Afternoon' | 'Evening' | 'Custom';

export interface DailyRecordHeader {
  id: string;
  businessDate: string; // YYYY-MM-DD in merchant timezone
  recordedAt: string; // ISO timestamp when entered
  entryType?: EntryType;
  periodCovered?: PeriodCovered;
  periodWindowNote?: string;
  recordedBy: string;
  recordStatus?: RecordStatus;
  relatedRef?: string;
  reversalOf?: string;
  editedFromId?: string;
  idempotencyKey?: string;
  amendedAfterClose?: boolean;
}

export interface StockStatus {
  confidence: StockConfidence;
  quantityState: StockQuantityState;
  confidenceReason: string;
  lastVerifiedAt: string | null;
}

export type OperatingMode = 'Simple shop' | 'Growing business' | 'Advanced retail';

export type PaymentMethod = 'Cash' | 'Transfer' | 'POS' | 'Credit / unpaid' | 'Other';

export type MovementReason =
  | 'Opening balance'
  | 'Sale'
  | 'Purchase received'
  | 'Return'
  | 'Supplier return'
  | 'Damage'
  | 'Expired'
  | 'Spoiled'
  | 'Loss'
  | 'Internal use'
  | 'Manual adjustment'
  | 'Count correction'
  | 'Sale cancellation reversal';

export type UserRole = 'Owner' | 'Manager' | 'Staff';

export type SyncConnectionStatus = 'Online' | 'Offline' | 'Syncing';
export type TransactionSyncState = 'Synced' | 'Pending sync' | 'Sync failed';

export interface PackagingConversion {
  unitName: string;
  quantityInBaseUnit: number;
  confirmedByMerchant: boolean;
}

export interface ProductUnit {
  id: string;
  productId: string;
  unit: string;
  conversionToBase: number;
  isPurchaseUnit: boolean;
  isSellingUnit: boolean;
  confirmedByMerchant: boolean;
}

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  previousPrice?: number;
  newPrice: number;
  previousCost?: number | null;
  newCost?: number | null;
  effectiveAt: string;
  changedBy: string;
  note?: string;
}

export interface MerchantPreferences {
  lowStockDefaultThreshold: number;
  preferredUnits: string[];
  allowNegativeStock: boolean;
  defaultPaymentMethods: PaymentMethod[];
  requireUnitPricesOnSales: boolean;
  weekStartsOn?: 'Monday' | 'Sunday';
  stockLossReducesOperatingResult?: boolean;
  monthlyRentAllocationNaira?: number;
  notifications: {
    lowStockAlerts: boolean;
    verificationDueReminders: boolean;
    syncIssueAlerts: boolean;
  };
}

export interface Merchant {
  id: string;
  name: string;
  businessType: string;
  location: string;
  country: string;
  currency: string;
  timezone: string;
  operatingMode: OperatingMode;
  onboardingCompleted: boolean;
  status?: 'active' | 'suspended' | 'archived';
  preferences: MerchantPreferences;
}

export interface Product {
  id: string;
  merchantId: string;
  name: string;
  brand?: string;
  sku?: string;
  category?: string;
  baseUnit: string;
  expectedQuantity: number | null;
  quarantineQuantity?: number;
  lowStockThreshold: number;
  defaultSellingPrice?: number;
  currentCost?: number | null; // Nullable: null means Unknown (never 0)
  aliases: string[];
  barcode?: string;
  photoUrl?: string;
  packagingConversion?: PackagingConversion | null;
  additionalUnits?: ProductUnit[];
  priceHistory?: PriceHistoryEntry[];
  status: StockStatus;
  isFavourite?: boolean;
  updatedAt: string;
}

export interface SaleItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  baseUnitQuantity: number;
  unitPrice?: number;
  unitCostSnapshot?: number | null; // Snapshot at confirmation time (null = unknown)
  discountAmount?: number;
  lineTotal?: number;
  isEstimatedQuantity?: boolean;
  belowCostAcknowledged?: boolean;
  soldBeyondExpected?: boolean;
}

export interface CustomerPayment {
  id: string;
  merchantId: string;
  saleId: string;
  saleReference: string;
  customerLabel: string;
  amount: number; // Naira display; Kobo computed via nairaToKobo
  method: Exclude<PaymentMethod, 'Credit / unpaid'>;
  businessDate: string;
  receivedAt: string;
  recordedBy: string;
  idempotencyKey: string;
  syncState: TransactionSyncState;
  notes?: string;
}

export interface Sale {
  id: string;
  merchantId: string;
  reference: string;
  items: SaleItem[];
  paymentMethod: PaymentMethod;
  totalAmount: number | null;
  discountAmount?: number;
  paidAmount?: number; // For full / partial / credit sales
  customerLabel?: string;
  dueDate?: string;
  hasMissingPrices: boolean;
  notes?: string;
  recordedBy: string;
  recordedAt: string;
  businessDate?: string; // YYYY-MM-DD in merchant timezone
  entryType?: EntryType;
  periodCovered?: PeriodCovered;
  recordStatus?: RecordStatus;
  cancelledReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  stockRestoredOnCancel?: boolean;
  reversalOf?: string;
  idempotencyKey?: string;
  amendedAfterClose?: boolean;
  syncState: TransactionSyncState;
  localTimestamp?: string;
  syncError?: string;
}

export interface UnallocatedSaleRecord {
  id: string;
  merchantId: string;
  reference: string;
  amount: number;
  paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
  businessDate: string;
  recordedAt: string;
  periodCovered: PeriodCovered;
  entryType: EntryType;
  notes?: string;
  recordedBy: string;
  recordStatus: RecordStatus;
  syncState: TransactionSyncState;
  idempotencyKey: string;
  allocatedToSaleId?: string;
}

export type PurchaseLineOutcome =
  | 'Fully received'
  | 'Partially received'
  | 'Damaged'
  | 'Not delivered'
  | 'Substituted';

export interface PurchaseItem {
  id: string;
  productId: string | null;
  extractedDescription?: string;
  productName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  damagedQuantity?: number;
  unit: string;
  baseUnitReceivedQuantity: number;
  costPerUnit?: number;
  outcome?: PurchaseLineOutcome;
  substituteProductId?: string;
  substituteProductName?: string;
  notes?: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

export type InvoiceLifecycleStatus =
  | 'Invoice uploaded'
  | 'Invoice reviewed'
  | 'Awaiting delivery'
  | 'Partially received'
  | 'Fully received';

export type PurchaseFundingSource = 'goods_capital' | 'profit' | 'owner_capital';

export interface Purchase {
  id: string;
  merchantId: string;
  reference: string;
  supplierId?: string | null;
  supplierName?: string;
  invoiceReference?: string;
  invoiceStatus?: InvoiceLifecycleStatus;
  purchaseDate: string;
  businessDate?: string;
  items: PurchaseItem[];
  status: 'Received' | 'Partial' | 'Awaiting delivery';
  recordStatus?: RecordStatus;
  totalCost: number | null;
  paidFrom?: PaymentMethod;
  fundingSource?: PurchaseFundingSource;
  paymentNote?: string;
  recordedBy: string;
  recordedAt: string;
  idempotencyKey?: string;
  syncState: TransactionSyncState;
  localTimestamp?: string;
  syncError?: string;
}

export type DiscrepancyResolution =
  | 'Open'
  | 'Supplier will deliver later'
  | 'Supplier credit expected'
  | 'Refund expected'
  | 'Written off with note';

export interface SupplierDiscrepancy {
  id: string;
  merchantId: string;
  purchaseId: string;
  purchaseReference: string;
  supplierId?: string | null;
  supplierName: string;
  productId: string | null;
  productName: string;
  unit: string;
  shortQuantity: number;
  damagedQuantity: number;
  valueNaira: number | null;
  outcome: PurchaseLineOutcome;
  resolution: DiscrepancyResolution;
  resolutionNote?: string;
  recordedBy: string;
  recordedAt: string;
  resolvedAt?: string;
}

export type ExpenseCategory =
  | 'Transportation'
  | 'Fuel'
  | 'Electricity'
  | 'Packaging'
  | 'Rent'
  | 'Staff-related operating costs'
  | 'Repairs'
  | 'Other';

export interface Expense {
  id: string;
  merchantId: string;
  reference: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
  businessDate: string;
  recordedAt: string;
  entryType: EntryType;
  recordedBy: string;
  recordStatus: RecordStatus;
  syncState: TransactionSyncState;
  idempotencyKey: string;
  fundingSource?: PurchaseFundingSource;
  counterparty?: string;
  receiptAttachmentName?: string;
  receiptPreviewUrl?: string;
  isMonthlyRentAllocation?: boolean;
  reversalOf?: string;
  editedFromId?: string;
  amendedAfterClose?: boolean;
}

export type MoneyEntryType =
  | 'opening_capital'
  | 'capital_added'
  | 'profit_added'
  | 'capital_withdrawn'
  | 'personal_withdrawal'
  | 'reinvested_allocation';

export type MoneyChannel = Exclude<PaymentMethod, 'Credit / unpaid'>;

export interface MoneyEntry {
  id: string;
  merchantId: string;
  reference: string;
  type: MoneyEntryType;
  amount: number;
  channel: MoneyChannel;
  reason: string;
  counterparty?: string;
  fundingSource?: PurchaseFundingSource;
  accountCredited?: boolean;
  note?: string;
  businessDate: string;
  recordedAt: string;
  recordedBy: string;
  recordStatus: RecordStatus;
  syncState: TransactionSyncState;
  idempotencyKey: string;
  reversalOf?: string;
}

export type RefundOutcome = 'Cash refund' | 'Transfer refund' | 'Store credit' | 'Exchange';
export type ReturnStockCondition = 'Resalable' | 'Damaged' | 'Awaiting inspection';

export interface RefundRecord {
  id: string;
  merchantId: string;
  reference: string;
  saleId: string;
  saleReference: string;
  customerLabel?: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  baseUnitQuantity: number;
  refundAmount: number;
  outcome: RefundOutcome;
  stockCondition: ReturnStockCondition;
  stockReturnConfirmed: boolean;
  refundConfirmed: boolean;
  unitCostSnapshot?: number | null;
  reason: string;
  businessDate: string;
  recordedAt: string;
  recordedBy: string;
  recordStatus: RecordStatus;
  syncState: TransactionSyncState;
  idempotencyKey: string;
}

export type StockLossReason = 'Damaged' | 'Expired' | 'Spoiled' | 'Missing' | 'Used internally';

export interface StockLossRecord {
  id: string;
  merchantId: string;
  reference: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  baseUnitQuantity: number;
  unitCostSnapshot: number | null;
  totalCost: number | null;
  reason: StockLossReason;
  businessDate: string;
  recordedAt: string;
  entryType: EntryType;
  recordedBy: string;
  photoName?: string;
  photoPreviewUrl?: string;
  notes?: string;
  recordStatus: RecordStatus;
  syncState: TransactionSyncState;
  idempotencyKey: string;
}

export type SupplierReturnReason =
  | 'Damaged'
  | 'Expired'
  | 'Wrong item'
  | 'Overstock agreed'
  | 'Other';

export type SupplierReturnOutcome = 'Refund' | 'Supplier credit' | 'Replacement';

export interface SupplierReturnRecord {
  id: string;
  merchantId: string;
  reference: string;
  supplierId: string;
  supplierName: string;
  purchaseId: string;
  purchaseReference: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  baseUnitQuantity: number;
  reason: SupplierReturnReason;
  expectedOutcome: SupplierReturnOutcome;
  expectedAmount: number | null;
  receivedAmount: number;
  creditStatus: 'Expected' | 'Received' | 'Applied to purchase';
  confirmationStatus: 'Draft' | 'Confirmed' | 'Supplier acknowledged';
  businessDate: string;
  recordedAt: string;
  recordedBy: string;
  notes?: string;
  idempotencyKey: string;
}

export interface StockMovement {
  id: string;
  merchantId: string;
  productId: string;
  productName: string;
  change: number;
  unit: string;
  reason: MovementReason;
  reference: string;
  sourceType?:
    | 'sale'
    | 'purchase'
    | 'stocktake'
    | 'adjustment'
    | 'loss'
    | 'return'
    | 'supplier_return'
    | 'opening_balance';
  sourceId?: string;
  notes?: string;
  recordedBy: string;
  recordedAt: string;
  businessDate?: string;
}

export interface SupplierNote {
  id: string;
  text: string;
  author: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  merchantId: string;
  name: string;
  businessType?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  merchantNotes?: SupplierNote[];
  suppliedCategories: string[];
  lastReceivedAt: string | null;
  archived?: boolean;
}

export type DiscrepancySplitReason =
  | 'Sale not recorded'
  | 'Supplier delivered fewer goods'
  | 'Damaged goods'
  | 'Expired goods'
  | 'Missing / lost goods'
  | 'Internal business use'
  | 'Customer return'
  | 'Unit conversion problem'
  | 'Counting correction'
  | 'Other';

export interface DiscrepancySplit {
  reason: DiscrepancySplitReason;
  quantity: number; // Signed quantity matching discrepancy sign
  note?: string;
}

export interface StocktakeEntry {
  productId: string;
  productName: string;
  baseUnit: string;
  expectedQuantity: number | null;
  lastVerifiedAt: string | null;
  countedQuantity: number | null;
  discrepancy: number | null;
  splitReasons?: DiscrepancySplit[];
  notes?: string;
}

export interface StocktakeSession {
  id: string;
  merchantId: string;
  title: string;
  scope?: 'Whole shop' | 'Category' | 'Shelf or section' | 'Selected products';
  scopeDetail?: string;
  blindCount?: boolean;
  status: 'Draft' | 'Counted' | 'Reconciled';
  entries: StocktakeEntry[];
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
}

export interface ReconciliationRecord {
  id: string;
  merchantId: string;
  date: string;
  businessDate?: string;
  openingFloat?: number;
  cashWithdrawals?: number;
  withdrawalNote?: string;
  expectedClosingCash?: number;
  countedCashTotal?: number | null;
  cashDifference?: number | null;
  missedSalesNote: string;
  newReceiptsNote: string;
  damageLossNote: string;
  counts: StocktakeEntry[];
  status: 'Draft' | 'Reconciled';
  recordedBy: string;
  createdAt: string;
  completedAt: string | null;
}

export interface CloseoutStepState {
  stepNumber: number;
  key: string;
  title: string;
  status: 'Completed' | 'Skipped' | 'Needs attention';
  attentionCount: number;
  note?: string;
}

export interface DailyCloseoutRecord {
  id: string;
  merchantId: string;
  businessDate: string;
  status: 'Open' | 'In progress' | 'Closed';
  steps: CloseoutStepState[];
  unresolvedItems: string[];
  closedWithUnresolvedAck: boolean;
  closedBy?: string;
  closedAt?: string;
  updatedAt: string;
}

export interface DailySummarySnapshot {
  id: string;
  merchantId: string;
  businessDate: string;
  preparedAt: string;
  closedStatus: 'Open' | 'Closed';
  closedBy?: string;
  supportingRecordIds: string[];
  amendedAfterClose: boolean;
}

export interface AIProposalItem {
  id: string;
  extractedLabel: string;
  matchedProductId: string | null;
  matchedProductName?: string;
  suggestedQuantity: number | null;
  unit: string;
  unitPrice?: number;
  confidence: 'High' | 'Medium' | 'Uncertain';
  uncertaintyNote?: string;
  possibleDuplicateOf?: string;
  decision: 'Pending' | 'Accepted' | 'Edited' | 'Rejected' | 'Cannot identify';
}

export interface AIProposal {
  id: string;
  type: 'shelf_review' | 'invoice_scan' | 'quick_sale' | 'assistant_action';
  summary: string;
  requiresConfirmation: true;
  createdAt: string;
  items: AIProposalItem[];
  sourceFilename?: string;
  captureLocation?: string;
  extractedSupplier?: string;
  extractedInvoiceDate?: string;
  extractedInvoiceRef?: string;
}

export type NotificationType =
  | 'low_stock'
  | 'sync_issue'
  | 'verification_due'
  | 'failed_action'
  | 'pending_invoice'
  | 'unresolved_discrepancy'
  | 'incomplete_closeout'
  | 'team_invitation'
  | 'billing_alert';

export interface AppNotification {
  id: string;
  merchantId: string;
  type: NotificationType;
  title: string;
  context: string;
  timestamp: string;
  read: boolean;
  priority: 'normal' | 'high';
  actionLabel?: string;
  actionRoute?: string;
}

export type SystemMembershipRoleId =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'inventory_staff'
  | 'viewer'
  | 'custom';

export interface TeamMember {
  id: string;
  uid?: string;
  merchantId: string;
  name: string;
  contact: string;
  role: UserRole;
  systemRoleId?: SystemMembershipRoleId;
  permissions?: string[];
  storeAccess?: 'all' | 'selected';
  storeIds?: string[];
  status: 'Active' | 'Pending invitation' | 'Suspended' | 'Removed';
  invitedNote?: string;
  joinedAt: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  systemRoleId?: SystemMembershipRoleId;
  permissions?: string[];
  emailVerified?: boolean;
  accountStatus?: 'active' | 'deactivated' | 'pending_deletion';
  avatarInitials: string;
  avatarUrl?: string;
}

export interface AssistantMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  citations?: string[];
  supportingLinks?: { label: string; route: string }[];
  proposedAction?: {
    label: string;
    route: string;
    description: string;
  };
}

// Calculator & Drill-Down Types (Pages 7-16, 44-45)

export type CalculatorPreset = 'today' | 'yesterday' | 'this_week' | 'last_7_days' | 'custom';

export interface CalculatorDateRange {
  preset: CalculatorPreset;
  customStartDate?: string; // YYYY-MM-DD
  customEndDate?: string; // YYYY-MM-DD
}

export interface ResolvedDateRange {
  preset: CalculatorPreset;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  labelInWords: string;
  spansUnclosedToday: boolean;
}

export type CalculatorMetricKey =
  | 'salesRevenue'
  | 'moneyCollected'
  | 'cogs'
  | 'grossProfit'
  | 'recordedExpenses'
  | 'estimatedOperatingResult'
  | 'outstandingCredit'
  | 'goodsBought'
  | 'goodsSold'
  | 'stockLosses'
  | 'refunds';

export interface UnitGroupedQuantity {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  purchaseUnitQuantity?: number;
  purchaseUnit?: string;
  amountKobo: Kobo;
  paymentMethods: string[];
  hasEstimatedLines?: boolean;
}

export interface ExcludedRecordSummary {
  id: string;
  type:
    | 'Pending sync sale'
    | 'Pending sync purchase'
    | 'Pending sync expense'
    | 'Draft sale'
    | 'Awaiting delivery invoice'
    | 'Failed sync record'
    | 'Cancelled sale';
  reference: string;
  description: string;
  amountKobo: Kobo | null;
  reason: string;
  actionRoute: string;
}

export interface MetricExplanation {
  title: string;
  formula: string;
  substitutedValues: string;
  includedCount: number;
  excludedCount: number;
  warnings: string[];
}

export interface DailyCalculatorResult {
  range: ResolvedDateRange;
  completeness: DataCompleteness;
  hasAnyRecords: boolean;
  isZeroSalesWithRecords: boolean;

  // Core KPI figures in integer Kobo (null = Incomplete)
  grossSalesKobo: Kobo;
  discountsKobo: Kobo;
  refundsKobo: Kobo;
  netSalesRevenueKobo: Kobo;
  unallocatedSalesKobo: Kobo;

  knownCogsKobo: Kobo;
  cogsKobo: Kobo | null;
  missingCostLineCount: number;
  missingCostProductIds: string[];
  missingCostSalesKobo: Kobo;

  grossProfitKobo: Kobo | null;
  recordedExpensesKobo: Kobo;
  estimatedOperatingResultKobo: Kobo | null;
  lossExplanation: string | null;

  moneyCollectedKobo: Kobo;
  cashCollectedKobo: Kobo;
  transferCollectedKobo: Kobo;
  cardOtherCollectedKobo: Kobo;
  refundPayoutsCashKobo: Kobo;
  refundPayoutsNonCashKobo: Kobo;
  cashExpensesKobo: Kobo;
  cashRestocksKobo: Kobo;
  netCashInHandKobo: Kobo;
  nonCashExpensesKobo: Kobo;
  nonCashRestocksKobo: Kobo;
  netDigitalBalanceKobo: Kobo;
  profitRestocksKobo: Kobo;
  remainingProfitBalanceKobo: Kobo | null;
  goodsCapitalRestocksKobo: Kobo;
  ownerCapitalAddedKobo: Kobo;
  supplierCreditRestocksKobo: Kobo;
  repaymentsOnEarlierSalesKobo: Kobo;
  partialPaymentSalesCount: number;

  outstandingCreditKobo: Kobo;
  openCreditCustomerCount: number;

  goodsBoughtConfirmedKobo: Kobo;
  goodsBoughtDistinctProducts: number;
  goodsBoughtLines: UnitGroupedQuantity[];
  awaitingDeliveryCount: number;

  goodsSoldDistinctProducts: number;
  goodsSoldLines: UnitGroupedQuantity[];

  stockLossesKobo: Kobo | null;
  knownStockLossesKobo: Kobo;
  stockLossMissingCostCount: number;
  stockLossCount: number;

  excludedRecords: ExcludedRecordSummary[];
  supportingIds: Record<CalculatorMetricKey, string[]>;
  explanations: Record<CalculatorMetricKey, MetricExplanation>;
}

export type TimelineEventType =
  | 'Sale'
  | 'Unallocated sale'
  | 'Purchase received'
  | 'Expense'
  | 'Customer payment'
  | 'Refund'
  | 'Stock adjustment'
  | 'Stock loss'
  | 'Customer return'
  | 'Supplier return'
  | 'Stock count'
  | 'Cash reconciliation'
  | 'Closeout';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  businessDate: string;
  recordedAt: string;
  isLateEntry: boolean;
  periodCovered?: PeriodCovered;
  description: string;
  amountKobo: Kobo | null;
  quantityDisplay?: string;
  paymentMethod?: string;
  status: RecordStatus;
  recordedBy: string;
  sourceRoute: string;
  needsAttention: boolean;
}
