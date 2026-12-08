// Batch 2 Inventory Ledger, Opening Stock, Counts, Adjustments, Reconciliation & Transfers
// Enforces PDF Pages 13-16, 31-32, 36, 42, 46.

import { z } from 'zod';
import {
  AdjustmentReasonCode,
  AppDomainError,
  ApproveStockAdjustmentSchema,
  COST_MICRO_SCALE,
  CancelTransferSchema,
  CompleteStockCountSchema,
  CreateStockCountSchema,
  CreateTransferDraftSchema,
  DispatchTransferSchema,
  MAX_SAFE_QUANTITY_BASE,
  PERMISSION_KEYS,
  ReceiveTransferSchema,
  RecordCountLineSchema,
  RecordOpeningStockBulkSchema,
  RecordOpeningStockSchema,
  RequestStockAdjustmentSchema,
  ResolveTransferDiscrepancySchema,
  calculateWeightedAverageCostMicro,
  computeBusinessDate,
  computeExactQuantityBase,
  computeLineCostMinor,
  createReferenceId,
  dayDiffInclusive,
  parseStrictInput,
  type AppWarning,
  type IntegrityIssueDoc,
  type InventoryMovementDoc,
  type MovementType,
  type OperationJournalDoc,
  type StockAdjustmentDoc,
  type StockAdjustmentLine,
  type StockBalanceDoc,
  type StockCountDoc,
  type StockCountLineDoc,
  type TransferDoc,
  type TransferLineDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { OperationsRepository } from '../operationsRepository';
import {
  allocateNextNumber,
  applyMovementAndBalance,
  buildUnknownStockBalance,
  canMemberAccessStore,
  canViewFinance,
  checkIdempotencyJournal,
  computeEffectiveCostMicroFromMinor,
  computeRequestHash,
  decodeCursor,
  encodeCursor,
  formatMutationResponse,
  getStoreReorderThreshold,
  loadAuthorizedContext,
  makeOperationKey,
  redactBalanceForRole,
  resolveEffectiveNegativeStockPolicy,
  validateOccurredAtAndPeriod,
  writeCompletedOperationJournal,
  type Batch2CallerContext,
} from './batch2Helpers';

const GetBalanceSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    variantId: z.string().trim().min(1).max(128),
  })
  .strict();

const ListBalancesSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    belowThreshold: z.boolean().optional(),
    state: z.enum(['unknown', 'estimated', 'verified', 'mixed', 'negative']).optional(),
    requiresReview: z.boolean().optional(),
    pageSize: z.number().int().min(1).max(100).default(25),
    cursor: z.string().max(256).optional(),
  })
  .strict();

const ListMovementsSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    variantId: z.string().trim().min(1).max(128).optional(),
    movementType: z.string().trim().min(1).max(40).optional(),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    pageSize: z.number().int().min(1).max(200).default(50),
    cursor: z.string().max(256).optional(),
  })
  .strict();

const ReconcileSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128),
    variantId: z.string().trim().min(1).max(128),
    recentAuthTimestampMs: z.number().int().positive().optional(),
  })
  .strict();

function resolveConfirmedUnitConversion(
  variant: { unitConversions: Array<{ displayUnitId: string; displayUnitName: string; factorToBase: number; confirmedAt?: string; status: string }> },
  unitId: string
) {
  const conv = variant.unitConversions.find(
    (c) => c.displayUnitId === unitId && c.status === 'active'
  );
  if (!conv) {
    throw new AppDomainError(
      'UNIT_NOT_FOUND',
      `Unit "${unitId}" is not configured for this variant.`
    );
  }
  if (!conv.confirmedAt) {
    throw new AppDomainError(
      'CONVERSION_UNCONFIRMED',
      `Conversion for unit "${conv.displayUnitName}" has not been confirmed by the merchant.`
    );
  }
  return conv;
}

function movementTypeForAdjustmentReason(reason: AdjustmentReasonCode): MovementType {
  switch (reason) {
    case 'damaged':
      return 'damage';
    case 'missing':
    case 'unexplained_loss':
      return 'loss';
    case 'theft':
      return 'theft';
    case 'expired':
      return 'expiry';
    case 'count_difference':
      return 'count_adjustment';
    case 'manual_correction':
    case 'unit_configuration_error':
      return 'manual_correction';
  }
}

export class Batch2InventoryService {
  constructor(private readonly repo: OperationsRepository) {}

  async recordOpeningStock(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordOpeningStockSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_OPENING, PERMISSION_KEYS.INVENTORY_ADJUST],
        storeId: input.storeId,
      });

      const opKey = makeOperationKey('recordOpeningStock', `${input.storeId}_${input.variantId}`, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { balance: StockBalanceDoc; movement: InventoryMovementDoc };
        return formatMutationResponse({
          resourceId: cached.balance.balanceId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: {
            ...cached,
            balance: redactBalanceForRole(cached.balance, canViewFinance(ctx.membership)),
          },
        });
      }

      if (input.aiSuggested && !input.confirmAiEstimate) {
        throw new AppDomainError(
          'APPROVAL_REQUIRED',
          'AI opening stock suggestions must be explicitly confirmed with confirmAiEstimate = true.'
        );
      }

      const variant = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!variant || variant.status === 'archived') {
        throw new AppDomainError('NOT_FOUND', 'Variant not found or archived.');
      }
      const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
      if (!product || product.status === 'archived') {
        throw new AppDomainError('NOT_FOUND', 'Product not found or archived.');
      }
      if (
        product.storeScope === 'selected_stores' &&
        !product.allowedStoreIds.includes(input.storeId)
      ) {
        throw new AppDomainError('FORBIDDEN_STORE', 'Product is not active in this store.');
      }

      const conv = resolveConfirmedUnitConversion(variant, input.unitId);

      // Handle shelf_observation range midpoint if provided
      let effectiveEnteredQty = input.quantityEntered;
      let rangeMinBase: number | undefined;
      let rangeMaxBase: number | undefined;
      if (
        input.method === 'shelf_observation' &&
        input.rangeMinEntered !== undefined &&
        input.rangeMaxEntered !== undefined
      ) {
        if (input.rangeMaxEntered < input.rangeMinEntered) {
          throw new AppDomainError('VALIDATION_FAILED', 'rangeMaxEntered cannot be below rangeMinEntered.');
        }
        rangeMinBase =
          input.rangeMinEntered === 0
            ? 0
            : computeExactQuantityBase(input.rangeMinEntered, conv.factorToBase);
        rangeMaxBase =
          input.rangeMaxEntered === 0
            ? 0
            : computeExactQuantityBase(input.rangeMaxEntered, conv.factorToBase);
        effectiveEnteredQty = (input.rangeMinEntered + input.rangeMaxEntered) / 2;
      }

      const targetBase =
        effectiveEnteredQty === 0
          ? 0
          : computeExactQuantityBase(effectiveEnteredQty, conv.factorToBase);

      const effectiveConfidence =
        input.method === 'shelf_observation' || input.method === 'ai_assisted_estimate' || input.aiSuggested
          ? 'estimated'
          : input.confidence;

      const timeCheck = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const allMovements = await tx.listMovements(ctx.merchant.merchantId);
      const variantStoreMovements = allMovements.filter(
        (m) => m.storeId === input.storeId && m.variantId === variant.variantId
      );
      const existingOpening = variantStoreMovements.find((m) => m.movementType === 'opening');
      if (existingOpening && !input.approveRestatement) {
        throw new AppDomainError(
          'OPENING_EXISTS',
          'Opening stock has already been recorded for this variant and store.'
        );
      }
      if (existingOpening && input.approveRestatement && ctx.membership.roleId !== 'owner') {
        throw new AppDomainError(
          'FORBIDDEN',
          'Only the business Owner can restate an existing opening balance.'
        );
      }

      const warnings: AppWarning[] = [...timeCheck.warnings];
      const priorSales = variantStoreMovements.filter((m) => m.movementType === 'sale');
      if (!existingOpening && priorSales.length > 0) {
        warnings.push({
          code: 'LATE_OPENING_ENTRY',
          message:
            'Opening stock was entered after sales were already recorded for this variant; earlier balances were derived from unknown stock.',
        });
      }

      const balanceId = `${input.storeId}_${variant.variantId}`;
      const existingBalance = await tx.getBalance(ctx.merchant.merchantId, balanceId);

      // Compute cost basis if provided
      const unitCostMicro =
        input.unitCostMinor !== undefined && input.unitCostMinor !== null
          ? computeEffectiveCostMicroFromMinor(input.unitCostMinor, conv.factorToBase)
          : null;
      const costStatus =
        unitCostMicro === null
          ? 'unknown'
          : effectiveConfidence === 'estimated'
          ? 'estimated'
          : 'known';

      const qtySigned = existingOpening
        ? targetBase - (existingBalance?.quantityBase ?? 0)
        : targetBase;

      let balance: StockBalanceDoc;
      let movement = null;

      if (qtySigned === 0) {
        // Balance stays numerically zero without inserting a forbidden zero-qty ledger movement
        balance = {
          balanceId,
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          productId: product.productId,
          variantId: variant.variantId,
          quantityBase: targetBase,
          state: effectiveConfidence === 'verified' ? 'verified' : 'estimated',
          lastVerifiedAt: effectiveConfidence === 'verified' ? timeCheck.occurredAt : null,
          lastVerifiedBy: effectiveConfidence === 'verified' ? ctx.caller.uid : null,
          lastVerificationMethod: effectiveConfidence === 'verified' ? input.method : null,
          avgCostMicroPerBase: unitCostMicro,
          costStatus,
          valueMinor: targetBase === 0 ? 0 : null,
          reorderThresholdBase: getStoreReorderThreshold(product, variant, input.storeId),
          belowThreshold:
            getStoreReorderThreshold(product, variant, input.storeId) !== null &&
            targetBase <= (getStoreReorderThreshold(product, variant, input.storeId) ?? 0),
          requiresReview: false,
          lastSequence: existingBalance?.lastSequence ?? 0,
          lastMovementId: existingBalance?.lastMovementId ?? null,
          updatedAt: now,
        };
        await tx.setBalance(balance);
      } else {
        const applied = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: input.storeId,
          product,
          variant,
          existingBalance,
          movementType: 'opening',
          quantityBaseSigned: qtySigned,
          unitCostMicroPerBase: unitCostMicro,
          costStatus,
          recalculateWeightedAverageOnPositiveReceipt: !existingOpening && qtySigned > 0,
          referenceType: 'opening',
          referenceId: existingOpening ? `${balanceId}_restate_${Date.now()}` : balanceId,
          referenceLineId: null,
          actorId: ctx.caller.uid,
          source: input.source ?? 'user_interface',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: input.idempotencyKey,
          movementGuardKey: `opening_${input.storeId}_${variant.variantId}_${input.idempotencyKey}`,
          occurredAt: timeCheck.occurredAt,
          recordedAt: now,
          businessDate: timeCheck.businessDate,
          confidenceLevel: effectiveConfidence,
          method: input.method,
          reasonCode: existingOpening ? 'opening_restatement' : 'opening_stock',
          notes:
            input.notes ??
            (priorSales.length > 0
              ? 'Late opening stock posted after prior sales.'
              : 'Opening stock balance recorded.'),
          evidencePhotoPath: input.evidencePhotoPath ?? null,
          aiSuggested: Boolean(input.aiSuggested),
          rangeMinBase,
          rangeMaxBase,
        });
        movement = applied.movement;
        balance = applied.balance;
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'stock.opening_recorded',
          targetCollection: 'stock_balances',
          targetId: balanceId,
          summary: `Recorded opening balance ${balance.quantityBase} (${balance.state}) for "${product.name}".`,
          after: { quantityBase: balance.quantityBase, state: balance.state, costStatus: balance.costStatus },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'recordOpeningStock',
        scopeIds: { storeId: input.storeId, variantId: variant.variantId },
        requestHash: idem.requestHash,
        resultRef: { balance, movement },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: balanceId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: {
          balance: redactBalanceForRole(balance, canViewFinance(ctx.membership)),
          movement,
        },
      });
    });
  }

  async recordOpeningStockBulk(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordOpeningStockBulkSchema, rawInput);
    const now = new Date().toISOString();

    // Verify caller up-front once
    await this.repo.runTransaction(async (tx) => {
      await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_OPENING, PERMISSION_KEYS.INVENTORY_ADJUST],
        storeId: input.storeId,
      });
    });

    const lineResults: Array<{
      lineSubKey: string;
      variantId: string;
      ok: boolean;
      errorCode?: string;
      message?: string;
      balance?: StockBalanceDoc;
    }> = [];

    for (const line of input.lines) {
      try {
        const res = await this.recordOpeningStock(callerCtx, {
          merchantId: input.merchantId,
          storeId: input.storeId,
          idempotencyKey: `${input.idempotencyKey}_${line.lineSubKey}`,
          variantId: line.variantId,
          quantityEntered: line.quantityEntered,
          unitId: line.unitId,
          confidence: line.confidence,
          method: line.method,
          unitCostMinor: line.unitCostMinor,
          occurredAt: line.occurredAt,
          notes: line.notes,
        });
        lineResults.push({
          lineSubKey: line.lineSubKey,
          variantId: line.variantId,
          ok: true,
          balance: (res.data as { balance: StockBalanceDoc }).balance,
        });
      } catch (err) {
        const code = err instanceof AppDomainError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : 'Failed to apply line.';
        lineResults.push({
          lineSubKey: line.lineSubKey,
          variantId: line.variantId,
          ok: false,
          errorCode: code,
          message,
        });
      }
    }

    const appliedCount = lineResults.filter((r) => r.ok).length;
    return formatMutationResponse({
      resourceId: input.storeId,
      replayed: false,
      requestId: callerCtx.requestId ?? createReferenceId('req'),
      data: {
        storeId: input.storeId,
        appliedCount,
        failedCount: lineResults.length - appliedCount,
        recordedAt: now,
        results: lineResults,
      },
    });
  }

  async getStockBalance(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(GetBalanceSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_VIEW, PERMISSION_KEYS.INVENTORY_VIEW],
        storeId: input.storeId,
      });

      const variant = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!variant) {
        throw new AppDomainError('NOT_FOUND', 'Variant not found.');
      }
      const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
      if (!product) {
        throw new AppDomainError('NOT_FOUND', 'Product not found.');
      }

      const balanceId = `${input.storeId}_${input.variantId}`;
      const existing = await tx.getBalance(ctx.merchant.merchantId, balanceId);
      const balance =
        existing ??
        buildUnknownStockBalance(
          ctx.merchant.merchantId,
          input.storeId,
          product.productId,
          variant.variantId,
          getStoreReorderThreshold(product, variant, input.storeId),
          now
        );

      return {
        balance: redactBalanceForRole(balance, canViewFinance(ctx.membership)),
        reasonCode: balance.state === 'unknown' ? 'STOCK_UNKNOWN' : undefined,
      };
    });
  }

  async listStockBalances(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ListBalancesSchema, rawInput);

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_VIEW, PERMISSION_KEYS.INVENTORY_VIEW],
        storeId: input.storeId,
      });

      let balances = (await tx.listBalances(ctx.merchant.merchantId)).filter(
        (b) => b.storeId === input.storeId
      );
      if (input.belowThreshold !== undefined) {
        balances = balances.filter((b) => b.belowThreshold === input.belowThreshold);
      }
      if (input.state) {
        balances = balances.filter((b) => b.state === input.state);
      }
      if (input.requiresReview !== undefined) {
        balances = balances.filter((b) => b.requiresReview === input.requiresReview);
      }

      balances.sort((a, b) => a.balanceId.localeCompare(b.balanceId));
      const decoded = decodeCursor(input.cursor);
      let startIdx = 0;
      if (decoded) {
        const idx = balances.findIndex((b) => b.balanceId > decoded.id);
        startIdx = idx >= 0 ? idx : balances.length;
      }

      const page = balances.slice(startIdx, startIdx + input.pageSize);
      const last = page[page.length - 1];
      const nextCursor =
        startIdx + page.length < balances.length && last
          ? encodeCursor(last.balanceId, last.balanceId)
          : null;

      const allowFin = canViewFinance(ctx.membership);
      return {
        items: page.map((b) => redactBalanceForRole(b, allowFin)),
        nextCursor,
        totalCount: balances.length,
        reasonCode: balances.length === 0 ? 'STOCK_UNKNOWN' : undefined,
      };
    });
  }

  async listMovements(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ListMovementsSchema, rawInput);

    if (input.fromDate && input.toDate) {
      const span = dayDiffInclusive(input.fromDate, input.toDate);
      if (span < 1) {
        throw new AppDomainError('VALIDATION_FAILED', 'toDate must be on or after fromDate.');
      }
      if (span > 366) {
        throw new AppDomainError('RANGE_TOO_LARGE', 'Movement history span cannot exceed 366 days.');
      }
    }

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_VIEW, PERMISSION_KEYS.INVENTORY_VIEW],
        storeId: input.storeId,
      });

      const allowFin = canViewFinance(ctx.membership);
      let movements = (await tx.listMovements(ctx.merchant.merchantId)).filter(
        (m) => m.storeId === input.storeId
      );
      if (input.variantId) movements = movements.filter((m) => m.variantId === input.variantId);
      if (input.movementType) {
        movements = movements.filter((m) => m.movementType === input.movementType);
      }
      if (input.fromDate) movements = movements.filter((m) => m.businessDate >= input.fromDate!);
      if (input.toDate) movements = movements.filter((m) => m.businessDate <= input.toDate!);

      movements.sort(
        (a, b) =>
          b.occurredAt.localeCompare(a.occurredAt) ||
          b.sequence - a.sequence ||
          b.movementId.localeCompare(a.movementId)
      );

      const decoded = decodeCursor(input.cursor);
      let startIdx = 0;
      if (decoded) {
        const idx = movements.findIndex((m) => m.movementId > decoded.id && `${m.occurredAt}_${m.sequence}` <= decoded.s);
        if (idx >= 0) startIdx = idx;
      }

      const page = movements.slice(startIdx, startIdx + input.pageSize);
      const last = page[page.length - 1];
      const nextCursor =
        startIdx + page.length < movements.length && last
          ? encodeCursor(`${last.occurredAt}_${last.sequence}`, last.movementId)
          : null;

      return {
        items: page.map((m) =>
          allowFin
            ? m
            : {
                ...m,
                unitCostMicroPerBase: null,
                valueMinor: null,
              }
        ),
        nextCursor,
        totalCount: movements.length,
        reasonCode: movements.length === 0 ? 'NO_MOVEMENTS_IN_RANGE' : undefined,
      };
    });
  }

  async requestStockAdjustment(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RequestStockAdjustmentSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_ADJUST, PERMISSION_KEYS.INVENTORY_ADJUST],
        storeId: input.storeId,
      });

      const opKey = makeOperationKey('requestStockAdjustment', input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { adjustment: StockAdjustmentDoc };
        return formatMutationResponse({
          status: cached.adjustment.status === 'pending_approval' ? 'pending_approval' : 'applied',
          resourceId: cached.adjustment.adjustmentId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const mandatoryNoteReasons: AdjustmentReasonCode[] = [
        'missing',
        'unexplained_loss',
        'theft',
        'manual_correction',
        'unit_configuration_error',
      ];
      if (mandatoryNoteReasons.includes(input.reasonCode) && input.notes.trim().length < 3) {
        throw new AppDomainError(
          'REASON_REQUIRED',
          `Reason "${input.reasonCode}" requires an explanatory note.`
        );
      }

      const movType = movementTypeForAdjustmentReason(input.reasonCode);
      if (
        ['damage', 'loss', 'theft', 'expiry'].includes(movType) &&
        input.lines.some((l) => l.quantityBaseSigned > 0)
      ) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          `Adjustment reason "${input.reasonCode}" must use negative quantities.`
        );
      }

      const timeCheck = validateOccurredAtAndPeriod({
        occurredAtInput: input.occurredAt,
        nowIso: now,
        merchant: ctx.merchant,
        store: ctx.store,
        settings: ctx.settings,
      });

      const adjustmentLines: StockAdjustmentLine[] = [];
      let totalAbsQty = 0;
      let totalValueMinor = 0;

      for (const line of input.lines) {
        const variant = await tx.getVariant(ctx.merchant.merchantId, line.variantId);
        if (!variant) throw new AppDomainError('NOT_FOUND', `Variant ${line.variantId} not found.`);
        const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
        if (!product) throw new AppDomainError('NOT_FOUND', `Product ${variant.productId} not found.`);

        const bal = await tx.getBalance(ctx.merchant.merchantId, `${input.storeId}_${variant.variantId}`);
        const costMicro = bal?.avgCostMicroPerBase ?? null;
        const valMinor =
          costMicro !== null ? computeLineCostMinor(costMicro, Math.abs(line.quantityBaseSigned)) : null;

        totalAbsQty += Math.abs(line.quantityBaseSigned);
        if (valMinor !== null) totalValueMinor += valMinor;

        adjustmentLines.push({
          productId: product.productId,
          variantId: variant.variantId,
          quantityBaseSigned: line.quantityBaseSigned,
          ...(line.unitEnteredId ? { unitEnteredId: line.unitEnteredId } : {}),
          currentBalanceSeen: bal?.quantityBase ?? null,
          valueMinor: valMinor,
          costStatus: bal?.costStatus ?? 'unknown',
        });
      }

      const alwaysNeedsApproval =
        input.reasonCode === 'theft' ||
        input.reasonCode === 'manual_correction' ||
        input.reasonCode === 'unit_configuration_error' ||
        input.reasonCode === 'missing' ||
        input.reasonCode === 'unexplained_loss';

      const exceedsThreshold =
        totalAbsQty > ctx.settings.adjustmentApprovalQuantityThreshold ||
        totalValueMinor > ctx.settings.adjustmentApprovalValueThresholdMinor;

      const needsApproval =
        alwaysNeedsApproval || (exceedsThreshold && ctx.membership.roleId !== 'owner');

      const adjustmentId = createReferenceId('adj');
      const adjDoc: StockAdjustmentDoc = {
        adjustmentId,
        merchantId: ctx.merchant.merchantId,
        storeId: input.storeId,
        status: needsApproval ? 'pending_approval' : 'applied',
        reasonCode: input.reasonCode,
        lines: adjustmentLines,
        notes: input.notes,
        ...(input.incidentReference ? { incidentReference: input.incidentReference } : {}),
        evidencePaths: input.evidencePaths ?? [],
        requestedBy: ctx.caller.uid,
        requestedAt: now,
        approvedBy: needsApproval ? null : ctx.caller.uid,
        approvedAt: needsApproval ? null : now,
        appliedAt: needsApproval ? null : now,
        idempotencyKey: input.idempotencyKey,
        movementIds: [],
        version: 1,
      };

      const warnings: AppWarning[] = [...timeCheck.warnings];

      if (!needsApproval) {
        const appliedMovementIds: string[] = [];
        for (let i = 0; i < adjDoc.lines.length; i++) {
          const l = adjDoc.lines[i];
          const variant = (await tx.getVariant(ctx.merchant.merchantId, l.variantId))!;
          const product = (await tx.getProduct(ctx.merchant.merchantId, l.productId))!;
          const existingBalance = await tx.getBalance(
            ctx.merchant.merchantId,
            `${input.storeId}_${variant.variantId}`
          );
          const currentQty = existingBalance?.quantityBase ?? 0;
          const resultingQty = currentQty + l.quantityBaseSigned;
          if (resultingQty < 0) {
            const policy = resolveEffectiveNegativeStockPolicy(
              ctx.settings,
              input.storeId,
              existingBalance?.state ?? 'unknown'
            );
            if (policy === 'block') {
              throw new AppDomainError(
                'INSUFFICIENT_STOCK',
                `Adjustment would make stock negative for "${product.name}".`
              );
            }
          }

          const { movement } = await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: input.storeId,
            product,
            variant,
            existingBalance,
            movementType: movType,
            quantityBaseSigned: l.quantityBaseSigned,
            unitCostMicroPerBase: existingBalance?.avgCostMicroPerBase ?? null,
            costStatus: existingBalance?.costStatus ?? 'unknown',
            referenceType: 'stock_adjustment',
            referenceId: adjustmentId,
            referenceLineId: String(i),
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: `${input.idempotencyKey}_line_${i}`,
            movementGuardKey: `adj_${adjustmentId}_${i}`,
            occurredAt: timeCheck.occurredAt,
            recordedAt: now,
            businessDate: timeCheck.businessDate,
            reasonCode: input.reasonCode,
            notes: input.notes || null,
          });
          appliedMovementIds.push(movement.movementId);
        }
        adjDoc.movementIds = appliedMovementIds;
      }

      await tx.setStockAdjustment(adjDoc);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: needsApproval ? 'stock_adjustment.requested' : 'stock_adjustment.applied',
          targetCollection: 'stock_adjustments',
          targetId: adjustmentId,
          summary: `${needsApproval ? 'Requested' : 'Applied'} ${input.reasonCode} adjustment across ${adjDoc.lines.length} line(s).`,
          after: { status: adjDoc.status, reasonCode: adjDoc.reasonCode, lineCount: adjDoc.lines.length },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'requestStockAdjustment',
        scopeIds: { storeId: input.storeId, adjustmentId },
        requestHash: idem.requestHash,
        resultRef: { adjustment: adjDoc },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        status: adjDoc.status === 'pending_approval' ? 'pending_approval' : 'applied',
        resourceId: adjustmentId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: { adjustment: adjDoc },
      });
    });
  }

  async approveStockAdjustment(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ApproveStockAdjustmentSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_ADJUST_APPROVE],
      });

      const opKey = makeOperationKey('approveStockAdjustment', input.adjustmentId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { adjustment: StockAdjustmentDoc };
        return formatMutationResponse({
          resourceId: cached.adjustment.adjustmentId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const adj = await tx.getStockAdjustment(ctx.merchant.merchantId, input.adjustmentId);
      if (!adj) throw new AppDomainError('NOT_FOUND', 'Stock adjustment not found.');
      if (adj.status !== 'pending_approval') {
        throw new AppDomainError('CONFLICT', `Adjustment is already ${adj.status}.`);
      }

      // PDF p.31 & 43: approver cannot be the requester unless owner
      if (adj.requestedBy === ctx.caller.uid && ctx.membership.roleId !== 'owner') {
        throw new AppDomainError(
          'SELF_APPROVAL_NOT_ALLOWED',
          'You cannot approve your own stock adjustment request unless you are the business Owner.'
        );
      }

      if (input.decision === 'reject') {
        const rejected: StockAdjustmentDoc = {
          ...adj,
          status: 'rejected',
          rejectedBy: ctx.caller.uid,
          rejectedReason: input.comment ?? 'Rejected by approver',
          version: adj.version + 1,
        };
        await tx.setStockAdjustment(rejected);
        await tx.appendAuditLog(
          buildAuditLogEntry({
            merchantId: ctx.merchant.merchantId,
            storeId: adj.storeId,
            actorUid: ctx.caller.uid,
            actorRoleId: ctx.membership.roleId,
            action: 'stock_adjustment.rejected',
            targetCollection: 'stock_adjustments',
            targetId: adj.adjustmentId,
            summary: `Rejected stock adjustment ${adj.adjustmentId}.`,
            after: { status: 'rejected', reason: rejected.rejectedReason },
            source: ctx.caller.source ?? 'server',
            requestId: ctx.caller.requestId,
            createdAt: now,
          })
        );
        return formatMutationResponse({
          resourceId: rejected.adjustmentId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { adjustment: rejected },
        });
      }

      const movType = movementTypeForAdjustmentReason(adj.reasonCode);
      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);
      const movementIds: string[] = [];
      const updatedLines: StockAdjustmentLine[] = [];

      for (let i = 0; i < adj.lines.length; i++) {
        const line = adj.lines[i];
        const variant = (await tx.getVariant(ctx.merchant.merchantId, line.variantId))!;
        const product = (await tx.getProduct(ctx.merchant.merchantId, line.productId))!;
        const currentBal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${adj.storeId}_${variant.variantId}`
        );

        const actualCurrentQty = currentBal?.quantityBase ?? null;
        if (
          line.quantityBaseSigned < 0 &&
          actualCurrentQty !== null &&
          actualCurrentQty + line.quantityBaseSigned < 0
        ) {
          const policy = resolveEffectiveNegativeStockPolicy(
            ctx.settings,
            adj.storeId,
            currentBal?.state ?? 'unknown'
          );
          if (policy === 'block') {
            throw new AppDomainError(
              'BALANCE_CHANGED',
              `Balance for "${product.name}" changed before approval and cannot support ${line.quantityBaseSigned}.`
            );
          }
        }

        const costMicro = currentBal?.avgCostMicroPerBase ?? null;
        const valMinor =
          costMicro !== null ? computeLineCostMinor(costMicro, Math.abs(line.quantityBaseSigned)) : null;

        const { movement } = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: adj.storeId,
          product,
          variant,
          existingBalance: currentBal,
          movementType: movType,
          quantityBaseSigned: line.quantityBaseSigned,
          unitCostMicroPerBase: costMicro,
          costStatus: currentBal?.costStatus ?? 'unknown',
          referenceType: 'stock_adjustment',
          referenceId: adj.adjustmentId,
          referenceLineId: String(i),
          actorId: ctx.caller.uid,
          source: 'user_interface',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: `${input.idempotencyKey}_line_${i}`,
          movementGuardKey: `adj_apply_${adj.adjustmentId}_${i}`,
          occurredAt: now,
          recordedAt: now,
          businessDate,
          reasonCode: adj.reasonCode,
          notes: adj.notes || input.comment || null,
        });
        movementIds.push(movement.movementId);
        updatedLines.push({
          ...line,
          valueMinor: valMinor,
          costStatus: currentBal?.costStatus ?? 'unknown',
        });
      }

      const applied: StockAdjustmentDoc = {
        ...adj,
        lines: updatedLines,
        status: 'applied',
        approvedBy: ctx.caller.uid,
        approvedAt: now,
        appliedAt: now,
        movementIds,
        version: adj.version + 1,
      };
      await tx.setStockAdjustment(applied);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: adj.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'stock_adjustment.approved_and_applied',
          targetCollection: 'stock_adjustments',
          targetId: adj.adjustmentId,
          summary: `Approved & applied stock adjustment (${adj.reasonCode}) by ${ctx.caller.uid}.`,
          before: { status: 'pending_approval' },
          after: { status: 'applied', movementIds },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'approveStockAdjustment',
        scopeIds: { storeId: adj.storeId, adjustmentId: adj.adjustmentId },
        requestHash: idem.requestHash,
        resultRef: { adjustment: applied },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: applied.adjustmentId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { adjustment: applied },
      });
    });
  }

  async createStockCount(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateStockCountSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_COUNT, PERMISSION_KEYS.STOCKTAKE_MANAGE],
        storeId: input.storeId,
      });

      const opKey = makeOperationKey('createStockCount', input.storeId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { count: StockCountDoc; lines: StockCountLineDoc[] };
        return formatMutationResponse({
          resourceId: cached.count.countId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const products = (await tx.listProducts(ctx.merchant.merchantId)).filter((p) => {
        if (p.status === 'archived' || !p.trackStock) return false;
        if (p.storeScope === 'selected_stores' && !p.allowedStoreIds.includes(input.storeId)) {
          return false;
        }
        if (input.scope.type === 'categories' && input.scope.categoryIds) {
          return Boolean(p.categoryId && input.scope.categoryIds.includes(p.categoryId));
        }
        if (input.scope.type === 'products' && input.scope.productIds) {
          return input.scope.productIds.includes(p.productId);
        }
        return true;
      });

      const productMap = new Map(products.map((p) => [p.productId, p]));
      const variants = (await tx.listVariants(ctx.merchant.merchantId)).filter(
        (v) => v.status === 'active' && productMap.has(v.productId)
      );

      const countId = createReferenceId('cnt');
      const countDoc: StockCountDoc = {
        countId,
        merchantId: ctx.merchant.merchantId,
        storeId: input.storeId,
        scope: input.scope,
        status: 'open',
        startedBy: ctx.caller.uid,
        startedAt: now,
        version: 1,
      };
      await tx.setStockCount(countDoc);

      const lines: StockCountLineDoc[] = [];
      for (const variant of variants) {
        const bal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${input.storeId}_${variant.variantId}`
        );
        const line: StockCountLineDoc = {
          lineId: `${countId}_${variant.variantId}`,
          countId,
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          productId: variant.productId,
          variantId: variant.variantId,
          expectedBase: bal?.quantityBase ?? null,
          expectedAt: now,
          status: 'pending',
        };
        await tx.setCountLine(line);
        lines.push(line);
      }

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createStockCount',
        scopeIds: { storeId: input.storeId, countId },
        requestHash: idem.requestHash,
        resultRef: { count: countDoc, lines },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: countId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { count: countDoc, lines },
      });
    });
  }

  async recordCountLine(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(RecordCountLineSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const count = await tx.getStockCount(input.merchantId, input.countId);
      if (!count) throw new AppDomainError('NOT_FOUND', 'Stock count session not found.');

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_COUNT, PERMISSION_KEYS.STOCKTAKE_MANAGE],
        storeId: count.storeId,
      });

      if (count.status !== 'open') {
        throw new AppDomainError('COUNT_NOT_OPEN', `Stock count is already ${count.status}.`);
      }

      const lines = await tx.listCountLines(ctx.merchant.merchantId, count.countId);
      const existingLine = lines.find((l) => l.variantId === input.variantId);
      const variant = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!variant) throw new AppDomainError('NOT_FOUND', 'Variant not found.');

      const conv = resolveConfirmedUnitConversion(variant, input.unitId);
      const countedBase =
        input.countedEntered === 0
          ? 0
          : computeExactQuantityBase(input.countedEntered, conv.factorToBase);

      const bal = await tx.getBalance(
        ctx.merchant.merchantId,
        `${count.storeId}_${variant.variantId}`
      );
      const countedAt = input.countedAt ? new Date(input.countedAt).toISOString() : now;

      const updatedLine: StockCountLineDoc = {
        lineId: existingLine?.lineId ?? `${count.countId}_${variant.variantId}`,
        countId: count.countId,
        merchantId: ctx.merchant.merchantId,
        storeId: count.storeId,
        productId: variant.productId,
        variantId: variant.variantId,
        expectedBase: bal?.quantityBase ?? null,
        expectedAt: countedAt,
        countedEntered: input.countedEntered,
        unitEnteredId: input.unitId,
        conversionFactorSnapshot: conv.factorToBase,
        countedBase,
        countedAt,
        countedBy: ctx.caller.uid,
        status: 'counted',
        ...(input.notes ? { notes: input.notes } : {}),
      };

      await tx.setCountLine(updatedLine);
      return formatMutationResponse({
        resourceId: updatedLine.lineId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { line: updatedLine },
      });
    });
  }

  async completeStockCount(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CompleteStockCountSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const count = await tx.getStockCount(input.merchantId, input.countId);
      if (!count) throw new AppDomainError('NOT_FOUND', 'Stock count session not found.');

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [
          PERMISSION_KEYS.STOCK_COUNT_COMPLETE,
          PERMISSION_KEYS.STOCKTAKE_MANAGE,
        ],
        storeId: count.storeId,
      });

      const opKey = makeOperationKey('completeStockCount', count.countId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: count.countId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      if (count.status !== 'open') {
        throw new AppDomainError('COUNT_NOT_OPEN', `Stock count is already ${count.status}.`);
      }

      const lines = await tx.listCountLines(ctx.merchant.merchantId, count.countId);
      const countedLines = lines.filter(
        (l) => l.status === 'counted' && typeof l.countedBase === 'number'
      );
      const allMovements = await tx.listMovements(ctx.merchant.merchantId);
      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);

      const appliedLines: StockCountLineDoc[] = [];
      const pendingApprovalLines: StockAdjustmentLine[] = [];
      const createdMovements = [];
      const steps: NonNullable<OperationJournalDoc['steps']> = [];

      for (let i = 0; i < countedLines.length; i++) {
        const line = countedLines[i];
        const variant = (await tx.getVariant(ctx.merchant.merchantId, line.variantId))!;
        const product = (await tx.getProduct(ctx.merchant.merchantId, line.productId))!;
        const balance = await tx.getBalance(
          ctx.merchant.merchantId,
          `${count.storeId}_${line.variantId}`
        );

        const countTime = line.countedAt ?? line.expectedAt;
        // Time-aware physical count delta (PDF p.31):
        // Adjust expected at count time by subtracting movements recorded after countTime
        const movementsAfterCount = allMovements
          .filter(
            (m) =>
              m.storeId === count.storeId &&
              m.variantId === line.variantId &&
              m.occurredAt > countTime
          )
          .reduce((acc, m) => acc + m.quantityBaseSigned, 0);

        const currentQty = balance?.quantityBase ?? null;
        const expectedAtCountTime =
          currentQty === null ? 0 : currentQty - movementsAfterCount;
        const differenceBase = line.countedBase! - expectedAtCountTime;

        const appliedLine: StockCountLineDoc = {
          ...line,
          expectedBase: expectedAtCountTime,
          differenceBase,
          status: 'applied',
        };
        await tx.setCountLine(appliedLine);
        appliedLines.push(appliedLine);

        if (differenceBase === 0) {
          // Exact match: mark balance verified without inserting a zero-qty ledger movement
          if (balance) {
            await tx.setBalance({
              ...balance,
              state: 'verified',
              lastVerifiedAt: countTime,
              lastVerifiedBy: line.countedBy ?? ctx.caller.uid,
              lastVerificationMethod: 'physical_count',
              requiresReview: (balance.quantityBase ?? 0) < 0,
              updatedAt: now,
            });
          } else {
            await tx.setBalance({
              balanceId: `${count.storeId}_${variant.variantId}`,
              merchantId: ctx.merchant.merchantId,
              storeId: count.storeId,
              productId: product.productId,
              variantId: variant.variantId,
              quantityBase: 0,
              state: 'verified',
              lastVerifiedAt: countTime,
              lastVerifiedBy: line.countedBy ?? ctx.caller.uid,
              lastVerificationMethod: 'physical_count',
              avgCostMicroPerBase: null,
              costStatus: 'unknown',
              valueMinor: 0,
              reorderThresholdBase: getStoreReorderThreshold(product, variant, count.storeId),
              belowThreshold: false,
              requiresReview: false,
              lastSequence: 0,
              lastMovementId: null,
              updatedAt: now,
            });
          }
          continue;
        }

        const absDiff = Math.abs(differenceBase);
        const diffValueMinor =
          balance?.avgCostMicroPerBase !== null && balance?.avgCostMicroPerBase !== undefined
            ? computeLineCostMinor(balance.avgCostMicroPerBase, absDiff)
            : 0;
        const aboveThreshold =
          (absDiff > ctx.settings.adjustmentApprovalQuantityThreshold ||
            diffValueMinor > ctx.settings.adjustmentApprovalValueThresholdMinor) &&
          ctx.membership.roleId !== 'owner' &&
          !ctx.membership.permissions.includes(PERMISSION_KEYS.STOCK_ADJUST_APPROVE);

        if (aboveThreshold) {
          pendingApprovalLines.push({
            productId: product.productId,
            variantId: variant.variantId,
            quantityBaseSigned: differenceBase,
            unitEnteredId: line.unitEnteredId,
            currentBalanceSeen: currentQty,
            valueMinor: diffValueMinor,
            costStatus: balance?.costStatus ?? 'unknown',
          });
          continue;
        }

        const { movement } = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: count.storeId,
          product,
          variant,
          existingBalance: balance,
          movementType: 'count_adjustment',
          quantityBaseSigned: differenceBase,
          unitCostMicroPerBase: balance?.avgCostMicroPerBase ?? null,
          costStatus: balance?.costStatus ?? 'unknown',
          referenceType: 'stock_count',
          referenceId: count.countId,
          referenceLineId: line.lineId,
          actorId: ctx.caller.uid,
          source: 'user_interface',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: `${input.idempotencyKey}_${line.lineId}`,
          movementGuardKey: `cnt_${count.countId}_${line.lineId}`,
          occurredAt: now,
          recordedAt: now,
          businessDate,
          confidenceLevel: 'verified',
          method: 'physical_count',
          reasonCode: 'count_difference',
          notes:
            input.notes ??
            `Physical count at ${countTime}: counted ${line.countedBase}, expected ${expectedAtCountTime}.`,
        });
        createdMovements.push(movement);
        steps.push({
          chunkIndex: Math.floor(i / 100),
          applied: true,
          movementIds: [movement.movementId],
          updatedAt: now,
        });
      }

      let pendingAdjustment: StockAdjustmentDoc | null = null;
      if (pendingApprovalLines.length > 0) {
        const adjId = createReferenceId('adj');
        pendingAdjustment = {
          adjustmentId: adjId,
          merchantId: ctx.merchant.merchantId,
          storeId: count.storeId,
          status: 'pending_approval',
          reasonCode: 'count_difference',
          lines: pendingApprovalLines,
          notes: input.notes ?? `Above-threshold differences from count ${count.countId}.`,
          evidencePaths: [],
          requestedBy: ctx.caller.uid,
          requestedAt: now,
          idempotencyKey: `${input.idempotencyKey}_adj`,
          movementIds: [],
          version: 1,
        };
        await tx.setStockAdjustment(pendingAdjustment);
      }

      const completedCount: StockCountDoc = {
        ...count,
        status: 'completed',
        completedBy: ctx.caller.uid,
        completedAt: now,
        adjustmentId: pendingAdjustment?.adjustmentId ?? null,
        version: count.version + 1,
      };
      await tx.setStockCount(completedCount);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: count.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'stock_count.completed',
          targetCollection: 'stock_counts',
          targetId: count.countId,
          summary: `Completed physical stock count (${countedLines.length} counted, ${lines.length - countedLines.length} untouched).`,
          after: {
            movementsCreated: createdMovements.length,
            pendingApprovals: pendingApprovalLines.length,
          },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      const resultPayload = {
        count: completedCount,
        appliedLines,
        untouchedCount: lines.length - countedLines.length,
        movements: createdMovements,
        pendingAdjustment,
      };

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'completeStockCount',
        scopeIds: { storeId: count.storeId, countId: count.countId },
        requestHash: idem.requestHash,
        resultRef: resultPayload,
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: count.countId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: resultPayload,
      });
    });
  }

  async reconcileBalance(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReconcileSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_RECONCILE, PERMISSION_KEYS.STOCK_VIEW],
        storeId: input.storeId,
      });

      const balanceId = `${input.storeId}_${input.variantId}`;
      const cached = await tx.getBalance(ctx.merchant.merchantId, balanceId);
      const movements = (await tx.listMovements(ctx.merchant.merchantId))
        .filter((m) => m.storeId === input.storeId && m.variantId === input.variantId)
        .sort((a, b) => a.sequence - b.sequence);

      let sequenceGap = false;
      let ledgerQtySum = 0;
      let runningAvgCost: number | null = null;
      let runningCostStatus: 'known' | 'estimated' | 'unknown' = 'unknown';

      for (let idx = 0; idx < movements.length; idx++) {
        const m = movements[idx];
        if (m.sequence !== idx + 1) {
          sequenceGap = true;
        }
        const prevQty = ledgerQtySum;
        ledgerQtySum += m.quantityBaseSigned;
        if (
          (m.movementType === 'receipt' ||
            m.movementType === 'opening' ||
            m.movementType === 'transfer_in') &&
          m.quantityBaseSigned > 0 &&
          m.unitCostMicroPerBase !== null &&
          m.costStatus !== 'unknown'
        ) {
          const calc = calculateWeightedAverageCostMicro({
            oldQtyBase: prevQty,
            oldAvgCostMicro: runningAvgCost,
            oldCostStatus: runningCostStatus,
            receivedQtyBase: m.quantityBaseSigned,
            receivedUnitCostMicro: m.unitCostMicroPerBase,
          });
          runningAvgCost = calc.avgCostMicroPerBase;
          runningCostStatus = m.costStatus === 'estimated' ? 'estimated' : calc.costStatus;
        }
      }

      const cachedQty = cached?.quantityBase ?? null;
      const qtyMismatch =
        movements.length > 0 ? cachedQty !== ledgerQtySum : cachedQty !== null && cachedQty !== 0;

      let issue: IntegrityIssueDoc | null = null;
      if (sequenceGap || qtyMismatch) {
        issue = {
          issueId: createReferenceId('iss'),
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          issueType: sequenceGap ? 'sequence_gap' : 'balance_mismatch',
          severity: 'critical',
          targetCollection: 'stock_balances',
          targetId: balanceId,
          expectedSummary: {
            ledgerQuantityBase: ledgerQtySum,
            movementCount: movements.length,
            sequenceContiguous: !sequenceGap,
          },
          actualSummary: {
            cachedQuantityBase: cachedQty,
            cachedLastSequence: cached?.lastSequence ?? 0,
          },
          status: 'open',
          detectedAt: now,
        };
        await tx.setIntegrityIssue(issue);
      }

      return {
        inSync: !issue,
        balanceId,
        movementCount: movements.length,
        ledgerQuantityBase: movements.length > 0 ? ledgerQtySum : null,
        cachedQuantityBase: cachedQty,
        sequenceGap,
        issue,
      };
    });
  }

  async rebuildBalance(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReconcileSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.BALANCE_REBUILD],
        storeId: input.storeId,
        requireRecentAuth: true,
        recentAuthTimestampMs: input.recentAuthTimestampMs,
      });

      const variant = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!variant) throw new AppDomainError('NOT_FOUND', 'Variant not found.');
      const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
      if (!product) throw new AppDomainError('NOT_FOUND', 'Product not found.');

      const balanceId = `${input.storeId}_${variant.variantId}`;
      const before = await tx.getBalance(ctx.merchant.merchantId, balanceId);
      const movements = (await tx.listMovements(ctx.merchant.merchantId))
        .filter((m) => m.storeId === input.storeId && m.variantId === variant.variantId)
        .sort((a, b) => a.sequence - b.sequence);

      let qtySum = 0;
      let avgCost: number | null = null;
      let costStatus: 'known' | 'estimated' | 'unknown' = 'unknown';
      let lastVerifiedAt: string | null = null;
      let lastVerifiedBy: string | null = null;
      let lastVerificationMethod: StockBalanceDoc['lastVerificationMethod'] = null;
      let state: StockBalanceDoc['state'] = 'unknown';

      for (const m of movements) {
        const prevQty = qtySum;
        qtySum += m.quantityBaseSigned;
        if (
          (m.movementType === 'receipt' ||
            m.movementType === 'opening' ||
            m.movementType === 'transfer_in') &&
          m.quantityBaseSigned > 0 &&
          m.unitCostMicroPerBase !== null &&
          m.costStatus !== 'unknown'
        ) {
          const calc = calculateWeightedAverageCostMicro({
            oldQtyBase: prevQty,
            oldAvgCostMicro: avgCost,
            oldCostStatus: costStatus,
            receivedQtyBase: m.quantityBaseSigned,
            receivedUnitCostMicro: m.unitCostMicroPerBase,
          });
          avgCost = calc.avgCostMicroPerBase;
          costStatus = m.costStatus === 'estimated' ? 'estimated' : calc.costStatus;
        }
        if (
          (m.movementType === 'count_adjustment' || m.movementType === 'opening') &&
          m.confidenceLevel === 'verified'
        ) {
          state = 'verified';
          lastVerifiedAt = m.occurredAt;
          lastVerifiedBy = m.actorId;
          lastVerificationMethod = m.method ?? 'physical_count';
        } else if (m.movementType === 'opening' && m.confidenceLevel === 'estimated') {
          state = 'estimated';
        }
      }

      if (movements.length > 0 && qtySum < 0) state = 'negative';
      else if (movements.length > 0 && state === 'unknown') state = 'mixed';

      const lastMov = movements[movements.length - 1];
      const threshold = getStoreReorderThreshold(product, variant, input.storeId);
      const rebuilt: StockBalanceDoc = {
        balanceId,
        merchantId: ctx.merchant.merchantId,
        storeId: input.storeId,
        productId: product.productId,
        variantId: variant.variantId,
        quantityBase: movements.length > 0 ? qtySum : null,
        state,
        lastVerifiedAt,
        lastVerifiedBy,
        lastVerificationMethod,
        avgCostMicroPerBase: avgCost,
        costStatus,
        valueMinor:
          avgCost !== null && movements.length > 0
            ? qtySum >= 0
              ? computeLineCostMinor(avgCost, qtySum)
              : -computeLineCostMinor(avgCost, Math.abs(qtySum))
            : null,
        reorderThresholdBase: threshold,
        belowThreshold: state !== 'unknown' && threshold !== null && qtySum <= threshold,
        requiresReview: qtySum < 0,
        lastSequence: lastMov?.sequence ?? 0,
        lastMovementId: lastMov?.movementId ?? null,
        updatedAt: now,
      };

      await tx.setBalance(rebuilt);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: input.storeId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'stock_balance.rebuilt',
          targetCollection: 'stock_balances',
          targetId: balanceId,
          summary: `Rebuilt balance ${balanceId} from ${movements.length} ledger movement(s).`,
          before: before ? { quantityBase: before.quantityBase, lastSequence: before.lastSequence } : undefined,
          after: { quantityBase: rebuilt.quantityBase, lastSequence: rebuilt.lastSequence },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: balanceId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { balance: rebuilt },
      });
    });
  }

  async createTransferDraft(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateTransferDraftSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      if (input.fromStoreId === input.toStoreId) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'Source and destination stores must be distinct.'
        );
      }

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.TRANSFER_CREATE, PERMISSION_KEYS.STOCK_ADJUST],
        storeId: input.fromStoreId,
        secondStoreId: input.toStoreId,
        checkSecondStoreAccess: false, // Creator needs source store access + valid merchant destination store
      });

      const opKey = makeOperationKey('createTransferDraft', input.fromStoreId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { transfer: TransferDoc };
        return formatMutationResponse({
          resourceId: cached.transfer.transferId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const lines: TransferLineDoc[] = [];
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const variant = await tx.getVariant(ctx.merchant.merchantId, l.variantId);
        if (!variant || variant.status === 'archived') {
          throw new AppDomainError('NOT_FOUND', `Variant ${l.variantId} not found.`);
        }
        const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
        if (!product || product.status === 'archived') {
          throw new AppDomainError('NOT_FOUND', `Product ${variant.productId} not found.`);
        }
        if (
          product.storeScope === 'selected_stores' &&
          (!product.allowedStoreIds.includes(input.fromStoreId) ||
            !product.allowedStoreIds.includes(input.toStoreId))
        ) {
          throw new AppDomainError(
            'FORBIDDEN_STORE',
            `Product "${product.name}" must be allowed in both source and destination stores.`
          );
        }

        const conv = resolveConfirmedUnitConversion(variant, l.unitId);
        const qtyBase = computeExactQuantityBase(l.quantity, conv.factorToBase);

        lines.push({
          lineId: createReferenceId('tfl'),
          productId: product.productId,
          variantId: variant.variantId,
          nameSnapshot: product.name,
          variantLabelSnapshot: variant.label,
          unitId: l.unitId,
          unitSnapshot: conv.displayUnitName,
          conversionFactorSnapshot: conv.factorToBase,
          quantityDispatchedBase: qtyBase,
          quantityReceivedBase: 0,
          quantityCancelledBase: 0,
          quantityDiscrepancyBase: 0,
          costMicroPerBase: null,
          costStatus: 'unknown',
          movementOutIds: [],
          movementInIds: [],
        });
      }

      const transferNumber = await allocateNextNumber(
        tx,
        ctx.merchant.merchantId,
        input.fromStoreId,
        'transfer',
        now
      );
      const transferId = createReferenceId('trf');
      const transfer: TransferDoc = {
        transferId,
        transferNumber,
        merchantId: ctx.merchant.merchantId,
        fromStoreId: input.fromStoreId,
        toStoreId: input.toStoreId,
        status: 'draft',
        lines,
        notes: input.notes ?? null,
        discrepancyResolution: null,
        statusHistory: [{ status: 'draft', actorId: ctx.caller.uid, at: now }],
        idempotencyKey: input.idempotencyKey,
        version: 1,
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };

      await tx.setTransfer(transfer);
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createTransferDraft',
        scopeIds: { fromStoreId: input.fromStoreId, toStoreId: input.toStoreId, transferId },
        requestHash: idem.requestHash,
        resultRef: { transfer },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: transferId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { transfer },
      });
    });
  }

  async dispatchTransfer(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(DispatchTransferSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.TRANSFER_DISPATCH, PERMISSION_KEYS.TRANSFER_CREATE],
      });
      const existing = await tx.getTransfer(input.merchantId, input.transferId);
      if (!existing) throw new AppDomainError('NOT_FOUND', 'Transfer not found.');
      if (!canMemberAccessStore(ctx.membership, existing.fromStoreId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to the source store.');
      }

      const opKey = makeOperationKey('dispatchTransfer', existing.transferId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: existing.transferId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      if (existing.status !== 'draft') {
        throw new AppDomainError('CONFLICT', `Transfer is in status "${existing.status}" and cannot be dispatched.`);
      }

      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);
      const updatedLines: TransferLineDoc[] = [];

      for (const line of existing.lines) {
        const variant = (await tx.getVariant(ctx.merchant.merchantId, line.variantId))!;
        const product = (await tx.getProduct(ctx.merchant.merchantId, line.productId))!;
        const sourceBal = await tx.getBalance(
          ctx.merchant.merchantId,
          `${existing.fromStoreId}_${line.variantId}`
        );

        const curQty = sourceBal?.quantityBase ?? 0;
        const resultingQty = curQty - line.quantityDispatchedBase;
        if (resultingQty < 0) {
          const policy = resolveEffectiveNegativeStockPolicy(
            ctx.settings,
            existing.fromStoreId,
            sourceBal?.state ?? 'unknown'
          );
          if (policy === 'block') {
            throw new AppDomainError(
              'INSUFFICIENT_STOCK',
              `Insufficient stock in source store for "${product.name}".`
            );
          }
        }

        const costMicro = sourceBal?.avgCostMicroPerBase ?? null;
        const costStatus = costMicro === null ? 'unknown' : sourceBal?.costStatus ?? 'unknown';

        const { movement } = await applyMovementAndBalance(tx, {
          merchant: ctx.merchant,
          storeId: existing.fromStoreId,
          product,
          variant,
          existingBalance: sourceBal,
          movementType: 'transfer_out',
          quantityBaseSigned: -line.quantityDispatchedBase,
          unitCostMicroPerBase: costMicro,
          costStatus,
          referenceType: 'transfer',
          referenceId: existing.transferId,
          referenceLineId: line.lineId,
          actorId: ctx.caller.uid,
          source: 'user_interface',
          clientOperationId: input.idempotencyKey,
          idempotencyKey: `${input.idempotencyKey}_${line.lineId}`,
          movementGuardKey: `trf_out_${existing.transferId}_${line.lineId}`,
          occurredAt: now,
          recordedAt: now,
          businessDate,
          reasonCode: 'branch_transfer_dispatch',
          notes: `Dispatched to store ${existing.toStoreId}`,
        });

        updatedLines.push({
          ...line,
          costMicroPerBase: costMicro,
          costStatus,
          movementOutIds: [movement.movementId],
        });
      }

      const dispatched: TransferDoc = {
        ...existing,
        status: 'dispatched',
        lines: updatedLines,
        dispatchedBy: ctx.caller.uid,
        dispatchedAt: now,
        statusHistory: [
          ...existing.statusHistory,
          { status: 'dispatched', actorId: ctx.caller.uid, at: now },
        ],
        version: existing.version + 1,
        updatedAt: now,
      };
      await tx.setTransfer(dispatched);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          storeId: existing.fromStoreId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'transfer.dispatched',
          targetCollection: 'transfers',
          targetId: dispatched.transferId,
          summary: `Dispatched transfer ${dispatched.transferNumber} to ${dispatched.toStoreId}.`,
          after: { status: 'dispatched', fromStoreId: dispatched.fromStoreId, toStoreId: dispatched.toStoreId },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'dispatchTransfer',
        scopeIds: { fromStoreId: existing.fromStoreId, transferId: existing.transferId },
        requestHash: idem.requestHash,
        resultRef: { transfer: dispatched },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: dispatched.transferId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { transfer: dispatched },
      });
    });
  }

  async receiveTransfer(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ReceiveTransferSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.TRANSFER_RECEIVE, PERMISSION_KEYS.TRANSFER_CREATE],
      });
      const existing = await tx.getTransfer(input.merchantId, input.transferId);
      if (!existing) throw new AppDomainError('NOT_FOUND', 'Transfer not found.');
      if (!canMemberAccessStore(ctx.membership, existing.toStoreId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to the destination store.');
      }

      const opKey = makeOperationKey('receiveTransfer', existing.transferId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: existing.transferId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      if (existing.status !== 'dispatched' && existing.status !== 'partially_received') {
        throw new AppDomainError(
          'CONFLICT',
          `Transfer in status "${existing.status}" cannot receive goods.`
        );
      }

      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);
      const lineMap = new Map(existing.lines.map((l) => [l.lineId, { ...l }]));

      for (const rxLine of input.lines) {
        const line = lineMap.get(rxLine.lineId);
        if (!line) throw new AppDomainError('NOT_FOUND', `Transfer line ${rxLine.lineId} not found.`);
        const variant = (await tx.getVariant(ctx.merchant.merchantId, line.variantId))!;
        const product = (await tx.getProduct(ctx.merchant.merchantId, line.productId))!;
        const conv = resolveConfirmedUnitConversion(variant, rxLine.unitId);

        const rxBase =
          rxLine.quantityReceived === 0
            ? 0
            : computeExactQuantityBase(rxLine.quantityReceived, conv.factorToBase);

        const maxAllowed =
          line.quantityDispatchedBase - line.quantityReceivedBase - line.quantityCancelledBase;
        if (rxBase > maxAllowed) {
          throw new AppDomainError(
            'OVER_RECEIPT',
            `Received quantity ${rxBase} exceeds in-transit remainder ${maxAllowed} for "${line.nameSnapshot}".`
          );
        }

        if (rxBase > 0) {
          const destBal = await tx.getBalance(
            ctx.merchant.merchantId,
            `${existing.toStoreId}_${line.variantId}`
          );
          const { movement } = await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: existing.toStoreId,
            product,
            variant,
            existingBalance: destBal,
            movementType: 'transfer_in',
            quantityBaseSigned: rxBase,
            unitCostMicroPerBase: line.costMicroPerBase,
            costStatus: line.costStatus,
            recalculateWeightedAverageOnPositiveReceipt: line.costStatus !== 'unknown',
            referenceType: 'transfer',
            referenceId: existing.transferId,
            referenceLineId: line.lineId,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: `${input.idempotencyKey}_${line.lineId}`,
            movementGuardKey: `trf_in_${existing.transferId}_${line.lineId}_${input.idempotencyKey}`,
            occurredAt: now,
            recordedAt: now,
            businessDate,
            reasonCode: 'branch_transfer_receipt',
            notes: `Received from store ${existing.fromStoreId}`,
          });
          line.quantityReceivedBase += rxBase;
          line.movementInIds = [...line.movementInIds, movement.movementId];
        }
        lineMap.set(line.lineId, line);
      }

      const nextLines = Array.from(lineMap.values()).map((l) => {
        const remaining = l.quantityDispatchedBase - l.quantityReceivedBase - l.quantityCancelledBase;
        return {
          ...l,
          quantityDiscrepancyBase: input.closeWithDiscrepancy ? remaining : l.quantityDiscrepancyBase,
        };
      });

      const allComplete = nextLines.every(
        (l) => l.quantityDispatchedBase === l.quantityReceivedBase + l.quantityCancelledBase
      );
      const anyDiscrepancy =
        input.closeWithDiscrepancy && nextLines.some((l) => l.quantityDiscrepancyBase > 0);

      const nextStatus: TransferDoc['status'] = allComplete
        ? 'received'
        : anyDiscrepancy
        ? 'discrepancy'
        : 'partially_received';

      const sameActorFlagged =
        ctx.settings.fourEyesTransferReview && existing.dispatchedBy === ctx.caller.uid;

      const updated: TransferDoc = {
        ...existing,
        status: nextStatus,
        lines: nextLines,
        receivedBy: ctx.caller.uid,
        receivedAt: now,
        sameActorFlagged: Boolean(sameActorFlagged || existing.sameActorFlagged),
        statusHistory: [
          ...existing.statusHistory,
          {
            status: nextStatus,
            actorId: ctx.caller.uid,
            at: now,
            ...(sameActorFlagged ? { note: 'Same actor dispatched and received' } : {}),
          },
        ],
        version: existing.version + 1,
        updatedAt: now,
      };
      await tx.setTransfer(updated);

      const warnings: AppWarning[] = sameActorFlagged
        ? [
            {
              code: 'SAME_ACTOR_TRANSFER',
              message: 'Transfer was dispatched and received by the same user.',
            },
          ]
        : [];

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'receiveTransfer',
        scopeIds: { toStoreId: existing.toStoreId, transferId: existing.transferId },
        requestHash: idem.requestHash,
        resultRef: { transfer: updated },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: updated.transferId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: { transfer: updated },
      });
    });
  }

  async resolveTransferDiscrepancy(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ResolveTransferDiscrepancySchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.STOCK_ADJUST_APPROVE, PERMISSION_KEYS.TRANSFER_CREATE],
      });
      const existing = await tx.getTransfer(input.merchantId, input.transferId);
      if (!existing) throw new AppDomainError('NOT_FOUND', 'Transfer not found.');
      const targetStoreId = input.attributedStoreId ?? existing.fromStoreId;
      if (!canMemberAccessStore(ctx.membership, targetStoreId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to that store.');
      }

      if (existing.status !== 'discrepancy' && existing.status !== 'partially_received') {
        throw new AppDomainError('CONFLICT', 'Transfer has no open discrepancy to resolve.');
      }

      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);
      const nextLines = [...existing.lines];

      if (input.resolutionType === 'return_to_source') {
        for (const l of nextLines) {
          const remainder = l.quantityDispatchedBase - l.quantityReceivedBase - l.quantityCancelledBase;
          if (remainder <= 0) continue;
          const variant = (await tx.getVariant(ctx.merchant.merchantId, l.variantId))!;
          const product = (await tx.getProduct(ctx.merchant.merchantId, l.productId))!;
          const sourceBal = await tx.getBalance(
            ctx.merchant.merchantId,
            `${existing.fromStoreId}_${l.variantId}`
          );
          await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: existing.fromStoreId,
            product,
            variant,
            existingBalance: sourceBal,
            movementType: 'transfer_cancel',
            quantityBaseSigned: remainder,
            unitCostMicroPerBase: l.costMicroPerBase,
            costStatus: l.costStatus,
            referenceType: 'transfer',
            referenceId: existing.transferId,
            referenceLineId: l.lineId,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: `${input.idempotencyKey}_ret_${l.lineId}`,
            movementGuardKey: `trf_ret_${existing.transferId}_${l.lineId}`,
            occurredAt: now,
            recordedAt: now,
            businessDate,
            reasonCode: 'transfer_discrepancy_return',
            notes: input.notes,
          });
          l.quantityCancelledBase += remainder;
          l.quantityDiscrepancyBase = 0;
        }
      } else if (input.resolutionType === 'in_transit_loss') {
        const attrStoreId = input.attributedStoreId ?? existing.fromStoreId;
        for (const l of nextLines) {
          const remainder = l.quantityDispatchedBase - l.quantityReceivedBase - l.quantityCancelledBase;
          if (remainder <= 0) continue;
          const variant = (await tx.getVariant(ctx.merchant.merchantId, l.variantId))!;
          const product = (await tx.getProduct(ctx.merchant.merchantId, l.productId))!;
          const storeBal = await tx.getBalance(ctx.merchant.merchantId, `${attrStoreId}_${l.variantId}`);
          // Record loss at attributed store; note goods already left source on dispatch, so we record loss & close
          await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: attrStoreId,
            product,
            variant,
            existingBalance: storeBal,
            movementType: 'loss',
            quantityBaseSigned: -remainder,
            unitCostMicroPerBase: l.costMicroPerBase,
            costStatus: l.costStatus,
            referenceType: 'transfer',
            referenceId: existing.transferId,
            referenceLineId: l.lineId,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: `${input.idempotencyKey}_loss_${l.lineId}`,
            movementGuardKey: `trf_loss_${existing.transferId}_${l.lineId}`,
            occurredAt: now,
            recordedAt: now,
            businessDate,
            reasonCode: 'in_transit_loss',
            notes: input.notes,
          });
          l.quantityCancelledBase += remainder;
          l.quantityDiscrepancyBase = 0;
        }
      }

      const nextStatus: TransferDoc['status'] =
        input.resolutionType === 'later_arrival' ? 'partially_received' : 'received';

      const updated: TransferDoc = {
        ...existing,
        status: nextStatus,
        lines: nextLines,
        discrepancyResolution: {
          resolutionType: input.resolutionType,
          ...(input.attributedStoreId ? { attributedStoreId: input.attributedStoreId } : {}),
          resolvedBy: ctx.caller.uid,
          resolvedAt: now,
          notes: input.notes,
        },
        statusHistory: [
          ...existing.statusHistory,
          { status: nextStatus, actorId: ctx.caller.uid, at: now, note: input.notes },
        ],
        version: existing.version + 1,
        updatedAt: now,
      };
      await tx.setTransfer(updated);

      return formatMutationResponse({
        resourceId: updated.transferId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { transfer: updated },
      });
    });
  }

  async cancelTransfer(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CancelTransferSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.TRANSFER_CREATE, PERMISSION_KEYS.TRANSFER_DISPATCH],
      });
      const existing = await tx.getTransfer(input.merchantId, input.transferId);
      if (!existing) throw new AppDomainError('NOT_FOUND', 'Transfer not found.');
      if (!canMemberAccessStore(ctx.membership, existing.fromStoreId)) {
        throw new AppDomainError('FORBIDDEN_STORE', 'You do not have access to the source store.');
      }

      if (existing.status === 'cancelled' || existing.status === 'received') {
        throw new AppDomainError('CONFLICT', `Transfer is already ${existing.status}.`);
      }
      const anyReceived = existing.lines.some((l) => l.quantityReceivedBase > 0);
      if (anyReceived) {
        throw new AppDomainError(
          'CONFLICT',
          'Cannot cancel a transfer after goods have already been received; use discrepancy resolution instead.'
        );
      }

      const businessDate = computeBusinessDate(now, ctx.merchant.timezone);
      const nextLines = existing.lines.map((l) => ({ ...l }));

      if (existing.status === 'dispatched') {
        for (const l of nextLines) {
          const variant = (await tx.getVariant(ctx.merchant.merchantId, l.variantId))!;
          const product = (await tx.getProduct(ctx.merchant.merchantId, l.productId))!;
          const sourceBal = await tx.getBalance(
            ctx.merchant.merchantId,
            `${existing.fromStoreId}_${l.variantId}`
          );
          await applyMovementAndBalance(tx, {
            merchant: ctx.merchant,
            storeId: existing.fromStoreId,
            product,
            variant,
            existingBalance: sourceBal,
            movementType: 'transfer_cancel',
            quantityBaseSigned: l.quantityDispatchedBase,
            unitCostMicroPerBase: l.costMicroPerBase,
            costStatus: l.costStatus,
            referenceType: 'transfer',
            referenceId: existing.transferId,
            referenceLineId: l.lineId,
            actorId: ctx.caller.uid,
            source: 'user_interface',
            clientOperationId: input.idempotencyKey,
            idempotencyKey: `${input.idempotencyKey}_${l.lineId}`,
            movementGuardKey: `trf_cancel_${existing.transferId}_${l.lineId}`,
            occurredAt: now,
            recordedAt: now,
            businessDate,
            reasonCode: 'transfer_cancelled',
            notes: input.reason,
          });
          l.quantityCancelledBase = l.quantityDispatchedBase;
        }
      }

      const cancelled: TransferDoc = {
        ...existing,
        status: 'cancelled',
        lines: nextLines,
        statusHistory: [
          ...existing.statusHistory,
          { status: 'cancelled', actorId: ctx.caller.uid, at: now, note: input.reason },
        ],
        version: existing.version + 1,
        updatedAt: now,
      };
      await tx.setTransfer(cancelled);

      return formatMutationResponse({
        resourceId: cancelled.transferId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { transfer: cancelled },
      });
    });
  }
}
