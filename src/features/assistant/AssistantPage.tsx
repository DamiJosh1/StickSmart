import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Send, WifiOff } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { assistantService } from '../../services/assistantService';
import { ROUTES } from '../../routes/routes';
import { formatDateTime } from '../../utils/formatters';
import type { AssistantMessage } from '../../types';

const SUGGESTED_PROMPTS = [
  'Which products are running low?',
  'What sold most this week?',
  'What is today’s profit estimate?',
  'How much cash did we collect today?',
  'What should I reorder?',
];

export function AssistantPage() {
  const navigate = useNavigate();
  const { activeMerchant, products, sales, connectionStatus, entitlement, isReadOnly, isDemoMode } =
    useAppStore();
  const aiBlocked = !isDemoMode && (isReadOnly || entitlement.aiLimitReached);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSales = useMemo(
    () => sales.filter((s) => s.merchantId === activeMerchant.id),
    [sales, activeMerchant.id]
  );

  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: `Ask any question about ${activeMerchant.name}'s inventory, profit, sales, and expenses—or any general business or retail question. Internal platform details and sensitive secrets are strictly protected.`,
      timestamp: new Date().toISOString(),
      citations: [
        `${merchantProducts.length} product(s) tracked`,
        `${merchantSales.length} recorded sale(s)`,
      ],
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading || connectionStatus === 'Offline' || aiBlocked) return;

    const userMsg: AssistantMessage = {
      id: `user_${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setError('');
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const reply = await assistantService.askAssistant(activeMerchant.id, trimmed);
      setMessages((prev) => [...prev, reply]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process assistant request.');
    } finally {
      setLoading(false);
    }
  };

  const verifiedCount = merchantProducts.filter((p) => p.status.confidence === 'Verified').length;
  const estimatedCount = merchantProducts.filter((p) => p.status.confidence === 'Estimated').length;
  const unknownCount = merchantProducts.filter((p) => p.status.confidence === 'Unknown').length;

  return (
    <div>
      <PageHeader
        title="Sticksmartix assistant"
        subtitle="Ask questions about your business records or general retail topics. Inventory updates always require your confirmation."
      />

      {connectionStatus === 'Offline' && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Cloud assistant queries are unavailable while offline. Inventory, sales, and stocktake
            screens remain usable.
          </span>
        </div>
      )}

      {aiBlocked && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. Sticksmartix assistant requests are blocked until subscription is restored.'
              : `Monthly Sticksmartix scan allowance (${entitlement.limits.aiScansPerMonth}) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Upgrade plan
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Narrow conversation column */}
        <div className="min-[1200px]:col-span-8">
          <Card padding="none">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Suggested questions:
                </span>
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={connectionStatus === 'Offline' || loading || aiBlocked}
                    onClick={() => sendPrompt(prompt)}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--accent-pale)] disabled:opacity-50 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex max-h-[520px] flex-col gap-4 overflow-y-auto px-5 py-5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-[8px] border px-4 py-3 text-left ${
                    msg.sender === 'user'
                      ? 'border-[var(--border)] bg-[var(--app-bg)]'
                      : 'border-[var(--border)] bg-[var(--surface)]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-tertiary)]">
                    <span>{msg.sender === 'user' ? 'You' : 'Sticksmartix assistant'}</span>
                    <span>{formatDateTime(msg.timestamp)}</span>
                  </div>
                  <p className="whitespace-pre-line text-[14px] leading-[21px] text-[var(--text-primary)]">
                    {msg.text}
                  </p>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {msg.citations.map((cite) => (
                        <Badge key={cite} variant="neutral">
                          Source: {cite}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {msg.supportingLinks && msg.supportingLinks.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {msg.supportingLinks.map((link) => (
                        <Button
                          key={`${link.route}-${link.label}`}
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(link.route)}
                        >
                          <span>{link.label}</span>
                          <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      ))}
                    </div>
                  )}

                  {msg.proposedAction && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--app-bg)] px-3 py-2.5">
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        {msg.proposedAction.description}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate(msg.proposedAction!.route)}
                      >
                        <span>{msg.proposedAction.label}</span>
                        <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <p className="text-[13px] text-[var(--text-secondary)]">Thinking with Sticksmartix...</p>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="flex items-end gap-2.5 border-t border-[var(--border-subtle)] px-5 py-4"
            >
              <div className="flex-1">
                <label htmlFor="assistant-query" className="sr-only">
                  Ask Sticksmartix any question
                </label>
                <input
                  id="assistant-query"
                  value={input}
                  disabled={connectionStatus === 'Offline' || loading || aiBlocked}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about your sales, stock, profit, or any general question"
                  className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] disabled:opacity-50"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                disabled={!input.trim() || connectionStatus === 'Offline' || loading || aiBlocked}
                leftIcon={<Send className="h-4 w-4" />}
              >
                Ask
              </Button>
            </form>
          </Card>
        </div>

        {/* Right-side context panel only on wide screens */}
        <div className="hidden min-[1200px]:block min-[1200px]:col-span-4">
          <Card>
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Workspace context
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Scoped strictly to {activeMerchant.name}&apos;s live business records.
            </p>

            <dl className="mt-4 divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Products tracked</dt>
                <dd className="font-medium tabular-nums">{merchantProducts.length}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Verified stock</dt>
                <dd className="font-medium tabular-nums">{verifiedCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Estimated stock</dt>
                <dd className="font-medium tabular-nums">{estimatedCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Unknown stock</dt>
                <dd className="font-medium tabular-nums">{unknownCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Recorded sales</dt>
                <dd className="font-medium tabular-nums">{merchantSales.length}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">Sticksmartix quota left</dt>
                <dd className="font-medium tabular-nums">
                  {entitlement.aiScansRemaining} / {entitlement.limits.aiScansPerMonth}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
