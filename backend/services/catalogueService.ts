// Batch 2 Product, Variant, Unit Conversion, Category & Alias Engine (PDF Pages 6-12, 35, 46)

import { z } from 'zod';
import {
  AppDomainError,
  ArchiveOrRestoreProductSchema,
  ConfigureUnitConversionSchema,
  CreateCategorySchema,
  CreateProductSchema,
  CreateUnitSchema,
  CreateVariantSchema,
  ListProductsSchema,
  MergeProductsSchema,
  PERMISSION_KEYS,
  UpdateProductSchema,
  UpdateVariantSchema,
  buildSearchTokens,
  createReferenceId,
  hasAnyEffectivePermission,
  normalizeSearchText,
  parseStrictInput,
  type AppWarning,
  type CategoryDoc,
  type ProductAliasDoc,
  type ProductDoc,
  type ProductRevisionDoc,
  type ProductVariantDoc,
  type StockBalanceDoc,
  type UnitConversionEntry,
  type UnitDoc,
} from '../../src/shared';
import { buildAuditLogEntry } from '../domain/audit';
import type { OperationsRepository, OperationsTransaction } from '../operationsRepository';
import {
  buildUnknownStockBalance,
  canMemberAccessStore,
  canViewFinance,
  checkIdempotencyJournal,
  computeRequestHash,
  decodeCursor,
  encodeCursor,
  formatMutationResponse,
  loadAuthorizedContext,
  makeOperationKey,
  redactBalanceForRole,
  redactProductCostFields,
  redactVariantCostFields,
  writeCompletedOperationJournal,
  type Batch2CallerContext,
} from './batch2Helpers';

const AddAliasSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().trim().min(8).max(160),
    productId: z.string().trim().min(1).max(128),
    variantId: z.string().trim().min(1).max(128).nullable().optional(),
    alias: z.string().trim().min(1).max(120),
  })
  .strict();

const SearchByCodeSchema = z
  .object({
    merchantId: z.string().trim().min(1).max(128),
    code: z.string().trim().min(1).max(128),
    storeId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

function normalizeCodeKey(code: string): string {
  return code.trim().toLowerCase();
}

function validateStorageImagePaths(merchantId: string, productId: string, paths: string[] | undefined): void {
  if (!paths) return;
  const expectedPrefix = `merchants/${merchantId}/products/${productId}/`;
  for (const p of paths) {
    if (p.startsWith('http://') || p.startsWith('https://') || !p.startsWith(expectedPrefix)) {
      throw new AppDomainError(
        'VALIDATION_FAILED',
        `Product image paths must reside under "${expectedPrefix}" (never public URLs).`,
        { fields: { imagePaths: 'Invalid Firebase Storage path.' } }
      );
    }
  }
}

async function rebuildProductSearchTokens(
  tx: OperationsTransaction,
  merchantId: string,
  product: ProductDoc,
  variants: ProductVariantDoc[]
): Promise<string[]> {
  const aliases = await tx.listAliases(merchantId, product.productId);
  const aliasTexts = aliases.filter((a) => a.status === 'active').map((a) => a.alias);
  const tokenSet = new Set<string>(
    buildSearchTokens({
      name: product.name,
      aliases: aliasTexts,
      sku: product.sku ?? undefined,
      barcode: product.barcode ?? undefined,
    })
  );
  for (const v of variants) {
    if (v.status !== 'active') continue;
    for (const tok of buildSearchTokens({
      name: v.label,
      sku: v.sku ?? undefined,
      barcode: v.barcode ?? undefined,
    })) {
      tokenSet.add(tok);
    }
  }
  return Array.from(tokenSet).slice(0, 120);
}

export class Batch2CatalogueService {
  constructor(private readonly repo: OperationsRepository) {}

  async createUnit(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateUnitSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const opKey = makeOperationKey('createUnit', '', input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { unit: UnitDoc };
        return formatMutationResponse({
          resourceId: cached.unit.unitId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: cached,
        });
      }

      const normalizedName = normalizeSearchText(input.name);
      const existing = await tx.listUnits(ctx.merchant.merchantId);
      if (existing.some((u) => u.normalizedName === normalizedName && u.status === 'active')) {
        throw new AppDomainError('CONFLICT', `Unit "${input.name}" already exists.`, {
          fields: { name: 'Unit name must be unique.' },
        });
      }

      const unitId = createReferenceId('unt');
      const unit: UnitDoc = {
        unitId,
        merchantId: ctx.merchant.merchantId,
        name: input.name,
        normalizedName,
        symbol: input.symbol,
        kind: input.kind,
        status: 'active',
        source: input.source ?? 'user_interface',
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
        version: 1,
      };

      await tx.setUnit(unit);
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createUnit',
        scopeIds: { unitId },
        requestHash: idem.requestHash,
        resultRef: { unitId, unit },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: unitId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { unitId, unit },
      });
    });
  }

  async listUnits(callerCtx: Batch2CallerContext, merchantId: string) {
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_VIEW, PERMISSION_KEYS.PRODUCTS_VIEW],
      });
      const units = (await tx.listUnits(ctx.merchant.merchantId)).filter((u) => u.status === 'active');
      units.sort((a, b) => a.normalizedName.localeCompare(b.normalizedName));
      return {
        items: units,
        totalCount: units.length,
        reasonCode: units.length === 0 ? 'NO_UNITS' : undefined,
      };
    });
  }

  async createCategory(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateCategorySchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const opKey = makeOperationKey('createCategory', '', input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        return formatMutationResponse({
          resourceId: String((idem.result as { categoryId?: string }).categoryId ?? ''),
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      if (input.parentId) {
        const parent = await tx.getCategory(ctx.merchant.merchantId, input.parentId);
        if (!parent || parent.status !== 'active') {
          throw new AppDomainError('NOT_FOUND', 'Parent category not found or archived.');
        }
      }

      const normalizedName = normalizeSearchText(input.name);
      const siblings = await tx.listCategories(ctx.merchant.merchantId);
      const warnings: AppWarning[] = [];
      if (
        siblings.some(
          (c) =>
            c.status === 'active' &&
            (c.parentId ?? null) === (input.parentId ?? null) &&
            c.normalizedName === normalizedName
        )
      ) {
        warnings.push({
          code: 'DUPLICATE_NAME',
          message: `Another category named "${input.name}" already exists.`,
        });
      }

      const categoryId = createReferenceId('cat');
      const category: CategoryDoc = {
        categoryId,
        merchantId: ctx.merchant.merchantId,
        name: input.name,
        normalizedName,
        parentId: input.parentId ?? null,
        sortOrder: input.sortOrder ?? siblings.length + 1,
        status: 'active',
        source: input.source ?? 'user_interface',
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
        version: 1,
      };

      await tx.setCategory(category);
      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createCategory',
        scopeIds: { categoryId },
        requestHash: idem.requestHash,
        resultRef: { categoryId, category },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: categoryId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: { categoryId, category },
      });
    });
  }

  async listCategories(callerCtx: Batch2CallerContext, merchantId: string) {
    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_VIEW, PERMISSION_KEYS.PRODUCTS_VIEW],
      });
      const categories = (await tx.listCategories(ctx.merchant.merchantId)).filter(
        (c) => c.status === 'active'
      );
      categories.sort((a, b) => a.sortOrder - b.sortOrder || a.normalizedName.localeCompare(b.normalizedName));
      return {
        items: categories,
        totalCount: categories.length,
        reasonCode: categories.length === 0 ? 'NO_CATEGORIES' : undefined,
      };
    });
  }

  async createProduct(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateProductSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_CREATE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const opKey = makeOperationKey('createProduct', '', input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const allowFin = canViewFinance(ctx.membership);
        const cached = idem.result as { product: ProductDoc; defaultVariant: ProductVariantDoc };
        return formatMutationResponse({
          resourceId: cached.product.productId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: {
            product: redactProductCostFields(cached.product, allowFin),
            defaultVariant: redactVariantCostFields(cached.defaultVariant, allowFin),
          },
        });
      }

      // Price/cost at creation check if user does not hold product.price.change (unless owner/creator with product.create)
      const baseUnit = await tx.getUnit(ctx.merchant.merchantId, input.baseUnitId);
      if (!baseUnit || baseUnit.status !== 'active') {
        throw new AppDomainError('UNIT_NOT_FOUND', 'Base unit not found in this business.');
      }

      const defaultSaleUnitId = input.defaultSaleUnitId ?? input.baseUnitId;
      if (defaultSaleUnitId !== input.baseUnitId) {
        const saleUnit = await tx.getUnit(ctx.merchant.merchantId, defaultSaleUnitId);
        if (!saleUnit || saleUnit.status !== 'active') {
          throw new AppDomainError('UNIT_NOT_FOUND', 'Default sale unit not found.');
        }
      }

      let categoryNameSnapshot: string | null = null;
      if (input.categoryId) {
        const cat = await tx.getCategory(ctx.merchant.merchantId, input.categoryId);
        if (!cat || cat.status !== 'active') {
          throw new AppDomainError('NOT_FOUND', 'Category not found or archived.');
        }
        categoryNameSnapshot = cat.name;
      }

      if (input.storeScope === 'selected_stores') {
        if (!input.allowedStoreIds || input.allowedStoreIds.length === 0) {
          throw new AppDomainError(
            'VALIDATION_FAILED',
            'Select at least one store when storeScope is selected_stores.'
          );
        }
        const merchantStores = await tx.listStores(ctx.merchant.merchantId);
        const validIds = new Set(merchantStores.filter((s) => s.status === 'active').map((s) => s.storeId));
        for (const sid of input.allowedStoreIds) {
          if (!validIds.has(sid)) {
            throw new AppDomainError('NOT_FOUND', `Store ${sid} does not exist in this business.`);
          }
        }
      }

      // Check barcode & SKU uniqueness via registry docs (PDF p.35)
      if (input.barcode) {
        const bKey = normalizeCodeKey(input.barcode);
        const existingBarcode = await tx.getBarcodeEntry(ctx.merchant.merchantId, bKey);
        if (existingBarcode) {
          throw new AppDomainError(
            'DUPLICATE_BARCODE',
            `Barcode "${input.barcode}" is already assigned to another product.`,
            { details: { existingProductId: existingBarcode.productId, existingVariantId: existingBarcode.variantId } }
          );
        }
      }
      if (input.sku) {
        const sKey = normalizeCodeKey(input.sku);
        const existingSku = await tx.getSkuEntry(ctx.merchant.merchantId, sKey);
        if (existingSku) {
          throw new AppDomainError(
            'DUPLICATE_SKU',
            `SKU "${input.sku}" is already assigned to another variant.`,
            { details: { existingProductId: existingSku.productId, existingVariantId: existingSku.variantId } }
          );
        }
      }

      // Duplicate name soft warning (PDF p.8) — never merges automatically
      const normalizedName = normalizeSearchText(input.name);
      const allProducts = await tx.listProducts(ctx.merchant.merchantId);
      const allAliases = await tx.listAliases(ctx.merchant.merchantId);
      const duplicateCandidates = allProducts.filter(
        (p) => p.status !== 'archived' && p.normalizedName === normalizedName
      );
      const aliasCollisions = allAliases.filter(
        (a) => a.status === 'active' && normalizeSearchText(a.alias) === normalizedName
      );

      const warnings: AppWarning[] = [];
      if (
        (duplicateCandidates.length > 0 || aliasCollisions.length > 0) &&
        !input.acknowledgeDuplicates
      ) {
        warnings.push({
          code: 'DUPLICATE_NAME',
          message: `A product or alias similar to "${input.name}" already exists.`,
          details: {
            candidates: duplicateCandidates.map((c) => ({
              productId: c.productId,
              name: c.name,
              baseUnitId: c.baseUnitId,
              sellingPriceMinor: c.sellingPriceMinor,
            })),
          },
        });
      }

      const productId = createReferenceId('prd');
      const variantId = createReferenceId('var');
      validateStorageImagePaths(ctx.merchant.merchantId, productId, input.imagePaths);

      const sellingPriceMinor = input.sellingPriceMinor ?? null;
      const purchaseCostMinor = input.purchaseCostMinor ?? null;
      const costSource =
        input.costSource ??
        (purchaseCostMinor !== null && purchaseCostMinor !== undefined ? 'merchant_entered' : 'unknown');

      const status: ProductDoc['status'] = sellingPriceMinor !== null ? 'active' : 'draft';

      const product: ProductDoc = {
        productId,
        merchantId: ctx.merchant.merchantId,
        name: input.name,
        normalizedName,
        categoryId: input.categoryId ?? null,
        categoryNameSnapshot,
        ...(input.description ? { description: input.description } : {}),
        imagePaths: input.imagePaths ?? [],
        sku: input.sku ?? null,
        barcode: input.barcode ?? null,
        baseUnitId: baseUnit.unitId,
        baseUnitName: baseUnit.name,
        defaultSaleUnitId,
        sellingPriceMinor,
        purchaseCostMinor,
        costSource,
        reorderThresholdBase: input.reorderThresholdBase ?? null,
        status,
        trackStock: input.trackStock,
        storeScope: input.storeScope,
        allowedStoreIds: input.storeScope === 'selected_stores' ? input.allowedStoreIds ?? [] : [],
        optionGroups: [],
        searchTokens: buildSearchTokens({
          name: input.name,
          aliases: input.aliases,
          sku: input.sku,
          barcode: input.barcode,
        }),
        hasAnyMovement: false,
        source: input.source ?? 'user_interface',
        version: 1,
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };

      const baseConversion: UnitConversionEntry = {
        displayUnitId: baseUnit.unitId,
        displayUnitName: baseUnit.name,
        displayUnitKind: baseUnit.kind,
        factorToBase: 1,
        confirmedBy: ctx.caller.uid,
        confirmedAt: now,
        role: 'both',
        status: 'active',
      };

      const defaultVariant: ProductVariantDoc = {
        variantId,
        merchantId: ctx.merchant.merchantId,
        productId,
        optionValues: {},
        label: 'Default',
        sku: input.sku ?? null,
        barcode: input.barcode ?? null,
        baseUnitId: baseUnit.unitId,
        defaultSaleUnitId,
        sellingPriceMinor,
        purchaseCostMinor,
        ...(sellingPriceMinor !== null ? { unitPrices: { [defaultSaleUnitId]: sellingPriceMinor } } : {}),
        reorderThresholdBase: input.reorderThresholdBase ?? null,
        unitConversions: [baseConversion],
        isDefault: true,
        status: 'active',
        source: input.source ?? 'user_interface',
        version: 1,
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };

      await tx.setProduct(product);
      await tx.setVariant(defaultVariant);

      if (input.barcode) {
        await tx.setBarcodeEntry({
          codeKey: normalizeCodeKey(input.barcode),
          merchantId: ctx.merchant.merchantId,
          productId,
          variantId,
          rawCode: input.barcode,
          updatedAt: now,
        });
      }
      if (input.sku) {
        await tx.setSkuEntry({
          codeKey: normalizeCodeKey(input.sku),
          merchantId: ctx.merchant.merchantId,
          productId,
          variantId,
          rawCode: input.sku,
          updatedAt: now,
        });
      }

      for (const rawAlias of input.aliases ?? []) {
        const normalizedAlias = normalizeSearchText(rawAlias);
        if (!normalizedAlias) continue;
        const dupAlias = allAliases.find(
          (a) => a.status === 'active' && a.normalizedAlias === normalizedAlias
        );
        if (dupAlias) {
          throw new AppDomainError('CONFLICT', `Alias "${rawAlias}" is already assigned to another product.`);
        }
        const aliasDoc: ProductAliasDoc = {
          aliasId: createReferenceId('als'),
          merchantId: ctx.merchant.merchantId,
          productId,
          variantId,
          alias: rawAlias,
          normalizedAlias,
          status: 'active',
          createdBy: ctx.caller.uid,
          createdAt: now,
          updatedAt: now,
        };
        await tx.setAlias(aliasDoc);
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'product.created',
          targetCollection: 'products',
          targetId: productId,
          summary: `Created product "${product.name}" (${product.status}).`,
          after: {
            productId,
            name: product.name,
            status: product.status,
            baseUnitId: product.baseUnitId,
            sellingPriceMinor: product.sellingPriceMinor,
          },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createProduct',
        scopeIds: { productId, variantId },
        requestHash: idem.requestHash,
        resultRef: { product, defaultVariant },
        actorId: ctx.caller.uid,
        now,
      });

      const allowFin = canViewFinance(ctx.membership);
      return formatMutationResponse({
        resourceId: productId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: {
          product: redactProductCostFields(product, allowFin),
          defaultVariant: redactVariantCostFields(defaultVariant, allowFin),
        },
      });
    });
  }

  async updateProduct(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(UpdateProductSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const touchesPriceOrCost =
        input.sellingPriceMinor !== undefined || input.purchaseCostMinor !== undefined;

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: touchesPriceOrCost
          ? [PERMISSION_KEYS.PRODUCT_PRICE_CHANGE]
          : [PERMISSION_KEYS.PRODUCT_EDIT, PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      // Also require product.edit if changing non-price fields alongside price
      const touchesNonPrice =
        input.name !== undefined ||
        input.categoryId !== undefined ||
        input.description !== undefined ||
        input.imagePaths !== undefined ||
        input.sku !== undefined ||
        input.barcode !== undefined ||
        input.baseUnitId !== undefined ||
        input.defaultSaleUnitId !== undefined ||
        input.reorderThresholdBase !== undefined ||
        input.storeScope !== undefined ||
        input.allowedStoreIds !== undefined;

      if (
        touchesNonPrice &&
        !hasAnyEffectivePermission(ctx.membership.roleId, ctx.membership.permissions, [
          PERMISSION_KEYS.PRODUCT_EDIT,
          PERMISSION_KEYS.PRODUCT_MANAGE,
          PERMISSION_KEYS.PRODUCTS_MANAGE,
        ])
      ) {
        throw new AppDomainError('FORBIDDEN', 'Your role does not permit editing product details.');
      }

      if (input.idempotencyKey) {
        const opKey = makeOperationKey('updateProduct', input.productId, input.idempotencyKey);
        const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
        if (idem.hit) {
          const cached = idem.result as { product: ProductDoc; revision: ProductRevisionDoc };
          return formatMutationResponse({
            resourceId: cached.product.productId,
            replayed: true,
            requestId: ctx.caller.requestId,
            data: {
              product: redactProductCostFields(cached.product, canViewFinance(ctx.membership)),
              revision: cached.revision,
            },
          });
        }
      }

      const current = await tx.getProduct(ctx.merchant.merchantId, input.productId);
      if (!current) {
        throw new AppDomainError('NOT_FOUND', 'Product not found.');
      }
      if (current.version !== input.expectedVersion) {
        throw new AppDomainError(
          'CONFLICT',
          `Product version conflict: expected ${input.expectedVersion}, actual ${current.version}.`
        );
      }

      if (input.baseUnitId !== undefined && input.baseUnitId !== current.baseUnitId) {
        if (current.hasAnyMovement) {
          throw new AppDomainError(
            'BASE_UNIT_LOCKED',
            'baseUnitId cannot be changed once ledger movements exist for this product.'
          );
        }
      }

      validateStorageImagePaths(ctx.merchant.merchantId, current.productId, input.imagePaths);

      const variants = await tx.listVariants(ctx.merchant.merchantId, current.productId);
      const defaultVariant = variants.find((v) => v.isDefault) ?? variants[0];

      if (input.barcode !== undefined && input.barcode !== current.barcode) {
        if (current.barcode) {
          await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(current.barcode));
        }
        if (input.barcode) {
          const bKey = normalizeCodeKey(input.barcode);
          const taken = await tx.getBarcodeEntry(ctx.merchant.merchantId, bKey);
          if (taken && taken.productId !== current.productId) {
            throw new AppDomainError('DUPLICATE_BARCODE', `Barcode "${input.barcode}" is already in use.`);
          }
          await tx.setBarcodeEntry({
            codeKey: bKey,
            merchantId: ctx.merchant.merchantId,
            productId: current.productId,
            variantId: defaultVariant.variantId,
            rawCode: input.barcode,
            updatedAt: now,
          });
        }
      }

      if (input.sku !== undefined && input.sku !== current.sku) {
        if (current.sku) {
          await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(current.sku));
        }
        if (input.sku) {
          const sKey = normalizeCodeKey(input.sku);
          const taken = await tx.getSkuEntry(ctx.merchant.merchantId, sKey);
          if (taken && taken.productId !== current.productId) {
            throw new AppDomainError('DUPLICATE_SKU', `SKU "${input.sku}" is already in use.`);
          }
          await tx.setSkuEntry({
            codeKey: sKey,
            merchantId: ctx.merchant.merchantId,
            productId: current.productId,
            variantId: defaultVariant.variantId,
            rawCode: input.sku,
            updatedAt: now,
          });
        }
      }

      let categoryNameSnapshot = current.categoryNameSnapshot ?? null;
      if (input.categoryId !== undefined) {
        if (input.categoryId === null) {
          categoryNameSnapshot = null;
        } else {
          const cat = await tx.getCategory(ctx.merchant.merchantId, input.categoryId);
          if (!cat || cat.status !== 'active') {
            throw new AppDomainError('NOT_FOUND', 'Category not found or archived.');
          }
          categoryNameSnapshot = cat.name;
        }
      }

      const nextName = input.name ?? current.name;
      const nextNormalizedName = normalizeSearchText(nextName);
      const nextSellingPrice =
        input.sellingPriceMinor !== undefined ? input.sellingPriceMinor : current.sellingPriceMinor;
      const nextPurchaseCost =
        input.purchaseCostMinor !== undefined ? input.purchaseCostMinor : current.purchaseCostMinor;

      let nextStatus = current.status;
      if (current.status === 'draft' && nextSellingPrice !== null) {
        nextStatus = 'active';
      } else if (current.status === 'active' && nextSellingPrice === null) {
        nextStatus = 'draft';
      }

      const nextProduct: ProductDoc = {
        ...current,
        name: nextName,
        normalizedName: nextNormalizedName,
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId, categoryNameSnapshot } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.imagePaths !== undefined ? { imagePaths: input.imagePaths } : {}),
        ...(input.sku !== undefined ? { sku: input.sku } : {}),
        ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
        ...(input.defaultSaleUnitId !== undefined ? { defaultSaleUnitId: input.defaultSaleUnitId } : {}),
        sellingPriceMinor: nextSellingPrice,
        purchaseCostMinor: nextPurchaseCost,
        ...(input.purchaseCostMinor !== undefined && input.purchaseCostMinor !== null
          ? { costSource: 'merchant_entered' }
          : {}),
        ...(input.reorderThresholdBase !== undefined
          ? { reorderThresholdBase: input.reorderThresholdBase }
          : {}),
        ...(input.storeScope !== undefined ? { storeScope: input.storeScope } : {}),
        ...(input.allowedStoreIds !== undefined ? { allowedStoreIds: input.allowedStoreIds } : {}),
        status: nextStatus,
        version: current.version + 1,
        updatedAt: now,
      };

      nextProduct.searchTokens = await rebuildProductSearchTokens(
        tx,
        ctx.merchant.merchantId,
        nextProduct,
        variants
      );

      // Build diff for revision subcollection (PDF p.9)
      const changedFields: string[] = [];
      const beforeMap: Record<string, unknown> = {};
      const afterMap: Record<string, unknown> = {};
      const trackedKeys: Array<keyof ProductDoc> = [
        'name',
        'categoryId',
        'description',
        'imagePaths',
        'sku',
        'barcode',
        'defaultSaleUnitId',
        'sellingPriceMinor',
        'purchaseCostMinor',
        'reorderThresholdBase',
        'storeScope',
        'allowedStoreIds',
        'status',
      ];
      for (const k of trackedKeys) {
        if (JSON.stringify(current[k]) !== JSON.stringify(nextProduct[k])) {
          changedFields.push(k);
          beforeMap[k] = current[k] ?? null;
          afterMap[k] = nextProduct[k] ?? null;
        }
      }

      if (defaultVariant && (variants.length === 1 || defaultVariant.isDefault)) {
        await tx.setVariant({
          ...defaultVariant,
          ...(input.sku !== undefined ? { sku: input.sku } : {}),
          ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
          ...(input.sellingPriceMinor !== undefined
            ? {
                sellingPriceMinor: input.sellingPriceMinor,
                unitPrices:
                  input.sellingPriceMinor !== null
                    ? {
                        ...(defaultVariant.unitPrices ?? {}),
                        [nextProduct.defaultSaleUnitId]: input.sellingPriceMinor,
                      }
                    : defaultVariant.unitPrices,
              }
            : {}),
          ...(input.purchaseCostMinor !== undefined ? { purchaseCostMinor: input.purchaseCostMinor } : {}),
          ...(input.reorderThresholdBase !== undefined
            ? { reorderThresholdBase: input.reorderThresholdBase }
            : {}),
          version: defaultVariant.version + 1,
          updatedAt: now,
        });
      }

      const revision: ProductRevisionDoc = {
        revisionId: createReferenceId('rev'),
        merchantId: ctx.merchant.merchantId,
        productId: current.productId,
        version: nextProduct.version,
        changedFields,
        before: beforeMap,
        after: afterMap,
        actorId: ctx.caller.uid,
        source: 'user',
        recordedAt: now,
      };

      await tx.setProduct(nextProduct);
      await tx.appendProductRevision(revision);

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: touchesPriceOrCost ? 'product.price_changed' : 'product.updated',
          targetCollection: 'products',
          targetId: current.productId,
          summary: `Updated product "${nextProduct.name}" (${changedFields.join(', ') || 'no changes'}).`,
          before: beforeMap,
          after: afterMap,
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      if (input.idempotencyKey) {
        const opKey = makeOperationKey('updateProduct', current.productId, input.idempotencyKey);
        await writeCompletedOperationJournal(tx, {
          merchantId: ctx.merchant.merchantId,
          operationKey: opKey,
          idempotencyKey: input.idempotencyKey,
          operationType: 'updateProduct',
          scopeIds: { productId: current.productId },
          requestHash: computeRequestHash(input),
          resultRef: { product: nextProduct, revision },
          actorId: ctx.caller.uid,
          now,
        });
      }

      const allowFin = canViewFinance(ctx.membership);
      return formatMutationResponse({
        resourceId: nextProduct.productId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: {
          product: redactProductCostFields(nextProduct, allowFin),
          revision,
        },
      });
    });
  }

  async archiveOrRestoreProduct(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ArchiveOrRestoreProductSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const requiredPerm =
        input.action === 'delete'
          ? [PERMISSION_KEYS.PRODUCT_DELETE]
          : [PERMISSION_KEYS.PRODUCT_ARCHIVE, PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE];

      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: requiredPerm,
      });

      const product = await tx.getProduct(ctx.merchant.merchantId, input.productId);
      if (!product) {
        throw new AppDomainError('NOT_FOUND', 'Product not found.');
      }

      const variants = await tx.listVariants(ctx.merchant.merchantId, product.productId);
      const variantIds = new Set(variants.map((v) => v.variantId));

      if (input.action === 'delete') {
        const ageMs = Date.now() - Date.parse(product.createdAt);
        if (ageMs > 24 * 3600 * 1000) {
          throw new AppDomainError(
            'FORBIDDEN',
            'Products older than 24 hours can only be archived, not deleted.'
          );
        }
        const movements = (await tx.listMovements(ctx.merchant.merchantId)).filter(
          (m) => m.productId === product.productId
        );
        const saleItems = (await tx.listSaleItems(ctx.merchant.merchantId)).filter(
          (i) => i.productId === product.productId
        );
        const purchaseItems = (await tx.listPurchaseItems(ctx.merchant.merchantId)).filter(
          (i) => i.productId === product.productId
        );
        if (product.hasAnyMovement || movements.length > 0 || saleItems.length > 0 || purchaseItems.length > 0) {
          throw new AppDomainError(
            'OPEN_REFERENCES',
            'Product has transaction or stock history and must be archived instead of deleted.'
          );
        }

        if (product.barcode) {
          await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(product.barcode));
        }
        if (product.sku) {
          await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(product.sku));
        }
        for (const v of variants) {
          if (v.barcode) await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(v.barcode));
          if (v.sku) await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(v.sku));
          await tx.deleteVariant(ctx.merchant.merchantId, v.variantId);
        }
        await tx.deleteProduct(ctx.merchant.merchantId, product.productId);

        await tx.appendAuditLog(
          buildAuditLogEntry({
            merchantId: ctx.merchant.merchantId,
            actorUid: ctx.caller.uid,
            actorRoleId: ctx.membership.roleId,
            action: 'product.deleted_tombstone',
            targetCollection: 'products',
            targetId: product.productId,
            summary: `Hard-deleted mistake product "${product.name}" within 24h.`,
            before: { product },
            source: ctx.caller.source ?? 'server',
            requestId: ctx.caller.requestId,
            createdAt: now,
          })
        );

        return formatMutationResponse({
          resourceId: product.productId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { deleted: true, productId: product.productId },
        });
      }

      if (input.action === 'archive') {
        // Check open draft sales or unreceived purchases referencing this product
        const sales = await tx.listSales(ctx.merchant.merchantId);
        const openSaleIds = new Set(
          sales.filter((s) => s.status === 'draft' || s.status === 'draft_ai').map((s) => s.saleId)
        );
        const allSaleItems = await tx.listSaleItems(ctx.merchant.merchantId);
        const openSaleRef = allSaleItems.some(
          (i) => openSaleIds.has(i.saleId) && i.productId === product.productId
        );

        const purchases = await tx.listPurchases(ctx.merchant.merchantId);
        const openPurchaseIds = new Set(
          purchases
            .filter((p) => p.status === 'draft' || p.status === 'ordered' || p.status === 'partially_received')
            .map((p) => p.purchaseId)
        );
        const allPurchaseItems = await tx.listPurchaseItems(ctx.merchant.merchantId);
        const openPurchaseRef = allPurchaseItems.some(
          (i) =>
            openPurchaseIds.has(i.purchaseId) &&
            i.productId === product.productId &&
            i.receivedStatus !== 'received' &&
            i.receivedStatus !== 'closed_short'
        );

        if (openSaleRef || openPurchaseRef) {
          throw new AppDomainError(
            'OPEN_REFERENCES',
            'Cannot archive product referenced by an open sale draft or unreceived purchase line.'
          );
        }

        const balances = (await tx.listBalances(ctx.merchant.merchantId)).filter(
          (b) => variantIds.has(b.variantId) && b.quantityBase !== null && b.quantityBase !== 0
        );
        if (balances.length > 0 && !input.acknowledgeStock) {
          throw new AppDomainError(
            'VALIDATION_FAILED',
            'Product still has remaining stock; set acknowledgeStock = true to archive it.'
          );
        }

        const archived: ProductDoc = {
          ...product,
          status: 'archived',
          archivedAt: now,
          archivedBy: ctx.caller.uid,
          archiveReason: input.reason ?? 'Archived by merchant',
          version: product.version + 1,
          updatedAt: now,
        };
        await tx.setProduct(archived);

        // Free barcode/sku registries so restored or replacement products validate cleanly (PDF p.7 & p.35)
        if (product.barcode) {
          await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(product.barcode));
        }
        if (product.sku) {
          await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(product.sku));
        }
        for (const v of variants) {
          if (v.barcode) await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(v.barcode));
          if (v.sku) await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(v.sku));
          await tx.setVariant({ ...v, status: 'archived', updatedAt: now, version: v.version + 1 });
        }

        await tx.appendAuditLog(
          buildAuditLogEntry({
            merchantId: ctx.merchant.merchantId,
            actorUid: ctx.caller.uid,
            actorRoleId: ctx.membership.roleId,
            action: 'product.archived',
            targetCollection: 'products',
            targetId: product.productId,
            summary: `Archived product "${product.name}".`,
            before: { status: product.status },
            after: { status: 'archived', reason: archived.archiveReason },
            source: ctx.caller.source ?? 'server',
            requestId: ctx.caller.requestId,
            createdAt: now,
          })
        );

        return formatMutationResponse({
          resourceId: archived.productId,
          replayed: false,
          requestId: ctx.caller.requestId,
          data: { product: redactProductCostFields(archived, canViewFinance(ctx.membership)) },
        });
      }

      // Restore
      if (product.barcode) {
        const taken = await tx.getBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(product.barcode));
        if (taken && taken.productId !== product.productId) {
          throw new AppDomainError(
            'DUPLICATE_BARCODE',
            `Cannot restore product: barcode "${product.barcode}" is now used by another product.`
          );
        }
      }
      if (product.sku) {
        const taken = await tx.getSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(product.sku));
        if (taken && taken.productId !== product.productId) {
          throw new AppDomainError(
            'DUPLICATE_SKU',
            `Cannot restore product: SKU "${product.sku}" is now used by another product.`
          );
        }
      }

      for (const v of variants) {
        if (v.barcode) {
          const taken = await tx.getBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(v.barcode));
          if (taken && taken.productId !== product.productId) {
            throw new AppDomainError(
              'DUPLICATE_BARCODE',
              `Cannot restore variant: barcode "${v.barcode}" is now used by another product.`
            );
          }
        }
        if (v.sku) {
          const taken = await tx.getSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(v.sku));
          if (taken && taken.productId !== product.productId) {
            throw new AppDomainError(
              'DUPLICATE_SKU',
              `Cannot restore variant: SKU "${v.sku}" is now used by another product.`
            );
          }
        }
      }

      const restoredStatus: ProductDoc['status'] =
        product.sellingPriceMinor !== null ? 'active' : 'draft';
      const restored: ProductDoc = {
        ...product,
        status: restoredStatus,
        archivedAt: null,
        archivedBy: null,
        archiveReason: null,
        version: product.version + 1,
        updatedAt: now,
      };
      await tx.setProduct(restored);

      const defaultVariant = variants.find((v) => v.isDefault) ?? variants[0];
      if (restored.barcode && defaultVariant) {
        await tx.setBarcodeEntry({
          codeKey: normalizeCodeKey(restored.barcode),
          merchantId: ctx.merchant.merchantId,
          productId: restored.productId,
          variantId: defaultVariant.variantId,
          rawCode: restored.barcode,
          updatedAt: now,
        });
      }
      if (restored.sku && defaultVariant) {
        await tx.setSkuEntry({
          codeKey: normalizeCodeKey(restored.sku),
          merchantId: ctx.merchant.merchantId,
          productId: restored.productId,
          variantId: defaultVariant.variantId,
          rawCode: restored.sku,
          updatedAt: now,
        });
      }

      for (const v of variants) {
        await tx.setVariant({ ...v, status: 'active', updatedAt: now, version: v.version + 1 });
        if (v.barcode) {
          await tx.setBarcodeEntry({
            codeKey: normalizeCodeKey(v.barcode),
            merchantId: ctx.merchant.merchantId,
            productId: restored.productId,
            variantId: v.variantId,
            rawCode: v.barcode,
            updatedAt: now,
          });
        }
        if (v.sku) {
          await tx.setSkuEntry({
            codeKey: normalizeCodeKey(v.sku),
            merchantId: ctx.merchant.merchantId,
            productId: restored.productId,
            variantId: v.variantId,
            rawCode: v.sku,
            updatedAt: now,
          });
        }
      }

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: 'product.restored',
          targetCollection: 'products',
          targetId: restored.productId,
          summary: `Restored product "${restored.name}" as ${restoredStatus}.`,
          before: { status: 'archived' },
          after: { status: restoredStatus },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: restored.productId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { product: redactProductCostFields(restored, canViewFinance(ctx.membership)) },
      });
    });
  }

  async mergeProducts(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(MergeProductsSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requireRecentAuth: true,
        recentAuthTimestampMs: input.recentAuthTimestampMs,
      });
      if (ctx.membership.roleId !== 'owner') {
        throw new AppDomainError('FORBIDDEN', 'Only the business Owner can merge products.');
      }
      if (input.survivorProductId === input.duplicateProductId) {
        throw new AppDomainError('VALIDATION_FAILED', 'Choose two distinct products to merge.');
      }

      const survivor = await tx.getProduct(ctx.merchant.merchantId, input.survivorProductId);
      const duplicate = await tx.getProduct(ctx.merchant.merchantId, input.duplicateProductId);
      if (!survivor || !duplicate) {
        throw new AppDomainError('NOT_FOUND', 'One or both products were not found.');
      }

      const archivedDup: ProductDoc = {
        ...duplicate,
        status: 'archived',
        archivedAt: now,
        archivedBy: ctx.caller.uid,
        archiveReason: input.reason ?? `Merged into ${survivor.productId}`,
        version: duplicate.version + 1,
        updatedAt: now,
      };
      await tx.setProduct(archivedDup);

      const normalizedAlias = normalizeSearchText(duplicate.name);
      const existingAliases = await tx.listAliases(ctx.merchant.merchantId);
      if (!existingAliases.some((a) => a.normalizedAlias === normalizedAlias)) {
        const aliasDoc: ProductAliasDoc = {
          aliasId: createReferenceId('als'),
          merchantId: ctx.merchant.merchantId,
          productId: survivor.productId,
          alias: duplicate.name,
          normalizedAlias,
          status: 'active',
          createdBy: ctx.caller.uid,
          createdAt: now,
          updatedAt: now,
        };
        await tx.setAlias(aliasDoc);
      }

      const survivorVariants = await tx.listVariants(ctx.merchant.merchantId, survivor.productId);
      const nextTokens = await rebuildProductSearchTokens(
        tx,
        ctx.merchant.merchantId,
        survivor,
        survivorVariants
      );
      await tx.setProduct({
        ...survivor,
        searchTokens: nextTokens,
        version: survivor.version + 1,
        updatedAt: now,
      });

      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: 'owner',
          action: 'product.merged',
          targetCollection: 'products',
          targetId: survivor.productId,
          summary: `Merged "${duplicate.name}" (${duplicate.productId}) into "${survivor.name}".`,
          before: { duplicateProductId: duplicate.productId },
          after: { survivorProductId: survivor.productId },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      return formatMutationResponse({
        resourceId: survivor.productId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { survivorProductId: survivor.productId, archivedDuplicateId: archivedDup.productId },
      });
    });
  }

  async listProducts(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ListProductsSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_VIEW, PERMISSION_KEYS.PRODUCTS_VIEW],
        storeId: input.storeId ?? undefined,
      });

      const allowFin = canViewFinance(ctx.membership);
      const allowStock = hasAnyEffectivePermission(
        ctx.membership.roleId,
        ctx.membership.permissions,
        [PERMISSION_KEYS.STOCK_VIEW, PERMISSION_KEYS.INVENTORY_VIEW]
      );

      let products = await tx.listProducts(ctx.merchant.merchantId);
      if (products.length === 0) {
        return {
          items: [],
          nextCursor: null,
          totalCount: input.includeTotal ? 0 : undefined,
          reasonCode: 'NO_PRODUCTS',
        };
      }

      if (!input.includeArchived && input.status !== 'archived') {
        products = products.filter((p) => p.status !== 'archived');
      }
      if (input.status) {
        products = products.filter((p) => p.status === input.status);
      }
      if (input.categoryId) {
        products = products.filter((p) => p.categoryId === input.categoryId);
      }
      if (input.storeId) {
        products = products.filter(
          (p) => p.storeScope === 'all_stores' || p.allowedStoreIds.includes(input.storeId!)
        );
      } else if (ctx.membership.storeAccess === 'selected') {
        const allowed = new Set(ctx.membership.storeIds);
        products = products.filter(
          (p) =>
            p.storeScope === 'all_stores' ||
            p.allowedStoreIds.some((sid) => allowed.has(sid))
        );
      }

      if (input.query && input.query.trim().length > 0) {
        const qNorm = normalizeSearchText(input.query);
        const qCode = normalizeCodeKey(input.query);
        const queryTokens = qNorm.split(' ').filter(Boolean);
        products = products.filter((p) => {
          if (p.barcode && normalizeCodeKey(p.barcode) === qCode) return true;
          if (p.sku && normalizeCodeKey(p.sku) === qCode) return true;
          return queryTokens.every((t) => p.searchTokens.includes(t) || p.normalizedName.includes(t));
        });
      }

      products.sort(
        (a, b) => a.normalizedName.localeCompare(b.normalizedName) || a.productId.localeCompare(b.productId)
      );

      const totalCount = input.includeTotal ? products.length : undefined;
      const decoded = decodeCursor(input.cursor);
      let startIdx = 0;
      if (decoded) {
        const foundIdx = products.findIndex(
          (p) =>
            p.normalizedName > decoded.s ||
            (p.normalizedName === decoded.s && p.productId > decoded.id)
        );
        startIdx = foundIdx >= 0 ? foundIdx : products.length;
      }

      const page = products.slice(startIdx, startIdx + input.pageSize);
      const hasMore = startIdx + page.length < products.length;
      const last = page[page.length - 1];
      const nextCursor = hasMore && last ? encodeCursor(last.normalizedName, last.productId) : null;

      const allVariants = await tx.listVariants(ctx.merchant.merchantId);
      const allBalances = input.storeId && allowStock ? await tx.listBalances(ctx.merchant.merchantId) : [];
      const balanceByVariant = new Map<string, StockBalanceDoc>();
      if (input.storeId && allowStock) {
        for (const b of allBalances) {
          if (b.storeId === input.storeId) balanceByVariant.set(b.variantId, b);
        }
      }

      const enriched = page.map((p) => {
        const variants = allVariants
          .filter((v) => v.productId === p.productId && (input.includeArchived || v.status === 'active'))
          .map((v) => ({
            ...redactVariantCostFields(v, allowFin),
            ...(input.storeId && allowStock
              ? {
                  balance: redactBalanceForRole(
                    balanceByVariant.get(v.variantId) ??
                      buildUnknownStockBalance(
                        ctx.merchant.merchantId,
                        input.storeId,
                        p.productId,
                        v.variantId,
                        v.reorderThresholdBase ?? p.reorderThresholdBase ?? null,
                        now
                      ),
                    allowFin
                  ),
                }
              : {}),
          }));
        return {
          product: redactProductCostFields(p, allowFin),
          variants,
        };
      });

      return {
        items: enriched,
        nextCursor,
        ...(totalCount !== undefined ? { totalCount } : {}),
        ...(enriched.length === 0 ? { reasonCode: 'NO_MATCHING_PRODUCTS' } : {}),
      };
    });
  }

  async searchByCode(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(SearchByCodeSchema, rawInput);

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_VIEW, PERMISSION_KEYS.PRODUCTS_VIEW],
        storeId: input.storeId,
      });

      const codeKey = normalizeCodeKey(input.code);
      const entry =
        (await tx.getBarcodeEntry(ctx.merchant.merchantId, codeKey)) ??
        (await tx.getSkuEntry(ctx.merchant.merchantId, codeKey));
      if (!entry) {
        throw new AppDomainError('NOT_FOUND', 'No active product or variant matches that barcode or SKU.');
      }

      const product = await tx.getProduct(ctx.merchant.merchantId, entry.productId);
      const variant = await tx.getVariant(ctx.merchant.merchantId, entry.variantId);
      if (!product || !variant || product.status === 'archived' || variant.status === 'archived') {
        throw new AppDomainError('NOT_FOUND', 'Product or variant not available.');
      }
      if (
        input.storeId &&
        product.storeScope === 'selected_stores' &&
        !product.allowedStoreIds.includes(input.storeId)
      ) {
        throw new AppDomainError('FORBIDDEN_STORE', 'Product is not assigned to the requested store.');
      }

      const allowFin = canViewFinance(ctx.membership);
      return {
        product: redactProductCostFields(product, allowFin),
        variant: redactVariantCostFields(variant, allowFin),
      };
    });
  }

  async configureUnitConversion(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(ConfigureUnitConversionSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      if (input.idempotencyKey) {
        const opKey = makeOperationKey('configureUnitConversion', input.variantId, input.idempotencyKey);
        const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
        if (idem.hit) {
          return formatMutationResponse({
            resourceId: input.variantId,
            replayed: true,
            requestId: ctx.caller.requestId,
            data: idem.result,
          });
        }
      }

      const variant = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!variant) {
        throw new AppDomainError('NOT_FOUND', 'Product variant not found.');
      }
      const product = await tx.getProduct(ctx.merchant.merchantId, variant.productId);
      if (!product) {
        throw new AppDomainError('NOT_FOUND', 'Parent product not found.');
      }

      // Rule 5 (PDF p.12): Circular or chained definitions
      if (input.chainedFromUnitId) {
        throw new AppDomainError(
          'CHAINED_CONVERSION',
          'Display units must convert directly to the base unit, never through another display unit.'
        );
      }

      // Rule 1: Positive integer factor 1..10,000,000
      if (
        !Number.isSafeInteger(input.factorToBase) ||
        input.factorToBase < 1 ||
        input.factorToBase > 10_000_000
      ) {
        throw new AppDomainError(
          'INVALID_FACTOR',
          'factorToBase must be an integer between 1 and 10,000,000.'
        );
      }

      const displayUnit = await tx.getUnit(ctx.merchant.merchantId, input.displayUnitId);
      const baseUnit = await tx.getUnit(ctx.merchant.merchantId, variant.baseUnitId);
      if (!displayUnit || displayUnit.status !== 'active' || !baseUnit) {
        throw new AppDomainError('UNIT_NOT_FOUND', 'Referenced display or base unit was not found.');
      }

      // Rule 2: Base unit self-conversion must equal 1
      if (displayUnit.unitId === baseUnit.unitId && input.factorToBase !== 1) {
        throw new AppDomainError(
          'BASE_UNIT_FACTOR',
          'The base unit must always have conversion factor 1.'
        );
      }

      // Rule 4: Cross-kind conversion requires explicit merchant-approved note
      if (
        displayUnit.kind !== 'other' &&
        baseUnit.kind !== 'other' &&
        displayUnit.kind !== baseUnit.kind &&
        !input.crossKindApprovedNote
      ) {
        throw new AppDomainError(
          'KIND_MISMATCH',
          `Cannot map ${displayUnit.kind} unit "${displayUnit.name}" to ${baseUnit.kind} base unit "${baseUnit.name}" without an explicit explanation note.`
        );
      }

      // Check existing entries on this variant
      const existingIdx = variant.unitConversions.findIndex(
        (c) => c.displayUnitId === displayUnit.unitId && c.status === 'active'
      );

      // Rule 10: Ambiguous unit name (different unit IDs with same normalized name on one variant with different factors)
      const sameLabelOther = variant.unitConversions.find(
        (c) =>
          c.status === 'active' &&
          c.displayUnitId !== displayUnit.unitId &&
          normalizeSearchText(c.displayUnitName) === displayUnit.normalizedName &&
          c.factorToBase !== input.factorToBase
      );
      if (sameLabelOther) {
        throw new AppDomainError(
          'AMBIGUOUS_LABEL',
          `Another conversion named "${displayUnit.name}" already exists on this variant with a different factor.`
        );
      }

      // Rule 3 & Rule 6: Duplicate display unit with different factor OR factor change after use
      if (existingIdx >= 0) {
        const existingConv = variant.unitConversions[existingIdx];
        if (existingConv.factorToBase !== input.factorToBase) {
          // Check if unit appears in any movement, sale item, or purchase item
          const saleItems = await tx.listSaleItems(ctx.merchant.merchantId);
          const purchaseItems = await tx.listPurchaseItems(ctx.merchant.merchantId);
          const receipts = await tx.listGoodsReceipts(ctx.merchant.merchantId);
          const usedInSale = saleItems.some(
            (i) => i.variantId === variant.variantId && i.unitEnteredId === displayUnit.unitId
          );
          const usedInPurchase = purchaseItems.some(
            (i) => i.variantId === variant.variantId && i.unitOrderedId === displayUnit.unitId
          );
          const usedInReceipt = receipts.some((r) =>
            r.lines.some((l) => l.variantId === variant.variantId && l.unitId === displayUnit.unitId)
          );
          if (usedInSale || usedInPurchase || usedInReceipt) {
            throw new AppDomainError(
              'FACTOR_IN_USE',
              `Conversion factor for "${displayUnit.name}" has history and cannot be edited. Create a new display unit instead.`
            );
          }
          throw new AppDomainError(
            'DUPLICATE_UNIT',
            `Unit "${displayUnit.name}" already exists on this variant with factor ${existingConv.factorToBase}.`
          );
        }
      }

      if (existingIdx < 0 && variant.unitConversions.filter((c) => c.status === 'active').length >= 8) {
        throw new AppDomainError(
          'VALIDATION_FAILED',
          'A variant can have at most 8 active display unit conversions.'
        );
      }

      const entry: UnitConversionEntry = {
        displayUnitId: displayUnit.unitId,
        displayUnitName: displayUnit.name,
        displayUnitKind: displayUnit.kind,
        factorToBase: input.factorToBase,
        role: input.role,
        status: 'active',
        ...(input.crossKindApprovedNote ? { crossKindApprovedNote: input.crossKindApprovedNote } : {}),
        ...(input.confirm ? { confirmedBy: ctx.caller.uid, confirmedAt: now } : {}),
      };

      const nextConversions = [...variant.unitConversions];
      if (existingIdx >= 0) {
        nextConversions[existingIdx] = entry;
      } else {
        nextConversions.push(entry);
      }

      const nextVariant: ProductVariantDoc = {
        ...variant,
        unitConversions: nextConversions,
        ...(input.explicitUnitPriceMinor !== undefined
          ? {
              unitPrices: {
                ...(variant.unitPrices ?? {}),
                [displayUnit.unitId]: input.explicitUnitPriceMinor,
              },
            }
          : {}),
        version: variant.version + 1,
        updatedAt: now,
      };

      await tx.setVariant(nextVariant);
      await tx.appendAuditLog(
        buildAuditLogEntry({
          merchantId: ctx.merchant.merchantId,
          actorUid: ctx.caller.uid,
          actorRoleId: ctx.membership.roleId,
          action: input.confirm ? 'unit_conversion.confirmed' : 'unit_conversion.configured',
          targetCollection: 'product_variants',
          targetId: variant.variantId,
          summary: `Configured 1 ${displayUnit.name} = ${input.factorToBase} ${baseUnit.name} on "${product.name}".`,
          after: { displayUnitId: displayUnit.unitId, factorToBase: input.factorToBase, confirmed: input.confirm },
          source: ctx.caller.source ?? 'server',
          requestId: ctx.caller.requestId,
          createdAt: now,
        })
      );

      if (input.idempotencyKey) {
        const opKey = makeOperationKey('configureUnitConversion', variant.variantId, input.idempotencyKey);
        await writeCompletedOperationJournal(tx, {
          merchantId: ctx.merchant.merchantId,
          operationKey: opKey,
          idempotencyKey: input.idempotencyKey,
          operationType: 'configureUnitConversion',
          scopeIds: { variantId: variant.variantId },
          requestHash: computeRequestHash(input),
          resultRef: {
            variant: nextVariant,
            confirmationSummary: `1 ${displayUnit.name} will count as ${input.factorToBase} ${baseUnit.name} in your stock`,
          },
          actorId: ctx.caller.uid,
          now,
        });
      }

      return formatMutationResponse({
        resourceId: variant.variantId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: {
          variant: redactVariantCostFields(nextVariant, canViewFinance(ctx.membership)),
          confirmationSummary: `1 ${displayUnit.name} will count as ${input.factorToBase} ${baseUnit.name} in your stock`,
        },
      });
    });
  }

  async createVariant(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(CreateVariantSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const opKey = makeOperationKey('createVariant', input.productId, input.idempotencyKey);
      const idem = await checkIdempotencyJournal(tx, ctx.merchant.merchantId, opKey, input);
      if (idem.hit) {
        const cached = idem.result as { variant: ProductVariantDoc };
        return formatMutationResponse({
          resourceId: cached.variant.variantId,
          replayed: true,
          requestId: ctx.caller.requestId,
          data: idem.result,
        });
      }

      const product = await tx.getProduct(ctx.merchant.merchantId, input.productId);
      if (!product || product.status === 'archived') {
        throw new AppDomainError('NOT_FOUND', 'Parent product not found or archived.');
      }

      const variants = await tx.listVariants(ctx.merchant.merchantId, product.productId);
      if (variants.filter((v) => v.status === 'active').length >= 100) {
        throw new AppDomainError('VALIDATION_FAILED', 'A product can have at most 100 active variants.');
      }

      const optionEntries = Object.entries(input.optionValues);
      if (optionEntries.length === 0) {
        throw new AppDomainError('VALIDATION_FAILED', 'Provide at least one option value for a new variant.');
      }
      if (optionEntries.length > 3) {
        throw new AppDomainError('VALIDATION_FAILED', 'A product can have at most 3 option groups.');
      }

      // Check adding a whole new option group when stock exists (PDF p.10)
      const existingGroupNames = new Set(product.optionGroups.map((g) => normalizeSearchText(g.name)));
      const incomingGroupNames = optionEntries.map(([k]) => normalizeSearchText(k));
      const addsNewGroup = incomingGroupNames.some((g) => !existingGroupNames.has(g));
      const existingNonEmptyVariants = variants.filter(
        (v) => v.status === 'active' && Object.keys(v.optionValues).length > 0
      );

      if (addsNewGroup && product.hasAnyMovement && existingNonEmptyVariants.length > 0) {
        for (const ev of existingNonEmptyVariants) {
          if (!input.existingVariantMappings?.[ev.variantId]) {
            throw new AppDomainError(
              'VALIDATION_FAILED',
              'Cannot add a new option group while existing variants have stock unless every existing variant is mapped.'
            );
          }
        }
      }

      // Duplicate optionValues check within product
      const normalizedOptionPair = (m: Record<string, string>) =>
        Object.keys(m)
          .sort()
          .map((k) => `${normalizeSearchText(k)}=${normalizeSearchText(m[k])}`)
          .join('|');

      const targetSig = normalizedOptionPair(input.optionValues);
      if (variants.some((v) => v.status === 'active' && normalizedOptionPair(v.optionValues) === targetSig)) {
        throw new AppDomainError(
          'DUPLICATE_VARIANT',
          'A variant with this exact option combination already exists on this product.'
        );
      }

      if (input.barcode) {
        const taken = await tx.getBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(input.barcode));
        if (taken) {
          throw new AppDomainError('DUPLICATE_BARCODE', `Barcode "${input.barcode}" is already in use.`);
        }
      }
      if (input.sku) {
        const taken = await tx.getSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(input.sku));
        if (taken) {
          throw new AppDomainError('DUPLICATE_SKU', `SKU "${input.sku}" is already in use.`);
        }
      }

      const defaultVar = variants.find((v) => v.isDefault);
      const baseUnit = await tx.getUnit(ctx.merchant.merchantId, product.baseUnitId);
      const defaultSaleUnitId = input.defaultSaleUnitId ?? product.defaultSaleUnitId;
      const label = optionEntries.map(([, v]) => v).join(' / ');
      const variantId = createReferenceId('var');

      const variant: ProductVariantDoc = {
        variantId,
        merchantId: ctx.merchant.merchantId,
        productId: product.productId,
        optionValues: input.optionValues,
        label,
        sku: input.sku ?? null,
        barcode: input.barcode ?? null,
        baseUnitId: product.baseUnitId,
        defaultSaleUnitId,
        sellingPriceMinor: input.sellingPriceMinor ?? product.sellingPriceMinor,
        purchaseCostMinor: input.purchaseCostMinor ?? product.purchaseCostMinor,
        reorderThresholdBase: input.reorderThresholdBase ?? product.reorderThresholdBase ?? null,
        unitConversions: defaultVar
          ? defaultVar.unitConversions.map((c) => ({ ...c }))
          : [
              {
                displayUnitId: product.baseUnitId,
                displayUnitName: baseUnit?.name ?? product.baseUnitName,
                displayUnitKind: baseUnit?.kind ?? 'count',
                factorToBase: 1,
                confirmedBy: ctx.caller.uid,
                confirmedAt: now,
                role: 'both',
                status: 'active',
              },
            ],
        isDefault: false,
        status: 'active',
        source: 'user_interface',
        version: 1,
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };

      // Update product optionGroups
      const nextGroups = [...product.optionGroups];
      for (const [grpName, grpVal] of optionEntries) {
        const idx = nextGroups.findIndex(
          (g) => normalizeSearchText(g.name) === normalizeSearchText(grpName)
        );
        if (idx >= 0) {
          if (!nextGroups[idx].values.includes(grpVal)) {
            nextGroups[idx] = { ...nextGroups[idx], values: [...nextGroups[idx].values, grpVal] };
          }
        } else {
          nextGroups.push({ name: grpName, values: [grpVal] });
        }
      }

      if (input.barcode) {
        await tx.setBarcodeEntry({
          codeKey: normalizeCodeKey(input.barcode),
          merchantId: ctx.merchant.merchantId,
          productId: product.productId,
          variantId,
          rawCode: input.barcode,
          updatedAt: now,
        });
      }
      if (input.sku) {
        await tx.setSkuEntry({
          codeKey: normalizeCodeKey(input.sku),
          merchantId: ctx.merchant.merchantId,
          productId: product.productId,
          variantId,
          rawCode: input.sku,
          updatedAt: now,
        });
      }

      await tx.setVariant(variant);
      const updatedVariants = [...variants, variant];
      const nextTokens = await rebuildProductSearchTokens(
        tx,
        ctx.merchant.merchantId,
        product,
        updatedVariants
      );
      await tx.setProduct({
        ...product,
        optionGroups: nextGroups,
        searchTokens: nextTokens,
        version: product.version + 1,
        updatedAt: now,
      });

      await writeCompletedOperationJournal(tx, {
        merchantId: ctx.merchant.merchantId,
        operationKey: opKey,
        idempotencyKey: input.idempotencyKey,
        operationType: 'createVariant',
        scopeIds: { productId: product.productId, variantId },
        requestHash: idem.requestHash,
        resultRef: { variant },
        actorId: ctx.caller.uid,
        now,
      });

      return formatMutationResponse({
        resourceId: variantId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { variant: redactVariantCostFields(variant, canViewFinance(ctx.membership)) },
      });
    });
  }

  async updateVariant(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(UpdateVariantSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const touchesPrice =
        input.sellingPriceMinor !== undefined || input.purchaseCostMinor !== undefined;
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: touchesPrice
          ? [PERMISSION_KEYS.PRODUCT_PRICE_CHANGE]
          : [PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const current = await tx.getVariant(ctx.merchant.merchantId, input.variantId);
      if (!current) throw new AppDomainError('NOT_FOUND', 'Variant not found.');
      if (current.version !== input.expectedVersion) {
        throw new AppDomainError('CONFLICT', 'Variant version mismatch.');
      }

      if (input.barcode !== undefined && input.barcode !== current.barcode) {
        if (current.barcode) {
          await tx.deleteBarcodeEntry(ctx.merchant.merchantId, normalizeCodeKey(current.barcode));
        }
        if (input.barcode) {
          const bKey = normalizeCodeKey(input.barcode);
          const taken = await tx.getBarcodeEntry(ctx.merchant.merchantId, bKey);
          if (taken && taken.variantId !== current.variantId) {
            throw new AppDomainError('DUPLICATE_BARCODE', `Barcode "${input.barcode}" already in use.`);
          }
          await tx.setBarcodeEntry({
            codeKey: bKey,
            merchantId: ctx.merchant.merchantId,
            productId: current.productId,
            variantId: current.variantId,
            rawCode: input.barcode,
            updatedAt: now,
          });
        }
      }

      if (input.sku !== undefined && input.sku !== current.sku) {
        if (current.sku) {
          await tx.deleteSkuEntry(ctx.merchant.merchantId, normalizeCodeKey(current.sku));
        }
        if (input.sku) {
          const sKey = normalizeCodeKey(input.sku);
          const taken = await tx.getSkuEntry(ctx.merchant.merchantId, sKey);
          if (taken && taken.variantId !== current.variantId) {
            throw new AppDomainError('DUPLICATE_SKU', `SKU "${input.sku}" already in use.`);
          }
          await tx.setSkuEntry({
            codeKey: sKey,
            merchantId: ctx.merchant.merchantId,
            productId: current.productId,
            variantId: current.variantId,
            rawCode: input.sku,
            updatedAt: now,
          });
        }
      }

      const updated: ProductVariantDoc = {
        ...current,
        ...(input.sku !== undefined ? { sku: input.sku } : {}),
        ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
        ...(input.sellingPriceMinor !== undefined ? { sellingPriceMinor: input.sellingPriceMinor } : {}),
        ...(input.purchaseCostMinor !== undefined ? { purchaseCostMinor: input.purchaseCostMinor } : {}),
        ...(input.reorderThresholdBase !== undefined
          ? { reorderThresholdBase: input.reorderThresholdBase }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        version: current.version + 1,
        updatedAt: now,
      };
      await tx.setVariant(updated);

      return formatMutationResponse({
        resourceId: updated.variantId,
        replayed: false,
        requestId: ctx.caller.requestId,
        data: { variant: redactVariantCostFields(updated, canViewFinance(ctx.membership)) },
      });
    });
  }

  async addProductAlias(callerCtx: Batch2CallerContext, rawInput: unknown) {
    const input = parseStrictInput(AddAliasSchema, rawInput);
    const now = new Date().toISOString();

    return this.repo.runTransaction(async (tx) => {
      const ctx = await loadAuthorizedContext(tx, callerCtx, {
        merchantId: input.merchantId,
        requiredPermissionsAny: [PERMISSION_KEYS.PRODUCT_EDIT, PERMISSION_KEYS.PRODUCT_MANAGE, PERMISSION_KEYS.PRODUCTS_MANAGE],
      });

      const product = await tx.getProduct(ctx.merchant.merchantId, input.productId);
      if (!product || product.status === 'archived') {
        throw new AppDomainError('NOT_FOUND', 'Product not found or archived.');
      }

      const normalizedAlias = normalizeSearchText(input.alias);
      if (!normalizedAlias) {
        throw new AppDomainError('VALIDATION_FAILED', 'Alias cannot be empty.');
      }

      const aliases = await tx.listAliases(ctx.merchant.merchantId);
      if (aliases.some((a) => a.status === 'active' && a.normalizedAlias === normalizedAlias)) {
        throw new AppDomainError('CONFLICT', `Alias "${input.alias}" already exists.`);
      }

      const otherProductMatch = (await tx.listProducts(ctx.merchant.merchantId)).find(
        (p) =>
          p.status !== 'archived' &&
          p.productId !== product.productId &&
          p.normalizedName === normalizedAlias
      );
      const warnings: AppWarning[] = otherProductMatch
        ? [
            {
              code: 'ALIAS_MATCHES_OTHER_PRODUCT',
              message: `Alias "${input.alias}" matches the name of active product "${otherProductMatch.name}".`,
            },
          ]
        : [];

      const aliasDoc: ProductAliasDoc = {
        aliasId: createReferenceId('als'),
        merchantId: ctx.merchant.merchantId,
        productId: product.productId,
        variantId: input.variantId ?? null,
        alias: input.alias,
        normalizedAlias,
        status: 'active',
        createdBy: ctx.caller.uid,
        createdAt: now,
        updatedAt: now,
      };
      await tx.setAlias(aliasDoc);

      const variants = await tx.listVariants(ctx.merchant.merchantId, product.productId);
      const nextTokens = await rebuildProductSearchTokens(
        tx,
        ctx.merchant.merchantId,
        product,
        variants
      );
      await tx.setProduct({
        ...product,
        searchTokens: nextTokens,
        version: product.version + 1,
        updatedAt: now,
      });

      return formatMutationResponse({
        resourceId: aliasDoc.aliasId,
        replayed: false,
        warnings,
        requestId: ctx.caller.requestId,
        data: { alias: aliasDoc },
      });
    });
  }
}
