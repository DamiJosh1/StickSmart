// Firebase Cloud Functions v2 Callable Entrypoint Reference (Deployable Production Target)
// Reuses exact cohesive StickSmartFoundationService without duplicating business logic.

import { AppDomainError, okResponse } from '../../src/shared';
import { createFirestoreAdminRepository } from '../../backend/firestoreAdminRepository';
import { createFirestoreAdminOperationsRepository } from '../../backend/firestoreAdminOperationsRepository';
import { StickSmartOperationsService } from '../../backend/services/batch2Service';
import type { Batch2CallerContext } from '../../backend/services/batch2Helpers';
import {
  StickSmartFoundationService,
  type AuthCallerContext,
} from '../../backend/services/foundationHandlers';

export interface CallableRequestLike<T = unknown> {
  auth?: {
    uid: string;
    token?: {
      email?: string;
      email_verified?: boolean;
      name?: string;
      auth_time?: number;
    };
  } | null;
  data: T;
}

function extractCaller(req: CallableRequestLike): AuthCallerContext {
  if (!req.auth?.uid) {
    throw new AppDomainError('UNAUTHENTICATED', 'Authentication is required.');
  }
  return {
    uid: req.auth.uid,
    email: (req.auth.token?.email ?? '').toLowerCase(),
    emailVerified: Boolean(req.auth.token?.email_verified),
    displayName: req.auth.token?.name,
    source: 'function',
  };
}

function extractBatch2Caller(req: CallableRequestLike): Batch2CallerContext {
  const base = extractCaller(req);
  return {
    ...base,
    recentAuthTimestampMs:
      typeof req.auth?.token?.auth_time === 'number'
        ? req.auth.token.auth_time * 1000
        : undefined,
  };
}

function wrapCallable<T>(fn: (service: StickSmartFoundationService, caller: AuthCallerContext, data: unknown) => Promise<T>) {
  return async (req: CallableRequestLike) => {
    try {
      const caller = extractCaller(req);
      const service = new StickSmartFoundationService(createFirestoreAdminRepository());
      const result = await fn(service, caller, req.data);
      return okResponse(result);
    } catch (err) {
      if (err instanceof AppDomainError) {
        return err.toResponse();
      }
      return new AppDomainError('INTERNAL_ERROR', 'Request could not be completed.').toResponse();
    }
  };
}

function wrapOpsCallable(operationName: string) {
  return async (req: CallableRequestLike) => {
    try {
      const caller = extractBatch2Caller(req);
      const opsService = new StickSmartOperationsService(
        createFirestoreAdminOperationsRepository()
      );
      const result = await opsService.executeOperation(operationName, caller, req.data);
      return okResponse(result);
    } catch (err) {
      if (err instanceof AppDomainError) {
        return err.toResponse();
      }
      return new AppDomainError('INTERNAL_ERROR', 'Request could not be completed.').toResponse();
    }
  };
}

export const callableHandlers = {
  // Batch 1 Foundation
  registerOrSyncUserProfile: wrapCallable((s, c) => s.registerOrSyncUserProfile(c)),
  updateUserProfile: wrapCallable((s, c, d) => s.updateUserProfile(c, d)),
  saveOnboardingDraft: wrapCallable((s, c, d) => s.saveOnboardingDraft(c, d)),
  createBusiness: wrapCallable((s, c, d) => s.createBusiness(c, d)),
  updateBusinessProfile: wrapCallable((s, c, d) => s.updateBusinessProfile(c, d)),
  createStore: wrapCallable((s, c, d) => s.createStore(c, d)),
  updateStore: wrapCallable((s, c, d) => s.updateStore(c, d)),
  archiveStore: wrapCallable((s, c, d) => s.archiveStore(c, d)),
  inviteStaff: wrapCallable((s, c, d) => s.inviteStaff(c, d)),
  acceptInvitation: wrapCallable((s, c, d) => s.acceptInvitation(c, d)),
  revokeInvitation: wrapCallable((s, c, d) => s.revokeInvitation(c, d)),
  changeMemberRole: wrapCallable((s, c, d) => s.changeMemberRole(c, d)),
  suspendOrRemoveMember: wrapCallable((s, c, d) => s.suspendOrRemoveMember(c, d)),
  transferOwnership: wrapCallable((s, c, d) => s.transferOwnership(c, d)),
  deactivateAccount: wrapCallable((s, c) => s.deactivateAccount(c)),
  requestAccountDeletion: wrapCallable((s, c, d) => s.requestAccountDeletion(c, d)),

  // Batch 2 Catalogue & Inventory
  createUnit: wrapOpsCallable('createUnit'),
  listUnits: wrapOpsCallable('listUnits'),
  createCategory: wrapOpsCallable('createCategory'),
  listCategories: wrapOpsCallable('listCategories'),
  createProduct: wrapOpsCallable('createProduct'),
  updateProduct: wrapOpsCallable('updateProduct'),
  archiveProduct: wrapOpsCallable('archiveProduct'),
  restoreProduct: wrapOpsCallable('restoreProduct'),
  deleteProduct: wrapOpsCallable('deleteProduct'),
  mergeProducts: wrapOpsCallable('mergeProducts'),
  listProducts: wrapOpsCallable('listProducts'),
  searchByCode: wrapOpsCallable('searchByCode'),
  configureUnitConversion: wrapOpsCallable('configureUnitConversion'),
  createVariant: wrapOpsCallable('createVariant'),
  updateVariant: wrapOpsCallable('updateVariant'),
  addProductAlias: wrapOpsCallable('addProductAlias'),
  recordOpeningStock: wrapOpsCallable('recordOpeningStock'),
  recordOpeningStockBulk: wrapOpsCallable('recordOpeningStockBulk'),
  getStockBalance: wrapOpsCallable('getStockBalance'),
  listStockBalances: wrapOpsCallable('listStockBalances'),
  listMovements: wrapOpsCallable('listMovements'),
  requestStockAdjustment: wrapOpsCallable('requestStockAdjustment'),
  approveStockAdjustment: wrapOpsCallable('approveStockAdjustment'),
  createStockCount: wrapOpsCallable('createStockCount'),
  recordCountLine: wrapOpsCallable('recordCountLine'),
  completeStockCount: wrapOpsCallable('completeStockCount'),
  reconcileBalance: wrapOpsCallable('reconcileBalance'),
  rebuildBalance: wrapOpsCallable('rebuildBalance'),
  createTransferDraft: wrapOpsCallable('createTransferDraft'),
  dispatchTransfer: wrapOpsCallable('dispatchTransfer'),
  receiveTransfer: wrapOpsCallable('receiveTransfer'),
  resolveTransferDiscrepancy: wrapOpsCallable('resolveTransferDiscrepancy'),
  cancelTransfer: wrapOpsCallable('cancelTransfer'),

  // Batch 2 Sales, AI Parser, Payments & Period Locks
  parseSaleText: wrapOpsCallable('parseSaleText'),
  createSaleDraft: wrapOpsCallable('createSaleDraft'),
  updateSaleDraft: wrapOpsCallable('updateSaleDraft'),
  confirmSale: wrapOpsCallable('confirmSale'),
  quickSale: wrapOpsCallable('quickSale'),
  recordSale: wrapOpsCallable('recordSale'),
  cancelDraftSale: wrapOpsCallable('cancelDraftSale'),
  createEndOfDayCatchUp: wrapOpsCallable('createEndOfDayCatchUp'),
  allocateUnallocatedIncome: wrapOpsCallable('allocateUnallocatedIncome'),
  recordPayment: wrapOpsCallable('recordPayment'),
  createSaleReturn: wrapOpsCallable('createSaleReturn'),
  voidSale: wrapOpsCallable('voidSale'),
  getSale: wrapOpsCallable('getSale'),
  listSales: wrapOpsCallable('listSales'),
  getReceipt: wrapOpsCallable('getReceipt'),
  reconcilePayments: wrapOpsCallable('reconcilePayments'),
  recordCashDifference: wrapOpsCallable('recordCashDifference'),
  getOperationResult: wrapOpsCallable('getOperationResult'),
  lockPeriod: wrapOpsCallable('lockPeriod'),
  unlockPeriod: wrapOpsCallable('unlockPeriod'),
  updateOperationalSettings: wrapOpsCallable('updateOperationalSettings'),

  // Batch 2 Purchasing, Suppliers, Expenses & Reports
  createSupplier: wrapOpsCallable('createSupplier'),
  updateSupplier: wrapOpsCallable('updateSupplier'),
  archiveSupplier: wrapOpsCallable('archiveSupplier'),
  restoreSupplier: wrapOpsCallable('restoreSupplier'),
  listSuppliers: wrapOpsCallable('listSuppliers'),
  getSupplierStatement: wrapOpsCallable('getSupplierStatement'),
  createPurchase: wrapOpsCallable('createPurchase'),
  updatePurchase: wrapOpsCallable('updatePurchase'),
  receiveGoods: wrapOpsCallable('receiveGoods'),
  closePurchaseShort: wrapOpsCallable('closePurchaseShort'),
  createPurchaseReturn: wrapOpsCallable('createPurchaseReturn'),
  reverseGoodsReceipt: wrapOpsCallable('reverseGoodsReceipt'),
  recordSupplierPayment: wrapOpsCallable('recordSupplierPayment'),
  manageExpenseCategory: wrapOpsCallable('manageExpenseCategory'),
  createExpense: wrapOpsCallable('createExpense'),
  updateExpense: wrapOpsCallable('updateExpense'),
  reverseExpense: wrapOpsCallable('reverseExpense'),
  archiveExpense: wrapOpsCallable('archiveExpense'),
  getBusinessSummary: wrapOpsCallable('getBusinessSummary'),
  getFinancialReport: wrapOpsCallable('getFinancialReport'),
  rebuildSummary: wrapOpsCallable('rebuildSummary'),
  exportReport: wrapOpsCallable('exportReport'),
  verifySaleInvariants: wrapOpsCallable('verifySaleInvariants'),
};

