import { getStoreState, simulateDelay } from './dataStore';
import type { StockMovement } from '../types';

export const movementService = {
  async listMovements(merchantId: string): Promise<StockMovement[]> {
    await simulateDelay(140);
    return getStoreState().movements.filter((m) => m.merchantId === merchantId);
  },
};
