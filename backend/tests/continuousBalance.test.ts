import assert from 'node:assert/strict';
import {
  computeContinuousBalance,
  computePeriodMoneySummary,
} from '../../src/calculations/continuousBalance';
import type { Expense, MoneyEntry, Product, Purchase, Sale } from '../../src/types';

function makeProduct(): Product {
  return {
    id: 'prod_1',
    merchantId: 'm_1',
    name: 'Test Stock',
    category: 'General',
    baseUnit: 'piece',
    expectedQuantity: 5,
    lowStockThreshold: 2,
    currentCost: 10000,
    defaultSellingPrice: 20000,
    aliases: [],
    status: {
      quantityState: 'In stock',
      confidence: 'Verified',
      confidenceReason: 'Counted',
      lastVerifiedAt: '2026-12-31T08:00:00.000Z',
    },
    updatedAt: '2026-12-31T08:00:00.000Z',
  };
}

function runTests() {
  const nowDate = new Date('2026-12-31T10:00:00.000Z');
  const today = '2026-12-31';

  const baseMoneyEntries: MoneyEntry[] = [
    {
      id: 'me_open',
      merchantId: 'm_1',
      reference: 'CAP-001',
      type: 'opening_capital',
      amount: 100000,
      channel: 'Cash',
      reason: 'Opening capital',
      accountCredited: true,
      businessDate: today,
      recordStatus: 'Confirmed',
      recordedBy: 'Owner',
      recordedAt: '2026-12-31T08:00:00.000Z',
      idempotencyKey: 'k1',
      syncState: 'Synced',
    },
  ];

  // Owner bought 10 pcs at 10,000 each = 100,000 cost (will sell for 200,000)
  const initialPurchase: Purchase = {
    id: 'pur_init',
    merchantId: 'm_1',
    reference: 'PUR-001',
    supplierId: null,
    supplierName: 'Market',
    invoiceStatus: 'Fully received',
    purchaseDate: today,
    businessDate: today,
    items: [
      {
        id: 'pi_1',
        productId: 'prod_1',
        productName: 'Test Stock',
        orderedQuantity: 10,
        receivedQuantity: 10,
        damagedQuantity: 0,
        unit: 'piece',
        baseUnitReceivedQuantity: 10,
        costPerUnit: 10000,
        outcome: 'Fully received',
      },
    ],
    status: 'Received',
    recordStatus: 'Confirmed',
    totalCost: 100000,
    paidFrom: 'Cash',
    fundingSource: 'goods_capital',
    recordedBy: 'Owner',
    recordedAt: '2026-12-31T08:10:00.000Z',
    idempotencyKey: 'k_pur_1',
    syncState: 'Synced',
  };

  // Owner sells HALF (5 pcs * 20,000 = 100,000 revenue; cost = 50,000; gross profit = 50,000)
  const halfSale: Sale = {
    id: 'sale_1',
    merchantId: 'm_1',
    reference: 'SAL-001',
    businessDate: today,
    paymentMethod: 'Cash',
    paidAmount: 100000,
    totalAmount: 100000,
    hasMissingPrices: false,
    items: [
      {
        id: 'si_1',
        productId: 'prod_1',
        productName: 'Test Stock',
        quantity: 5,
        unit: 'piece',
        baseUnitQuantity: 5,
        unitPrice: 20000,
        lineTotal: 100000,
        unitCostSnapshot: 10000,
      },
    ],
    recordStatus: 'Confirmed',
    recordedBy: 'Owner',
    recordedAt: '2026-12-31T09:00:00.000Z',
    entryType: 'Live',
    idempotencyKey: 'k_sale_1',
    syncState: 'Synced',
  };

  // Expense of 20,000 explicitly taken from goods_capital (NOT profit)
  const capitalExpense: Expense = {
    id: 'exp_1',
    merchantId: 'm_1',
    reference: 'EXP-001',
    category: 'Fuel',
    description: 'Urgent expense from capital',
    amount: 20000,
    paymentMethod: 'Cash',
    fundingSource: 'goods_capital',
    businessDate: today,
    recordStatus: 'Confirmed',
    recordedBy: 'Owner',
    recordedAt: '2026-12-31T09:30:00.000Z',
    entryType: 'Live',
    idempotencyKey: 'k_exp_1',
    syncState: 'Synced',
  };

  const snap1 = computeContinuousBalance({
    products: [makeProduct()],
    sales: [halfSale],
    purchases: [initialPurchase],
    expenses: [capitalExpense],
    moneyEntries: baseMoneyEntries,
    nowDate,
  });

  // Sales split: 100k = 50k capital back + 50k profit
  assert.equal(snap1.netSalesRevenueKobo, 10000000, 'Net sales revenue should be 100,000');
  assert.equal(snap1.knownCogsKobo, 5000000, 'Capital recovered from half sale should be 50,000');
  assert.equal(snap1.grossProfitKobo, 5000000, 'Gross profit from half sale should be 50,000');

  // Cash: +100k opening - 100k stock + 100k sale - 20k expense = 80k
  assert.equal(snap1.availableCash.totalKobo, 8000000, 'Cash should drop to 80,000');

  // Capital: 100k opening - 20k expense from goods_capital = 80k
  assert.equal(snap1.capitalOutFromExpensesKobo, 2000000, 'Expenses from capital should be 20,000');
  assert.equal(snap1.remainingCapitalKobo, 8000000, 'Capital Remaining must deduct to 80,000');

  // Profit bucket left stays 50,000 because expense came from capital, while net accounting profit is 30,000
  assert.equal(snap1.profitRetainedKobo, 5000000, 'Profit bucket should stay 50,000');
  assert.equal(snap1.totalProfitKobo, 3000000, 'Net operating profit should be 30,000');

  // Now add: personal withdrawal from goods_capital (15k) + new goods paid by owner_capital (30k)
  // + uncredited capital addition (10k) + owner pocket expense (5k)
  const extraWithdrawal: MoneyEntry = {
    id: 'me_wd',
    merchantId: 'm_1',
    reference: 'WD-001',
    type: 'personal_withdrawal',
    amount: 15000,
    channel: 'Cash',
    reason: 'Family urgent need',
    fundingSource: 'goods_capital',
    businessDate: today,
    recordStatus: 'Confirmed',
    recordedBy: 'Owner',
    recordedAt: '2026-12-31T09:40:00.000Z',
    idempotencyKey: 'k_wd_1',
    syncState: 'Synced',
  };

  const ownerRestock: Purchase = {
    ...initialPurchase,
    id: 'pur_owner',
    reference: 'PUR-002',
    totalCost: 30000,
    fundingSource: 'owner_capital',
    items: [{ ...initialPurchase.items[0], orderedQuantity: 3, receivedQuantity: 3, baseUnitReceivedQuantity: 3 }],
  };

  const uncreditedCap: MoneyEntry = {
    ...baseMoneyEntries[0],
    id: 'me_uncred',
    type: 'capital_added',
    amount: 10000,
    accountCredited: false,
  };

  const ownerPocketExp: Expense = {
    ...capitalExpense,
    id: 'exp_owner',
    amount: 5000,
    fundingSource: 'owner_capital',
  };

  const snap2 = computeContinuousBalance({
    products: [makeProduct()],
    sales: [halfSale],
    purchases: [initialPurchase, ownerRestock],
    expenses: [capitalExpense, ownerPocketExp],
    moneyEntries: [...baseMoneyEntries, extraWithdrawal, uncreditedCap],
    nowDate,
  });

  // Capital In: 100k opening + 10k uncredited + 30k owner restock = 140k
  // Capital Out: 20k capital expense + 15k capital withdrawal = 35k
  // Remaining Capital: 105k
  assert.equal(snap2.totalCapitalInKobo, 14000000, 'Total capital in should be 140,000');
  assert.equal(snap2.totalCapitalOutKobo, 3500000, 'Total capital out should be 35,000');
  assert.equal(snap2.remainingCapitalKobo, 10500000, 'Remaining capital should be 105,000');

  // Cash: 80k - 15k withdrawal = 65k (uncredited 10k, owner restock 30k, owner pocket exp 5k do NOT alter shop cash)
  assert.equal(snap2.availableCash.totalKobo, 6500000, 'Available cash must stay 65,000');

  // Profit bucket still 50k (neither goods_capital withdrawal nor owner pocket expense eats profit bucket)
  assert.equal(snap2.profitRetainedKobo, 5000000, 'Profit bucket should remain 50,000');
  // Net business profit: 50k gross - 20k exp - 5k exp = 25k
  assert.equal(snap2.totalProfitKobo, 2500000, 'Net operating profit should be 25,000');

  // Period summary net cash flow must match availableCash (65,000) with zero double-counting!
  const daily = computePeriodMoneySummary(
    {
      products: [makeProduct()],
      sales: [halfSale],
      purchases: [initialPurchase, ownerRestock],
      expenses: [capitalExpense, ownerPocketExp],
      moneyEntries: [...baseMoneyEntries, extraWithdrawal, uncreditedCap],
      nowDate,
    },
    'daily'
  );
  assert.equal(daily.netCashFlowKobo, 6500000, 'Period net cash flow must equal 65,000 with zero double-counting');
  assert.equal(daily.capitalAddedKobo, 14000000, 'Period capital added should include owner restock');
  assert.equal(daily.capitalWithdrawnKobo, 3500000, 'Period capital out should include goods_capital expense & withdrawal');

  console.log('PASS: continuousBalance tests passed (capital add/deduct, sales split, zero double-counting).');
}

runTests();
