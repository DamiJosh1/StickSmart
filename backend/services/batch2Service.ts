// Unified Batch 2 Business Operations Facade & Router
// Exposes all Batch 2 contracts across Catalogue, Inventory, Sales, AI Drafts, Purchasing, Suppliers, Expenses & Reports.

import { AppDomainError } from '../../src/shared';
import type { OperationsRepository } from '../operationsRepository';
import type { Batch2CallerContext } from './batch2Helpers';
import { Batch2CatalogueService } from './catalogueService';
import { GeminiSaleParserService, type GeminiSaleExtractor } from './geminiParser';
import { Batch2InventoryService } from './inventoryService';
import { Batch2PurchasingExpenseService } from './purchasingExpenseService';
import { Batch2SalesService } from './salesService';
import { Batch2SummaryReportsService } from './summaryReportsService';

export class StickSmartOperationsService {
  public readonly catalogue: Batch2CatalogueService;
  public readonly inventory: Batch2InventoryService;
  public readonly parser: GeminiSaleParserService;
  public readonly sales: Batch2SalesService;
  public readonly purchasing: Batch2PurchasingExpenseService;
  public readonly reports: Batch2SummaryReportsService;

  constructor(repo: OperationsRepository, geminiExtractor?: GeminiSaleExtractor) {
    this.catalogue = new Batch2CatalogueService(repo);
    this.inventory = new Batch2InventoryService(repo);
    this.parser = new GeminiSaleParserService(repo, geminiExtractor);
    this.sales = new Batch2SalesService(repo);
    this.purchasing = new Batch2PurchasingExpenseService(repo);
    this.reports = new Batch2SummaryReportsService(repo);
  }

  // Catalogue shortcuts
  createUnit = (c: Batch2CallerContext, d: unknown) => this.catalogue.createUnit(c, d);
  listUnits = (c: Batch2CallerContext, mId: string | { merchantId: string }) =>
    this.catalogue.listUnits(c, typeof mId === 'string' ? mId : mId?.merchantId);
  createCategory = (c: Batch2CallerContext, d: unknown) => this.catalogue.createCategory(c, d);
  listCategories = (c: Batch2CallerContext, mId: string | { merchantId: string }) =>
    this.catalogue.listCategories(c, typeof mId === 'string' ? mId : mId?.merchantId);
  createProduct = (c: Batch2CallerContext, d: unknown) => this.catalogue.createProduct(c, d);
  updateProduct = (c: Batch2CallerContext, d: unknown) => this.catalogue.updateProduct(c, d);
  archiveOrRestoreProduct = (c: Batch2CallerContext, d: unknown) =>
    this.catalogue.archiveOrRestoreProduct(c, d);
  mergeProducts = (c: Batch2CallerContext, d: unknown) => this.catalogue.mergeProducts(c, d);
  listProducts = (c: Batch2CallerContext, d: unknown) => this.catalogue.listProducts(c, d);
  searchByCode = (c: Batch2CallerContext, d: unknown) => this.catalogue.searchByCode(c, d);
  configureUnitConversion = (c: Batch2CallerContext, d: unknown) =>
    this.catalogue.configureUnitConversion(c, d);
  createVariant = (c: Batch2CallerContext, d: unknown) => this.catalogue.createVariant(c, d);
  updateVariant = (c: Batch2CallerContext, d: unknown) => this.catalogue.updateVariant(c, d);
  addProductAlias = (c: Batch2CallerContext, d: unknown) => this.catalogue.addProductAlias(c, d);

  // Inventory shortcuts
  recordOpeningStock = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.recordOpeningStock(c, d);
  recordOpeningStockBulk = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.recordOpeningStockBulk(c, d);
  getStockBalance = (c: Batch2CallerContext, d: unknown) => this.inventory.getStockBalance(c, d);
  listStockBalances = (c: Batch2CallerContext, d: unknown) => this.inventory.listStockBalances(c, d);
  listMovements = (c: Batch2CallerContext, d: unknown) => this.inventory.listMovements(c, d);
  requestStockAdjustment = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.requestStockAdjustment(c, d);
  approveStockAdjustment = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.approveStockAdjustment(c, d);
  createStockCount = (c: Batch2CallerContext, d: unknown) => this.inventory.createStockCount(c, d);
  recordCountLine = (c: Batch2CallerContext, d: unknown) => this.inventory.recordCountLine(c, d);
  completeStockCount = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.completeStockCount(c, d);
  reconcileBalance = (c: Batch2CallerContext, d: unknown) => this.inventory.reconcileBalance(c, d);
  rebuildBalance = (c: Batch2CallerContext, d: unknown) => this.inventory.rebuildBalance(c, d);
  createTransferDraft = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.createTransferDraft(c, d);
  dispatchTransfer = (c: Batch2CallerContext, d: unknown) => this.inventory.dispatchTransfer(c, d);
  receiveTransfer = (c: Batch2CallerContext, d: unknown) => this.inventory.receiveTransfer(c, d);
  resolveTransferDiscrepancy = (c: Batch2CallerContext, d: unknown) =>
    this.inventory.resolveTransferDiscrepancy(c, d);
  cancelTransfer = (c: Batch2CallerContext, d: unknown) => this.inventory.cancelTransfer(c, d);

  // Sales, AI Parser, Payments & Period Locks
  parseSaleText = (c: Batch2CallerContext, d: unknown) => this.parser.parseSaleText(c, d);
  createOrUpdateSaleDraft = (c: Batch2CallerContext, d: unknown) =>
    this.sales.createOrUpdateSaleDraft(c, d);
  confirmSale = (c: Batch2CallerContext, d: unknown) => this.sales.confirmSale(c, d);
  quickSale = (c: Batch2CallerContext, d: unknown) => this.sales.quickSale(c, d);
  recordSale = (c: Batch2CallerContext, d: unknown) => this.sales.quickSale(c, d);
  cancelDraftSale = (c: Batch2CallerContext, d: unknown) => this.sales.cancelDraftSale(c, d);
  createEndOfDayCatchUp = (c: Batch2CallerContext, d: unknown) =>
    this.sales.createEndOfDayCatchUp(c, d);
  allocateUnallocatedIncome = (c: Batch2CallerContext, d: unknown) =>
    this.sales.allocateUnallocatedIncome(c, d);
  recordPayment = (c: Batch2CallerContext, d: unknown) => this.sales.recordPayment(c, d);
  createSaleReturn = (c: Batch2CallerContext, d: unknown) => this.sales.createSaleReturn(c, d);
  voidSale = (c: Batch2CallerContext, d: unknown) => this.sales.voidSale(c, d);
  getSale = (c: Batch2CallerContext, d: unknown) => this.sales.getSale(c, d);
  listSales = (c: Batch2CallerContext, d: unknown) => this.sales.listSales(c, d);
  getReceipt = (c: Batch2CallerContext, d: unknown) => this.sales.getReceipt(c, d);
  reconcilePayments = (c: Batch2CallerContext, d: unknown) => this.sales.reconcilePayments(c, d);
  recordCashDifference = (c: Batch2CallerContext, d: unknown) =>
    this.sales.recordCashDifference(c, d);
  getOperationResult = (c: Batch2CallerContext, d: unknown) => this.sales.getOperationResult(c, d);
  lockOrUnlockPeriod = (c: Batch2CallerContext, d: unknown) => this.sales.lockOrUnlockPeriod(c, d);
  updateOperationalSettings = (c: Batch2CallerContext, d: unknown) =>
    this.sales.updateOperationalSettings(c, d);

  // Purchasing, Suppliers & Expenses
  createSupplier = (c: Batch2CallerContext, d: unknown) => this.purchasing.createSupplier(c, d);
  updateSupplier = (c: Batch2CallerContext, d: unknown) => this.purchasing.updateSupplier(c, d);
  archiveOrRestoreSupplier = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.archiveOrRestoreSupplier(c, d);
  listSuppliers = (c: Batch2CallerContext, d: unknown) => this.purchasing.listSuppliers(c, d);
  getSupplierStatement = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.getSupplierStatement(c, d);
  createOrUpdatePurchase = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.createOrUpdatePurchase(c, d);
  receiveGoods = (c: Batch2CallerContext, d: unknown) => this.purchasing.receiveGoods(c, d);
  closePurchaseShort = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.closePurchaseShort(c, d);
  createPurchaseReturn = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.createPurchaseReturn(c, d);
  reverseGoodsReceipt = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.reverseGoodsReceipt(c, d);
  recordSupplierPayment = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.recordSupplierPayment(c, d);
  manageExpenseCategory = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.manageExpenseCategory(c, d);
  createExpense = (c: Batch2CallerContext, d: unknown) => this.purchasing.createExpense(c, d);
  updateExpense = (c: Batch2CallerContext, d: unknown) => this.purchasing.updateExpense(c, d);
  reverseOrArchiveExpense = (c: Batch2CallerContext, d: unknown) =>
    this.purchasing.reverseOrArchiveExpense(c, d);

  // Daily Business Calculator, Reports, Summaries & Invariants
  getBusinessSummary = (c: Batch2CallerContext, d: unknown) => this.reports.getBusinessSummary(c, d);
  getFinancialReport = (c: Batch2CallerContext, d: unknown) => this.reports.getFinancialReport(c, d);
  rebuildSummary = (c: Batch2CallerContext, d: unknown) => this.reports.rebuildSummary(c, d);
  exportReport = (c: Batch2CallerContext, d: unknown) => this.reports.exportReport(c, d);
  verifySaleInvariants = (c: Batch2CallerContext, d: string | { merchantId: string }) =>
    this.reports.verifySaleInvariants(c, typeof d === 'string' ? d : d?.merchantId);

  async executeOperation(
    operationName: string,
    caller: Batch2CallerContext,
    payload: unknown
  ): Promise<unknown> {
    const cleanName = operationName.replace(/_v\d+$/i, '');
    const map: Record<string, (c: Batch2CallerContext, d: any) => Promise<unknown>> = {
      createUnit: this.createUnit,
      listUnits: this.listUnits,
      createCategory: this.createCategory,
      listCategories: this.listCategories,
      createProduct: this.createProduct,
      updateProduct: this.updateProduct,
      archiveProduct: (c, d) => this.archiveOrRestoreProduct(c, { ...(d as object), action: 'archive' }),
      restoreProduct: (c, d) => this.archiveOrRestoreProduct(c, { ...(d as object), action: 'restore' }),
      deleteProduct: (c, d) => this.archiveOrRestoreProduct(c, { ...(d as object), action: 'delete' }),
      archiveOrRestoreProduct: this.archiveOrRestoreProduct,
      mergeProducts: this.mergeProducts,
      listProducts: this.listProducts,
      searchByCode: this.searchByCode,
      configureUnitConversion: this.configureUnitConversion,
      createVariant: this.createVariant,
      updateVariant: this.updateVariant,
      addProductAlias: this.addProductAlias,
      recordOpeningStock: this.recordOpeningStock,
      recordOpeningStockBulk: this.recordOpeningStockBulk,
      getStockBalance: this.getStockBalance,
      listStockBalances: this.listStockBalances,
      listMovements: this.listMovements,
      requestStockAdjustment: this.requestStockAdjustment,
      approveStockAdjustment: this.approveStockAdjustment,
      createStockCount: this.createStockCount,
      recordCountLine: this.recordCountLine,
      completeStockCount: this.completeStockCount,
      reconcileBalance: this.reconcileBalance,
      rebuildBalance: this.rebuildBalance,
      createTransferDraft: this.createTransferDraft,
      dispatchTransfer: this.dispatchTransfer,
      receiveTransfer: this.receiveTransfer,
      resolveTransferDiscrepancy: this.resolveTransferDiscrepancy,
      cancelTransfer: this.cancelTransfer,
      parseSaleText: this.parseSaleText,
      createSaleDraft: this.createOrUpdateSaleDraft,
      updateSaleDraft: this.createOrUpdateSaleDraft,
      createOrUpdateSaleDraft: this.createOrUpdateSaleDraft,
      confirmSale: this.confirmSale,
      quickSale: this.quickSale,
      recordSale: this.recordSale,
      cancelDraftSale: this.cancelDraftSale,
      createEndOfDayCatchUp: this.createEndOfDayCatchUp,
      allocateUnallocatedIncome: this.allocateUnallocatedIncome,
      recordPayment: this.recordPayment,
      createSaleReturn: this.createSaleReturn,
      voidSale: this.voidSale,
      getSale: this.getSale,
      listSales: this.listSales,
      getReceipt: this.getReceipt,
      reconcilePayments: this.reconcilePayments,
      recordCashDifference: this.recordCashDifference,
      getOperationResult: this.getOperationResult,
      lockPeriod: (c, d) => this.lockOrUnlockPeriod(c, { ...(d as object), action: 'lock' }),
      unlockPeriod: (c, d) => this.lockOrUnlockPeriod(c, { ...(d as object), action: 'unlock' }),
      lockOrUnlockPeriod: this.lockOrUnlockPeriod,
      updateOperationalSettings: this.updateOperationalSettings,
      createSupplier: this.createSupplier,
      updateSupplier: this.updateSupplier,
      archiveSupplier: (c, d) => this.archiveOrRestoreSupplier(c, { ...(d as object), action: 'archive' }),
      restoreSupplier: (c, d) => this.archiveOrRestoreSupplier(c, { ...(d as object), action: 'restore' }),
      archiveOrRestoreSupplier: this.archiveOrRestoreSupplier,
      listSuppliers: this.listSuppliers,
      getSupplierStatement: this.getSupplierStatement,
      createPurchase: this.createOrUpdatePurchase,
      updatePurchase: this.createOrUpdatePurchase,
      createOrUpdatePurchase: this.createOrUpdatePurchase,
      receiveGoods: this.receiveGoods,
      closePurchaseShort: this.closePurchaseShort,
      createPurchaseReturn: this.createPurchaseReturn,
      reverseGoodsReceipt: this.reverseGoodsReceipt,
      recordSupplierPayment: this.recordSupplierPayment,
      manageExpenseCategory: this.manageExpenseCategory,
      createExpense: this.createExpense,
      updateExpense: this.updateExpense,
      reverseExpense: (c, d) => this.reverseOrArchiveExpense(c, { ...(d as object), action: 'reverse' }),
      archiveExpense: (c, d) => this.reverseOrArchiveExpense(c, { ...(d as object), action: 'archive' }),
      reverseOrArchiveExpense: this.reverseOrArchiveExpense,
      getBusinessSummary: this.getBusinessSummary,
      getFinancialReport: this.getFinancialReport,
      rebuildSummary: this.rebuildSummary,
      exportReport: this.exportReport,
      verifySaleInvariants: this.verifySaleInvariants,
    };

    const handler = map[cleanName];
    if (!handler) {
      throw new AppDomainError('NOT_FOUND', `Unknown business operation "${operationName}".`);
    }
    return handler(caller, payload);
  }
}
