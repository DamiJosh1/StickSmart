import type {
  MoneyChannel,
  MoneyEntry,
  MoneyEntryType,
  PurchaseFundingSource,
} from '../types';
import { toBusinessDate } from '../utils/money';
import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs } from './workspaceFirestoreService';

export interface CreateMoneyEntryInput {
  merchantId: string;
  type: MoneyEntryType;
  amount: number;
  channel: MoneyChannel;
  reason: string;
  counterparty?: string;
  fundingSource?: PurchaseFundingSource;
  accountCredited?: boolean;
  note?: string;
  businessDate?: string;
  idempotencyKey?: string;
}

const REFERENCE_PREFIX: Record<MoneyEntryType, string> = {
  opening_capital: 'CAP0',
  capital_added: 'CAP+',
  profit_added: 'PRF+',
  capital_withdrawn: 'CAP-',
  personal_withdrawal: 'WDR',
  reinvested_allocation: 'RINV',
};

export const MONEY_ENTRY_LABELS: Record<MoneyEntryType, string> = {
  opening_capital: 'Starting capital',
  capital_added: 'Capital added',
  profit_added: 'Extra money / Gift (Profit)',
  capital_withdrawn: 'Capital withdrawn',
  personal_withdrawal: 'Personal withdrawal',
  reinvested_allocation: 'Reinvested in business',
};

export const moneyService = {
  async listEntries(merchantId: string): Promise<MoneyEntry[]> {
    await simulateDelay(60);
    return getStoreState().moneyEntries.filter((e) => e.merchantId === merchantId);
  },

  async createEntry(input: CreateMoneyEntryInput): Promise<MoneyEntry> {
    await simulateDelay(100);
    const state = getStoreState();
    billingService.assertWritable(input.merchantId, 'record a money management entry');

    const merchant = state.merchants.find((m) => m.id === input.merchantId);
    const tz = merchant?.timezone || 'Africa/Lagos';

    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Amount must be greater than zero.');
    }
    if (!input.reason.trim()) {
      throw new Error('Please enter a clear reason or note.');
    }

    const key =
      input.idempotencyKey || `mny_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = state.moneyEntries.find((e) => e.idempotencyKey === key);
    if (existing) return existing;

    const now = new Date().toISOString();
    const bDate = input.businessDate || toBusinessDate(now, tz);
    const isOffline = state.connectionStatus === 'Offline';
    const countForMerchant = state.moneyEntries.filter(
      (e) => e.merchantId === input.merchantId
    ).length;

    const newEntry: MoneyEntry = {
      id: `mny_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      merchantId: input.merchantId,
      reference: `${REFERENCE_PREFIX[input.type]}-${new Date().getFullYear()}-${String(
        countForMerchant + 1
      ).padStart(3, '0')}`,
      type: input.type,
      amount: Math.round(input.amount * 100) / 100,
      channel: input.channel,
      reason: input.reason.trim(),
      ...(input.counterparty?.trim() ? { counterparty: input.counterparty.trim() } : {}),
      ...(input.fundingSource ? { fundingSource: input.fundingSource } : {}),
      ...(input.accountCredited !== undefined ? { accountCredited: input.accountCredited } : {}),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      businessDate: bDate,
      recordedAt: now,
      recordedBy: state.user?.name ?? 'Merchant',
      recordStatus: isOffline ? 'Pending sync' : 'Confirmed',
      syncState: isOffline ? 'Pending sync' : 'Synced',
      idempotencyKey: key,
    };

    const prevEntries = getStoreState().moneyEntries;
    setStoreState((prev) => ({
      ...prev,
      moneyEntries: [newEntry, ...prev.moneyEntries],
    }));

    try {
      await persistWorkspaceDoc(
        input.merchantId,
        'app_money_entries',
        newEntry.id,
        newEntry as unknown as Record<string, unknown>
      );
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        moneyEntries: prevEntries,
      }));
      throw error;
    }

    return newEntry;
  },

  async reverseEntry(entryId: string, reason = 'Reversed by owner'): Promise<void> {
    await simulateDelay(100);
    const state = getStoreState();
    const orig = state.moneyEntries.find((e) => e.id === entryId);
    if (!orig) throw new Error('Money entry not found.');
    billingService.assertWritable(orig.merchantId, 'reverse a money management entry');
    if (orig.recordStatus === 'Reversed') {
      throw new Error('This entry has already been reversed.');
    }

    const now = new Date().toISOString();
    const reversedOrig: MoneyEntry = {
      ...orig,
      recordStatus: 'Reversed',
      note: orig.note ? `${orig.note} | Reversed: ${reason}` : `Reversed: ${reason}`,
    };

    const reversalRow: MoneyEntry = {
      id: `mny_rev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      merchantId: orig.merchantId,
      reference: `${orig.reference}-REV`,
      type: orig.type,
      amount: -orig.amount,
      channel: orig.channel,
      reason: `Reversal of ${orig.reference}: ${reason}`,
      ...(orig.counterparty ? { counterparty: orig.counterparty } : {}),
      ...(orig.fundingSource ? { fundingSource: orig.fundingSource } : {}),
      businessDate: orig.businessDate,
      recordedAt: now,
      recordedBy: state.user?.name ?? 'Merchant',
      recordStatus: 'Confirmed',
      syncState: state.connectionStatus === 'Offline' ? 'Pending sync' : 'Synced',
      idempotencyKey: `rev_${orig.id}_${Date.now()}`,
      reversalOf: orig.id,
    };

    const prevEntries = getStoreState().moneyEntries;
    setStoreState((prev) => ({
      ...prev,
      moneyEntries: [
        reversalRow,
        ...prev.moneyEntries.map((e) => (e.id === orig.id ? reversedOrig : e)),
      ],
    }));

    try {
      await persistWorkspaceDocs(orig.merchantId, [
        {
          collectionName: 'app_money_entries',
          docId: reversedOrig.id,
          data: reversedOrig as unknown as Record<string, unknown>,
        },
        {
          collectionName: 'app_money_entries',
          docId: reversalRow.id,
          data: reversalRow as unknown as Record<string, unknown>,
        },
      ]);
    } catch (error) {
      setStoreState((prev) => ({
        ...prev,
        moneyEntries: prevEntries,
      }));
      throw error;
    }
  },
};
