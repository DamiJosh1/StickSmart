// Batch 2 Transactional Operations Repository Port + Isolated In-Memory Test Implementation

import type {
  AuditLogDoc,
  CashDifferenceDoc,
  CategoryDoc,
  CodeIndexEntry,
  ExpenseCategoryDoc,
  ExpenseDoc,
  ExpenseRevisionDoc,
  FinancialSummaryDoc,
  GoodsReceiptDoc,
  IntegrityIssueDoc,
  InventoryMovementDoc,
  MembershipDoc,
  MerchantDoc,
  MerchantOperationalSettingsDoc,
  MovementKeyGuardDoc,
  OperationJournalDoc,
  PaymentDoc,
  ProductAliasDoc,
  ProductDoc,
  ProductRevisionDoc,
  ProductVariantDoc,
  PurchaseDoc,
  PurchaseItemDoc,
  ReturnDoc,
  SaleDoc,
  SaleItemDoc,
  SaleReceiptDoc,
  StockAdjustmentDoc,
  StockBalanceDoc,
  StockCountDoc,
  StockCountLineDoc,
  StoreCounterDoc,
  StoreDoc,
  SupplierDoc,
  TransferDoc,
  UnallocatedIncomeDoc,
  UnitDoc,
} from '../src/shared';
import type { InMemoryFoundationData } from './repository';

export interface MerchantBatch2Collections {
  units: Map<string, UnitDoc>;
  categories: Map<string, CategoryDoc>;
  products: Map<string, ProductDoc>;
  productRevisions: Map<string, ProductRevisionDoc[]>;
  variants: Map<string, ProductVariantDoc>;
  aliases: Map<string, ProductAliasDoc>;
  barcodeIndex: Map<string, CodeIndexEntry>;
  skuIndex: Map<string, CodeIndexEntry>;
  movements: Map<string, InventoryMovementDoc>;
  balances: Map<string, StockBalanceDoc>;
  movementKeys: Map<string, MovementKeyGuardDoc>;
  stockCounts: Map<string, StockCountDoc>;
  countLines: Map<string, StockCountLineDoc[]>;
  stockAdjustments: Map<string, StockAdjustmentDoc>;
  sales: Map<string, SaleDoc>;
  saleItems: Map<string, SaleItemDoc>;
  receipts: Map<string, SaleReceiptDoc>;
  returns: Map<string, ReturnDoc>;
  payments: Map<string, PaymentDoc>;
  unallocatedIncomes: Map<string, UnallocatedIncomeDoc>;
  cashDifferences: Map<string, CashDifferenceDoc>;
  suppliers: Map<string, SupplierDoc>;
  purchases: Map<string, PurchaseDoc>;
  purchaseItems: Map<string, PurchaseItemDoc>;
  goodsReceipts: Map<string, GoodsReceiptDoc>;
  expenseCategories: Map<string, ExpenseCategoryDoc>;
  expenses: Map<string, ExpenseDoc>;
  expenseRevisions: Map<string, ExpenseRevisionDoc[]>;
  transfers: Map<string, TransferDoc>;
  financialSummaries: Map<string, FinancialSummaryDoc>;
  operations: Map<string, OperationJournalDoc>;
  integrityIssues: Map<string, IntegrityIssueDoc>;
  settings: MerchantOperationalSettingsDoc | null;
  counters: Map<string, StoreCounterDoc>;
}

export interface OperationsTransaction {
  // Batch 1 context lookups & audit
  getMerchant(merchantId: string): Promise<MerchantDoc | null>;
  getStore(merchantId: string, storeId: string): Promise<StoreDoc | null>;
  listStores(merchantId: string): Promise<StoreDoc[]>;
  getMembership(merchantId: string, uid: string): Promise<MembershipDoc | null>;
  appendAuditLog(log: AuditLogDoc): Promise<void>;
  listAuditLogs(merchantId: string): Promise<AuditLogDoc[]>;

  // Operational settings & counters
  getOperationalSettings(merchantId: string): Promise<MerchantOperationalSettingsDoc | null>;
  setOperationalSettings(settings: MerchantOperationalSettingsDoc): Promise<void>;
  getCounter(merchantId: string, counterId: string): Promise<StoreCounterDoc | null>;
  setCounter(counter: StoreCounterDoc): Promise<void>;

  // Operations idempotency journal
  getOperation(merchantId: string, operationKey: string): Promise<OperationJournalDoc | null>;
  setOperation(op: OperationJournalDoc): Promise<void>;
  listOperations(merchantId: string): Promise<OperationJournalDoc[]>;

  // Catalogue
  getUnit(merchantId: string, unitId: string): Promise<UnitDoc | null>;
  setUnit(unit: UnitDoc): Promise<void>;
  listUnits(merchantId: string): Promise<UnitDoc[]>;

  getCategory(merchantId: string, categoryId: string): Promise<CategoryDoc | null>;
  setCategory(category: CategoryDoc): Promise<void>;
  listCategories(merchantId: string): Promise<CategoryDoc[]>;

  getProduct(merchantId: string, productId: string): Promise<ProductDoc | null>;
  setProduct(product: ProductDoc): Promise<void>;
  deleteProduct(merchantId: string, productId: string): Promise<void>;
  listProducts(merchantId: string): Promise<ProductDoc[]>;
  appendProductRevision(rev: ProductRevisionDoc): Promise<void>;
  listProductRevisions(merchantId: string, productId: string): Promise<ProductRevisionDoc[]>;

  getVariant(merchantId: string, variantId: string): Promise<ProductVariantDoc | null>;
  setVariant(variant: ProductVariantDoc): Promise<void>;
  deleteVariant(merchantId: string, variantId: string): Promise<void>;
  listVariants(merchantId: string, productId?: string): Promise<ProductVariantDoc[]>;

  getAlias(merchantId: string, aliasId: string): Promise<ProductAliasDoc | null>;
  setAlias(alias: ProductAliasDoc): Promise<void>;
  deleteAlias(merchantId: string, aliasId: string): Promise<void>;
  listAliases(merchantId: string, productId?: string): Promise<ProductAliasDoc[]>;

  getBarcodeEntry(merchantId: string, codeKey: string): Promise<CodeIndexEntry | null>;
  setBarcodeEntry(entry: CodeIndexEntry): Promise<void>;
  deleteBarcodeEntry(merchantId: string, codeKey: string): Promise<void>;

  getSkuEntry(merchantId: string, codeKey: string): Promise<CodeIndexEntry | null>;
  setSkuEntry(entry: CodeIndexEntry): Promise<void>;
  deleteSkuEntry(merchantId: string, codeKey: string): Promise<void>;

  // Inventory Ledger & Balances
  getMovement(merchantId: string, movementId: string): Promise<InventoryMovementDoc | null>;
  setMovement(movement: InventoryMovementDoc): Promise<void>;
  listMovements(merchantId: string): Promise<InventoryMovementDoc[]>;

  getBalance(merchantId: string, balanceId: string): Promise<StockBalanceDoc | null>;
  setBalance(balance: StockBalanceDoc): Promise<void>;
  listBalances(merchantId: string): Promise<StockBalanceDoc[]>;

  getMovementKey(merchantId: string, keyId: string): Promise<MovementKeyGuardDoc | null>;
  createMovementKey(guard: MovementKeyGuardDoc): Promise<void>;

  getStockCount(merchantId: string, countId: string): Promise<StockCountDoc | null>;
  setStockCount(count: StockCountDoc): Promise<void>;
  listStockCounts(merchantId: string): Promise<StockCountDoc[]>;
  listCountLines(merchantId: string, countId: string): Promise<StockCountLineDoc[]>;
  setCountLine(line: StockCountLineDoc): Promise<void>;

  getStockAdjustment(merchantId: string, adjustmentId: string): Promise<StockAdjustmentDoc | null>;
  setStockAdjustment(adj: StockAdjustmentDoc): Promise<void>;
  listStockAdjustments(merchantId: string): Promise<StockAdjustmentDoc[]>;

  // Sales, Receipts, Returns & Payments
  getSale(merchantId: string, saleId: string): Promise<SaleDoc | null>;
  setSale(sale: SaleDoc): Promise<void>;
  listSales(merchantId: string): Promise<SaleDoc[]>;

  listSaleItems(merchantId: string, saleId?: string): Promise<SaleItemDoc[]>;
  setSaleItem(item: SaleItemDoc): Promise<void>;
  deleteSaleItemsForSale(merchantId: string, saleId: string): Promise<void>;

  getReceipt(merchantId: string, saleId: string): Promise<SaleReceiptDoc | null>;
  setReceipt(receipt: SaleReceiptDoc): Promise<void>;

  getReturn(merchantId: string, returnId: string): Promise<ReturnDoc | null>;
  setReturn(ret: ReturnDoc): Promise<void>;
  listReturns(merchantId: string): Promise<ReturnDoc[]>;

  getPayment(merchantId: string, paymentId: string): Promise<PaymentDoc | null>;
  setPayment(payment: PaymentDoc): Promise<void>;
  listPayments(merchantId: string): Promise<PaymentDoc[]>;

  getUnallocatedIncome(merchantId: string, recordId: string): Promise<UnallocatedIncomeDoc | null>;
  setUnallocatedIncome(rec: UnallocatedIncomeDoc): Promise<void>;
  listUnallocatedIncomes(merchantId: string): Promise<UnallocatedIncomeDoc[]>;

  setCashDifference(diff: CashDifferenceDoc): Promise<void>;
  listCashDifferences(merchantId: string): Promise<CashDifferenceDoc[]>;

  // Suppliers, Purchasing & Expenses
  getSupplier(merchantId: string, supplierId: string): Promise<SupplierDoc | null>;
  setSupplier(supplier: SupplierDoc): Promise<void>;
  listSuppliers(merchantId: string): Promise<SupplierDoc[]>;

  getPurchase(merchantId: string, purchaseId: string): Promise<PurchaseDoc | null>;
  setPurchase(purchase: PurchaseDoc): Promise<void>;
  listPurchases(merchantId: string): Promise<PurchaseDoc[]>;

  listPurchaseItems(merchantId: string, purchaseId?: string): Promise<PurchaseItemDoc[]>;
  setPurchaseItem(item: PurchaseItemDoc): Promise<void>;
  deletePurchaseItemsForPurchase(merchantId: string, purchaseId: string): Promise<void>;

  getGoodsReceipt(merchantId: string, receiptId: string): Promise<GoodsReceiptDoc | null>;
  setGoodsReceipt(receipt: GoodsReceiptDoc): Promise<void>;
  listGoodsReceipts(merchantId: string): Promise<GoodsReceiptDoc[]>;

  getExpenseCategory(merchantId: string, categoryId: string): Promise<ExpenseCategoryDoc | null>;
  setExpenseCategory(category: ExpenseCategoryDoc): Promise<void>;
  listExpenseCategories(merchantId: string): Promise<ExpenseCategoryDoc[]>;

  getExpense(merchantId: string, expenseId: string): Promise<ExpenseDoc | null>;
  setExpense(expense: ExpenseDoc): Promise<void>;
  listExpenses(merchantId: string): Promise<ExpenseDoc[]>;
  appendExpenseRevision(rev: ExpenseRevisionDoc): Promise<void>;
  listExpenseRevisions(merchantId: string, expenseId: string): Promise<ExpenseRevisionDoc[]>;

  // Transfers, Summaries & Integrity
  getTransfer(merchantId: string, transferId: string): Promise<TransferDoc | null>;
  setTransfer(transfer: TransferDoc): Promise<void>;
  listTransfers(merchantId: string): Promise<TransferDoc[]>;

  getFinancialSummary(merchantId: string, summaryId: string): Promise<FinancialSummaryDoc | null>;
  setFinancialSummary(summary: FinancialSummaryDoc): Promise<void>;
  listFinancialSummaries(merchantId: string): Promise<FinancialSummaryDoc[]>;

  setIntegrityIssue(issue: IntegrityIssueDoc): Promise<void>;
  listIntegrityIssues(merchantId: string): Promise<IntegrityIssueDoc[]>;
}

export interface OperationsRepository {
  runTransaction<T>(fn: (tx: OperationsTransaction) => Promise<T>): Promise<T>;
}

function emptyMerchantBucket(): MerchantBatch2Collections {
  return {
    units: new Map(),
    categories: new Map(),
    products: new Map(),
    productRevisions: new Map(),
    variants: new Map(),
    aliases: new Map(),
    barcodeIndex: new Map(),
    skuIndex: new Map(),
    movements: new Map(),
    balances: new Map(),
    movementKeys: new Map(),
    stockCounts: new Map(),
    countLines: new Map(),
    stockAdjustments: new Map(),
    sales: new Map(),
    saleItems: new Map(),
    receipts: new Map(),
    returns: new Map(),
    payments: new Map(),
    unallocatedIncomes: new Map(),
    cashDifferences: new Map(),
    suppliers: new Map(),
    purchases: new Map(),
    purchaseItems: new Map(),
    goodsReceipts: new Map(),
    expenseCategories: new Map(),
    expenses: new Map(),
    expenseRevisions: new Map(),
    transfers: new Map(),
    financialSummaries: new Map(),
    operations: new Map(),
    integrityIssues: new Map(),
    settings: null,
    counters: new Map(),
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneBucket(src: MerchantBatch2Collections): MerchantBatch2Collections {
  const copyMap = <K, V>(m: Map<K, V>) =>
    new Map<K, V>(Array.from(m.entries()).map(([k, v]) => [k, clone(v)]));
  return {
    units: copyMap(src.units),
    categories: copyMap(src.categories),
    products: copyMap(src.products),
    productRevisions: copyMap(src.productRevisions),
    variants: copyMap(src.variants),
    aliases: copyMap(src.aliases),
    barcodeIndex: copyMap(src.barcodeIndex),
    skuIndex: copyMap(src.skuIndex),
    movements: copyMap(src.movements),
    balances: copyMap(src.balances),
    movementKeys: copyMap(src.movementKeys),
    stockCounts: copyMap(src.stockCounts),
    countLines: copyMap(src.countLines),
    stockAdjustments: copyMap(src.stockAdjustments),
    sales: copyMap(src.sales),
    saleItems: copyMap(src.saleItems),
    receipts: copyMap(src.receipts),
    returns: copyMap(src.returns),
    payments: copyMap(src.payments),
    unallocatedIncomes: copyMap(src.unallocatedIncomes),
    cashDifferences: copyMap(src.cashDifferences),
    suppliers: copyMap(src.suppliers),
    purchases: copyMap(src.purchases),
    purchaseItems: copyMap(src.purchaseItems),
    goodsReceipts: copyMap(src.goodsReceipts),
    expenseCategories: copyMap(src.expenseCategories),
    expenses: copyMap(src.expenses),
    expenseRevisions: copyMap(src.expenseRevisions),
    transfers: copyMap(src.transfers),
    financialSummaries: copyMap(src.financialSummaries),
    operations: copyMap(src.operations),
    integrityIssues: copyMap(src.integrityIssues),
    settings: src.settings ? clone(src.settings) : null,
    counters: copyMap(src.counters),
  };
}

export function createInMemoryOperationsRepository(foundationStore: InMemoryFoundationData): {
  repo: OperationsRepository;
  batch2Store: Map<string, MerchantBatch2Collections>;
} {
  const batch2Store = new Map<string, MerchantBatch2Collections>();
  // Mutex serializes concurrent transactions cleanly so contentions see committed state
  let txQueue: Promise<unknown> = Promise.resolve();

  const getOrInitBucket = (map: Map<string, MerchantBatch2Collections>, merchantId: string) => {
    let b = map.get(merchantId);
    if (!b) {
      b = emptyMerchantBucket();
      map.set(merchantId, b);
    }
    return b;
  };

  const repo: OperationsRepository = {
    async runTransaction<T>(fn: (tx: OperationsTransaction) => Promise<T>): Promise<T> {
      const execute = async (): Promise<T> => {
        const workingBuckets = new Map<string, MerchantBatch2Collections>();
        for (const [mId, bucket] of batch2Store.entries()) {
          workingBuckets.set(mId, cloneBucket(bucket));
        }
        const workingAuditLogs = new Map(
          Array.from(foundationStore.auditLogs.entries()).map(([k, v]) => [k, clone(v)])
        );

        const bucketFor = (mId: string) => getOrInitBucket(workingBuckets, mId);

        const tx: OperationsTransaction = {
          async getMerchant(merchantId) {
            return clone(foundationStore.merchants.get(merchantId) ?? null);
          },
          async getStore(merchantId, storeId) {
            return clone(foundationStore.stores.get(merchantId)?.get(storeId) ?? null);
          },
          async listStores(merchantId) {
            const m = foundationStore.stores.get(merchantId);
            return m ? Array.from(m.values()).map(clone) : [];
          },
          async getMembership(merchantId, uid) {
            return clone(foundationStore.memberships.get(`${merchantId}_${uid}`) ?? null);
          },
          async appendAuditLog(log) {
            const list = workingAuditLogs.get(log.merchantId) ?? [];
            list.unshift(clone(log));
            workingAuditLogs.set(log.merchantId, list);
          },
          async listAuditLogs(merchantId) {
            return clone(workingAuditLogs.get(merchantId) ?? []);
          },
          async getOperationalSettings(merchantId) {
            return clone(bucketFor(merchantId).settings);
          },
          async setOperationalSettings(settings) {
            bucketFor(settings.merchantId).settings = clone(settings);
          },
          async getCounter(merchantId, counterId) {
            return clone(bucketFor(merchantId).counters.get(counterId) ?? null);
          },
          async setCounter(counter) {
            bucketFor(counter.merchantId).counters.set(counter.counterId, clone(counter));
          },
          async getOperation(merchantId, operationKey) {
            return clone(bucketFor(merchantId).operations.get(operationKey) ?? null);
          },
          async setOperation(op) {
            bucketFor(op.merchantId).operations.set(op.operationKey, clone(op));
          },
          async listOperations(merchantId) {
            return Array.from(bucketFor(merchantId).operations.values()).map(clone);
          },
          async getUnit(merchantId, unitId) {
            return clone(bucketFor(merchantId).units.get(unitId) ?? null);
          },
          async setUnit(unit) {
            bucketFor(unit.merchantId).units.set(unit.unitId, clone(unit));
          },
          async listUnits(merchantId) {
            return Array.from(bucketFor(merchantId).units.values()).map(clone);
          },
          async getCategory(merchantId, categoryId) {
            return clone(bucketFor(merchantId).categories.get(categoryId) ?? null);
          },
          async setCategory(cat) {
            bucketFor(cat.merchantId).categories.set(cat.categoryId, clone(cat));
          },
          async listCategories(merchantId) {
            return Array.from(bucketFor(merchantId).categories.values()).map(clone);
          },
          async getProduct(merchantId, productId) {
            return clone(bucketFor(merchantId).products.get(productId) ?? null);
          },
          async setProduct(product) {
            bucketFor(product.merchantId).products.set(product.productId, clone(product));
          },
          async deleteProduct(merchantId, productId) {
            bucketFor(merchantId).products.delete(productId);
          },
          async listProducts(merchantId) {
            return Array.from(bucketFor(merchantId).products.values()).map(clone);
          },
          async appendProductRevision(rev) {
            const b = bucketFor(rev.merchantId);
            const list = b.productRevisions.get(rev.productId) ?? [];
            list.push(clone(rev));
            b.productRevisions.set(rev.productId, list);
          },
          async listProductRevisions(merchantId, productId) {
            return clone(bucketFor(merchantId).productRevisions.get(productId) ?? []);
          },
          async getVariant(merchantId, variantId) {
            return clone(bucketFor(merchantId).variants.get(variantId) ?? null);
          },
          async setVariant(variant) {
            bucketFor(variant.merchantId).variants.set(variant.variantId, clone(variant));
          },
          async deleteVariant(merchantId, variantId) {
            bucketFor(merchantId).variants.delete(variantId);
          },
          async listVariants(merchantId, productId) {
            const all = Array.from(bucketFor(merchantId).variants.values());
            return (productId ? all.filter((v) => v.productId === productId) : all).map(clone);
          },
          async getAlias(merchantId, aliasId) {
            return clone(bucketFor(merchantId).aliases.get(aliasId) ?? null);
          },
          async setAlias(alias) {
            bucketFor(alias.merchantId).aliases.set(alias.aliasId, clone(alias));
          },
          async deleteAlias(merchantId, aliasId) {
            bucketFor(merchantId).aliases.delete(aliasId);
          },
          async listAliases(merchantId, productId) {
            const all = Array.from(bucketFor(merchantId).aliases.values());
            return (productId ? all.filter((a) => a.productId === productId) : all).map(clone);
          },
          async getBarcodeEntry(merchantId, codeKey) {
            return clone(bucketFor(merchantId).barcodeIndex.get(codeKey) ?? null);
          },
          async setBarcodeEntry(entry) {
            bucketFor(entry.merchantId).barcodeIndex.set(entry.codeKey, clone(entry));
          },
          async deleteBarcodeEntry(merchantId, codeKey) {
            bucketFor(merchantId).barcodeIndex.delete(codeKey);
          },
          async getSkuEntry(merchantId, codeKey) {
            return clone(bucketFor(merchantId).skuIndex.get(codeKey) ?? null);
          },
          async setSkuEntry(entry) {
            bucketFor(entry.merchantId).skuIndex.set(entry.codeKey, clone(entry));
          },
          async deleteSkuEntry(merchantId, codeKey) {
            bucketFor(merchantId).skuIndex.delete(codeKey);
          },
          async getMovement(merchantId, movementId) {
            return clone(bucketFor(merchantId).movements.get(movementId) ?? null);
          },
          async setMovement(movement) {
            bucketFor(movement.merchantId).movements.set(movement.movementId, clone(movement));
          },
          async listMovements(merchantId) {
            return Array.from(bucketFor(merchantId).movements.values()).map(clone);
          },
          async getBalance(merchantId, balanceId) {
            return clone(bucketFor(merchantId).balances.get(balanceId) ?? null);
          },
          async setBalance(balance) {
            bucketFor(balance.merchantId).balances.set(balance.balanceId, clone(balance));
          },
          async listBalances(merchantId) {
            return Array.from(bucketFor(merchantId).balances.values()).map(clone);
          },
          async getMovementKey(merchantId, keyId) {
            return clone(bucketFor(merchantId).movementKeys.get(keyId) ?? null);
          },
          async createMovementKey(guard) {
            const b = bucketFor(guard.merchantId);
            if (b.movementKeys.has(guard.keyId)) {
              throw new Error(`DUPLICATE_MOVEMENT_KEY:${guard.keyId}`);
            }
            b.movementKeys.set(guard.keyId, clone(guard));
          },
          async getStockCount(merchantId, countId) {
            return clone(bucketFor(merchantId).stockCounts.get(countId) ?? null);
          },
          async setStockCount(count) {
            bucketFor(count.merchantId).stockCounts.set(count.countId, clone(count));
          },
          async listStockCounts(merchantId) {
            return Array.from(bucketFor(merchantId).stockCounts.values()).map(clone);
          },
          async listCountLines(merchantId, countId) {
            return clone(bucketFor(merchantId).countLines.get(countId) ?? []);
          },
          async setCountLine(line) {
            const b = bucketFor(line.merchantId);
            const list = b.countLines.get(line.countId) ?? [];
            const idx = list.findIndex((l) => l.lineId === line.lineId);
            if (idx >= 0) list[idx] = clone(line);
            else list.push(clone(line));
            b.countLines.set(line.countId, list);
          },
          async getStockAdjustment(merchantId, adjustmentId) {
            return clone(bucketFor(merchantId).stockAdjustments.get(adjustmentId) ?? null);
          },
          async setStockAdjustment(adj) {
            bucketFor(adj.merchantId).stockAdjustments.set(adj.adjustmentId, clone(adj));
          },
          async listStockAdjustments(merchantId) {
            return Array.from(bucketFor(merchantId).stockAdjustments.values()).map(clone);
          },
          async getSale(merchantId, saleId) {
            return clone(bucketFor(merchantId).sales.get(saleId) ?? null);
          },
          async setSale(sale) {
            bucketFor(sale.merchantId).sales.set(sale.saleId, clone(sale));
          },
          async listSales(merchantId) {
            return Array.from(bucketFor(merchantId).sales.values()).map(clone);
          },
          async listSaleItems(merchantId, saleId) {
            const all = Array.from(bucketFor(merchantId).saleItems.values());
            return (saleId ? all.filter((i) => i.saleId === saleId) : all).map(clone);
          },
          async setSaleItem(item) {
            bucketFor(item.merchantId).saleItems.set(item.itemId, clone(item));
          },
          async deleteSaleItemsForSale(merchantId, saleId) {
            const m = bucketFor(merchantId).saleItems;
            for (const [id, item] of m.entries()) {
              if (item.saleId === saleId) m.delete(id);
            }
          },
          async getReceipt(merchantId, saleId) {
            const all = Array.from(bucketFor(merchantId).receipts.values());
            return clone(all.find((r) => r.saleId === saleId) ?? null);
          },
          async setReceipt(receipt) {
            bucketFor(receipt.merchantId).receipts.set(receipt.receiptId, clone(receipt));
          },
          async getReturn(merchantId, returnId) {
            return clone(bucketFor(merchantId).returns.get(returnId) ?? null);
          },
          async setReturn(ret) {
            bucketFor(ret.merchantId).returns.set(ret.returnId, clone(ret));
          },
          async listReturns(merchantId) {
            return Array.from(bucketFor(merchantId).returns.values()).map(clone);
          },
          async getPayment(merchantId, paymentId) {
            return clone(bucketFor(merchantId).payments.get(paymentId) ?? null);
          },
          async setPayment(payment) {
            bucketFor(payment.merchantId).payments.set(payment.paymentId, clone(payment));
          },
          async listPayments(merchantId) {
            return Array.from(bucketFor(merchantId).payments.values()).map(clone);
          },
          async getUnallocatedIncome(merchantId, recordId) {
            return clone(bucketFor(merchantId).unallocatedIncomes.get(recordId) ?? null);
          },
          async setUnallocatedIncome(rec) {
            bucketFor(rec.merchantId).unallocatedIncomes.set(rec.recordId, clone(rec));
          },
          async listUnallocatedIncomes(merchantId) {
            return Array.from(bucketFor(merchantId).unallocatedIncomes.values()).map(clone);
          },
          async setCashDifference(diff) {
            bucketFor(diff.merchantId).cashDifferences.set(diff.differenceId, clone(diff));
          },
          async listCashDifferences(merchantId) {
            return Array.from(bucketFor(merchantId).cashDifferences.values()).map(clone);
          },
          async getSupplier(merchantId, supplierId) {
            return clone(bucketFor(merchantId).suppliers.get(supplierId) ?? null);
          },
          async setSupplier(sup) {
            bucketFor(sup.merchantId).suppliers.set(sup.supplierId, clone(sup));
          },
          async listSuppliers(merchantId) {
            return Array.from(bucketFor(merchantId).suppliers.values()).map(clone);
          },
          async getPurchase(merchantId, purchaseId) {
            return clone(bucketFor(merchantId).purchases.get(purchaseId) ?? null);
          },
          async setPurchase(purchase) {
            bucketFor(purchase.merchantId).purchases.set(purchase.purchaseId, clone(purchase));
          },
          async listPurchases(merchantId) {
            return Array.from(bucketFor(merchantId).purchases.values()).map(clone);
          },
          async listPurchaseItems(merchantId, purchaseId) {
            const all = Array.from(bucketFor(merchantId).purchaseItems.values());
            return (purchaseId ? all.filter((i) => i.purchaseId === purchaseId) : all).map(clone);
          },
          async setPurchaseItem(item) {
            bucketFor(item.merchantId).purchaseItems.set(item.itemId, clone(item));
          },
          async deletePurchaseItemsForPurchase(merchantId, purchaseId) {
            const m = bucketFor(merchantId).purchaseItems;
            for (const [id, item] of m.entries()) {
              if (item.purchaseId === purchaseId) m.delete(id);
            }
          },
          async getGoodsReceipt(merchantId, receiptId) {
            return clone(bucketFor(merchantId).goodsReceipts.get(receiptId) ?? null);
          },
          async setGoodsReceipt(receipt) {
            bucketFor(receipt.merchantId).goodsReceipts.set(receipt.receiptId, clone(receipt));
          },
          async listGoodsReceipts(merchantId) {
            return Array.from(bucketFor(merchantId).goodsReceipts.values()).map(clone);
          },
          async getExpenseCategory(merchantId, categoryId) {
            return clone(bucketFor(merchantId).expenseCategories.get(categoryId) ?? null);
          },
          async setExpenseCategory(category) {
            bucketFor(category.merchantId).expenseCategories.set(category.categoryId, clone(category));
          },
          async listExpenseCategories(merchantId) {
            return Array.from(bucketFor(merchantId).expenseCategories.values()).map(clone);
          },
          async getExpense(merchantId, expenseId) {
            return clone(bucketFor(merchantId).expenses.get(expenseId) ?? null);
          },
          async setExpense(expense) {
            bucketFor(expense.merchantId).expenses.set(expense.expenseId, clone(expense));
          },
          async listExpenses(merchantId) {
            return Array.from(bucketFor(merchantId).expenses.values()).map(clone);
          },
          async appendExpenseRevision(rev) {
            const b = bucketFor(rev.merchantId);
            const list = b.expenseRevisions.get(rev.expenseId) ?? [];
            list.push(clone(rev));
            b.expenseRevisions.set(rev.expenseId, list);
          },
          async listExpenseRevisions(merchantId, expenseId) {
            return clone(bucketFor(merchantId).expenseRevisions.get(expenseId) ?? []);
          },
          async getTransfer(merchantId, transferId) {
            return clone(bucketFor(merchantId).transfers.get(transferId) ?? null);
          },
          async setTransfer(transfer) {
            bucketFor(transfer.merchantId).transfers.set(transfer.transferId, clone(transfer));
          },
          async listTransfers(merchantId) {
            return Array.from(bucketFor(merchantId).transfers.values()).map(clone);
          },
          async getFinancialSummary(merchantId, summaryId) {
            return clone(bucketFor(merchantId).financialSummaries.get(summaryId) ?? null);
          },
          async setFinancialSummary(summary) {
            bucketFor(summary.merchantId).financialSummaries.set(summary.summaryId, clone(summary));
          },
          async listFinancialSummaries(merchantId) {
            return Array.from(bucketFor(merchantId).financialSummaries.values()).map(clone);
          },
          async setIntegrityIssue(issue) {
            bucketFor(issue.merchantId).integrityIssues.set(issue.issueId, clone(issue));
          },
          async listIntegrityIssues(merchantId) {
            return Array.from(bucketFor(merchantId).integrityIssues.values()).map(clone);
          },
        };

        const result = await fn(tx);

        // Atomic commit into persistent in-memory store
        batch2Store.clear();
        for (const [mId, bucket] of workingBuckets.entries()) {
          batch2Store.set(mId, bucket);
        }
        foundationStore.auditLogs = workingAuditLogs;

        return result;
      };

      const runPromise = txQueue.then(execute, execute);
      txQueue = runPromise.catch(() => undefined);
      return runPromise;
    },
  };

  return { repo, batch2Store };
}
