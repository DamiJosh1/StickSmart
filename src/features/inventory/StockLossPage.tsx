import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, FileImage, Plus } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { SearchInput } from '../../components/SearchInput';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { returnsAndLossService } from '../../services/returnsAndLossService';
import { resolveUnitMultiplier } from '../../services/salesService';
import type { StockLossReason } from '../../types';
import { formatDateTime } from '../../utils/formatters';
import { formatKobo, nairaToKobo, toBusinessDate } from '../../utils/money';
import { readImageAsCompactDataUrl } from '../../utils/imageDataUrl';

const LOSS_REASONS: StockLossReason[] = [
  'Damaged',
  'Expired',
  'Spoiled',
  'Missing',
  'Used internally',
];

export function StockLossPage() {
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, stockLosses } = useAppStore();

  const tz = activeMerchant.timezone || 'Africa/Lagos';
  const todayStr = toBusinessDate(new Date(), tz);
  const preselectProductId = (location.state as { preselectProductId?: string } | null)
    ?.preselectProductId;

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const merchantLosses = useMemo(
    () => stockLosses.filter((l) => l.merchantId === activeMerchant.id),
    [stockLosses, activeMerchant.id]
  );

  const [productId, setProductId] = useState(
    preselectProductId || merchantProducts[0]?.id || ''
  );
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState(
    merchantProducts.find((p) => p.id === (preselectProductId || merchantProducts[0]?.id))
      ?.baseUnit ?? 'pieces'
  );
  const [reason, setReason] = useState<StockLossReason>('Damaged');
  const [businessDate, setBusinessDate] = useState(todayStr);
  const [notes, setNotes] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const selectedProduct = merchantProducts.find((p) => p.id === productId);
  const unitOptions = useMemo(() => {
    if (!selectedProduct) return ['pieces'];
    const list = [selectedProduct.baseUnit];
    if (selectedProduct.packagingConversion?.confirmedByMerchant) {
      list.push(selectedProduct.packagingConversion.unitName);
    }
    selectedProduct.additionalUnits?.forEach((u) => {
      if (u.confirmedByMerchant && !list.includes(u.unit)) list.push(u.unit);
    });
    return list;
  }, [selectedProduct]);

  const previewCostKobo = useMemo(() => {
    if (!selectedProduct || selectedProduct.currentCost == null) return null;
    const qty = Number(quantity) || 0;
    const mult = resolveUnitMultiplier(selectedProduct, unit);
    return nairaToKobo(selectedProduct.currentCost * qty * mult);
  }, [selectedProduct, quantity, unit]);

  const filteredLosses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchantLosses.filter(
      (l) =>
        !q ||
        l.productName.toLowerCase().includes(q) ||
        l.reference.toLowerCase().includes(q) ||
        l.reason.toLowerCase().includes(q)
    );
  }, [merchantLosses, search]);

  const knownLossTotalKobo = useMemo(
    () =>
      filteredLosses.reduce(
        (acc, l) => acc + (l.totalCost != null ? nairaToKobo(l.totalCost) : 0),
        0
      ),
    [filteredLosses]
  );

  const handleRecordLoss = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const num = Number(quantity);
    if (!productId || Number.isNaN(num) || num <= 0) {
      setError('Select a product and enter a quantity greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const rec = await returnsAndLossService.recordStockLoss({
        merchantId: activeMerchant.id,
        productId,
        quantity: num,
        unit,
        reason,
        businessDate,
        photoName: photoName || undefined,
        photoPreviewUrl: photoUrl || undefined,
        notes,
      });

      setQuantity('1');
      setNotes('');
      setPhotoName('');
      setPhotoUrl('');
      showToast({
        variant: 'success',
        title: 'Stock loss recorded',
        description: `${rec.reference} logged separately from operating expenses.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record stock loss.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Stock losses & damage"
        subtitle="Record damaged, expired, spoiled, missing, or internally used goods. Tracked separately from operating expenses."
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: 'Stock losses' },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form */}
        <div className="lg:col-span-5">
          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Log stock loss
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Stock will be reduced cleanly and logged with neutral wording.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-[8px] bg-[var(--danger-bg)] p-3 text-[12px] text-[var(--danger)]"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleRecordLoss} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                  Product
                </label>
                <select
                  value={productId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setProductId(nextId);
                    const p = merchantProducts.find((item) => item.id === nextId);
                    if (p) setUnit(p.baseUnit);
                  }}
                  className="min-h-[42px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                >
                  {merchantProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.expectedQuantity ?? 'Unknown'} {p.baseUnit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Quantity lost"
                  type="number"
                  min="0.01"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
                <Select
                  label="Unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  options={unitOptions.map((u) => ({ value: u, label: u }))}
                />
              </div>

              <Select
                label="Loss reason"
                value={reason}
                onChange={(e) => setReason(e.target.value as StockLossReason)}
                options={LOSS_REASONS.map((r) => ({ value: r, label: r }))}
              />

              <Input
                label="Business date"
                type="date"
                value={businessDate}
                onChange={(e) => setBusinessDate(e.target.value)}
              />

              <Input
                label="Notes (optional)"
                placeholder="e.g. Bottle dropped while unpacking carton"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                  Photo evidence (optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setPhotoName(file.name);
                      void readImageAsCompactDataUrl(file).then((dataUrl) => {
                        setPhotoUrl(dataUrl ?? '');
                      });
                    }
                  }}
                  className="block w-full text-[12px] text-[var(--text-secondary)]"
                />
              </div>

              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                Cost impact snapshot:{' '}
                <strong className="text-[var(--text-primary)] tabular-nums">
                  {formatKobo(previewCostKobo, activeMerchant.currency, {
                    incompleteLabel: 'Cost unknown (will mark loss cost incomplete)',
                  })}
                </strong>
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={saving}
                leftIcon={<Plus className="h-4 w-4" />}
                className="w-full"
              >
                Confirm stock loss
              </Button>
            </form>
          </Card>
        </div>

        {/* History */}
        <div className="space-y-4 lg:col-span-7">
          <Card padding="sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Confirmed stock losses (separate from operating expenses)
                </p>
                <p className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatKobo(knownLossTotalKobo, activeMerchant.currency)}
                </p>
              </div>
              <Badge variant="neutral">{filteredLosses.length} record(s)</Badge>
            </div>
          </Card>

          <Card padding="none">
            <div className="border-b border-[var(--border-subtle)] p-4">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search lost items or reason..."
              />
            </div>
            {filteredLosses.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
                No stock loss records yet.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredLosses.map((loss) => (
                  <li
                    key={loss.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {loss.reference}
                        </span>
                        <Badge variant="warning">{loss.reason}</Badge>
                        {loss.unitCostSnapshot == null && (
                          <Badge variant="warning">Cost unknown</Badge>
                        )}
                      </div>
                      <p className="mt-1 font-medium text-[var(--text-primary)]">
                        {loss.quantity} {loss.unit} × {loss.productName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                        Business date: {loss.businessDate} • Recorded by {loss.recordedBy} (
                        {formatDateTime(loss.recordedAt)})
                        {loss.photoName && (
                          <span className="ml-2 inline-flex items-center gap-1 text-[var(--accent)]">
                            <FileImage className="h-3 w-3" /> {loss.photoName}
                          </span>
                        )}
                      </p>
                      {loss.notes && (
                        <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{loss.notes}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--text-primary)]">
                        <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)]" />
                        {loss.totalCost != null
                          ? formatKobo(nairaToKobo(loss.totalCost), activeMerchant.currency)
                          : 'Cost unknown'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
