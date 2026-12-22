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
        'Nothing has been recorded yet. Approximate amounts are marked Estimated, review and confirm to update stock.',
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
          extractedLabel: 'Indomie Chicken packs (mixed stack, check 70g vs 120g)',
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
          uncertaintyNote: 'Unit on invoice is "trays", confirm conversion to pieces or create unit.',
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

  async askAssistant(
    merchantId: string,
    question: string,
    options?: {
      language?: 'en' | 'simple_ng' | 'pidgin';
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    }
  ): Promise<AssistantMessage> {
    billingService.assertWithinQuota(merchantId, 'ai');
    const token = await getAuthIdToken();
    if (!token) {
      throw new AppDomainError('UNAUTHENTICATED', 'Sign in to ask Sticksmartix Assistant.');
    }

    const state = getStoreState();
    const merchant = state.merchants.find((m) => m.id === merchantId);
    const currency = merchant?.currency || 'NGN';
    const lang = options?.language ?? state.language ?? 'en';
    const products = state.products.filter((p) => p.merchantId === merchantId);
    const sales = state.sales.filter((s) => s.merchantId === merchantId);
    const expenses = state.expenses.filter((e) => e.merchantId === merchantId);
    const purchases = state.purchases.filter((p) => p.merchantId === merchantId);
    const stockLosses = state.stockLosses.filter((l) => l.merchantId === merchantId);
    const customerPayments = state.customerPayments.filter((cp) => cp.merchantId === merchantId);
    const suppliers = state.suppliers.filter((sp) => sp.merchantId === merchantId);
    const team = state.team.filter((tm) => tm.merchantId === merchantId);
    const merchantStores = state.stores.filter((st) => st.merchantId === merchantId);
    const closeouts = state.closeouts.filter((c) => c.merchantId === merchantId);
    const stocktakes = state.stocktakes.filter((st) => st.merchantId === merchantId);

    const todayDate = new Date();
    const thirtyDaysAgo = new Date(todayDate.getTime() - 29 * 24 * 60 * 60 * 1000);
    const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);
    const todayCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'today' } });
    const weekCalc = getMerchantDailyBusiness({ merchantId, range: { preset: 'last_7_days' } });
    const monthCalc = getMerchantDailyBusiness({
      merchantId,
      range: {
        preset: 'custom',
        customStartDate: toIsoDate(thirtyDaysAgo),
        customEndDate: toIsoDate(todayDate),
      },
    });

    const { computeLiveShopBalance } = await import('../utils/stockValuation');
    const liveBalance = computeLiveShopBalance({
      products,
      sales,
      customerPayments,
      expenses,
      refunds: state.refunds.filter((r) => r.merchantId === merchantId),
    });
    const stockVal = liveBalance.stockValuation;

    // Build accurate customer debtor summary
    const paymentsBySale = new Map<string, number>();
    for (const cp of customerPayments) {
      paymentsBySale.set(cp.saleId, (paymentsBySale.get(cp.saleId) ?? 0) + cp.amount);
    }
    const outstandingDebtors = sales
      .filter((s) => s.recordStatus !== 'Cancelled' && s.recordStatus !== 'Reversed')
      .map((s) => {
        const net = s.totalAmount ?? 0;
        const paidAtSale =
          s.paymentMethod === 'Credit / unpaid' ? (s.paidAmount ?? 0) : (s.paidAmount ?? net);
        const repaid = paymentsBySale.get(s.id) ?? 0;
        const balance = Math.max(0, net - paidAtSale - repaid);
        return {
          customer: (s.customerLabel || s.notes || s.reference || 'Customer').trim(),
          reference: s.reference,
          date: s.businessDate ?? s.recordedAt.slice(0, 10),
          balanceOwed: balance,
          currency,
        };
      })
      .filter((d) => d.balanceOwed > 0)
      .sort((a, b) => b.balanceOwed - a.balanceOwed)
      .slice(0, 15);

    const latestCloseout = [...closeouts]
      .sort((a, b) => b.businessDate.localeCompare(a.businessDate))[0];
    const latestStocktake = [...stocktakes]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

    const workspaceContext = {
      ownerProfile: {
        name: state.user?.name ?? 'Friend',
        role: state.user?.role ?? 'Owner',
        preferredLanguage: lang,
      },
      businessProfile: {
        businessName: merchant?.name ?? 'Sticksmartix Shop',
        currency,
        operatingMode: merchant?.operatingMode,
        timezone: merchant?.timezone,
        storeCount: merchantStores.length,
        activeStoreName:
          merchantStores.find((s) => s.storeId === state.activeStoreId)?.name ??
          merchantStores[0]?.name ??
          'Main store',
        subscriptionStatus: state.merchantSubscription?.state ?? 'active',
        planName: state.merchantSubscription?.planId ?? 'trial',
      },
      stockOverview: {
        productCount: products.length,
        verifiedCount: products.filter((p) => p.status.confidence === 'Verified').length,
        estimatedCount: products.filter((p) => p.status.confidence === 'Estimated').length,
        unknownCount: products.filter((p) => p.status.confidence === 'Unknown').length,
        lowStockCount: products.filter((p) => p.status.quantityState === 'Low stock').length,
        outOfStockCount: products.filter((p) => p.status.quantityState === 'Out of stock').length,
        missingCostPriceCount: stockVal.missingCostCount,
        missingSellingPriceCount: stockVal.missingRetailPriceCount,
        totalUnitsCounted: stockVal.totalUnitsOnHand,
        estimatedRetailValue: formatKobo(stockVal.retailValueKobo, currency),
        estimatedCostCapital: formatKobo(stockVal.costValueKobo, currency),
        estimatedGrossMarginPotential: formatKobo(stockVal.estimatedMarginKobo, currency),
        netBalanceAfterExpenses: formatKobo(liveBalance.netBalanceKobo, currency),
        totalExpensesDeducted: formatKobo(liveBalance.totalExpensesKobo, currency),
        cashAtHand: formatKobo(liveBalance.cashAtHandKobo, currency),
        moneyLeftAfterExpenses: formatKobo(liveBalance.netMoneyLeftKobo, currency),
      },
      productsCatalogue: products.slice(0, 60).map((p) => ({
        name: p.name,
        category: p.category || undefined,
        qty: p.expectedQuantity,
        unit: p.baseUnit,
        sellingPrice: p.defaultSellingPrice ?? null,
        costPrice: p.currentCost ?? null,
        lowStockAt: p.lowStockThreshold,
        confidence: p.status.confidence,
        state: p.status.quantityState,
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
        saleCount: todayCalc.supportingIds.salesRevenue.length,
        expenseCount: todayCalc.supportingIds.recordedExpenses.length,
      },
      last7DaysSummary: {
        rangeLabel: weekCalc.range.labelInWords,
        salesRevenue: formatKobo(weekCalc.netSalesRevenueKobo, currency),
        moneyCollected: formatKobo(weekCalc.moneyCollectedKobo, currency),
        grossProfit: formatKobo(weekCalc.grossProfitKobo, currency),
        operatingExpenses: formatKobo(weekCalc.recordedExpensesKobo, currency),
        estimatedProfitLeft: formatKobo(weekCalc.estimatedOperatingResultKobo, currency),
        topSoldItems: [...weekCalc.goodsSoldLines]
          .sort((a, b) => b.amountKobo - a.amountKobo)
          .slice(0, 10)
          .map((item) => ({
            productName: item.productName,
            quantity: item.quantity,
            unit: item.unit,
            amount: formatKobo(item.amountKobo, currency),
          })),
      },
      last30DaysSummary: {
        salesRevenue: formatKobo(monthCalc.netSalesRevenueKobo, currency),
        moneyCollected: formatKobo(monthCalc.moneyCollectedKobo, currency),
        grossProfit: formatKobo(monthCalc.grossProfitKobo, currency),
        operatingExpenses: formatKobo(monthCalc.recordedExpensesKobo, currency),
        estimatedProfitLeft: formatKobo(monthCalc.estimatedOperatingResultKobo, currency),
        goodsBoughtConfirmed: formatKobo(monthCalc.goodsBoughtConfirmedKobo, currency),
        stockLosses: formatKobo(monthCalc.stockLossesKobo, currency),
      },
      recentSales: [...sales]
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, 15)
        .map((s) => ({
          date: s.businessDate ?? s.recordedAt.slice(0, 10),
          ref: s.reference,
          total: s.totalAmount ?? null,
          paid: s.paidAmount ?? s.totalAmount ?? null,
          method: s.paymentMethod,
          customer: s.customerLabel || undefined,
          status: s.recordStatus,
          items: s.items.slice(0, 4).map((it) => `${it.quantity} ${it.unit} ${it.productName}`),
        })),
      recentExpenses: [...expenses]
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, 15)
        .map((e) => ({
          date: e.businessDate ?? e.recordedAt.slice(0, 10),
          category: e.category,
          description: e.description,
          amount: e.amount,
        })),
      recentPurchases: [...purchases]
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, 10)
        .map((p) => ({
          date: p.businessDate ?? p.recordedAt.slice(0, 10),
          supplier: p.supplierName || 'Supplier',
          status: p.status,
          totalCost: p.totalCost ?? null,
          itemCount: p.items.length,
        })),
      recentStockLosses: [...stockLosses]
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, 10)
        .map((l) => ({
          date: l.businessDate ?? l.recordedAt.slice(0, 10),
          product: l.productName,
          reason: l.reason,
          qty: `${l.quantity} ${l.unit}`,
          totalCost: l.totalCost ?? null,
        })),
      outstandingDebtors,
      suppliers: suppliers.slice(0, 15).map((sp) => ({
        name: sp.name,
        phone: sp.phone || undefined,
      })),
      teamSummary: {
        memberCount: team.length,
        roles: team.map((tm) => ({ name: tm.name, role: tm.role, status: tm.status })),
      },
      latestCloseout: latestCloseout
        ? {
            date: latestCloseout.businessDate,
            status: latestCloseout.status,
          }
        : null,
      latestStocktake: latestStocktake
        ? {
            date: latestStocktake.createdAt.slice(0, 10),
            status: latestStocktake.status,
          }
        : null,
    };

    const buildLocalEmpatheticReply = (): AssistantMessage => {
      const firstName = (state.user?.name?.trim().split(' ')[0]) || 'friend';
      const q = question.trim().toLowerCase();
      const lowItems = products.filter(
        (p) => p.status.quantityState === 'Low stock' || p.status.quantityState === 'Out of stock'
      );

      let text = '';
      const isGreeting = /^(?:hi+|hey+|hello+|yo+|sup|good\s*(?:morning|afternoon|evening|night)|how\s*(?:are\s*you|far|you\s*dey)|wetin\s*dey|what'?s\s*up)[\s!?.]*$/i.test(q);
      const asksHowToAdd =
        (q.includes('add') || q.includes('include') || q.includes('put') || q.includes('upload') || q.includes('bought before') || q.includes('old stock')) &&
        (q.includes('product') || q.includes('good') || q.includes('item') || q.includes('stock') || q.includes('it in here'));
      const asksGrowth =
        q.includes('grow') || q.includes('more stock') || q.includes('boost') || q.includes('expand') || q.includes('build my');

      if (isGreeting) {
        text =
          lang === 'pidgin'
            ? `How far ${firstName}! Wetin dey happen today? Talk to me, whether na business gist, idea, or anything at all.`
            : lang === 'simple_ng'
            ? `Hey ${firstName}! How is your day going? Ask me anything on your mind, business or everyday life.`
            : `Hey ${firstName}! Good to hear from you. What's on your mind today?`;
      } else if (asksHowToAdd) {
        text =
          lang === 'pidgin'
            ? `${firstName}, e very easy to put goods wey you don already buy before inside ${merchant?.name ?? 'your shop'}:\n\n1. Open **My Goods** (Inventory) and tap **+ Add goods**.\n2. Type the name and pick the unit (pieces, packs, cartons, etc.).\n3. Put your **selling price** and **buy price** (cost) so profit go calculate by itself.\n4. For **Opening physical quantity**, type how many still remain for your hand right now.\n5. Tap **Save**, e go join your balance immediately!\n\nIf you just buy new goods from supplier, use **Buy / Receive stock** instead.`
            : lang === 'simple_ng'
            ? `${firstName}, here is how to add goods you already bought before to ${merchant?.name ?? 'your shop'}:\n\n1. Open **My Goods** and tap **Add goods**.\n2. Enter the name and unit (pieces, packs, cartons, etc.).\n3. Enter the **selling price** and **buy price** so profit calculates automatically.\n4. Type how many you still have on hand in **Opening physical quantity**.\n5. Tap **Save**.\n\nFor brand-new deliveries you just bought, use **Buy / Receive stock**.`
            : `${firstName}, here is how to include products you already bought before in ${merchant?.name ?? 'your shop'}:\n\n1. Open **Inventory** and tap **Add product**.\n2. Enter the product name and base unit (pieces, packs, cartons, etc.).\n3. Enter the **selling price** and **purchase cost price** (so profit calculates automatically).\n4. Enter how many you still have left in **Opening physical quantity**.\n5. Tap **Save**, your live balance will update automatically.\n\nWhen new stock arrives from a supplier later, use **Receive stock** instead.`;
      } else if (asksGrowth) {
        text =
          lang === 'pidgin'
            ? `Smart question ${firstName}. To grow your stock fast without borrowing wahala:\n\n1. **Focus on fast-movers first:** Put most of your cash inside the 2 or 3 goods wey people buy every single day, no lock money inside slow items.\n2. **Separate cost money from chop money:** Anytime you sell something, keep the buy-price money aside strictly for restock.\n3. **Bundle slow goods:** Pair slow items with hot-selling ones at a small sweet discount to turn them back to cash.\n4. **Negotiate small supplier credit:** Once one supplier trusts you, ask to drop 60% cash and balance the rest after you sell.\n5. **Chase unpaid credit:** Call or send polite WhatsApp message to anyone owing you so that cash comes back into stock.\n\nWhich exact goods dey move fastest for your side right now?`
            : `Smart move asking this early, ${firstName}. Here is how sharp shop owners grow stock consistently without getting squeezed:\n\n1. **Back your fastest sellers first:** Put most of your restock cash into the items that sell out fastest, not slow items sitting on the shelf.\n2. **Ring-fence your restock capital:** Every time money comes in, separate the cost price from your profit so spending never eats into your buying power.\n3. **Turn slow stock back into cash:** Bundle slow-moving items with popular ones or run a quick weekend deal.\n4. **Build supplier trust for short credit:** Pay one reliable supplier on time 3 or 4 times, then negotiate paying a deposit now and balancing after delivery sells.\n5. **Sell on pre-order when cash is tight:** Post what you're bringing in on WhatsApp status and let regulars lock in with deposits.\n6. **Collect money owed to you:** Unpaid customer credit is your own stock sitting in someone else's pocket.\n\nWhat type of goods are you selling most right now? I can help tailor a specific restock plan for it.`;
      } else if (q.includes('low') || q.includes('finish') || q.includes('reorder')) {
        if (lowItems.length === 0) {
          text =
            lang === 'pidgin'
              ? `Good news ${firstName}, none of your counted goods don reach low stock right now. Keep monitoring am well!`
              : lang === 'simple_ng'
              ? `Good news ${firstName}, none of your counted goods are almost finished right now.`
              : `Good news ${firstName}, none of your counted products are marked low or out of stock right now.`;
        } else {
          const list = lowItems
            .slice(0, 8)
            .map((p) => `• ${p.name} (${p.expectedQuantity ?? '?'} ${p.baseUnit}, ${p.status.quantityState})`)
            .join('\n');
          text =
            lang === 'pidgin'
              ? `These goods don almost finish:\n${list}\n\nTry plan to restock dem soon so customer no go turn back.`
              : `These items are running low or out of stock:\n${list}\n\nPrioritize restocking the fastest-selling ones first so you don't miss sales.`;
        }
      } else if (q.includes('profit') || q.includes('gain') || q.includes('today') || q.includes('loss')) {
        const rev = formatKobo(todayCalc.netSalesRevenueKobo, currency);
        const exp = formatKobo(todayCalc.recordedExpensesKobo, currency);
        const profit =
          todayCalc.estimatedOperatingResultKobo !== null
            ? formatKobo(todayCalc.estimatedOperatingResultKobo, currency)
            : null;
        text = profit
          ? lang === 'pidgin'
            ? `For ${merchant?.name ?? 'your shop'} today:\n• Sales: ${rev}\n• Expenses: ${exp}\n• Profit left: ${profit}`
            : `Today for ${merchant?.name ?? 'your shop'}:\n• Sales revenue: ${rev}\n• Expenses: ${exp}\n• Profit left: ${profit}`
          : lang === 'pidgin'
          ? `Today sales na ${rev}, expenses na ${exp}. Add buy price inside My Goods so profit go show exact by itself.`
          : `Today's sales are ${rev} and expenses are ${exp}. Add the missing cost price(s) in Inventory to see exact profit automatically.`;
      } else if (q.includes('slow') || q.includes('sad') || q.includes('stress') || q.includes('tired') || q.includes('encourage')) {
        text =
          lang === 'pidgin'
            ? `I hear you ${firstName}. Slow market days fit really wear person out, no lie. Take small break, drink water, and remember say one quiet day no cancel your hustle. Tomorrow go better.`
            : `I hear you, ${firstName}. Quiet days in business can honestly feel heavy, so don't beat yourself up over it. Step back for a breather, reset your mind, and we can brainstorm a quick promo or WhatsApp push if you want to wake up tomorrow's sales.`;
      } else {
        text =
          lang === 'pidgin'
            ? `Hey ${firstName}, my live network dey reconnect small right now, so tap Retry in a second and I go give you full gist!`
            : `Hey ${firstName}, my connection dropped for a moment, so tap Retry in a second and I'll give you a proper answer.`;
      }

      return {
        id: `msg_${Date.now()}`,
        sender: 'assistant',
        text,
        timestamp: new Date().toISOString(),
        citations: isGreeting ? [] : [`Sticksmartix Assistant`],
      };
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 28_000);

    try {
      const res = await fetch('/api/v1/assistant/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          merchantId,
          question,
          language: lang,
          history: (options?.history ?? []).slice(-8),
          workspaceContext,
        }),
      });

      if (res.status === 404) {
        return buildLocalEmpatheticReply();
      }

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
        if (res.status === 503 || res.status === 429 || json?.error?.code === 'ASSISTANT_UNAVAILABLE') {
          return buildLocalEmpatheticReply();
        }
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
    } catch (err) {
      if (err instanceof AppDomainError) {
        throw err;
      }
      // Network/timeout/offline failure: provide warm real-data reply instead of dead silence
      return buildLocalEmpatheticReply();
    } finally {
      clearTimeout(timeoutId);
    }
  },
};
