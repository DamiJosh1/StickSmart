import { AppDomainError } from '../shared';
import type { AppLanguage } from '../i18n/language';
import type { ExpenseCategory, PaymentMethod, Product, StockLossReason } from '../types';
import { getAuthIdToken } from './authService';
import { billingService } from './billingService';
import { getStoreState } from './dataStore';

export type VoiceEntrySale = {
  type: 'sale';
  productId: string | null;
  productName: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  totalAmount: number | null;
  paymentMethod: PaymentMethod;
  customerLabel?: string | null;
  isEstimated?: boolean;
  note?: string;
};

export type VoiceEntryExpense = {
  type: 'expense';
  category: ExpenseCategory;
  description: string;
  amount: number | null;
  paymentMethod: Exclude<PaymentMethod, 'Credit / unpaid'>;
  note?: string;
};

export type VoiceEntryStockLoss = {
  type: 'stock_loss';
  productId: string | null;
  productName: string;
  quantity: number | null;
  unit: string;
  reason: StockLossReason;
  note?: string;
};

export type VoiceEntryPurchase = {
  type: 'purchase';
  productName: string;
  quantity: number | null;
  unit: string;
  totalCost: number | null;
  supplierName?: string | null;
  note?: string;
};

export type VoiceEntryQuestion = {
  type: 'question';
  prompt: string;
  note?: string;
};

export type VoiceParsedEntry =
  | VoiceEntrySale
  | VoiceEntryExpense
  | VoiceEntryStockLoss
  | VoiceEntryPurchase
  | VoiceEntryQuestion;

export interface VoiceAnalyzeResponse {
  hasSpeech: boolean;
  detectedLanguage: string;
  transcript: string;
  englishMeaning: string;
  summary: string;
  entries: VoiceParsedEntry[];
}

export function pickSupportedAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore browser quirks
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio data.'));
    reader.readAsDataURL(blob);
  });
}

function sanitizeProductsForVoice(products: Product[]) {
  return products
    .filter((p) => p && typeof p.id === 'string' && p.id.trim() && typeof p.name === 'string' && p.name.trim())
    .slice(0, 120)
    .map((p) => ({
      id: p.id.trim().slice(0, 120),
      name: p.name.trim().slice(0, 160),
      baseUnit: (typeof p.baseUnit === 'string' && p.baseUnit.trim() ? p.baseUnit.trim() : 'piece').slice(0, 40),
      sellingPrice:
        typeof p.defaultSellingPrice === 'number' &&
        Number.isFinite(p.defaultSellingPrice) &&
        p.defaultSellingPrice >= 0
          ? p.defaultSellingPrice
          : null,
      aliases: Array.isArray(p.aliases)
        ? p.aliases
            .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
            .map((a) => a.trim().slice(0, 80))
            .slice(0, 6)
        : [],
    }));
}

export async function analyzeVoiceAudio(params: {
  merchantId: string;
  audioBlob: Blob;
  mimeType: string;
  fileName?: string;
  language: AppLanguage;
  products: Product[];
}): Promise<VoiceAnalyzeResponse> {
  const state = getStoreState();
  if (!state.isDemoMode) {
    billingService.assertWithinQuota(params.merchantId, 'ai');
  }

  const audioBase64 = await blobToBase64(params.audioBlob);
  if (!audioBase64 || audioBase64.length < 64) {
    throw new AppDomainError(
      'VALIDATION_ERROR',
      'That recording was empty. Please speak for at least 1 second and try again.'
    );
  }

  const token = await getAuthIdToken();
  if (!token) {
    throw new AppDomainError(
      'UNAUTHENTICATED',
      'Please sign in to analyze voice notes.'
    );
  }

  const cleanMime = (params.mimeType || params.audioBlob.type || 'audio/webm').split(';')[0].trim();

  const res = await fetch('/api/v1/voice/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      merchantId: params.merchantId,
      audioBase64,
      mimeType: cleanMime || 'audio/webm',
      fileName: params.fileName,
      language: params.language,
      products: sanitizeProductsForVoice(params.products),
    }),
  });

  const payload = (await res.json().catch(() => null)) as {
    ok?: boolean;
    data?: VoiceAnalyzeResponse;
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok || !payload?.ok || !payload.data) {
    throw new AppDomainError(
      (payload?.error?.code as AppDomainError['code']) || 'ASSISTANT_UNAVAILABLE',
      payload?.error?.message || 'Could not analyze that voice note right now. Please try again.'
    );
  }

  if (!state.isDemoMode && payload.data.hasSpeech) {
    try {
      await billingService.consumeAiScanQuota(params.merchantId);
    } catch {
      // Do not block a completed transcription if the usage counter write hiccups.
    }
  }

  return payload.data;
}

export async function analyzeTextNote(params: {
  merchantId: string;
  text: string;
  language: AppLanguage;
  products: Product[];
}): Promise<VoiceAnalyzeResponse> {
  const state = getStoreState();
  if (!state.isDemoMode) {
    billingService.assertWithinQuota(params.merchantId, 'ai');
  }

  const trimmed = params.text.trim();
  if (trimmed.length < 2) {
    throw new AppDomainError(
      'VALIDATION_ERROR',
      'Please type what happened in your shop first.'
    );
  }

  const token = await getAuthIdToken();
  if (!token) {
    throw new AppDomainError('UNAUTHENTICATED', 'Please sign in to analyze notes.');
  }

  const res = await fetch('/api/v1/voice/analyze-text', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      merchantId: params.merchantId,
      text: trimmed,
      language: params.language,
      products: sanitizeProductsForVoice(params.products),
    }),
  });

  const payload = (await res.json().catch(() => null)) as {
    ok?: boolean;
    data?: VoiceAnalyzeResponse;
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok || !payload?.ok || !payload.data) {
    throw new AppDomainError(
      (payload?.error?.code as AppDomainError['code']) || 'ASSISTANT_UNAVAILABLE',
      payload?.error?.message || 'Could not sort that note right now. Please try again.'
    );
  }

  if (!state.isDemoMode && payload.data.hasSpeech) {
    try {
      await billingService.consumeAiScanQuota(params.merchantId);
    } catch {
      // Non-fatal counter error
    }
  }

  return payload.data;
}
