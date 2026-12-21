import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { Select } from '../../components/Select';
import { useAppStore } from '../../hooks/useAppStore';
import { t } from '../../i18n/language';
import { buildInventoryDetailRoute, ROUTES } from '../../routes/routes';
import { inventoryService } from '../../services/inventoryService';
import { getReadableFirestoreErrorMessage } from '../../services/workspaceFirestoreService';
import type { ProductUnit } from '../../types';

const STANDARD_UNITS = ['pieces', 'bottles', 'packs', 'cartons', 'kg', 'g', 'litres', 'ml', '__custom__'];

function singularizeUnit(unit: string): string {
  const clean = unit.trim();
  const lower = clean.toLowerCase();
  if (lower === 'pieces') return 'piece';
  if (lower === 'bottles') return 'bottle';
  if (lower === 'packs') return 'pack';
  if (lower === 'cartons') return 'carton';
  if (lower === 'litres') return 'litre';
  if (lower === 'boxes') return 'box';
  if (lower === 'bags') return 'bag';
  if (lower === 'crates') return 'crate';
  if (lower === 'dozens') return 'dozen';
  if (lower === 'rolls') return 'roll';
  if (lower === 'tins') return 'tin';
  if (lower === 'jars') return 'jar';
  if (lower === 'units') return 'unit';
  return clean || 'unit';
}

export function ProductFormPage() {
  const { productId } = useParams<{ productId: string }>();
  const isEditing = Boolean(productId);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    activeMerchant,
    products,
    usageSnapshot,
    entitlement,
    isReadOnly,
    workspaceDataLoaded,
    language,
  } = useAppStore();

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
  const [currentCostInput, setCurrentCostInput] = useState(
    existing?.currentCost != null ? String(existing.currentCost) : ''
  );
  const [aliasesText, setAliasesText] = useState(existing?.aliases.join(', ') ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? '');
  const [photoUrl, setPhotoUrl] = useState(existing?.photoUrl ?? '');

  // Primary & additional packaging conversions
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

  const [additionalUnits, setAdditionalUnits] = useState<ProductUnit[]>(
    existing?.additionalUnits ?? []
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const marginSummary = useMemo(() => {
    const sell = defaultSellingPrice.trim() !== '' ? Number(defaultSellingPrice) : null;
    const cost = currentCostInput.trim() !== '' ? Number(currentCostInput) : null;
    if (sell === null || cost === null || Number.isNaN(sell) || Number.isNaN(cost)) return null;
    const diff = sell - cost;
    const pct = sell > 0 ? Math.round((diff / sell) * 100) : 0;
    return { diff, pct, isBelowCost: diff < 0 };
  }, [defaultSellingPrice, currentCostInput]);

  if (isEditing && !existing && !workspaceDataLoaded) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card>
          <h1 className="text-[18px] font-semibold text-[var(--text-primary)]">
            Loading product…
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Retrieving your saved product details from the cloud.
          </p>
        </Card>
      </div>
    );
  }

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
  const singularUnit = singularizeUnit(effectiveUnit || 'unit');

  const applyMetricHelper = (preset: 'kg_g' | 'l_ml') => {
    const unit = preset === 'kg_g' ? 'kg' : 'litres';
    const ratio = 1000;
    setAdditionalUnits((prev) => [
      ...prev,
      {
        id: `pu_${Date.now()}`,
        productId: existing?.id || 'new',
        unit,
        conversionToBase: ratio,
        isPurchaseUnit: true,
        isSellingUnit: true,
        confirmedByMerchant: true,
      },
    ]);
  };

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

    if (!isEditing && initialQty.trim() !== '') {
      const parsedInitial = Number(initialQty);
      if (Number.isNaN(parsedInitial) || parsedInitial < 0) {
        nextErrors.initialQty = 'Opening stock quantity must be zero or a positive number.';
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const parsedCost =
        currentCostInput.trim() !== '' && !Number.isNaN(Number(currentCostInput))
          ? Number(currentCostInput)
          : null;

      const payload = {
        name,
        category,
        sku,
        baseUnit: effectiveUnit,
        lowStockThreshold: Number(lowStockThreshold) || 0,
        defaultSellingPrice:
          defaultSellingPrice.trim() !== '' ? Number(defaultSellingPrice) : undefined,
        currentCost: parsedCost,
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
        additionalUnits: additionalUnits.filter((u) => u.unit.trim() && u.conversionToBase > 0),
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
        description: getReadableFirestoreErrorMessage(
          err,
          'Check your entries and internet connection, then try again.'
        ),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={isEditing ? `Edit ${existing?.name}` : t(language, 'prodForm.addTitle')}
        subtitle={t(language, 'prodForm.subtitle')}
        breadcrumbs={[
          { label: t(language, 'inv.title'), to: ROUTES.INVENTORY },
          { label: isEditing ? t(language, 'inv.edit') : t(language, 'prodForm.addTitle') },
        ]}
      />

      {(isReadOnly || (!isEditing && entitlement.productLimitReached)) && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. New product creation and edits are blocked until billing is restored.'
              : `Product catalogue limit (${usageSnapshot.productCount}/${entitlement.limits.maxProducts}) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Upgrade plan
          </Link>
        </div>
      )}

      <Card>
        <form onSubmit={handleSubmit} noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label={t(language, 'prodForm.name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
              required
            />

            <Input
              label={t(language, 'prodForm.category')}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />

            <Select
              label={t(language, 'prodForm.baseUnit')}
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
                { value: 'ml', label: 'ml' },
                { value: '__custom__', label: 'Custom unit...' },
              ]}
            />

            {unitSelect === '__custom__' ? (
              <Input
                label={t(language, 'prodForm.customUnit')}
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                error={errors.baseUnit}
                required
              />
            ) : (
              <Input
                label={`${t(language, 'prodForm.sellPrice')} ${singularUnit} (${activeMerchant.currency})`}
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={defaultSellingPrice}
                onChange={(e) => setDefaultSellingPrice(e.target.value)}
              />
            )}

            {unitSelect === '__custom__' && (
              <Input
                label={`${t(language, 'prodForm.sellPrice')} ${singularUnit} (${activeMerchant.currency})`}
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={defaultSellingPrice}
                onChange={(e) => setDefaultSellingPrice(e.target.value)}
              />
            )}

            <Input
              label={`${t(language, 'prodForm.costPrice')} ${singularUnit} (${activeMerchant.currency}, optional)`}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              placeholder="Leave blank if Unknown"
              value={currentCostInput}
              onChange={(e) => setCurrentCostInput(e.target.value)}
              helperText={t(language, 'prodForm.costHelper')}
            />

            {!isEditing && (
              <Input
                label={`${t(language, 'prodForm.openingQty')} ${effectiveUnit || 'units'} (optional)`}
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="e.g. 10"
                value={initialQty}
                onChange={(e) => setInitialQty(e.target.value)}
                error={errors.initialQty}
                helperText={t(language, 'prodForm.openingQtyHelper')}
              />
            )}

            <Input
              label={t(language, 'prodForm.lowStockThreshold')}
              type="number"
              min="0"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
            />

            <Input label="SKU (optional)" value={sku} onChange={(e) => setSku(e.target.value)} />

            <Input
              label="Barcode (optional)"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
            />

            <Input
              label={t(language, 'prodForm.aliases')}
              value={aliasesText}
              onChange={(e) => setAliasesText(e.target.value)}
              helperText={t(language, 'prodForm.aliasesHelper')}
            />

            <Input
              label="Photo URL (optional)"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
            />
          </div>

          {marginSummary && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-[8px] border px-3.5 py-2.5 text-[12px] ${
                marginSummary.isBelowCost
                  ? 'border-[#E7D8B6] bg-[#FFFDF7] text-[var(--warning)]'
                  : 'border-[var(--border)] bg-[var(--app-bg)] text-[var(--text-secondary)]'
              }`}
            >
              {marginSummary.isBelowCost && <AlertTriangle className="h-4 w-4 shrink-0" />}
              <span>
                {marginSummary.isBelowCost
                  ? `Warning: selling price is ₦${Math.abs(marginSummary.diff).toLocaleString()} below purchase cost.`
                  : `Estimated margin: +₦${marginSummary.diff.toLocaleString()} per ${singularUnit} (${marginSummary.pct}%).`}
              </span>
            </div>
          )}

          {/* Explicit packaging conversion + additional units */}
          <div className="mt-6 space-y-4 border-t border-[var(--border-subtle)] pt-5">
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
              <span>{t(language, 'prodForm.bulkConversionLabel')}</span>
            </label>

            {hasConversion && (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4">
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
                    for this product.
                  </span>
                </label>
                {errors.convConfirmed && (
                  <p className="mt-1.5 text-[12px] text-[var(--danger)]" role="alert">
                    {errors.convConfirmed}
                  </p>
                )}
              </div>
            )}

            {/* Multi-unit conversions */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--text-primary)]">
                  Additional selling / purchase units (optional)
                </span>
                <div className="flex flex-wrap gap-2">
                  {effectiveUnit === 'g' && (
                    <Button type="button" size="sm" variant="tertiary" onClick={() => applyMetricHelper('kg_g')}>
                      + 1 kg = 1,000 g
                    </Button>
                  )}
                  {effectiveUnit === 'ml' && (
                    <Button type="button" size="sm" variant="tertiary" onClick={() => applyMetricHelper('l_ml')}>
                      + 1 litre = 1,000 ml
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setAdditionalUnits((prev) => [
                        ...prev,
                        {
                          id: `pu_${Date.now()}`,
                          productId: existing?.id || 'new',
                          unit: 'half-carton',
                          conversionToBase: 6,
                          isPurchaseUnit: true,
                          isSellingUnit: true,
                          confirmedByMerchant: true,
                        },
                      ])
                    }
                  >
                    Add unit
                  </Button>
                </div>
              </div>

              {additionalUnits.length > 0 && (
                <div className="mt-3 space-y-2.5">
                  {additionalUnits.map((au) => (
                    <div
                      key={au.id}
                      className="grid grid-cols-1 items-end gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-5">
                        <Input
                          label="Unit name"
                          value={au.unit}
                          onChange={(e) =>
                            setAdditionalUnits((prev) =>
                              prev.map((row) =>
                                row.id === au.id ? { ...row, unit: e.target.value } : row
                              )
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <Input
                          label={`Base units (${effectiveUnit}) per 1 ${au.unit || 'unit'}`}
                          type="number"
                          min="0.01"
                          step="any"
                          value={au.conversionToBase}
                          onChange={(e) =>
                            setAdditionalUnits((prev) =>
                              prev.map((row) =>
                                row.id === au.id
                                  ? { ...row, conversionToBase: Number(e.target.value) || 1 }
                                  : row
                              )
                            )
                          }
                        />
                      </div>
                      <div className="flex justify-end sm:col-span-2">
                        <Button
                          type="button"
                          variant="tertiary"
                          size="sm"
                          onClick={() =>
                            setAdditionalUnits((prev) => prev.filter((row) => row.id !== au.id))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
