import { getStoreState, simulateDelay } from './dataStore';
import { formatCurrency } from '../utils/formatters';
import type { AIProposal, AssistantMessage, Product } from '../types';

export interface QuickSaleDraftLine {
  id: string;
  rawPhrase: string;
  quantity: number | null;
  unit: string;
  matchedProductId: string | null;
  ambiguousMatches: Product[];
  clarificationNeeded?: string;
}

export const assistantService = {
  async interpretQuickSale(merchantId: string, phrase: string): Promise<{
    lines: QuickSaleDraftLine[];
    notice: string;
  }> {
    await simulateDelay(300);
    const state = getStoreState();
    const products = state.products.filter((p) => p.merchantId === merchantId);
    const cleaned = phrase.replace(/^(sold|sell|recorded)\s+/i, '').trim();
    const segments = cleaned
      .split(/\s*(?:,|and|&|\+)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    const lines: QuickSaleDraftLine[] = segments.map((segment, index) => {
      const qtyMatch = segment.match(/^(\d+(?:\.\d+)?)\s+(.*)$/);
      const quantity = qtyMatch ? Number(qtyMatch[1]) : null;
      const itemQuery = (qtyMatch ? qtyMatch[2] : segment).toLowerCase().trim();

      const matches = products.filter((p) => {
        const nameLower = p.name.toLowerCase();
        const aliasMatch = p.aliases.some((a) => a.toLowerCase().includes(itemQuery) || itemQuery.includes(a.toLowerCase()));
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
          clarificationNeeded:
            quantity === null ? `How many ${matches[0].baseUnit} of "${matches[0].name}" were sold?` : undefined,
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
        clarificationNeeded: `No exact product match found for "${segment}". Select a product manually.`,
      };
    });

    return {
      lines,
      notice: 'Nothing has been recorded yet. Review and confirm to update stock.',
    };
  },

  async analyzeShelfPhoto(merchantId: string, filename: string): Promise<AIProposal> {
    await simulateDelay(500);
    const products = getStoreState().products.filter((p) => p.merchantId === merchantId);
    const findProd = (partial: string) =>
      products.find((p) => p.name.toLowerCase().includes(partial.toLowerCase()));

    const indomieSmall = findProd('70g');
    const indomieBig = findProd('120g');
    const peakTin = findProd('Evaporated');
    const milo = findProd('Milo');

    return {
      id: `prop_shelf_${Date.now()}`,
      type: 'shelf_review',
      summary: 'Prototype shelf estimation ready for merchant review.',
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
          uncertaintyNote: 'Similar orange packaging and stacked depth may hide packs behind the front row.',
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
          matchedProductId: indomieBig?.id ?? null,
          matchedProductName: undefined,
          suggestedQuantity: null,
          unit: 'cartons',
          confidence: 'Uncertain',
          uncertaintyNote: 'Packaging label not visible in photo.',
          decision: 'Pending',
        },
      ],
    };
  },

  async scanInvoice(merchantId: string, filename: string): Promise<AIProposal> {
    await simulateDelay(520);
    const products = getStoreState().products.filter((p) => p.merchantId === merchantId);
    const findProd = (partial: string) =>
      products.find((p) => p.name.toLowerCase().includes(partial.toLowerCase()));

    const indomie = findProd('70g');
    const eva = findProd('Eva');
    const peak = findProd('Evaporated');

    return {
      id: `prop_inv_${Date.now()}`,
      type: 'invoice_scan',
      summary: 'Prototype invoice extraction ready. Resolve unmatched lines before creating a draft receipt.',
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
          unit: 'cartons',
          unitPrice: 19400,
          confidence: peak ? 'Medium' : 'Uncertain',
          uncertaintyNote: 'Unit on invoice says TRAY; confirm whether this matches cartons (24 pieces).',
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
          uncertaintyNote: 'No matching product found in Stick Smart catalogue.',
          decision: 'Pending',
        },
      ],
    };
  },

  async askAssistant(merchantId: string, question: string): Promise<AssistantMessage> {
    await simulateDelay(320);
    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const currency = merchant?.currency ?? 'NGN';
    const products = state.products.filter((p) => p.merchantId === merchantId);
    const sales = state.sales.filter((s) => s.merchantId === merchantId);
    const q = question.toLowerCase();
    const nowIso = new Date().toISOString();

    if (products.length === 0) {
      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: 'No products are recorded for this business yet. Add products to your inventory before asking about stock levels or reorder priorities.',
        timestamp: nowIso,
        citations: ['Inventory catalogue: 0 products'],
        proposedAction: {
          label: 'Add your first product',
          route: '/inventory/new',
          description: 'Create product records with base units and thresholds.',
        },
      };
    }

    if (q.includes('low') || q.includes('out of stock') || q.includes('running')) {
      const lowItems = products.filter(
        (p) => p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock'
      );
      const unknownItems = products.filter((p) => p.status.confidence === 'Unknown');

      if (lowItems.length === 0 && unknownItems.length === 0) {
        return {
          id: `msg_${Date.now()}`,
          sender: 'assistant',
          text: `All ${products.length} tracked products are currently above their low-stock thresholds based on recorded data.`,
          timestamp: nowIso,
          citations: [`Inventory records (${products.length} products)`],
        };
      }

      const lowList = lowItems
        .map(
          (p) =>
            `• ${p.name}: ${p.expectedQuantity ?? 0} ${p.baseUnit} (${p.status.quantityState}, ${p.status.confidence})`
        )
        .join('\n');
      const unknownNote =
        unknownItems.length > 0
          ? `\n\nNote: ${unknownItems.length} product(s) have Unknown stock (${unknownItems
              .map((u) => u.name)
              .join(', ')}) and need a physical count.`
          : '';

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: `Based on current Stick Smart inventory records:\n${lowList}${unknownNote}`,
        timestamp: nowIso,
        citations: [
          `${lowItems.length} low/out-of-stock item(s)`,
          `${unknownItems.length} item(s) with Unknown stock`,
        ],
        proposedAction: {
          label: 'Prepare restock receipt',
          route: '/purchases/new',
          description: 'Review incoming stock quantities and confirm when goods arrive.',
        },
      };
    }

    if (q.includes('sold most') || q.includes('top') || q.includes('week') || q.includes('sales')) {
      const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;
      const recentSales = sales.filter((s) => new Date(s.recordedAt).getTime() >= sevenDaysAgo);

      if (recentSales.length === 0) {
        return {
          id: `msg_${Date.now()}`,
          sender: 'assistant',
          text: 'No sales have been recorded in the last 7 days. Record counter sales or complete an end-of-day reconciliation to see product movement.',
          timestamp: nowIso,
          citations: ['Recorded sales (last 7 days): 0 transactions'],
          proposedAction: {
            label: 'Record a sale',
            route: '/sales/new',
            description: 'Log sales items and payment method.',
          },
        };
      }

      const totals = new Map<string, { name: string; qty: number; unit: string; value: number }>();
      for (const sale of recentSales) {
        for (const item of sale.items) {
          const prev = totals.get(item.productId) ?? {
            name: item.productName,
            qty: 0,
            unit: item.unit,
            value: 0,
          };
          totals.set(item.productId, {
            ...prev,
            qty: prev.qty + item.quantity,
            value: prev.value + (item.lineTotal ?? 0),
          });
        }
      }

      const ranked = Array.from(totals.values())
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 4);

      const summaryLines = ranked
        .map(
          (r, i) =>
            `${i + 1}. ${r.name} — ${r.qty} ${r.unit} recorded (${formatCurrency(r.value, currency)})`
        )
        .join('\n');

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text: `Top recorded sellers over the last 7 days (${recentSales.length} recorded transactions):\n${summaryLines}\n\nNote: This reflects recorded sales only; unrecorded counter sales are not included.`,
        timestamp: nowIso,
        citations: [`${recentSales.length} recorded sales in last 7 days`],
      };
    }

    if (q.includes('reorder') || q.includes('order') || q.includes('buy')) {
      const candidates = products.filter(
        (p) => p.status.quantityState === 'Out of stock' || p.status.quantityState === 'Low stock'
      );
      const unverified = products.filter((p) => p.status.confidence === 'Unknown');

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text:
          candidates.length > 0
            ? `Products currently flagged for reorder review:\n${candidates
                .map(
                  (c) =>
                    `• ${c.name}: ${c.expectedQuantity ?? 0} ${c.baseUnit} (threshold: ${c.lowStockThreshold}, status: ${c.status.confidence})`
                )
                .join('\n')}${
                unverified.length > 0
                  ? `\n\nAlso verify ${unverified.map((u) => u.name).join(', ')} before ordering, as their stock is currently Unknown.`
                  : ''
              }`
            : 'No products are currently below their low-stock threshold. Check Unknown items with a quick stocktake if shelves look low.',
        timestamp: nowIso,
        citations: [`Inventory thresholds across ${products.length} products`],
        proposedAction: {
          label: 'Start stocktake for verification',
          route: '/stocktake/new',
          description: 'Confirm physical quantities before creating supplier purchases.',
        },
      };
    }

    const verifiedCount = products.filter((p) => p.status.confidence === 'Verified').length;
    const estimatedCount = products.filter((p) => p.status.confidence === 'Estimated').length;
    const unknownCount = products.filter((p) => p.status.confidence === 'Unknown').length;

    return {
      id: `msg_${Date.now()}`,
      sender: 'assistant',
      text: `Here is your current workspace summary for ${merchant?.name ?? 'this business'}: ${products.length} products tracked (${verifiedCount} Verified, ${estimatedCount} Estimated, ${unknownCount} Unknown) and ${sales.length} recorded sales in history. Ask about low stock, top sellers this week, or reorder priorities.`,
      timestamp: nowIso,
      citations: ['Live prototype store records'],
    };
  },
};
