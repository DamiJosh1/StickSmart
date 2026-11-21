import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Plus, Trash2 } from 'lucide-react';
import { BrandWordmark } from '../../components/BrandWordmark';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { authService } from '../../services/authService';
import { ROUTES } from '../../routes/routes';
import type { OperatingMode } from '../../types';
import { useToast } from '../../app/ToastContext';

interface DraftProductRow {
  id: string;
  name: string;
  baseUnit: string;
  expectedQuantity: string;
  price: string;
}

const OPERATING_MODES: { value: OperatingMode; title: string; desc: string }[] = [
  {
    value: 'Simple shop',
    title: 'Simple shop',
    desc: 'Fast counter sales, quick stock checks, and minimal setup for a single shop.',
  },
  {
    value: 'Growing business',
    title: 'Growing business',
    desc: 'Track suppliers, partial purchase receipts, staff permissions, and regular stocktakes.',
  },
  {
    value: 'Advanced retail',
    title: 'Advanced retail',
    desc: 'Full audit trail, packaging unit conversions, end-of-day reconciliation, and reports.',
  },
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('Grocery & Provisions');
  const [country, setCountry] = useState('Nigeria');
  const [currency, setCurrency] = useState('NGN');
  const [operatingMode, setOperatingMode] = useState<OperatingMode>('Simple shop');
  const [catalogueChoice, setCatalogueChoice] = useState<'add_now' | 'import_later' | 'empty'>('add_now');
  const [draftProducts, setDraftProducts] = useState<DraftProductRow[]>([
    { id: 'dp_1', name: '', baseUnit: 'pieces', expectedQuantity: '', price: '' },
  ]);
  const [stepError, setStepError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleNext = () => {
    setStepError('');
    if (step === 1 && !businessName.trim()) {
      setStepError('Enter your business name to continue.');
      return;
    }
    if (step < 4) {
      setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleBack = () => {
    setStepError('');
    if (step > 1) {
      setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleFinish = async () => {
    setSubmitting(true);
    try {
      const productsToCreate =
        catalogueChoice === 'add_now'
          ? draftProducts
              .filter((row) => row.name.trim())
              .map((row) => ({
                name: row.name.trim(),
                baseUnit: row.baseUnit,
                expectedQuantity:
                  row.expectedQuantity.trim() !== '' ? Number(row.expectedQuantity) : null,
                price: row.price.trim() !== '' ? Number(row.price) : undefined,
              }))
          : [];

      await authService.completeOnboarding({
        businessName,
        businessType,
        country,
        currency,
        operatingMode,
        initialProducts: productsToCreate,
      });

      showToast({
        variant: 'success',
        title: 'Business ready',
        description: `${businessName} has been set up.`,
      });
      navigate(ROUTES.DASHBOARD, { replace: true });
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to finish setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const stepLabels = ['Business details', 'Operating mode', 'Initial catalogue', 'Review'];

  return (
    <div className="min-h-screen bg-[var(--app-bg)] px-4 py-8 md:px-6">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <BrandWordmark />
          <Button variant="tertiary" size="sm" onClick={() => navigate(ROUTES.DASHBOARD)}>
            Skip to existing workspace
          </Button>
        </div>

        {/* 4-step indicator */}
        <nav aria-label="Onboarding progress" className="mb-6">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stepLabels.map((label, idx) => {
              const stepNum = idx + 1;
              const isCurrent = step === stepNum;
              const isDone = step > stepNum;
              return (
                <li
                  key={label}
                  className={`flex items-center gap-2 rounded-[8px] border px-3 py-2 text-[12px] leading-[16px] font-medium ${
                    isCurrent
                      ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                      : isDone
                      ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-tertiary)]'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      isCurrent
                        ? 'bg-[var(--accent)] text-white'
                        : isDone
                        ? 'bg-[var(--success-bg)] text-[var(--success)]'
                        : 'bg-[var(--surface-muted)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : stepNum}
                  </span>
                  <span className="truncate">{label}</span>
                </li>
              );
            })}
          </ol>
        </nav>

        <Card>
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Tell us about your business
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Basic details used across receipts, inventory, and reports.
                </p>
              </div>

              <Input
                label="Business name"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                error={stepError}
                required
              />

              <Select
                label="Business type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                options={[
                  { value: 'Grocery & Provisions', label: 'Grocery & Provisions' },
                  { value: 'Convenience Kiosk', label: 'Convenience Kiosk' },
                  { value: 'Pharmacy / Health Store', label: 'Pharmacy / Health Store' },
                  { value: 'Beverages & Wholesale', label: 'Beverages & Wholesale' },
                  { value: 'General Retail', label: 'General Retail' },
                ]}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                />
                <Select
                  label="Currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  options={[
                    { value: 'NGN', label: 'Nigeria Naira (NGN / ₦)' },
                    { value: 'GHS', label: 'Ghana Cedi (GHS)' },
                    { value: 'KES', label: 'Kenya Shilling (KES)' },
                    { value: 'USD', label: 'US Dollar (USD)' },
                  ]}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Choose your operating mode
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  These are setup preferences to tailor defaults, not locked plans. You can change
                  any setting later.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {OPERATING_MODES.map((mode) => {
                  const selected = operatingMode === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => setOperatingMode(mode.value)}
                      className={`flex flex-col gap-1 rounded-[10px] border p-4 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-pale)]/50'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {mode.title}
                        </span>
                        <span
                          className={`h-4 w-4 rounded-full border ${
                            selected
                              ? 'border-[5px] border-[var(--accent)] bg-white'
                              : 'border-[var(--border-strong)]'
                          }`}
                        />
                      </div>
                      <p className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                        {mode.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Start your product catalogue
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Add a few important products now or start with an empty catalogue and add items
                  when you sell or receive stock.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {[
                  { id: 'add_now' as const, label: 'Add a few products now' },
                  { id: 'import_later' as const, label: 'Import from invoice later' },
                  { id: 'empty' as const, label: 'Start with empty catalogue' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCatalogueChoice(opt.id)}
                    className={`min-h-[44px] rounded-[8px] border px-3 py-2 text-[13px] font-medium text-left cursor-pointer ${
                      catalogueChoice === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {catalogueChoice === 'add_now' && (
                <div className="flex flex-col gap-3 pt-2">
                  {draftProducts.map((row, idx) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 sm:grid-cols-12 sm:items-end"
                    >
                      <div className="sm:col-span-5">
                        <Input
                          label={`Product ${idx + 1} name`}
                          value={row.name}
                          onChange={(e) =>
                            setDraftProducts((prev) =>
                              prev.map((p) => (p.id === row.id ? { ...p, name: e.target.value } : p))
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Select
                          label="Base unit"
                          value={row.baseUnit}
                          onChange={(e) =>
                            setDraftProducts((prev) =>
                              prev.map((p) =>
                                p.id === row.id ? { ...p, baseUnit: e.target.value } : p
                              )
                            )
                          }
                          options={[
                            { value: 'pieces', label: 'pieces' },
                            { value: 'packs', label: 'packs' },
                            { value: 'bottles', label: 'bottles' },
                            { value: 'cartons', label: 'cartons' },
                            { value: 'kg', label: 'kg' },
                          ]}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label="Opening qty (optional)"
                          type="number"
                          min="0"
                          value={row.expectedQuantity}
                          onChange={(e) =>
                            setDraftProducts((prev) =>
                              prev.map((p) =>
                                p.id === row.id ? { ...p, expectedQuantity: e.target.value } : p
                              )
                            )
                          }
                        />
                      </div>
                      <div className="flex justify-end sm:col-span-1">
                        {draftProducts.length > 1 && (
                          <IconButton
                            label="Remove product row"
                            onClick={() =>
                              setDraftProducts((prev) => prev.filter((p) => p.id !== row.id))
                            }
                          >
                            <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  ))}
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() =>
                        setDraftProducts((prev) => [
                          ...prev,
                          {
                            id: `dp_${Date.now()}`,
                            name: '',
                            baseUnit: 'pieces',
                            expectedQuantity: '',
                            price: '',
                          },
                        ])
                      }
                    >
                      Add another product
                    </Button>
                  </div>
                </div>
              )}

              {catalogueChoice !== 'add_now' && (
                <p className="rounded-[8px] bg-[var(--surface-muted)] p-3 text-[13px] text-[var(--text-secondary)]">
                  {catalogueChoice === 'import_later'
                    ? 'You can scan a supplier invoice or upload stock receipts once inside the dashboard.'
                    : 'Your dashboard will open with a short setup checklist so you can add items anytime.'}
                </p>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[20px] leading-[28px] font-semibold text-[var(--text-primary)]">
                  Review your setup
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Confirm these details to enter your Stick Smart dashboard.
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-4">
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Business name</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{businessName}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Business type</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{businessType}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Country & currency</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {country} ({currency})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Operating mode</dt>
                  <dd className="font-medium text-[var(--text-primary)]">{operatingMode}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3 text-[13px]">
                  <dt className="text-[var(--text-secondary)]">Initial products</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {catalogueChoice === 'add_now'
                      ? `${draftProducts.filter((d) => d.name.trim()).length} product(s)`
                      : 'Starting empty'}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
            <Button variant="secondary" onClick={handleBack} disabled={step === 1 || submitting}>
              Back
            </Button>
            {step < 4 ? (
              <Button variant="primary" onClick={handleNext}>
                Continue
              </Button>
            ) : (
              <Button variant="primary" onClick={handleFinish} loading={submitting}>
                Enter dashboard
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
