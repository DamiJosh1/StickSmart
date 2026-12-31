import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  Lightbulb,
  MessageCircle,
  Printer,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { SavedVoiceOutcome, VoiceReport } from '../services/voiceService';
import { formatCurrency } from '../utils/formatters';

export interface VoiceMoneySummary {
  salesTotal: number;
  salesCount: number;
  profitTotal: number;
  hasKnownProfit: boolean;
  hasUnknownCostSale: boolean;
  expensesTotal: number;
  expensesCount: number;
  purchasesTotal: number;
  purchasesCount: number;
  restockUnits: number;
  lossUnits: number;
  lossCount: number;
  byPayment: Record<string, number>;
}

interface VoiceDailyReportProps {
  shopName: string;
  currency: string;
  detectedLanguage?: string;
  transcript: string;
  englishMeaning?: string;
  report?: VoiceReport;
  summary: VoiceMoneySummary;
  savedOutcomes: SavedVoiceOutcome[];
  compact?: boolean;
}

function moodLabel(mood: VoiceReport['businessMood']): {
  label: string;
  className: string;
  Icon: typeof TrendingUp;
} {
  if (mood === 'positive') {
    return {
      label: 'Strong day',
      className: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30',
      Icon: TrendingUp,
    };
  }
  if (mood === 'caution') {
    return {
      label: 'Needs attention',
      className: 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/30',
      Icon: AlertTriangle,
    };
  }
  if (mood === 'mixed') {
    return {
      label: 'Mixed activity',
      className: 'bg-amber-500/10 text-amber-700 border-amber-500/30',
      Icon: TrendingDown,
    };
  }
  return {
    label: 'Daily update',
    className: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
    Icon: FileText,
  };
}

export function VoiceDailyReport({
  shopName,
  currency,
  detectedLanguage,
  transcript,
  englishMeaning,
  report,
  summary,
  savedOutcomes,
  compact = false,
}: VoiceDailyReportProps) {
  const [copiedFull, setCopiedFull] = useState(false);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);

  const creditTotal = summary.byPayment['Credit / unpaid'] ?? 0;
  const collectedSalesTotal = Math.max(0, summary.salesTotal - creditTotal);
  const netCashAfterOutflows = collectedSalesTotal - summary.expensesTotal - summary.purchasesTotal;

  const hasSavedMoneyOrStock = savedOutcomes.length > 0;

  const whatsappText = useMemo(() => {
    const today = new Date().toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const lines: string[] = [`${shopName} Daily Report (${today})`];
    if (report?.headline) {
      lines.push(report.headline);
    }
    if (hasSavedMoneyOrStock) {
      lines.push('');
      if (summary.salesCount > 0) {
        lines.push(`Sales recorded: ${formatCurrency(summary.salesTotal, currency)}`);
        const payParts = Object.entries(summary.byPayment).map(
          ([pm, amt]) => `${pm}: ${formatCurrency(amt, currency)}`
        );
        if (payParts.length > 0) {
          lines.push(`Payments: ${payParts.join(' | ')}`);
        }
        if (summary.hasKnownProfit) {
          lines.push(`Profit (from cost): ${formatCurrency(summary.profitTotal, currency)}`);
        }
      }
      if (summary.expensesCount > 0) {
        lines.push(`Expenses: ${formatCurrency(summary.expensesTotal, currency)}`);
      }
      if (summary.purchasesCount > 0) {
        lines.push(
          `Restock added: +${summary.restockUnits} unit(s)${
            summary.purchasesTotal > 0 ? ` (${formatCurrency(summary.purchasesTotal, currency)})` : ''
          }`
        );
      }
      if (summary.lossCount > 0) {
        lines.push(`Stock loss: -${summary.lossUnits} unit(s)`);
      }
      if (summary.salesCount > 0 || summary.expensesCount > 0 || summary.purchasesCount > 0) {
        lines.push(`Net cash left from this note: ${formatCurrency(netCashAfterOutflows, currency)}`);
      }
    }
    if (report?.shareableWhatsappNote) {
      lines.push('', report.shareableWhatsappNote);
    } else if (report?.cashflowNarrative) {
      lines.push('', report.cashflowNarrative);
    } else if (englishMeaning || transcript) {
      lines.push('', englishMeaning || transcript);
    }
    if (report?.actionItems && report.actionItems.length > 0) {
      lines.push('', 'Next steps:');
      report.actionItems.forEach((item) => lines.push(`- ${item}`));
    }
    return lines.join('\n').replace(/\u2014/g, ', ');
  }, [
    shopName,
    currency,
    report,
    hasSavedMoneyOrStock,
    summary,
    netCashAfterOutflows,
    englishMeaning,
    transcript,
  ]);

  const fullReportText = useMemo(() => {
    const sections: string[] = [whatsappText];
    if (report?.keyHighlights && report.keyHighlights.length > 0) {
      sections.push('', 'Key highlights:', ...report.keyHighlights.map((h) => `- ${h}`));
    }
    if (report?.watchouts && report.watchouts.length > 0) {
      sections.push('', 'Watch-outs:', ...report.watchouts.map((w) => `- ${w}`));
    }
    if (report?.customerFollowUps && report.customerFollowUps.length > 0) {
      sections.push(
        '',
        'People & suppliers mentioned:',
        ...report.customerFollowUps.map((f) => `- ${f.name}: ${f.note}`)
      );
    }
    sections.push('', `Original note: "${transcript}"`);
    return sections.join('\n').replace(/\u2014/g, ', ');
  }, [whatsappText, report, transcript]);

  const handleCopy = async (text: string, which: 'full' | 'whatsapp') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'full') {
        setCopiedFull(true);
        setTimeout(() => setCopiedFull(false), 2000);
      } else {
        setCopiedWhatsapp(true);
        setTimeout(() => setCopiedWhatsapp(false), 2000);
      }
    } catch {
      // Clipboard API may be blocked in some embedded webviews
    }
  };

  if (!report && !hasSavedMoneyOrStock) {
    return null;
  }

  const mood = moodLabel(report?.businessMood ?? 'neutral');
  const MoodIcon = mood.Icon;

  if (compact) {
    return (
      <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                Daily shop report
              </span>
              {report?.businessMood && (
                <span
                  className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium ${mood.className}`}
                >
                  <MoodIcon className="h-3 w-3" />
                  {mood.label}
                </span>
              )}
            </div>
            {report?.headline && (
              <h3 className="mt-1 text-[15px] font-semibold text-[var(--text-primary)]">
                {report.headline}
              </h3>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(whatsappText, 'whatsapp')}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
          >
            {copiedWhatsapp ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <MessageCircle className="h-3.5 w-3.5 text-[var(--accent)]" />
                Copy WhatsApp
              </>
            )}
          </button>
        </div>

        {report?.cashflowNarrative && (
          <p className="mt-2 text-[12px] leading-[19px] text-[var(--text-secondary)]">
            {report.cashflowNarrative}
          </p>
        )}

        {report?.keyHighlights && report.keyHighlights.length > 0 && (
          <ul className="mt-2.5 space-y-1 text-[12px] text-[var(--text-primary)]">
            {report.keyHighlights.slice(0, 3).map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}

        {report?.actionItems && report.actionItems.length > 0 && (
          <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Next step:</strong> {report.actionItems[0]}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--accent)]/30 bg-[var(--surface)] shadow-sm">
      {/* Executive Header */}
      <div className="border-b border-[var(--border)] bg-[var(--accent-pale)]/45 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="w-full min-w-0 sm:flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                Daily shop report
              </span>
              {report?.businessMood && (
                <span
                  className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${mood.className}`}
                >
                  <MoodIcon className="h-3.5 w-3.5" />
                  {mood.label}
                </span>
              )}
              {detectedLanguage && (
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  From {detectedLanguage} note
                </span>
              )}
            </div>
            <h2
              className="mt-1.5 text-[20px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-[22px]"
              style={{ fontFamily: 'Outfit, sans-serif' }}
            >
              {report?.headline || 'Your daily shop breakdown'}
            </h2>
            {report?.cashflowNarrative && (
              <p className="mt-2 max-w-2xl text-[14px] leading-[22px] text-[var(--text-secondary)]">
                {report.cashflowNarrative}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button
              type="button"
              onClick={() => void handleCopy(whatsappText, 'whatsapp')}
              className="inline-flex items-center gap-1.5 rounded-[9px] bg-[var(--accent)] px-3.5 py-2 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 cursor-pointer"
            >
              {copiedWhatsapp ? <Check className="h-3.5 w-3.5" /> : <MessageCircle className="h-3.5 w-3.5" />}
              {copiedWhatsapp ? 'Copied for WhatsApp' : 'Copy for WhatsApp'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy(fullReportText, 'full')}
              className="inline-flex items-center gap-1.5 rounded-[9px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
            >
              {copiedFull ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <ClipboardCopy className="h-3.5 w-3.5" />
              )}
              {copiedFull ? 'Copied' : 'Copy full report'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-[9px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
          </div>
        </div>
      </div>

      {/* Real Numbers KPI Strip (only computed from saved records) */}
      {hasSavedMoneyOrStock && (
        <div className="grid grid-cols-2 gap-px border-b border-[var(--border)] bg-[var(--border)] sm:grid-cols-4">
          {summary.salesCount > 0 && (
            <div className="bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Money in (Sales)</p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">
                +{formatCurrency(summary.salesTotal, currency)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {Object.entries(summary.byPayment)
                  .map(([pm, amt]) => `${pm}: ${formatCurrency(amt, currency)}`)
                  .join(' · ')}
              </p>
            </div>
          )}

          {summary.salesCount > 0 && (
            <div className="bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Profit (goods sold)</p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums text-emerald-700">
                {summary.hasKnownProfit ? formatCurrency(summary.profitTotal, currency) : 'Set cost price'}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {summary.hasUnknownCostSale
                  ? 'Add missing cost prices for full profit'
                  : 'Selling price minus cost price'}
              </p>
            </div>
          )}

          {summary.expensesCount > 0 && (
            <div className="bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Expenses deducted</p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums text-amber-700">
                -{formatCurrency(summary.expensesTotal, currency)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                Removed from Money left
              </p>
            </div>
          )}

          {summary.purchasesCount > 0 && (
            <div className="bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Restock / goods bought</p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums text-[var(--accent)]">
                {summary.purchasesTotal > 0
                  ? formatCurrency(summary.purchasesTotal, currency)
                  : `+${summary.restockUnits} unit(s)`}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                +{summary.restockUnits} unit(s) added to shelf
              </p>
            </div>
          )}

          {(summary.salesCount > 0 || summary.expensesCount > 0 || summary.purchasesCount > 0) && (
            <div className="bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Net cash left (this note)
              </p>
              <p
                className={`mt-1 text-[18px] font-semibold tabular-nums ${
                  netCashAfterOutflows >= 0 ? 'text-emerald-700' : 'text-[var(--danger)]'
                }`}
              >
                {formatCurrency(netCashAfterOutflows, currency)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {creditTotal > 0
                  ? `Excludes ${formatCurrency(creditTotal, currency)} unpaid credit`
                  : 'Collected sales minus expenses & restock'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Detailed Insights Grid */}
      <div className="grid grid-cols-1 gap-5 p-5 sm:p-6 md:grid-cols-2">
        {report?.keyHighlights && report.keyHighlights.length > 0 && (
          <div>
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Key highlights
            </h3>
            <ul className="mt-2.5 space-y-2 text-[13px] leading-[20px] text-[var(--text-primary)]">
              {report.keyHighlights.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {report?.actionItems && report.actionItems.length > 0 && (
          <div>
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Recommended next steps
            </h3>
            <ul className="mt-2.5 space-y-2 text-[13px] leading-[20px] text-[var(--text-primary)]">
              {report.actionItems.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-pale)] text-[10px] font-bold text-[var(--accent)]">
                    {idx + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {report?.watchouts && report.watchouts.length > 0 && (
          <div className="rounded-[10px] border border-amber-500/30 bg-amber-500/5 p-3.5">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              Watch-outs &amp; reminders
            </h3>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-[19px] text-[var(--text-primary)]">
              {report.watchouts.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>
        )}

        {report?.customerFollowUps && report.customerFollowUps.length > 0 && (
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
              People &amp; suppliers mentioned
            </h3>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-[19px] text-[var(--text-primary)]">
              {report.customerFollowUps.map((person, idx) => (
                <li key={idx}>
                  <strong className="font-semibold">{person.name}:</strong> {person.note}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Shareable WhatsApp Preview + Next Voice Tip */}
      <div className="space-y-3 border-t border-[var(--border)] bg-[var(--app-bg)]/60 p-5 sm:p-6">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <MessageCircle className="h-3.5 w-3.5 text-[var(--accent)]" />
              Ready-to-send WhatsApp summary
            </h3>
            <button
              type="button"
              onClick={() => void handleCopy(whatsappText, 'whatsapp')}
              className="text-[12px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              {copiedWhatsapp ? 'Copied' : 'Copy text'}
            </button>
          </div>
          <pre className="mt-2 whitespace-pre-wrap rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3.5 font-sans text-[12px] leading-[19px] text-[var(--text-primary)]">
            {whatsappText}
          </pre>
        </div>

        {report?.nextVoiceTip && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>
              <strong className="text-[var(--text-primary)]">Next voice note tip:</strong>{' '}
              {report.nextVoiceTip}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
