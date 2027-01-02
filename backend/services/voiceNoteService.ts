import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppDomainError } from '../../src/shared';

const VOICE_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const VOICE_TRANSCRIBE_TIMEOUT_MS = 35_000;
const VOICE_HEDGE_DELAY_MS = 6_500;
const VOICE_MODEL_TIMEOUT_MS: Record<(typeof VOICE_MODELS)[number], number> = {
  'gemini-3.5-flash-lite': 18_000,
  'gemini-helium': 26_000,
};
const VOICE_TOTAL_BUDGET_MS = 75_000;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB decoded audio max (~10 min+ speech at 24-32 kbps)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

let cachedApiKey = '';
let cachedAiClient: GoogleGenAI | null = null;
let cachedAudioAiClient: GoogleGenAI | null = null;

function getAiClients(apiKey: string): { ai: GoogleGenAI; audioAi: GoogleGenAI } {
  if (cachedApiKey !== apiKey || !cachedAiClient || !cachedAudioAiClient) {
    cachedApiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    // Pre-recorded audio transcription (gemini-3.5-transcribe) requires v1beta on SDK 3.x+
    cachedAudioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: cachedAiClient, audioAi: cachedAudioAiClient };
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
  'audio/3gpp',
  'audio/3gpp2',
  'audio/amr',
  'audio/x-caf',
]);

export const EXPENSE_CATEGORIES = [
  'Transportation',
  'Fuel',
  'Electricity',
  'Packaging',
  'Rent',
  'Staff-related operating costs',
  'Repairs',
  'Other',
] as const;

export const STOCK_LOSS_REASONS = [
  'Damaged',
  'Expired',
  'Spoiled',
  'Missing',
  'Used internally',
] as const;

export const PAYMENT_METHODS = [
  'Cash',
  'Transfer',
  'POS',
  'Credit / unpaid',
  'Other',
] as const;

export const PURCHASE_FUNDING_SOURCES = [
  'goods_capital',
  'profit',
  'owner_capital',
] as const;

export const MONEY_ENTRY_TYPES = [
  'opening_capital',
  'capital_added',
  'profit_added',
  'capital_withdrawn',
  'personal_withdrawal',
  'reinvested_allocation',
] as const;

export const VoiceAnalyzeInputSchema = z.object({
  merchantId: z.string().max(160).optional(),
  audioBase64: z.string().min(16).max(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 256),
  mimeType: z.string().max(160).optional().default('audio/webm'),
  fileName: z.string().max(260).optional(),
  language: z.enum(['en', 'simple_ng', 'pidgin']).optional().default('en'),
  products: z.array(z.unknown()).max(400).optional().default([]),
});

export const VoiceAnalyzeTextInputSchema = z.object({
  merchantId: z.string().max(160).optional(),
  text: z.string().trim().min(2).max(4000),
  language: z.enum(['en', 'simple_ng', 'pidgin']).optional().default('en'),
  products: z.array(z.unknown()).max(400).optional().default([]),
});

type SanitizedVoiceProduct = {
  id: string;
  name: string;
  unit: string;
  price: number | null;
  aliases: string[];
};

function sanitizeProductList(rawProducts: unknown[]): SanitizedVoiceProduct[] {
  const safe: SanitizedVoiceProduct[] = [];
  for (const item of rawProducts) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const id = typeof p.id === 'string' ? p.id.trim().slice(0, 120) : '';
    const name = typeof p.name === 'string' ? p.name.trim().slice(0, 160) : '';
    if (!id || !name) continue;
    const unitRaw = typeof p.baseUnit === 'string' ? p.baseUnit.trim() : '';
    const unit = (unitRaw || 'piece').slice(0, 40);
    const price =
      typeof p.sellingPrice === 'number' && Number.isFinite(p.sellingPrice) && p.sellingPrice >= 0
        ? p.sellingPrice
        : null;
    const aliases = Array.isArray(p.aliases)
      ? p.aliases
          .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
          .map((a) => a.trim().slice(0, 80))
          .slice(0, 6)
      : [];
    safe.push({ id, name, unit, price, aliases });
    if (safe.length >= 120) break;
  }
  return safe;
}

function formatCompactCatalogue(
  products: SanitizedVoiceProduct[],
  queryText?: string
): string {
  if (products.length === 0) return 'none';
  let selected = products;
  if (queryText && queryText.trim().length > 0 && products.length > 25) {
    const qLower = queryText.toLowerCase();
    const tokens = new Set(
      qLower
        .split(/[^a-z0-9]+/i)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    );
    const scored = products.map((p) => {
      let score = 0;
      const nameLower = p.name.toLowerCase();
      if (qLower.includes(nameLower)) score += 10;
      for (const word of nameLower.split(/[^a-z0-9]+/i)) {
        if (word.length >= 2 && tokens.has(word)) score += 3;
      }
      for (const alias of p.aliases) {
        const aLower = alias.toLowerCase();
        if (qLower.includes(aLower)) score += 8;
        for (const word of aLower.split(/[^a-z0-9]+/i)) {
          if (word.length >= 2 && tokens.has(word)) score += 2;
        }
      }
      return { product: p, score };
    });
    const matched = scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
      .map((s) => s.product);
    if (matched.length > 0) {
      selected = matched;
    } else {
      selected = products.slice(0, 20);
    }
  } else {
    selected = products.slice(0, 40);
  }
  return selected
    .map((p) => {
      const pricePart = p.price !== null ? String(p.price) : '';
      const aliasPart = p.aliases.length > 0 ? ` [${p.aliases.slice(0, 3).join(',')}]` : '';
      return `${p.id}|${p.name}${aliasPart}|${p.unit}|${pricePart}`;
    })
    .join('\n');
}

export const VoiceSaleEntrySchema = z.object({
  type: z.literal('sale'),
  productId: z.string().nullable(),
  productName: z.string(),
  quantity: z.number().positive().nullable(),
  unit: z.string().default('piece'),
  unitPrice: z.number().nonnegative().nullable(),
  totalAmount: z.number().nonnegative().nullable(),
  paymentMethod: z.enum(PAYMENT_METHODS).default('Cash'),
  customerLabel: z.string().nullable().optional(),
  isEstimated: z.boolean().default(false),
  note: z.string().default(''),
});

export const VoiceExpenseEntrySchema = z.object({
  type: z.literal('expense'),
  category: z.enum(EXPENSE_CATEGORIES).default('Other'),
  description: z.string().min(1),
  amount: z.number().positive().nullable(),
  paymentMethod: z.enum(['Cash', 'Transfer', 'POS', 'Other']).default('Cash'),
  fundingSource: z.enum(PURCHASE_FUNDING_SOURCES).optional(),
  counterparty: z.string().nullable().optional(),
  note: z.string().default(''),
});

export const VoiceStockLossEntrySchema = z.object({
  type: z.literal('stock_loss'),
  productId: z.string().nullable(),
  productName: z.string(),
  quantity: z.number().positive().nullable(),
  unit: z.string().default('piece'),
  reason: z.enum(STOCK_LOSS_REASONS).default('Damaged'),
  note: z.string().default(''),
});

export const VoicePurchaseEntrySchema = z.object({
  type: z.literal('purchase'),
  productId: z.string().nullable().optional(),
  productName: z.string(),
  quantity: z.number().positive().nullable(),
  unit: z.string().default('piece'),
  totalCost: z.number().nonnegative().nullable(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  fundingSource: z.enum(PURCHASE_FUNDING_SOURCES).optional(),
  supplierName: z.string().nullable().optional(),
  note: z.string().default(''),
});

export const VoiceMoneyEntrySchema = z.object({
  type: z.literal('money_entry'),
  entryType: z.enum(MONEY_ENTRY_TYPES).default('personal_withdrawal'),
  amount: z.number().positive().nullable(),
  channel: z.enum(['Cash', 'Transfer', 'POS', 'Other']).default('Cash'),
  reason: z.string().min(1),
  counterparty: z.string().nullable().optional(),
  fundingSource: z.enum(PURCHASE_FUNDING_SOURCES).optional(),
  accountCredited: z.boolean().optional(),
  note: z.string().default(''),
});

export const VoiceQuestionEntrySchema = z.object({
  type: z.literal('question'),
  prompt: z.string().min(1),
  note: z.string().default(''),
});

export const VoiceEntrySchema = z.discriminatedUnion('type', [
  VoiceSaleEntrySchema,
  VoiceExpenseEntrySchema,
  VoiceStockLossEntrySchema,
  VoicePurchaseEntrySchema,
  VoiceMoneyEntrySchema,
  VoiceQuestionEntrySchema,
]);

export const VoiceCustomerFollowUpSchema = z.object({
  name: z.string().min(1),
  note: z.string().min(1),
});

export const VoiceReportSchema = z.object({
  headline: z.string().default(''),
  businessMood: z.enum(['positive', 'mixed', 'caution', 'neutral']).default('neutral'),
  keyHighlights: z.array(z.string()).max(6).default([]),
  cashflowNarrative: z.string().default(''),
  actionItems: z.array(z.string()).max(5).default([]),
  watchouts: z.array(z.string()).max(4).default([]),
  customerFollowUps: z.array(VoiceCustomerFollowUpSchema).max(6).default([]),
  shareableWhatsappNote: z.string().default(''),
  nextVoiceTip: z.string().default(''),
});

export type VoiceReport = z.infer<typeof VoiceReportSchema>;

export const VoiceAnalyzeResultSchema = z.object({
  hasSpeech: z.boolean(),
  detectedLanguage: z.string().default('English'),
  transcript: z.string().default(''),
  englishMeaning: z.string().default(''),
  summary: z.string().default(''),
  entries: z.array(VoiceEntrySchema).max(20).default([]),
  report: VoiceReportSchema.optional(),
});

export type VoiceAnalyzeResult = z.infer<typeof VoiceAnalyzeResultSchema>;
export type VoiceAnalyzeInput = z.infer<typeof VoiceAnalyzeInputSchema>;

function inferMimeFromFileName(fileName?: string): string {
  if (!fileName) return '';
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.3gp') || lower.endsWith('.3gpp')) return 'audio/3gpp';
  if (lower.endsWith('.amr')) return 'audio/amr';
  if (lower.endsWith('.caf')) return 'audio/x-caf';
  return '';
}

function normalizeAudioMimeType(rawMime: string, fileName?: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base || base === 'application/octet-stream') {
    return inferMimeFromFileName(fileName) || 'audio/webm';
  }
  if (base === 'audio/m4a' || base === 'audio/x-m4a' || base === 'video/mp4') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3' || base === 'audio/x-mpeg') return 'audio/mpeg';
  if (base === 'audio/opus' || base === 'application/ogg') return 'audio/ogg';
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'audio/x-aac') return 'audio/aac';
  if (base === 'audio/x-flac') return 'audio/flac';
  if (base === 'audio/3gp') return 'audio/3gpp';
  return base;
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Model response did not contain valid JSON.');
  }
}

function stripDataUrlPrefix(rawBase64: string): string {
  const trimmed = rawBase64.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function withTimeout<T>(
  factory: (signal: AbortSignal) => Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    factory(controller.signal).finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`${label} timed out after ${ms}ms`));
      }, ms);
    }),
  ]);
}

const VOICE_SYSTEM_INSTRUCTION = `You are the voice note listener for Sticksmartix, a shop record app used by Nigerian sellers.
You fluently understand spoken Yoruba, Nigerian Pidgin, Nigerian English, standard English, and mixed code-switching between them.

CRITICAL HONESTY RULE (MANDATORY):
- ONLY transcribe words that are ACTUALLY SPOKEN in the provided audio clip.
- If the audio is silent, mostly background noise, static, music, too quiet, or unintelligible, you MUST return:
  hasSpeech: false, detectedLanguage: "None", transcript: "", englishMeaning: "", summary: "No clear speech detected.", entries: []
- NEVER invent, imagine, guess, or hallucinate sales, products, amounts, or phrases that were not clearly spoken in the audio.

WHEN CLEAR SPEECH IS PRESENT:
1. Transcribe the exact spoken words faithfully ("transcript").
2. Translate or clarify into plain English ("englishMeaning").
3. Detect EVERY distinct shop event or question spoken and place it into "entries":
   - "sale": goods sold to a customer. Match "productId" and "productName" against the merchant product catalogue if there is a clear match (otherwise set productId to null and keep the spoken item name). Understand Yoruba number words (okan/mokan=1, meji=2, meta=3, merin=4, marun=5, mefa=6, meje=7, mejo=8, mesan=9, mewa=10, ogorun=100, egberun=1000). Set isEstimated=true for approximate words. Do NOT invent a quantity or amount that was not spoken. Use paymentMethod "Transfer" for bank transfer/alert, "POS" for POS/card, "Credit / unpaid" for unpaid/credit/owing, otherwise "Cash".
   - "expense": money spent running the shop (fuel, transport, electricity, packaging, rent, staff costs, repairs, emergency shop payment, or other). Pick the closest category from the enum, extract the numeric amount into "amount", set "fundingSource" ("profit" if spent from shop profit/gain, "owner_capital" if paid from owner personal pocket outside the shop, or "goods_capital" if the speaker says they used their capital, business capital, money for goods, sales money, or "not my profit/gain") when mentioned, and extract "counterparty" (who was paid) when mentioned. Do NOT classify stock restocking or personal family withdrawals as an expense.
   - "stock_loss": goods damaged, spoiled, expired, missing/stolen, or used internally. Match productId if clearly in the catalogue.
   - "purchase": new goods bought from a supplier to restock the shop. Match "productId" and "productName" against the merchant product catalogue if there is a clear match (otherwise set productId to null and keep the spoken item name). Always extract total cost into "totalCost" when mentioned, set "paymentMethod" ("Cash" for cash in hand, "Transfer" for bank transfer, "POS", or "Credit / unpaid" if bought on credit) when mentioned, and set "fundingSource" ("profit" if bought from shop profit, "owner_capital" if paid from personal money / own pocket / new capital added / borrowed, or "goods_capital" if bought from sales money / business goods capital / reinvested) when mentioned.
   - "money_entry": owner capital and personal money records that are NOT sales or shop operating expenses. Use "entryType":
     * "opening_capital" when starting a shop with initial capital.
     * "capital_added" when the owner, partner, or someone adds new capital (or puts a gift/party money into capital).
     * "profit_added" when someone gives the owner extra money/gift (e.g. at a party) and they want it added into profit rather than capital.
     * "capital_withdrawn" when capital is removed/returned to the owner.
     * "personal_withdrawal" when the owner takes money out for personal/family/non-shop use (school fees, party, aso ebi, clothes, bag, shoes, family upkeep — NEVER put personal withdrawals inside "expense").
     * "reinvested_allocation" when money/profit is set aside or retained to reinvest in the business.
     Extract "amount", "channel" ("Cash"|"Transfer"|"POS"|"Other"), "reason" (clear short description), optional "counterparty" (who gave or received the money), optional "fundingSource" ("profit"|"goods_capital"|"owner_capital" for withdrawals), and optional "accountCredited" (boolean if money was actually deposited/put into the shop account/cash box).
   - "question": any general question, profit/loss question, daily reflection, or advice request for the assistant.
4. Write a warm, short 1-2 sentence "summary" in the requested app language ("en", "simple_ng", or "pidgin"). Never use long em-dashes.
5. ALWAYS draft a deeply helpful, practical executive "report" object from ANYTHING the user said (even if they only spoke about market news, staff, suppliers, plans, slow sales, or advice, with zero invented financial records):
   - "headline": short punchy 4-8 word title describing the day or note.
   - "businessMood": "positive", "mixed", "caution", or "neutral".
   - "keyHighlights": 2-5 crisp bullet strings capturing every concrete fact mentioned (sales, spend, restocks, capital added, personal withdrawals, losses, supplier prices, customer requests, or plans).
   - "cashflowNarrative": clear 2-3 sentence explanation in the requested language explaining what money came in, what went out for expenses, what was withdrawn personally, what was put back into buying goods, and what stands out about the note. Never invent figures not spoken.
   - "actionItems": 2-4 practical next steps based directly on what the user mentioned (e.g., follow up on unpaid credit, restock a fast-moving item, check spoiled stock, set missing cost prices).
   - "watchouts": 0-3 honest risks or reminders spotted in the note (e.g., unpaid credit not yet cash, damaged stock, missing amounts).
   - "customerFollowUps": array of { "name": string, "note": string } for any customer, debtor, staff member, or supplier mentioned (empty array if none).
   - "shareableWhatsappNote": crisp, ready-to-send close-of-day message for WhatsApp summarizing what was said (no emojis overload, plain clean lines, never use long em-dashes).
   - "nextVoiceTip": one short friendly tip on what detail to mention next time (like unit price, payment method, funding bucket, or who was paid) to unlock an even sharper report.
6. NEVER mention backend systems, code, or how the app was built. Return ONLY a compact valid JSON object with keys: hasSpeech (boolean), detectedLanguage (string), transcript (string), englishMeaning (string), summary (string), entries (array of objects each with "type": "sale"|"expense"|"stock_loss"|"purchase"|"money_entry"|"question" and only the relevant fields: productId, productName, quantity, unit, unitPrice, totalAmount, amount, totalCost, paymentMethod ["Cash"|"Transfer"|"POS"|"Credit / unpaid"|"Other"], channel ["Cash"|"Transfer"|"POS"|"Other"], entryType ["opening_capital"|"capital_added"|"profit_added"|"capital_withdrawn"|"personal_withdrawal"|"reinvested_allocation"], fundingSource ["goods_capital"|"profit"|"owner_capital"], counterparty, accountCredited, category ["Transportation"|"Fuel"|"Electricity"|"Packaging"|"Rent"|"Staff-related operating costs"|"Repairs"|"Other"], reason, description, customerLabel, supplierName, isEstimated, prompt, note), report (object with headline, businessMood, keyHighlights, cashflowNarrative, actionItems, watchouts, customerFollowUps, shareableWhatsappNote, nextVoiceTip). Omit null/empty optional keys inside entries to keep JSON concise.`;

function coerceParsedEntries(rawEntries: unknown[]): VoiceAnalyzeResult['entries'] {
  const safe: VoiceAnalyzeResult['entries'] = [];
  for (const raw of rawEntries) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const type = item.type;

    if (type === 'sale') {
      const parsed = VoiceSaleEntrySchema.safeParse({
        type: 'sale',
        productId: typeof item.productId === 'string' && item.productId.trim() ? item.productId.trim() : null,
        productName:
          typeof item.productName === 'string' && item.productName.trim()
            ? item.productName.trim()
            : 'Sold item',
        quantity:
          typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
            ? item.quantity
            : null,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'piece',
        unitPrice:
          typeof item.unitPrice === 'number' && Number.isFinite(item.unitPrice) && item.unitPrice >= 0
            ? item.unitPrice
            : null,
        totalAmount:
          typeof item.totalAmount === 'number' && Number.isFinite(item.totalAmount) && item.totalAmount >= 0
            ? item.totalAmount
            : null,
        paymentMethod: PAYMENT_METHODS.includes(item.paymentMethod as (typeof PAYMENT_METHODS)[number])
          ? item.paymentMethod
          : 'Cash',
        customerLabel:
          typeof item.customerLabel === 'string' && item.customerLabel.trim()
            ? item.customerLabel.trim()
            : null,
        isEstimated: Boolean(item.isEstimated),
        note: typeof item.note === 'string' ? item.note.trim() : '',
      });
      if (parsed.success) safe.push(parsed.data);
    } else if (type === 'expense') {
      const desc =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : typeof item.note === 'string' && item.note.trim()
          ? item.note.trim()
          : typeof item.category === 'string'
          ? item.category
          : 'Shop expense';
      const method =
        item.paymentMethod === 'Transfer' ||
        item.paymentMethod === 'POS' ||
        item.paymentMethod === 'Other'
          ? item.paymentMethod
          : 'Cash';
      const rawNoteText = `${desc} ${typeof item.note === 'string' ? item.note : ''}`;
      const numMatch = rawNoteText.replace(/,/g, '').match(/\b(\d+(?:\.\d{1,2})?)\b/);
      const fallbackAmount = numMatch ? Number(numMatch[1]) : null;
      const parsedAmount =
        typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0
          ? item.amount
          : typeof item.totalAmount === 'number' &&
            Number.isFinite(item.totalAmount) &&
            item.totalAmount > 0
          ? item.totalAmount
          : fallbackAmount && Number.isFinite(fallbackAmount) && fallbackAmount > 0
          ? fallbackAmount
          : null;
      const parsed = VoiceExpenseEntrySchema.safeParse({
        type: 'expense',
        category: EXPENSE_CATEGORIES.includes(item.category as (typeof EXPENSE_CATEGORIES)[number])
          ? item.category
          : 'Other',
        description: desc,
        amount: parsedAmount,
        paymentMethod: method,
        fundingSource: PURCHASE_FUNDING_SOURCES.includes(
          item.fundingSource as (typeof PURCHASE_FUNDING_SOURCES)[number]
        )
          ? item.fundingSource
          : undefined,
        counterparty:
          typeof item.counterparty === 'string' && item.counterparty.trim()
            ? item.counterparty.trim()
            : null,
        note: typeof item.note === 'string' ? item.note.trim() : '',
      });
      if (parsed.success) safe.push(parsed.data);
    } else if (type === 'stock_loss') {
      const parsed = VoiceStockLossEntrySchema.safeParse({
        type: 'stock_loss',
        productId: typeof item.productId === 'string' && item.productId.trim() ? item.productId.trim() : null,
        productName:
          typeof item.productName === 'string' && item.productName.trim()
            ? item.productName.trim()
            : 'Damaged item',
        quantity:
          typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
            ? item.quantity
            : null,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'piece',
        reason: STOCK_LOSS_REASONS.includes(item.reason as (typeof STOCK_LOSS_REASONS)[number])
          ? item.reason
          : 'Damaged',
        note: typeof item.note === 'string' ? item.note.trim() : '',
      });
      if (parsed.success) safe.push(parsed.data);
    } else if (type === 'purchase') {
      const parsed = VoicePurchaseEntrySchema.safeParse({
        type: 'purchase',
        productId: typeof item.productId === 'string' && item.productId.trim() ? item.productId.trim() : null,
        productName:
          typeof item.productName === 'string' && item.productName.trim()
            ? item.productName.trim()
            : 'Restocked goods',
        quantity:
          typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
            ? item.quantity
            : null,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'piece',
        totalCost:
          typeof item.totalCost === 'number' && Number.isFinite(item.totalCost) && item.totalCost >= 0
            ? item.totalCost
            : typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount >= 0
            ? item.amount
            : null,
        paymentMethod: PAYMENT_METHODS.includes(item.paymentMethod as (typeof PAYMENT_METHODS)[number])
          ? item.paymentMethod
          : undefined,
        fundingSource: PURCHASE_FUNDING_SOURCES.includes(
          item.fundingSource as (typeof PURCHASE_FUNDING_SOURCES)[number]
        )
          ? item.fundingSource
          : undefined,
        supplierName:
          typeof item.supplierName === 'string' && item.supplierName.trim()
            ? item.supplierName.trim()
            : null,
        note: typeof item.note === 'string' ? item.note.trim() : '',
      });
      if (parsed.success) safe.push(parsed.data);
    } else if (type === 'money_entry') {
      const ch =
        item.channel === 'Transfer' || item.channel === 'POS' || item.channel === 'Other'
          ? item.channel
          : item.paymentMethod === 'Transfer' ||
            item.paymentMethod === 'POS' ||
            item.paymentMethod === 'Other'
          ? item.paymentMethod
          : 'Cash';
      const entryType = MONEY_ENTRY_TYPES.includes(
        item.entryType as (typeof MONEY_ENTRY_TYPES)[number]
      )
        ? item.entryType
        : 'personal_withdrawal';
      const amt =
        typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0
          ? item.amount
          : typeof item.totalAmount === 'number' &&
            Number.isFinite(item.totalAmount) &&
            item.totalAmount > 0
          ? item.totalAmount
          : null;
      const reason =
        typeof item.reason === 'string' && item.reason.trim()
          ? item.reason.trim()
          : typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : typeof item.note === 'string' && item.note.trim()
          ? item.note.trim()
          : 'Recorded via voice note';
      const parsed = VoiceMoneyEntrySchema.safeParse({
        type: 'money_entry',
        entryType,
        amount: amt,
        channel: ch,
        reason,
        counterparty:
          typeof item.counterparty === 'string' && item.counterparty.trim()
            ? item.counterparty.trim()
            : null,
        fundingSource: PURCHASE_FUNDING_SOURCES.includes(
          item.fundingSource as (typeof PURCHASE_FUNDING_SOURCES)[number]
        )
          ? item.fundingSource
          : undefined,
        accountCredited:
          typeof item.accountCredited === 'boolean' ? item.accountCredited : undefined,
        note: typeof item.note === 'string' ? item.note.trim() : '',
      });
      if (parsed.success) safe.push(parsed.data);
    } else if (type === 'question') {
      const prompt =
        typeof item.prompt === 'string' && item.prompt.trim()
          ? item.prompt.trim()
          : typeof item.note === 'string' && item.note.trim()
          ? item.note.trim()
          : '';
      if (prompt) {
        safe.push({
          type: 'question',
          prompt,
          note: typeof item.note === 'string' ? item.note.trim() : '',
        });
      }
    }
  }
  return safe.slice(0, 20);
}

function cleanNoEmDash(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\u2014/g, ', ').trim() : '';
}

function cleanStringList(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => cleanNoEmDash(item))
    .filter((s) => s.length > 0)
    .slice(0, max);
}

function coerceVoiceReport(rawReport: unknown): VoiceReport | undefined {
  if (!rawReport || typeof rawReport !== 'object') return undefined;
  const r = rawReport as Record<string, unknown>;
  const moodRaw = typeof r.businessMood === 'string' ? r.businessMood.trim().toLowerCase() : 'neutral';
  const businessMood: VoiceReport['businessMood'] =
    moodRaw === 'positive' || moodRaw === 'mixed' || moodRaw === 'caution' || moodRaw === 'neutral'
      ? moodRaw
      : 'neutral';
  const followUps: Array<{ name: string; note: string }> = [];
  if (Array.isArray(r.customerFollowUps)) {
    for (const item of r.customerFollowUps) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const name = cleanNoEmDash(obj.name);
      const note = cleanNoEmDash(obj.note);
      if (name && note) {
        followUps.push({ name, note });
      }
      if (followUps.length >= 6) break;
    }
  }
  const report: VoiceReport = {
    headline: cleanNoEmDash(r.headline),
    businessMood,
    keyHighlights: cleanStringList(r.keyHighlights, 6),
    cashflowNarrative: cleanNoEmDash(r.cashflowNarrative),
    actionItems: cleanStringList(r.actionItems, 5),
    watchouts: cleanStringList(r.watchouts, 4),
    customerFollowUps: followUps,
    shareableWhatsappNote: cleanNoEmDash(r.shareableWhatsappNote),
    nextVoiceTip: cleanNoEmDash(r.nextVoiceTip),
  };
  const hasContent =
    Boolean(report.headline) ||
    Boolean(report.cashflowNarrative) ||
    report.keyHighlights.length > 0 ||
    report.actionItems.length > 0 ||
    report.watchouts.length > 0 ||
    report.customerFollowUps.length > 0 ||
    Boolean(report.shareableWhatsappNote);
  return hasContent ? report : undefined;
}

export class VoiceNoteService {
  private readonly rateBuckets = new Map<string, number[]>();

  private assertRateLimit(rateKey: string, nowMs: number): void {
    const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
    const recent = (this.rateBuckets.get(rateKey) ?? []).filter((ts) => ts >= cutoff);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      throw new AppDomainError(
        'RATE_LIMITED',
        'Too many voice notes in a short time. Please wait a minute and try again.'
      );
    }
    recent.push(nowMs);
    this.rateBuckets.set(rateKey, recent);
  }

  async analyzeVoiceNote(callerUid: string, rawBody: unknown): Promise<VoiceAnalyzeResult> {
    const parsedInput = VoiceAnalyzeInputSchema.safeParse(rawBody);
    if (!parsedInput.success) {
      console.warn('[VoiceNoteService] Validation failed:', parsedInput.error.issues.slice(0, 3));
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Voice note audio data is invalid or too large. Please keep recordings under 10 minutes.'
      );
    }

    const input = parsedInput.data;
    const normalizedMime = normalizeAudioMimeType(input.mimeType, input.fileName);
    if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        `Unsupported audio format (${normalizedMime || 'unknown'}). Please try recording again or upload an MP3, M4A, WAV, OGG, or WebM clip.`
      );
    }

    const base64Clean = stripDataUrlPrefix(input.audioBase64);
    const decodedBytes = Buffer.from(base64Clean, 'base64');
    if (decodedBytes.length < 180) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'The recording appears empty or too short. Please speak clearly for at least 1 second.'
      );
    }
    if (decodedBytes.length > MAX_AUDIO_BYTES) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Voice note file is too large (max 10 MB). Please record a shorter clip.'
      );
    }

    this.assertRateLimit(input.merchantId || callerUid, Date.now());

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new AppDomainError(
        'ASSISTANT_UNAVAILABLE',
        'Voice note transcription is temporarily unavailable. Please try again shortly.'
      );
    }

    const { ai, audioAi } = getAiClients(apiKey);
    const deadlineMs = Date.now() + VOICE_TOTAL_BUDGET_MS;

    const sanitizedProducts = sanitizeProductList(input.products);
    const catalogueText = sanitizedProducts.length > 0 ? JSON.stringify(sanitizedProducts) : '[]';

    // Stage 1: Fast dedicated speech-to-text via gemini-3.5-transcribe (v1beta)
    let transcribedText: string | null = null;
    try {
      const transcribeTimeout = Math.min(
        VOICE_TRANSCRIBE_TIMEOUT_MS,
        Math.max(5_000, deadlineMs - Date.now() - 12_000)
      );
      const transcription = await withTimeout(
        (signal) =>
          audioAi.interactions.create(
            {
              model: TRANSCRIBE_MODEL,
              input: [
                {
                  type: 'audio',
                  mime_type: normalizedMime,
                  data: base64Clean,
                },
                {
                  type: 'text',
                  text: 'Transcribe this audio verbatim in the spoken language(s), including Yoruba, Nigerian Pidgin, and English words. If the audio is silent or has no intelligible speech, return nothing.',
                },
              ],
              store: false,
            },
            { signal }
          ),
        transcribeTimeout,
        `Voice note transcribe (${TRANSCRIBE_MODEL})`
      );

      const cleanTranscript = (transcription.output_text ?? '').trim();
      if (!cleanTranscript) {
        return {
          hasSpeech: false,
          detectedLanguage: 'None',
          transcript: '',
          englishMeaning: '',
          summary: 'No clear speech detected.',
          entries: [],
        };
      }
      transcribedText = cleanTranscript;
    } catch (err) {
      console.warn(
        `[VoiceNoteService] Model ${TRANSCRIBE_MODEL} failed, falling back to multimodal:`,
        err instanceof Error ? err.message : String(err)
      );
    }

    if (transcribedText) {
      const compactCatalogue = formatCompactCatalogue(sanitizedProducts, transcribedText);
      const textPrompt = [
        `Requested summary language: ${input.language}`,
        `Merchant product catalogue (id|name|unit|price, for matching productId on sales/stock_loss):\n${compactCatalogue}`,
        'The following transcript was captured from a merchant voice note (may be Yoruba, Nigerian Pidgin, English, or mixed). Set hasSpeech to true, preserve the transcript accurately, clarify its meaning in englishMeaning, write a short warm summary, and classify every distinct shop event or question into structured entries.',
        `Voice transcript: ${transcribedText}`,
      ].join('\n');

      const classified = await this.runStructuredInteraction(
        ai,
        [{ type: 'text', text: textPrompt }],
        deadlineMs
      );
      return {
        ...classified,
        hasSpeech: true,
        transcript: classified.transcript || transcribedText,
      };
    }

    // Stage 2: Direct multimodal audio fallback when dedicated STT is unavailable
    const fallbackCatalogue = formatCompactCatalogue(sanitizedProducts);
    const promptText = [
      `Requested summary language: ${input.language}`,
      `Merchant product catalogue (id|name|unit|price, for matching productId on sales/stock_loss):\n${fallbackCatalogue}`,
      'Listen carefully to the voice note (Yoruba, Nigerian Pidgin, English, or mixed). Transcribe it, explain its meaning in English, and classify every shop event or question into structured entries.',
    ].join('\n');

    return this.runStructuredInteraction(
      ai,
      [
        {
          type: 'audio',
          mime_type: normalizedMime,
          data: base64Clean,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      deadlineMs
    );
  }

  async analyzeTextNote(callerUid: string, rawBody: unknown): Promise<VoiceAnalyzeResult> {
    const parsedInput = VoiceAnalyzeTextInputSchema.safeParse(rawBody);
    if (!parsedInput.success) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Please type a short description of your day before analyzing.'
      );
    }

    const input = parsedInput.data;
    this.assertRateLimit(input.merchantId || callerUid, Date.now());

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new AppDomainError(
        'ASSISTANT_UNAVAILABLE',
        'Smart note sorting is temporarily unavailable. Please try again shortly.'
      );
    }

    const { ai } = getAiClients(apiKey);
    const deadlineMs = Date.now() + VOICE_TOTAL_BUDGET_MS;

    const sanitizedProducts = sanitizeProductList(input.products);
    const compactCatalogue = formatCompactCatalogue(sanitizedProducts, input.text);

    const promptText = [
      `Requested summary language: ${input.language}`,
      `Merchant product catalogue (id|name|unit|price, for matching productId on sales/stock_loss):\n${compactCatalogue}`,
      'The merchant typed what happened in their shop today (may be English, Nigerian Pidgin, Yoruba, or mixed). Set hasSpeech to true, copy the text into transcript, clarify it in englishMeaning, write a short warm summary, and sort every distinct event into structured entries.',
      `Shop note: ${input.text}`,
    ].join('\n');

    return this.runStructuredInteraction(
      ai,
      [
        {
          type: 'text',
          text: promptText,
        },
      ],
      deadlineMs
    );
  }

  private async runStructuredInteraction(
    ai: GoogleGenAI,
    inputBlocks: Array<
      | { type: 'audio'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    >,
    deadlineMs = Date.now() + VOICE_TOTAL_BUDGET_MS
  ): Promise<VoiceAnalyzeResult> {
    const invokeModel = async (
      model: (typeof VOICE_MODELS)[number],
      externalSignal: AbortSignal
    ): Promise<VoiceAnalyzeResult> => {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs < 3_000) {
        throw new Error(`Budget exhausted before calling ${model}`);
      }
      const attemptTimeoutMs = Math.min(VOICE_MODEL_TIMEOUT_MS[model], remainingMs);
      const interaction = await withTimeout(
        (timeoutSignal) => {
          const combinedController = new AbortController();
          const onAbort = () => combinedController.abort();
          externalSignal.addEventListener('abort', onAbort, { once: true });
          timeoutSignal.addEventListener('abort', onAbort, { once: true });
          if (externalSignal.aborted || timeoutSignal.aborted) {
            combinedController.abort();
          }
          return ai.interactions
            .create(
              {
                model,
                system_instruction: VOICE_SYSTEM_INSTRUCTION,
                input: inputBlocks,
                generation_config: {
                  thinking_level: 'minimal',
                },
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                },
                store: false,
              },
              { signal: combinedController.signal }
            )
            .finally(() => {
              externalSignal.removeEventListener('abort', onAbort);
              timeoutSignal.removeEventListener('abort', onAbort);
            });
        },
        attemptTimeoutMs,
        `Voice note analyze (${model})`
      );

      const rawJsonText = (interaction.output_text ?? '').trim();
      if (!rawJsonText) {
        throw new Error(`Empty response from ${model}`);
      }

      const parsedRaw = extractJsonObject(rawJsonText);
      const entries = Array.isArray(parsedRaw.entries)
        ? coerceParsedEntries(parsedRaw.entries)
        : [];

      const cleanSummary = cleanNoEmDash(parsedRaw.summary);
      const report = coerceVoiceReport(parsedRaw.report);

      return {
        hasSpeech: Boolean(parsedRaw.hasSpeech),
        detectedLanguage:
          typeof parsedRaw.detectedLanguage === 'string' && parsedRaw.detectedLanguage.trim()
            ? parsedRaw.detectedLanguage.trim()
            : 'English',
        transcript: typeof parsedRaw.transcript === 'string' ? parsedRaw.transcript.trim() : '',
        englishMeaning:
          typeof parsedRaw.englishMeaning === 'string' ? parsedRaw.englishMeaning.trim() : '',
        summary: cleanSummary,
        entries,
        ...(report ? { report } : {}),
      };
    };

    const [primaryModel, fallbackModel] = VOICE_MODELS;
    const primaryController = new AbortController();
    const fallbackController = new AbortController();

    try {
      return await new Promise<VoiceAnalyzeResult>((resolve, reject) => {
        let settled = false;
        let fallbackStarted = false;
        let lastError: unknown = null;
        let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
        let failures = 0;

        const finishSuccess = (result: VoiceAnalyzeResult) => {
          if (settled) return;
          settled = true;
          if (hedgeTimer) clearTimeout(hedgeTimer);
          primaryController.abort();
          fallbackController.abort();
          resolve(result);
        };

        const finishFailure = (err: unknown) => {
          lastError = err;
          failures += 1;
          if (!fallbackStarted) {
            startFallback();
            return;
          }
          if (failures >= 2 && !settled) {
            settled = true;
            if (hedgeTimer) clearTimeout(hedgeTimer);
            primaryController.abort();
            fallbackController.abort();
            reject(lastError);
          }
        };

        const startFallback = () => {
          if (settled || fallbackStarted) return;
          fallbackStarted = true;
          if (hedgeTimer) clearTimeout(hedgeTimer);
          invokeModel(fallbackModel, fallbackController.signal)
            .then(finishSuccess)
            .catch(finishFailure);
        };

        hedgeTimer = setTimeout(() => {
          if (!settled && !fallbackStarted) {
            startFallback();
          }
        }, VOICE_HEDGE_DELAY_MS);

        invokeModel(primaryModel, primaryController.signal)
          .then(finishSuccess)
          .catch(finishFailure);
      });
    } catch (lastError) {
      console.error(
        '[VoiceNoteService] All models failed:',
        lastError instanceof Error ? lastError.message : lastError
      );
      throw new AppDomainError(
        'ASSISTANT_UNAVAILABLE',
        'Could not process that voice note right now. Please try again or type your daily note.'
      );
    }
  }
}

export const defaultVoiceNoteService = new VoiceNoteService();
