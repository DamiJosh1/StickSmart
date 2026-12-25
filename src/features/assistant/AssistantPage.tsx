import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Mic, RefreshCw, Send, WifiOff } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { VoiceNoteModal } from '../../components/VoiceNoteModal';
import { useAppStore } from '../../hooks/useAppStore';
import { getLanguageDisplayName, t } from '../../i18n/language';
import { assistantService } from '../../services/assistantService';
import { getMerchantDailyBusiness } from '../../services/calculatorService';
import { ROUTES } from '../../routes/routes';
import { formatDateTime } from '../../utils/formatters';
import { computeStockValuation, formatMaybeMaskedKobo } from '../../utils/stockValuation';
import type { AssistantMessage } from '../../types';

export function AssistantPage() {
  const navigate = useNavigate();
  const {
    user,
    activeMerchant,
    products,
    sales,
    connectionStatus,
    entitlement,
    isReadOnly,
    isDemoMode,
    balancesHidden,
    language,
  } = useAppStore();
  const aiBlocked = !isDemoMode && (isReadOnly || entitlement.aiLimitReached);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSales = useMemo(
    () => sales.filter((s) => s.merchantId === activeMerchant.id),
    [sales, activeMerchant.id]
  );
  const stockValuation = useMemo(
    () => computeStockValuation(merchantProducts),
    [merchantProducts]
  );
  const todayCalc = useMemo(
    () => getMerchantDailyBusiness({ merchantId: activeMerchant.id, range: { preset: 'today' } }),
    [activeMerchant.id, sales]
  );

  const firstName = user?.name?.trim().split(' ')[0] || 'friend';
  const welcomeText = useMemo(
    () =>
      language === 'pidgin'
        ? `How far ${firstName}! Good to see you. Talk to me about anything at all, whether na business ideas, life gist, jokes, or your shop. Wetin dey your mind today?`
        : language === 'simple_ng'
        ? `Hey ${firstName}! Good to have you here. You can talk to me about anything: business growth, money, life advice, or your shop. What is on your mind today?`
        : `Hey ${firstName}! Good to see you. We can talk about anything: growing your business, creative ideas, life, tough decisions, or checking in on your shop. What's on your mind?`,
    [language, firstName]
  );

  const suggestedPrompts = useMemo(
    () => [
      t(language, 'asst.prompt1'),
      t(language, 'asst.prompt2'),
      t(language, 'asst.prompt3'),
      t(language, 'asst.prompt4'),
      t(language, 'asst.prompt5'),
      t(language, 'asst.prompt6'),
    ],
    [language]
  );

  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: welcomeText,
      timestamp: new Date().toISOString(),
      citations: [],
    },
  ]);

  useEffect(() => {
    setMessages((prev) =>
      prev.map((m) => (m.id === 'welcome' ? { ...m, text: welcomeText } : m))
    );
  }, [welcomeText]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading, error]);

  const sendPrompt = async (promptText: string, options?: { isRetry?: boolean }) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading || connectionStatus === 'Offline' || aiBlocked) return;

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        text: m.text,
      }));

    setError('');
    setLastFailedPrompt('');
    if (!options?.isRetry) {
      const userMsg: AssistantMessage = {
        id: `user_${Date.now()}`,
        sender: 'user',
        text: trimmed,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
    }
    setLoading(true);

    try {
      const reply = await assistantService.askAssistant(activeMerchant.id, trimmed, {
        language,
        history: historyPayload,
      });
      setMessages((prev) => [...prev, reply]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not get a reply right now. Please tap Retry.'
      );
      setLastFailedPrompt(trimmed);
    } finally {
      setLoading(false);
    }
  };

  const verifiedCount = merchantProducts.filter((p) => p.status.confidence === 'Verified').length;
  const estimatedCount = merchantProducts.filter((p) => p.status.confidence === 'Estimated').length;
  const unknownCount = merchantProducts.filter((p) => p.status.confidence === 'Unknown').length;

  return (
    <div>
      <PageHeader title={t(language, 'asst.title')} subtitle={t(language, 'asst.subtitle')} />

      {connectionStatus === 'Offline' && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t(language, 'asst.offlineNotice')}</span>
        </div>
      )}

      {aiBlocked && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. Sticksmartix assistant requests are paused until subscription is restored.'
              : `Monthly Sticksmartix question allowance (${entitlement.limits.aiScansPerMonth}) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Upgrade plan
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 min-[1200px]:grid-cols-12">
        {/* Conversation column */}
        <div className="min-[1200px]:col-span-8">
          <Card padding="none">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t(language, 'asst.suggestedLabel')}
                </span>
                {suggestedPrompts.map((prompt) => (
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

            <div
              ref={chatScrollRef}
              className="flex max-h-[520px] flex-col gap-3.5 overflow-y-auto px-3.5 py-4 scroll-smooth sm:gap-4 sm:px-5 sm:py-5"
            >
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
                    <span>
                      {msg.sender === 'user' ? t(language, 'asst.you') : t(language, 'asst.name')}
                    </span>
                    <span>{formatDateTime(msg.timestamp)}</span>
                  </div>
                  <p className="whitespace-pre-line text-[14px] leading-[21px] text-[var(--text-primary)]">
                    {msg.text}
                  </p>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {msg.citations.map((cite) => (
                        <Badge key={cite} variant="neutral">
                          {t(language, 'asst.sourcePrefix')} {cite}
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
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--text-secondary)]"
                >
                  <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)]" />
                  <span>{t(language, 'asst.thinking')}</span>
                </div>
              )}
              {error && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                  {lastFailedPrompt && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => void sendPrompt(lastFailedPrompt, { isRetry: true })}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="flex items-end gap-2 border-t border-[var(--border-subtle)] px-3.5 py-3 sm:gap-2.5 sm:px-5 sm:py-4"
            >
              <div className="min-w-0 flex-1">
                <label htmlFor="assistant-query" className="sr-only">
                  {t(language, 'asst.placeholder')}
                </label>
                <input
                  id="assistant-query"
                  value={input}
                  disabled={connectionStatus === 'Offline' || loading || aiBlocked}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={t(language, 'asst.placeholder')}
                  className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] disabled:opacity-50"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                disabled={connectionStatus === 'Offline' || loading || aiBlocked}
                onClick={() => navigate(ROUTES.VOICE_NOTES)}
                aria-label="Open Voice notes tab"
                title="Open Voice notes tab (Yoruba, Pidgin, or English)"
              >
                <Mic className="h-4 w-4 text-[var(--accent)]" />
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!input.trim() || connectionStatus === 'Offline' || loading || aiBlocked}
                leftIcon={<Send className="h-4 w-4" />}
              >
                {t(language, 'asst.askBtn')}
              </Button>
            </form>
          </Card>
        </div>

        {/* Right-side live account context panel */}
        <div className="hidden min-[1200px]:block min-[1200px]:col-span-4">
          <Card>
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {t(language, 'asst.contextTitle')}
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Scoped strictly to {activeMerchant.name}&apos;s live records.
            </p>

            <dl className="mt-4 divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextStockWorth')}</dt>
                <dd className="font-semibold tabular-nums text-[var(--accent)]">
                  {formatMaybeMaskedKobo(
                    stockValuation.primaryValueKobo,
                    activeMerchant.currency,
                    balancesHidden,
                    { incompleteLabel: t(language, 'topbar.notSet') }
                  )}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextCredit')}</dt>
                <dd className="font-medium tabular-nums">
                  {formatMaybeMaskedKobo(
                    todayCalc.outstandingCreditKobo,
                    activeMerchant.currency,
                    balancesHidden
                  )}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextProducts')}</dt>
                <dd className="font-medium tabular-nums">{merchantProducts.length}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextVerified')}</dt>
                <dd className="font-medium tabular-nums">{verifiedCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextEstimated')}</dt>
                <dd className="font-medium tabular-nums">{estimatedCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextUnknown')}</dt>
                <dd className="font-medium tabular-nums">{unknownCount}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextSales')}</dt>
                <dd className="font-medium tabular-nums">{merchantSales.length}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextLanguage')}</dt>
                <dd className="font-medium text-[var(--accent)]">
                  {getLanguageDisplayName(language)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[var(--text-secondary)]">{t(language, 'asst.contextQuota')}</dt>
                <dd className="font-medium tabular-nums">
                  {entitlement.aiScansRemaining} / {entitlement.limits.aiScansPerMonth}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>

      <VoiceNoteModal
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        mode="assistant"
        onSendQuestionToAssistant={(prompt) => {
          void sendPrompt(prompt);
        }}
      />
    </div>
  );
}
