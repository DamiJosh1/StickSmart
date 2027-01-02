import { AppDomainError } from '../shared';
import type { AppLanguage } from '../i18n/language';
import type {
  ExpenseCategory,
  MoneyChannel,
  MoneyEntryType,
  PaymentMethod,
  Product,
  PurchaseFundingSource,
  StockLossReason,
} from '../types';
import { getAuthIdToken } from './authService';
import { billingService } from './billingService';
import { getStoreState } from './dataStore';

import { expenseService } from './expenseService';
import { MONEY_ENTRY_LABELS, moneyService } from './moneyService';
import { purchaseService } from './purchaseService';
import { returnsAndLossService } from './returnsAndLossService';
import { salesService } from './salesService';
import { toBusinessDate } from '../utils/money';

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
  fundingSource?: PurchaseFundingSource;
  counterparty?: string | null;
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
  productId?: string | null;
  productName: string;
  quantity: number | null;
  unit: string;
  totalCost: number | null;
  paymentMethod?: PaymentMethod;
  fundingSource?: PurchaseFundingSource;
  supplierName?: string | null;
  note?: string;
};

export type VoiceEntryMoney = {
  type: 'money_entry';
  entryType: MoneyEntryType;
  amount: number | null;
  channel: MoneyChannel;
  reason: string;
  counterparty?: string | null;
  fundingSource?: PurchaseFundingSource;
  accountCredited?: boolean;
  note?: string;
};

export interface SavedVoiceOutcome {
  kind: 'sale' | 'expense' | 'stock_loss' | 'purchase' | 'money_entry';
  reference?: string;
  amount: number | null;
  profit?: number | null;
  paymentMethod?: PaymentMethod;
  quantityDelta?: number;
  unit?: string;
  label: string;
  whereItWent: string;
  autoSaved?: boolean;
}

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
  | VoiceEntryMoney
  | VoiceEntryQuestion;

export interface VoiceCustomerFollowUp {
  name: string;
  note: string;
}

export interface VoiceReport {
  headline: string;
  businessMood: 'positive' | 'mixed' | 'caution' | 'neutral';
  keyHighlights: string[];
  cashflowNarrative: string;
  actionItems: string[];
  watchouts: string[];
  customerFollowUps: VoiceCustomerFollowUp[];
  shareableWhatsappNote: string;
  nextVoiceTip: string;
}

export interface VoiceAnalyzeResponse {
  hasSpeech: boolean;
  detectedLanguage: string;
  transcript: string;
  englishMeaning: string;
  summary: string;
  entries: VoiceParsedEntry[];
  report?: VoiceReport;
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

async function parseVoiceApiResponse(
  res: Response,
  fallbackMessage: string
): Promise<VoiceAnalyzeResponse> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const payload = isJson
    ? ((await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: VoiceAnalyzeResponse;
        error?: { code?: string; message?: string };
      } | null)
    : null;

  if (res.ok && payload?.ok && payload.data) {
    return payload.data;
  }

  if (payload?.error?.message) {
    throw new AppDomainError(
      (payload.error.code as AppDomainError['code']) || 'ASSISTANT_UNAVAILABLE',
      payload.error.message
    );
  }

  if (res.status === 413) {
    throw new AppDomainError(
      'VALIDATION_ERROR',
      'That recording is too large for the server. Please record under 45 seconds or upload a smaller clip.'
    );
  }
  if (res.status === 401) {
    throw new AppDomainError(
      'UNAUTHENTICATED',
      'Your session expired. Please sign in again and retry.'
    );
  }
  if (res.status === 404 || res.status === 405) {
    throw new AppDomainError(
      'ASSISTANT_UNAVAILABLE',
      `Voice notes server route is not reachable right now (HTTP ${res.status}). Please redeploy the latest update with the API server enabled.`
    );
  }
  if (res.status === 502 || res.status === 504) {
    throw new AppDomainError(
      'ASSISTANT_UNAVAILABLE',
      `The server took too long to analyze that note (HTTP ${res.status}). Please try a shorter recording or switch to Type daily note.`
    );
  }
  if (!isJson) {
    throw new AppDomainError(
      'ASSISTANT_UNAVAILABLE',
      `Voice note service returned an invalid response (HTTP ${res.status}). Please try again shortly.`
    );
  }

  throw new AppDomainError('ASSISTANT_UNAVAILABLE', fallbackMessage);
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

  let res: Response;
  try {
    res = await fetch('/api/v1/voice/analyze', {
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
  } catch {
    throw new AppDomainError(
      'ASSISTANT_UNAVAILABLE',
      'Could not reach the server. Check your internet connection and try again.'
    );
  }

  const data = await parseVoiceApiResponse(
    res,
    'Could not analyze that voice note right now. Please try again.'
  );

  if (!state.isDemoMode && data.hasSpeech) {
    try {
      await billingService.consumeAiScanQuota(params.merchantId);
    } catch {
      // Do not block a completed transcription if the usage counter write hiccups.
    }
  }

  return data;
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

  let res: Response;
  try {
    res = await fetch('/api/v1/voice/analyze-text', {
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
  } catch {
    throw new AppDomainError(
      'ASSISTANT_UNAVAILABLE',
      'Could not reach the server. Check your internet connection and try again.'
    );
  }

  const data = await parseVoiceApiResponse(
    res,
    'Could not sort that note right now. Please try again.'
  );

  if (!state.isDemoMode && data.hasSpeech) {
    try {
      await billingService.consumeAiScanQuota(params.merchantId);
    } catch {
      // Non-fatal counter error
    }
  }

  return data;
}

function normalizeMatchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchProductForVoiceEntry(
  products: Product[],
  productId?: string | null,
  spokenName?: string | null
): Product | null {
  if (productId) {
    const byId = products.find((p) => p.id === productId);
    if (byId) return byId;
  }
  const query = normalizeMatchText(spokenName || '');
  if (!query || query.length < 2) return null;

  const exact = products.find((p) => {
    if (normalizeMatchText(p.name) === query) return true;
    return (p.aliases ?? []).some((a) => normalizeMatchText(a) === query);
  });
  if (exact) return exact;

  const substringMatches = products.filter((p) => {
    const name = normalizeMatchText(p.name);
    if (name && (name.includes(query) || query.includes(name))) return true;
    return (p.aliases ?? []).some((a) => {
      const alias = normalizeMatchText(a);
      return alias && (alias.includes(query) || query.includes(alias));
    });
  });
  if (substringMatches.length === 1) return substringMatches[0];

  const qTokens = query.split(' ').filter((t) => t.length >= 2);
  if (qTokens.length === 0) return null;
  let best: { product: Product; score: number } | null = null;
  let secondScore = 0;
  for (const p of products) {
    const hay = normalizeMatchText([p.name, ...(p.aliases ?? [])].join(' '));
    const hits = qTokens.filter((t) => hay.includes(t)).length;
    const score = hits / qTokens.length;
    if (hits > 0 && (!best || score > best.score)) {
      secondScore = best?.score ?? 0;
      best = { product: p, score };
    } else if (hits > 0 && score > secondScore) {
      secondScore = score;
    }
  }
  if (best && best.score >= 0.6 && best.score > secondScore) {
    return best.product;
  }
  return null;
}

export function enrichVoiceEntriesWithProducts(
  entries: VoiceParsedEntry[],
  products: Product[]
): VoiceParsedEntry[] {
  return entries.map((entry) => {
    if (entry.type === 'sale') {
      const matched = matchProductForVoiceEntry(products, entry.productId, entry.productName);
      if (!matched) return entry;
      const derivedUnitPrice =
        entry.unitPrice ??
        (entry.totalAmount != null && entry.quantity && entry.quantity > 0
          ? Math.round((entry.totalAmount / entry.quantity) * 100) / 100
          : matched.defaultSellingPrice ?? null);
      const derivedTotal =
        entry.totalAmount ??
        (derivedUnitPrice != null && entry.quantity && entry.quantity > 0
          ? Math.round(derivedUnitPrice * entry.quantity * 100) / 100
          : null);
      return {
        ...entry,
        productId: matched.id,
        productName: matched.name,
        unit:
          entry.unit && entry.unit !== 'piece'
            ? entry.unit
            : matched.baseUnit || entry.unit || 'piece',
        unitPrice: derivedUnitPrice,
        totalAmount: derivedTotal,
      };
    }
    if (entry.type === 'stock_loss') {
      const matched = matchProductForVoiceEntry(products, entry.productId, entry.productName);
      if (!matched) return entry;
      return {
        ...entry,
        productId: matched.id,
        productName: matched.name,
        unit:
          entry.unit && entry.unit !== 'piece'
            ? entry.unit
            : matched.baseUnit || entry.unit || 'piece',
      };
    }
    if (entry.type === 'purchase') {
      const matched = matchProductForVoiceEntry(products, entry.productId, entry.productName);
      if (!matched) return entry;
      return {
        ...entry,
        productId: matched.id,
        productName: matched.name,
        unit:
          entry.unit && entry.unit !== 'piece'
            ? entry.unit
            : matched.baseUnit || entry.unit || 'piece',
      };
    }
    return entry;
  });
}

export function isVoiceEntryReadyToAutoSave(
  entry: VoiceParsedEntry,
  products: Product[]
): boolean {
  if (entry.type === 'sale') {
    if (!entry.productId || !entry.quantity || entry.quantity <= 0) return false;
    const prod = products.find((p) => p.id === entry.productId);
    if (!prod) return false;
    return (
      (entry.unitPrice != null && entry.unitPrice > 0) ||
      (entry.totalAmount != null && entry.totalAmount > 0) ||
      (prod.defaultSellingPrice != null && prod.defaultSellingPrice > 0)
    );
  }
  if (entry.type === 'expense') {
    return Boolean(entry.amount && entry.amount > 0 && (entry.description || entry.category));
  }
  if (entry.type === 'stock_loss') {
    return Boolean(entry.productId && entry.quantity && entry.quantity > 0);
  }
  if (entry.type === 'purchase') {
    return Boolean(
      entry.quantity && entry.quantity > 0 && (entry.productId || entry.productName?.trim())
    );
  }
  if (entry.type === 'money_entry') {
    return Boolean(entry.amount && entry.amount > 0 && entry.reason?.trim());
  }
  return false;
}

export async function saveVoiceEntryToRecords(params: {
  merchantId: string;
  timezone?: string;
  products: Product[];
  entry: VoiceParsedEntry;
  detectedLanguage?: string;
  transcript?: string;
  englishMeaning?: string;
  autoSaved?: boolean;
}): Promise<SavedVoiceOutcome | null> {
  const { merchantId, timezone = 'Africa/Lagos', products, entry, autoSaved } = params;

  if (entry.type === 'sale') {
    if (!entry.productId) {
      throw new Error('Choose a matching product from your shelf before saving.');
    }
    if (!entry.quantity || entry.quantity <= 0) {
      throw new Error('Enter the quantity sold.');
    }
    const prod = products.find((p) => p.id === entry.productId);
    const unitPrice =
      entry.unitPrice ??
      (entry.totalAmount != null && entry.quantity > 0
        ? Math.round((entry.totalAmount / entry.quantity) * 100) / 100
        : prod?.defaultSellingPrice);
    const unit = entry.unit || prod?.baseUnit || 'piece';

    const sale = await salesService.createSale({
      merchantId,
      items: [
        {
          productId: entry.productId,
          quantity: entry.quantity,
          unit,
          unitPrice: unitPrice ?? undefined,
          isEstimatedQuantity: Boolean(entry.isEstimated),
        },
      ],
      paymentMethod: entry.paymentMethod,
      customerLabel: entry.customerLabel || undefined,
      notes: `Recorded via voice notes${params.detectedLanguage ? ` (${params.detectedLanguage})` : ''}: ${params.transcript || ''}`.slice(
        0,
        300
      ),
      sellAnyway: true,
    });

    const firstItem = sale.items[0];
    const profit =
      firstItem && firstItem.unitCostSnapshot != null && firstItem.lineTotal != null
        ? Math.round(
            (firstItem.lineTotal - firstItem.unitCostSnapshot * firstItem.baseUnitQuantity) * 100
          ) / 100
        : null;
    const balanceDest =
      entry.paymentMethod === 'Credit / unpaid'
        ? 'Customer debt (unpaid)'
        : `${entry.paymentMethod} balance`;

    return {
      kind: 'sale',
      reference: sale.reference,
      amount: sale.totalAmount ?? entry.totalAmount ?? null,
      profit,
      paymentMethod: entry.paymentMethod,
      quantityDelta: -entry.quantity,
      unit,
      label: `${entry.quantity} ${unit} ${prod?.name ?? entry.productName}`,
      whereItWent: `Added to Sales & ${balanceDest}. Deducted ${entry.quantity} ${unit} from shelf stock.`,
      autoSaved,
    };
  }

  if (entry.type === 'expense') {
    if (!entry.amount || entry.amount <= 0) {
      throw new Error('Enter the expense amount before saving.');
    }
    const expense = await expenseService.createExpense({
      merchantId,
      category: entry.category,
      description: entry.description || entry.category,
      amount: entry.amount,
      paymentMethod: entry.paymentMethod,
      fundingSource: entry.fundingSource,
      counterparty: entry.counterparty?.trim() || undefined,
    });

    const bucketNote =
      expense.fundingSource === 'profit'
        ? ' Bucket: From profit (reduces Profit left).'
        : expense.fundingSource === 'goods_capital'
        ? ' Bucket: Goods capital (deducted from Capital Remaining).'
        : expense.fundingSource === 'owner_capital'
        ? ' Bucket: Owner personal pocket (outside shop cash).'
        : '';
    const payeeNote = expense.counterparty ? ` Paid to: ${expense.counterparty}.` : '';

    return {
      kind: 'expense',
      reference: expense.reference,
      amount: expense.amount,
      paymentMethod: expense.paymentMethod,
      label: `${expense.description} (${expense.category})`,
      whereItWent: `Deducted from ${expense.paymentMethod} & Total Cash under Operating Expenses.${bucketNote}${payeeNote} Shelf stock untouched.`,
      autoSaved,
    };
  }

  if (entry.type === 'stock_loss') {
    if (!entry.productId) {
      throw new Error('Select the product that was damaged or lost.');
    }
    if (!entry.quantity || entry.quantity <= 0) {
      throw new Error('Enter the quantity lost.');
    }
    const prod = products.find((p) => p.id === entry.productId);
    const unit = entry.unit || prod?.baseUnit || 'piece';
    await returnsAndLossService.recordStockLoss({
      merchantId,
      productId: entry.productId,
      quantity: entry.quantity,
      unit,
      reason: entry.reason,
      notes: entry.note || `From voice note: ${params.englishMeaning || ''}`.slice(0, 240),
    });

    return {
      kind: 'stock_loss',
      amount: null,
      quantityDelta: -entry.quantity,
      unit,
      label: `${entry.quantity} ${unit} ${prod?.name ?? entry.productName} (${entry.reason})`,
      whereItWent: `Removed ${entry.quantity} ${unit} from shelf stock under Stock Loss (${entry.reason}).`,
      autoSaved,
    };
  }

  if (entry.type === 'purchase') {
    if (!entry.quantity || entry.quantity <= 0) {
      throw new Error('Enter the quantity bought to restock.');
    }
    const matched = matchProductForVoiceEntry(products, entry.productId, entry.productName);
    const unit = entry.unit || matched?.baseUnit || 'piece';
    const costPerUnit =
      entry.totalCost != null && entry.totalCost >= 0
        ? Math.round((entry.totalCost / entry.quantity) * 100) / 100
        : matched?.currentCost ?? undefined;
    const todayDate = toBusinessDate(new Date().toISOString(), timezone);

    const purchase = await purchaseService.createPurchase({
      merchantId,
      supplierName: entry.supplierName?.trim() || 'Open market / unspecified',
      purchaseDate: todayDate,
      ...(entry.paymentMethod ? { paidFrom: entry.paymentMethod } : {}),
      ...(entry.fundingSource ? { fundingSource: entry.fundingSource } : {}),
      paymentNote: entry.note || (params.transcript ? `From voice note: ${params.transcript}`.slice(0, 240) : undefined),
      items: [
        {
          productId: matched?.id ?? null,
          newProductName: matched ? undefined : entry.productName.trim() || 'Restocked item',
          orderedQuantity: entry.quantity,
          receivedQuantity: entry.quantity,
          unit,
          costPerUnit,
          notes: entry.note || `Added via voice note: ${params.transcript || ''}`.slice(0, 240),
        },
      ],
    });

    const paidFromText = entry.paymentMethod
      ? ` Paid via ${entry.paymentMethod === 'Cash' ? 'Cash in hand' : entry.paymentMethod}.`
      : '';
    const bucketText =
      entry.fundingSource === 'profit'
        ? ' Bucket: From profit.'
        : entry.fundingSource === 'owner_capital'
        ? ' Bucket: New capital added.'
        : entry.fundingSource === 'goods_capital'
        ? ' Bucket: Goods capital.'
        : '';

    return {
      kind: 'purchase',
      reference: purchase.reference,
      amount: purchase.totalCost ?? entry.totalCost ?? null,
      quantityDelta: entry.quantity,
      unit,
      label: `${entry.quantity} ${unit} ${matched?.name ?? entry.productName}`,
      whereItWent: matched
        ? `Added +${entry.quantity} ${unit} to shelf stock & recorded under Purchases (Goods bought).${paidFromText}${bucketText}`
        : `Created "${entry.productName}" with +${entry.quantity} ${unit} on shelf & recorded under Purchases.${paidFromText}${bucketText}`,
      autoSaved,
    };
  }

  if (entry.type === 'money_entry') {
    if (!entry.amount || entry.amount <= 0) {
      throw new Error('Enter the amount before saving this money record.');
    }
    if (!entry.reason?.trim()) {
      throw new Error('Enter a clear reason before saving.');
    }
    const todayDate = toBusinessDate(new Date().toISOString(), timezone);
    const created = await moneyService.createEntry({
      merchantId,
      type: entry.entryType,
      amount: entry.amount,
      channel: entry.channel,
      reason: entry.reason.trim(),
      counterparty: entry.counterparty?.trim() || undefined,
      fundingSource: entry.fundingSource,
      accountCredited: entry.accountCredited,
      note: entry.note || (params.transcript ? `From voice note: ${params.transcript}`.slice(0, 240) : undefined),
      businessDate: todayDate,
    });

    const isInflow =
      created.type === 'opening_capital' ||
      created.type === 'capital_added' ||
      created.type === 'profit_added';
    return {
      kind: 'money_entry',
      reference: created.reference,
      amount: created.amount,
      paymentMethod: created.channel,
      label: `${MONEY_ENTRY_LABELS[created.type]}: ${created.reason}`,
      whereItWent:
        created.type === 'personal_withdrawal'
          ? `Saved under Money & Capital (Personal withdrawal). Deducted from ${created.channel}. NOT counted as operating expense.`
          : created.type === 'reinvested_allocation'
          ? 'Saved under Money & Capital (Reinvested funds). No cash double-count.'
          : created.type === 'profit_added'
          ? `Added to Profit bucket${created.accountCredited === false ? '' : ` & ${created.channel}`} under Money & Capital.`
          : isInflow
          ? `Added to Capital & ${created.channel} under Money & Capital.`
          : `Deducted from Capital & ${created.channel} under Money & Capital.`,
      autoSaved,
    };
  }

  return null;
}

