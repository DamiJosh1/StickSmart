import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { Supplier, SupplierNote } from '../types';

export interface SupplierInput {
  name: string;
  businessType?: string;
  contactPerson?: string;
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
      businessType: input.businessType?.trim() || undefined,
      contactPerson: input.contactPerson?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      merchantNotes: [],
      suppliedCategories: input.suppliedCategories ?? [],
      lastReceivedAt: null,
      archived: false,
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
      businessType: input.businessType?.trim() || existing.businessType,
      contactPerson: input.contactPerson?.trim() || existing.contactPerson,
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

  async setArchived(supplierId: string, archived: boolean): Promise<void> {
    await simulateDelay(150);
    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? { ...s, archived } : s)),
    }));
  },

  async addMerchantNote(supplierId: string, text: string): Promise<SupplierNote> {
    await simulateDelay(150);
    if (!text.trim()) throw new Error('Enter a note first.');
    const state = getStoreState();
    const note: SupplierNote = {
      id: `snote_${Date.now()}`,
      text: text.trim(),
      author: state.user?.name ?? 'Merchant',
      createdAt: new Date().toISOString(),
    };
    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) =>
        s.id === supplierId ? { ...s, merchantNotes: [note, ...(s.merchantNotes ?? [])] } : s
      ),
    }));
    return note;
  },

  async mergeSuppliers(sourceId: string, targetId: string): Promise<void> {
    await simulateDelay(240);
    if (sourceId === targetId) throw new Error('Select two different suppliers to merge.');
    const state = getStoreState();
    const target = state.suppliers.find((s) => s.id === targetId);
    const source = state.suppliers.find((s) => s.id === sourceId);
    if (!target || !source) throw new Error('Both suppliers must exist.');

    const mergedCategories = Array.from(
      new Set([...target.suppliedCategories, ...source.suppliedCategories])
    );
    const mergedNotes = [...(target.merchantNotes ?? []), ...(source.merchantNotes ?? [])];

    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers
        .filter((s) => s.id !== sourceId)
        .map((s) =>
          s.id === targetId
            ? {
                ...s,
                suppliedCategories: mergedCategories,
                merchantNotes: mergedNotes,
                phone: s.phone || source.phone,
                email: s.email || source.email,
                address: s.address || source.address,
              }
            : s
        ),
      purchases: prev.purchases.map((p) =>
        p.supplierId === sourceId ? { ...p, supplierId: target.id, supplierName: target.name } : p
      ),
      supplierDiscrepancies: prev.supplierDiscrepancies.map((d) =>
        d.supplierId === sourceId ? { ...d, supplierId: target.id, supplierName: target.name } : d
      ),
      supplierReturns: prev.supplierReturns.map((r) =>
        r.supplierId === sourceId ? { ...r, supplierId: target.id, supplierName: target.name } : r
      ),
    }));
  },
};
