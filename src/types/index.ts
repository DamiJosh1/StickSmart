export type StockConfidence = 'Verified' | 'Estimated' | 'Unknown';
export type StockQuantityState = 'In stock' | 'Low stock' | 'Out of stock';

export interface StockStatus {
  confidence: StockConfidence;
  quantityState: StockQuantityState;
  confidenceReason: string;
  lastVerifiedAt: string | null;
}

export type OperatingMode = 'Simple shop' | 'Growing business' | 'Advanced retail';

export type PaymentMethod = 'Cash' | 'Transfer' | 'POS' | 'Credit / unpaid' | 'Other';

export type MovementReason =
  | 'Sale'
  | 'Purchase received'
  | 'Return'
  | 'Damage'
  | 'Loss'
  | 'Manual adjustment'
  | 'Count correction';

export type UserRole = 'Owner' | 'Manager' | 'Staff';

export type SyncConnectionStatus = 'Online' | 'Offline' | 'Syncing';
export type TransactionSyncState = 'Synced' | 'Pending sync' | 'Sync failed';

export interface PackagingConversion {
  unitName: string;
  quantityInBaseUnit: number;
  confirmedByMerchant: boolean;
}

export interface MerchantPreferences {
  lowStockDefaultThreshold: number;
  preferredUnits: string[];
  allowNegativeStock: boolean;
  defaultPaymentMethods: PaymentMethod[];
  requireUnitPricesOnSales: boolean;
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
  preferences: MerchantPreferences;
}

export interface Product {
  id: string;
  merchantId: string;
  name: string;
  sku?: string;
  category?: string;
  baseUnit: string;
  expectedQuantity: number | null;
  lowStockThreshold: number;
  defaultSellingPrice?: number;
  aliases: string[];
  barcode?: string;
  photoUrl?: string;
  packagingConversion?: PackagingConversion | null;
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
  lineTotal?: number;
}

export interface Sale {
  id: string;
  merchantId: string;
  reference: string;
  items: SaleItem[];
  paymentMethod: PaymentMethod;
  totalAmount: number | null;
  hasMissingPrices: boolean;
  notes?: string;
  recordedBy: string;
  recordedAt: string;
  syncState: TransactionSyncState;
  localTimestamp?: string;
  syncError?: string;
}

export interface PurchaseItem {
  id: string;
  productId: string | null;
  extractedDescription?: string;
  productName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unit: string;
  baseUnitReceivedQuantity: number;
  costPerUnit?: number;
  notes?: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

export interface Purchase {
  id: string;
  merchantId: string;
  reference: string;
  supplierId?: string | null;
  supplierName?: string;
  invoiceReference?: string;
  purchaseDate: string;
  items: PurchaseItem[];
  status: 'Received' | 'Partial';
  totalCost: number | null;
  recordedBy: string;
  recordedAt: string;
  syncState: TransactionSyncState;
  localTimestamp?: string;
  syncError?: string;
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
  sourceType?: 'sale' | 'purchase' | 'stocktake' | 'adjustment';
  sourceId?: string;
  notes?: string;
  recordedBy: string;
  recordedAt: string;
}

export interface Supplier {
  id: string;
  merchantId: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  suppliedCategories: string[];
  lastReceivedAt: string | null;
}

export interface StocktakeEntry {
  productId: string;
  productName: string;
  baseUnit: string;
  expectedQuantity: number | null;
  lastVerifiedAt: string | null;
  countedQuantity: number | null;
  discrepancy: number | null;
  notes?: string;
}

export interface StocktakeSession {
  id: string;
  merchantId: string;
  title: string;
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
  missedSalesNote: string;
  newReceiptsNote: string;
  damageLossNote: string;
  countedCashTotal?: number | null;
  counts: StocktakeEntry[];
  status: 'Draft' | 'Reconciled';
  recordedBy: string;
  createdAt: string;
  completedAt: string | null;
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
  extractedSupplier?: string;
  extractedInvoiceDate?: string;
  extractedInvoiceRef?: string;
}

export type NotificationType =
  | 'low_stock'
  | 'sync_issue'
  | 'verification_due'
  | 'failed_action'
  | 'team_invitation';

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

export interface TeamMember {
  id: string;
  merchantId: string;
  name: string;
  contact: string;
  role: UserRole;
  status: 'Active' | 'Pending invitation';
  invitedNote?: string;
  joinedAt: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarInitials: string;
}

export interface AssistantMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  citations?: string[];
  proposedAction?: {
    label: string;
    route: string;
    description: string;
  };
}
