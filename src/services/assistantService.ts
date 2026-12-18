import { AppDomainError } from '../shared';
import { billingService } from './billingService';
import { getMerchantDailyBusiness } from './calculatorService';
import { getStoreState, simulateDelay } from './dataStore';
import { getAuthIdToken } from './authService';
import type { AIProposal, AssistantMessage, Product } from '../types';
import { formatKobo } from '../utils/money';

export interface QuickSaleDraftLine {
  id: string;
  rawPhrase: string;
  quantity: number | null;
  unit: string;
  matchedProductId: string | null;
  ambiguousMatches: Product[];
  clarificationNeeded?: string;
  isEstimated?: boolean;
  skipped?: boolean;
}

export const assistantService = {
  async interpretQuickSale(
    merchantId: string,
    phrase: string
  ): Promise<{
    lines: QuickSaleDraftLine[];
    notice: string;
  }> {
    const state = getStoreState();
    if (!state.isDemoMode) {
      billingService.assertWithinQuota(merchantId, 'ai');
    }
    const products = state.products.filter((p) => p.merchantId === merchantId);

    // Real authenticated accounts use the server-side Gemini sale parser endpoint
    if (!state.isDemoMode) {
      try {
        const token = await getAuthIdToken();
        if (token && state.activeStoreId) {
          const res = await fetch('/api/v1/sales/parse-text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              merchantId,
              storeId: state.activeStoreId,
              text: phrase,
              sourceType: 'text',
            }),
          });
          if (res.status === 402 || res.status === 403 || res.status === 429) {
            const errJson = (await res.json().catch(() => null)) as {
              error?: { code?: string; message?: string };
            } | null;
            throw new AppDomainError(
              (errJson?.error?.code as AppDomainError['code']) || 'AI_QUOTA_REACHED',
              errJson?.error?.message || 'Sticksmartix feature unavailable under current subscription.'
            );
          }
          if (res.ok) {
            const json = (await res.json()) as {
              ok?: boolean;
              data?: {
                data?: {
                  aiDraftLines?: Array<{
                    lineIndex: number;
                    rawPhrase: string;
                    status: 'resolved' | 'ambiguous' | 'unresolved';
                    productId?: string;
                    quantityEntered?: number | null;
                    unitEnteredId?: string | null;
                    reason?: string;
                    candidates?: Array<{ productId: string; unitName: string }>;
                  }>;
                };
              };
            };
            const draftLines = json.data?.data?.aiDraftLines;
            if (Array.isArray(draftLines)) {
              await billingService.consumeAiScanQuota(merchantId);
              return {
                lines: draftLines.map((dl) => {
                  const candidateProducts = (dl.candidates ?? [])
                    .map((c) => products.find((p) => p.id === c.productId))
                    .filter((p): p is Product => Boolean(p));
                  const matchedProd = dl.productId
                    ? products.find((p) => p.id === dl.productId) ?? null
                    : null;
                  return {
                    id: `ql_${Date.now()}_${dl.lineIndex}`,
                    rawPhrase: dl.rawPhrase,
                    quantity: dl.quantityEntered ?? null,
                    unit: matchedProd?.baseUnit ?? dl.candidates?.[0]?.unitName ?? 'piece',
                    matchedProductId: dl.status === 'resolved' ? (dl.productId ?? null) : null,
                    ambiguousMatches: dl.status === 'ambiguous' ? candidateProducts : [],
                    clarificationNeeded:
                      dl.status !== 'resolved'
                        ? dl.reason === 'MISSING_QUANTITY'
                          ? `How many ${matchedProd?.baseUnit ?? 'units'} of "${matchedProd?.name ?? dl.rawPhrase}" were sold?`
                          : dl.reason === 'PRODUCT_NOT_FOUND'
                            ? `No matching product found in your catalogue for "${dl.rawPhrase}".`
                            : dl.reason === 'NO_CONFIRMED_UNIT'
                              ? `Confirm the unit conversion before selling "${dl.rawPhrase}".`
                              : `Choose the exact item for "${dl.rawPhrase}".`
                        : undefined,
                  };
                }),
                notice:
                  'Sticksmartix draft created without affecting stock. Review unresolved lines and confirm to update stock.',
              };
            }
          }
        }
      } catch (err) {
        if (err instanceof AppDomainError) throw err;
        // Fallback to local catalogue matching when offline
      }
    }

    await simulateDelay(240);
    if (!state.isDemoMode) {
      await billingService.consumeAiScanQuota(merchantId);
    }
    const cleaned = phrase.replace(/^(sold|sell|recorded)\s+/i, '').trim();
    const segments = cleaned
      .split(/\s*(?:,|and|&|\+)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    const lines: QuickSaleDraftLine[] = segments.map((segment, index) => {
      const approxMatch = segment.match(/^(?:about|around|roughly|~)\s+(.*)$/i);
      const isEstimated = Boolean(approxMatch);
      const body = approxMatch ? approxMatch[1].trim() : segment;

      const qtyMatch = body.match(/^(\d+(?:\.\d+)?)\s+(.*)$/);
      const quantity = qtyMatch ? Number(qtyMatch[1]) : null;
      const itemQuery = (qtyMatch ? qtyMatch[2] : body).toLowerCase().trim();

      const matches = products.filter((p) => {
        const nameLower = p.name.toLowerCase();
        const aliasMatch = p.aliases.some(
          (a) => a.toLowerCase().includes(itemQuery) || itemQuery.includes(a.toLowerCase())
        );
        return nameLower.includes(itemQuery) || aliasMatch;
      });

      if (matches.length === 1) {
        return {
          id: `ql_${Date.now()}_${index}`,
          rawPhrase: segment,
          quantity,
          unit: matches[0].baseUnit,
          matchedProductId: matches[0].id,
          ambiguousMatches: [],
          isEstimated,
          clarificationNeeded:
            quantity === null
              ? `How many ${matches[0].baseUnit} of "${matches[0].name}" were sold?`
              : undefined,
        };
      }

      if (matches.length > 1) {
        return {
          id: `ql_${Date.now()}_${index}`,
          rawPhrase: segment,
          quantity,
          unit: matches[0].baseUnit,
          matchedProductId: null,
          ambiguousMatches: matches,
          isEstimated,
          clarificationNeeded: `"${itemQuery}" matches ${matches.length} products or sizes. Choose the exact product below.`,
        };
      }

      return {
        id: `ql_${Date.now()}_${index}`,
        rawPhrase: segment,
        quantity,
        unit: 'pieces',
        matchedProductId: null,
        ambiguousMatches: [],
        isEstimated,
        clarificationNeeded: `No exact product match found for "${segment}". Select a product, create one, or skip this line.`,
      };
    });

    return {
      lines,
      notice:
        'Nothing has been recorded yet. Approximate amounts are marked Estimated — review and confirm to update stock.',
    };
  },

  async analyzeShelfPhoto(merchantId: string, filename: string): Promise<AIProposal> {
    const state = getStoreState();
    if (!state.isDemoMode) {
      billingService.assertWithinQuota(merchantId, 'ai');
    }
    await simulateDelay(450);
    const products = state.products.filter((p) => p.merchantId === merchantId);
    if (!state.isDemoMode) {
      await billingService.consumeAiScanQuota(merchantId);
      return {
        id: `prop_shelf_${Date.now()}`,
        type: 'shelf_review',
        summary:
          products.length === 0
            ? 'No products exist in your catalogue yet. Add products first before estimating shelf counts.'
            : 'Shelf photo uploaded. Sticksmartix visual estimates remain marked Estimated until you verify quantities manually.',
        requiresConfirmation: true,
        createdAt: new Date().toISOString(),
        sourceFilename: filename,
        items: [],
      };
    }
    const findProd = (partial: string) =>
      products.find((p) => p.name.toLowerCase().includes(partial.toLowerCase()));

    const indomieSmall = findProd('70g');
    const indomieBig = findProd('120g');
    const peakTin = findProd('Evaporated');
    const milo = findProd('Milo');

    return {
      id: `prop_shelf_${Date.now()}`,
      type: 'shelf_review',
      summary: 'Visible shelf count proposal ready for merchant confirmation.',
      requiresConfirmation: true,
      createdAt: new Date().toISOString(),
      sourceFilename: filename,
      items: [
        {
          id: 'sp_1',
          extractedLabel: 'Peak Evaporated Milk Tin (front row)',
          matchedProductId: peakTin?.id ?? null,
          matchedProductName: peakTin?.name,
          suggestedQuantity: 18,
          unit: peakTin?.baseUnit ?? 'pieces',
          confidence: 'High',
          decision: 'Pending',
        },
        {
          id: 'sp_2',
          extractedLabel: 'Indomie Chicken packs (mixed stack — check 70g vs 120g)',
          matchedProductId: indomieSmall?.id ?? null,
          matchedProductName: indomieSmall?.name,
          suggestedQuantity: 14,
          unit: indomieSmall?.baseUnit ?? 'packs',
          confidence: 'Uncertain',
          uncertaintyNote:
            'Similar orange packaging and stacked depth may hide items behind the front row.',
          possibleDuplicateOf: indomieBig?.name,
          decision: 'Pending',
        },
        {
          id: 'sp_3',
          extractedLabel: 'Milo Tin 400g (left shelf corner)',
          matchedProductId: milo?.id ?? null,
          matchedProductName: milo?.name,
          suggestedQuantity: 4,
          unit: milo?.baseUnit ?? 'pieces',
          confidence: 'Medium',
          uncertaintyNote: 'Partially occluded by price tag.',
          decision: 'Pending',
        },
        {
          id: 'sp_4',
          extractedLabel: 'Unlabelled brown carton behind counter',
          matchedProductId: null,
          matchedProductName: undefined,
          suggestedQuantity: null,
          unit: 'cartons',
          confidence: 'Uncertain',
          uncertaintyNote: 'Packaging label not clearly visible in photo.',
          decision: 'Pending',
        },
      ],
    };
  },

  async scanInvoice(merchantId: string, filename: string): Promise<AIProposal> {
    const state = getStoreState();
    if (!state.isDemoMode) {
      billingService.assertWithinQuota(merchantId, 'ai');
    }
    await simulateDelay(450);
    const products = state.products.filter((p) => p.merchantId === merchantId);
    if (!state.isDemoMode) {
      await billingService.consumeAiScanQuota(merchantId);
      return {
        id: `prop_inv_${Date.now()}`,
        type: 'invoice_scan',
        summary:
          'Invoice uploaded. Add or match each invoice line against your Sticksmartix catalogue before creating a purchase or confirming delivery.',
        requiresConfirmation: true,
        createdAt: new Date().toISOString(),
        sourceFilename: filename,
        items: [],
      };
    }
    const findProd = (partial: string) =>
      products.find((p) => p.name.toLowerCase().includes(partial.toLowerCase()));

    const indomie = findProd('70g');
    const eva = findProd('Eva');
    const peak = findProd('Evaporated');

    return {
      id: `prop_inv_${Date.now()}`,
      type: 'invoice_scan',
      summary:
        'Invoice lines extracted for verification. Uploading an invoice does NOT add stock until delivery is confirmed.',
      requiresConfirmation: true,
      createdAt: new Date().toISOString(),
      sourceFilename: filename,
      extractedSupplier: 'Alaba Wholesale Distributors',
      extractedInvoiceDate: new Date().toISOString().slice(0, 10),
      extractedInvoiceRef: 'AWD-4418',
      items: [
        {
          id: 'inv_1',
          extractedLabel: 'INDOMIE CHICKEN 70G CTN',
          matchedProductId: indomie?.id ?? null,
          matchedProductName: indomie?.name,
          suggestedQuantity: 2,
          unit: 'cartons',
          unitPrice: 11800,
          confidence: indomie ? 'High' : 'Uncertain',
          decision: 'Pending',
        },
        {
          id: 'inv_2',
          extractedLabel: 'EVA WATER 75CL PACK X12',
          matchedProductId: eva?.id ?? null,
          matchedProductName: eva?.name,
          suggestedQuantity: 5,
          unit: 'packs',
          unitPrice: 2400,
          confidence: eva ? 'High' : 'Uncertain',
          decision: 'Pending',
        },
        {
          id: 'inv_3',
          extractedLabel: 'PEAK EVAP MILK 160G TRAY',
          matchedProductId: peak?.id ?? null,
          matchedProductName: peak?.name,
          suggestedQuantity: 1,
          unit: 'trays',
          unitPrice: 19400,
          confidence: peak ? 'Medium' : 'Uncertain',
          uncertaintyNote: 'Unit on invoice is "trays" — confirm conversion to pieces or create unit.',
          decision: 'Pending',
        },
        {
          id: 'inv_4',
          extractedLabel: 'GOLDEN PENNY SPAGHETTI 500G',
          matchedProductId: null,
          matchedProductName: undefined,
          suggestedQuantity: 10,
          unit: 'packs',
          unitPrice: 820,
          confidence: 'Uncertain',
          uncertaintyNote: 'No matching product found in Sticksmartix catalogue.',
          decision: 'Pending',
        },
      ],
    };
  },

  async askAssistant(merchantId: string, question: string): Promise<AssistantMessage> {
    billingService.assertWithinQuota(merchantId, 'ai');
    const token = await getAuthIdToken();
    if (!token) {
      throw new AppDomainError('UNAUTHENTICATED', 'Sign in to ask Sticksmartix Assistant.');
    }

    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const currency = merchant?.currency || 'NGN';
    const products = state.products.filter((p) => p.merchantId === merchantId);
    const todayCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'today' } });
    const weekCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'last_7_days' } });

    const workspaceContext = {
      businessName: merchant?.name ?? 'Sticksmartix Shop',
      currency,
      productCount: products.length,
      verifiedCount: products.filter((p) => p.status.confidence === 'Verified').length,
      estimatedCount: products.filter((p) => p.status.confidence === 'Estimated').length,
      unknownCount: products.filter((p) => p.status.confidence === 'Unknown').length,
      lowOrOutProducts: products
        .filter(
          (p) =>
            p.status.quantityState === 'Out of stock' ||
            p.status.quantityState === 'Low stock' ||
            p.status.confidence === 'Unknown'
        )
        .slice(0, 25)
        .map((p) => ({
          name: p.name,
          quantity: p.expectedQuantity,
          unit: p.baseUnit,
          threshold: p.lowStockThreshold,
          confidence: p.status.confidence,
          quantityState: p.status.quantityState,
        })),
      todaySummary: {
        rangeLabel: todayCalc.range.labelInWords,
        completeness: todayCalc.completeness.level,
        completenessReasons: todayCalc.completeness.reasons,
        salesRevenue: formatKobo(todayCalc.netSalesRevenueKobo, currency),
        moneyCollected: formatKobo(todayCalc.moneyCollectedKobo, currency),
        cashCollected: formatKobo(todayCalc.cashCollectedKobo, currency),
        transferCollected: formatKobo(todayCalc.transferCollectedKobo, currency),
        posOrOtherCollected: formatKobo(todayCalc.cardOtherCollectedKobo, currency),
        cogs: formatKobo(todayCalc.cogsKobo, currency),
        grossProfit: formatKobo(todayCalc.grossProfitKobo, currency),
        operatingExpenses: formatKobo(todayCalc.recordedExpensesKobo, currency),
        estimatedOperatingResult: formatKobo(todayCalc.estimatedOperatingResultKobo, currency),
        outstandingCredit: formatKobo(todayCalc.outstandingCreditKobo, currency),
        stockLosses: formatKobo(todayCalc.stockLossesKobo, currency),
      },
      last7DaysSummary: {
        rangeLabel: weekCalc.range.labelInWords,
        completeness: weekCalc.completeness.level,
        salesRevenue: formatKobo(weekCalc.netSalesRevenueKobo, currency),
        moneyCollected: formatKobo(weekCalc.moneyCollectedKobo, currency),
        topSoldItems: [...weekCalc.goodsSoldLines]
          .sort((a, b) => b.amountKobo - a.amountKobo)
          .slice(0, 8)
          .map((item) => ({
            productName: item.productName,
            quantity: item.quantity,
            unit: item.unit,
            amount: formatKobo(item.amountKobo, currency),
          })),
      },
    };

    const res = await fetch('/api/v1/assistant/ask', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        merchantId,
        question,
        workspaceContext,
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      data?: {
        answer?: string;
        refused?: boolean;
        citations?: string[];
      };
      error?: { code?: string; message?: string };
    } | null;

    if (!res.ok || !json?.ok || !json.data?.answer) {
      throw new AppDomainError(
        (json?.error?.code as AppDomainError['code']) || 'ASSISTANT_UNAVAILABLE',
        json?.error?.message ||
          'Sticksmartix assistant could not complete that request right now. Please try again shortly.'
      );
    }

    if (!json.data.refused) {
      await billingService.consumeAiScanQuota(merchantId);
    }

    return {
      id: `msg_${Date.now()}`,
      sender: 'assistant',
      text: json.data.answer,
      timestamp: new Date().toISOString(),
      citations: json.data.citations ?? ['Sticksmartix Assistant'],
    };
  },
};
