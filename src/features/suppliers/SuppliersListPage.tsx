import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { Input } from '../../components/Input';
import { Textarea } from '../../components/Textarea';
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
  const { activeMerchant, suppliers } = useAppStore();

  const merchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === activeMerchant.id),
    [suppliers, activeMerchant.id]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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

  const columns: DataTableColumn<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier name',
      render: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span>,
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (r) => (
        <span className="text-[var(--text-secondary)]">
          {[r.phone, r.email].filter(Boolean).join(' • ') || 'No contact entered'}
        </span>
      ),
    },
    {
      key: 'categories',
      header: 'Supplied categories',
      render: (r) => (
        <span className="text-[var(--text-secondary)]">
          {r.suppliedCategories.length > 0 ? r.suppliedCategories.join(', ') : 'General'}
        </span>
      ),
    },
    {
      key: 'lastReceived',
      header: 'Last received',
      render: (r) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {r.lastReceivedAt ? formatRelativeDate(r.lastReceivedAt) : 'No receipts yet'}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Suppliers"
        subtitle="Simple contact records for wholesale suppliers and regular vendors."
        actions={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-[18px] w-[18px]" />}
            onClick={() => setModalOpen(true)}
          >
            Add supplier
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={merchantSuppliers}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(buildSupplierDetailRoute(r.id))}
        emptyTitle="No suppliers added yet"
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
          <Input
            label="Phone number (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Input
            label="Email address (optional)"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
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
    </div>
  );
}
