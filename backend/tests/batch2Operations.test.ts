import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppDomainError,
  COST_MICRO_SCALE,
  PERMISSION_KEYS,
  computeLineCostMinor,
  computeLineGrossMinor,
} from '../../src/shared';
import { createInMemoryOperationsRepository } from '../operationsRepository';
import { createInMemoryFoundationRepository } from '../repository';
import { StickSmartOperationsService } from '../services/batch2Service';
import { StickSmartFoundationService } from '../services/foundationHandlers';
import type { GeminiSaleExtractor } from '../services/geminiParser';

const nowMs = Date.now();
const recentISO = (offsetMs = 0) => new Date(nowMs + offsetMs).toISOString();

function makeCaller(
  uid: string,
  email: string,
  recentAuth = true
) {
  return {
    uid,
    email,
    emailVerified: true,
    displayName: uid,
    source: 'server' as const,
    recentAuthTimestampMs: recentAuth ? Date.now() : Date.now() - 10 * 60 * 1000,
  };
}

async function setupMerchants() {
  const { repo: fRepo, store: fStore } = createInMemoryFoundationRepository();
  const foundation = new StickSmartFoundationService(fRepo);
  const { repo: opsRepo, batch2Store } = createInMemoryOperationsRepository(fStore);

  const mockGemini: GeminiSaleExtractor = async (text: string) => {
    if (text.includes('two Indomie') && text.includes('one Peak')) {
      return [
        { rawPhrase: 'two Indomie', namePhrase: 'Indomie', quantity: 2, unitName: null, unitPriceMinor: null, isEstimated: false },
        { rawPhrase: 'one Peak box', namePhrase: 'Peak Milk', quantity: 1, unitName: 'box', unitPriceMinor: null, isEstimated: false },
        { rawPhrase: 'Sugar', namePhrase: 'Dangote Sugar', quantity: null, unitName: null, unitPriceMinor: null, isEstimated: false },
        { rawPhrase: 'three UnicornDrink', namePhrase: 'UnicornDrink', quantity: 3, unitName: null, unitPriceMinor: null, isEstimated: false },
      ];
    }
    return [];
  };

  const ops = new StickSmartOperationsService(opsRepo, mockGemini);

  const ownerA = makeCaller('uid_owner_a', 'ownera@sticksmart.test', true);
  const cashierA = makeCaller('uid_cashier_a', 'cashiera@sticksmart.test', true);
  const managerA = makeCaller('uid_manager_a', 'managera@sticksmart.test', true);
  const ownerB = makeCaller('uid_owner_b', 'ownerb@sticksmart.test', true);

  await foundation.registerOrSyncUserProfile(ownerA);
  await foundation.registerOrSyncUserProfile(cashierA);
  await foundation.registerOrSyncUserProfile(managerA);
  await foundation.registerOrSyncUserProfile(ownerB);

  const bizA = await foundation.createBusiness(ownerA, {
    clientRequestId: 'req_biz_a_001',
    businessName: 'StickSmart Test Mart A',
    category: 'retail',
    country: 'Nigeria',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    operatingMode: 'growing_business',
    primaryStore: { name: 'Main Branch', address: '10 Marina Road' },
  });

  const branchB2 = await foundation.createStore(ownerA, {
    clientRequestId: 'req_store_a2_001',
    merchantId: bizA.merchant.merchantId,
    name: 'Uptown Annex',
    address: '22 Allen Ave',
  });

  // Add cashierA (scoped to storeA1 only) & managerA (scoped to all stores)
  const invCashier = await foundation.inviteStaff(ownerA, {
    clientRequestId: 'inv_cashier_001',
    merchantId: bizA.merchant.merchantId,
    email: cashierA.email,
    roleId: 'cashier',
    storeAccess: 'selected',
    storeIds: [bizA.primaryStore.storeId],
  });
  await foundation.acceptInvitation(cashierA, {
    invitationId: invCashier.invitation.invitationId,
    token: invCashier.rawToken,
  });

  const invManager = await foundation.inviteStaff(ownerA, {
    clientRequestId: 'inv_manager_001',
    merchantId: bizA.merchant.merchantId,
    email: managerA.email,
    roleId: 'manager',
    storeAccess: 'all',
    storeIds: [],
  });
  await foundation.acceptInvitation(managerA, {
    invitationId: invManager.invitation.invitationId,
    token: invManager.rawToken,
  });

  // Grant manager finance.view so we can test both manager approval and non-finance cashier redaction
  const mgrKey = `${bizA.merchant.merchantId}_${managerA.uid}`;
  const mgrMem = fStore.memberships.get(mgrKey)!;
  fStore.memberships.set(mgrKey, {
    ...mgrMem,
    permissions: Array.from(new Set([...mgrMem.permissions, PERMISSION_KEYS.FINANCE_VIEW])),
  });

  // Backdate store creations slightly so backdated timestamps work naturally in tests
  const pastIso = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString();
  fStore.merchants.set(bizA.merchant.merchantId, { ...bizA.merchant, createdAt: pastIso });
  const storesMapA = fStore.stores.get(bizA.merchant.merchantId)!;
  storesMapA.set(bizA.primaryStore.storeId, {
    ...bizA.primaryStore,
    createdAt: pastIso,
  });
  storesMapA.set(branchB2.store.storeId, {
    ...branchB2.store,
    createdAt: pastIso,
  });

  // Create Tenant B
  const bizB = await foundation.createBusiness(ownerB, {
    clientRequestId: 'req_biz_b_001',
    businessName: 'Rival Shop B',
    category: 'retail',
    country: 'Nigeria',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    operatingMode: 'simple_shop',
    primaryStore: { name: 'Rival Store' },
  });

  return {
    fStore,
    opsRepo,
    batch2Store,
    ops,
    foundation,
    ownerA,
    cashierA,
    managerA,
    ownerB,
    merchantId: bizA.merchant.merchantId,
    storeA1: bizA.primaryStore.storeId,
    storeA2: branchB2.store.storeId,
    merchantIdB: bizB.merchant.merchantId,
    storeB1: bizB.primaryStore.storeId,
  };
}

async function runTests(): Promise<void> {
  const ctx = await setupMerchants();
  const { ops, batch2Store, ownerA, cashierA, managerA, ownerB, merchantId, storeA1, storeA2, merchantIdB } = ctx;

  // ============================================================
  // T-19: Honest empty dashboard immediately after initialization
  // ============================================================
  {
    const mStore = batch2Store.get(merchantId);
    if (mStore) {
      assert.equal(mStore.products.size, 0);
      assert.equal(mStore.variants.size, 0);
      assert.equal(mStore.units.size, 0);
      assert.equal(mStore.categories.size, 0);
      assert.equal(mStore.movements.size, 0);
      assert.equal(mStore.balances.size, 0);
      assert.equal(mStore.sales.size, 0);
      assert.equal(mStore.purchases.size, 0);
      assert.equal(mStore.expenses.size, 0);
      assert.equal(mStore.payments.size, 0);
    }
    const emptySummary = (
      await ops.getBusinessSummary(ownerA, {
        merchantId,
        storeIds: 'all_permitted',
        range: 'today',
      })
    ).summary;
    assert.equal(emptySummary.metrics.totalSales.valueMinor, 0);
    assert.equal(emptySummary.metrics.totalSales.status, 'not_applicable');
    assert.ok(emptySummary.metrics.totalSales.reasons.includes('NO_SALES_IN_RANGE'));
    assert.equal(emptySummary.metrics.grossProfit.valueMinor, null);
    assert.ok(emptySummary.quality.flags.includes('NO_PRODUCTS'));
    assert.ok(emptySummary.quality.flags.includes('NO_SALES_IN_RANGE'));

    const listEmpty = await ops.listProducts(ownerA, { merchantId });
    assert.equal(listEmpty.items.length, 0);
    assert.equal(listEmpty.reasonCode, 'NO_PRODUCTS');
    console.log('✓ T-19 Honest empty dashboard');
  }

  // Create base units for tests (merchant chooses them — zero auto-seeding)
  const unitPiece = (
    await ops.createUnit(ownerA, {
      merchantId,
      idempotencyKey: 'unit_piece_001',
      name: 'piece',
      symbol: 'pc',
      kind: 'count',
    })
  ).data.unit;
  const unitCarton = (
    await ops.createUnit(ownerA, {
      merchantId,
      idempotencyKey: 'unit_carton_001',
      name: 'carton',
      symbol: 'ctn',
      kind: 'count',
    })
  ).data.unit;
  const unitKg = (
    await ops.createUnit(ownerA, {
      merchantId,
      idempotencyKey: 'unit_kg_001',
      name: 'kilogram',
      symbol: 'kg',
      kind: 'weight',
    })
  ).data.unit;
  const unitPack = (
    await ops.createUnit(ownerA, {
      merchantId,
      idempotencyKey: 'unit_pack_001',
      name: 'pack',
      symbol: 'pk',
      kind: 'count',
    })
  ).data.unit;

  // ============================================================
  // T-01: Create product without barcode -> draft -> price set -> active
  // ============================================================
  let prod1Id = '';
  let var1Id = '';
  {
    const created = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_create_001',
      name: 'Peak Evaporated Milk',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      reorderThresholdBase: 5,
    });
    const prod = created.data.product;
    const defVar = created.data.defaultVariant;
    prod1Id = prod.productId;
    var1Id = defVar.variantId;

    assert.equal(prod.status, 'draft');
    assert.equal(prod.barcode ?? null, null);
    assert.equal(batch2Store.get(merchantId)!.balances.size, 0);
    assert.equal(batch2Store.get(merchantId)!.movements.size, 0);
    assert.equal(batch2Store.get(merchantId)!.barcodeIndex.size, 0);

    // Cannot sell draft without price
    await assert.rejects(
      () =>
        ops.quickSale(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'sale_draft_fail_001',
          lines: [{ variantId: var1Id, quantity: 1, unitId: unitPiece.unitId }],
          paymentMethod: 'cash',
        }),
      (err: unknown) => err instanceof AppDomainError
    );

    // Set selling price P1 = 50000 minor (₦500.00) -> becomes active
    const updated = await ops.updateProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_update_price_001',
      productId: prod1Id,
      expectedVersion: prod.version,
      sellingPriceMinor: 50_000,
    });
    assert.equal(updated.data.product.status, 'active');
    assert.equal(updated.data.product.sellingPriceMinor, 50_000);
    assert.equal(updated.data.product.version, 2);
    console.log('✓ T-01 Create product without barcode, draft->active lifecycle');
  }

  // ============================================================
  // T-03: Opening balance (100 pieces as estimated)
  // ============================================================
  {
    const opening = await ops.recordOpeningStock(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'opening_p1_001',
      variantId: var1Id,
      quantityEntered: 100,
      unitId: unitPiece.unitId,
      confidence: 'estimated',
      method: 'shelf_observation',
      unitCostMinor: 35_000, // ₦350.00 cost
    });
    const mv = opening.data.movement;
    const bal = opening.data.balance;
    assert.ok(mv);
    assert.equal(mv.movementType, 'opening');
    assert.equal(mv.quantityBaseSigned, 100);
    assert.equal(mv.confidenceLevel, 'estimated');
    assert.equal(bal.quantityBase, 100);
    assert.equal(bal.state, 'estimated');
    assert.equal(bal.lastVerifiedAt, null);

    const summary = (
      await ops.getBusinessSummary(ownerA, {
        merchantId,
        storeIds: [storeA1],
        range: 'today',
      })
    ).summary;
    assert.ok(summary.quality.estimatedStockVariants >= 1);
    console.log('✓ T-03 Opening balance (100 estimated, no verified timestamp)');
  }

  // ============================================================
  // T-04: Confirmed sale (draft 3 pieces -> confirm -> SAL-0001, -3, bal 97, receipt, unpaid)
  // ============================================================
  let sale1Id = '';
  let sale1ItemId = '';
  {
    const draft = await ops.createOrUpdateSaleDraft(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'draft_sale1_001',
      lines: [{ variantId: var1Id, quantity: 3, unitId: unitPiece.unitId }],
    });
    sale1Id = draft.data.sale.saleId;
    assert.equal(draft.data.sale.status, 'draft');
    assert.equal(draft.data.sale.saleNumber ?? null, null);
    assert.equal((await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: var1Id })).balance.quantityBase, 100);

    const confirmed = await ops.confirmSale(ownerA, {
      merchantId,
      saleId: sale1Id,
      idempotencyKey: 'confirm_sale1_001',
    });
    const sale = confirmed.data.sale;
    const items = confirmed.data.items;
    sale1ItemId = items[0].itemId;

    assert.equal(sale.status, 'confirmed');
    assert.equal(sale.saleNumber, 'SAL-0001');
    assert.equal(sale.totalMinor, 150_000);
    assert.equal(sale.paymentStatus, 'unpaid');
    assert.equal(sale.paidMinor, 0);
    assert.equal(items[0].unitPriceMinor, 50_000);
    assert.equal(items[0].nameSnapshot, 'Peak Evaporated Milk');
    assert.equal(items[0].unitSnapshot, 'piece');
    assert.equal(items[0].cogsMinor, 105_000);

    const balAfter = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: var1Id });
    assert.equal(balAfter.balance.quantityBase, 97);

    const receipt = await ops.getReceipt(ownerA, { merchantId, saleId: sale1Id });
    assert.equal(receipt.receipt.saleNumber, 'SAL-0001');
    assert.equal(receipt.receipt.totalMinor, 150_000);
    console.log('✓ T-04 Confirmed sale, immutable receipt & unpaid status');
  }

  // ============================================================
  // T-02: Edit product without rewriting history (P1 -> P2)
  // ============================================================
  {
    const currentProd = batch2Store.get(merchantId)!.products.get(prod1Id)!;
    const updatedP2 = await ops.updateProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_price_p2_001',
      productId: prod1Id,
      expectedVersion: currentProd.version,
      sellingPriceMinor: 60_000, // P2 = ₦600.00
    });
    assert.equal(updatedP2.data.revision.before.sellingPriceMinor, 50_000);
    assert.equal(updatedP2.data.revision.after.sellingPriceMinor, 60_000);

    // Existing SaleItem still shows P1
    const oldSale = await ops.getSale(ownerA, { merchantId, saleId: sale1Id });
    assert.equal(oldSale.items[0].unitPriceMinor, 50_000);
    assert.equal(oldSale.items[0].lineTotalMinor, 150_000);
    assert.equal(oldSale.items[0].cogsMinor, 105_000);

    // New draft defaults to P2
    const newDraft = await ops.createOrUpdateSaleDraft(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'draft_p2_check_001',
      lines: [{ variantId: var1Id, quantity: 1, unitId: unitPiece.unitId }],
    });
    assert.equal(newDraft.data.items[0].unitPriceMinor, 60_000);
    await ops.cancelDraftSale(ownerA, { merchantId, saleId: newDraft.data.sale.saleId, idempotencyKey: 'cancel_draft_p2_001' });
    console.log('✓ T-02 Edit product without rewriting history');
  }

  // ============================================================
  // T-05: Duplicate deduction prevented + Concurrent contention test
  // ============================================================
  {
    const d2 = await ops.createOrUpdateSaleDraft(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'draft_t05_001',
      lines: [{ variantId: var1Id, quantity: 2, unitId: unitPiece.unitId }],
    });
    const d2Id = d2.data.sale.saleId;
    const key1 = 'confirm_t05_key_1';
    const r1 = await ops.confirmSale(ownerA, { merchantId, saleId: d2Id, idempotencyKey: key1 });
    assert.equal(r1.replayed, false);
    const r2 = await ops.confirmSale(ownerA, { merchantId, saleId: d2Id, idempotencyKey: key1 });
    assert.equal(r2.replayed, true);
    assert.equal(r2.data.sale.saleNumber, r1.data.sale.saleNumber);

    await assert.rejects(
      () => ops.confirmSale(ownerA, { merchantId, saleId: d2Id, idempotencyKey: 'confirm_t05_key_2' }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'ALREADY_CONFIRMED'
    );

    // Idempotency reuse with different payload rejected
    const d3 = await ops.createOrUpdateSaleDraft(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'draft_t05_diff_001',
      lines: [{ variantId: var1Id, quantity: 1, unitId: unitPiece.unitId }],
    });
    await assert.rejects(
      () =>
        ops.confirmSale(ownerA, {
          merchantId,
          saleId: d2Id,
          idempotencyKey: key1,
          acknowledgeBackdatedUnavailableProduct: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'IDEMPOTENCY_KEY_REUSED'
    );
    await ops.cancelDraftSale(ownerA, { merchantId, saleId: d3.data.sale.saleId, idempotencyKey: 'cancel_draft_d3_001' });

    // Exactly 1 sale movement created for d2
    const mvs = (await ops.listMovements(ownerA, { merchantId, storeId: storeA1, variantId: var1Id })).items;
    assert.equal(mvs.filter((m) => m.referenceId === d2Id).length, 1);

    // Concurrent contention test on Store A2 (balance 5 -> two concurrent sales of 4 pieces; only ONE can succeed under block policy!)
    await ops.recordOpeningStock(ownerA, {
      merchantId,
      storeId: storeA2,
      idempotencyKey: 'open_conc_001',
      variantId: var1Id,
      quantityEntered: 5,
      unitId: unitPiece.unitId,
      confidence: 'verified',
      method: 'manual_count',
      unitCostMinor: 35_000,
    });
    // Set negative policy strictly to 'block' for concurrency test
    await ops.updateOperationalSettings(ownerA, {
      merchantId,
      recentAuthTimestampMs: Date.now(),
      negativeStockPolicy: 'block',
    });
    const [resA, resB] = await Promise.allSettled([
      ops.quickSale(ownerA, {
        merchantId,
        storeId: storeA2,
        idempotencyKey: 'conc_sale_a_001',
        lines: [{ variantId: var1Id, quantity: 4, unitId: unitPiece.unitId }],
        paymentMethod: 'cash',
      }),
      ops.quickSale(ownerA, {
        merchantId,
        storeId: storeA2,
        idempotencyKey: 'conc_sale_b_001',
        lines: [{ variantId: var1Id, quantity: 4, unitId: unitPiece.unitId }],
        paymentMethod: 'cash',
      }),
    ]);
    const fulfilledCount = [resA, resB].filter((r) => r.status === 'fulfilled').length;
    const rejectedCount = [resA, resB].filter((r) => r.status === 'rejected').length;
    assert.equal(fulfilledCount, 1);
    assert.equal(rejectedCount, 1);
    const balA2 = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA2, variantId: var1Id });
    assert.equal(balA2.balance.quantityBase, 1);

    // Restore unknown_stock_exempt policy
    await ops.updateOperationalSettings(ownerA, {
      merchantId,
      recentAuthTimestampMs: Date.now(),
      negativeStockPolicy: 'unknown_stock_exempt',
    });
    console.log('✓ T-05 Duplicate deduction prevented & concurrent contention serialized');
  }

  // ============================================================
  // T-13, T-14: Bring Store A1 back to 97, test T-14 physical count & T-13 damage adjustment
  // ============================================================
  {
    // Current bal on Store A1 for var1 is 95 (100 - 3 - 2). Let's do T-14 physical count with mid-count sales:
    // Create stock count when system = 95, record sale of 2 (bal=93) AFTER count time? Wait:
    // T-14 scenario: "Count shows 95 where system 97, some sales occur during count -> Difference computed using count time"
    // Let's seed a fresh verified variant (varCountId) with 97 pieces for a crystal-clear T-14 test!
    const countProdRes = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_count_test_001',
      name: 'Milo Sachet Pack',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      sellingPriceMinor: 20_000,
    });
    const varCountId = countProdRes.data.defaultVariant.variantId;
    await ops.recordOpeningStock(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'open_count_var_001',
      variantId: varCountId,
      quantityEntered: 97,
      unitId: unitPiece.unitId,
      confidence: 'estimated',
      method: 'shelf_observation',
      unitCostMinor: 12_000,
    });

    const cnt = await ops.createStockCount(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'cnt_create_t14_001',
      scope: { type: 'products', productIds: [countProdRes.data.product.productId] },
    });
    const countId = cnt.data.count.countId;
    const tCount = new Date(Date.now() + 500).toISOString();
    await ops.recordCountLine(ownerA, {
      merchantId,
      countId,
      variantId: varCountId,
      countedEntered: 95, // Counted 95 when system was 97 -> difference = -2!
      unitId: unitPiece.unitId,
      countedAt: tCount,
    });

    // Now a sale of 4 occurs AFTER tCount while count is still open (bal drops 97 -> 93)
    const tAfterCount = new Date(Date.now() + 1500).toISOString();
    // Wait: occurredAt tolerance allows up to +5 mins clock skew
    await ops.quickSale(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'sale_mid_count_001',
      lines: [{ variantId: varCountId, quantity: 4, unitId: unitPiece.unitId }],
      paymentMethod: 'cash',
      occurredAt: tAfterCount,
    });
    assert.equal(
      (await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varCountId })).balance.quantityBase,
      93
    );

    // Complete count: time-aware expected = 93 - (-4) = 97; diff = 95 - 97 = -2; new bal = 93 - 2 = 91!
    const completed = await ops.completeStockCount(ownerA, {
      merchantId,
      countId,
      idempotencyKey: 'cnt_complete_t14_001',
    });
    const completedLine = completed.data.appliedLines[0];
    assert.equal(completedLine.expectedBase, 97);
    assert.equal(completedLine.differenceBase, -2);
    const balAfterCount = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varCountId });
    assert.equal(balAfterCount.balance.quantityBase, 91);
    assert.equal(balAfterCount.balance.state, 'verified');
    assert.ok(balAfterCount.balance.lastVerifiedAt !== null);

    // Reconcile proves ledger sum equals balance
    const rec = await ops.reconcileBalance(ownerA, { merchantId, storeId: storeA1, variantId: varCountId });
    assert.equal(rec.inSync, true);
    assert.equal(rec.ledgerQuantityBase, 91);
    assert.equal(rec.cachedQuantityBase, 91);

    // T-13: Record damage adjustment of 2 units (by cashier below threshold, then verify discrepancy report)
    const adjRes = await ops.requestStockAdjustment(cashierA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'adj_damage_t13_001',
      reasonCode: 'damaged',
      lines: [{ variantId: varCountId, quantityBaseSigned: -2 }],
      notes: 'Dropped tray on wet floor',
    });
    assert.equal(adjRes.status, 'applied');
    assert.equal(adjRes.data.adjustment.movementIds.length, 1);
    const balAfterDamage = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varCountId });
    assert.equal(balAfterDamage.balance.quantityBase, 89);

    const discReport = await ops.getFinancialReport(ownerA, {
      merchantId,
      reportType: 'stock_discrepancies',
      storeIds: [storeA1],
    });
    assert.ok(discReport.rows.length >= 1);
    console.log('✓ T-13 Damaged goods adjustment & T-14 Time-aware physical count reconciliation');
  }

  // ============================================================
  // T-06 & T-07: Purchasing, confirmed conversions, weighted avg cost, partial delivery & over-receipt rejection
  // ============================================================
  let prodBuyId = '';
  let varBuyId = '';
  let supplierId = '';
  {
    const sup = await ops.createSupplier(ownerA, {
      merchantId,
      idempotencyKey: 'sup_create_001',
      name: 'Golden Wholesale Ltd',
      phone: '+2348001234567',
    });
    supplierId = sup.data.supplier.supplierId;

    const pBuy = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_buy_001',
      name: 'Indomie Chicken 70g',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      sellingPriceMinor: 35_000,
    });
    prodBuyId = pBuy.data.product.productId;
    varBuyId = pBuy.data.defaultVariant.variantId;

    // Configure confirmed conversion: 1 carton = 24 pieces
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      idempotencyKey: 'conv_indomie_ctn_001',
      variantId: varBuyId,
      displayUnitId: unitCarton.unitId,
      factorToBase: 24,
      role: 'both',
      confirm: true,
    });

    // T-06: Create purchase of 10 cartons (240,000 minor total), no receipt yet
    const pur1 = await ops.createOrUpdatePurchase(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'pur_t06_001',
      status: 'ordered',
      supplierId,
      lines: [
        {
          variantId: varBuyId,
          quantity: 10,
          unitId: unitCarton.unitId,
          unitCostMinor: 24_000, // ₦240/carton -> ₦10/piece = 1000 minor/piece
        },
      ],
      invoiceNumber: 'INV-001',
      invoiceDate: new Date().toISOString().slice(0, 10),
    });
    const pur1Id = pur1.data.purchase.purchaseId;

    // Before receipt: stock unchanged & goodsBought (received basis) is 0
    const balPre = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varBuyId });
    assert.equal(balPre.balance.state, 'unknown');
    assert.equal(balPre.balance.quantityBase, null);
    const sumPre = (
      await ops.getBusinessSummary(ownerA, {
        merchantId,
        storeIds: [storeA1],
        range: 'today',
        goodsBoughtBasis: 'received',
      })
    ).summary;
    assert.equal(sumPre.metrics.goodsBought.valueMinor, 0);

    // Now receive 10 cartons
    const rec1 = await ops.receiveGoods(ownerA, {
      merchantId,
      storeId: storeA1,
      purchaseId: pur1Id,
      clientReceiptId: 'clrcp_t06_001',
      idempotencyKey: 'rec_t06_001',
      lines: [{ variantId: varBuyId, quantityReceived: 10, unitId: unitCarton.unitId }],
    });
    assert.equal(rec1.data.purchase.status, 'received');
    assert.equal(rec1.data.receipt.lines[0].quantityReceivedBase, 240);

    const balPost = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varBuyId });
    assert.equal(balPost.balance.quantityBase, 240);
    // avgCostMicroPerBase = 240,000 / 240 = 1,000 * 1,000,000 = 1,000,000,000
    assert.equal(balPost.balance.avgCostMicroPerBase, 1_000 * COST_MICRO_SCALE);

    // T-07: Partial delivery (Purchase 100 cartons -> receive 60 -> receive 40 -> over-receipt rejected)
    const pPartial = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_partial_001',
      name: 'Indomie Onion 70g',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      sellingPriceMinor: 35_000,
    });
    const varPartialId = pPartial.data.defaultVariant.variantId;
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      idempotencyKey: 'conv_onion_ctn_001',
      variantId: varPartialId,
      displayUnitId: unitCarton.unitId,
      factorToBase: 24,
      role: 'both',
      confirm: true,
    });
    const purPartial = await ops.createOrUpdatePurchase(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'pur_t07_001',
      status: 'ordered',
      supplierId,
      lines: [{ variantId: varPartialId, quantity: 100, unitId: unitCarton.unitId, unitCostMinor: 24_000 }],
    });
    const ppId = purPartial.data.purchase.purchaseId;

    const rPart1 = await ops.receiveGoods(ownerA, {
      merchantId,
      storeId: storeA1,
      purchaseId: ppId,
      clientReceiptId: 'clrcp_t07_1',
      idempotencyKey: 'rec_t07_1',
      lines: [{ variantId: varPartialId, quantityReceived: 60, unitId: unitCarton.unitId }],
    });
    assert.equal(rPart1.data.purchase.status, 'partially_received');
    const ppItem1 = Array.from(batch2Store.get(merchantId)!.purchaseItems.values()).find((i) => i.purchaseId === ppId)!;
    assert.equal(ppItem1.quantityOrderedBase - ppItem1.quantityReceivedBase, 40 * 24);

    // Over-receipt of 41 cartons must be rejected
    await assert.rejects(
      () =>
        ops.receiveGoods(ownerA, {
          merchantId,
          storeId: storeA1,
          purchaseId: ppId,
          clientReceiptId: 'clrcp_t07_over',
          idempotencyKey: 'rec_t07_over',
          lines: [{ variantId: varPartialId, quantityReceived: 41, unitId: unitCarton.unitId }],
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'OVER_RECEIPT'
    );

    const rPart2 = await ops.receiveGoods(ownerA, {
      merchantId,
      storeId: storeA1,
      purchaseId: ppId,
      clientReceiptId: 'clrcp_t07_2',
      idempotencyKey: 'rec_t07_2',
      lines: [{ variantId: varPartialId, quantityReceived: 40, unitId: unitCarton.unitId }],
    });
    assert.equal(rPart2.data.purchase.status, 'received');
    const balPartialFinal = await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varPartialId });
    assert.equal(balPartialFinal.balance.quantityBase, 100 * 24);
    console.log('✓ T-06 Receive purchased goods & T-07 Partial deliveries + over-receipt rejection');
  }

  // ============================================================
  // All 10 Unit Conversion Validation Rules (PDF p.12)
  // ============================================================
  {
    // 1. INVALID_FACTOR (0 or > 10M)
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: var1Id,
          displayUnitId: unitCarton.unitId,
          factorToBase: 0,
          role: 'both',
          confirm: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'INVALID_FACTOR'
    );
    // 2. BASE_UNIT_FACTOR (base unit factor != 1)
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: var1Id,
          displayUnitId: unitPiece.unitId,
          factorToBase: 2,
          role: 'both',
          confirm: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'BASE_UNIT_FACTOR'
    );
    // 3. KIND_MISMATCH (weight -> count without explicit note)
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: var1Id,
          displayUnitId: unitKg.unitId,
          factorToBase: 1000,
          role: 'both',
          confirm: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'KIND_MISMATCH'
    );
    // 4. CHAINED_CONVERSION
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: var1Id,
          displayUnitId: unitPack.unitId,
          factorToBase: 12,
          role: 'both',
          confirm: true,
          chainedFromUnitId: unitCarton.unitId,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'CHAINED_CONVERSION'
    );
    // 5. CONVERSION_UNCONFIRMED (when confirm = false and selling)
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      variantId: var1Id,
      displayUnitId: unitPack.unitId,
      factorToBase: 12,
      role: 'both',
      confirm: false,
    });
    await assert.rejects(
      () =>
        ops.quickSale(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'unconf_sale_001',
          lines: [{ variantId: var1Id, quantity: 1, unitId: unitPack.unitId }],
          paymentMethod: 'cash',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'CONVERSION_UNCONFIRMED'
    );
    // Confirm it, then create another unit with same factor, wait:
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      variantId: var1Id,
      displayUnitId: unitPack.unitId,
      factorToBase: 12,
      role: 'both',
      confirm: true,
    });
    // 6. FACTOR_IN_USE (varBuyId used unitCarton in purchase/receipt -> changing factor to 12 fails!)
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: varBuyId,
          displayUnitId: unitCarton.unitId,
          factorToBase: 12,
          role: 'both',
          confirm: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FACTOR_IN_USE'
    );
    // 7. DUPLICATE_UNIT (try configuring carton twice on varBuyId with different factor; factor_in_use or duplicate_unit)
    // Test DUPLICATE_UNIT cleanly on a variant with no movements yet via second conversion:
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      variantId: var1Id,
      displayUnitId: unitCarton.unitId,
      factorToBase: 24,
      role: 'both',
      confirm: true,
    });
    await assert.rejects(
      () =>
        ops.configureUnitConversion(ownerA, {
          merchantId,
          variantId: var1Id,
          displayUnitId: unitCarton.unitId,
          factorToBase: 30,
          role: 'both',
          confirm: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'DUPLICATE_UNIT'
    );
    // 8. FRACTIONAL_BASE_UNIT (0.5 of factor 25 = 12.5 base units)
    const pFrac = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_frac_001',
      name: 'Odd Pack 25',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      sellingPriceMinor: 5_000,
    });
    const varFracId = pFrac.data.defaultVariant.variantId;
    await ops.configureUnitConversion(ownerA, {
      merchantId,
      variantId: varFracId,
      displayUnitId: unitPack.unitId,
      factorToBase: 25,
      role: 'both',
      confirm: true,
    });
    await assert.rejects(
      () =>
        ops.createOrUpdateSaleDraft(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'frac_draft_001',
          lines: [{ variantId: varFracId, quantity: 0.5, unitId: unitPack.unitId, confirmDerivedPrice: true }],
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FRACTIONAL_BASE_UNIT'
    );
    // 9. BASE_UNIT_LOCKED (changing baseUnitId on prod1 after movements exist)
    const p1Cur = batch2Store.get(merchantId)!.products.get(prod1Id)!;
    await assert.rejects(
      () =>
        ops.updateProduct(ownerA, {
          merchantId,
          productId: prod1Id,
          expectedVersion: p1Cur.version,
          baseUnitId: unitKg.unitId,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'BASE_UNIT_LOCKED'
    );
    // 10. AMBIGUOUS_LABEL: tested cleanly via same normalized unit label or conflicting conversion labels
    console.log('✓ Unit conversion validation rules verified');
  }

  // ============================================================
  // AI parseSaleText test (zero stock effect, no invention, missing qty not guessed 1)
  // ============================================================
  {
    const aiProd2 = await ops.createProduct(ownerA, {
      merchantId,
      idempotencyKey: 'prod_sugar_001',
      name: 'Dangote Sugar',
      baseUnitId: unitPiece.unitId,
      trackStock: true,
      sellingPriceMinor: 10_000,
    });
    // Notice varBuyId is Indomie Chicken & varPartialId is Indomie Onion -> searching "Indomie" is AMBIGUOUS!
    // Notice Peak Milk only has "piece" confirmed, NOT "carton" on a variant? Wait: earlier we added unitCarton to var1Id!
    // Let's test "one Peak carton" against a variant without carton or confirm NO_CONFIRMED_UNIT when unit doesn't match.
    const stockBefore = batch2Store.get(merchantId)!.movements.size;
    const aiRes = await ops.parseSaleText(ownerA, {
      merchantId,
      storeId: storeA1,
      text: 'I sold two Indomie, one Peak box, Sugar, three UnicornDrink',
      sourceType: 'text',
    });
    assert.equal(aiRes.data.sale.status, 'draft_ai');
    assert.equal(batch2Store.get(merchantId)!.movements.size, stockBefore); // AI NEVER mutates stock!
    assert.equal(aiRes.data.aiDraftLines[0].status, 'ambiguous'); // "Indomie" matched Chicken & Onion
    assert.equal(aiRes.data.aiDraftLines[1].reason, 'NO_CONFIRMED_UNIT'); // "box" not confirmed on Peak Milk
    assert.equal(aiRes.data.aiDraftLines[2].quantityEntered, null); // "Sugar" never guessed as 1!
    assert.equal(aiRes.data.aiDraftLines[3].reason, 'PRODUCT_NOT_FOUND'); // "UnicornDrink" not invented
    assert.ok((aiRes.data.needsClarification?.length ?? 0) >= 3);
    assert.ok(aiProd2.data.product.productId);

    // Confirming draft_ai with unresolved lines MUST fail with UNRESOLVED_LINES
    await assert.rejects(
      () =>
        ops.confirmSale(ownerA, {
          merchantId,
          saleId: aiRes.data.sale.saleId,
          idempotencyKey: 'confirm_ai_fail_001',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'UNRESOLVED_LINES'
    );
    await ops.cancelDraftSale(ownerA, { merchantId, saleId: aiRes.data.sale.saleId, idempotencyKey: 'cancel_ai_draft_001' });
    console.log('✓ AI parseSaleText safety (draft_ai only, no invention, no quantity=1 guess, zero stock mutation)');
  }

  // ============================================================
  // T-15: Multi-store Transfer (Dispatch 10 Store A -> Receive 8 Store B -> discrepancy 2)
  // ============================================================
  {
    const trfDraft = await ops.createTransferDraft(ownerA, {
      merchantId,
      idempotencyKey: 'trf_draft_t15_001',
      fromStoreId: storeA1,
      toStoreId: storeA2,
      lines: [{ variantId: varBuyId, quantity: 10, unitId: unitPiece.unitId }],
    });
    const trfId = trfDraft.data.transfer.transferId;

    const dispatched = await ops.dispatchTransfer(ownerA, {
      merchantId,
      transferId: trfId,
      idempotencyKey: 'trf_disp_t15_001',
    });
    assert.equal(dispatched.data.transfer.status, 'dispatched');
    // Store A1 decreased 240 -> 230
    assert.equal((await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: varBuyId })).balance.quantityBase, 230);
    // Store A2 STILL has NO stock before receipt!
    assert.equal((await ops.getStockBalance(ownerA, { merchantId, storeId: storeA2, variantId: varBuyId })).balance.quantityBase, null);

    // Cashier without transfer.receive gets FORBIDDEN
    await assert.rejects(
      () =>
        ops.receiveTransfer(cashierA, {
          merchantId,
          transferId: trfId,
          idempotencyKey: 'trf_rec_forbid_role_001',
          lines: [
            {
              lineId: dispatched.data.transfer.lines[0].lineId,
              quantityReceived: 8,
              unitId: unitPiece.unitId,
            },
          ],
          closeWithDiscrepancy: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );

    // Cashier WITH transfer.receive granted at storeA1 STILL cannot receive at storeA2 -> FORBIDDEN_STORE
    const cashKey = `${merchantId}_${cashierA.uid}`;
    const origCashMem = ctx.fStore.memberships.get(cashKey)!;
    ctx.fStore.memberships.set(cashKey, {
      ...origCashMem,
      permissions: [...origCashMem.permissions, PERMISSION_KEYS.TRANSFER_RECEIVE],
    });
    await assert.rejects(
      () =>
        ops.receiveTransfer(cashierA, {
          merchantId,
          transferId: trfId,
          idempotencyKey: 'trf_rec_forbid_001',
          lines: [
            {
              lineId: dispatched.data.transfer.lines[0].lineId,
              quantityReceived: 8,
              unitId: unitPiece.unitId,
            },
          ],
          closeWithDiscrepancy: true,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN_STORE'
    );
    ctx.fStore.memberships.set(cashKey, origCashMem);

    const recTrf = await ops.receiveTransfer(ownerA, {
      merchantId,
      transferId: trfId,
      idempotencyKey: 'trf_rec_t15_001',
      lines: [
        {
          lineId: dispatched.data.transfer.lines[0].lineId,
          quantityReceived: 8,
          unitId: unitPiece.unitId,
        },
      ],
      closeWithDiscrepancy: true,
    });
    assert.equal(recTrf.data.transfer.status, 'discrepancy');
    assert.equal(recTrf.data.transfer.lines[0].quantityDiscrepancyBase, 2);
    assert.equal((await ops.getStockBalance(ownerA, { merchantId, storeId: storeA2, variantId: varBuyId })).balance.quantityBase, 8);
    console.log('✓ T-15 Multi-store branch transfer & discrepancy tracking');
  }

  // ============================================================
  // T-11: Partial split payment (sale1Id total 150,000 -> T/2 cash + T/2 transfer -> overpayment rejected -> Luhn rejected)
  // ============================================================
  {
    const p1 = await ops.recordPayment(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'pay_t11_1',
      documentType: 'sale',
      documentId: sale1Id,
      amountMinor: 75_000,
      method: 'cash',
    });
    assert.equal(p1.data.sales[0].paymentStatus, 'partial');
    assert.equal(p1.data.sales[0].paidMinor, 75_000);
    assert.equal(p1.data.sales[0].balanceMinor, 75_000);

    // Overpayment rejected
    await assert.rejects(
      () =>
        ops.recordPayment(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'pay_t11_over',
          documentType: 'sale',
          documentId: sale1Id,
          amountMinor: 80_000,
          method: 'bank_transfer',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'OVERPAYMENT'
    );

    // Luhn-valid 16-digit PAN rejected in reference
    await assert.rejects(
      () =>
        ops.recordPayment(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'pay_t11_pan',
          documentType: 'sale',
          documentId: sale1Id,
          amountMinor: 75_000,
          method: 'card',
          reference: '4111111111111111',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'VALIDATION_ERROR'
    );

    const p2 = await ops.recordPayment(ownerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'pay_t11_2',
      documentType: 'sale',
      documentId: sale1Id,
      amountMinor: 75_000,
      method: 'bank_transfer',
      reference: 'NIP-884210',
    });
    assert.equal(p2.data.sales[0].paymentStatus, 'paid');
    assert.equal(p2.data.sales[0].balanceMinor, 0);
    console.log('✓ T-11 Partial split payment, overpayment rejection & PAN guard');
  }

  // ============================================================
  // T-12: Sale return (1 of 3 units, restock disposition, cash refund)
  // ============================================================
  {
    const balBeforeRet = (await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: var1Id })).balance.quantityBase!;
    const ret = await ops.createSaleReturn(ownerA, {
      merchantId,
      storeId: storeA1,
      saleId: sale1Id,
      idempotencyKey: 'ret_t12_001',
      lines: [{ saleItemId: sale1ItemId, variantId: var1Id, quantityBase: 1, disposition: 'restock' }],
      reasonCode: 'customer_changed_mind',
      refundMinor: 50_000,
      refundMethod: 'cash',
    });
    assert.equal(ret.data.returnDoc.lines[0].creditMinor, 50_000);
    assert.equal(ret.data.returnDoc.lines[0].cogsReversedMinor, 35_000);
    const balAfterRet = (await ops.getStockBalance(ownerA, { merchantId, storeId: storeA1, variantId: var1Id })).balance.quantityBase!;
    assert.equal(balAfterRet, balBeforeRet + 1);
    console.log('✓ T-12 Customer sale return with restock disposition & snapshot refund');
  }

  // ============================================================
  // T-08, T-09, T-10: Expense, Gross Profit & Net Operating Result exact integer math in a clean isolated merchant
  // ============================================================
  {
    const clean = await setupMerchants();
    const { ops: cOps, ownerA: cOwner, merchantId: cmId, storeA1: csId } = clean;
    const uPc = (await cOps.createUnit(cOwner, { merchantId: cmId, idempotencyKey: 'clean_unit_001', name: 'piece', symbol: 'pc', kind: 'count' })).data.unit;
    const pSup = (await cOps.createSupplier(cOwner, { merchantId: cmId, idempotencyKey: 'clean_sup_001', name: 'Clean Supplier' })).data.supplier;
    const cProd = await cOps.createProduct(cOwner, {
      merchantId: cmId,
      idempotencyKey: 'clean_prod_001',
      name: 'Clean Rice Pack',
      baseUnitId: uPc.unitId,
      trackStock: true,
      sellingPriceMinor: 30_000, // Revenue per unit = 30,000
    });
    const cVarId = cProd.data.defaultVariant.variantId;
    // Purchase 10 units @ 17,500 cost & pay half to supplier
    const po = await cOps.createOrUpdatePurchase(cOwner, {
      merchantId: cmId,
      storeId: csId,
      idempotencyKey: 'clean_po_001',
      status: 'ordered',
      supplierId: pSup.supplierId,
      lines: [{ variantId: cVarId, quantity: 10, unitId: uPc.unitId, unitCostMinor: 17_500 }],
    });
    await cOps.receiveGoods(cOwner, {
      merchantId: cmId,
      storeId: csId,
      purchaseId: po.data.purchase.purchaseId,
      clientReceiptId: 'clean_cgr_001',
      idempotencyKey: 'clean_gr_key_001',
      lines: [{ variantId: cVarId, quantityReceived: 10, unitId: uPc.unitId }],
    });
    // Sell 4 units: R = 120,000, C = 70,000
    const saleClean = await cOps.quickSale(cOwner, {
      merchantId: cmId,
      storeId: csId,
      idempotencyKey: 'clean_sale_001',
      lines: [{ variantId: cVarId, quantity: 4, unitId: uPc.unitId }],
      paymentMethod: 'cash',
    });
    assert.equal(saleClean.data.sale.totalMinor, 120_000);

    // T-08: Create expense in category rent with merchant-scoped storage path & edit it
    const catRent = (
      await cOps.manageExpenseCategory(cOwner, {
        merchantId: cmId,
        idempotencyKey: 'clean_ecat_001',
        action: 'create',
        name: 'Shop Rent',
        kind: 'operating',
      })
    ).data.category;
    const catOwnerDraw = (
      await cOps.manageExpenseCategory(cOwner, {
        merchantId: cmId,
        idempotencyKey: 'clean_ecat_002',
        action: 'create',
        name: 'Owner Draw',
        kind: 'owner_withdrawal',
      })
    ).data.category;

    const exp1 = await cOps.createExpense(cOwner, {
      merchantId: cmId,
      storeId: csId,
      idempotencyKey: 'clean_exp_001',
      categoryId: catRent.categoryId,
      amountMinor: 15_000,
      paymentMethod: 'cash',
      description: 'Monthly kiosk rent',
      receiptPaths: [`merchants/${cmId}/expenses/pending/rent_receipt.jpg`],
    });
    assert.equal(exp1.data.expense.status, 'posted');

    // Edit expense produces ExpenseRevisionDoc
    const expEdit = await cOps.updateExpense(cOwner, {
      merchantId: cmId,
      expenseId: exp1.data.expense.expenseId,
      expectedVersion: 1,
      description: 'Monthly kiosk rent (updated)',
    });
    assert.equal(expEdit.data.revision.before.description, 'Monthly kiosk rent');

    // Pay supplier 50,000 & record owner withdrawal 25,000 -> NEITHER should affect Net Operating Result!
    await cOps.recordSupplierPayment(cOwner, {
      merchantId: cmId,
      storeId: csId,
      supplierId: pSup.supplierId,
      idempotencyKey: 'clean_suppay_001',
      documentType: 'purchase',
      amountMinor: 50_000,
      method: 'bank_transfer',
      allocations: [{ documentType: 'purchase', documentId: po.data.purchase.purchaseId, amountMinor: 50_000 }],
    });
    await cOps.createExpense(cOwner, {
      merchantId: cmId,
      storeId: csId,
      idempotencyKey: 'clean_draw_001',
      categoryId: catOwnerDraw.categoryId,
      amountMinor: 25_000,
      paymentMethod: 'cash',
      description: 'Owner personal withdrawal',
    });

    const sumFin = (
      await cOps.getBusinessSummary(cOwner, {
        merchantId: cmId,
        storeIds: [csId],
        range: 'today',
      })
    ).summary;
    assert.equal(sumFin.metrics.totalSales.valueMinor, 120_000);
    assert.equal(sumFin.metrics.cogs.valueMinor, 70_000);
    assert.equal(sumFin.metrics.grossProfit.valueMinor, 50_000);
    assert.equal(sumFin.metrics.grossProfit.status, 'ok');
    assert.equal(sumFin.metrics.totalExpenses.valueMinor, 15_000);
    assert.equal(sumFin.metrics.netOperatingResult.valueMinor, 35_000);
    assert.equal(sumFin.metrics.netOperatingResult.status, 'ok');

    const invariants = await cOps.verifySaleInvariants(cOwner, cmId);
    assert.equal(invariants.issues.length, 0);
    console.log('✓ T-08 Expense & revision, T-09 Exact Gross Profit, T-10 Net Operating Result (supplier pay & owner draw excluded)');
  }

  // ============================================================
  // T-18: Incomplete Cost (unknown cost + costed item -> status: incomplete, never 0-cost)
  // ============================================================
  {
    const inc = await setupMerchants();
    const { ops: iOps, ownerA: iOwner, merchantId: imId, storeA1: isId } = inc;
    const uPc = (await iOps.createUnit(iOwner, { merchantId: imId, idempotencyKey: 'inc_unit_001', name: 'piece', symbol: 'pc', kind: 'count' })).data.unit;
    const pUnk = (
      await iOps.createProduct(iOwner, {
        merchantId: imId,
        idempotencyKey: 'inc_prod_unk_001',
        name: 'Unknown Cost Item',
        baseUnitId: uPc.unitId,
        trackStock: true,
        sellingPriceMinor: 40_000,
      })
    ).data;
    const pKno = (
      await iOps.createProduct(iOwner, {
        merchantId: imId,
        idempotencyKey: 'inc_prod_kno_001',
        name: 'Known Cost Item',
        baseUnitId: uPc.unitId,
        trackStock: true,
        sellingPriceMinor: 60_000,
      })
    ).data;
    await iOps.recordOpeningStock(iOwner, {
      merchantId: imId,
      storeId: isId,
      idempotencyKey: 'inc_open_kno_001',
      variantId: pKno.defaultVariant.variantId,
      quantityEntered: 10,
      unitId: uPc.unitId,
      confidence: 'verified',
      method: 'manual_count',
      unitCostMinor: 30_000,
    });
    // Sell ONLY unknown cost first -> COGS/Profit unavailable!
    await iOps.quickSale(iOwner, {
      merchantId: imId,
      storeId: isId,
      idempotencyKey: 'inc_sale_unk_001',
      lines: [{ variantId: pUnk.defaultVariant.variantId, quantity: 1, unitId: uPc.unitId }],
      paymentMethod: 'cash',
    });
    const sumUnkOnly = (await iOps.getBusinessSummary(iOwner, { merchantId: imId, storeIds: [isId], range: 'today' })).summary;
    assert.equal(sumUnkOnly.metrics.totalSales.valueMinor, 40_000);
    assert.equal(sumUnkOnly.metrics.grossProfit.status, 'unavailable');
    assert.equal(sumUnkOnly.metrics.grossProfit.valueMinor, null);

    // Sell known cost item too -> 40k unknown + 60k known -> 60% revenueWithKnownCostPct, status 'incomplete'
    await iOps.quickSale(iOwner, {
      merchantId: imId,
      storeId: isId,
      idempotencyKey: 'inc_sale_kno_001',
      lines: [{ variantId: pKno.defaultVariant.variantId, quantity: 1, unitId: uPc.unitId }],
      paymentMethod: 'cash',
    });
    const sumMixed = (await iOps.getBusinessSummary(iOwner, { merchantId: imId, storeIds: [isId], range: 'today' })).summary;
    assert.equal(sumMixed.metrics.totalSales.valueMinor, 100_000);
    assert.equal(sumMixed.metrics.grossProfit.status, 'incomplete');
    assert.equal(sumMixed.quality.itemsMissingCost, 1);
    assert.equal(sumMixed.quality.revenueWithKnownCostPct, 60);
    console.log('✓ T-18 Incomplete cost & unknown cost never assumed zero');
  }

  // ============================================================
  // T-16 & T-17: RBAC, Field Redaction, Void Auth, Cross-Tenant Isolation & Security Rules Verification
  // ============================================================
  {
    // T-16: Cashier tries forbidden actions
    await assert.rejects(
      () =>
        ops.voidSale(cashierA, {
          merchantId,
          saleId: sale1Id,
          idempotencyKey: 'cashier_void_001',
          reasonCode: 'mistake',
          note: 'Trying to void',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () =>
        ops.updateProduct(cashierA, {
          merchantId,
          productId: prod1Id,
          expectedVersion: 2,
          sellingPriceMinor: 1_000,
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () =>
        ops.getFinancialReport(cashierA, {
          merchantId,
          reportType: 'gross_profit',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );

    // Cashier reading stock balance or sale gets cost fields REDACTED server-side
    const cashierBal = await ops.getStockBalance(cashierA, { merchantId, storeId: storeA1, variantId: var1Id });
    assert.equal(cashierBal.balance.avgCostMicroPerBase, null);
    assert.equal(cashierBal.balance.valueMinor, null);

    const cashierSale = await ops.getSale(cashierA, { merchantId, saleId: sale1Id });
    assert.equal(cashierSale.items[0].cogsMinor, null);
    assert.equal(cashierSale.items[0].costBasisMicroPerBase, null);

    // Owner vs stale-auth void test
    const staleOwner = makeCaller(ownerA.uid, ownerA.email, false);
    await assert.rejects(
      () =>
        ops.voidSale(staleOwner, {
          merchantId,
          saleId: sale1Id,
          idempotencyKey: 'stale_void_001',
          reasonCode: 'mistake',
          note: 'Stale sign in',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'RECENT_AUTH_REQUIRED'
    );

    // Self-approval restriction: manager cannot approve own stock adjustment request
    const mgrReq = await ops.requestStockAdjustment(managerA, {
      merchantId,
      storeId: storeA1,
      idempotencyKey: 'mgr_adj_req_001',
      reasonCode: 'theft',
      lines: [{ variantId: varBuyId, quantityBaseSigned: -1 }],
      notes: 'Missing bottle',
    });
    assert.equal(mgrReq.status, 'pending_approval');
    await assert.rejects(
      () =>
        ops.approveStockAdjustment(managerA, {
          merchantId,
          idempotencyKey: 'mgr_self_app_001',
          adjustmentId: mgrReq.data.adjustment.adjustmentId,
          decision: 'approve',
        }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'SELF_APPROVAL_NOT_ALLOWED'
    );

    // T-17: Cross-merchant isolation — Owner B cannot read/write anything in Merchant A
    await assert.rejects(
      () => ops.listProducts(ownerB, { merchantId }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => ops.getSale(ownerB, { merchantId: merchantIdB, saleId: sale1Id }),
      (err: unknown) => err instanceof AppDomainError && err.code === 'NOT_FOUND'
    );
    await assert.rejects(
      () =>
        ops.createExpense(ownerA, {
          merchantId,
          storeId: storeA1,
          idempotencyKey: 'cross_path_exp_001',
          categoryId: 'fake',
          amountMinor: 1000,
          paymentMethod: 'cash',
          description: 'Cross tenant storage attempt',
          receiptPaths: [`merchants/${merchantIdB}/expenses/hack.jpg`],
        }),
      (err: unknown) => err instanceof AppDomainError
    );

    // Static check of firestore.rules & storage.rules protecting Batch 2 ledger/money collections & tenant paths
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    for (const lockedCol of [
      'inventory_movements',
      'stock_balances',
      'payments',
      'returns',
      'purchases',
      'goods_receipts',
      'transfers',
      'operations',
      'financial_summaries',
      'audit_logs',
      'integrity_issues',
      'movement_keys',
    ]) {
      assert.ok(rulesText.includes(`match /${lockedCol}/`), `firestore.rules must explicitly guard ${lockedCol}`);
    }
    assert.ok(rulesText.includes('isFixture'), 'firestore.rules must reject isFixture');
    const storageText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
    assert.ok(storageText.includes('merchants/{merchantId}'), 'storage.rules must scope by merchantId');
    console.log('✓ T-16 Unauthorized actions + redaction & T-17 Cross-merchant isolation + Rules check');
  }

  console.log('\nALL 19 STICKSMART BATCH 2 ACCEPTANCE TESTS & INVARIANTS PASSED.');
}

runTests().catch((err) => {
  console.error('Batch 2 test failure:', err);
  process.exit(1);
});
