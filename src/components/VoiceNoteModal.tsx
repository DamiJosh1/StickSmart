import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  Mic,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useToast } from '../app/ToastContext';
import { useAppStore } from '../hooks/useAppStore';
import { ROUTES } from '../routes/routes';
import { getStoreState } from '../services/dataStore';
import {
  analyzeVoiceAudio,
  enrichVoiceEntriesWithProducts,
  isVoiceEntryReadyToAutoSave,
  pickSupportedAudioMimeType,
  saveVoiceEntryToRecords,
  type SavedVoiceOutcome,
  type VoiceAnalyzeResponse,
  type VoiceParsedEntry,
} from '../services/voiceService';
import { formatCurrency } from '../utils/formatters';
import type {
  ExpenseCategory,
  MoneyChannel,
  MoneyEntryType,
  PaymentMethod,
  PurchaseFundingSource,
  StockLossReason,
} from '../types';
import { getVoiceAllowanceForPlan } from '../shared/monetization';
import { MONEY_ENTRY_LABELS } from '../services/moneyService';
import { Button } from './Button';
import { Modal } from './Modal';
import { VoiceDailyReport } from './VoiceDailyReport';

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Transportation',
  'Fuel',
  'Electricity',
  'Packaging',
  'Rent',
  'Staff-related operating costs',
  'Repairs',
  'Other',
];

const STOCK_LOSS_REASONS: StockLossReason[] = [
  'Damaged',
  'Expired',
  'Spoiled',
  'Missing',
  'Used internally',
];

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'Transfer', 'POS', 'Credit / unpaid', 'Other'];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const AUTOSAVE_STORAGE_KEY = 'sticksmart_voice_autosave_v2';

interface DraftEntryState {
  id: string;
  entry: VoiceParsedEntry;
  saved: boolean;
  saving: boolean;
  saveError?: string;
  outcome?: SavedVoiceOutcome;
}

export interface VoiceNoteModalProps {
  open: boolean;
  onClose: () => void;
  /** Optional callback when the user speaks a question or wants transcript routed back (e.g. AssistantPage or QuickSaleEntryPage). */
  onTranscriptReady?: (result: VoiceAnalyzeResponse) => void;
  onSendQuestionToAssistant?: (prompt: string) => void;
  mode?: 'smart_route' | 'sale_phrase' | 'assistant';
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceNoteModal({
  open,
  onClose,
  onTranscriptReady,
  onSendQuestionToAssistant,
  mode = 'smart_route',
}: VoiceNoteModalProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    activeMerchant,
    products,
    language,
    connectionStatus,
    entitlement,
    effectiveSubscription,
    isSuperAdmin,
  } = useAppStore();

  const voiceAllowance = useMemo(
    () =>
      getVoiceAllowanceForPlan({
        planId: entitlement.planId,
        interval: effectiveSubscription?.preferredInterval ?? 'monthly',
        isTrialing: entitlement.isTrialing,
        isPaidActive: entitlement.isPaidActive,
        isSuperAdmin,
      }),
    [
      entitlement.planId,
      entitlement.isTrialing,
      entitlement.isPaidActive,
      effectiveSubscription?.preferredInterval,
      isSuperAdmin,
    ]
  );
  const maxRecordSeconds = Math.max(60, voiceAllowance.maxSecondsPerClip || 180);
  const maxTimerLabel = formatTimer(maxRecordSeconds);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [stage, setStage] = useState<'idle' | 'recording' | 'analyzing' | 'review'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(16).fill(0.14));
  const [error, setError] = useState('');
  const [result, setResult] = useState<VoiceAnalyzeResponse | null>(null);
  const [drafts, setDrafts] = useState<DraftEntryState[]>([]);
  const [autoSavingNow, setAutoSavingNow] = useState(false);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
      return saved === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, String(autoSaveEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [autoSaveEnabled]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupAudio = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      cancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      cleanupAudio();
      setStage('idle');
      setSeconds(0);
      setError('');
      setLevels(Array(16).fill(0.14));
    }
  }, [open]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      cleanupAudio();
    };
  }, []);

  const processBlob = async (blob: Blob, mimeType: string, fileName?: string) => {
    if (connectionStatus === 'Offline') {
      setError('You are offline right now. Connect to the internet so I can transcribe your voice note.');
      setStage('idle');
      return;
    }
    setStage('analyzing');
    setError('');
    try {
      const analyzed = await analyzeVoiceAudio({
        merchantId: activeMerchant.id,
        audioBlob: blob,
        mimeType,
        fileName,
        language,
        products: merchantProducts,
      });

      if (!analyzed.hasSpeech || (!analyzed.transcript && analyzed.entries.length === 0)) {
        setError('I could not hear clear speech in that recording. Please speak closer to the mic and try again.');
        setStage('idle');
        return;
      }

      const enrichedEntries = enrichVoiceEntriesWithProducts(analyzed.entries, merchantProducts);
      const enrichedResult: VoiceAnalyzeResponse = { ...analyzed, entries: enrichedEntries };
      const initialDrafts: DraftEntryState[] = enrichedEntries.map((entry, idx) => ({
        id: `vn_${Date.now()}_${idx}`,
        entry,
        saved: false,
        saving: false,
      }));

      setResult(enrichedResult);
      setDrafts(initialDrafts);
      setStage('review');
      onTranscriptReady?.(enrichedResult);

      if (autoSaveEnabled && mode === 'smart_route' && initialDrafts.length > 0) {
        setAutoSavingNow(true);
        let savedCount = 0;
        const savedIds = new Set<string>();
        const getLatestProducts = () =>
          getStoreState().products.filter((p) => p.merchantId === activeMerchant.id);

        const purchaseDrafts = initialDrafts.filter(
          (d) =>
            d.entry.type === 'purchase' &&
            isVoiceEntryReadyToAutoSave(d.entry, getLatestProducts())
        );
        for (const item of purchaseDrafts) {
          const ok = await saveSingleDraft(item, enrichedResult, true, getLatestProducts());
          if (ok) {
            savedCount += 1;
            savedIds.add(item.id);
          }
        }

        const freshProducts = getLatestProducts();
        const reEnrichedEntries = enrichVoiceEntriesWithProducts(
          initialDrafts.map((d) => d.entry),
          freshProducts
        );
        const updatedDrafts: DraftEntryState[] = initialDrafts.map((d, idx) => ({
          ...d,
          entry: savedIds.has(d.id) ? d.entry : reEnrichedEntries[idx],
        }));

        setDrafts((prev) =>
          prev.map((d) => {
            if (d.saved || savedIds.has(d.id)) return d;
            const match = updatedDrafts.find((u) => u.id === d.id);
            return match ? { ...d, entry: match.entry } : d;
          })
        );

        const remainingReady = updatedDrafts.filter(
          (d) => !savedIds.has(d.id) && isVoiceEntryReadyToAutoSave(d.entry, freshProducts)
        );
        for (const item of remainingReady) {
          const ok = await saveSingleDraft(item, enrichedResult, true, getLatestProducts());
          if (ok) savedCount += 1;
        }

        setAutoSavingNow(false);
        if (savedCount > 0) {
          showToast({
            variant: 'success',
            title: `${savedCount} record${savedCount === 1 ? '' : 's'} saved automatically`,
            description: 'Balances, profit, expenses, and shelf stock are updated.',
          });
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not process that voice note. Please try again.'
      );
      setStage('idle');
    }
  };

  const startRecording = async () => {
    setError('');
    cancelledRef.current = false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setError(
        'Live microphone recording is not available in this browser view. Tap "Upload voice note" below to pick an audio recording from your phone.'
      );
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setError(
        'This browser does not support voice recording here. Tap "Upload voice note" below to send an audio clip instead.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;

      const preferredMime = pickSupportedAudioMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      } catch {
        try {
          recorder = preferredMime
            ? new MediaRecorder(stream, { mimeType: preferredMime })
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
      }

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const usedMime = recorder.mimeType || preferredMime || 'audio/webm';
        const finalBlob = new Blob(chunksRef.current, { type: usedMime });
        cleanupAudio();
        if (cancelledRef.current) {
          setStage('idle');
          setSeconds(0);
          return;
        }
        if (finalBlob.size < 180) {
          setError('That recording was too short. Please tap Record and speak clearly for at least 1 second.');
          setStage('idle');
          return;
        }
        void processBlob(finalBlob, usedMime);
      };

      // Live audio waveform analyser (smooth feedback so users KNOW it is listening)
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(dataArray);
            const bars = Array.from({ length: 16 }).map((_, i) => {
              const v = dataArray[i % dataArray.length] ?? 0;
              return Math.max(0.14, Math.min(1, v / 210));
            });
            setLevels(bars);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        // Waveform visual is optional; recording continues cleanly
      }

      recorder.start(250);
      setSeconds(0);
      setStage('recording');

      timerRef.current = setInterval(() => {
        setSeconds((prev) => {
          const next = prev + 1;
          if (next >= maxRecordSeconds) {
            try {
              recorder.stop();
            } catch {
              // Ignore
            }
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      cleanupAudio();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError(
          'Microphone permission was blocked. Allow microphone access in your browser settings, or tap "Upload voice note" below to send an audio file.'
        );
      } else if (name === 'NotFoundError') {
        setError('No microphone was found on this device. You can upload an audio recording instead.');
      } else {
        setError(
          'Could not start microphone recording here. Tap "Upload voice note" below to send an audio clip from your phone.'
        );
      }
      setStage('idle');
    }
  };

  const stopRecording = () => {
    cancelledRef.current = false;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupAudio();
        setStage('idle');
      }
    }
  };

  const cancelRecording = () => {
    cancelledRef.current = true;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupAudio();
        setStage('idle');
      }
    } else {
      cleanupAudio();
      setStage('idle');
    }
    setSeconds(0);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Audio file is too large (max 10 MB). Please choose a shorter recording.');
      return;
    }
    void processBlob(file, file.type || '', file.name);
  };

  const updateDraft = (id: string, updater: (prev: VoiceParsedEntry) => VoiceParsedEntry) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, entry: updater(d.entry), saveError: undefined } : d))
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const saveSingleDraft = async (
    item: DraftEntryState,
    resultOverride?: VoiceAnalyzeResponse | null,
    isAutoSave = false,
    productsOverride?: typeof merchantProducts
  ): Promise<boolean> => {
    if (item.saved || item.saving) return item.saved;

    setDrafts((prev) =>
      prev.map((d) => (d.id === item.id ? { ...d, saving: true, saveError: undefined } : d))
    );

    const activeResult = resultOverride ?? result;
    const activeProducts =
      productsOverride ?? getStoreState().products.filter((p) => p.merchantId === activeMerchant.id);
    try {
      const outcome = await saveVoiceEntryToRecords({
        merchantId: activeMerchant.id,
        timezone: activeMerchant.timezone,
        products: activeProducts,
        entry: item.entry,
        detectedLanguage: activeResult?.detectedLanguage,
        transcript: activeResult?.transcript,
        englishMeaning: activeResult?.englishMeaning,
        autoSaved: isAutoSave,
      });
      if (!outcome) {
        setDrafts((prev) =>
          prev.map((d) => (d.id === item.id ? { ...d, saving: false } : d))
        );
        return false;
      }

      setDrafts((prev) =>
        prev.map((d) =>
          d.id === item.id ? { ...d, saving: false, saved: true, outcome } : d
        )
      );
      return true;
    } catch (err) {
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === item.id
            ? {
                ...d,
                saving: false,
                saveError: err instanceof Error ? err.message : 'Could not save this record.',
              }
            : d
        )
      );
      return false;
    }
  };

  const savableDrafts = drafts.filter(
    (d) =>
      !d.saved &&
      (d.entry.type === 'sale' ||
        d.entry.type === 'expense' ||
        d.entry.type === 'money_entry' ||
        d.entry.type === 'stock_loss' ||
        d.entry.type === 'purchase')
  );

  const savedOutcomes = useMemo(
    () => drafts.filter((d) => d.saved && d.outcome).map((d) => d.outcome!),
    [drafts]
  );

  const moneySummary = useMemo(() => {
    let salesTotal = 0;
    let salesCount = 0;
    let profitTotal = 0;
    let hasKnownProfit = false;
    let hasUnknownCostSale = false;
    let expensesTotal = 0;
    let expensesCount = 0;
    let purchasesTotal = 0;
    let purchasesCount = 0;
    let restockUnits = 0;
    let lossUnits = 0;
    let lossCount = 0;
    const byPayment: Record<string, number> = {};

    for (const o of savedOutcomes) {
      if (o.kind === 'sale') {
        salesCount += 1;
        if (o.amount != null) {
          salesTotal += o.amount;
          const pm = o.paymentMethod || 'Cash';
          byPayment[pm] = (byPayment[pm] || 0) + o.amount;
        }
        if (o.profit != null) {
          profitTotal += o.profit;
          hasKnownProfit = true;
        } else {
          hasUnknownCostSale = true;
        }
      } else if (o.kind === 'expense') {
        expensesCount += 1;
        if (o.amount != null) expensesTotal += o.amount;
      } else if (o.kind === 'purchase') {
        purchasesCount += 1;
        if (o.amount != null) purchasesTotal += o.amount;
        if (o.quantityDelta && o.quantityDelta > 0) restockUnits += o.quantityDelta;
      } else if (o.kind === 'stock_loss') {
        lossCount += 1;
        if (o.quantityDelta && o.quantityDelta < 0) lossUnits += Math.abs(o.quantityDelta);
      }
    }

    return {
      salesTotal,
      salesCount,
      profitTotal,
      hasKnownProfit,
      hasUnknownCostSale,
      expensesTotal,
      expensesCount,
      purchasesTotal,
      purchasesCount,
      restockUnits,
      lossUnits,
      lossCount,
      byPayment,
    };
  }, [savedOutcomes]);

  const handleSaveAll = async () => {
    let okCount = 0;
    for (const d of savableDrafts) {
      const ok = await saveSingleDraft(d);
      if (ok) okCount += 1;
    }
    if (okCount > 0) {
      showToast({
        variant: 'success',
        title: `${okCount} record(s) saved from voice note`,
        description: 'Your sales, profit, expenses, purchases, and stock balance updated automatically.',
      });
    }
  };

  const heading =
    language === 'pidgin'
      ? 'Voice note recorder'
      : language === 'simple_ng'
      ? 'Voice note recorder'
      : 'Voice note smart recorder';

  const subtitle =
    language === 'pidgin'
      ? 'Talk Yoruba, Pidgin, or English. I go write am and put am where e belong.'
      : language === 'simple_ng'
      ? 'Speak in Yoruba, Pidgin, or English. Sticksmartix will arrange your sales, expenses, and losses.'
      : 'Speak in Yoruba, Nigerian Pidgin, or English. I will transcribe it and route each item to the right place.';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={heading}
      description={subtitle}
      maxWidthClass="max-w-2xl"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac,.3gp,.amr"
        onChange={handleFileUpload}
        className="hidden"
        aria-label="Upload audio voice note"
      />

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-3 text-[13px] text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* IDLE STAGE */}
      {stage === 'idle' && (
        <div className="flex flex-col items-center py-6 text-center">
          <button
            type="button"
            onClick={() => void startRecording()}
            className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_10px_26px_-6px_rgba(20,125,115,0.45)] transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer"
            aria-label="Start recording voice note"
          >
            <Mic className="h-10 w-10" aria-hidden="true" />
          </button>

          <p className="mt-4 text-[15px] font-semibold text-[var(--text-primary)]">
            {language === 'pidgin' ? 'Tap mic to start talking' : 'Tap the mic and tell me about your day'}
          </p>
          <p className="mt-1 max-w-[440px] text-[12px] leading-[18px] text-[var(--text-primary)] font-medium">
            Speak clearly in any language (English, Pidgin, or Yoruba) so we capture your exact words and amounts.
          </p>
          <p className="mt-1 max-w-[420px] text-[12px] leading-[18px] text-[var(--text-secondary)]">
            Up to <strong>{voiceAllowance.maxMinutesPerClip || 3} min</strong> per recording on your plan. Example: &ldquo;Mo ta 2 Shie cash, I spend 10,000 from profit pay mechanic, and I put 50,000 new capital.&rdquo;
          </p>

          {voiceAllowance.warningMessage && (
            <div className="mt-3 max-w-[460px] rounded-[10px] border border-[var(--warning)]/35 bg-[var(--warning-bg)] px-3.5 py-2.5 text-left text-[12px] leading-[18px] text-[var(--warning)]">
              <strong className="font-semibold">Plan reminder: </strong>
              {voiceAllowance.warningMessage}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Upload className="h-4 w-4" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload voice note
            </Button>
          </div>

          {mode === 'smart_route' && (
            <label className="mt-4 inline-flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
              />
              <span>Auto-save without confirming (off by default so you check first)</span>
            </label>
          )}
        </div>
      )}

      {/* RECORDING STAGE */}
      {stage === 'recording' && (
        <div className="flex flex-col items-center py-6 text-center">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--danger)]">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--danger)]" />
            <span>Listening live</span>
            <span className="tabular-nums text-[var(--text-primary)]">
              {formatTimer(seconds)} / {maxTimerLabel}
            </span>
          </div>

          <div
            className="my-6 flex h-16 items-center justify-center gap-1.5"
            aria-hidden="true"
          >
            {levels.map((lvl, idx) => (
              <span
                key={idx}
                className="w-1.5 rounded-full bg-[var(--accent)] transition-transform duration-100"
                style={{
                  height: '56px',
                  transform: `scaleY(${lvl})`,
                }}
              />
            ))}
          </div>

          <p className="mb-5 text-[12px] text-[var(--text-secondary)]">
            Speak naturally in Yoruba, Pidgin, or English. Tap Stop when you finish.
          </p>

          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" onClick={cancelRecording}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              leftIcon={<Square className="h-4 w-4 fill-current" />}
              onClick={stopRecording}
            >
              Stop &amp; analyze
            </Button>
          </div>
        </div>
      )}

      {/* ANALYZING STAGE */}
      {stage === 'analyzing' && (
        <div className="flex flex-col items-center py-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-[var(--accent)]" aria-hidden="true" />
          <p className="mt-4 text-[15px] font-semibold text-[var(--text-primary)]">
            Listening and sorting your voice note...
          </p>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Translating Yoruba, Pidgin, or English and matching your shop records.
          </p>
        </div>
      )}

      {/* REVIEW & SMART ROUTING STAGE */}
      {stage === 'review' && result && (
        <div className="space-y-4">
          {/* Transcript summary */}
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Detected: {result.detectedLanguage}</span>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setDrafts([]);
                  setStage('idle');
                }}
                className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Record another
              </button>
            </div>
            <p className="mt-1.5 font-medium text-[var(--text-primary)]">
              &ldquo;{result.transcript}&rdquo;
            </p>
            {result.englishMeaning &&
              result.englishMeaning.toLowerCase() !== result.transcript.toLowerCase() && (
                <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                  Meaning: {result.englishMeaning}
                </p>
              )}
            {result.summary && (
              <p className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[12px] text-[var(--accent)]">
                {result.summary}
              </p>
            )}
          </div>

          {autoSavingNow && (
            <div className="flex items-center gap-2 rounded-[10px] border border-[var(--accent)]/30 bg-[var(--accent-pale)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--accent)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Automatically placing your records in the right place...</span>
            </div>
          )}

          {savedOutcomes.length > 0 && (
            <div className="rounded-[10px] border border-emerald-500/35 bg-emerald-500/5 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {savedOutcomes.length} record{savedOutcomes.length === 1 ? '' : 's'} placed automatically
                </span>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {moneySummary.salesCount > 0 && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Sales (Main balance): </span>
                    <strong className="tabular-nums text-[var(--text-primary)]">
                      +{formatCurrency(moneySummary.salesTotal, activeMerchant.currency)}
                    </strong>
                    <span className="ml-1.5 text-[var(--text-tertiary)]">
                      ({Object.keys(moneySummary.byPayment).join(', ')})
                    </span>
                  </div>
                )}
                {moneySummary.salesCount > 0 && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Profit: </span>
                    <strong className="tabular-nums text-emerald-700">
                      {moneySummary.hasKnownProfit
                        ? formatCurrency(moneySummary.profitTotal, activeMerchant.currency)
                        : 'Set cost price'}
                    </strong>
                  </div>
                )}
                {moneySummary.expensesCount > 0 && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Expenses deducted: </span>
                    <strong className="tabular-nums text-amber-700">
                      -{formatCurrency(moneySummary.expensesTotal, activeMerchant.currency)}
                    </strong>
                  </div>
                )}
                {moneySummary.purchasesCount > 0 && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Restock added: </span>
                    <strong className="tabular-nums text-[var(--accent)]">
                      +{moneySummary.restockUnits} unit(s)
                      {moneySummary.purchasesTotal > 0
                        ? ` (${formatCurrency(moneySummary.purchasesTotal, activeMerchant.currency)})`
                        : ''}
                    </strong>
                  </div>
                )}
                {moneySummary.lossCount > 0 && (
                  <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">Stock lost: </span>
                    <strong className="tabular-nums text-[var(--danger)]">
                      -{moneySummary.lossUnits} unit(s)
                    </strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {result.report && (
            <VoiceDailyReport
              shopName={activeMerchant.name}
              currency={activeMerchant.currency}
              detectedLanguage={result.detectedLanguage}
              transcript={result.transcript}
              englishMeaning={result.englishMeaning}
              report={result.report}
              summary={moneySummary}
              savedOutcomes={savedOutcomes}
              compact
            />
          )}

          {drafts.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[13px]">
              <span className="text-[var(--text-secondary)]">
                I understood your message, and you can send it straight to Sticksmartix Assistant.
              </span>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<MessageSquareText className="h-4 w-4" />}
                onClick={() => {
                  const text = result.englishMeaning || result.transcript;
                  if (onSendQuestionToAssistant) {
                    onSendQuestionToAssistant(text);
                    onClose();
                  } else {
                    onClose();
                    navigate(ROUTES.ASSISTANT);
                  }
                }}
              >
                Ask Assistant
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {drafts.some((d) => !d.saved && d.entry.type !== 'question') && (
                <div className="rounded-[10px] border border-[var(--accent)]/30 bg-[var(--accent-pale)] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                  <strong>Is this exactly what you said?</strong> Check every amount, bucket, and description below. Edit anything wrong, then tap Save.
                </div>
              )}
              {drafts.map((item) => {
                const { entry } = item;
                const destLabel =
                  entry.type === 'sale'
                    ? 'Sales'
                    : entry.type === 'expense'
                    ? 'Expenses'
                    : entry.type === 'stock_loss'
                    ? 'Stock Loss'
                    : entry.type === 'purchase'
                    ? 'Receive Stock'
                    : entry.type === 'money_entry'
                    ? 'Money & Capital'
                    : 'Assistant Question';

                return (
                  <div
                    key={item.id}
                    className={`rounded-[10px] border p-3.5 ${
                      item.saved
                        ? 'border-[var(--success)]/40 bg-[var(--success-bg)]/50'
                        : 'border-[var(--border)] bg-[var(--surface)]'
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Goes to: <span className="text-[var(--accent)]">{destLabel}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        {item.saved ? (
                          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            {item.outcome?.autoSaved ? 'Saved automatically' : 'Saved'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => removeDraft(item.id)}
                            className="text-[var(--text-tertiary)] hover:text-[var(--danger)] cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.saved && item.outcome && (
                      <div className="text-[12px]">
                        <p className="font-medium text-[var(--text-primary)]">
                          {item.outcome.label}
                          {item.outcome.amount != null
                            ? ` · ${item.outcome.kind === 'expense' ? '-' : ''}${formatCurrency(item.outcome.amount, activeMerchant.currency)}`
                            : ''}
                          {item.outcome.profit != null
                            ? ` (Profit: ${formatCurrency(item.outcome.profit, activeMerchant.currency)})`
                            : ''}
                        </p>
                        <p className="mt-0.5 text-[var(--text-secondary)]">
                          {item.outcome.whereItWent}
                        </p>
                      </div>
                    )}

                    {entry.type === 'sale' && !item.saved && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Product</label>
                          <select
                            value={entry.productId ?? ''}
                            onChange={(e) => {
                              const prod = merchantProducts.find((p) => p.id === e.target.value);
                              updateDraft(item.id, (prev) =>
                                prev.type === 'sale'
                                  ? {
                                      ...prev,
                                      productId: prod?.id ?? null,
                                      productName: prod?.name ?? prev.productName,
                                      unit: prod?.baseUnit ?? prev.unit,
                                      unitPrice: prev.unitPrice ?? prod?.defaultSellingPrice ?? null,
                                    }
                                  : prev
                              );
                            }}
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="">Choose product ({entry.productName})...</option>
                            {merchantProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.baseUnit})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Qty</label>
                          <input
                            type="number"
                            min="1"
                            value={entry.quantity ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'sale'
                                  ? { ...prev, quantity: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Unit price</label>
                          <input
                            type="number"
                            min="0"
                            value={entry.unitPrice ?? ''}
                            placeholder="Price"
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'sale'
                                  ? { ...prev, unitPrice: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Paid via</label>
                          <select
                            value={entry.paymentMethod}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'sale'
                                  ? { ...prev, paymentMethod: e.target.value as PaymentMethod }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            {PAYMENT_METHODS.map((pm) => (
                              <option key={pm} value={pm}>{pm}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}

                    {entry.type === 'expense' && !item.saved && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Category</label>
                          <select
                            value={entry.category}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense'
                                  ? { ...prev, category: e.target.value as ExpenseCategory }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            {EXPENSE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">What for</label>
                          <input
                            value={entry.description}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense' ? { ...prev, description: e.target.value } : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Amount</label>
                          <input
                            type="number"
                            min="1"
                            value={entry.amount ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense'
                                  ? { ...prev, amount: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Paid via</label>
                          <select
                            value={entry.paymentMethod}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense'
                                  ? {
                                      ...prev,
                                      paymentMethod: e.target.value as Exclude<PaymentMethod, 'Credit / unpaid'>,
                                    }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="Cash">Cash</option>
                            <option value="Transfer">Transfer</option>
                            <option value="POS">POS</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Taken from (bucket)</label>
                          <select
                            value={entry.fundingSource ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense'
                                  ? {
                                      ...prev,
                                      fundingSource: (e.target.value || undefined) as PurchaseFundingSource | undefined,
                                    }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="">General shop cash</option>
                            <option value="profit">From shop profit</option>
                            <option value="goods_capital">From goods capital</option>
                            <option value="owner_capital">Owner personal money</option>
                          </select>
                        </div>
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Paid to (optional)</label>
                          <input
                            value={entry.counterparty ?? ''}
                            placeholder="e.g. Mechanic, NEPA"
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'expense'
                                  ? { ...prev, counterparty: e.target.value }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          />
                        </div>
                      </div>
                    )}

                    {entry.type === 'stock_loss' && !item.saved && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Product</label>
                          <select
                            value={entry.productId ?? ''}
                            onChange={(e) => {
                              const prod = merchantProducts.find((p) => p.id === e.target.value);
                              updateDraft(item.id, (prev) =>
                                prev.type === 'stock_loss'
                                  ? {
                                      ...prev,
                                      productId: prod?.id ?? null,
                                      productName: prod?.name ?? prev.productName,
                                      unit: prod?.baseUnit ?? prev.unit,
                                    }
                                  : prev
                              );
                            }}
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="">Choose product ({entry.productName})...</option>
                            {merchantProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.baseUnit})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Qty lost</label>
                          <input
                            type="number"
                            min="1"
                            value={entry.quantity ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'stock_loss'
                                  ? { ...prev, quantity: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Reason</label>
                          <select
                            value={entry.reason}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'stock_loss'
                                  ? { ...prev, reason: e.target.value as StockLossReason }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            {STOCK_LOSS_REASONS.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}

                    {entry.type === 'purchase' && !item.saved && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            Product (matches shelf or creates new)
                          </label>
                          <select
                            value={entry.productId ?? ''}
                            onChange={(e) => {
                              const prod = merchantProducts.find((p) => p.id === e.target.value);
                              updateDraft(item.id, (prev) =>
                                prev.type === 'purchase'
                                  ? {
                                      ...prev,
                                      productId: prod?.id ?? null,
                                      productName: prod?.name ?? prev.productName,
                                      unit: prod?.baseUnit ?? prev.unit,
                                    }
                                  : prev
                              );
                            }}
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="">Create new: {entry.productName}</option>
                            {merchantProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.baseUnit})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Qty bought</label>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={entry.quantity ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'purchase'
                                  ? { ...prev, quantity: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Total cost</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={entry.totalCost ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'purchase'
                                  ? { ...prev, totalCost: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                      </div>
                    )}

                    {entry.type === 'money_entry' && !item.saved && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Record type</label>
                          <select
                            value={entry.entryType}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'money_entry'
                                  ? { ...prev, entryType: e.target.value as MoneyEntryType }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            {(Object.keys(MONEY_ENTRY_LABELS) as MoneyEntryType[]).map((k) => (
                              <option key={k} value={k}>{MONEY_ENTRY_LABELS[k]}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Amount</label>
                          <input
                            type="number"
                            min="1"
                            value={entry.amount ?? ''}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'money_entry'
                                  ? { ...prev, amount: e.target.value ? Number(e.target.value) : null }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px] tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Channel</label>
                          <select
                            value={entry.channel}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'money_entry'
                                  ? { ...prev, channel: e.target.value as MoneyChannel }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          >
                            <option value="Cash">Cash at hand</option>
                            <option value="Transfer">Bank transfer</option>
                            <option value="POS">POS</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Reason / description</label>
                          <input
                            value={entry.reason}
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'money_entry'
                                  ? { ...prev, reason: e.target.value }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          />
                        </div>
                        <div className="sm:col-span-6">
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">From / paid to (optional)</label>
                          <input
                            value={entry.counterparty ?? ''}
                            placeholder="e.g. Owner, Brother, Family"
                            onChange={(e) =>
                              updateDraft(item.id, (prev) =>
                                prev.type === 'money_entry'
                                  ? { ...prev, counterparty: e.target.value }
                                  : prev
                              )
                            }
                            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-2.5 text-[14px] sm:min-h-[38px] sm:text-[12px]"
                          />
                        </div>
                      </div>
                    )}

                    {entry.type === 'question' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="text-[var(--text-primary)]">&ldquo;{entry.prompt}&rdquo;</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            if (onSendQuestionToAssistant) {
                              onSendQuestionToAssistant(entry.prompt);
                              onClose();
                            } else {
                              onClose();
                              navigate(ROUTES.ASSISTANT);
                            }
                          }}
                        >
                          Ask Assistant <ArrowRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}

                    {item.saveError && (
                      <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                    )}

                    {!item.saved &&
                      (entry.type === 'sale' ||
                        entry.type === 'expense' ||
                        entry.type === 'stock_loss' ||
                        entry.type === 'purchase' ||
                        entry.type === 'money_entry') && (
                        <div className="mt-2.5 flex justify-end">
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={item.saving}
                            onClick={() => void saveSingleDraft(item)}
                          >
                            Save to {destLabel}
                          </Button>
                        </div>
                      )}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                <Button variant="secondary" size="sm" onClick={onClose}>
                  Done
                </Button>
                {savableDrafts.length > 0 && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleSaveAll()}
                  >
                    Save all ({savableDrafts.length})
                  </Button>
                )}
              </div>

              {mode === 'sale_phrase' && result.englishMeaning && (
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Your voice text has also been filled into the quick entry box for review.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
