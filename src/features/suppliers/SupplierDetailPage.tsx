import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, Edit3, MessageCircle, Phone } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { Input } from '../../components/Input';
import { Textarea } from '../../components/Textarea';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { supplierService } from '../../services/supplierService';
import { purchaseService } from '../../services/purchaseService';
import { returnsAndLossService } from '../../services/returnsAndLossService';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { DiscrepancyResolution } from '../../types';

const RESOLUTION_OPTIONS: DiscrepancyResolution[] = [
  'Open',
  'Supplier will deliver later',
  'Supplier credit expected',
  'Refund expected',
  'Written off with note',
];

export function SupplierDetailPage() {
  const { supplierId } = useParams<{ supplierId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    suppliers,
    purchases,
    supplierDiscrepancies,
    supplierReturns,
    activeMerchant,
  } = useAppStore();

  const supplier = suppliers.find((s) => s.id === supplierId);

  const [dateFilter, setDateFilter] = useState('');
  const supplierReceipts = useMemo(
    () =>
      purchases.filter((p) => {
        if (p.supplierId !== supplierId) return false;
        if (dateFilter && p.purchaseDate < dateFilter) return false;
        return true;
      }),
    [purchases, supplierId, dateFilter]
  );

  const confirmedPurchases = useMemo(
    () => supplierReceipts.filter((p) => p.status !== 'Awaiting delivery'),
    [supplierReceipts]
  );

  const discrepancies = useMemo(
    () => supplierDiscrepancies.filter((d) => d.supplierId === supplierId),
    [supplierDiscrepancies, supplierId]
  );

  const returns = useMemo(
    () => supplierReturns.filter((r) => r.supplierId === supplierId),
    [supplierReturns, supplierId]
  );

  const relatedProducts = useMemo(() => {
    const names = new Set<string>();
    supplierReceipts.forEach((r) => r.items.forEach((it) => names.add(it.productName)));
    return Array.from(names);
  }, [supplierReceipts]);

  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState(supplier?.name ?? '');
  const [contactPerson, setContactPerson] = useState(supplier?.contactPerson ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [email, setEmail] = useState(supplier?.email ?? '');
  const [address, setAddress] = useState(supplier?.address ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [newNoteText, setNewNoteText] = useState('');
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

  const totalConfirmedValue = confirmedPurchases.reduce((s, p) => s + (p.totalCost ?? 0), 0);
  const openDiscrepancies = discrepancies.filter((d) => d.resolution === 'Open');
  const openDiscrepancyValue = openDiscrepancies.reduce((s, d) => s + (d.valueNaira ?? 0), 0);
  const expectedCredits = returns.reduce((s, r) => s + (r.expectedAmount ?? 0), 0);
  const receivedCredits = returns.reduce((s, r) => s + r.receivedAmount, 0);

  const waHref = supplier.phone
    ? `https://wa.me/${supplier.phone.replace(/[^\d]/g, '').replace(/^0/, '234')}`
    : null;
  const telHref = supplier.phone ? `tel:${supplier.phone}` : null;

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
        contactPerson,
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

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    await supplierService.addMerchantNote(supplier.id, newNoteText);
    setNewNoteText('');
    showToast({ variant: 'success', title: 'Note added', description: 'Saved with timestamp.' });
  };

  const handleToggleArchive = async () => {
    await supplierService.setArchived(supplier.id, !supplier.archived);
    showToast({
      variant: 'info',
      title: supplier.archived ? 'Supplier restored' : 'Supplier archived',
      description: supplier.archived
        ? `${supplier.name} is active again.`
        : `${supplier.name} hidden from new invoices while preserving all history.`,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={supplier.name}
        subtitle={`${supplier.address || 'Supplier contact record'}${
          supplier.archived ? ' • Archived' : ''
        }`}
        breadcrumbs={[
          { label: 'Suppliers', to: ROUTES.SUPPLIERS },
          { label: supplier.name },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              leftIcon={<Archive className="h-4 w-4" />}
              onClick={handleToggleArchive}
            >
              {supplier.archived ? 'Restore supplier' : 'Archive supplier'}
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Edit3 className="h-4 w-4" />}
              onClick={() => setEditOpen(true)}
            >
              Edit supplier
            </Button>
          </div>
        }
      />

      {/* Facts-only Summary Strip (Page 36) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Confirmed purchases</p>
          <p className="mt-1 text-[18px] font-semibold tabular-nums">
            {formatCurrency(totalConfirmedValue, activeMerchant.currency)}
          </p>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {confirmedPurchases.length} delivery receipt(s)
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Open discrepancies</p>
          <p className="mt-1 text-[18px] font-semibold tabular-nums">
            {openDiscrepancies.length} ({formatCurrency(openDiscrepancyValue, activeMerchant.currency)})
          </p>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {new Set(discrepancies.map((d) => d.purchaseId)).size} of {confirmedPurchases.length}{' '}
            deliveries had shortages
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Supplier credits (expected vs received)</p>
          <p className="mt-1 text-[18px] font-semibold tabular-nums">
            {formatCurrency(receivedCredits, activeMerchant.currency)} /{' '}
            {formatCurrency(expectedCredits, activeMerchant.currency)}
          </p>
          <p className="text-[11px] text-[var(--text-tertiary)]">Received vs expected</p>
        </Card>
        <Card padding="sm">
          <p className="text-[12px] text-[var(--text-secondary)]">Last delivery date</p>
          <p className="mt-1 text-[18px] font-semibold">
            {supplier.lastReceivedAt ? formatDate(supplier.lastReceivedAt) : 'None yet'}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Left column */}
        <div className="flex flex-col gap-6 min-[1200px]:col-span-5">
          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Contact details
            </h2>
            <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--text-secondary)]">Contact person</dt>
                <dd className="font-medium">{supplier.contactPerson || '—'}</dd>
              </div>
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
            {(waHref || telHref) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {telHref && (
                  <a
                    href={telHref}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Call supplier
                  </a>
                )}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Message on WhatsApp
                  </a>
                )}
              </div>
            )}
            {supplier.notes && (
              <p className="mt-3 rounded-[8px] bg-[var(--app-bg)] p-3 text-[13px] text-[var(--text-secondary)]">
                {supplier.notes}
              </p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Products supplied
            </h2>
            {relatedProducts.length === 0 ? (
              <p className="text-[13px] text-[var(--text-secondary)]">
                No products linked yet.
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

          <Card>
            <h2 className="mb-3 text-[16px] font-semibold text-[var(--text-primary)]">
              Merchant notes
            </h2>
            <form onSubmit={handleAddNote} className="mb-3 flex gap-2">
              <input
                aria-label="Add supplier note"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="Add delivery or pricing note..."
                className="min-h-[40px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[13px]"
              />
              <Button type="submit" size="sm" variant="secondary">
                Save note
              </Button>
            </form>
            {(supplier.merchantNotes?.length ?? 0) === 0 ? (
              <p className="text-[12px] text-[var(--text-secondary)]">No dated notes yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] text-[12px]">
                {supplier.merchantNotes!.map((n) => (
                  <li key={n.id} className="py-2">
                    <p className="text-[var(--text-primary)]">{n.text}</p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                      {n.author} • {formatDateTime(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Right column */}
        <div className="flex flex-col gap-6 min-[1200px]:col-span-7">
          <Card padding="none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-4">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Invoices &amp; purchase receipts
              </h2>
              <input
                aria-label="Filter receipts from date"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px]"
              />
            </div>
            {supplierReceipts.length === 0 ? (
              <p className="px-5 py-8 text-[13px] text-[var(--text-secondary)]">
                No invoices or receipts recorded for this supplier.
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
                          {rec.invoiceReference ? ` (${rec.invoiceReference})` : ''}
                        </p>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          {formatDate(rec.purchaseDate)} • {rec.items.length} item(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Badge
                          variant={
                            rec.status === 'Received'
                              ? 'success'
                              : rec.status === 'Awaiting delivery'
                              ? 'info'
                              : 'warning'
                          }
                        >
                          {rec.invoiceStatus ?? rec.status}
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

          <Card padding="none">
            <div className="border-b border-[var(--border-subtle)] px-5 py-4">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Delivery discrepancies ({discrepancies.length})
              </h2>
            </div>
            {discrepancies.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-[var(--text-secondary)]">
                No delivery discrepancies recorded.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {discrepancies.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]">
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {d.productName} ({d.purchaseReference})
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {d.shortQuantity > 0 && `${d.shortQuantity} ${d.unit} short`}
                        {d.damagedQuantity > 0 && ` • ${d.damagedQuantity} ${d.unit} damaged`}
                        {d.valueNaira !== null &&
                          ` • ${formatCurrency(d.valueNaira, activeMerchant.currency)}`}
                      </p>
                    </div>
                    <select
                      aria-label={`Discrepancy resolution for ${d.productName}`}
                      value={d.resolution}
                      onChange={async (e) => {
                        await purchaseService.resolveDiscrepancy(
                          d.id,
                          e.target.value as DiscrepancyResolution
                        );
                        showToast({
                          variant: 'success',
                          title: 'Discrepancy updated',
                          description: `${d.productName}: ${e.target.value}`,
                        });
                      }}
                      className="min-h-[36px] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[12px]"
                    >
                      {RESOLUTION_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card padding="none">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Supplier returns &amp; credits ({returns.length})
              </h2>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate(`${ROUTES.RETURNS}?tab=supplier`)}
              >
                New supplier return
              </Button>
            </div>
            {returns.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-[var(--text-secondary)]">
                No returns recorded for this supplier.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {returns.map((ret) => (
                  <li key={ret.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]">
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {ret.reference} — {ret.productName} ({ret.quantity} {ret.unit})
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {ret.reason} • Expected: {formatCurrency(ret.expectedAmount, activeMerchant.currency)}{' '}
                        • Received: {formatCurrency(ret.receivedAmount, activeMerchant.currency)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={ret.creditStatus === 'Expected' ? 'warning' : 'success'}>
                        {ret.creditStatus}
                      </Badge>
                      {ret.creditStatus === 'Expected' && ret.expectedAmount && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            returnsAndLossService.markSupplierCreditReceived(
                              ret.id,
                              ret.expectedAmount!
                            );
                            showToast({
                              variant: 'success',
                              title: 'Supplier credit recorded',
                              description: `${formatCurrency(ret.expectedAmount, activeMerchant.currency)} marked received.`,
                            });
                          }}
                        >
                          Record credit received
                        </Button>
                      )}
                    </div>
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
          <Input
            label="Contact person"
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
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
