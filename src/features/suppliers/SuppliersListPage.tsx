import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitMerge, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { SearchInput } from '../../components/SearchInput';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { useAppStore } from '../../hooks/useAppStore';
import { supplierService } from '../../services/supplierService';
import { buildSupplierDetailRoute } from '../../routes/routes';
import { formatRelativeDate } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { Supplier } from '../../types';

export function SuppliersListPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, suppliers, purchases, supplierDiscrepancies, supplierReturns } =
    useAppStore();

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const merchantSuppliers = useMemo(
    () =>
      suppliers.filter((s) => {
        if (s.merchantId !== activeMerchant.id) return false;
        if (!showArchived && s.archived) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            s.name.toLowerCase().includes(q) ||
            (s.phone?.toLowerCase().includes(q) ?? false) ||
            (s.contactPerson?.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      }),
    [suppliers, activeMerchant.id, showArchived, search]
  );

  const allMerchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === activeMerchant.id),
    [suppliers, activeMerchant.id]
  );

  // Add modal
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Merge duplicate suppliers modal
  const [mergeOpen, setMergeOpen] = useState(false);
  const [sourceSupId, setSourceSupId] = useState('');
  const [targetSupId, setTargetSupId] = useState('');
  const [merging, setMerging] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Supplier name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await supplierService.createSupplier(activeMerchant.id, {
        name,
        businessType,
        contactPerson,
        phone,
        email,
        address,
        notes,
      });
      showToast({
        variant: 'success',
        title: 'Supplier added',
        description: `${name} is now available when receiving stock.`,
      });
      setModalOpen(false);
      setName('');
      setBusinessType('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setAddress('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save supplier.');
    } finally {
      setSaving(false);
    }
  };

  const handleMerge = async () => {
    if (!sourceSupId || !targetSupId || sourceSupId === targetSupId) return;
    setMerging(true);
    try {
      await supplierService.mergeSuppliers(sourceSupId, targetSupId);
      showToast({
        variant: 'success',
        title: 'Suppliers merged',
        description: 'All purchases, discrepancies, and returns now point to the target supplier.',
      });
      setMergeOpen(false);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Merge failed',
        description: err instanceof Error ? err.message : 'Unable to merge suppliers.',
      });
    } finally {
      setMerging(false);
    }
  };

  const sourcePreviewStats = useMemo(() => {
    if (!sourceSupId) return { purchases: 0, discrepancies: 0, returns: 0 };
    return {
      purchases: purchases.filter((p) => p.supplierId === sourceSupId).length,
      discrepancies: supplierDiscrepancies.filter((d) => d.supplierId === sourceSupId).length,
      returns: supplierReturns.filter((r) => r.supplierId === sourceSupId).length,
    };
  }, [sourceSupId, purchases, supplierDiscrepancies, supplierReturns]);

  const columns: DataTableColumn<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">{r.name}</span>
          {r.archived && <Badge variant="neutral">Archived</Badge>}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (r) => (
        <span className="text-[var(--text-secondary)]">
          {[r.contactPerson, r.phone, r.email].filter(Boolean).join(' • ') || 'No contact entered'}
        </span>
      ),
    },
    {
      key: 'facts',
      header: 'Delivery record (facts)',
      render: (r) => {
        const supPurchases = purchases.filter(
          (p) => p.supplierId === r.id && p.status !== 'Awaiting delivery'
        );
        const shortageDeliveries = new Set(
          supplierDiscrepancies.filter((d) => d.supplierId === r.id).map((d) => d.purchaseId)
        ).size;
        const openDisc = supplierDiscrepancies.filter(
          (d) => d.supplierId === r.id && d.resolution === 'Open'
        ).length;
        return (
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <span>
              {shortageDeliveries} of {supPurchases.length} deliveries had shortages
            </span>
            {openDisc > 0 && <Badge variant="warning">{openDisc} open discrepancy</Badge>}
          </div>
        );
      },
    },
    {
      key: 'lastReceived',
      header: 'Last delivery',
      render: (r) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {r.lastReceivedAt ? formatRelativeDate(r.lastReceivedAt) : 'No deliveries yet'}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Suppliers"
        subtitle="Facts-only delivery history, open discrepancies, credits, and contacts for your vendors."
        actions={
          <div className="flex flex-wrap gap-2">
            {allMerchantSuppliers.length >= 2 && (
              <Button
                variant="secondary"
                leftIcon={<GitMerge className="h-4 w-4" />}
                onClick={() => {
                  setSourceSupId(allMerchantSuppliers[0]?.id ?? '');
                  setTargetSupId(allMerchantSuppliers[1]?.id ?? '');
                  setMergeOpen(true);
                }}
              >
                Merge duplicates
              </Button>
            )}
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => setModalOpen(true)}
            >
              Add supplier
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search supplier name, contact person, or phone..."
          />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Show archived suppliers
        </label>
      </div>

      <DataTable
        columns={columns}
        data={merchantSuppliers}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(buildSupplierDetailRoute(r.id))}
        emptyTitle="No suppliers found"
        emptyDescription="Add regular suppliers for faster receiving, or leave supplier blank when buying from open markets."
        emptyActionLabel="Add supplier"
        onEmptyAction={() => setModalOpen(true)}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add supplier"
        description="Only supplier name is required."
      >
        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <Input
            label="Supplier name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={error}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Contact person (optional)"
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
            />
            <Input
              label="Business type (optional)"
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              placeholder="e.g. Beverage distributor"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Phone / WhatsApp (optional)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label="Email address (optional)"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Input
            label="Address (optional)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Textarea
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save supplier
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        title="Merge duplicate suppliers"
        description="Review which records will be moved before merging. This keeps all purchase, discrepancy, and return history."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMergeOpen(false)} disabled={merging}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={merging}
              disabled={!sourceSupId || !targetSupId || sourceSupId === targetSupId}
              onClick={handleMerge}
            >
              Confirm merge
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-[13px]">
          <Select
            label="Duplicate supplier to merge & remove"
            value={sourceSupId}
            onChange={(e) => setSourceSupId(e.target.value)}
            options={allMerchantSuppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
          <Select
            label="Keep this supplier profile"
            value={targetSupId}
            onChange={(e) => setTargetSupId(e.target.value)}
            options={allMerchantSuppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 text-[12px] text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">Records that will be combined:</p>
            <p className="mt-1">
              • {sourcePreviewStats.purchases} purchase receipt(s) / invoice(s)
            </p>
            <p>• {sourcePreviewStats.discrepancies} delivery discrepancy record(s)</p>
            <p>• {sourcePreviewStats.returns} supplier return record(s)</p>
          </div>
        </div>
      </Modal>
    </div>
  );
}
