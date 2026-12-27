import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppDomainError } from '../../src/shared';

const VOICE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'] as const;
const VOICE_PER_MODEL_TIMEOUT_MS = 22_000;
const VOICE_TOTAL_BUDGET_MS = 45_000;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB decoded audio max (~5-8 min compressed)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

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

function sanitizeProductList(rawProducts: unknown[]): Array<{
  id: string;
  name: string;
  unit: string;
  price: number | null;
  aliases: string[];
}> {
  const safe: Array<{
    id: string;
    name: string;
    unit: string;
    price: number | null;
    aliases: string[];
  }> = [];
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
  productName: z.string(),
  quantity: z.number().positive().nullable(),
  unit: z.string().default('piece'),
  totalCost: z.number().nonnegative().nullable(),
  supplierName: z.string().nullable().optional(),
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
  VoiceQuestionEntrySchema,
]);

export const VoiceAnalyzeResultSchema = z.object({
  hasSpeech: z.boolean(),
  detectedLanguage: z.string().default('English'),
  transcript: z.string().default(''),
  englishMeaning: z.string().default(''),
  summary: z.string().default(''),
  entries: z.array(VoiceEntrySchema).max(20).default([]),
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

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]);
}

const VOICE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    hasSpeech: { type: 'boolean', description: 'True if intelligible human speech is present.' },
    detectedLanguage: {
      type: 'string',
      description: 'Detected language(s), e.g., Yoruba, Nigerian Pidgin, English, or Mixed (Yoruba & English).',
    },
    transcript: {
      type: 'string',
      description: 'Verbatim transcription in the spoken language(s), preserving Yoruba, Pidgin, or English words naturally.',
    },
    englishMeaning: {
      type: 'string',
      description: 'Clear, natural English meaning of what the speaker said.',
    },
    summary: {
      type: 'string',
      description: 'Short warm 1-2 sentence summary in the requested user app language. Never use long em-dashes.',
    },
    entries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['sale', 'expense', 'stock_loss', 'purchase', 'question'],
          },
          productId: { type: 'string', nullable: true },
          productName: { type: 'string' },
          quantity: { type: 'number', nullable: true },
          unit: { type: 'string' },
          unitPrice: { type: 'number', nullable: true, description: 'Unit selling price for sale entries.' },
          totalAmount: { type: 'number', nullable: true, description: 'Total money value for sale entries.' },
          amount: { type: 'number', nullable: true, description: 'REQUIRED numeric amount spent for expense entries whenever a number is mentioned.' },
          totalCost: { type: 'number', nullable: true, description: 'REQUIRED numeric total cost for purchase entries whenever a number is mentioned.' },
          paymentMethod: {
            type: 'string',
            enum: ['Cash', 'Transfer', 'POS', 'Credit / unpaid', 'Other'],
          },
          category: {
            type: 'string',
            enum: [
              'Transportation',
              'Fuel',
              'Electricity',
              'Packaging',
              'Rent',
              'Staff-related operating costs',
              'Repairs',
              'Other',
            ],
          },
          reason: {
            type: 'string',
            enum: ['Damaged', 'Expired', 'Spoiled', 'Missing', 'Used internally'],
          },
          description: { type: 'string' },
          customerLabel: { type: 'string', nullable: true },
          supplierName: { type: 'string', nullable: true },
          isEstimated: { type: 'boolean' },
          prompt: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['type'],
      },
    },
  },
  required: ['hasSpeech', 'detectedLanguage', 'transcript', 'englishMeaning', 'summary', 'entries'],
};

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
   - "expense": money spent running the shop (fuel, transport, electricity, packaging, rent, staff costs, repairs, or other). Pick the closest category from the enum and ALWAYS extract the numeric amount into "amount" when mentioned. Do NOT classify stock restocking as an expense.
   - "stock_loss": goods damaged, spoiled, expired, missing/stolen, or used internally. Match productId if clearly in the catalogue.
   - "purchase": new goods bought from a supplier to restock the shop. Always extract total cost into "totalCost" when mentioned.
   - "question": any general question, profit/loss question, daily reflection, or advice request for the assistant.
4. Write a warm, short 1-2 sentence "summary" in the requested app language ("en", "simple_ng", or "pidgin"). Never use long em-dashes.
5. NEVER mention backend systems, code, or how the app was built. Return ONLY valid JSON matching the schema.`;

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
        supplierName:
          typeof item.supplierName === 'string' && item.supplierName.trim()
            ? item.supplierName.trim()
            : null,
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
        'Voice note audio data is invalid or too large. Please keep recordings under 2 minutes.'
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
        'Voice note file is too large (max 8 MB). Please record a shorter clip.'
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

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const sanitizedProducts = sanitizeProductList(input.products);
    const catalogueText = sanitizedProducts.length > 0 ? JSON.stringify(sanitizedProducts) : '[]';

    const promptText = [
      `Requested summary language: ${input.language}`,
      `Merchant product catalogue (for matching productId on sales/stock_loss): ${catalogueText}`,
      'Listen carefully to the voice note (Yoruba, Nigerian Pidgin, English, or mixed). Transcribe it, explain its meaning in English, and classify every shop event or question into structured entries.',
    ].join('\n');

    return this.runStructuredInteraction(ai, [
      {
        type: 'audio',
        mime_type: normalizedMime,
        data: base64Clean,
      },
      {
        type: 'text',
        text: promptText,
      },
    ]);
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

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const sanitizedProducts = sanitizeProductList(input.products);
    const catalogueText = sanitizedProducts.length > 0 ? JSON.stringify(sanitizedProducts) : '[]';

    const promptText = [
      `Requested summary language: ${input.language}`,
      `Merchant product catalogue (for matching productId on sales/stock_loss): ${catalogueText}`,
      'The merchant typed what happened in their shop today (may be English, Nigerian Pidgin, Yoruba, or mixed). Set hasSpeech to true, copy the text into transcript, clarify it in englishMeaning, write a short warm summary, and sort every distinct event into structured entries.',
      `Shop note: ${input.text}`,
    ].join('\n');

    return this.runStructuredInteraction(ai, [
      {
        type: 'text',
        text: promptText,
      },
    ]);
  }

  private async runStructuredInteraction(
    ai: GoogleGenAI,
    inputBlocks: Array<
      | { type: 'audio'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    >
  ): Promise<VoiceAnalyzeResult> {
    let lastError: unknown = null;
    const deadlineMs = Date.now() + VOICE_TOTAL_BUDGET_MS;
    for (const model of VOICE_MODELS) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs < 3_000) {
        break;
      }
      const attemptTimeoutMs = Math.min(VOICE_PER_MODEL_TIMEOUT_MS, remainingMs);
      try {
        const interaction = await withTimeout(
          ai.interactions.create({
            model,
            system_instruction: VOICE_SYSTEM_INSTRUCTION,
            input: inputBlocks,
            generation_config: {
              thinking_level: 'minimal',
            },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: VOICE_RESPONSE_SCHEMA,
            },
            store: false,
          }),
          attemptTimeoutMs,
          `Voice note analyze (${model})`
        );

        const rawJsonText = (interaction.output_text ?? '').trim();
        if (!rawJsonText) {
          lastError = new Error(`Empty response from ${model}`);
          continue;
        }

        const parsedRaw = extractJsonObject(rawJsonText);
        const entries = Array.isArray(parsedRaw.entries)
          ? coerceParsedEntries(parsedRaw.entries)
          : [];

        const cleanSummary =
          typeof parsedRaw.summary === 'string'
            ? parsedRaw.summary.replace(/\u2014/g, ', ').trim()
            : '';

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
        };
      } catch (err) {
        lastError = err;
        console.warn(
          `[VoiceNoteService] Model ${model} failed:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }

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

export const defaultVoiceNoteService = new VoiceNoteService();
