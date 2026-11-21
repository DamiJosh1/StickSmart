import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { Supplier } from '../types';

export interface SupplierInput {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  suppliedCategories?: string[];
}

export const supplierService = {
  async listSuppliers(merchantId: string): Promise<Supplier[]> {
    await simulateDelay(140);
    return getStoreState().suppliers.filter((s) => s.merchantId === merchantId);
  },

  async getSupplierById(supplierId: string): Promise<Supplier | null> {
    await simulateDelay(100);
    return getStoreState().suppliers.find((s) => s.id === supplierId) ?? null;
  },

  async createSupplier(merchantId: string, input: SupplierInput): Promise<Supplier> {
    await simulateDelay(200);
    if (!input.name.trim()) {
      throw new Error('Supplier name is required.');
    }
    const created: Supplier = {
      id: `sup_${Date.now()}`,
      merchantId,
      name: input.name.trim(),
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      suppliedCategories: input.suppliedCategories ?? [],
      lastReceivedAt: null,
    };
    setStoreState((prev) => ({
      ...prev,
      suppliers: [created, ...prev.suppliers],
    }));
    return created;
  },

  async updateSupplier(supplierId: string, input: SupplierInput): Promise<Supplier> {
    await simulateDelay(200);
    const existing = getStoreState().suppliers.find((s) => s.id === supplierId);
    if (!existing) throw new Error('Supplier could not be found.');
    if (!input.name.trim()) throw new Error('Supplier name is required.');

    const updated: Supplier = {
      ...existing,
      name: input.name.trim(),
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      suppliedCategories: input.suppliedCategories ?? existing.suppliedCategories,
    };
    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? updated : s)),
    }));
    return updated;
  },
};
