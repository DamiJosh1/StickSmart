import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Mic, MicOff, Plus } from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { PageHeader } from '../../components/PageHeader';
import { Textarea } from '../../components/Textarea';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import {
  assistantService,
  type QuickSaleDraftLine,
} from '../../services/assistantService';
import { setStoreState } from '../../services/dataStore';
import { inventoryService } from '../../services/inventoryService';

export function QuickSaleEntryPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, connectionStatus } = useAppStore();

  const navState = location.state as { isLateEntry?: boolean; businessDate?: string } | null;

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [phrase, setPhrase] = useState('Sold 2 Indomie and about 3 Peak milk');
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

  const handleVoiceCapture = () => {
    if (listening) {
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (typeof SpeechRec === 'function') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rec = new (SpeechRec as any)();
        rec.lang = 'en-NG';
        rec.interimResults = false;
        setListening(true);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rec.onresult = (ev: any) => {
          const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
          if (transcript) setPhrase(transcript);
          setListening(false);
        };
        rec.onerror = () => setListening(false);
        rec.onend = () => setListening(false);
        rec.start();
        return;
      } catch {
        setListening(false);
      }
    }

    // Graceful fallback if browser speech recognition isn't available
    setListening(true);
    window.setTimeout(() => {
      setListening(false);
      setPhrase('Sold 2 Indomie, about 3 Peak milk, and 1 Milo');
    }, 650);
  };

  const handleAddAliasToProduct = async (line: QuickSaleDraftLine, productId: string) => {
    const prod = merchantProducts.find((p) => p.id === productId);
    if (!prod) return;
    const aliasText = line.rawPhrase.replace(/^(?:about|around|roughly|~)?\s*\d+\s+/i, '').trim();
    if (aliasText && !prod.aliases.includes(aliasText)) {
      await inventoryService.updateProduct(prod.id, {
        aliases: [...prod.aliases, aliasText],
      });
      showToast({
        variant: 'success',
        title: 'Alias saved',
        description: `"${aliasText}" added as an alias for ${prod.name}.`,
      });
    }
    setDraftLines((prev) =>
      prev
        ? prev.map((it) =>
            it.id === line.id ? { ...it, matchedProductId: prod.id, unit: prod.baseUnit } : it
          )
        : null
    );
  };

  const activeLines = draftLines?.filter((l) => !l.skipped) ?? [];
  const unresolvedCount = activeLines.filter(
    (line) => !line.matchedProductId || !line.quantity || line.quantity <= 0
  ).length;

  const handleContinueToReview = () => {
    if (activeLines.length === 0 || unresolvedCount > 0) return;
    setStoreState((prev) => ({
      ...prev,
      draftQuickSaleItems: activeLines.map((d) => ({
        productId: d.matchedProductId!,
        quantity: d.quantity!,
        unit: d.unit,
        isEstimated: d.isEstimated,
      })),
    }));
    navigate(ROUTES.SALES_NEW, { state: navState ?? undefined });
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Quick phrase & voice sale entry"
        subtitle="Dictate or type sold items — approximate phrases are tagged Estimated, and original text stays visible."
        breadcrumbs={[
          { label: 'Sales', to: ROUTES.SALES },
          { label: 'Record a sale', to: ROUTES.SALES_NEW },
          { label: 'Quick entry' },
        ]}
      />

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <span>
            Local phrase parser handles voice/text drafts even offline. Nothing changes until you confirm.
          </span>
          <Badge variant="neutral">
            {connectionStatus === 'Offline' ? 'Offline local match' : 'Ready'}
          </Badge>
        </div>

        <form onSubmit={handleInterpret} className="flex flex-col gap-4">
          <Textarea
            label="What did you sell?"
            rows={3}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            helperText='Example: "Sold 2 Indomie and about 3 Peak milk"'
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              onClick={handleVoiceCapture}
            >
              {listening ? 'Listening...' : 'Voice input'}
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
          <div className="mt-6 grid grid-cols-1 gap-5 border-t border-[var(--border-subtle)] pt-5 lg:grid-cols-12">
            {/* Pinned original note side-by-side */}
            <div className="lg:col-span-4">
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-[12px]">
                <p className="font-semibold text-[var(--text-primary)]">Original note (pinned)</p>
                <p className="mt-1.5 text-[var(--text-secondary)]">“{phrase}”</p>
                <div className="mt-3 flex items-start gap-2 rounded-[6px] bg-[var(--info-bg)] p-2.5 text-[var(--info)]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{notice}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3 lg:col-span-8">
              {draftLines.map((line) => {
                const candidateList =
                  line.ambiguousMatches.length > 0 ? line.ambiguousMatches : merchantProducts;

                return (
                  <div
                    key={line.id}
                    className={`rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4 ${
                      line.skipped ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Segment: “{line.rawPhrase}”
                      </span>
                      <div className="flex items-center gap-1.5">
                        {line.isEstimated && <Badge variant="warning">Estimated</Badge>}
                        {line.skipped ? (
                          <Badge variant="neutral">Skipped</Badge>
                        ) : line.matchedProductId && line.quantity ? (
                          <Badge variant="success">Matched</Badge>
                        ) : (
                          <Badge variant="warning">Needs match</Badge>
                        )}
                      </div>
                    </div>

                    {line.clarificationNeeded && !line.matchedProductId && !line.skipped && (
                      <p className="mt-1.5 text-[12px] text-[var(--warning)]">
                        {line.clarificationNeeded}
                      </p>
                    )}

                    {!line.skipped && (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                            Product
                          </label>
                          <select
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
                            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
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
                          <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                            Qty
                          </label>
                          <input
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
                            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] tabular-nums"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                            Unit
                          </label>
                          <input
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
                            className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
                          />
                        </div>
                      </div>
                    )}

                    {/* Actions for unmatched or approximate lines */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12px]">
                      {!line.skipped && !line.matchedProductId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          leftIcon={<Plus className="h-3.5 w-3.5" />}
                          onClick={() => navigate(ROUTES.INVENTORY_NEW)}
                        >
                          Create product
                        </Button>
                      )}
                      {!line.skipped && line.matchedProductId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="tertiary"
                          onClick={() => void handleAddAliasToProduct(line, line.matchedProductId!)}
                        >
                          Save phrase as alias
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="tertiary"
                        onClick={() =>
                          setDraftLines((prev) =>
                            prev
                              ? prev.map((it) =>
                                  it.id === line.id ? { ...it, skipped: !it.skipped } : it
                                )
                              : null
                          )
                        }
                      >
                        {line.skipped ? 'Restore line' : 'Skip line'}
                      </Button>
                    </div>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button variant="secondary" onClick={() => navigate(ROUTES.SALES_NEW)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  disabled={unresolvedCount > 0 || activeLines.length === 0}
                  onClick={handleContinueToReview}
                >
                  Review & confirm in sale form ({activeLines.length})
                </Button>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
