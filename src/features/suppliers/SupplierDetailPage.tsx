import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Edit3 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { Input } from '../../components/Input';
import { Textarea } from '../../components/Textarea';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { supplierService } from '../../services/supplierService';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';

export function SupplierDetailPage() {
  const { supplierId } = useParams<{ supplierId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { suppliers, purchases, activeMerchant } = useAppStore();

  const supplier = suppliers.find((s) => s.id === supplierId);

  const supplierReceipts = useMemo(
    () => purchases.filter((p) => p.supplierId === supplierId),
    [purchases, supplierId]
  );

  const relatedProducts = useMemo(() => {
    const names = new Set<string>();
    supplierReceipts.forEach((r) => r.items.forEach((it) => names.add(it.productName)));
    return Array.from(names);
  }, [supplierReceipts]);

  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [email, setEmail] = useState(supplier?.email ?? '');
  const [address, setAddress] = useState(supplier?.address ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!supplier) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
            Supplier not found
          </h1>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => navigate(ROUTES.SUPPLIERS)}>
              Back to suppliers
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Supplier name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await supplierService.updateSupplier(supplier.id, {
        name,
        phone,
        email,
        address,
        notes,
      });
      showToast({
        variant: 'success',
        title: 'Supplier updated',
        description: `${name} details saved.`,
      });
      setEditOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update supplier.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={supplier.name}
        subtitle={supplier.address || 'Supplier contact record'}
        breadcrumbs={[
          { label: 'Suppliers', to: ROUTES.SUPPLIERS },
          { label: supplier.name },
        ]}
        actions={
          <Button
            variant="secondary"
            leftIcon={<Edit3 className="h-4 w-4" />}
            onClick={() => setEditOpen(true)}
          >
            Edit supplier
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        <div className="flex flex-col gap-6 min-[1200px]:col-span-5">
          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Contact information
            </h2>
            <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Phone</dt>
                <dd className="font-medium">{supplier.phone || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Email</dt>
                <dd className="font-medium">{supplier.email || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Address</dt>
                <dd className="text-right font-medium">{supplier.address || '—'}</dd>
              </div>
            </dl>
            {supplier.notes && (
              <p className="mt-3 rounded-[8px] bg-[var(--app-bg)] p-3 text-[13px] text-[var(--text-secondary)]">
                {supplier.notes}
              </p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Products received from supplier
            </h2>
            {relatedProducts.length === 0 ? (
              <p className="text-[13px] text-[var(--text-secondary)]">
                No received products linked to this supplier yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {relatedProducts.map((p) => (
                  <Badge key={p} variant="neutral">
                    {p}
                  </Badge>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="min-[1200px]:col-span-7">
          <Card padding="none">
            <div className="border-b border-[var(--border-subtle)] px-5 py-4">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Recent receipts
              </h2>
            </div>
            {supplierReceipts.length === 0 ? (
              <p className="px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                No receipts recorded for this supplier yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {supplierReceipts.map((rec) => (
                  <li key={rec.id}>
                    <button
                      type="button"
                      onClick={() => navigate(buildPurchaseDetailRoute(rec.id))}
                      className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-[var(--surface-muted)]/60 cursor-pointer"
                    >
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {rec.reference}
                        </p>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          {formatDate(rec.purchaseDate)} • {rec.items.length} item(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Badge variant={rec.status === 'Received' ? 'success' : 'warning'}>
                          {rec.status}
                        </Badge>
                        <span className="text-[13px] font-medium tabular-nums">
                          {formatCurrency(rec.totalCost, activeMerchant.currency)}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit supplier">
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <Input
            label="Supplier name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={error}
            required
          />
          <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
