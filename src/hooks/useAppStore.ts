import { useSyncExternalStore } from 'react';
import { getStoreState, subscribeStore } from '../services/dataStore';

export function useAppStore() {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreState, getStoreState);
  const activeMerchant =
    snapshot.merchants.find((m) => m.id === snapshot.activeMerchantId) ?? snapshot.merchants[0];
  return {
    ...snapshot,
    activeMerchant,
  };
}
