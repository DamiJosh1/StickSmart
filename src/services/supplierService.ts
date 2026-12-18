import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type WorkspaceWriteOp } from './workspaceFirestoreService';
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
    const state = getStoreState();
    if (!state.isDemoMode) {
      billingService.assertWritable(merchantId, 'add a supplier');
    }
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
    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        merchantId,
        'app_suppliers',
        created.id,
        created as unknown as Record<string, unknown>
      );
    }
    return created;
  },

  async updateSupplier(supplierId: string, input: SupplierInput): Promise<Supplier> {
    const state = getStoreState();
    const existing = state.suppliers.find((s) => s.id === supplierId);
    if (!existing) throw new Error('Supplier could not be found.');
    if (!state.isDemoMode) {
      billingService.assertWritable(existing.merchantId, 'update supplier details');
    }
    await simulateDelay(200);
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
    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        existing.merchantId,
        'app_suppliers',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
    }
    return updated;
  },

  async setArchived(supplierId: string, archived: boolean): Promise<void> {
    const state = getStoreState();
    const existing = state.suppliers.find((s) => s.id === supplierId);
    if (!existing) return;
    if (!state.isDemoMode) {
      billingService.assertWritable(existing.merchantId, 'archive supplier');
    }
    await simulateDelay(150);
    const updated = { ...existing, archived };
    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? updated : s)),
    }));
    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        existing.merchantId,
        'app_suppliers',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
    }
  },

  async addMerchantNote(supplierId: string, text: string): Promise<SupplierNote> {
    const state = getStoreState();
    const existing = state.suppliers.find((s) => s.id === supplierId);
    if (!existing) throw new Error('Supplier could not be found.');
    if (!state.isDemoMode) {
      billingService.assertWritable(existing.merchantId, 'add a supplier note');
    }
    await simulateDelay(150);
    if (!text.trim()) throw new Error('Enter a note first.');
    const note: SupplierNote = {
      id: `snote_${Date.now()}`,
      text: text.trim(),
      author: state.user?.name ?? 'Merchant',
      createdAt: new Date().toISOString(),
    };
    const updated: Supplier = {
      ...existing,
      merchantNotes: [note, ...(existing.merchantNotes ?? [])],
    };
    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? updated : s)),
    }));
    if (!state.isDemoMode) {
      await persistWorkspaceDoc(
        existing.merchantId,
        'app_suppliers',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
    }
    return note;
  },

  async mergeSuppliers(sourceId: string, targetId: string): Promise<void> {
    await simulateDelay(240);
    if (sourceId === targetId) throw new Error('Select two different suppliers to merge.');
    const state = getStoreState();
    const target = state.suppliers.find((s) => s.id === targetId);
    const source = state.suppliers.find((s) => s.id === sourceId);
    if (!target || !source) throw new Error('Both suppliers must exist.');
    if (!state.isDemoMode) {
      billingService.assertWritable(target.merchantId, 'merge suppliers');
    }

    const mergedCategories = Array.from(
      new Set([...target.suppliedCategories, ...source.suppliedCategories])
    );
    const mergedNotes = [...(target.merchantNotes ?? []), ...(source.merchantNotes ?? [])];

    const updatedTarget: Supplier = {
      ...target,
      suppliedCategories: mergedCategories,
      merchantNotes: mergedNotes,
      phone: target.phone || source.phone,
      email: target.email || source.email,
      address: target.address || source.address,
    };

    const updatedPurchases = state.purchases
      .filter((p) => p.supplierId === sourceId)
      .map((p) => ({ ...p, supplierId: target.id, supplierName: target.name }));
    const updatedDiscrepancies = state.supplierDiscrepancies
      .filter((d) => d.supplierId === sourceId)
      .map((d) => ({ ...d, supplierId: target.id, supplierName: target.name }));
    const updatedReturns = state.supplierReturns
      .filter((r) => r.supplierId === sourceId)
      .map((r) => ({ ...r, supplierId: target.id, supplierName: target.name }));

    setStoreState((prev) => ({
      ...prev,
      suppliers: prev.suppliers
        .filter((s) => s.id !== sourceId)
        .map((s) => (s.id === targetId ? updatedTarget : s)),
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

    if (!state.isDemoMode) {
      const writes: WorkspaceWriteOp[] = [
        {
          collectionName: 'app_suppliers',
          docId: updatedTarget.id,
          data: updatedTarget as unknown as Record<string, unknown>,
        },
        {
          collectionName: 'app_suppliers',
          docId: source.id,
          data: {
            ...(source as unknown as Record<string, unknown>),
            archived: true,
            mergedIntoId: target.id,
          },
        },
      ];
      for (const pur of updatedPurchases) {
        writes.push({
          collectionName: 'app_purchases',
          docId: pur.id,
          data: pur as unknown as Record<string, unknown>,
        });
      }
      for (const disc of updatedDiscrepancies) {
        writes.push({
          collectionName: 'app_supplier_discrepancies',
          docId: disc.id,
          data: disc as unknown as Record<string, unknown>,
        });
      }
      for (const sret of updatedReturns) {
        writes.push({
          collectionName: 'app_supplier_returns',
          docId: sret.id,
          data: sret as unknown as Record<string, unknown>,
        });
      }
      await persistWorkspaceDocs(target.merchantId, writes);
    }
  },
};
