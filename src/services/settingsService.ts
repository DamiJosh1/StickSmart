import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { Merchant, MerchantPreferences } from '../types';

export const settingsService = {
  async updateBusinessProfile(
    merchantId: string,
    profile: Pick<Merchant, 'name' | 'businessType' | 'location' | 'currency' | 'timezone'>
  ): Promise<Merchant> {
    await simulateDelay(200);
    if (!profile.name.trim()) {
      throw new Error('Business name is required.');
    }
    let updatedMerchant: Merchant | undefined;
    setStoreState((prev) => ({
      ...prev,
      merchants: prev.merchants.map((m) => {
        if (m.id !== merchantId) return m;
        updatedMerchant = {
          ...m,
          name: profile.name.trim(),
          businessType: profile.businessType.trim(),
          location: profile.location.trim(),
          currency: profile.currency.trim() || 'NGN',
          timezone: profile.timezone.trim() || 'Africa/Lagos',
        };
        return updatedMerchant;
      }),
    }));
    if (!updatedMerchant) throw new Error('Business profile not found.');
    return updatedMerchant;
  },

  async updatePreferences(
    merchantId: string,
    partialPrefs: Partial<MerchantPreferences>
  ): Promise<Merchant> {
    await simulateDelay(200);
    let updatedMerchant: Merchant | undefined;
    setStoreState((prev) => ({
      ...prev,
      merchants: prev.merchants.map((m) => {
        if (m.id !== merchantId) return m;
        updatedMerchant = {
          ...m,
          preferences: {
            ...m.preferences,
            ...partialPrefs,
          },
        };
        return updatedMerchant;
      }),
    }));
    if (!updatedMerchant) throw new Error('Business settings not found.');
    return updatedMerchant;
  },

  async updateAccountName(name: string, email: string): Promise<void> {
    await simulateDelay(200);
    if (!name.trim() || !email.trim()) {
      throw new Error('Name and email are required.');
    }
    const initials = name
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    setStoreState((prev) => ({
      ...prev,
      user: prev.user
        ? { ...prev.user, name: name.trim(), email: email.trim(), avatarInitials: initials || 'US' }
        : null,
    }));
  },

  async syncPendingTransactions(): Promise<{ syncedCount: number; failedCount: number }> {
    const state = getStoreState();
    setStoreState((prev) => ({ ...prev, connectionStatus: 'Syncing' }));
    await simulateDelay(600);

    if (state.simulateSyncFailure) {
      setStoreState((prev) => ({
        ...prev,
        connectionStatus: 'Online',
        sales: prev.sales.map((s) =>
          s.syncState === 'Pending sync'
            ? {
                ...s,
                syncState: 'Sync failed',
                syncError: 'Could not reach server during simulated sync check. Retry when ready.',
              }
            : s
        ),
        purchases: prev.purchases.map((p) =>
          p.syncState === 'Pending sync'
            ? {
                ...p,
                syncState: 'Sync failed',
                syncError: 'Could not reach server during simulated sync check. Retry when ready.',
              }
            : p
        ),
      }));
      const pendingSales = state.sales.filter((s) => s.syncState === 'Pending sync').length;
      const pendingPurchases = state.purchases.filter((p) => p.syncState === 'Pending sync').length;
      return { syncedCount: 0, failedCount: pendingSales + pendingPurchases };
    }

    const pendingSalesCount = state.sales.filter(
      (s) => s.syncState === 'Pending sync' || s.syncState === 'Sync failed'
    ).length;
    const pendingPurchasesCount = state.purchases.filter(
      (p) => p.syncState === 'Pending sync' || p.syncState === 'Sync failed'
    ).length;

    setStoreState((prev) => ({
      ...prev,
      connectionStatus: 'Online',
      sales: prev.sales.map((s) =>
        s.syncState !== 'Synced' ? { ...s, syncState: 'Synced', syncError: undefined } : s
      ),
      purchases: prev.purchases.map((p) =>
        p.syncState !== 'Synced' ? { ...p, syncState: 'Synced', syncError: undefined } : p
      ),
    }));

    return { syncedCount: pendingSalesCount + pendingPurchasesCount, failedCount: 0 };
  },
};
