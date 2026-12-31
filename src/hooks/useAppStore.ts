import { useSyncExternalStore } from 'react';
import {
  computeUsageSnapshot,
  getEvaluatedEntitlementForState,
  resolveEffectiveSubscription,
} from '../services/billingService';
import { getStoreState, subscribeStore } from '../services/dataStore';
import {
  hasEffectivePermission,
  isBootstrapSuperAdminEmail,
  type PermissionKey,
} from '../shared';

export function useAppStore() {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreState, getStoreState);
  const activeMerchant =
    snapshot.merchants.find((m) => m.id === snapshot.activeMerchantId) ?? snapshot.merchants[0];
  const merchantStores = activeMerchant
    ? snapshot.stores.filter((s) => s.merchantId === activeMerchant.id)
    : [];
  const activeStore =
    merchantStores.find((s) => s.storeId === snapshot.activeStoreId) ??
    merchantStores.find((s) => s.status === 'active') ??
    merchantStores[0];
  const activeMembership = activeMerchant
    ? snapshot.memberships.find(
        (m) => m.merchantId === activeMerchant.id && m.uid === snapshot.user?.id
      )
    : undefined;

  const effectiveSubscription = resolveEffectiveSubscription(snapshot);
  const usageSnapshot = activeMerchant
    ? computeUsageSnapshot(snapshot, activeMerchant.id)
    : { storeCount: 0, staffCount: 0, productCount: 0, aiScansUsedThisMonth: 0 };
  const entitlement = getEvaluatedEntitlementForState(
    snapshot,
    activeMerchant?.id || snapshot.activeMerchantId
  );

  const can = (permission: PermissionKey): boolean => {
    if (snapshot.isDemoMode && snapshot.user?.role === 'Owner') return true;
    return hasEffectivePermission(
      activeMembership?.roleId ?? snapshot.user?.systemRoleId,
      activeMembership?.permissions ?? snapshot.user?.permissions,
      permission
    );
  };

  return {
    ...snapshot,
    activeMerchant,
    hasWorkspace: Boolean(activeMerchant),
    merchantStores,
    activeStore,
    activeMembership,
    effectiveSubscription,
    usageSnapshot,
    entitlement,
    isSuperAdmin:
      isBootstrapSuperAdminEmail(snapshot.user?.email) ||
      Boolean(snapshot.isPlatformAdmin),
    isReadOnly: !snapshot.isDemoMode && Boolean(activeMerchant) && entitlement.isReadOnly,
    can,
  };
}
