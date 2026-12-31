import type {
  EntryType,
  Expense,
  ExpenseCategory,
  PaymentMethod,
  PurchaseFundingSource,
} from '../types';
import { toBusinessDate } from '../utils/money';
import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs } from './workspaceFirestoreService';

const STOCK_PURCHASE_KEYWORDS = [
  'buying stock',
  'buy stock',
  'stock purchase',
  'inventory restock',
  'goods to resell',
  'supplier restock',
  'wholesale stock',
];

export function isStockPurchaseDescription(description: string): boolean {
  const lower = description.toLowerCase();
  return STOCK_PURCHASE_KEYWORDS.some((kw) => lower.includes(kw));
}

export interface CreateExpenseInput {
  merchantId: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
  businessDate?: string;
  entryType?: EntryType;
  fundingSource?: PurchaseFundingSource;
  counterparty?: string;
  receiptAttachmentName?: string;
  receiptPreviewUrl?: string;
  isMonthlyRentAllocation?: boolean;
  idempotencyKey?: string;
}

export const expenseService = {
  async listExpenses(merchantId: string): Promise<Expense[]> {
    await simulateDelay(100);
    return getStoreState().expenses.filter((e) => e.merchantId === merchantId);
  },

  findRecentDuplicate(
    merchantId: string,
    category: ExpenseCategory,
    amount: number,
    windowMs = 120_000
  ): Expense | null {
    const cutoff = Date.now() - windowMs;
    return (
      getStoreState().expenses.find(
        (e) =>
          e.merchantId === merchantId &&
          e.recordStatus !== 'Reversed' &&
          e.recordStatus !== 'Cancelled' &&
          e.category === category &&
          Math.abs(e.amount - amount) < 0.01 &&
          new Date(e.recordedAt).getTime() >= cutoff
      ) ?? null
    );
  },

  async createExpense(input: CreateExpenseInput): Promise<Expense> {
    await simulateDelay(140);
    const state = getStoreState();
    billingService.assertWritable(input.merchantId, 'record an operating expense');
    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';

    if (isStockPurchaseDescription(input.description)) {
      throw new Error(
        'Buying stock for resale belongs in Purchases (Receive stock), not Operating Expenses. Use Receive stock so inventory quantities and cost of goods stay accurate.'
      );
    }
    if (!input.description.trim()) {
      throw new Error('Please enter a clear expense description.');
    }
    if (input.amount <= 0 || Number.isNaN(input.amount)) {
      throw new Error('Expense amount must be greater than zero.');
    }

    const key = input.idempotencyKey || `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = state.expenses.find((e) => e.idempotencyKey === key);
    if (existing) return existing;

    const now = new Date().toISOString();
    const bDate = input.businessDate || toBusinessDate(now, tz);
    const isOffline = state.connectionStatus === 'Offline';
    const isClosedDay = state.closeouts.some(
      (c) => c.merchantId === input.merchantId && c.businessDate === bDate && c.status === 'Closed'
    );

    const newExpense: Expense = {
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      merchantId: input.merchantId,
      reference: `EXP-${new Date().getFullYear()}-${String(22 + state.expenses.length).padStart(3, '0')}`,
      category: input.category,
      description: input.description.trim(),
      amount: Math.round(input.amount * 100) / 100,
      paymentMethod: input.paymentMethod,
      businessDate: bDate,
      recordedAt: now,
      entryType: input.entryType ?? (bDate === toBusinessDate(now, tz) ? 'Live' : 'Late entry'),
      recordedBy: state.user?.name ?? 'Merchant',
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      syncState: isOffline ? 'Pending sync' : 'Synced',
      idempotencyKey: key,
      ...(input.fundingSource ? { fundingSource: input.fundingSource } : {}),
      ...(input.counterparty?.trim() ? { counterparty: input.counterparty.trim() } : {}),
      receiptAttachmentName: input.receiptAttachmentName,
      receiptPreviewUrl: input.receiptPreviewUrl,
      isMonthlyRentAllocation: input.isMonthlyRentAllocation,
      amendedAfterClose: isClosedDay || undefined,
    };

    const prevExpenses = getStoreState().expenses;
    const prevKeys = getStoreState().processedIdempotencyKeys;
    setStoreState((prev) => ({
      ...prev,
      expenses: [newExpense, ...prev.expenses],
      processedIdempotencyKeys: isOffline
        ? prev.processedIdempotencyKeys
        : [...prev.processedIdempotencyKeys, key],
    }));

    try {
      await persistWorkspaceDoc(
        input.merchantId,
        'app_expenses',
        newExpense.id,
        newExpense as unknown as Record<string, unknown>
      );
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        expenses: prevExpenses,
        processedIdempotencyKeys: prevKeys,
      }));
      throw error;
    }

    return newExpense;
  },

  async reverseAndReplaceExpense(
    expenseId: string,
    replacement: {
      category: ExpenseCategory;
      description: string;
      amount: number;
      paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
      fundingSource?: PurchaseFundingSource;
      counterparty?: string;
      reason: string;
    }
  ): Promise<Expense> {
    await simulateDelay(140);
    const state = getStoreState();
    const orig = state.expenses.find((e) => e.id === expenseId);
    if (!orig) throw new Error('Expense record not found.');
    billingService.assertWritable(orig.merchantId, 'reverse an expense');
    if (orig.recordStatus === 'Reversed') {
      throw new Error('This expense has already been reversed.');
    }
    if (isStockPurchaseDescription(replacement.description)) {
      throw new Error('Stock purchases belong in Receive stock, not Operating Expenses.');
    }

    const now = new Date().toISOString();
    const recordedBy = state.user?.name ?? 'Merchant';
    const isClosedDay = state.closeouts.some(
      (c) => c.merchantId === orig.merchantId && c.businessDate === orig.businessDate && c.status === 'Closed'
    );

    const reversalRow: Expense = {
      id: `exp_rev_${Date.now()}`,
      merchantId: orig.merchantId,
      reference: `${orig.reference}-REV`,
      category: orig.category,
      description: `Reversal of ${orig.reference}: ${replacement.reason || 'Corrected entry'}`,
      amount: -orig.amount,
      paymentMethod: orig.paymentMethod,
      businessDate: orig.businessDate,
      recordedAt: now,
      entryType: 'Late entry',
      recordedBy,
      recordStatus: 'Confirmed',
      syncState: state.connectionStatus === 'Offline' ? 'Pending sync' : 'Synced',
      idempotencyKey: `rev_${orig.id}_${Date.now()}`,
      reversalOf: orig.id,
      amendedAfterClose: isClosedDay || undefined,
    };

    const replacementRow: Expense = {
      id: `exp_${Date.now() + 1}`,
      merchantId: orig.merchantId,
      reference: `EXP-${new Date().getFullYear()}-${String(23 + state.expenses.length).padStart(3, '0')}`,
      category: replacement.category,
      description: replacement.description.trim(),
      amount: Math.round(replacement.amount * 100) / 100,
      paymentMethod: replacement.paymentMethod,
      businessDate: orig.businessDate,
      recordedAt: now,
      entryType: orig.entryType,
      recordedBy,
      recordStatus: state.connectionStatus === 'Offline' ? 'Pending sync' : 'Confirmed',
      syncState: state.connectionStatus === 'Offline' ? 'Pending sync' : 'Synced',
      idempotencyKey: `edit_${orig.id}_${Date.now()}`,
      ...(replacement.fundingSource
        ? { fundingSource: replacement.fundingSource }
        : orig.fundingSource
        ? { fundingSource: orig.fundingSource }
        : {}),
      ...(replacement.counterparty?.trim()
        ? { counterparty: replacement.counterparty.trim() }
        : orig.counterparty
        ? { counterparty: orig.counterparty }
        : {}),
      editedFromId: orig.id,
      amendedAfterClose: isClosedDay || undefined,
    };

    const reversedOrig: Expense = { ...orig, recordStatus: 'Reversed' };
    const prevExpenses = getStoreState().expenses;
    setStoreState((prev) => ({
      ...prev,
      expenses: [
        replacementRow,
        reversalRow,
        ...prev.expenses.map((e) => (e.id === orig.id ? reversedOrig : e)),
      ],
    }));

    try {
      await persistWorkspaceDocs(orig.merchantId, [
        {
          collectionName: 'app_expenses',
          docId: reversedOrig.id,
          data: reversedOrig as unknown as Record<string, unknown>,
        },
        {
          collectionName: 'app_expenses',
          docId: reversalRow.id,
          data: reversalRow as unknown as Record<string, unknown>,
        },
        {
          collectionName: 'app_expenses',
          docId: replacementRow.id,
          data: replacementRow as unknown as Record<string, unknown>,
        },
      ]);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        expenses: prevExpenses,
      }));
      throw error;
    }

    return replacementRow;
  },
};
