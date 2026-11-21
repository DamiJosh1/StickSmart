import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Mic, MicOff } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Textarea } from '../../components/Textarea';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import {
  assistantService,
  type QuickSaleDraftLine,
} from '../../services/assistantService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';

export function QuickSaleEntryPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, connectionStatus } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [phrase, setPhrase] = useState('Sold 2 Indomie and 1 Peak milk');
  const [interpreting, setInterpreting] = useState(false);
  const [listening, setListening] = useState(false);
  const [draftLines, setDraftLines] = useState<QuickSaleDraftLine[] | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleInterpret = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    if (!phrase.trim()) {
      setError('Enter a short phrase describing what was sold.');
      return;
    }
    setInterpreting(true);
    try {
      const res = await assistantService.interpretQuickSale(activeMerchant.id, phrase);
      setDraftLines(res.lines);
      setNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to interpret phrase.');
    } finally {
      setInterpreting(false);
    }
  };

  const handleSimulatedVoice = () => {
    if (listening) {
      setListening(false);
      return;
    }
    setListening(true);
    window.setTimeout(() => {
      setListening(false);
      setPhrase('Sold 2 Indomie and 1 Peak milk');
    }, 800);
  };

  const unresolvedCount =
    draftLines?.filter(
      (line) => !line.matchedProductId || !line.quantity || line.quantity <= 0
    ).length ?? 0;

  const handleContinueToReview = () => {
    if (!draftLines || unresolvedCount > 0) return;
    setStoreState((prev) => ({
      ...prev,
      draftQuickSaleItems: draftLines.map((d) => ({
        productId: d.matchedProductId!,
        quantity: d.quantity!,
        unit: d.unit,
      })),
    }));
    navigate(ROUTES.SALES_NEW);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Quick sale entry"
        subtitle="Type or dictate a short sale phrase to pre-fill an editable sale draft."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Record a sale', to: ROUTES.SALES_NEW },
          { label: 'Quick entry' },
        ]}
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <span>
            Prototype mode: phrase parsing uses simulated local matching rather than a live AI
            connection.
          </span>
          <Badge variant="neutral">
            {connectionStatus === 'Offline' ? 'Offline local match' : 'Prototype'}
          </Badge>
        </div>

        <form onSubmit={handleInterpret} className="flex flex-col gap-4">
          <Textarea
            label="What did you sell?"
            rows={3}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            helperText="Example: Sold 2 Indomie and 1 Peak milk"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              onClick={handleSimulatedVoice}
            >
              {listening ? 'Listening (simulated)...' : 'Voice input (optional)'}
            </Button>

            <Button type="submit" variant="primary" loading={interpreting}>
              Interpret draft
            </Button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[8px] bg-[var(--danger-bg)] px-3 py-2 text-[13px] text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        {draftLines && (
          <div className="mt-6 border-t border-[var(--border-subtle)] pt-5">
            <div className="mb-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">Original phrase: </span>
              “{phrase}”
            </div>
            <div className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--info)]/30 bg-[var(--info-bg)] px-3.5 py-2.5 text-[13px] text-[var(--info)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>

            <div className="flex flex-col gap-3">
              {draftLines.map((line) => {
                const candidateList =
                  line.ambiguousMatches.length > 0 ? line.ambiguousMatches : merchantProducts;

                return (
                  <div
                    key={line.id}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Parsed phrase: “{line.rawPhrase}”
                      </span>
                      {line.matchedProductId && line.quantity ? (
                        <Badge variant="success">Matched</Badge>
                      ) : (
                        <Badge variant="warning">Clarification needed</Badge>
                      )}
                    </div>

                    {line.clarificationNeeded && !line.matchedProductId && (
                      <p className="mt-1.5 text-[13px] text-[var(--warning)]">
                        {line.clarificationNeeded}
                      </p>
                    )}

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <label
                          htmlFor={`ql-prod-${line.id}`}
                          className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]"
                        >
                          {line.ambiguousMatches.length > 0
                            ? 'Choose exact product'
                            : 'StickSmart product'}
                        </label>
                        <select
                          id={`ql-prod-${line.id}`}
                          value={line.matchedProductId ?? ''}
                          onChange={(e) => {
                            const selected = merchantProducts.find((p) => p.id === e.target.value);
                            setDraftLines((prev) =>
                              prev
                                ? prev.map((item) =>
                                    item.id === line.id
                                      ? {
                                          ...item,
                                          matchedProductId: selected?.id ?? null,
                                          unit: selected?.baseUnit ?? item.unit,
                                        }
                                      : item
                                  )
                                : null
                            );
                          }}
                          className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                        >
                          <option value="">Select exact product...</option>
                          {candidateList.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.baseUnit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`ql-qty-${line.id}`}
                          className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]"
                        >
                          Quantity
                        </label>
                        <input
                          id={`ql-qty-${line.id}`}
                          type="number"
                          min="1"
                          value={line.quantity ?? ''}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev
                                ? prev.map((item) =>
                                    item.id === line.id
                                      ? {
                                          ...item,
                                          quantity: e.target.value ? Number(e.target.value) : null,
                                        }
                                      : item
                                  )
                                : null
                            )
                          }
                          className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] tabular-nums"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`ql-unit-${line.id}`}
                          className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]"
                        >
                          Unit
                        </label>
                        <input
                          id={`ql-unit-${line.id}`}
                          value={line.unit}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev
                                ? prev.map((item) =>
                                    item.id === line.id ? { ...item, unit: e.target.value } : item
                                  )
                                : null
                            )
                          }
                          className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <Button variant="secondary" onClick={() => navigate(ROUTES.SALES_NEW)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={unresolvedCount > 0 || draftLines.length === 0}
                onClick={handleContinueToReview}
              >
                Review & confirm in sale form
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
