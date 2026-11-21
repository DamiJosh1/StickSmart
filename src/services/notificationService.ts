import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { AppNotification } from '../types';

export const notificationService = {
  async listNotifications(merchantId: string): Promise<AppNotification[]> {
    await simulateDelay(120);
    return getStoreState().notifications.filter((n) => n.merchantId === merchantId);
  },

  async markAsRead(notificationId: string): Promise<void> {
    await simulateDelay(80);
    setStoreState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notificationId ? { ...n, read: true } : n
      ),
    }));
  },

  async markAllAsRead(merchantId: string): Promise<void> {
    await simulateDelay(100);
    setStoreState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.merchantId === merchantId ? { ...n, read: true } : n
      ),
    }));
  },
};
