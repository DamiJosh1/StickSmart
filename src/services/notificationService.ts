import { ROUTES, buildInventoryDetailRoute, buildPurchaseDetailRoute } from '../routes/routes';
import type { AppNotification } from '../types';
import { toBusinessDate } from '../utils/money';
import type { AppStateSnapshot } from './dataStore';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';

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

  // Merge non-live stored notifications (like team_invitation)
  const liveIds = new Set(generated.map((g) => g.id));
  const extraStored = state.notifications.filter(
    (n) =>
      n.merchantId === merchantId &&
      !liveIds.has(n.id) &&
      !n.id.startsWith('live_') &&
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
    setStoreState((prev) => {
      const exists = prev.notifications.some((n) => n.id === notificationId);
      if (exists) {
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === notificationId ? { ...n, read: true } : n
          ),
        };
      }
      const computed = getComputedNotifications(prev, prev.activeMerchantId).find(
        (n) => n.id === notificationId
      );
      if (!computed) return prev;
      return {
        ...prev,
        notifications: [...prev.notifications, { ...computed, read: true }],
      };
    });
  },

  async markAllAsRead(merchantId: string): Promise<void> {
    await simulateDelay(80);
    setStoreState((prev) => {
      const allLive = getComputedNotifications(prev, merchantId);
      const map = new Map(prev.notifications.map((n) => [n.id, n]));
      for (const item of allLive) {
        map.set(item.id, { ...item, read: true });
      }
      return {
        ...prev,
        notifications: Array.from(map.values()).map((n) =>
          n.merchantId === merchantId ? { ...n, read: true } : n
        ),
      };
    });
  },
};
