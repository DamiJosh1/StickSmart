import { ROUTES, buildInventoryDetailRoute, buildPurchaseDetailRoute } from '../routes/routes';
import type { AppNotification } from '../types';
import { toBusinessDate } from '../utils/money';
import { getEvaluatedEntitlementForState } from './billingService';
import type { AppStateSnapshot } from './dataStore';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type WorkspaceWriteOp } from './workspaceFirestoreService';

export function getComputedNotifications(
  state: AppStateSnapshot,
  merchantId: string
): AppNotification[] {
  const merchant = state.merchants.find((m) => m.id === merchantId);
  const storedById = new Map(
    state.notifications.filter((n) => n.merchantId === merchantId).map((n) => [n.id, n])
  );
  const generated: AppNotification[] = [];
  const nowIso = new Date().toISOString();

  // 1. Low stock (STRICTLY Verified products only — never Estimated or Unknown)
  const verifiedLow = state.products.filter(
    (p) =>
      p.merchantId === merchantId &&
      p.status.confidence === 'Verified' &&
      (p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock')
  );
  for (const prod of verifiedLow) {
    const id = `live_low_${prod.id}`;
    generated.push({
      id,
      merchantId,
      type: 'low_stock',
      title: `${prod.name} is ${prod.status.quantityState.toLowerCase()}`,
      context: `Verified balance is ${prod.expectedQuantity ?? 0} ${prod.baseUnit} (threshold: ${prod.lowStockThreshold} ${prod.baseUnit}).`,
      timestamp: prod.updatedAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: prod.status.quantityState === 'Out of stock' ? 'high' : 'normal',
      actionLabel: 'Inspect / reorder',
      actionRoute: buildInventoryDetailRoute(prod.id),
    });
  }

  // 2. Pending invoice delivery confirmations
  const awaitingDeliveries = state.purchases.filter(
    (p) => p.merchantId === merchantId && p.status === 'Awaiting delivery'
  );
  for (const pur of awaitingDeliveries) {
    const id = `live_pending_inv_${pur.id}`;
    generated.push({
      id,
      merchantId,
      type: 'pending_invoice',
      title: `Confirm delivery for ${pur.reference}`,
      context: `${pur.supplierName || 'Supplier'} invoice uploaded — quantities have not entered stock yet.`,
      timestamp: pur.recordedAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'normal',
      actionLabel: 'Confirm delivery',
      actionRoute: buildPurchaseDetailRoute(pur.id),
    });
  }

  // 3. Failed sync records across all 7 collections
  const failedCount =
    state.sales.filter((s) => s.merchantId === merchantId && s.syncState === 'Sync failed').length +
    state.unallocatedSales.filter((u) => u.merchantId === merchantId && u.syncState === 'Sync failed').length +
    state.customerPayments.filter((p) => p.merchantId === merchantId && p.syncState === 'Sync failed').length +
    state.purchases.filter((p) => p.merchantId === merchantId && p.syncState === 'Sync failed').length +
    state.expenses.filter((e) => e.merchantId === merchantId && e.syncState === 'Sync failed').length +
    state.refunds.filter((r) => r.merchantId === merchantId && r.syncState === 'Sync failed').length +
    state.stockLosses.filter((l) => l.merchantId === merchantId && l.syncState === 'Sync failed').length;

  if (failedCount > 0) {
    const id = `live_failed_sync_${merchantId}`;
    generated.push({
      id,
      merchantId,
      type: 'failed_action',
      title: `${failedCount} record(s) failed to sync`,
      context: 'These records remain saved on this device. Retry sync when connection is ready.',
      timestamp: nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'high',
      actionLabel: 'Review timeline',
      actionRoute: ROUTES.TIMELINE,
    });
  }

  // 4. Unresolved supplier discrepancies
  const openDiscrepancies = state.supplierDiscrepancies.filter(
    (d) => d.merchantId === merchantId && d.resolution === 'Open'
  );
  for (const disc of openDiscrepancies) {
    const id = `live_disc_${disc.id}`;
    generated.push({
      id,
      merchantId,
      type: 'unresolved_discrepancy',
      title: `Open delivery discrepancy (${disc.purchaseReference})`,
      context: `${disc.productName} with ${disc.supplierName}: ${disc.shortQuantity} short, ${disc.damagedQuantity} damaged.`,
      timestamp: disc.recordedAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'normal',
      actionLabel: 'Record resolution',
      actionRoute: buildPurchaseDetailRoute(disc.purchaseId),
    });
  }

  // 5. Incomplete daily closeout
  const todayStr = toBusinessDate(new Date(), merchant?.timezone || 'Africa/Lagos');
  const todayCloseout = state.closeouts.find(
    (c) => c.merchantId === merchantId && c.businessDate === todayStr
  );
  if (!todayCloseout || todayCloseout.status !== 'Closed') {
    const id = `live_closeout_${merchantId}_${todayStr}`;
    generated.push({
      id,
      merchantId,
      type: 'incomplete_closeout',
      title: `Daily closeout open for ${todayStr}`,
      context: 'Review sales, cash drawer, expenses, and pending deliveries when closing the shop.',
      timestamp: todayCloseout?.updatedAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'normal',
      actionLabel: 'Open closeout',
      actionRoute: ROUTES.CLOSEOUT,
    });
  }

  // 6. Products needing physical verification (Unknown or Estimated)
  const needsCount = state.products.filter(
    (p) =>
      p.merchantId === merchantId &&
      (p.status.confidence === 'Unknown' || p.status.confidence === 'Estimated')
  );
  if (needsCount.length > 0) {
    const id = `live_verify_${merchantId}`;
    generated.push({
      id,
      merchantId,
      type: 'verification_due',
      title: `${needsCount.length} product(s) need physical count verification`,
      context: `Estimated or Unknown items are kept separate from Verified stock until counted.`,
      timestamp: needsCount[0].updatedAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'normal',
      actionLabel: 'Start count',
      actionRoute: ROUTES.STOCKTAKE_NEW,
    });
  }

  // 7. Billing, trial countdown, grace period, and read-only notifications
  const ent = getEvaluatedEntitlementForState(state, merchantId);
  const trialDaysLeft = ent.trialDaysRemaining ?? 0;
  if (ent.state === 'trialing' && ent.trialDaysRemaining !== null && trialDaysLeft <= 3) {
    const id = `live_trial_expiring_${merchantId}`;
    generated.push({
      id,
      merchantId,
      type: 'billing_alert',
      title:
        trialDaysLeft <= 1
          ? 'Free trial ends within 24 hours'
          : `Free trial ends in ${trialDaysLeft} day(s)`,
      context:
        'Choose Starter, Growth, or Business on the Billing page to keep creating records when your 7-day trial finishes.',
      timestamp: nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'high',
      actionLabel: 'View packages',
      actionRoute: ROUTES.BILLING,
    });
  } else if (ent.state === 'grace_period' || ent.state === 'past_due') {
    const id = `live_grace_${merchantId}`;
    generated.push({
      id,
      merchantId,
      type: 'billing_alert',
      title: 'Renewal payment needed — grace period active',
      context:
        ent.reasonMessage || 'Retry payment on Billing before your grace period expires.',
      timestamp: nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'high',
      actionLabel: 'Retry payment',
      actionRoute: ROUTES.BILLING,
    });
  } else if (ent.isReadOnly) {
    const id = `live_readonly_${merchantId}`;
    generated.push({
      id,
      merchantId,
      type: 'billing_alert',
      title:
        ent.state === 'suspended'
          ? 'Account suspended — read-only access'
          : 'Trial or subscription expired — read-only mode',
      context:
        ent.reasonMessage ||
        'All existing records remain preserved and CSV reports can be exported anytime. Subscribe to restore write access.',
      timestamp: nowIso,
      read: storedById.get(id)?.read ?? false,
      priority: 'high',
      actionLabel: ent.state === 'suspended' ? 'View status' : 'Upgrade now',
      actionRoute: ROUTES.BILLING,
    });
  }

  for (const bNotif of state.billingNotifications) {
    if (bNotif.merchantId !== merchantId) continue;
    const id = `bnotif_${bNotif.notifId}`;
    generated.push({
      id,
      merchantId,
      type: 'billing_alert',
      title: bNotif.title,
      context: bNotif.message,
      timestamp: bNotif.createdAt || nowIso,
      read: storedById.get(id)?.read ?? false,
      priority:
        bNotif.type === 'payment_failed' ||
        bNotif.type === 'trial_expired' ||
        bNotif.type === 'admin_override'
          ? 'high'
          : 'normal',
      actionLabel: 'Open Billing',
      actionRoute: ROUTES.BILLING,
    });
  }

  // Merge non-live stored notifications (like team_invitation)
  const liveIds = new Set(generated.map((g) => g.id));
  const extraStored = state.notifications.filter(
    (n) =>
      n.merchantId === merchantId &&
      !liveIds.has(n.id) &&
      !n.id.startsWith('live_') &&
      !n.id.startsWith('bnotif_') &&
      n.type === 'team_invitation'
  );

  return [...generated, ...extraStored].sort((a, b) => {
    if (a.read !== b.read) return a.read ? 1 : -1;
    if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
    return b.timestamp.localeCompare(a.timestamp);
  });
}

export const notificationService = {
  async listNotifications(merchantId: string): Promise<AppNotification[]> {
    await simulateDelay(120);
    return getComputedNotifications(getStoreState(), merchantId);
  },

  async markAsRead(notificationId: string): Promise<void> {
    await simulateDelay(60);
    let updatedDoc: AppNotification | undefined;
    const prevState = getStoreState();
    const existing = prevState.notifications.find((n) => n.id === notificationId);
    if (existing) {
      updatedDoc = { ...existing, read: true };
    } else {
      const computed = getComputedNotifications(prevState, prevState.activeMerchantId).find(
        (n) => n.id === notificationId
      );
      if (computed) {
        updatedDoc = { ...computed, read: true };
      }
    }
    if (!updatedDoc) return;

    setStoreState((prev) => ({
      ...prev,
      notifications: prev.notifications.some((n) => n.id === notificationId)
        ? prev.notifications.map((n) => (n.id === notificationId ? updatedDoc! : n))
        : [...prev.notifications, updatedDoc!],
    }));

    if (!prevState.isDemoMode) {
      await persistWorkspaceDoc(
        updatedDoc.merchantId,
        'app_notifications',
        updatedDoc.id,
        updatedDoc as unknown as Record<string, unknown>
      );
    }
  },

  async markAllAsRead(merchantId: string): Promise<void> {
    await simulateDelay(80);
    const prevState = getStoreState();
    const allLive = getComputedNotifications(prevState, merchantId);
    const map = new Map(prevState.notifications.map((n) => [n.id, n]));
    for (const item of allLive) {
      map.set(item.id, { ...item, read: true });
    }
    const nextList = Array.from(map.values()).map((n) =>
      n.merchantId === merchantId ? { ...n, read: true } : n
    );
    setStoreState((prev) => ({
      ...prev,
      notifications: nextList,
    }));

    if (!prevState.isDemoMode) {
      const writes: WorkspaceWriteOp[] = nextList
        .filter((n) => n.merchantId === merchantId)
        .map((n) => ({
          collectionName: 'app_notifications',
          docId: n.id,
          data: n as unknown as Record<string, unknown>,
        }));
      await persistWorkspaceDocs(merchantId, writes);
    }
  },
};
