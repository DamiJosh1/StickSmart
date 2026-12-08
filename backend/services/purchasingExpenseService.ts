// Batch 2 Purchasing, Goods Receipts, Suppliers & Operating Expenses Engine
// Enforces PDF Pages 21-24, 29, 38-39, 48.

import { z } from 'zod';
import {
  AppDomainError,
  COST_MICRO_SCALE,
  ClosePurchaseShortSchema,
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  CreateOrUpdatePurchaseSchema,
  CreatePurchaseReturnSchema,
  CreateSupplierSchema,
  PERMISSION_KEYS,
  ReceiveGoodsSchema,
  RecordPaymentSchema,
  UpdateExpenseSchema,
  allocateProportionalCosts,
  computeBusinessDate,
  computeExactQuantityBase,
  computeLineGrossMinor,
  createReferenceId,
  hasAnyEffectivePermission,
  normalizeSearchText,
  parseStrictInput,
  roundHalfUp,
  type AppWarning,
  type CostStatus,
  type ExpenseCategoryDoc,
  type ExpenseDoc,
  type ExpenseRevisionDoc,
  type GoodsReceiptDoc,
  type GoodsReceiptLineDoc,
  type PaymentDoc,
  type PaymentStatus,
  type PurchaseDoc,
  type PurchaseItemDoc,
  type ReturnDoc,
  type ReturnLineDoc,
  type StockBalanceDoc,
  type SupplierDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { OperationsRepository } from '../operationsRepository';
import {
  allocateNextNumber,
  applyMovementAndBalance,
  canMemberAccessStore,
  canViewFinance,
  checkIdempotencyJournal,
  computeEffectiveCostMicroFromMinor,
  decodeCursor,
  encodeCursor,
  formatMutationResponse,
  loadAuthorizedContext,
  makeOperationKey,
  resolveEffectiveNegativeStockPolicy,
  validateOccurredAtAndPeriod,
  writeCompletedOperationJournal,
  type Batch2CallerContext,
} from './batch2Helpers';

const UpdateSupplierSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    supplierId: z.string().trim().min(1).max(128),
    expectedVersion: z.number().int().min(1),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    contactPerson: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(32).optional(),
    email: z.string().trim().email().max(254).optional(),
    address: z.string().trim().max(240).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

const ArchiveRestoreSupplierSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    supplierId: z.string().trim().min(1).max(128),
    action: z.enum(['archive', 'restore']),
    acknowledgeBalance: z.boolean().optional(),
  })
  .strict();

const ListSuppliersSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    status: z.enum(['active', 'archived']).optional(),
    query: z.string().trim().max(120).optional(),
    withBalanceOnly: z.boolean().optional(),
    pageSize: z.number().int().min(1).max(100).default(25),
    cursor: z.string().max(256).optional(),
  })
  .strict();

const GetSupplierStatementSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    supplierId: z.string().trim().min(1).max(128),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

const ReverseGoodsReceiptSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    receiptId: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().trim().min(8).max(160),
    reason: z.string().trim().min(2).max(240),
    approveNegativeBalance: z.boolean().optional(),
  })
  .strict();

const ReverseOrArchiveExpenseSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    expenseId: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
    action: z.enum(['reverse', 'archive']),
    reason: z.string().trim().max(240).optional(),
  })
  .strict();

function derivePurchasePaymentStatus(totalMinor: number, paidMinor: number): PaymentStatus {
  if (paidMinor <= 0) return 'unpaid';
  if (paidMinor < totalMinor) return 'partial';
  return 'paid';
}

function validateStoragePathPrefixes(
  paths: string[] | undefined,
  requiredPrefix: string,
  label: string
) {
  if (!paths) return;
  for (const p of paths) {
    if (!p.startsWith(requiredPrefix)) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        `${label} must live under "${requiredPrefix}".`
      );
    }
  }
}

export class Batch2PurchasingExpenseService {
  constructor(private readonly repo: OperationsRepository) {}

  // ==================== SUPPLIERS ====================

  async createSupplier(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateSupplierSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_MANAGE, PERMISSION_KEYS.SUPPLIERS_MANAGE],
      });

      const opKey = makeOperationKey('createSupplier', ctx.merchant.merchantId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { supplier: SupplierDoc }).supplier.supplierId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const normalizedName = normalizeSearchText(input.name);
      const existingSuppliers = await tx.listSuppliers(ctx.merchant.merchantId);
      const dupes = existingSuppliers.filter(
        (s) => s.status === 'active' && s.normalizedName === normalizedName
      );
      const warnings: AppWarning[] = dupes.length > 0
        ? [
            {
              code: 'DUPLICATE_NAME',
              message: `Another supplier already uses the name "${input.name}".`,
              details: { matches: dupes.map((d) => ({ supplierId: d.supplierId, name: d.name })) },
            },
          ]
        : [];

      const supplierDoc: SupplierDoc = {
        supplierId: createReferenceId('sup'),
        merchantId: ctx.merchant.merchantId,
        name: input.name,
        normalizedName,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email,
        address: input.address,
        businessDetails: input.businessDetails,
        paymentTerms: input.paymentTerms,
        notes: input.notes,
        status: 'active',
        balanceMinor: 0,
        unallocatedCreditMinor: 0,
        purchaseCount: 0,
        lastPurchaseAt: null,
        archivedAt: null,
        archivedBy: null,
        version: 1,
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };
      await tx.setSupplier(supplierDoc);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'supplier.create',
          targetCollection: 'suppliers',
          targetId: supplierDoc.supplierId,
          summary: `Created supplier "${supplierDoc.name}".`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { supplier: supplierDoc };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createSupplier',
        scopeIds: { supplierId: supplierDoc.supplierId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: supplierDoc.supplierId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async updateSupplier(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(UpdateSupplierSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_MANAGE, PERMISSION_KEYS.SUPPLIERS_MANAGE],
      });

      const sup = await tx.getSupplier(ctx.merchant.merchantId, input.supplierId);
      if (!sup) throw new AppDomainError('NOT_FOUND', 'Supplier not found.');
      if (sup.version !== input.expectedVersion) {
        throw new AppDomainError('CONFLICT', 'Supplier was updated by another user. Refresh and retry.');
      }

      const updated: SupplierDoc = {
        ...sup,
        ...(input.name !== undefined
          ? { name: input.name, normalizedName: normalizeSearchText(input.name) }
          : {}),
        ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        version: sup.version + 1,
        updatedAt: now,
      };
      await tx.setSupplier(updated);

      return formatMutationResponse({
        resourceId: sup.supplierId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { supplier: updated },
      });
    });
  }

  async archiveOrRestoreSupplier(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ArchiveRestoreSupplierSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_MANAGE, PERMISSION_KEYS.SUPPLIERS_MANAGE],
      });
      const sup = await tx.getSupplier(ctx.merchant.merchantId, input.supplierId);
      if (!sup) throw new AppDomainError('NOT_FOUND', 'Supplier not found.');

      if (input.action === 'archive') {
        if (sup.balanceMinor > 0 && !input.acknowledgeBalance) {
          throw new AppDomainError(
            'OPEN_BALANCE_ACK_REQUIRED',
            `Supplier has an outstanding payable balance (${sup.balanceMinor}). Set acknowledgeBalance = true to archive.`
          );
        }
        const archived: SupplierDoc = {
          ...sup,
          status: 'archived',
          archivedAt: now,
          archivedBy: ctx.caller.uid,
          version: sup.version + 1,
          updatedAt: now,
        };
        await tx.setSupplier(archived);
        return formatMutationResponse({
          resourceId: sup.supplierId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { supplier: archived },
        });
      }

      const restored: SupplierDoc = {
        ...sup,
        status: 'active',
        archivedAt: null,
        archivedBy: null,
        version: sup.version + 1,
        updatedAt: now,
      };
      await tx.setSupplier(restored);
      return formatMutationResponse({
        resourceId: sup.supplierId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { supplier: restored },
      });
    });
  }

  async listSuppliers(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ListSuppliersSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_VIEW, PERMISSION_KEYS.SUPPLIERS_MANAGE],
      });
      const allowFinance = canViewFinance(ctx.membership);
      let rows = await tx.listSuppliers(ctx.merchant.merchantId);

      if (input.status) rows = rows.filter((s) => s.status === input.status);
      if (input.withBalanceOnly) rows = rows.filter((s) => s.balanceMinor > 0);
      if (input.query) {
        const needle = normalizeSearchText(input.query);
        rows = rows.filter((s) => s.normalizedName.includes(needle));
      }

      rows.sort((a, b) => a.normalizedName.localeCompare(b.normalizedName) || a.supplierId.localeCompare(b.supplierId));
      const decoded = decodeCursor(input.cursor);
      let startIdx = 0;
      if (decoded) {
        startIdx = rows.findIndex((r) => r.normalizedName === decoded.s && r.supplierId === decoded.id);
        startIdx = startIdx >= 0 ? startIdx + 1 : 0;
      }
      const page = rows.slice(startIdx, startIdx + input.pageSize).map((s) =>
        allowFinance
          ? s
          : { ...s, balanceMinor: 0, unallocatedCreditMinor: 0 }
      );
      const last = rows[startIdx + page.length - 1];
      const nextCursor =
        startIdx + input.pageSize < rows.length && last
          ? encodeCursor(last.normalizedName, last.supplierId)
          : null;

      return { requestId: ctx.caller.requestId, suppliers: page, nextCursor };
    });
  }

  async getSupplierStatement(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetSupplierStatementSchema, rawInput);
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_VIEW],
      });
      if (!canViewFinance(ctx.membership)) {
        throw new AppDomainError(
          'FORBIDDEN',
          'Viewing supplier financial statements requires finance.view permission.'
        );
      }

      const supplier = await tx.getSupplier(ctx.merchant.merchantId, input.supplierId);
      if (!supplier) {
        throw new AppDomainError('NOT_FOUND', 'Supplier not found.');
      }

      const [allPurchases, allReceipts, allPayments] = await Promise.all([
        tx.listPurchases(ctx.merchant.merchantId),
        tx.listGoodsReceipts(ctx.merchant.merchantId),
        tx.listPayments(ctx.merchant.merchantId),
      ]);

      let purchases = allPurchases.filter(
        (p) => p.supplierId === supplier.supplierId && p.status !== 'cancelled' && p.status !== 'draft'
      );
      let receipts = allReceipts.filter(
        (r) => r.supplierId === supplier.supplierId && r.status === 'posted'
      );
      let payments = allPayments.filter(
        (p) => p.supplierId === supplier.supplierId && p.status === 'posted'
      );

      if (input.fromDate) {
        purchases = purchases.filter((p) => p.businessDate >= input.fromDate!);
        receipts = receipts.filter((r) => r.businessDate >= input.fromDate!);
        payments = payments.filter((p) => p.businessDate >= input.fromDate!);
      }
      if (input.toDate) {
        purchases = purchases.filter((p) => p.businessDate <= input.toDate!);
        receipts = receipts.filter((r) => r.businessDate <= input.toDate!);
        payments = payments.filter((p) => p.businessDate <= input.toDate!);
      }

      const timeline: Array<{
        occurredAt: string;
        type: 'purchase' | 'payment' | 'refund';
        documentId: string;
        reference: string;
        debitMinor: number;
        creditMinor: number;
        runningBalanceMinor: number;
      }> = [];

      for (const p of purchases) {
        timeline.push({
          occurredAt: p.occurredAt,
          type: 'purchase',
          documentId: p.purchaseId,
          reference: p.invoiceNumber ?? p.purchaseNumber,
          debitMinor: p.totalMinor,
          creditMinor: 0,
          runningBalanceMinor: 0,
        });
      }
      for (const pay of payments) {
        timeline.push({
          occurredAt: pay.occurredAt,
          type: pay.direction === 'out' ? 'payment' : 'refund',
          documentId: pay.paymentId,
          reference: pay.reference ?? pay.method,
          debitMinor: pay.direction === 'in' ? pay.amountMinor : 0,
          creditMinor: pay.direction === 'out' ? pay.amountMinor : 0,
          runningBalanceMinor: 0,
        });
      }

      timeline.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
      let running = 0;
      for (const row of timeline) {
        running += row.debitMinor - row.creditMinor;
        row.runningBalanceMinor = running;
      }

      return {
        requestId: ctx.caller.requestId,
        supplier,
        receipts,
        statement: timeline,
        closingBalanceMinor: running,
      };
    });
  }

  // ==================== PURCHASES & GOODS RECEIPTS ====================

  async createOrUpdatePurchase(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateOrUpdatePurchaseSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_CREATE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });

      const opKey = makeOperationKey(
        'createOrUpdatePurchase',
        input.purchaseId ?? input.storeId,
        input.idempotencyKey
      );
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { purchase: PurchaseDoc }).purchase.purchaseId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const existing = input.purchaseId
        ? await tx.getPurchase(ctx.merchant.merchantId, input.purchaseId)
        : null;
      if (input.purchaseId && !existing) {
        throw new AppDomainError('NOT_FOUND', 'Purchase not found.');
      }
      if (existing) {
        if (existing.receivedStatus !== 'unreceived') {
          throw new AppDomainError(
            'CONFLICT',
            'Purchases that already have goods receipts cannot be rewritten.'
          );
        }
        if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
          throw new AppDomainError('CONFLICT', 'Purchase was modified concurrently.');
        }
      }

      let supplier: SupplierDoc | null = null;
      if (input.supplierId) {
        supplier = await tx.getSupplier(ctx.merchant.merchantId, input.supplierId);
        if (!supplier) {
          throw new AppDomainError('NOT_FOUND', 'Supplier not found in this business.');
        }
        if (supplier.status === 'archived') {
          throw new AppDomainError('SUPPLIER_ARCHIVED', `Supplier "${supplier.name}" is archived.`);
        }
      } else if (!input.supplierName) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Provide either an active supplierId or supplierName.'
        );
      }

      const warnings: AppWarning[] = [];
      if (input.invoiceNumber && supplier) {
        const allPurchases = await tx.listPurchases(ctx.merchant.merchantId);
        const dupInv = allPurchases.find(
          (p) =>
            p.purchaseId !== existing?.purchaseId &&
            p.status !== 'cancelled' &&
            p.supplierId === supplier!.supplierId &&
            p.invoiceNumber?.toLowerCase() === input.invoiceNumber!.toLowerCase()
        );
        if (dupInv) {
          warnings.push({
            code: 'DUPLICATE_INVOICE',
            message: `Invoice number "${input.invoiceNumber}" already exists on purchase ${dupInv.purchaseNumber} for "${supplier.name}".`,
            details: { existingPurchaseId: dupInv.purchaseId },
          });
          if (!input.acknowledgeDuplicateInvoice) {
            throw new AppDomainError(
              'CONFLICT',
              `Duplicate supplier invoice "${input.invoiceNumber}" detected. Re-submit with acknowledgeDuplicateInvoice = true if intended.`,
              { details: { warningCode: 'DUPLICATE_INVOICE', existingPurchaseId: dupInv.purchaseId } }
            );
          }
        }
      }

      if (input.invoiceAttachmentPaths && supplier) {
        validateStoragePathPrefixes(
          input.invoiceAttachmentPaths,
          `merchants/${ctx.merchant.merchantId}/suppliers/${supplier.supplierId}/invoices/`,
          'Invoice attachment'
        );
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });
      warnings.push(...timeMeta.warnings);

      const purchaseId = existing?.purchaseId ?? createReferenceId('pur');
      const purchaseNumber =
        existing?.purchaseNumber ??
        (await allocateNextNumber(tx, ctx.merchant.merchantId, ctx.store!.storeId, 'purchase', now));

      const preparedLines: Array<{
        itemId: string;
        variantId: string;
        productId: string;
        nameSnapshot: string;
        variantLabelSnapshot: string;
        quantityEntered: number;
        unitId: string;
        unitName: string;
        factorToBase: number;
        quantityBase: number;
        unitCostMinor: number;
        isFreeOfCharge: boolean;
        lineDiscountMinor: number;
        lineTotalMinor: number;
      }> = [];

      for (const l of input.lines) {
        const variant = await tx.getVariant(ctx.merchant.merchantId, l.variantId);
        const product = variant ? await tx.getProduct(ctx.merchant.merchantId, variant.productId) : null;
        if (!variant || !product) {
          throw new AppDomainError('NOT_FOUND', `Variant "${l.variantId}" not found.`);
        }
        if (product.status === 'archived' || variant.status === 'archived') {
          throw new AppDomainError('VALIDATION_FAILED', `Product "${product.name}" is archived.`);
        }
        if (product.storeScope === 'selected_stores' && !product.allowedStoreIds.includes(ctx.store!.storeId)) {
          throw new AppDomainError('FORBIDDEN_STORE', `Product "${product.name}" is not allowed at this store.`);
        }

        const conv = variant.unitConversions.find(
          (c) => c.displayUnitId === l.unitId && c.status === 'active'
        );
        if (!conv) {
          throw new AppDomainError('UNIT_NOT_FOUND', `Unit "${l.unitId}" is not configured for "${product.name}".`);
        }
        if (!conv.confirmedAt) {
          throw new AppDomainError(
            'CONVERSION_UNCONFIRMED',
            `Unit conversion for "${conv.displayUnitName}" must be confirmed before purchasing.`
          );
        }

        if (l.unitCostMinor === 0 && !l.isFreeOfCharge) {
          throw new AppDomainError(
            'VALIDATION_FAILED',
            `Zero cost on "${product.name}" requires isFreeOfCharge = true.`
          );
        }

        const quantityBase = computeExactQuantityBase(l.quantity, conv.factorToBase);
        const grossCost = computeLineGrossMinor(l.unitCostMinor, l.quantity);
        if (l.lineDiscountMinor > grossCost) {
          throw new AppDomainError('VALIDATION_FAILED', 'Line discount cannot exceed gross purchase line cost.');
        }

        preparedLines.push({
          itemId: createReferenceId('pui'),
          variantId: variant.variantId,
          productId: product.productId,
          nameSnapshot: product.name,
          variantLabelSnapshot: variant.label,
          quantityEntered: l.quantity,
          unitId: conv.displayUnitId,
          unitName: conv.displayUnitName,
          factorToBase: conv.factorToBase,
          quantityBase,
          unitCostMinor: l.unitCostMinor,
          isFreeOfCharge: Boolean(l.isFreeOfCharge),
          lineDiscountMinor: l.lineDiscountMinor,
          lineTotalMinor: grossCost - l.lineDiscountMinor,
        });
      }

      const subtotalMinor = preparedLines.reduce((s, l) => s + l.lineTotalMinor, 0);
      if (input.discountMinor > subtotalMinor) {
        throw new AppDomainError('VALIDATION_FAILED', 'Purchase discount cannot exceed subtotal.');
      }

      const additionalCostsMinor = input.additionalCosts.reduce((s, c) => s + c.amountMinor, 0);
      const weights =
        ctx.settings.additionalCostAllocationBasis === 'by_quantity'
          ? preparedLines.map((l) => l.quantityBase)
          : preparedLines.map((l) => l.lineTotalMinor);
      const extraAllocations = allocateProportionalCosts(additionalCostsMinor, weights);

      const itemDocs: PurchaseItemDoc[] = preparedLines.map((l, idx) => {
        const extra = extraAllocations[idx] ?? 0;
        const effectiveCostMinor = l.lineTotalMinor + extra;
        const effectiveMicro =
          l.isFreeOfCharge && l.lineTotalMinor === 0 && extra === 0
            ? 0
            : roundHalfUp(
                BigInt(effectiveCostMinor) * BigInt(COST_MICRO_SCALE),
                BigInt(l.quantityBase)
              );

        return {
          itemId: l.itemId,
          merchantId: ctx.merchant.merchantId,
          purchaseId,
          storeId: ctx.store!.storeId,
          productId: l.productId,
          variantId: l.variantId,
          nameSnapshot: l.nameSnapshot,
          variantLabelSnapshot: l.variantLabelSnapshot,
          quantityOrdered: l.quantityEntered,
          unitOrderedId: l.unitId,
          unitSnapshot: l.unitName,
          conversionFactorSnapshot: l.factorToBase,
          quantityOrderedBase: l.quantityBase,
          unitCostMinor: l.unitCostMinor,
          isFreeOfCharge: l.isFreeOfCharge,
          lineDiscountMinor: l.lineDiscountMinor,
          lineTotalMinor: l.lineTotalMinor,
          allocatedAdditionalCostMinor: extra,
          effectiveCostMicroPerBase: effectiveMicro,
          quantityReceivedBase: 0,
          quantityReturnedBase: 0,
          receivedStatus: 'unreceived',
          occurredAt: timeMeta.occurredAt,
        };
      });

      const totalMinor = subtotalMinor - input.discountMinor + additionalCostsMinor;
      const liabilityActive = Boolean(input.invoiceNumber) || ctx.settings.goodsBoughtBasis === 'invoiced';
      const initialBalanceMinor = input.status === 'ordered' && liabilityActive ? totalMinor : 0;

      const purchaseDoc: PurchaseDoc = {
        purchaseId,
        purchaseNumber,
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        supplierId: supplier?.supplierId ?? null,
        supplierName: supplier?.name ?? input.supplierName!,
        status: input.status,
        receivedStatus: 'unreceived',
        paymentStatus: 'unpaid',
        orderedAt: existing?.orderedAt ?? now,
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        currency: ctx.merchant.currency,
        subtotalMinor,
        discountMinor: input.discountMinor,
        additionalCosts: input.additionalCosts,
        additionalCostsMinor,
        totalMinor,
        paidMinor: 0,
        balanceMinor: initialBalanceMinor,
        invoiceNumber: input.invoiceNumber ?? null,
        invoiceDate: input.invoiceDate ?? null,
        dueDate: input.dueDate ?? null,
        invoiceAttachmentPaths: input.invoiceAttachmentPaths ?? [],
        notes: input.notes,
        createdBy: existing?.createdBy ?? ctx.caller.uid,
        idempotencyKey: input.idempotencyKey,
        version: (existing?.version ?? 0) + 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      if (existing) {
        await tx.deletePurchaseItemsForPurchase(ctx.merchant.merchantId, purchaseId);
      }
      await tx.setPurchase(purchaseDoc);
      for (const pi of itemDocs) {
        await tx.setPurchaseItem(pi);
      }

      if (supplier && input.status === 'ordered' && !existing) {
        await tx.setSupplier({
          ...supplier,
          purchaseCount: supplier.purchaseCount + 1,
          lastPurchaseAt: timeMeta.occurredAt,
          balanceMinor: supplier.balanceMinor + initialBalanceMinor,
          updatedAt: now,
          version: supplier.version + 1,
        });
      }

      const payload = { purchase: purchaseDoc, items: itemDocs };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createOrUpdatePurchase',
        scopeIds: { storeId: ctx.store!.storeId, purchaseId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: purchaseId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async receiveGoods(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReceiveGoodsSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_RECEIVE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });

      const receiptScope = `${input.purchaseId ?? input.storeId}_${input.clientReceiptId}`;
      const opKey = makeOperationKey('receiveGoods', receiptScope, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { receipt: GoodsReceiptDoc }).receipt.receiptId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const existingReceipts = await tx.listGoodsReceipts(ctx.merchant.merchantId);
      const dupReceipt = existingReceipts.find(
        (r) =>
          r.clientReceiptId === input.clientReceiptId &&
          (r.purchaseId ?? null) === (input.purchaseId ?? null) &&
          r.storeId === ctx.store!.storeId
      );
      if (dupReceipt) {
        return formatMutationResponse({
          resourceId: dupReceipt.receiptId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: { receipt: dupReceipt },
        });
      }

      let purchase: PurchaseDoc | null = null;
      let purchaseItems: PurchaseItemDoc[] = [];

      if (input.purchaseId) {
        purchase = await tx.getPurchase(ctx.merchant.merchantId, input.purchaseId);
        if (!purchase) throw new AppDomainError('NOT_FOUND', 'Purchase not found.');
        if (purchase.storeId !== ctx.store!.storeId) {
          throw new AppDomainError('FORBIDDEN_STORE', 'Goods receipt store must match purchase destination store.');
        }
        if (purchase.status === 'cancelled' || purchase.status === 'closed') {
          throw new AppDomainError(
            'PURCHASE_CANCELLED',
            `Cannot receive goods against a ${purchase.status} purchase.`
          );
        }
        purchaseItems = await tx.listPurchaseItems(ctx.merchant.merchantId, purchase.purchaseId);
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.receivedAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const receiptId = createReferenceId('grc');
      if (input.evidencePhotoPaths) {
        validateStoragePathPrefixes(
          input.evidencePhotoPaths,
          `merchants/${ctx.merchant.merchantId}/receipts/`,
          'Receipt evidence photo'
        );
      }

      const receiptLines: GoodsReceiptLineDoc[] = [];
      const balanceCache = new Map<string, StockBalanceDoc | null>();
      const warnings: AppWarning[] = [...timeMeta.warnings];

      // Pre-load balances
      for (const l of input.lines) {
        const bId = `${ctx.store!.storeId}_${l.variantId}`;
        if (!balanceCache.has(bId)) {
          balanceCache.set(bId, await tx.getBalance(ctx.merchant.merchantId, bId));
        }
      }

      let totalAcceptedValueMinor = 0;

      for (let i = 0; i < input.lines.length; i++) {
        const line = input.lines[i];
        const variant = await tx.getVariant(ctx.merchant.merchantId, line.variantId);
        const product = variant ? await tx.getProduct(ctx.merchant.merchantId, variant.productId) : null;
        if (!variant || !product) {
          throw new AppDomainError('NOT_FOUND', `Variant "${line.variantId}" not found.`);
        }
        if (product.status === 'archived' || variant.status === 'archived') {
          throw new AppDomainError('VALIDATION_FAILED', `Product "${product.name}" is archived.`);
        }

        const conv = variant.unitConversions.find(
          (c) => c.displayUnitId === line.unitId && c.status === 'active'
        );
        if (!conv || !conv.confirmedAt) {
          throw new AppDomainError(
            'CONVERSION_UNCONFIRMED',
            `Conversion for unit "${line.unitId}" on "${product.name}" must be confirmed.`
          );
        }

        const qtyAcceptedBase =
          line.quantityReceived > 0 ? computeExactQuantityBase(line.quantityReceived, conv.factorToBase) : 0;
        const qtyRejectedBase =
          line.quantityRejected > 0 ? computeExactQuantityBase(line.quantityRejected, conv.factorToBase) : 0;

        if (qtyAcceptedBase === 0 && qtyRejectedBase === 0) {
          throw new AppDomainError('VALIDATION_FAILED', 'Each receipt line must have accepted or rejected quantity.');
        }

        let matchedItem: PurchaseItemDoc | undefined;
        let overReceived = false;
        let effectiveCostMicroPerBase = 0;
        let unitCostMinor = line.unitCostMinor ?? 0;

        if (purchase) {
          matchedItem = line.purchaseItemId
            ? purchaseItems.find((pi) => pi.itemId === line.purchaseItemId)
            : purchaseItems.find((pi) => pi.variantId === line.variantId);
          if (!matchedItem) {
            throw new AppDomainError('NOT_FOUND', 'Purchase item line not found on this purchase.');
          }
          const outstanding = Math.max(0, matchedItem.quantityOrderedBase - matchedItem.quantityReceivedBase);
          if (qtyAcceptedBase > outstanding) {
            if (!ctx.settings.allowOverReceipt) {
              throw new AppDomainError(
                'OVER_RECEIPT',
                `Received quantity (${qtyAcceptedBase}) exceeds outstanding ordered quantity (${outstanding}) for "${product.name}".`
              );
            }
            overReceived = true;
            warnings.push({
              code: 'OVER_RECEIVED',
              message: `Received ${qtyAcceptedBase} exceeds remaining ${outstanding} for "${product.name}".`,
            });
          }

          if (line.unitCostMinor !== undefined) {
            effectiveCostMicroPerBase = computeEffectiveCostMicroFromMinor(
              computeLineGrossMinor(line.unitCostMinor, line.quantityReceived || 1),
              qtyAcceptedBase || conv.factorToBase
            );
            unitCostMinor = line.unitCostMinor;
          } else {
            effectiveCostMicroPerBase = matchedItem.effectiveCostMicroPerBase;
            unitCostMinor = matchedItem.unitCostMinor;
          }

          matchedItem.quantityReceivedBase += qtyAcceptedBase;
          matchedItem.receivedStatus =
            matchedItem.quantityReceivedBase >= matchedItem.quantityOrderedBase
              ? 'received'
              : matchedItem.quantityReceivedBase > 0
                ? 'partial'
                : 'unreceived';
          await tx.setPurchaseItem(matchedItem);
        } else {
          if (line.unitCostMinor === undefined) {
            throw new AppDomainError(
              'VALIDATION_FAILED',
              'unitCostMinor is required for unplanned receipts without a purchase order.'
            );
          }
          if (line.unitCostMinor === 0 && !line.isFreeOfCharge) {
            throw new AppDomainError(
              'VALIDATION_FAILED',
              'Zero cost receipt requires isFreeOfCharge = true.'
            );
          }
          const lineCost = computeLineGrossMinor(line.unitCostMinor, line.quantityReceived || 1);
          effectiveCostMicroPerBase =
            qtyAcceptedBase > 0 ? computeEffectiveCostMicroFromMinor(lineCost, qtyAcceptedBase) : 0;
        }

        const lineAcceptedValueMinor =
          qtyAcceptedBase > 0
            ? roundHalfUp(BigInt(effectiveCostMicroPerBase) * BigInt(qtyAcceptedBase), BigInt(COST_MICRO_SCALE))
            : 0;
        totalAcceptedValueMinor += lineAcceptedValueMinor;

        let movementId = '';
        if (product.trackStock && qtyAcceptedBase > 0) {
          const bId = `${ctx.store!.storeId}_${variant.variantId}`;
          const currentBal = balanceCache.get(bId) ?? null;
          const costStatus: CostStatus = 'known';

          const mv = await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: ctx.store!.storeId,
            product,
            variant,
            existingBalance: currentBal,
            movementType: 'receipt',
            quantityBaseSigned: qtyAcceptedBase,
            unitCostMicroPerBase: effectiveCostMicroPerBase,
            costStatus,
            recalculateWeightedAverageOnPositiveReceipt: true,
            referenceType: 'goods_receipt',
            referenceId: receiptId,
            referenceLineId: `grl_${i}`,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: input.idempotencyKey,
            movementGuardKey: `rcp_${receiptId}_${i}`,
            occurredAt: timeMeta.occurredAt,
            recordedAt: now,
            businessDate: timeMeta.businessDate,
            confidenceLevel: 'verified',
            method: 'supplier_delivery_check',
            reasonCode: null,
            notes: input.notes ?? null,
          });
          balanceCache.set(bId, mv.balance);
          movementId = mv.movement.movementId;
        }
        // Note: rejected quantities create ZERO stock movement per PDF p.22

        receiptLines.push({
          receiptLineId: `grl_${i}`,
          purchaseItemId: matchedItem?.itemId ?? null,
          productId: product.productId,
          variantId: variant.variantId,
          quantityReceivedEntered: line.quantityReceived,
          unitId: conv.displayUnitId,
          conversionFactorSnapshot: conv.factorToBase,
          quantityReceivedBase: qtyAcceptedBase,
          quantityRejectedBase: qtyRejectedBase,
          rejectionReason: line.rejectionReason ?? null,
          unitCostMinor,
          isFreeOfCharge: Boolean(line.isFreeOfCharge),
          effectiveCostMicroPerBase,
          overReceived,
          movementId,
        });
      }

      const receiptDoc: GoodsReceiptDoc = {
        receiptId,
        merchantId: ctx.merchant.merchantId,
        storeId: ctx.store!.storeId,
        purchaseId: purchase?.purchaseId ?? null,
        clientReceiptId: input.clientReceiptId,
        supplierId: purchase?.supplierId ?? input.supplierId ?? null,
        receivedAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        receivedBy: ctx.caller.uid,
        deliveryNoteNumber: input.deliveryNoteNumber ?? null,
        status: 'posted',
        lines: receiptLines,
        notes: input.notes ?? null,
        evidencePhotoPaths: input.evidencePhotoPaths ?? [],
        idempotencyKey: input.idempotencyKey,
      };
      await tx.setGoodsReceipt(receiptDoc);

      let updatedPurchase: PurchaseDoc | null = purchase;
      if (purchase) {
        const allItemsReceived = purchaseItems.every(
          (pi) => pi.quantityReceivedBase >= pi.quantityOrderedBase || pi.receivedStatus === 'closed_short'
        );
        const anyReceived = purchaseItems.some((pi) => pi.quantityReceivedBase > 0);
        const nextReceivedStatus = allItemsReceived ? 'received' : anyReceived ? 'partial' : 'unreceived';
        const nextStatus = allItemsReceived ? 'received' : anyReceived ? 'partially_received' : purchase.status;

        const targetLiability =
          purchase.invoiceNumber || allItemsReceived
            ? purchase.totalMinor
            : Math.min(purchase.totalMinor, totalAcceptedValueMinor + (purchase.balanceMinor + purchase.paidMinor));
        const prevBalance = purchase.balanceMinor;
        const nextBalance = Math.max(0, targetLiability - purchase.paidMinor);

        updatedPurchase = {
          ...purchase,
          status: nextStatus,
          receivedStatus: nextReceivedStatus,
          balanceMinor: nextBalance,
          paymentStatus: derivePurchasePaymentStatus(Math.max(targetLiability, purchase.totalMinor), purchase.paidMinor),
          updatedAt: now,
          version: purchase.version + 1,
        };
        await tx.setPurchase(updatedPurchase);

        if (purchase.supplierId && nextBalance !== prevBalance) {
          const sup = await tx.getSupplier(ctx.merchant.merchantId, purchase.supplierId);
          if (sup) {
            await tx.setSupplier({
              ...sup,
              balanceMinor: Math.max(0, sup.balanceMinor + (nextBalance - prevBalance)),
              updatedAt: now,
              version: sup.version + 1,
            });
          }
        }
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: ctx.store!.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'purchase.receive',
          targetCollection: 'goods_receipts',
          targetId: receiptId,
          summary: `Posted goods receipt (${receiptLines.length} line(s)).`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { receipt: receiptDoc, purchase: updatedPurchase };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'receiveGoods',
        scopeIds: { storeId: ctx.store!.storeId, receiptId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: receiptId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async closePurchaseShort(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ClosePurchaseShortSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_MANAGE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });
      const purchase = await tx.getPurchase(preCtx.merchant.merchantId, input.purchaseId);
      if (!purchase) throw new AppDomainError('NOT_FOUND', 'Purchase not found.');

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: purchase.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_MANAGE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });

      const items = await tx.listPurchaseItems(ctx.merchant.merchantId, purchase.purchaseId);
      const hasOutstanding = items.some((pi) => pi.quantityReceivedBase < pi.quantityOrderedBase);
      if (!hasOutstanding || purchase.status === 'cancelled' || purchase.status === 'received') {
        throw new AppDomainError('NOTHING_OUTSTANDING', 'This purchase has no outstanding quantities to close.');
      }

      for (const pi of items) {
        if (pi.quantityReceivedBase < pi.quantityOrderedBase) {
          await tx.setPurchaseItem({
            ...pi,
            receivedStatus: 'closed_short',
          });
        }
      }

      const updated: PurchaseDoc = {
        ...purchase,
        status: 'received',
        receivedStatus: 'closed_short',
        closedShortBy: ctx.caller.uid,
        closedShortAt: now,
        closedShortReason: input.reason,
        updatedAt: now,
        version: purchase.version + 1,
      };
      await tx.setPurchase(updated);

      return formatMutationResponse({
        resourceId: purchase.purchaseId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { purchase: updated },
      });
    });
  }

  async createPurchaseReturn(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreatePurchaseReturnSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_RETURN, PERMISSION_KEYS.PURCHASES_MANAGE],
      });
      const purchase = await tx.getPurchase(preCtx.merchant.merchantId, input.purchaseId);
      if (!purchase) throw new AppDomainError('NOT_FOUND', 'Purchase not found.');

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: purchase.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_RETURN, PERMISSION_KEYS.PURCHASES_MANAGE],
      });

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const purchaseItems = await tx.listPurchaseItems(ctx.merchant.merchantId, purchase.purchaseId);
      const returnId = createReferenceId('pret');
      const returnLines: ReturnLineDoc[] = [];
      let totalCreditMinor = 0;

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const pi = purchaseItems.find((item) => item.itemId === l.purchaseItemId);
        if (!pi) throw new AppDomainError('NOT_FOUND', 'Purchase item not found.');

        const maxReturnable = pi.quantityReceivedBase - pi.quantityReturnedBase;
        if (l.quantityBase > maxReturnable) {
          throw new AppDomainError(
            'RETURN_EXCEEDS_RECEIVED',
            `Return quantity (${l.quantityBase}) exceeds net received quantity (${maxReturnable}).`
          );
        }

        const product = await tx.getProduct(ctx.merchant.merchantId, pi.productId);
        const variant = await tx.getVariant(ctx.merchant.merchantId, pi.variantId);
        if (!product || !variant) throw new AppDomainError('NOT_FOUND', 'Product not found.');

        const bal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${purchase.storeId}_${variant.variantId}`
        );
        const available = bal?.quantityBase ?? 0;
        if (product.trackStock && available < l.quantityBase) {
          const policy = resolveEffectiveNegativeStockPolicy(
            ctx.settings,
            purchase.storeId,
            bal?.state ?? 'unknown'
          );
          if (policy === 'block' && !input.approveNegativeBalance) {
            throw new AppDomainError(
              'INSUFFICIENT_STOCK',
              `Cannot return ${l.quantityBase} base units of "${product.name}" because some units were already sold (available ${available}).`
            );
          }
        }

        const creditMinor = roundHalfUp(
          BigInt(pi.effectiveCostMicroPerBase) * BigInt(l.quantityBase),
          BigInt(COST_MICRO_SCALE)
        );
        totalCreditMinor += creditMinor;

        let movementId: string | undefined;
        if (product.trackStock) {
          const mv = await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: purchase.storeId,
            product,
            variant,
            existingBalance: bal,
            movementType: 'purchase_return',
            quantityBaseSigned: -l.quantityBase,
            unitCostMicroPerBase: pi.effectiveCostMicroPerBase,
            costStatus: 'known',
            referenceType: 'purchase_return',
            referenceId: returnId,
            referenceLineId: `prl_${i}`,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: input.idempotencyKey,
            movementGuardKey: `pr_${returnId}_${i}`,
            occurredAt: timeMeta.occurredAt,
            recordedAt: now,
            businessDate: timeMeta.businessDate,
            reasonCode: input.reason,
            notes: input.reason,
          });
          movementId = mv.movement.movementId;
        }

        await tx.setPurchaseItem({
          ...pi,
          quantityReturnedBase: pi.quantityReturnedBase + l.quantityBase,
        });

        returnLines.push({
          purchaseItemId: pi.itemId,
          productId: pi.productId,
          variantId: pi.variantId,
          quantityReturnedBase: l.quantityBase,
          creditMinor,
          costBasisMicroPerBase: pi.effectiveCostMicroPerBase,
          costStatus: 'known',
          cogsReversedMinor: creditMinor,
          disposition: 'return_to_supplier',
          movementId,
        });
      }

      let refundPayment: PaymentDoc | null = null;
      if (input.settlement === 'cash') {
        refundPayment = {
          paymentId: createReferenceId('pay'),
          merchantId: ctx.merchant.merchantId,
          storeId: purchase.storeId,
          direction: 'in',
          subtype: 'supplier_refund',
          method: input.refundMethod ?? 'cash',
          amountMinor: totalCreditMinor,
          currency: purchase.currency,
          occurredAt: timeMeta.occurredAt,
          recordedAt: now,
          businessDate: timeMeta.businessDate,
          timezone: purchase.timezone,
          allocations: [{ documentType: 'purchase', documentId: purchase.purchaseId, amountMinor: totalCreditMinor }],
          allocationIds: [purchase.purchaseId],
          supplierId: purchase.supplierId ?? null,
          reference: `Purchase return ${purchase.purchaseNumber}`,
          status: 'posted',
          createdBy: ctx.caller.uid,
          idempotencyKey: `${input.idempotencyKey}_suprefund`,
        };
        await tx.setPayment(refundPayment);
      } else if (purchase.supplierId) {
        const sup = await tx.getSupplier(ctx.merchant.merchantId, purchase.supplierId);
        if (sup) {
          const reducedBalance = Math.min(sup.balanceMinor, totalCreditMinor);
          const excessCredit = totalCreditMinor - reducedBalance;
          await tx.setSupplier({
            ...sup,
            balanceMinor: sup.balanceMinor - reducedBalance,
            unallocatedCreditMinor: sup.unallocatedCreditMinor + excessCredit,
            updatedAt: now,
            version: sup.version + 1,
          });
        }
        const nextBal = Math.max(0, purchase.balanceMinor - totalCreditMinor);
        await tx.setPurchase({
          ...purchase,
          balanceMinor: nextBal,
          updatedAt: now,
          version: purchase.version + 1,
        });
      }

      const returnDoc: ReturnDoc = {
        returnId,
        kind: 'purchase',
        merchantId: ctx.merchant.merchantId,
        storeId: purchase.storeId,
        purchaseId: purchase.purchaseId,
        status: 'posted',
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: purchase.timezone,
        reasonCode: 'other',
        notes: input.reason,
        lines: returnLines,
        creditMinor: totalCreditMinor,
        refundMinor: input.settlement === 'cash' ? totalCreditMinor : 0,
        refundMethod: input.refundMethod ?? null,
        refundPaymentId: refundPayment?.paymentId ?? null,
        settlement: input.settlement,
        createdBy: ctx.caller.uid,
        idempotencyKey: input.idempotencyKey,
      };
      await tx.setReturn(returnDoc);

      return formatMutationResponse({
        resourceId: returnId,
        replayed: false,
        warnings: timeMeta.warnings,
        requestId: ctx.caller.requestId,
        data: { returnDoc, refundPayment },
      });
    });
  }

  async reverseGoodsReceipt(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReverseGoodsReceiptSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_RECEIVE_REVERSE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });
      const receipt = await tx.getGoodsReceipt(preCtx.merchant.merchantId, input.receiptId);
      if (!receipt) throw new AppDomainError('NOT_FOUND', 'Goods receipt not found.');
      if (receipt.status === 'reversed') {
        throw new AppDomainError('ALREADY_REVERSED', 'This goods receipt has already been reversed.');
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: receipt.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.PURCHASE_RECEIVE_REVERSE, PERMISSION_KEYS.PURCHASES_MANAGE],
      });

      const allMovements = await tx.listMovements(ctx.merchant.merchantId);
      for (const line of receipt.lines) {
        if (!line.movementId || line.quantityReceivedBase <= 0) continue;
        const origMv = allMovements.find((m) => m.movementId === line.movementId);
        if (!origMv) continue;
        const product = await tx.getProduct(ctx.merchant.merchantId, line.productId);
        const variant = await tx.getVariant(ctx.merchant.merchantId, line.variantId);
        if (!product || !variant) continue;

        const bal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${receipt.storeId}_${variant.variantId}`
        );
        const avail = bal?.quantityBase ?? 0;
        if (product.trackStock && avail < line.quantityReceivedBase && !input.approveNegativeBalance) {
          throw new AppDomainError(
            'STOCK_ALREADY_SOLD',
            `Cannot reverse receipt for "${product.name}" because ${line.quantityReceivedBase - Math.max(0, avail)} unit(s) have already been sold.`
          );
        }

        const rev = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: receipt.storeId,
          product,
          variant,
          existingBalance: bal,
          movementType: 'reversal',
          quantityBaseSigned: -line.quantityReceivedBase,
          unitCostMicroPerBase: origMv.unitCostMicroPerBase,
          costStatus: origMv.costStatus,
          reversesMovementId: origMv.movementId,
          referenceType: 'goods_receipt_reversal',
          referenceId: receipt.receiptId,
          referenceLineId: line.receiptLineId,
          actorId: ctx.caller.uid,
          source: 'system_reversal',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: input.idempotencyKey,
          movementGuardKey: `revgr_${receipt.receiptId}_${line.receiptLineId}`,
          occurredAt: now,
          recordedAt: now,
          businessDate: computeBusinessDate(now, ctx.merchant.timezone),
          reasonCode: 'receipt_reversal',
          notes: input.reason,
        });
        await tx.setMovement({ ...origMv, reversedBy: rev.movement.movementId });
      }

      if (receipt.purchaseId) {
        const purchase = await tx.getPurchase(ctx.merchant.merchantId, receipt.purchaseId);
        const pItems = await tx.listPurchaseItems(ctx.merchant.merchantId, receipt.purchaseId);
        if (purchase) {
          for (const line of receipt.lines) {
            if (!line.purchaseItemId) continue;
            const pi = pItems.find((p) => p.itemId === line.purchaseItemId);
            if (!pi) continue;
            const nextRec = Math.max(0, pi.quantityReceivedBase - line.quantityReceivedBase);
            pi.quantityReceivedBase = nextRec;
            pi.receivedStatus =
              nextRec === 0 ? 'unreceived' : nextRec >= pi.quantityOrderedBase ? 'received' : 'partial';
            await tx.setPurchaseItem(pi);
          }
          const anyRec = pItems.some((p) => p.quantityReceivedBase > 0);
          await tx.setPurchase({
            ...purchase,
            status: anyRec ? 'partially_received' : 'ordered',
            receivedStatus: anyRec ? 'partial' : 'unreceived',
            updatedAt: now,
            version: purchase.version + 1,
          });
        }
      }

      const reversedReceipt: GoodsReceiptDoc = {
        ...receipt,
        status: 'reversed',
        reversedBy: ctx.caller.uid,
        reversedAt: now,
        reversalReason: input.reason,
      };
      await tx.setGoodsReceipt(reversedReceipt);

      return formatMutationResponse({
        resourceId: receipt.receiptId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { receipt: reversedReceipt },
      });
    });
  }

  async recordSupplierPayment(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordPaymentSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      if (input.documentType !== 'purchase') {
        throw new AppDomainError('VALIDATION_FAILED', 'Supplier payments must use documentType = "purchase".');
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId,
        requiredPermissionsAny: [PERMISSION_KEYS.SUPPLIER_PAY, PERMISSION_KEYS.PAYMENT_CREATE],
      });

      const opKey = makeOperationKey(
        'recordSupplierPayment',
        input.supplierId ?? input.documentId ?? ctx.merchant.merchantId,
        input.idempotencyKey
      );
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { payment: PaymentDoc }).payment.paymentId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const allocations =
        input.allocations && input.allocations.length > 0
          ? input.allocations
          : input.documentId
            ? [{ documentType: 'purchase' as const, documentId: input.documentId, amountMinor: input.amountMinor }]
            : [];

      if (allocations.length === 0) {
        throw new AppDomainError('VALIDATION_FAILED', 'Provide at least one purchase allocation.');
      }
      const sumAlloc = allocations.reduce((s, a) => s + a.amountMinor, 0);
      if (sumAlloc !== input.amountMinor) {
        throw new AppDomainError('VALIDATION_FAILED', 'Sum of allocations must equal payment amountMinor.');
      }

      let resolvedSupplierId = input.supplierId ?? null;
      let resolvedStoreId = input.storeId ?? null;
      const updatedPurchases: PurchaseDoc[] = [];

      for (const alloc of allocations) {
        const purchase = await tx.getPurchase(ctx.merchant.merchantId, alloc.documentId);
        if (!purchase) throw new AppDomainError('NOT_FOUND', `Purchase "${alloc.documentId}" not found.`);
        if (!canMemberAccessStore(ctx.membership, purchase.storeId)) {
          throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to this purchase store.');
        }
        if (!resolvedStoreId) resolvedStoreId = purchase.storeId;
        if (!resolvedSupplierId && purchase.supplierId) resolvedSupplierId = purchase.supplierId;

        if (purchase.status === 'draft' || purchase.status === 'cancelled') {
          throw new AppDomainError('DOCUMENT_NOT_PAYABLE', `Purchase "${purchase.purchaseNumber}" is ${purchase.status}.`);
        }
        const effectivePayable = purchase.balanceMinor > 0 ? purchase.balanceMinor : purchase.totalMinor - purchase.paidMinor;
        if (alloc.amountMinor > effectivePayable) {
          throw new AppDomainError(
            'OVERPAYMENT',
            `Allocation (${alloc.amountMinor}) exceeds remaining balance (${effectivePayable}) on ${purchase.purchaseNumber}.`
          );
        }

        const nextPaid = purchase.paidMinor + alloc.amountMinor;
        const nextBal = Math.max(0, purchase.totalMinor - nextPaid);
        const updated: PurchaseDoc = {
          ...purchase,
          paidMinor: nextPaid,
          balanceMinor: nextBal,
          paymentStatus: derivePurchasePaymentStatus(purchase.totalMinor, nextPaid),
          updatedAt: now,
          version: purchase.version + 1,
        };
        await tx.setPurchase(updated);
        updatedPurchases.push(updated);
      }

      if (resolvedSupplierId) {
        const supplier = await tx.getSupplier(ctx.merchant.merchantId, resolvedSupplierId);
        if (supplier) {
          await tx.setSupplier({
            ...supplier,
            balanceMinor: Math.max(0, supplier.balanceMinor - input.amountMinor),
            updatedAt: now,
            version: supplier.version + 1,
          });
        }
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const paymentDoc: PaymentDoc = {
        paymentId: createReferenceId('pay'),
        merchantId: ctx.merchant.merchantId,
        storeId: resolvedStoreId,
        direction: 'out',
        subtype: 'supplier_payment',
        method: input.method,
        amountMinor: input.amountMinor,
        currency: ctx.merchant.currency,
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        allocations,
        allocationIds: allocations.map((a) => a.documentId),
        supplierId: resolvedSupplierId,
        reference: input.reference ?? null,
        status: 'posted',
        createdBy: ctx.caller.uid,
        idempotencyKey: input.idempotencyKey,
      };
      await tx.setPayment(paymentDoc);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: resolvedStoreId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'supplier.payment',
          targetCollection: 'payments',
          targetId: paymentDoc.paymentId,
          summary: `Recorded supplier payment of ${input.amountMinor} ${ctx.merchant.currency}.`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { payment: paymentDoc, purchases: updatedPurchases };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'recordSupplierPayment',
        scopeIds: { paymentId: paymentDoc.paymentId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: paymentDoc.paymentId,
        replayed: false,
        warnings: timeMeta.warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  // ==================== EXPENSES & CATEGORIES ====================

  async manageExpenseCategory(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateExpenseCategorySchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.EXPENSE_MANAGE, PERMISSION_KEYS.EXPENSES_MANAGE],
      });

      const warnings: AppWarning[] = [];

      if (input.action === 'create') {
        if (!input.name) {
          throw new AppDomainError('VALIDATION_FAILED', 'Category name is required.');
        }
        const norm = normalizeSearchText(input.name);
        const existing = await tx.listExpenseCategories(ctx.merchant.merchantId);
        if (existing.some((c) => c.status === 'active' && c.normalizedName === norm)) {
          warnings.push({
            code: 'DUPLICATE_NAME',
            message: `An active expense category named "${input.name}" already exists.`,
          });
        }
        const cat: ExpenseCategoryDoc = {
          categoryId: createReferenceId('ecat'),
          merchantId: ctx.merchant.merchantId,
          name: input.name,
          normalizedName: norm,
          parentId: input.parentId ?? null,
          kind: input.kind,
          status: 'active',
          source: input.source ?? 'user_interface',
          createdBy: ctx.caller.uid,
          createdAt: now,
          updatedAt: now,
        };
        await tx.setExpenseCategory(cat);
        return formatMutationResponse({
          resourceId: cat.categoryId,
          replayed: false,
          warnings,
          requestId: ctx.caller.requestId,
          data: { category: cat },
        });
      }

      if (!input.categoryId) {
        throw new AppDomainError('VALIDATION_FAILED', 'categoryId is required.');
      }
      const existing = await tx.getExpenseCategory(ctx.merchant.merchantId, input.categoryId);
      if (!existing) throw new AppDomainError('NOT_FOUND', 'Expense category not found.');

      if (input.action === 'rename') {
        if (!input.name) throw new AppDomainError('VALIDATION_FAILED', 'New name is required.');
        const renamed: ExpenseCategoryDoc = {
          ...existing,
          name: input.name,
          normalizedName: normalizeSearchText(input.name),
          updatedAt: now,
        };
        await tx.setExpenseCategory(renamed);
        return formatMutationResponse({
          resourceId: renamed.categoryId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { category: renamed },
        });
      }

      // Archive keeps existing expenses linked (PDF p.24 & p.48)
      const allExpenses = await tx.listExpenses(ctx.merchant.merchantId);
      const linkedCount = allExpenses.filter((e) => e.categoryId === existing.categoryId).length;
      if (linkedCount > 0) {
        warnings.push({
          code: 'CATEGORY_IN_USE',
          message: `${linkedCount} existing expense(s) remain linked to this archived category.`,
        });
      }

      const archived: ExpenseCategoryDoc = {
        ...existing,
        status: 'archived',
        updatedAt: now,
      };
      await tx.setExpenseCategory(archived);
      return formatMutationResponse({
        resourceId: archived.categoryId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: { category: archived },
      });
    });
  }

  async createExpense(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateExpenseSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        storeId: input.storeId ?? undefined,
        requiredPermissionsAny: [PERMISSION_KEYS.EXPENSE_CREATE, PERMISSION_KEYS.EXPENSES_MANAGE],
      });

      const opKey = makeOperationKey('createExpense', input.storeId ?? ctx.merchant.merchantId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: (idem.result as { expense: ExpenseDoc }).expense.expenseId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      if (input.currency && input.currency !== ctx.merchant.currency) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          `Cross-currency expenses (${input.currency}) are rejected. Business currency is ${ctx.merchant.currency}.`
        );
      }

      const category = await tx.getExpenseCategory(ctx.merchant.merchantId, input.categoryId);
      if (!category) throw new AppDomainError('NOT_FOUND', 'Expense category not found.');
      if (category.status === 'archived') {
        throw new AppDomainError('VALIDATION_FAILED', 'Cannot create an expense in an archived category.');
      }

      const timeMeta = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const expenseId = createReferenceId('exp');
      if (input.receiptPaths) {
        validateStoragePathPrefixes(
          input.receiptPaths,
          `merchants/${ctx.merchant.merchantId}/expenses/`,
          'Expense receipt path'
        );
      }

      const warnings: AppWarning[] = [...timeMeta.warnings];
      // PDF p.24: Warn if description matches an active supplier name
      const descNorm = normalizeSearchText(input.description);
      const suppliers = await tx.listSuppliers(ctx.merchant.merchantId);
      const matchingSupplier = suppliers.find(
        (s) => s.status === 'active' && descNorm.includes(s.normalizedName)
      );
      if (matchingSupplier && category.kind !== 'operating') {
        warnings.push({
          code: 'SUPPLIER_PAYMENT_HINT',
          message: `Description mentions supplier "${matchingSupplier.name}". Use recordSupplierPayment to settle purchase liabilities rather than recording an expense.`,
        });
      }

      const expenseDoc: ExpenseDoc = {
        expenseId,
        merchantId: ctx.merchant.merchantId,
        storeId: input.storeId ?? null,
        categoryId: category.categoryId,
        categoryKind: category.kind,
        categoryNameSnapshot: category.name,
        amountMinor: input.amountMinor,
        currency: ctx.merchant.currency,
        occurredAt: timeMeta.occurredAt,
        recordedAt: now,
        businessDate: timeMeta.businessDate,
        timezone: ctx.merchant.timezone,
        paymentMethod: input.paymentMethod,
        description: input.description,
        receiptPaths: input.receiptPaths ?? [],
        recurrence: input.recurrence ?? null,
        correctsExpenseId: input.correctsExpenseId ?? null,
        status: 'posted',
        createdBy: ctx.caller.uid,
        idempotencyKey: input.idempotencyKey,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      await tx.setExpense(expenseDoc);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId ?? null,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'expense.create',
          targetCollection: 'expenses',
          targetId: expenseId,
          summary: `Recorded ${category.kind} expense "${category.name}" (${input.amountMinor} ${ctx.merchant.currency}).`,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const payload = { expense: expenseDoc };
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createExpense',
        scopeIds: { expenseId },
        requestHash: idem.requestHash,
        resultRef: payload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: expenseId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: payload,
      });
    });
  }

  async updateExpense(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(UpdateExpenseSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const preCtx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [
          PERMISSION_KEYS.EXPENSE_EDIT,
          PERMISSION_KEYS.EXPENSE_MANAGE,
          PERMISSION_KEYS.EXPENSES_MANAGE,
          PERMISSION_KEYS.FINANCE_MANAGE,
        ],
      });

      const expense = await tx.getExpense(preCtx.merchant.merchantId, input.expenseId);
      if (!expense) throw new AppDomainError('NOT_FOUND', 'Expense not found.');
      if (expense.status === 'reversed') {
        throw new AppDomainError('ALREADY_REVERSED', 'Reversed expenses cannot be edited.');
      }
      if (expense.version !== input.expectedVersion) {
        throw new AppDomainError('CONFLICT', 'Expense was modified concurrently.');
      }

      const canFinanceManage = hasAnyEffectivePermission(
        preCtx.membership.roleId,
        preCtx.membership.permissions,
        [PERMISSION_KEYS.FINANCE_MANAGE, PERMISSION_KEYS.EXPENSE_MANAGE]
      );
      if (!canFinanceManage) {
        const ageDays = Math.floor(
          (Date.parse(now) - Date.parse(expense.recordedAt)) / (24 * 3600 * 1000)
        );
        if (expense.createdBy !== preCtx.caller.uid || ageDays > preCtx.settings.expenseEditWindowDays) {
          throw new AppDomainError(
            'EDIT_WINDOW_CLOSED',
            `Expense edit window (${preCtx.settings.expenseEditWindowDays} days) has closed.`
          );
        }
      }

      if (input.amountMinor !== undefined || input.occurredAt !== undefined) {
        const locked = preCtx.settings.lockedPeriods.find(
          (p) => expense.businessDate >= p.fromDate && expense.businessDate <= p.toDate
        );
        if (locked) {
          throw new AppDomainError(
            'PERIOD_LOCKED',
            'Cannot edit expense amount or date inside a locked accounting period.'
          );
        }
      }

      let nextTimeMeta = { occurredAt: expense.occurredAt, businessDate: expense.businessDate };
      if (input.occurredAt) {
        const tm = validateOccurredAtAndPeriod({
          occurredAtInput: input.occurredAt,
          nowIso: now,
          merchant: preCtx.merchant,
          settings: preCtx.settings,
        });
        nextTimeMeta = { occurredAt: tm.occurredAt, businessDate: tm.businessDate };
      }

      let nextCatName = expense.categoryNameSnapshot;
      let nextCatKind = expense.categoryKind;
      if (input.categoryId && input.categoryId !== expense.categoryId) {
        const cat = await tx.getExpenseCategory(preCtx.merchant.merchantId, input.categoryId);
        if (!cat || cat.status === 'archived') {
          throw new AppDomainError('NOT_FOUND', 'New expense category not found or archived.');
        }
        nextCatName = cat.name;
        nextCatKind = cat.kind;
      }

      if (input.receiptPaths) {
        validateStoragePathPrefixes(
          input.receiptPaths,
          `merchants/${preCtx.merchant.merchantId}/expenses/`,
          'Expense receipt path'
        );
      }

      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const changedFields: string[] = [];

      const updated: ExpenseDoc = {
        ...expense,
        categoryId: input.categoryId ?? expense.categoryId,
        categoryKind: nextCatKind,
        categoryNameSnapshot: nextCatName,
        amountMinor: input.amountMinor ?? expense.amountMinor,
        occurredAt: nextTimeMeta.occurredAt,
        businessDate: nextTimeMeta.businessDate,
        paymentMethod: input.paymentMethod ?? expense.paymentMethod,
        description: input.description ?? expense.description,
        receiptPaths: input.receiptPaths ?? expense.receiptPaths,
        version: expense.version + 1,
        updatedAt: now,
      };

      for (const field of [
        'categoryId',
        'amountMinor',
        'occurredAt',
        'paymentMethod',
        'description',
        'receiptPaths',
      ] as const) {
        if (JSON.stringify(expense[field]) !== JSON.stringify(updated[field])) {
          changedFields.push(field);
          before[field] = expense[field];
          after[field] = updated[field];
        }
      }

      await tx.setExpense(updated);
      const rev: ExpenseRevisionDoc = {
        revisionId: createReferenceId('erev'),
        merchantId: preCtx.merchant.merchantId,
        expenseId: expense.expenseId,
        version: updated.version,
        changedFields,
        before,
        after,
        actorId: preCtx.caller.uid,
        recordedAt: now,
      };
      await tx.appendExpenseRevision(rev);

      return formatMutationResponse({
        resourceId: updated.expenseId,
        replayed: false,
        requestId: preCtx.caller.requestId,
        data: { expense: updated, revision: rev },
      });
    });
  }

  async reverseOrArchiveExpense(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReverseOrArchiveExpenseSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.EXPENSE_MANAGE, PERMISSION_KEYS.EXPENSES_MANAGE],
      });
      const expense = await tx.getExpense(ctx.merchant.merchantId, input.expenseId);
      if (!expense) throw new AppDomainError('NOT_FOUND', 'Expense not found.');

      if (input.action === 'reverse') {
        if (expense.status === 'reversed') {
          throw new AppDomainError('ALREADY_REVERSED', 'Expense has already been reversed.');
        }
        const reversed: ExpenseDoc = {
          ...expense,
          status: 'reversed',
          reversedBy: ctx.caller.uid,
          reversedAt: now,
          reversalReason: input.reason ?? 'Reversed by manager',
          version: expense.version + 1,
          updatedAt: now,
        };
        await tx.setExpense(reversed);
        await tx.appendAuditLog(
          buildAuditLogEntry({
            merchantId: ctx.merchant.merchantId,
            storeId: expense.storeId ?? null,
            actorUid: ctx.caller.uid,
            actorRoleId: ctx.membership.roleId,
            action: 'expense.reverse',
            targetCollection: 'expenses',
            targetId: expense.expenseId,
            summary: `Reversed expense "${expense.description}" (${expense.amountMinor}).`,
            source: ctx.caller.source ?? 'server',
            requestId: ctx.caller.requestId,
            createdAt: now,
          })
        );
        return formatMutationResponse({
          resourceId: expense.expenseId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { expense: reversed },
        });
      }

      const archived: ExpenseDoc = {
        ...expense,
        status: 'archived',
        version: expense.version + 1,
        updatedAt: now,
      };
      await tx.setExpense(archived);
      return formatMutationResponse({
        resourceId: expense.expenseId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { expense: archived },
      });
    });
  }
}
