import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  Mic,
  PackageMinus,
  Receipt,
  ShoppingBag,
  Square,
  Trash2,
  Truck,
  Type,
  Upload,
  Wallet,
} from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Button } from '../../components/Button';
import { VoiceDailyReport } from '../../components/VoiceDailyReport';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { getStoreState } from '../../services/dataStore';
import {
  analyzeTextNote,
  analyzeVoiceAudio,
  enrichVoiceEntriesWithProducts,
  isVoiceEntryReadyToAutoSave,
  pickSupportedAudioMimeType,
  saveVoiceEntryToRecords,
  type SavedVoiceOutcome,
  type VoiceAnalyzeResponse,
  type VoiceParsedEntry,
} from '../../services/voiceService';
import { formatCurrency } from '../../utils/formatters';
import type {
  ExpenseCategory,
  MoneyChannel,
  MoneyEntryType,
  PaymentMethod,
  PurchaseFundingSource,
  StockLossReason,
} from '../../types';
import { getVoiceAllowanceForPlan } from '../../shared/monetization';
import { MONEY_ENTRY_LABELS } from '../../services/moneyService';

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

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceNotesPage() {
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
    isReadOnly,
    isDemoMode,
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
  const voiceBlocked = !isDemoMode && (isReadOnly || entitlement.aiLimitReached);

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );

  const [inputMode, setInputMode] = useState<'voice' | 'type'>('voice');
  const [typedNote, setTypedNote] = useState('');
  const [stage, setStage] = useState<'idle' | 'recording' | 'analyzing' | 'review'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(20).fill(0.14));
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
    return () => {
      cancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      cleanupAudio();
    };
  }, []);

  const applyAnalysisResult = async (analyzed: VoiceAnalyzeResponse) => {
    if (!analyzed.hasSpeech || (!analyzed.transcript && analyzed.entries.length === 0)) {
      setError(
        'No clear speech was detected in that note. Speak closer to the microphone, upload a clearer clip, or switch to Type note.'
      );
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

    if (autoSaveEnabled && !voiceBlocked && initialDrafts.length > 0) {
      setAutoSavingNow(true);
      let savedCount = 0;
      const savedIds = new Set<string>();

      const getLatestProducts = () =>
        getStoreState().products.filter((p) => p.merchantId === activeMerchant.id);

      // Phase 1: Save restocks/purchases FIRST so any newly created products exist on the shelf
      // before sales and stock losses try to match them.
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

      // Phase 2: Re-enrich remaining entries against fresh store products (includes newly created items).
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

      // Phase 3: Auto-save remaining complete entries (sales, stock losses, expenses).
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
          description: 'Your balances, profit, expenses, and shelf stock are updated.',
        });
      }
    }
  };

  const processBlob = async (blob: Blob, mimeType: string, fileName?: string) => {
    if (connectionStatus === 'Offline') {
      setError('You are offline right now. Connect to the internet to analyze voice notes.');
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
      await applyAnalysisResult(analyzed);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not process that voice note. Please try again or type your daily note.'
      );
      setStage('idle');
    }
  };

  const handleAnalyzeTypedNote = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (connectionStatus === 'Offline') {
      setError('You are offline right now. Connect to the internet to sort your note.');
      return;
    }
    if (typedNote.trim().length < 2) {
      setError('Write what you sold, spent, or lost today before sorting.');
      return;
    }
    setStage('analyzing');
    setError('');
    try {
      const analyzed = await analyzeTextNote({
        merchantId: activeMerchant.id,
        text: typedNote.trim(),
        language,
        products: merchantProducts,
      });
      await applyAnalysisResult(analyzed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not sort that note right now. Please try again.'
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
        'Live microphone recording is blocked in this browser view. Upload an audio clip or switch to Type note below.'
      );
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setError(
        'This browser does not support direct voice recording. Upload an audio clip or switch to Type note below.'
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
          setError('That recording was too short. Tap Start recording and speak for at least 1 second.');
          setStage('idle');
          return;
        }
        void processBlob(finalBlob, usedMime);
      };

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
            const bars = Array.from({ length: 20 }).map((_, i) => {
              const v = dataArray[i % dataArray.length] ?? 0;
              return Math.max(0.14, Math.min(1, v / 200));
            });
            setLevels(bars);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        // Recording continues cleanly even if AudioContext visualization is unavailable.
      }

      recorder.start(250);
      setSeconds(0);
      setStage('recording');

      timerRef.current = setInterval(() => {
        setSeconds((prev) => {
          const next = prev + 1;
          if (next >= maxRecordSeconds) {
            try {
              if (recorder.state !== 'inactive') recorder.stop();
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
          'Microphone permission is blocked. Allow mic access in your browser settings, upload an audio file, or switch to Type note.'
        );
      } else if (name === 'NotFoundError') {
        setError('No microphone was found on this device. Upload an audio clip or switch to Type note.');
      } else {
        setError(
          'Could not start microphone recording here. Try uploading an audio clip or switching to Type note.'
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
        if (typeof rec.requestData === 'function') {
          rec.requestData();
        }
      } catch {
        // Ignore
      }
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
        title: `${okCount} record${okCount === 1 ? '' : 's'} saved`,
        description: 'Your sales, profit, expenses, purchases, and stock balance updated right away.',
      });
    }
  };

  const resetToStart = () => {
    setStage('idle');
    setResult(null);
    setDrafts([]);
    setError('');
    setSeconds(0);
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 pb-10">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac,.3gp,.amr"
        onChange={handleFileUpload}
        className="hidden"
        aria-label="Upload audio voice note"
      />

      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1
            className="text-[24px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]"
            style={{ fontFamily: 'Outfit, sans-serif' }}
          >
            Voice notes
          </h1>
          <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
            Speak or type what happened in your shop in English, Pidgin, or Yoruba. Sticksmartix automatically puts sales, profit, expenses, restocks, and losses into the right place.
          </p>
        </div>
        <div className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)]">
          {entitlement.aiScansRemaining} / {entitlement.limits.aiScansPerMonth} voice &amp; assistant uses left
        </div>
      </div>

      {/* Mode Switcher & Auto-save Toggle */}
      {stage !== 'review' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--surface-muted)] p-1">
            <button
              type="button"
              onClick={() => {
                setError('');
                setInputMode('voice');
              }}
              className={`inline-flex items-center gap-2 rounded-[8px] px-4 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                inputMode === 'voice'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Mic className="h-4 w-4" />
              Record voice
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setInputMode('type');
              }}
              className={`inline-flex items-center gap-2 rounded-[8px] px-4 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                inputMode === 'type'
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Type className="h-4 w-4" />
              Type daily note
            </button>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSaveEnabled}
              onChange={(e) => setAutoSaveEnabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
            />
            <span>Auto-save without confirming</span>
          </label>
        </div>
      )}

      {voiceBlocked && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3.5 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. Voice notes are paused until your subscription is renewed.'
              : `Voice notes & Assistant allowance (${entitlement.limits.aiScansPerMonth} uses) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Upgrade plan
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3.5 text-[13px] text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p>{error}</p>
            {inputMode === 'voice' && stage === 'idle' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInputMode('type');
                }}
                className="mt-1.5 font-semibold underline cursor-pointer"
              >
                Switch to Type daily note instead
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace Surface */}
      <div className="rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        {stage === 'idle' && inputMode === 'voice' && (
          <div className="flex flex-col items-center py-6 text-center">
            <motion.button
              type="button"
              whileTap={voiceBlocked ? undefined : { scale: 0.96 }}
              disabled={voiceBlocked}
              onClick={() => void startRecording()}
              className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-lg shadow-[#147D73]/25 transition-colors hover:bg-[#10665E] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              aria-label="Start recording voice note"
            >
              <Mic className="h-9 w-9" />
            </motion.button>
            <h2 className="mt-5 text-[18px] font-semibold text-[var(--text-primary)]">
              Tap to speak about today
            </h2>
            <p className="mt-1.5 max-w-lg text-[13px] font-medium text-[var(--text-primary)]">
              Speak clearly in any language (English, Pidgin, or Yoruba) so we capture your exact words and amounts.
            </p>
            <p className="mt-1 max-w-md text-[13px] leading-[21px] text-[var(--text-secondary)]">
              Example: &ldquo;Sold 3 Peak milk transfer 2,400, spent 10,000 from profit to pay mechanic, and added 50,000 new capital.&rdquo;
            </p>
            {voiceAllowance.warningMessage && (
              <div className="mt-4 max-w-lg rounded-[10px] border border-[var(--warning)]/35 bg-[var(--warning-bg)] px-4 py-3 text-left text-[12px] leading-[19px] text-[var(--warning)]">
                <strong className="font-semibold">Voice note plan reminder: </strong>
                {voiceAllowance.warningMessage}
              </div>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="secondary"
                disabled={voiceBlocked}
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload audio clip
              </Button>
              <Button
                variant="secondary"
                leftIcon={<Type className="h-4 w-4" />}
                onClick={() => setInputMode('type')}
              >
                Type note instead
              </Button>
            </div>
            <p className="mt-4 text-[12px] text-[var(--text-secondary)]">
              Supports MP3, M4A, WAV, OGG, WebM, 3GP, and AMR up to 10 MB (max <strong>{voiceAllowance.maxMinutesPerClip || 3} min</strong> on your plan).
            </p>
          </div>
        )}

        {stage === 'idle' && inputMode === 'type' && (
          <form onSubmit={handleAnalyzeTypedNote} className="space-y-4">
            <div>
              <label
                htmlFor="typed-daily-note"
                className="block text-[14px] font-semibold text-[var(--text-primary)]"
              >
                Write what happened in your shop
              </label>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Write naturally in English, Nigerian Pidgin, or Yoruba. Separate items with commas or new lines.
              </p>
              <textarea
                id="typed-daily-note"
                rows={4}
                value={typedNote}
                onChange={(e) => setTypedNote(e.target.value)}
                placeholder="e.g. Mo ta Peak milk meji ni 1600 cash, spent 2000 on transport, 1 bottle of oil broke."
                className="mt-3 w-full rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] px-4 py-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={typedNote.trim().length < 2 || voiceBlocked}>
                Sort into records
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setTypedNote(
                    'Sold 2 bags of rice transfer, spent 1500 on fuel, 1 pack of juice spoiled'
                  )
                }
              >
                Try sample sentence
              </Button>
            </div>
          </form>
        )}

        {stage === 'recording' && (
          <div className="flex flex-col items-center py-8 text-center">
            <p className="text-[13px] font-semibold text-[var(--danger)]">
              Listening now
            </p>
            <p className="mt-1 text-[34px] font-semibold tabular-nums text-[var(--text-primary)]">
              {formatTimer(seconds)} <span className="text-[18px] font-normal text-[var(--text-secondary)]">/ {maxTimerLabel}</span>
            </p>
            <div className="my-7 flex h-16 items-center justify-center gap-1.5" aria-hidden="true">
              {levels.map((lvl, idx) => (
                <div
                  key={idx}
                  className="w-1.5 rounded-full bg-[var(--accent)] transition-all duration-75"
                  style={{ height: `${Math.round(lvl * 56)}px` }}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="secondary"
                onClick={cancelRecording}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                Cancel
              </Button>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-[10px] bg-[var(--danger)] px-6 py-2.5 text-[14px] font-semibold text-white transition-opacity hover:opacity-90 cursor-pointer"
              >
                <Square className="h-4 w-4 fill-white" />
                Stop and sort
              </button>
            </div>
          </div>
        )}

        {stage === 'analyzing' && (
          <div className="flex flex-col items-center py-12 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-[var(--accent)]" />
            <h2 className="mt-4 text-[17px] font-semibold text-[var(--text-primary)]">
              Listening and sorting your records...
            </h2>
            <p className="mt-1 max-w-sm text-[13px] text-[var(--text-secondary)]">
              Translating Yoruba, Pidgin, or English and matching items to your product shelf.
            </p>
          </div>
        )}

        {stage === 'review' && result && (
          <div className="space-y-6">
            {/* Transcript Header */}
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--accent)]">
                  Detected: {result.detectedLanguage}
                </span>
                <button
                  type="button"
                  onClick={resetToStart}
                  className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Record or type another
                </button>
              </div>
              <p className="mt-2 text-[15px] font-medium leading-[23px] text-[var(--text-primary)]">
                &ldquo;{result.transcript}&rdquo;
              </p>
              {result.englishMeaning &&
                result.englishMeaning.toLowerCase() !== result.transcript.toLowerCase() && (
                  <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
                    Meaning: {result.englishMeaning}
                  </p>
                )}
              {result.summary && (
                <p className="mt-2 border-t border-[var(--border)] pt-2 text-[13px] text-[var(--text-secondary)]">
                  {result.summary}
                </p>
              )}
            </div>

            {/* Automatic Money & Stock Placement Summary */}
            {autoSavingNow && (
              <div className="flex items-center gap-2.5 rounded-[12px] border border-[var(--accent)]/30 bg-[var(--accent-pale)] px-4 py-3 text-[13px] font-medium text-[var(--accent)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Automatically placing your records into Sales, Profit, Expenses, Purchases, and Stock...</span>
              </div>
            )}

            {savedOutcomes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-emerald-500/35 bg-emerald-500/5 px-4 py-2.5">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {savedOutcomes.length} record{savedOutcomes.length === 1 ? '' : 's'} placed automatically into your shop books
                  </span>
                </div>
                <Link
                  to={ROUTES.DASHBOARD}
                  className="text-[12px] font-semibold text-[var(--accent)] hover:underline"
                >
                  Open Dashboard
                </Link>
              </div>
            )}

            <VoiceDailyReport
              shopName={activeMerchant.name}
              currency={activeMerchant.currency}
              detectedLanguage={result.detectedLanguage}
              transcript={result.transcript}
              englishMeaning={result.englishMeaning}
              report={result.report}
              summary={moneySummary}
              savedOutcomes={savedOutcomes}
            />

            {/* Save All Bar */}
            {savableDrafts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--accent)]/35 bg-[var(--accent-pale)] px-4 py-3">
                <span className="text-[13px] font-medium text-[var(--text-primary)]">
                  <strong>Is this exactly what you said?</strong> Check {savableDrafts.length} item{savableDrafts.length === 1 ? '' : 's'} below, fix any mistake, then tap Save.
                </span>
                <Button onClick={() => void handleSaveAll()}>
                  Confirm &amp; save {savableDrafts.length === 1 ? 'record' : 'all ready'}
                </Button>
              </div>
            )}

            {/* Entry Cards */}
            {drafts.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--border)] p-6 text-center text-[13px] text-[var(--text-secondary)]">
                No specific sales, expenses, or losses were detected. Try mentioning the item name, quantity, or amount.
              </div>
            ) : (
              <div className="space-y-4">
                {drafts.map((item) => {
                  const entry = item.entry;
                  if (entry.type === 'sale') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[12px] border p-4 sm:p-5 ${
                          item.saved
                            ? 'border-emerald-500/35 bg-emerald-500/5'
                            : 'border-[var(--border)] bg-[var(--app-bg)]/50'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                            <ShoppingBag className="h-4 w-4 text-[var(--accent)]" />
                            Sale entry
                          </div>
                          {item.saved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                              {item.outcome?.autoSaved ? 'Saved automatically' : 'Saved'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeDraft(item.id)}
                              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {item.saved && item.outcome ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">
                                {item.outcome.label}
                                {item.outcome.amount != null
                                  ? ` · +${formatCurrency(item.outcome.amount, activeMerchant.currency)}`
                                  : ''}
                                {item.outcome.profit != null
                                  ? ` (Profit: ${formatCurrency(item.outcome.profit, activeMerchant.currency)})`
                                  : ''}
                              </p>
                              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                {item.outcome.whereItWent}
                                {item.outcome.profit == null
                                  ? ' Set product cost price to calculate profit.'
                                  : ''}
                              </p>
                            </div>
                            <Link
                              to={ROUTES.SALES}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              View sales <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                        <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Product
                            <select
                              disabled={item.saved}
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
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              <option value="">Select product...</option>
                              {merchantProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Quantity
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              disabled={item.saved}
                              value={entry.quantity ?? ''}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'sale'
                                    ? {
                                        ...prev,
                                        quantity: e.target.value ? Number(e.target.value) : null,
                                      }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Total sale amount
                            <input
                              type="number"
                              min="0"
                              step="any"
                              disabled={item.saved}
                              value={
                                entry.totalAmount ??
                                (entry.unitPrice != null && entry.quantity != null
                                  ? Math.round(entry.unitPrice * entry.quantity * 100) / 100
                                  : '')
                              }
                              onChange={(e) => {
                                const val = e.target.value ? Number(e.target.value) : null;
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'sale'
                                    ? { ...prev, totalAmount: val, unitPrice: null }
                                    : prev
                                );
                              }}
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Payment
                            <select
                              disabled={item.saved}
                              value={entry.paymentMethod}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'sale'
                                    ? { ...prev, paymentMethod: e.target.value as PaymentMethod }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              {PAYMENT_METHODS.map((pm) => (
                                <option key={pm} value={pm}>
                                  {pm}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {item.saveError && (
                          <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                        )}
                        <div className="mt-3 flex justify-end">
                          <Button
                            size="sm"
                            loading={item.saving}
                            onClick={() => void saveSingleDraft(item)}
                          >
                            Save sale
                          </Button>
                        </div>
                        </>
                        )}
                      </div>
                    );
                  }

                  if (entry.type === 'expense') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[12px] border p-4 sm:p-5 ${
                          item.saved
                            ? 'border-emerald-500/35 bg-emerald-500/5'
                            : 'border-[var(--border)] bg-[var(--app-bg)]/50'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                            <Receipt className="h-4 w-4 text-amber-600" />
                            Operating expense
                          </div>
                          {item.saved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                              {item.outcome?.autoSaved ? 'Saved automatically' : 'Saved'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeDraft(item.id)}
                              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {item.saved && item.outcome ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">
                                {item.outcome.label}
                                {item.outcome.amount != null
                                  ? ` · -${formatCurrency(item.outcome.amount, activeMerchant.currency)}`
                                  : ''}
                              </p>
                              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                {item.outcome.whereItWent}
                              </p>
                            </div>
                            <Link
                              to={ROUTES.EXPENSES}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              View expenses <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                        <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Category
                            <select
                              disabled={item.saved}
                              value={entry.category}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'expense'
                                    ? { ...prev, category: e.target.value as ExpenseCategory }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              {EXPENSE_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Description
                            <input
                              type="text"
                              disabled={item.saved}
                              value={entry.description}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'expense'
                                    ? { ...prev, description: e.target.value }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Amount
                            <input
                              type="number"
                              min="1"
                              step="any"
                              disabled={item.saved}
                              value={entry.amount ?? ''}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'expense'
                                    ? {
                                        ...prev,
                                        amount: e.target.value ? Number(e.target.value) : null,
                                      }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Taken from (bucket)
                            <select
                              disabled={item.saved}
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
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              <option value="">General shop cash</option>
                              <option value="profit">From shop profit</option>
                              <option value="goods_capital">From goods capital</option>
                              <option value="owner_capital">Owner personal money</option>
                            </select>
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Paid to (optional)
                            <input
                              disabled={item.saved}
                              value={entry.counterparty ?? ''}
                              placeholder="e.g. Mechanic, NEPA"
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'expense'
                                    ? { ...prev, counterparty: e.target.value }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                        </div>
                        {item.saveError && (
                          <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                        )}
                        <div className="mt-3 flex justify-end">
                          <Button
                            size="sm"
                            loading={item.saving}
                            onClick={() => void saveSingleDraft(item)}
                          >
                            Save expense
                          </Button>
                        </div>
                        </>
                        )}
                      </div>
                    );
                  }

                  if (entry.type === 'stock_loss') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[12px] border p-4 sm:p-5 ${
                          item.saved
                            ? 'border-emerald-500/35 bg-emerald-500/5'
                            : 'border-[var(--border)] bg-[var(--app-bg)]/50'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                            <PackageMinus className="h-4 w-4 text-[var(--danger)]" />
                            Stock loss
                          </div>
                          {item.saved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                              {item.outcome?.autoSaved ? 'Saved automatically' : 'Saved'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeDraft(item.id)}
                              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {item.saved && item.outcome ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">{item.outcome.label}</p>
                              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                {item.outcome.whereItWent}
                              </p>
                            </div>
                            <Link
                              to={ROUTES.INVENTORY}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              View inventory <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                        <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Product
                            <select
                              disabled={item.saved}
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
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              <option value="">Select product...</option>
                              {merchantProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Quantity lost
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              disabled={item.saved}
                              value={entry.quantity ?? ''}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'stock_loss'
                                    ? {
                                        ...prev,
                                        quantity: e.target.value ? Number(e.target.value) : null,
                                      }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="block text-[12px] text-[var(--text-secondary)]">
                            Reason
                            <select
                              disabled={item.saved}
                              value={entry.reason}
                              onChange={(e) =>
                                updateDraft(item.id, (prev) =>
                                  prev.type === 'stock_loss'
                                    ? { ...prev, reason: e.target.value as StockLossReason }
                                    : prev
                                )
                              }
                              className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                            >
                              {STOCK_LOSS_REASONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {item.saveError && (
                          <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                        )}
                        <div className="mt-3 flex justify-end">
                          <Button
                            size="sm"
                            loading={item.saving}
                            onClick={() => void saveSingleDraft(item)}
                          >
                            Save stock loss
                          </Button>
                        </div>
                        </>
                        )}
                      </div>
                    );
                  }

                  if (entry.type === 'purchase') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[12px] border p-4 sm:p-5 ${
                          item.saved
                            ? 'border-emerald-500/35 bg-emerald-500/5'
                            : 'border-[var(--border)] bg-[var(--app-bg)]/50'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                            <Truck className="h-4 w-4 text-[var(--accent)]" />
                            Restock / Goods bought
                          </div>
                          {item.saved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                              {item.outcome?.autoSaved ? 'Saved automatically' : 'Saved'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeDraft(item.id)}
                              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {item.saved && item.outcome ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">{item.outcome.label}</p>
                              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                {item.outcome.whereItWent}
                                {item.outcome.amount != null
                                  ? ` Cost: ${formatCurrency(item.outcome.amount, activeMerchant.currency)}.`
                                  : ''}
                              </p>
                            </div>
                            <Link
                              to={ROUTES.PURCHASES}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              View purchases <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Product (matches shelf or creates new)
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
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                >
                                  <option value="">Create new: {entry.productName}</option>
                                  {merchantProducts.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Quantity bought
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={entry.quantity ?? ''}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'purchase'
                                        ? {
                                            ...prev,
                                            quantity: e.target.value ? Number(e.target.value) : null,
                                          }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                />
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Total cost paid
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={entry.totalCost ?? ''}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'purchase'
                                        ? {
                                            ...prev,
                                            totalCost: e.target.value ? Number(e.target.value) : null,
                                          }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                />
                              </label>
                            </div>
                            {item.saveError && (
                              <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                            )}
                            <div className="mt-3 flex justify-end">
                              <Button
                                size="sm"
                                loading={item.saving}
                                onClick={() => void saveSingleDraft(item)}
                              >
                                Save restock to shelf
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  }

                  if (entry.type === 'money_entry') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[12px] border p-4 sm:p-5 ${
                          item.saved
                            ? 'border-emerald-500/35 bg-emerald-500/5'
                            : 'border-[var(--border)] bg-[var(--app-bg)]/50'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                            <Wallet className="h-4 w-4 text-[var(--accent)]" />
                            Money &amp; Capital ({MONEY_ENTRY_LABELS[entry.entryType]})
                          </div>
                          {item.saved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                              Saved
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeDraft(item.id)}
                              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {item.saved && item.outcome ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">{item.outcome.label}</p>
                              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                {item.outcome.whereItWent}
                              </p>
                            </div>
                            <Link
                              to={ROUTES.MONEY}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              View Money &amp; Capital <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Record type
                                <select
                                  value={entry.entryType}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'money_entry'
                                        ? { ...prev, entryType: e.target.value as MoneyEntryType }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                >
                                  {(Object.keys(MONEY_ENTRY_LABELS) as MoneyEntryType[]).map((k) => (
                                    <option key={k} value={k}>
                                      {MONEY_ENTRY_LABELS[k]}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Amount
                                <input
                                  type="number"
                                  min="1"
                                  step="any"
                                  value={entry.amount ?? ''}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'money_entry'
                                        ? { ...prev, amount: e.target.value ? Number(e.target.value) : null }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                />
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                Channel
                                <select
                                  value={entry.channel}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'money_entry'
                                        ? { ...prev, channel: e.target.value as MoneyChannel }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                >
                                  <option value="Cash">Cash at hand</option>
                                  <option value="Transfer">Bank transfer</option>
                                  <option value="POS">POS</option>
                                  <option value="Other">Other</option>
                                </select>
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)] sm:col-span-2">
                                Reason / description
                                <input
                                  value={entry.reason}
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'money_entry'
                                        ? { ...prev, reason: e.target.value }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                />
                              </label>
                              <label className="block text-[12px] text-[var(--text-secondary)]">
                                From / paid to (optional)
                                <input
                                  value={entry.counterparty ?? ''}
                                  placeholder="e.g. Owner, Brother"
                                  onChange={(e) =>
                                    updateDraft(item.id, (prev) =>
                                      prev.type === 'money_entry'
                                        ? { ...prev, counterparty: e.target.value }
                                        : prev
                                    )
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[13px] text-[var(--text-primary)]"
                                />
                              </label>
                            </div>
                            {item.saveError && (
                              <p className="mt-2 text-[12px] text-[var(--danger)]">{item.saveError}</p>
                            )}
                            <div className="mt-3 flex justify-end">
                              <Button
                                size="sm"
                                loading={item.saving}
                                onClick={() => void saveSingleDraft(item)}
                              >
                                Save to Money &amp; Capital
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)]/50 p-4"
                    >
                      <div className="flex items-start gap-2.5">
                        <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                        <div className="text-[13px]">
                          <p className="font-semibold text-[var(--text-primary)]">Question noted</p>
                          <p className="text-[var(--text-secondary)]">{entry.prompt}</p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(ROUTES.ASSISTANT)}
                      >
                        Open assistant
                        <ArrowRight className="ml-1.5 inline h-3.5 w-3.5" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Helpful Phrase Examples */}
      {stage === 'idle' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            {
              title: 'Sales (English)',
              quote: 'Sold 3 bags of rice by transfer and 2 crates of eggs cash.',
            },
            {
              title: 'Expenses (Pidgin)',
              quote: 'I buy fuel 4,000 naira for gen and pay 1,500 for bike transport.',
            },
            {
              title: 'Mixed (Yoruba & English)',
              quote: 'Mo ta Peak milk meta cash, okan break for store today.',
            },
          ].map((ex) => (
            <button
              key={ex.title}
              type="button"
              onClick={() => {
                setTypedNote(ex.quote);
                setInputMode('type');
              }}
              className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--accent)]/50 cursor-pointer"
            >
              <p className="text-[12px] font-semibold text-[var(--accent)]">{ex.title}</p>
              <p className="mt-1.5 text-[13px] leading-[20px] text-[var(--text-secondary)]">
                &ldquo;{ex.quote}&rdquo;
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
