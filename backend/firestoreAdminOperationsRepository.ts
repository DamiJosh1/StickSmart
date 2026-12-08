// Admin SDK Transactional OperationsRepository for Cloud Functions v2 / Cloud Run

import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json';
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
import type { OperationsRepository, OperationsTransaction } from './operationsRepository';

function getAdminDb(): Firestore {
  const app =
    getApps().length > 0 ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
  const dbId = firebaseConfig.firestoreDatabaseId;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

function serialize<T>(docData: FirebaseFirestore.DocumentData | undefined): T | null {
  if (!docData) return null;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docData)) {
    if (v instanceof Timestamp) {
      copy[k] = v.toDate().toISOString();
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      copy[k] = serialize(v as FirebaseFirestore.DocumentData);
    } else {
      copy[k] = v;
    }
  }
  return copy as T;
}

export function createFirestoreAdminOperationsRepository(): OperationsRepository {
  const db = getAdminDb();

  return {
    async runTransaction<T>(fn: (tx: OperationsTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (fsTx) => {
        const readDoc = async <R>(path: string): Promise<R | null> => {
          const snap = await fsTx.get(db.doc(path));
          return snap.exists ? serialize<R>(snap.data()) : null;
        };

        const readCol = async <R>(path: string): Promise<R[]> => {
          const snap = await fsTx.get(db.collection(path));
          return snap.docs.map((d) => serialize<R>(d.data())!);
        };

        const tx: OperationsTransaction = {
          getMerchant: (mId) => readDoc<MerchantDoc>(`merchants/${mId}`),
          getStore: (mId, sId) => readDoc<StoreDoc>(`merchants/${mId}/stores/${sId}`),
          listStores: (mId) => readCol<StoreDoc>(`merchants/${mId}/stores`),
          getMembership: (mId, uid) => readDoc<MembershipDoc>(`memberships/${mId}_${uid}`),
          appendAuditLog: async (log: AuditLogDoc) => {
            fsTx.set(db.doc(`merchants/${log.merchantId}/audit_logs/${log.logId}`), log);
          },
          listAuditLogs: (mId) => readCol<AuditLogDoc>(`merchants/${mId}/audit_logs`),

          getOperationalSettings: (mId) =>
            readDoc<MerchantOperationalSettingsDoc>(`merchants/${mId}/operational_settings/default`),
          setOperationalSettings: async (settings) => {
            fsTx.set(
              db.doc(`merchants/${settings.merchantId}/operational_settings/default`),
              settings
            );
          },
          getCounter: (mId, cId) => readDoc<StoreCounterDoc>(`merchants/${mId}/counters/${cId}`),
          setCounter: async (counter) => {
            fsTx.set(db.doc(`merchants/${counter.merchantId}/counters/${counter.counterId}`), counter);
          },

          getOperation: (mId, key) => readDoc<OperationJournalDoc>(`merchants/${mId}/operations/${key}`),
          setOperation: async (op) => {
            fsTx.set(db.doc(`merchants/${op.merchantId}/operations/${op.operationKey}`), op);
          },
          listOperations: (mId) => readCol<OperationJournalDoc>(`merchants/${mId}/operations`),

          getUnit: (mId, id) => readDoc<UnitDoc>(`merchants/${mId}/units/${id}`),
          setUnit: async (u) => {
            fsTx.set(db.doc(`merchants/${u.merchantId}/units/${u.unitId}`), u);
          },
          listUnits: (mId) => readCol<UnitDoc>(`merchants/${mId}/units`),

          getCategory: (mId, id) => readDoc<CategoryDoc>(`merchants/${mId}/categories/${id}`),
          setCategory: async (c) => {
            fsTx.set(db.doc(`merchants/${c.merchantId}/categories/${c.categoryId}`), c);
          },
          listCategories: (mId) => readCol<CategoryDoc>(`merchants/${mId}/categories`),

          getProduct: (mId, id) => readDoc<ProductDoc>(`merchants/${mId}/products/${id}`),
          setProduct: async (p) => {
            fsTx.set(db.doc(`merchants/${p.merchantId}/products/${p.productId}`), p);
          },
          deleteProduct: async (mId, id) => {
            fsTx.delete(db.doc(`merchants/${mId}/products/${id}`));
          },
          listProducts: (mId) => readCol<ProductDoc>(`merchants/${mId}/products`),
          appendProductRevision: async (rev: ProductRevisionDoc) => {
            fsTx.set(
              db.doc(`merchants/${rev.merchantId}/products/${rev.productId}/revisions/${rev.revisionId}`),
              rev
            );
          },
          listProductRevisions: (mId, pId) =>
            readCol<ProductRevisionDoc>(`merchants/${mId}/products/${pId}/revisions`),

          getVariant: (mId, id) => readDoc<ProductVariantDoc>(`merchants/${mId}/product_variants/${id}`),
          setVariant: async (v) => {
            fsTx.set(db.doc(`merchants/${v.merchantId}/product_variants/${v.variantId}`), v);
          },
          deleteVariant: async (mId, id) => {
            fsTx.delete(db.doc(`merchants/${mId}/product_variants/${id}`));
          },
          listVariants: async (mId, productId) => {
            if (!productId) return readCol<ProductVariantDoc>(`merchants/${mId}/product_variants`);
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/product_variants`).where('productId', '==', productId)
            );
            return snap.docs.map((d) => serialize<ProductVariantDoc>(d.data())!);
          },

          getAlias: (mId, id) => readDoc<ProductAliasDoc>(`merchants/${mId}/product_aliases/${id}`),
          setAlias: async (a) => {
            fsTx.set(db.doc(`merchants/${a.merchantId}/product_aliases/${a.aliasId}`), a);
          },
          deleteAlias: async (mId, id) => {
            fsTx.delete(db.doc(`merchants/${mId}/product_aliases/${id}`));
          },
          listAliases: async (mId, productId) => {
            if (!productId) return readCol<ProductAliasDoc>(`merchants/${mId}/product_aliases`);
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/product_aliases`).where('productId', '==', productId)
            );
            return snap.docs.map((d) => serialize<ProductAliasDoc>(d.data())!);
          },

          getBarcodeEntry: (mId, k) => readDoc<CodeIndexEntry>(`merchants/${mId}/barcode_index/${k}`),
          setBarcodeEntry: async (e) => {
            fsTx.set(db.doc(`merchants/${e.merchantId}/barcode_index/${e.codeKey}`), e);
          },
          deleteBarcodeEntry: async (mId, k) => {
            fsTx.delete(db.doc(`merchants/${mId}/barcode_index/${k}`));
          },

          getSkuEntry: (mId, k) => readDoc<CodeIndexEntry>(`merchants/${mId}/sku_index/${k}`),
          setSkuEntry: async (e) => {
            fsTx.set(db.doc(`merchants/${e.merchantId}/sku_index/${e.codeKey}`), e);
          },
          deleteSkuEntry: async (mId, k) => {
            fsTx.delete(db.doc(`merchants/${mId}/sku_index/${k}`));
          },

          getMovement: (mId, id) => readDoc<InventoryMovementDoc>(`merchants/${mId}/inventory_movements/${id}`),
          setMovement: async (m) => {
            fsTx.set(db.doc(`merchants/${m.merchantId}/inventory_movements/${m.movementId}`), m);
          },
          listMovements: (mId) => readCol<InventoryMovementDoc>(`merchants/${mId}/inventory_movements`),

          getBalance: (mId, id) => readDoc<StockBalanceDoc>(`merchants/${mId}/stock_balances/${id}`),
          setBalance: async (b) => {
            fsTx.set(db.doc(`merchants/${b.merchantId}/stock_balances/${b.balanceId}`), b);
          },
          listBalances: (mId) => readCol<StockBalanceDoc>(`merchants/${mId}/stock_balances`),

          getMovementKey: (mId, k) => readDoc<MovementKeyGuardDoc>(`merchants/${mId}/movement_keys/${k}`),
          createMovementKey: async (guard) => {
            fsTx.create(db.doc(`merchants/${guard.merchantId}/movement_keys/${guard.keyId}`), guard);
          },

          getStockCount: (mId, id) => readDoc<StockCountDoc>(`merchants/${mId}/stock_counts/${id}`),
          setStockCount: async (c) => {
            fsTx.set(db.doc(`merchants/${c.merchantId}/stock_counts/${c.countId}`), c);
          },
          listStockCounts: (mId) => readCol<StockCountDoc>(`merchants/${mId}/stock_counts`),
          listCountLines: (mId, cId) =>
            readCol<StockCountLineDoc>(`merchants/${mId}/stock_counts/${cId}/count_lines`),
          setCountLine: async (line) => {
            fsTx.set(
              db.doc(`merchants/${line.merchantId}/stock_counts/${line.countId}/count_lines/${line.lineId}`),
              line
            );
          },

          getStockAdjustment: (mId, id) =>
            readDoc<StockAdjustmentDoc>(`merchants/${mId}/stock_adjustments/${id}`),
          setStockAdjustment: async (adj) => {
            fsTx.set(db.doc(`merchants/${adj.merchantId}/stock_adjustments/${adj.adjustmentId}`), adj);
          },
          listStockAdjustments: (mId) => readCol<StockAdjustmentDoc>(`merchants/${mId}/stock_adjustments`),

          getSale: (mId, id) => readDoc<SaleDoc>(`merchants/${mId}/sales/${id}`),
          setSale: async (s) => {
            fsTx.set(db.doc(`merchants/${s.merchantId}/sales/${s.saleId}`), s);
          },
          listSales: (mId) => readCol<SaleDoc>(`merchants/${mId}/sales`),

          listSaleItems: async (mId, saleId) => {
            if (!saleId) return readCol<SaleItemDoc>(`merchants/${mId}/sale_items`);
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/sale_items`).where('saleId', '==', saleId)
            );
            return snap.docs.map((d) => serialize<SaleItemDoc>(d.data())!);
          },
          setSaleItem: async (item) => {
            fsTx.set(db.doc(`merchants/${item.merchantId}/sale_items/${item.itemId}`), item);
          },
          deleteSaleItemsForSale: async (mId, saleId) => {
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/sale_items`).where('saleId', '==', saleId)
            );
            for (const docSnap of snap.docs) {
              fsTx.delete(docSnap.ref);
            }
          },

          getReceipt: async (mId, saleId) => {
            const snap = await fsTx.get(db.collection(`merchants/${mId}/sales/${saleId}/receipts`).limit(1));
            if (snap.empty) return null;
            return serialize<SaleReceiptDoc>(snap.docs[0].data());
          },
          setReceipt: async (r) => {
            fsTx.set(db.doc(`merchants/${r.merchantId}/sales/${r.saleId}/receipts/${r.receiptId}`), r);
          },

          getReturn: (mId, id) => readDoc<ReturnDoc>(`merchants/${mId}/returns/${id}`),
          setReturn: async (r) => {
            fsTx.set(db.doc(`merchants/${r.merchantId}/returns/${r.returnId}`), r);
          },
          listReturns: (mId) => readCol<ReturnDoc>(`merchants/${mId}/returns`),

          getPayment: (mId, id) => readDoc<PaymentDoc>(`merchants/${mId}/payments/${id}`),
          setPayment: async (p) => {
            fsTx.set(db.doc(`merchants/${p.merchantId}/payments/${p.paymentId}`), p);
          },
          listPayments: (mId) => readCol<PaymentDoc>(`merchants/${mId}/payments`),

          getUnallocatedIncome: (mId, id) =>
            readDoc<UnallocatedIncomeDoc>(`merchants/${mId}/unallocated_incomes/${id}`),
          setUnallocatedIncome: async (u) => {
            fsTx.set(db.doc(`merchants/${u.merchantId}/unallocated_incomes/${u.recordId}`), u);
          },
          listUnallocatedIncomes: (mId) =>
            readCol<UnallocatedIncomeDoc>(`merchants/${mId}/unallocated_incomes`),

          setCashDifference: async (d) => {
            fsTx.set(db.doc(`merchants/${d.merchantId}/cash_differences/${d.differenceId}`), d);
          },
          listCashDifferences: (mId) => readCol<CashDifferenceDoc>(`merchants/${mId}/cash_differences`),

          getSupplier: (mId, id) => readDoc<SupplierDoc>(`merchants/${mId}/suppliers/${id}`),
          setSupplier: async (s) => {
            fsTx.set(db.doc(`merchants/${s.merchantId}/suppliers/${s.supplierId}`), s);
          },
          listSuppliers: (mId) => readCol<SupplierDoc>(`merchants/${mId}/suppliers`),

          getPurchase: (mId, id) => readDoc<PurchaseDoc>(`merchants/${mId}/purchases/${id}`),
          setPurchase: async (p) => {
            fsTx.set(db.doc(`merchants/${p.merchantId}/purchases/${p.purchaseId}`), p);
          },
          listPurchases: (mId) => readCol<PurchaseDoc>(`merchants/${mId}/purchases`),

          listPurchaseItems: async (mId, purchaseId) => {
            if (!purchaseId) return readCol<PurchaseItemDoc>(`merchants/${mId}/purchase_items`);
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/purchase_items`).where('purchaseId', '==', purchaseId)
            );
            return snap.docs.map((d) => serialize<PurchaseItemDoc>(d.data())!);
          },
          setPurchaseItem: async (item) => {
            fsTx.set(db.doc(`merchants/${item.merchantId}/purchase_items/${item.itemId}`), item);
          },
          deletePurchaseItemsForPurchase: async (mId, purchaseId) => {
            const snap = await fsTx.get(
              db.collection(`merchants/${mId}/purchase_items`).where('purchaseId', '==', purchaseId)
            );
            for (const docSnap of snap.docs) {
              fsTx.delete(docSnap.ref);
            }
          },

          getGoodsReceipt: (mId, id) => readDoc<GoodsReceiptDoc>(`merchants/${mId}/goods_receipts/${id}`),
          setGoodsReceipt: async (r) => {
            fsTx.set(db.doc(`merchants/${r.merchantId}/goods_receipts/${r.receiptId}`), r);
          },
          listGoodsReceipts: (mId) => readCol<GoodsReceiptDoc>(`merchants/${mId}/goods_receipts`),

          getExpenseCategory: (mId, id) =>
            readDoc<ExpenseCategoryDoc>(`merchants/${mId}/expense_categories/${id}`),
          setExpenseCategory: async (c) => {
            fsTx.set(db.doc(`merchants/${c.merchantId}/expense_categories/${c.categoryId}`), c);
          },
          listExpenseCategories: (mId) => readCol<ExpenseCategoryDoc>(`merchants/${mId}/expense_categories`),

          getExpense: (mId, id) => readDoc<ExpenseDoc>(`merchants/${mId}/expenses/${id}`),
          setExpense: async (e) => {
            fsTx.set(db.doc(`merchants/${e.merchantId}/expenses/${e.expenseId}`), e);
          },
          listExpenses: (mId) => readCol<ExpenseDoc>(`merchants/${mId}/expenses`),
          appendExpenseRevision: async (rev) => {
            fsTx.set(
              db.doc(`merchants/${rev.merchantId}/expenses/${rev.expenseId}/revisions/${rev.revisionId}`),
              rev
            );
          },
          listExpenseRevisions: (mId, eId) =>
            readCol<ExpenseRevisionDoc>(`merchants/${mId}/expenses/${eId}/revisions`),

          getTransfer: (mId, id) => readDoc<TransferDoc>(`merchants/${mId}/transfers/${id}`),
          setTransfer: async (t) => {
            fsTx.set(db.doc(`merchants/${t.merchantId}/transfers/${t.transferId}`), t);
          },
          listTransfers: (mId) => readCol<TransferDoc>(`merchants/${mId}/transfers`),

          getFinancialSummary: (mId, id) =>
            readDoc<FinancialSummaryDoc>(`merchants/${mId}/financial_summaries/${id}`),
          setFinancialSummary: async (s) => {
            fsTx.set(db.doc(`merchants/${s.merchantId}/financial_summaries/${s.summaryId}`), s);
          },
          listFinancialSummaries: (mId) => readCol<FinancialSummaryDoc>(`merchants/${mId}/financial_summaries`),

          setIntegrityIssue: async (i) => {
            fsTx.set(db.doc(`merchants/${i.merchantId}/integrity_issues/${i.issueId}`), i);
          },
          listIntegrityIssues: (mId) => readCol<IntegrityIssueDoc>(`merchants/${mId}/integrity_issues`),
        };

        return fn(tx);
      });
    },
  };
}
