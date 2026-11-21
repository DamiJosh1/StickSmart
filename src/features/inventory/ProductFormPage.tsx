import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { useAppStore } from '../../hooks/useAppStore';
import { inventoryService } from '../../services/inventoryService';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';

const STANDARD_UNITS = ['pieces', 'bottles', 'packs', 'cartons', 'kg', 'g', 'litres', '__custom__'];

export function ProductFormPage() {
  const { productId } = useParams<{ productId: string }>();
  const isEditing = Boolean(productId);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { activeMerchant, products } = useAppStore();

  const existing = isEditing ? products.find((p) => p.id === productId) : undefined;

  const isCustomExistingUnit =
    existing?.baseUnit && !STANDARD_UNITS.slice(0, -1).includes(existing.baseUnit);

  const [name, setName] = useState(existing?.name ?? '');
  const [category, setCategory] = useState(existing?.category ?? '');
  const [sku, setSku] = useState(existing?.sku ?? '');
  const [unitSelect, setUnitSelect] = useState(
    isCustomExistingUnit ? '__custom__' : existing?.baseUnit ?? 'pieces'
  );
  const [customUnit, setCustomUnit] = useState(isCustomExistingUnit ? existing?.baseUnit ?? '' : '');
  const [initialQty, setInitialQty] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(existing?.lowStockThreshold ?? activeMerchant.preferences.lowStockDefaultThreshold)
  );
  const [defaultSellingPrice, setDefaultSellingPrice] = useState(
    existing?.defaultSellingPrice !== undefined ? String(existing.defaultSellingPrice) : ''
  );
  const [aliasesText, setAliasesText] = useState(existing?.aliases.join(', ') ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? '');
  const [photoUrl, setPhotoUrl] = useState(existing?.photoUrl ?? '');

  // Explicit packaging conversion
  const [hasConversion, setHasConversion] = useState(Boolean(existing?.packagingConversion));
  const [convUnitName, setConvUnitName] = useState(
    existing?.packagingConversion?.unitName ?? 'cartons'
  );
  const [convQty, setConvQty] = useState(
    existing?.packagingConversion ? String(existing.packagingConversion.quantityInBaseUnit) : ''
  );
  const [convConfirmed, setConvConfirmed] = useState(
    Boolean(existing?.packagingConversion?.confirmedByMerchant)
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  if (isEditing && !existing) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">Product not found</h1>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => navigate(ROUTES.INVENTORY)}>
              Back to inventory
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const effectiveUnit = unitSelect === '__custom__' ? customUnit.trim() : unitSelect;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!name.trim()) {
      nextErrors.name = 'Product name is required.';
    }
    if (!effectiveUnit) {
      nextErrors.baseUnit = 'Specify a base unit for this product.';
    }
    if (hasConversion) {
      if (!convUnitName.trim()) {
        nextErrors.convUnitName = 'Enter the larger packaging unit name.';
      }
      if (!convQty || Number(convQty) <= 1) {
        nextErrors.convQty = 'Enter how many base units are inside 1 pack/carton (> 1).';
      }
      if (!convConfirmed) {
        nextErrors.convConfirmed =
          'Confirm this packaging conversion explicitly before saving.';
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        name,
        category,
        sku,
        baseUnit: effectiveUnit,
        lowStockThreshold: Number(lowStockThreshold) || 0,
        defaultSellingPrice:
          defaultSellingPrice.trim() !== '' ? Number(defaultSellingPrice) : undefined,
        aliases: aliasesText
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
        barcode,
        photoUrl,
        packagingConversion: hasConversion
          ? {
              unitName: convUnitName.trim(),
              quantityInBaseUnit: Number(convQty),
              confirmedByMerchant: convConfirmed,
            }
          : null,
      };

      if (isEditing && existing) {
        await inventoryService.updateProduct(existing.id, payload);
        showToast({
          variant: 'success',
          title: 'Product updated',
          description: `${name} has been saved.`,
        });
        navigate(buildInventoryDetailRoute(existing.id));
      } else {
        const created = await inventoryService.createProduct(activeMerchant.id, {
          ...payload,
          initialQuantity: initialQty.trim() !== '' ? Number(initialQty) : null,
        });
        showToast({
          variant: 'success',
          title: 'Product added',
          description: `${created.name} is now in your inventory.`,
        });
        navigate(buildInventoryDetailRoute(created.id));
      }
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not save product',
        description: err instanceof Error ? err.message : 'Check your entries and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={isEditing ? `Edit ${existing?.name}` : 'Add product'}
        subtitle="Only product name and base unit are required."
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: isEditing ? 'Edit product' : 'Add product' },
        ]}
      />

      <Card>
        <form onSubmit={handleSubmit} noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Product name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
              required
            />

            <Input
              label="Category (optional)"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />

            <Select
              label="Base unit"
              value={unitSelect}
              onChange={(e) => setUnitSelect(e.target.value)}
              error={unitSelect !== '__custom__' ? errors.baseUnit : undefined}
              required
              options={[
                { value: 'pieces', label: 'pieces' },
                { value: 'bottles', label: 'bottles' },
                { value: 'packs', label: 'packs' },
                { value: 'cartons', label: 'cartons' },
                { value: 'kg', label: 'kg' },
                { value: 'g', label: 'g' },
                { value: 'litres', label: 'litres' },
                { value: '__custom__', label: 'Custom unit...' },
              ]}
            />

            {unitSelect === '__custom__' ? (
              <Input
                label="Custom base unit"
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                error={errors.baseUnit}
                required
              />
            ) : (
              <Input
                label={`Default selling price (${activeMerchant.currency}, optional)`}
                type="number"
                min="0"
                value={defaultSellingPrice}
                onChange={(e) => setDefaultSellingPrice(e.target.value)}
              />
            )}

            {unitSelect === '__custom__' && (
              <Input
                label={`Default selling price (${activeMerchant.currency}, optional)`}
                type="number"
                min="0"
                value={defaultSellingPrice}
                onChange={(e) => setDefaultSellingPrice(e.target.value)}
              />
            )}

            {!isEditing && (
              <Input
                label="Opening physical quantity (optional)"
                type="number"
                min="0"
                value={initialQty}
                onChange={(e) => setInitialQty(e.target.value)}
                helperText="Leave blank if uncounted — stock will be marked Unknown."
              />
            )}

            <Input
              label="Low-stock threshold"
              type="number"
              min="0"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
            />

            <Input
              label="SKU (optional)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
            />

            <Input
              label="Barcode (optional)"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
            />

            <Input
              label="Aliases / common names (optional)"
              value={aliasesText}
              onChange={(e) => setAliasesText(e.target.value)}
              helperText="Separate multiple aliases with commas (e.g. Peak tin, Peak small)."
            />

            <Input
              label="Photo URL (optional)"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
            />
          </div>

          {/* Explicit packaging conversion */}
          <div className="mt-6 border-t border-[var(--border-subtle)] pt-5">
            <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={hasConversion}
                onChange={(e) => {
                  setHasConversion(e.target.checked);
                  if (!e.target.checked) setConvConfirmed(false);
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Add bulk packaging conversion (e.g. 1 carton = 12 bottles)</span>
            </label>

            {hasConversion && (
              <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Bulk unit name"
                    value={convUnitName}
                    onChange={(e) => setConvUnitName(e.target.value)}
                    error={errors.convUnitName}
                  />
                  <Input
                    label={`Number of ${effectiveUnit || 'base units'} per 1 ${convUnitName || 'unit'}`}
                    type="number"
                    min="2"
                    value={convQty}
                    onChange={(e) => setConvQty(e.target.value)}
                    error={errors.convQty}
                  />
                </div>
                <label className="mt-3 flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={convConfirmed}
                    onChange={(e) => setConvConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>
                    I confirm 1 {convUnitName || 'pack'} = {convQty || '?'} {effectiveUnit || 'units'}{' '}
                    for this product (Stick Smart never guesses pack sizes).
                  </span>
                </label>
                {errors.convConfirmed && (
                  <p className="mt-1.5 text-[12px] text-[var(--danger)]" role="alert">
                    {errors.convConfirmed}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--border-subtle)] pt-5">
            <Button
              variant="secondary"
              onClick={() =>
                navigate(
                  isEditing && existing ? buildInventoryDetailRoute(existing.id) : ROUTES.INVENTORY
                )
              }
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {isEditing ? 'Save changes' : 'Save product'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
