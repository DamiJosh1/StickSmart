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
                  'AI draft created without affecting stock. Review unresolved lines and confirm to update stock.',
              };
            }
          }
        }
      } catch {
        // Fallback to local catalogue matching when offline
      }
    }

    await simulateDelay(240);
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
    await simulateDelay(450);
    const state = getStoreState();
    const products = state.products.filter((p) => p.merchantId === merchantId);
    if (!state.isDemoMode) {
      return {
        id: `prop_shelf_${Date.now()}`,
        type: 'shelf_review',
        summary:
          products.length === 0
            ? 'No products exist in your catalogue yet. Add products first before estimating shelf counts.'
            : 'Shelf photo uploaded. AI visual estimates remain marked Estimated until you verify quantities manually.',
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
    await simulateDelay(450);
    const state = getStoreState();
    const products = state.products.filter((p) => p.merchantId === merchantId);
    if (!state.isDemoMode) {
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
    await simulateDelay(260);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId) ?? state.merchants[0];
    const currency = merchant.currency || 'NGN';
    const products = state.products.filter((p) => p.merchantId === merchantId);
    const q = question.toLowerCase();
    const nowIso = new Date().toISOString();

    const todayCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'today' } });
    const weekCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'last_7_days' } });

    if (products.length === 0) {
      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: 'No products are recorded for this business yet, so I cannot tell from the records what is in stock or what to reorder.',
        timestamp: nowIso,
        citations: ['Inventory catalogue: 0 products'],
        proposedAction: {
          label: 'Add your first product',
          route: '/inventory/new',
          description: 'Create product records with base units and thresholds.',
        },
      };
    }

    // Financial / profit / cash queries -> powered directly by Daily Business Calculator
    if (
      q.includes('profit') ||
      q.includes('make today') ||
      q.includes('expense') ||
      q.includes('cash') ||
      q.includes('money collected') ||
      q.includes('revenue') ||
      q.includes('credit') ||
      q.includes('loss')
    ) {
      const calc = q.includes('week') || q.includes('7 day') ? weekCalc : todayCalc;
      if (!calc.hasAnyRecords) {
        return {
          id: `msg_${Date.now()}`,
          sender: 'assistant',
          text: `I cannot tell from the records for ${calc.range.labelInWords} because no confirmed sales, purchases, or operating expenses have been recorded in that period yet.`,
          timestamp: nowIso,
          citations: [`Calculator status: ${calc.completeness.level}`],
          supportingLinks: [
            { label: 'Record a sale', route: '/sales/new' },
            { label: 'Catch up missed sales', route: '/sales/catch-up' },
          ],
        };
      }

      const lines = [
        `Calculator summary for ${calc.range.labelInWords} (Data status: ${calc.completeness.level}):`,
        `• Sales revenue: ${formatKobo(calc.netSalesRevenueKobo, currency)}`,
        `• Money collected: ${formatKobo(calc.moneyCollectedKobo, currency)} (Cash ${formatKobo(calc.cashCollectedKobo, currency)}, Transfer ${formatKobo(calc.transferCollectedKobo, currency)}, POS ${formatKobo(calc.cardOtherCollectedKobo, currency)})`,
        `• Cost of goods sold: ${formatKobo(calc.cogsKobo, currency)}`,
        `• Gross profit: ${formatKobo(calc.grossProfitKobo, currency)}`,
        `• Recorded operating expenses: ${formatKobo(calc.recordedExpensesKobo, currency)}`,
        `• Estimated operating result: ${formatKobo(calc.estimatedOperatingResultKobo, currency)}`,
        `• Outstanding customer credit: ${formatKobo(calc.outstandingCreditKobo, currency)}`,
        `• Stock losses (tracked separately): ${formatKobo(calc.stockLossesKobo, currency)}`,
      ];

      if (calc.completeness.level === 'Incomplete') {
        lines.push(
          `\nI cannot give a complete profit figure from the records yet because: ${calc.completeness.reasons.join(' ')}`
        );
      }

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: lines.join('\n'),
        timestamp: nowIso,
        citations: [
          `${calc.supportingIds.salesRevenue.length} sale record(s)`,
          `${calc.supportingIds.recordedExpenses.length} expense record(s)`,
          `Completeness: ${calc.completeness.level}`,
        ],
        supportingLinks: [
          { label: 'Open Profit & Loss Report', route: '/reports' },
          { label: 'Customer credit', route: '/credit' },
          { label: 'Operating expenses', route: '/expenses' },
        ],
      };
    }

    // Reorder / restock check -> honest about Unknown and Estimated items!
    if (q.includes('reorder') || q.includes('order') || q.includes('buy') || q.includes('low')) {
      const verifiedLow = products.filter(
        (p) =>
          p.status.confidence === 'Verified' &&
          (p.status.quantityState === 'Out of stock' || p.status.quantityState === 'Low stock')
      );
      const unverifiedLow = products.filter(
        (p) =>
          p.status.confidence !== 'Verified' &&
          (p.status.quantityState === 'Out of stock' ||
            p.status.quantityState === 'Low stock' ||
            p.status.confidence === 'Unknown')
      );

      const parts: string[] = [];
      if (verifiedLow.length > 0) {
        parts.push(
          `Verified low or out-of-stock items:\n${verifiedLow
            .map(
              (p) =>
                `• ${p.name}: ${p.expectedQuantity ?? 0} ${p.baseUnit} (Threshold: ${p.lowStockThreshold}, Verified)`
            )
            .join('\n')}`
        );
      } else {
        parts.push('No Verified products are currently below their low-stock threshold.');
      }

      if (unverifiedLow.length > 0) {
        parts.push(
          `\nItems needing a physical count before ordering (do not reorder blindly from Estimated/Unknown counts):\n${unverifiedLow
            .map(
              (p) =>
                `• ${p.name}: ${
                  p.expectedQuantity !== null ? `${p.expectedQuantity} ${p.baseUnit}` : 'Unknown'
                } (${p.status.confidence})`
            )
            .join('\n')}`
        );
      }

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: parts.join('\n'),
        timestamp: nowIso,
        citations: [
          `${verifiedLow.length} Verified low/out-of-stock item(s)`,
          `${unverifiedLow.length} Unknown/Estimated item(s) needing count`,
        ],
        supportingLinks: [
          { label: 'Start stocktake', route: '/stocktake/new' },
          { label: 'Receive stock', route: '/purchases/new' },
        ],
      };
    }

    if (q.includes('sold most') || q.includes('top') || q.includes('week') || q.includes('sales')) {
      if (weekCalc.goodsSoldLines.length === 0) {
        return {
          id: `msg_${Date.now()}`,
          sender: 'assistant',
          text: `I cannot tell which items sold most over the last 7 days (${weekCalc.range.labelInWords}) because no confirmed itemized sales are recorded in that period.`,
          timestamp: nowIso,
          citations: ['Recorded itemized sales (last 7 days): 0'],
          proposedAction: {
            label: 'Record or catch up sales',
            route: '/sales/catch-up',
            description: 'Log sales for the last 7 days.',
          },
        };
      }

      const sorted = [...weekCalc.goodsSoldLines]
        .sort((a, b) => b.amountKobo - a.amountKobo)
        .slice(0, 5);
      const summaryLines = sorted
        .map(
          (r, i) =>
            `${i + 1}. ${r.productName} — ${r.quantity} ${r.unit} (${formatKobo(r.amountKobo, currency)})`
        )
        .join('\n');

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: `Top recorded sellers for ${weekCalc.range.labelInWords} (units kept separate):\n${summaryLines}\n\nTotal sales revenue: ${formatKobo(weekCalc.netSalesRevenueKobo, currency)}.`,
        timestamp: nowIso,
        citations: [
          `${weekCalc.supportingIds.salesRevenue.length} confirmed sale(s)`,
          `Completeness: ${weekCalc.completeness.level}`,
        ],
        supportingLinks: [{ label: 'Sales by Product report', route: '/reports' }],
      };
    }

    const verifiedCount = products.filter((p) => p.status.confidence === 'Verified').length;
    const estimatedCount = products.filter((p) => p.status.confidence === 'Estimated').length;
    const unknownCount = products.filter((p) => p.status.confidence === 'Unknown').length;

    return {
      id: `msg_${Date.now()}`,
      sender: 'assistant',
      text: `${merchant.name} overview for ${todayCalc.range.labelInWords}:\n• Today's revenue: ${formatKobo(todayCalc.netSalesRevenueKobo, currency)} | Collected: ${formatKobo(todayCalc.moneyCollectedKobo, currency)} | Operating result: ${formatKobo(todayCalc.estimatedOperatingResultKobo, currency)}\n• Inventory: ${products.length} products (${verifiedCount} Verified, ${estimatedCount} Estimated, ${unknownCount} Unknown)\n\nAsk about today's profit, cash collected, expenses, top sellers, or which items need counting before reorder.`,
      timestamp: nowIso,
      citations: ['Live Daily Business Calculator & Inventory Store'],
      supportingLinks: [
        { label: 'View Daily Calculator', route: '/dashboard' },
        { label: 'Open Reports', route: '/reports' },
      ],
    };
  },
};
