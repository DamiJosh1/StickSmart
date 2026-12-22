import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppDomainError } from '../../src/shared';

const VOICE_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
const VOICE_TIMEOUT_MS = 28_000;
const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB decoded audio max (~4-6 min compressed)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/flac',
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

const VoiceProductSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(160),
  baseUnit: z.string().min(1).max(40).default('piece'),
  sellingPrice: z.number().finite().nonnegative().nullable().optional(),
  aliases: z.array(z.string().max(80)).max(20).optional(),
});

export const VoiceAnalyzeInputSchema = z.object({
  merchantId: z.string().max(120).optional(),
  audioBase64: z.string().min(16).max(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 64),
  mimeType: z.string().min(5).max(120),
  language: z.enum(['en', 'simple_ng', 'pidgin']).optional().default('en'),
  products: z.array(VoiceProductSchema).max(200).optional().default([]),
});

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

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base;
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
          unitPrice: { type: 'number', nullable: true },
          totalAmount: { type: 'number', nullable: true },
          amount: { type: 'number', nullable: true },
          totalCost: { type: 'number', nullable: true },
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
   - "expense": money spent running the shop (fuel, transport, electricity, packaging, rent, staff costs, repairs, or other). Pick the closest category from the enum. Do NOT classify stock restocking as an expense.
   - "stock_loss": goods damaged, spoiled, expired, missing/stolen, or used internally. Match productId if clearly in the catalogue.
   - "purchase": new goods bought from a supplier to restock the shop.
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
      const parsed = VoiceExpenseEntrySchema.safeParse({
        type: 'expense',
        category: EXPENSE_CATEGORIES.includes(item.category as (typeof EXPENSE_CATEGORIES)[number])
          ? item.category
          : 'Other',
        description: desc,
        amount:
          typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0
            ? item.amount
            : typeof item.totalAmount === 'number' &&
              Number.isFinite(item.totalAmount) &&
              item.totalAmount > 0
            ? item.totalAmount
            : null,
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
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Voice note audio data is invalid or too large. Please keep recordings under 2 minutes.'
      );
    }

    const input = parsedInput.data;
    const normalizedMime = normalizeAudioMimeType(input.mimeType);
    if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        `Unsupported audio format (${normalizedMime || 'unknown'}). Please try recording again or upload an MP3, M4A, WAV, OGG, or WebM clip.`
      );
    }

    const base64Clean = stripDataUrlPrefix(input.audioBase64);
    const decodedBytes = Buffer.from(base64Clean, 'base64');
    if (decodedBytes.length < 256) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'The recording appears empty or too short. Please hold or speak for at least 1 second.'
      );
    }
    if (decodedBytes.length > MAX_AUDIO_BYTES) {
      throw new AppDomainError(
        'VALIDATION_ERROR',
        'Voice note file is too large (max 6 MB). Please record a shorter clip.'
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

    const catalogueText =
      input.products.length > 0
        ? JSON.stringify(
            input.products.slice(0, 120).map((p) => ({
              id: p.id,
              name: p.name,
              unit: p.baseUnit,
              price: p.sellingPrice ?? null,
              aliases: p.aliases?.slice(0, 6) ?? [],
            }))
          )
        : '[]';

    const promptText = [
      `Requested summary language: ${input.language}`,
      `Merchant product catalogue (for matching productId on sales/stock_loss): ${catalogueText}`,
      'Listen carefully to the voice note (Yoruba, Nigerian Pidgin, English, or mixed). Transcribe it, explain its meaning in English, and classify every shop event or question into structured entries.',
    ].join('\n');

    let lastError: unknown = null;
    for (const model of VOICE_MODELS) {
      try {
        const interaction = await withTimeout(
          ai.interactions.create({
            model,
            system_instruction: VOICE_SYSTEM_INSTRUCTION,
            input: [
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
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: VOICE_RESPONSE_SCHEMA,
            },
            store: false,
          }),
          VOICE_TIMEOUT_MS,
          `Voice note analyze (${model})`
        );

        const rawJsonText = (interaction.output_text ?? '').trim();
        if (!rawJsonText) {
          lastError = new Error(`Empty response from ${model}`);
          continue;
        }

        const parsedRaw = JSON.parse(rawJsonText) as Record<string, unknown>;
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
      'Could not process that voice note right now. Please try again in a moment.'
    );
  }
}

export const defaultVoiceNoteService = new VoiceNoteService();
