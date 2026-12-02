import assert from 'node:assert/strict';
import {
  calculateDailyBusiness,
  resolveBusinessDateRange,
} from './dailyBusinessCalculator';
import type { Merchant, Purchase, Sale, StockLossRecord } from '../types';

const TEST_MERCHANT: Merchant = {
  id: 'mer_test',
  name: 'Test Shop',
  businessType: 'Provisions',
  location: 'Lagos',
  country: 'Nigeria',
  currency: 'NGN',
  timezone: 'Africa/Lagos',
  operatingMode: 'Growing business',
  onboardingCompleted: true,
  preferences: {
    lowStockDefaultThreshold: 5,
    preferredUnits: ['pieces', 'bottles', 'kg'],
    allowNegativeStock: false,
    defaultPaymentMethods: ['Cash', 'Transfer', 'POS', 'Credit / unpaid'],
    requireUnitPricesOnSales: false,
    weekStartsOn: 'Monday',
    stockLossReducesOperatingResult: false,
    notifications: {
      lowStockAlerts: true,
      verificationDueReminders: true,
      syncIssueAlerts: true,
    },
  },
};

const FIXED_DATE = new Date('2026-11-30T14:00:00+01:00');
const TODAY = '2026-11-30';

// Scenario A: Profitable day (120k sales, 75k COGS, 8k expenses -> 45k GP, 37k Operating Result)
{
  const sales: Sale[] = [
    {
      id: 's_a',
      merchantId: 'mer_test',
      reference: 'SAL-A',
      items: [
        {
          id: 'si_a',
          productId: 'p1',
          productName: 'Rice Bag',
          quantity: 10,
          unit: 'bags',
          baseUnitQuantity: 10,
          unitPrice: 12000,
          unitCostSnapshot: 7500,
          lineTotal: 120000,
        },
      ],
      paymentMethod: 'Cash',
      totalAmount: 120000,
      hasMissingPrices: false,
      recordedBy: 'Owner',
      recordedAt: '2026-11-30T10:00:00+01:00',
      businessDate: TODAY,
      syncState: 'Synced',
      recordStatus: 'Confirmed',
    },
  ];
  const res = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales,
    purchases: [],
    expenses: [
      {
        id: 'exp_a',
        merchantId: 'mer_test',
        reference: 'EXP-A',
        category: 'Fuel',
        description: 'Generator fuel',
        amount: 8000,
        paymentMethod: 'Cash',
        businessDate: TODAY,
        recordedAt: '2026-11-30T11:00:00+01:00',
        entryType: 'Live',
        recordedBy: 'Owner',
        recordStatus: 'Confirmed',
        syncState: 'Synced',
        idempotencyKey: 'k_a',
      },
    ],
    nowDate: FIXED_DATE,
    closedToday: true,
  });

  assert.equal(res.netSalesRevenueKobo, 12000000);
  assert.equal(res.cogsKobo, 7500000);
  assert.equal(res.grossProfitKobo, 4500000);
  assert.equal(res.recordedExpensesKobo, 800000);
  assert.equal(res.estimatedOperatingResultKobo, 3700000);
  assert.equal(res.completeness.level, 'Complete');
}

// Scenario B: Loss day (30k sales, 25k COGS, 8k expenses -> GP 5k, Operating Result -3k)
{
  const res = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales: [
      {
        id: 's_b',
        merchantId: 'mer_test',
        reference: 'SAL-B',
        items: [
          {
            id: 'si_b',
            productId: 'p1',
            productName: 'Oil',
            quantity: 5,
            unit: 'bottles',
            baseUnitQuantity: 5,
            unitPrice: 6000,
            unitCostSnapshot: 5000,
            lineTotal: 30000,
          },
        ],
        paymentMethod: 'Transfer',
        totalAmount: 30000,
        hasMissingPrices: false,
        recordedBy: 'Owner',
        recordedAt: '2026-11-30T10:00:00+01:00',
        businessDate: TODAY,
        syncState: 'Synced',
        recordStatus: 'Confirmed',
      },
    ],
    purchases: [],
    expenses: [
      {
        id: 'exp_b',
        merchantId: 'mer_test',
        reference: 'EXP-B',
        category: 'Transportation',
        description: 'Dispatch delivery',
        amount: 8000,
        paymentMethod: 'Cash',
        businessDate: TODAY,
        recordedAt: '2026-11-30T12:00:00+01:00',
        entryType: 'Live',
        recordedBy: 'Owner',
        recordStatus: 'Confirmed',
        syncState: 'Synced',
        idempotencyKey: 'k_b',
      },
    ],
    nowDate: FIXED_DATE,
  });

  assert.equal(res.grossProfitKobo, 500000);
  assert.equal(res.estimatedOperatingResultKobo, -300000);
  assert.ok(res.lossExplanation && res.lossExplanation.includes('exceeded gross profit'));
}

// Scenario C: Credit sale & partial collection + later repayment (10k sold, 4k paid, 6k credit; 3k repaid 3 days later -> revenue stays 0 on repayment day)
{
  const saleDay = '2026-11-27';
  const repayDay = '2026-11-30';
  const creditSale: Sale = {
    id: 's_c',
    merchantId: 'mer_test',
    reference: 'SAL-C',
    items: [
      {
        id: 'si_c',
        productId: 'p2',
        productName: 'Semo',
        quantity: 5,
        unit: 'packs',
        baseUnitQuantity: 5,
        unitPrice: 2000,
        unitCostSnapshot: 1500,
        lineTotal: 10000,
      },
    ],
    paymentMethod: 'Credit / unpaid',
    totalAmount: 10000,
    paidAmount: 4000,
    customerLabel: 'Mrs. Ade',
    hasMissingPrices: false,
    recordedBy: 'Owner',
    recordedAt: '2026-11-27T11:00:00+01:00',
    businessDate: saleDay,
    syncState: 'Synced',
    recordStatus: 'Confirmed',
  };

  const day1 = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'custom', customStartDate: saleDay, customEndDate: saleDay },
    sales: [creditSale],
    purchases: [],
    payments: [],
    nowDate: FIXED_DATE,
  });
  assert.equal(day1.netSalesRevenueKobo, 1000000);
  assert.equal(day1.moneyCollectedKobo, 400000);
  assert.equal(day1.outstandingCreditKobo, 600000);

  const day4 = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales: [creditSale],
    purchases: [],
    payments: [
      {
        id: 'pay_c',
        merchantId: 'mer_test',
        saleId: 's_c',
        saleReference: 'SAL-C',
        customerLabel: 'Mrs. Ade',
        amount: 3000,
        method: 'Transfer',
        businessDate: repayDay,
        receivedAt: '2026-11-30T09:00:00+01:00',
        recordedBy: 'Owner',
        idempotencyKey: 'pay_k1',
        syncState: 'Synced',
      },
    ],
    nowDate: FIXED_DATE,
  });
  assert.equal(day4.netSalesRevenueKobo, 0);
  assert.equal(day4.moneyCollectedKobo, 300000);
  assert.equal(day4.repaymentsOnEarlierSalesKobo, 300000);
  assert.equal(day4.outstandingCreditKobo, 300000);
}

// Scenario D: Missing cost (10k sold, product cost null -> COGS, GP, Operating Result are Incomplete / null, NEVER 0)
{
  const res = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales: [
      {
        id: 's_d',
        merchantId: 'mer_test',
        reference: 'SAL-D',
        items: [
          {
            id: 'si_d',
            productId: 'p_unknown_cost',
            productName: 'Mamador Oil',
            quantity: 2,
            unit: 'bottles',
            baseUnitQuantity: 2,
            unitPrice: 5000,
            unitCostSnapshot: null,
            lineTotal: 10000,
          },
        ],
        paymentMethod: 'Cash',
        totalAmount: 10000,
        hasMissingPrices: false,
        recordedBy: 'Owner',
        recordedAt: '2026-11-30T10:00:00+01:00',
        businessDate: TODAY,
        syncState: 'Synced',
        recordStatus: 'Confirmed',
      },
    ],
    purchases: [],
    nowDate: FIXED_DATE,
  });

  assert.equal(res.netSalesRevenueKobo, 1000000);
  assert.equal(res.cogsKobo, null);
  assert.equal(res.grossProfitKobo, null);
  assert.equal(res.estimatedOperatingResultKobo, null);
  assert.equal(res.missingCostLineCount, 1);
  assert.equal(res.completeness.level, 'Incomplete');
}

// Scenario E: Stock purchase without sales (20k stock bought, 0 sold -> Goods bought 20k, Expenses 0, Revenue 0)
{
  const purchases: Purchase[] = [
    {
      id: 'pur_e',
      merchantId: 'mer_test',
      reference: 'RCV-E',
      purchaseDate: '2026-11-30T09:00:00+01:00',
      businessDate: TODAY,
      items: [
        {
          id: 'pi_e',
          productId: 'p1',
          productName: 'Indomie',
          orderedQuantity: 2,
          receivedQuantity: 2,
          unit: 'cartons',
          baseUnitReceivedQuantity: 80,
          costPerUnit: 10000,
        },
      ],
      status: 'Received',
      totalCost: 20000,
      recordedBy: 'Owner',
      recordedAt: '2026-11-30T09:00:00+01:00',
      syncState: 'Synced',
    },
  ];
  const res = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales: [],
    purchases,
    nowDate: FIXED_DATE,
  });

  assert.equal(res.goodsBoughtConfirmedKobo, 2000000);
  assert.equal(res.recordedExpensesKobo, 0);
  assert.equal(res.netSalesRevenueKobo, 0);
  assert.equal(res.isZeroSalesWithRecords, true);
}

// Edge Case Tests (Page 46):
// 1. Refund reduces net sales revenue & cash collected; stock loss tracked separately from operating expenses
// 2. Pending sync sale excluded from totals and listed in excludedRecords
// 3. Unit mixing (5 bottles + 3 kg stay strictly separate)
// 4. Timezone boundary: 23:30 UTC on 2026-11-29 is 00:30 Africa/Lagos on 2026-11-30!
{
  const stockLosses: StockLossRecord[] = [
    {
      id: 'loss_1',
      merchantId: 'mer_test',
      reference: 'LOS-1',
      productId: 'p5',
      productName: 'Beverage',
      quantity: 2,
      unit: 'bottles',
      baseUnitQuantity: 2,
      unitCostSnapshot: 300,
      totalCost: 600,
      reason: 'Damaged',
      businessDate: TODAY,
      recordedAt: '2026-11-30T11:00:00+01:00',
      entryType: 'Live',
      recordedBy: 'Owner',
      recordStatus: 'Confirmed',
      syncState: 'Synced',
      idempotencyKey: 'loss_k1',
    },
  ];

  const res = calculateDailyBusiness({
    merchant: TEST_MERCHANT,
    range: { preset: 'today' },
    sales: [
      {
        id: 's_unit_1',
        merchantId: 'mer_test',
        reference: 'SAL-U1',
        items: [
          {
            id: 'u1',
            productId: 'p_drink',
            productName: 'Drink',
            quantity: 5,
            unit: 'bottles',
            baseUnitQuantity: 5,
            unitPrice: 500,
            unitCostSnapshot: 350,
            lineTotal: 2500,
          },
          {
            id: 'u2',
            productId: 'p_rice',
            productName: 'Rice',
            quantity: 3,
            unit: 'kg',
            baseUnitQuantity: 3,
            unitPrice: 2000,
            unitCostSnapshot: 1600,
            lineTotal: 6000,
          },
        ],
        paymentMethod: 'Cash',
        totalAmount: 8500,
        hasMissingPrices: false,
        recordedBy: 'Owner',
        recordedAt: '2026-11-29T23:30:00Z', // 00:30 WAT on 2026-11-30!
        syncState: 'Synced',
        recordStatus: 'Confirmed',
      },
      {
        id: 's_pending',
        merchantId: 'mer_test',
        reference: 'SAL-PEND',
        items: [
          {
            id: 'up',
            productId: 'p_drink',
            productName: 'Drink',
            quantity: 1,
            unit: 'bottles',
            baseUnitQuantity: 1,
            unitPrice: 500,
            unitCostSnapshot: 350,
            lineTotal: 500,
          },
        ],
        paymentMethod: 'Cash',
        totalAmount: 500,
        hasMissingPrices: false,
        recordedBy: 'Staff',
        recordedAt: '2026-11-30T10:00:00+01:00',
        businessDate: TODAY,
        syncState: 'Pending sync',
        recordStatus: 'Pending sync',
      },
    ],
    purchases: [],
    refunds: [
      {
        id: 'ref_1',
        merchantId: 'mer_test',
        reference: 'RET-1',
        saleId: 's_unit_1',
        saleReference: 'SAL-U1',
        productId: 'p_drink',
        productName: 'Drink',
        quantity: 1,
        unit: 'bottles',
        baseUnitQuantity: 1,
        refundAmount: 500,
        outcome: 'Cash refund',
        stockCondition: 'Resalable',
        stockReturnConfirmed: true,
        refundConfirmed: true,
        unitCostSnapshot: 350,
        reason: 'Customer changed mind',
        businessDate: TODAY,
        recordedAt: '2026-11-30T12:00:00+01:00',
        recordedBy: 'Owner',
        recordStatus: 'Confirmed',
        syncState: 'Synced',
        idempotencyKey: 'ref_k1',
      },
    ],
    stockLosses,
    nowDate: FIXED_DATE,
  });

  // 8500 - 500 refund = 8000 Naira (800,000 kobo); Pending sale excluded!
  assert.equal(res.netSalesRevenueKobo, 800000);
  assert.equal(res.moneyCollectedKobo, 800000);
  assert.equal(res.excludedRecords.length, 1);
  assert.equal(res.excludedRecords[0].id, 's_pending');
  assert.equal(res.goodsSoldLines.length, 2);
  assert.equal(res.stockLossesKobo, 60000);
  assert.equal(res.recordedExpensesKobo, 0);

  const weekMon = resolveBusinessDateRange('this_week', 'Africa/Lagos', 'Monday', undefined, undefined, FIXED_DATE);
  assert.equal(weekMon.startDate, '2026-11-30'); // 2026-11-30 is Monday
}

console.log('All dailyBusinessCalculator tests passed (Scenarios A-E + Edge Cases).');
