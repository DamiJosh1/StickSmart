import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { purchaseService } from '../../services/purchaseService';
import { analyzeTextNote, matchProductForVoiceEntry } from '../../services/voiceService';
import { setStoreState } from '../../services/dataStore';
import { buildPurchaseDetailRoute, ROUTES } from '../../routes/routes';
import { formatCurrency } from '../../utils/formatters';
import { useToast } from '../../app/ToastContext';
import type { PaymentMethod, PurchaseFundingSource, PurchaseLineOutcome } from '../../types';

interface DraftPurchaseLine {
  id: string;
  productId: string | null;
  createNewName: string;
  isCreatingNew: boolean;
  extractedDescription?: string;
  orderedQuantity: string;
  receivedQuantity: string;
  damagedQuantity: string;
  unit: string;
  conversionToBase: string;
  rememberConversion: boolean;
  costPerUnit: string;
  outcome: PurchaseLineOutcome;
  substituteProductId: string;
  notes: string;
  matchConfidence?: 'High' | 'Medium' | 'Unmatched';
}

const LINE_OUTCOMES: PurchaseLineOutcome[] = [
  'Fully received',
  'Partially received',
  'Damaged',
  'Not delivered',
  'Substituted',
];

function singularizeUnit(unit: string): string {
  const clean = unit.trim();
  const lower = clean.toLowerCase();
  if (lower === 'pieces') return 'piece';
  if (lower === 'packs') return 'pack';
  if (lower === 'cartons') return 'carton';
  if (lower === 'bottles') return 'bottle';
  if (lower === 'boxes') return 'box';
  if (lower === 'bags') return 'bag';
  if (lower === 'crates') return 'crate';
  if (lower === 'dozens') return 'dozen';
  if (lower === 'rolls') return 'roll';
  if (lower === 'tins') return 'tin';
  if (lower === 'jars') return 'jar';
  if (lower === 'units') return 'unit';
  return clean || 'unit';
}

export function ReceiveStockPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const { activeMerchant, products, suppliers, purchases, draftInvoicePurchase, language } = useAppStore();

  const merchantProducts = useMemo(
    () => products.filter((p) => p.merchantId === activeMerchant.id),
    [products, activeMerchant.id]
  );
  const merchantSuppliers = useMemo(
    () => suppliers.filter((s) => s.merchantId === activeMerchant.id && !s.archived),
    [suppliers, activeMerchant.id]
  );

  const locationState = location.state as {
    preselectProductId?: string;
    receivePurchaseId?: string;
  } | null;

  const [existingPurchaseId, setExistingPurchaseId] = useState<string | undefined>(
    locationState?.receivePurchaseId
  );
  const [supplierId, setSupplierId] = useState<string>('');
  const [purchaseDate, setPurchaseDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [invoiceReference, setInvoiceReference] = useState('');
  const [paidFrom, setPaidFrom] = useState<PaymentMethod>('Cash');
  const [fundingSource, setFundingSource] = useState<PurchaseFundingSource>('goods_capital');
  const [paymentNote, setPaymentNote] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState('');
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);
  const [reviewStep, setReviewStep] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (locationState?.receivePurchaseId) {
      const existing = purchases.find((p) => p.id === locationState.receivePurchaseId);
      if (existing) {
        setExistingPurchaseId(existing.id);
        setSupplierId(existing.supplierId ?? '');
        setPurchaseDate(new Date().toISOString().slice(0, 10));
        setInvoiceReference(existing.invoiceReference ?? '');
        const isPartialFollowUp = existing.status === 'Partial';
        const remainingLines = existing.items
          .map((item, idx) => {
            const remaining = isPartialFollowUp
              ? Math.max(
                  0,
                  item.orderedQuantity - item.receivedQuantity - (item.damagedQuantity || 0)
                )
              : item.orderedQuantity;
            return { item, idx, remaining };
          })
          .filter((entry) => !isPartialFollowUp || entry.remaining > 0);
        const sourceLines =
          remainingLines.length > 0
            ? remainingLines
            : existing.items.map((item, idx) => ({ item, idx, remaining: 0 }));

        setLines(
          sourceLines.map(({ item, idx, remaining }) => ({
            id: `pl_ex_${idx}`,
            productId: item.productId,
            createNewName: '',
            isCreatingNew: false,
            extractedDescription: item.extractedDescription,
            orderedQuantity: String(remaining),
            receivedQuantity: String(remaining),
            damagedQuantity: '0',
            unit: item.unit,
            conversionToBase: '',
            rememberConversion: true,
            costPerUnit: item.costPerUnit !== undefined ? String(item.costPerUnit) : '',
            outcome: remaining > 0 ? 'Fully received' : 'Not delivered',
            substituteProductId: '',
            notes: item.notes ?? '',
            matchConfidence: item.matchConfidence,
          }))
        );
        return;
      }
    }

    if (draftInvoicePurchase) {
      const matchedSup = merchantSuppliers.find(
        (s) => s.name.toLowerCase() === draftInvoicePurchase.supplierName?.toLowerCase()
      );
      setSupplierId(matchedSup?.id ?? '');
      if (draftInvoicePurchase.invoiceDate) setPurchaseDate(draftInvoicePurchase.invoiceDate);
      if (draftInvoicePurchase.invoiceReference)
        setInvoiceReference(draftInvoicePurchase.invoiceReference);

      setLines(
        draftInvoicePurchase.items.map((item, idx) => ({
          id: `pl_${Date.now()}_${idx}`,
          productId: item.productId,
          createNewName: item.productId ? '' : item.extractedDescription,
          isCreatingNew: false,
          extractedDescription: item.extractedDescription,
          orderedQuantity: String(item.orderedQuantity),
          receivedQuantity: String(item.receivedQuantity),
          damagedQuantity: '0',
          unit: item.unit,
          conversionToBase: '',
          rememberConversion: true,
          costPerUnit: item.costPerUnit !== undefined ? String(item.costPerUnit) : '',
          outcome: 'Fully received',
          substituteProductId: '',
          notes: '',
          matchConfidence: item.matchConfidence,
        }))
      );
      setStoreState((prev) => ({ ...prev, draftInvoicePurchase: null }));
    } else if (lines.length === 0) {
      const prod = locationState?.preselectProductId
        ? merchantProducts.find((p) => p.id === locationState.preselectProductId)
        : merchantProducts[0];
      setLines([
        {
          id: `pl_${Date.now()}`,
          productId: prod?.id ?? null,
          createNewName: '',
          isCreatingNew: false,
          orderedQuantity: '1',
          receivedQuantity: '1',
          damagedQuantity: '0',
          unit: prod?.baseUnit ?? 'pieces',
          conversionToBase: '',
          rememberConversion: true,
          costPerUnit: '',
          outcome: 'Fully received',
          substituteProductId: '',
          notes: '',
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addLine = () => {
    const firstProd = merchantProducts[0];
    setLines((prev) => [
      ...prev,
      {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        productId: firstProd?.id ?? null,
        createNewName: '',
        isCreatingNew: false,
        orderedQuantity: '1',
        receivedQuantity: '1',
        damagedQuantity: '0',
        unit: firstProd?.baseUnit ?? 'pieces',
        conversionToBase: '',
        rememberConversion: true,
        costPerUnit: '',
        outcome: 'Fully received',
        substituteProductId: '',
        notes: '',
      },
    ]);
  };

  const getMultiplier = (line: DraftPurchaseLine): { multiplier: number; needsPrompt: boolean } => {
    const prod = merchantProducts.find((p) => p.id === line.productId);
    if (!prod || line.isCreatingNew || line.unit === prod.baseUnit) {
      return { multiplier: 1, needsPrompt: false };
    }
    const extra = prod.additionalUnits?.find(
      (u) => u.unit.toLowerCase() === line.unit.toLowerCase() && u.confirmedByMerchant
    );
    if (extra) return { multiplier: extra.conversionToBase, needsPrompt: false };
    if (
      prod.packagingConversion?.confirmedByMerchant &&
      prod.packagingConversion.unitName.toLowerCase() === line.unit.toLowerCase()
    ) {
      return { multiplier: prod.packagingConversion.quantityInBaseUnit, needsPrompt: false };
    }
    const typed = Number(line.conversionToBase);
    return {
      multiplier: !Number.isNaN(typed) && typed > 0 ? typed : 0,
      needsPrompt: true,
    };
  };

  const totalCost = useMemo(() => {
    let hasCost = false;
    let sum = 0;
    for (const l of lines) {
      if (l.costPerUnit.trim() !== '') {
        const c = Number(l.costPerUnit);
        const r = Number(l.receivedQuantity) || 0;
        if (!Number.isNaN(c)) {
          hasCost = true;
          sum += c * r;
        }
      }
    }
    return hasCost ? sum : null;
  }, [lines]);

  const validateLines = () => {
    if (lines.length === 0) {
      setError('Add at least one received line item.');
      return false;
    }
    for (const line of lines) {
      if (!line.productId && (!line.isCreatingNew || !line.createNewName.trim())) {
        setError('Match every line item to an existing product or create a new product name.');
        return false;
      }
      const ordered = Number(line.orderedQuantity);
      if (line.outcome !== 'Not delivered' && line.receivedQuantity.trim() === '') {
        setError('Enter the usable received quantity (or select Not delivered if 0 units arrived).');
        return false;
      }
      const received = line.receivedQuantity.trim() === '' ? 0 : Number(line.receivedQuantity);
      if (Number.isNaN(ordered) || ordered < 0 || Number.isNaN(received) || received < 0) {
        setError('Ordered and received quantities must be zero or positive numbers.');
        return false;
      }
      const { multiplier, needsPrompt } = getMultiplier(line);
      if (needsPrompt && multiplier <= 0 && received > 0) {
        setError(
          `Enter how many base units are in 1 ${line.unit} for ${
            merchantProducts.find((p) => p.id === line.productId)?.name ?? 'this product'
          }.`
        );
        return false;
      }
      if (line.outcome === 'Substituted' && !line.substituteProductId) {
        setError('Select the substitute product received when outcome is Substituted.');
        return false;
      }
    }
    setError('');
    return true;
  };

  const inferPaymentSourceFromText = (raw: string, fallback?: PaymentMethod): PaymentMethod => {
    const lower = raw.toLowerCase();
    if (/(credit|owe|unpaid|pay later|supplier credit)/.test(lower)) return 'Credit / unpaid';
    if (/(transfer|bank|opay|moniepoint|palmpay|kuda|alert)/.test(lower)) return 'Transfer';
    if (/\bpos\b|card|atm/.test(lower)) return 'POS';
    if (/(cash|hand|drawer|change)/.test(lower)) return 'Cash';
    return fallback ?? paidFrom;
  };

  const inferFundingSourceFromText = (
    raw: string,
    fallback?: PurchaseFundingSource
  ): PurchaseFundingSource => {
    const lower = raw.toLowerCase();
    if (/(from profit|my profit|profit money|out of profit|use profit)/.test(lower)) {
      return 'profit';
    }
    if (/(personal|own pocket|my pocket|added capital|new capital|top up|top-up|borrow|loan)/.test(lower)) {
      return 'owner_capital';
    }
    if (/(goods money|capital|sales money|reinvest|replace)/.test(lower)) {
      return 'goods_capital';
    }
    return fallback ?? fundingSource;
  };

  const formatFundingBucketLabel = (bucket: PurchaseFundingSource): string => {
    if (bucket === 'profit') return 'From profit';
    if (bucket === 'owner_capital') return 'New capital added';
    return 'Goods capital (sales money)';
  };

  const handleAnalyzeRestockNote = async () => {
    const noteText = aiNote.trim();
    if (noteText.length < 3) {
      setError('Write a short explanation of what you bought and how you paid first.');
      return;
    }
    setError('');
    setAiSummary('');
    setAiLoading(true);
    try {
      const analyzed = await analyzeTextNote({
        merchantId: activeMerchant.id,
        text: noteText,
        language,
        products: merchantProducts,
      });

      const purchaseEntries = analyzed.entries.filter(
        (e) => e.type === 'purchase' || e.type === 'sale' || e.type === 'expense'
      );
      const preferredPurchase = analyzed.entries.filter((e) => e.type === 'purchase');
      const sourceEntries = preferredPurchase.length > 0 ? preferredPurchase : purchaseEntries;

      if (sourceEntries.length === 0) {
        const inferredMethod = inferPaymentSourceFromText(noteText);
        const inferredBucket = inferFundingSourceFromText(noteText);
        setPaidFrom(inferredMethod);
        setFundingSource(inferredBucket);
        setPaymentNote(noteText);
        setAiSummary(
          `Saved your explanation as the payment note. Set Paid via to ${
            inferredMethod === 'Cash' ? 'Cash in hand' : inferredMethod
          } and Money bucket to ${formatFundingBucketLabel(inferredBucket)}.`
        );
        return;
      }

      const detectedMethod = inferPaymentSourceFromText(
        noteText,
        preferredPurchase[0]?.paymentMethod
      );
      const detectedBucket = inferFundingSourceFromText(
        noteText,
        preferredPurchase[0]?.fundingSource
      );
      setPaidFrom(detectedMethod);
      setFundingSource(detectedBucket);
      setPaymentNote(noteText);

      const newDraftLines: DraftPurchaseLine[] = [];
      for (const entry of sourceEntries) {
        if (entry.type === 'purchase') {
          const matched = matchProductForVoiceEntry(merchantProducts, entry.productId, entry.productName);
          const qty = entry.quantity && entry.quantity > 0 ? entry.quantity : 1;
          const unitCost =
            entry.totalCost != null && qty > 0
              ? String(Math.round((entry.totalCost / qty) * 100) / 100)
              : matched?.currentCost != null
              ? String(matched.currentCost)
              : '';
          newDraftLines.push({
            id: `pl_ai_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            productId: matched?.id ?? null,
            createNewName: matched ? '' : entry.productName || '',
            isCreatingNew: !matched,
            orderedQuantity: String(qty),
            receivedQuantity: String(qty),
            damagedQuantity: '0',
            unit: matched?.baseUnit ?? entry.unit ?? 'pieces',
            conversionToBase: '',
            rememberConversion: true,
            costPerUnit: unitCost,
            outcome: 'Fully received',
            substituteProductId: '',
            notes: entry.note || '',
          });
        } else if (entry.type === 'sale') {
          const matched = matchProductForVoiceEntry(merchantProducts, entry.productId, entry.productName);
          const qty = entry.quantity && entry.quantity > 0 ? entry.quantity : 1;
          const total = entry.totalAmount ?? (entry.unitPrice != null ? entry.unitPrice * qty : null);
          const unitCost =
            total != null && qty > 0
              ? String(Math.round((total / qty) * 100) / 100)
              : matched?.currentCost != null
              ? String(matched.currentCost)
              : '';
          newDraftLines.push({
            id: `pl_ai_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            productId: matched?.id ?? null,
            createNewName: matched ? '' : entry.productName || '',
            isCreatingNew: !matched,
            orderedQuantity: String(qty),
            receivedQuantity: String(qty),
            damagedQuantity: '0',
            unit: matched?.baseUnit ?? entry.unit ?? 'pieces',
            conversionToBase: '',
            rememberConversion: true,
            costPerUnit: unitCost,
            outcome: 'Fully received',
            substituteProductId: '',
            notes: entry.note || '',
          });
        }
      }

      if (newDraftLines.length > 0) {
        setLines(newDraftLines);
      }
      setAiSummary(
        `Filled ${newDraftLines.length} item(s). Paid via: ${
          detectedMethod === 'Cash' ? 'Cash in hand' : detectedMethod
        }. Money bucket: ${formatFundingBucketLabel(detectedBucket)}. Please review before confirming.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze that note right now.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleConfirmReceipt = async () => {
    if (!validateLines()) return;
    setSubmitting(true);
    try {
      const created = await purchaseService.createPurchase({
        merchantId: activeMerchant.id,
        supplierId: supplierId || null,
        invoiceReference,
        purchaseDate,
        existingPurchaseId,
        paidFrom,
        fundingSource,
        paymentNote: paymentNote.trim() || undefined,
        items: lines.map((l) => {
          const { multiplier } = getMultiplier(l);
          return {
            productId: l.isCreatingNew ? null : l.productId,
            newProductName: l.isCreatingNew ? l.createNewName : undefined,
            extractedDescription: l.extractedDescription,
            orderedQuantity: Number(l.orderedQuantity) || 0,
            receivedQuantity: Number(l.receivedQuantity) || 0,
            damagedQuantity: Number(l.damagedQuantity) || 0,
            unit: l.unit,
            conversionToBase: multiplier > 0 ? multiplier : undefined,
            rememberConversion: l.rememberConversion,
            costPerUnit: l.costPerUnit.trim() !== '' ? Number(l.costPerUnit) : undefined,
            outcome: l.outcome,
            substituteProductId: l.outcome === 'Substituted' ? l.substituteProductId : undefined,
            notes: l.notes,
            matchConfidence: l.matchConfidence,
          };
        }),
      });

      showToast({
        variant: 'success',
        title:
          created.syncState === 'Pending sync' ? 'Receipt saved offline' : 'Delivery confirmed',
        description: `${created.reference} added confirmed received quantities only and logged any discrepancies.`,
      });
      navigate(buildPurchaseDetailRoute(created.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm receipt.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Confirm delivery & receive stock"
        subtitle="Only confirmed usable quantities received increase inventory. Shortfalls or damaged goods create open supplier discrepancies."
        breadcrumbs={[
          { label: 'Purchases', to: ROUTES.PURCHASES },
          { label: 'Receive stock' },
        ]}
      />

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      {!reviewStep ? (
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Explain this restock (optional)
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              Describe what you bought back and which money you used (e.g. &ldquo;I used 450,000 cash in my hand to buy back 1 iPhone 13&rdquo;). We will fill the form for you to confirm.
            </p>
            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-start">
              <textarea
                rows={2}
                value={aiNote}
                onChange={(e) => setAiNote(e.target.value)}
                placeholder="Example: Bought back 2 cartons of Indomie using cash in hand for 18,000..."
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--accent)] focus:outline-none"
              />
              <Button
                type="button"
                variant="secondary"
                loading={aiLoading}
                onClick={() => void handleAnalyzeRestockNote()}
                className="sm:shrink-0"
              >
                {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Analyze & fill'}
              </Button>
            </div>
            {aiSummary && (
              <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{aiSummary}</span>
              </p>
            )}
          </Card>

          <Card>
            <h2 className="mb-4 text-[16px] font-semibold text-[var(--text-primary)]">
              Delivery details
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Select
                label="Supplier"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                options={[
                  { value: '', label: 'Open market / unspecified' },
                  ...merchantSuppliers.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
              <Select
                label="Paid via (channel)"
                value={paidFrom}
                onChange={(e) => setPaidFrom(e.target.value as PaymentMethod)}
                options={[
                  { value: 'Cash', label: 'Cash in hand (drawer)' },
                  { value: 'Transfer', label: 'Bank transfer' },
                  { value: 'POS', label: 'POS / Card' },
                  { value: 'Credit / unpaid', label: 'Supplier credit (unpaid)' },
                  { value: 'Other', label: 'Other' },
                ]}
              />
              <Select
                label="Money bucket (funding source)"
                value={fundingSource}
                onChange={(e) => setFundingSource(e.target.value as PurchaseFundingSource)}
                options={[
                  { value: 'goods_capital', label: 'Goods capital (sales money)' },
                  { value: 'profit', label: 'From shop profit' },
                  { value: 'owner_capital', label: 'New capital added (personal)' },
                ]}
              />
              <Input
                label="Delivery date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
              />
              <Input
                label="Invoice reference"
                value={invoiceReference}
                onChange={(e) => setInvoiceReference(e.target.value)}
              />
            </div>
            <div className="mt-4">
              <Input
                label="Payment note (optional)"
                placeholder="e.g. Took money from today's cash change to replace sold phone"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
              />
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Line-by-line delivery check
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Select outcome per line (e.g. 8 of 10 cartons received adds 8 and logs 2 short).
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={addLine}
              >
                Add line
              </Button>
            </div>

            <div className="flex flex-col gap-4">
              {lines.map((line) => {
                const selectedProd = merchantProducts.find((p) => p.id === line.productId);
                const extraUnits = selectedProd?.additionalUnits?.map((u) => u.unit) ?? [];
                const unitOptions = Array.from(
                  new Set([
                    ...(selectedProd ? [selectedProd.baseUnit] : []),
                    ...(selectedProd?.packagingConversion?.confirmedByMerchant
                      ? [selectedProd.packagingConversion.unitName]
                      : []),
                    ...extraUnits,
                    line.unit,
                    'pieces',
                    'packs',
                    'cartons',
                    'bottles',
                    'kg',
                  ])
                );
                const { multiplier, needsPrompt } = getMultiplier(line);
                const shortQty = Math.max(
                  0,
                  (Number(line.orderedQuantity) || 0) -
                    (Number(line.receivedQuantity) || 0) -
                    (Number(line.damagedQuantity) || 0)
                );

                return (
                  <div
                    key={line.id}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {line.extractedDescription && (
                          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Invoice item: {line.extractedDescription}
                          </span>
                        )}
                        {shortQty > 0 && (
                          <Badge variant="warning">
                            {shortQty} {line.unit} short (creates discrepancy)
                          </Badge>
                        )}
                      </div>

                      {lines.length > 1 && (
                        <IconButton
                          label="Remove receipt line"
                          variant="subtle"
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-[var(--danger)]" />
                        </IconButton>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-5">
                        {!line.isCreatingNew ? (
                          <Select
                            label="Sticksmartix product"
                            value={line.productId ?? ''}
                            onChange={(e) => {
                              if (e.target.value === '__create__') {
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id
                                      ? { ...item, isCreatingNew: true, productId: null }
                                      : item
                                  )
                                );
                                return;
                              }
                              const prod = merchantProducts.find((p) => p.id === e.target.value);
                              setLines((prev) =>
                                prev.map((item) =>
                                  item.id === line.id
                                    ? {
                                        ...item,
                                        productId: e.target.value || null,
                                        unit: prod?.baseUnit ?? item.unit,
                                      }
                                    : item
                                )
                              );
                            }}
                            options={[
                              { value: '', label: 'Select product...' },
                              ...merchantProducts.map((p) => ({ value: p.id, label: p.name })),
                              { value: '__create__', label: '+ Create new product' },
                            ]}
                          />
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <Input
                              label="New product name"
                              value={line.createNewName}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id
                                      ? { ...item, createNewName: e.target.value }
                                      : item
                                  )
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id ? { ...item, isCreatingNew: false } : item
                                  )
                                )
                              }
                              className="self-start text-[12px] text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              Match existing product instead
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-4">
                        <Select
                          label="Delivery outcome"
                          value={line.outcome}
                          onChange={(e) => {
                            const nextOutcome = e.target.value as PurchaseLineOutcome;
                            setLines((prev) =>
                              prev.map((item) => {
                                if (item.id !== line.id) return item;
                                return {
                                  ...item,
                                  outcome: nextOutcome,
                                  receivedQuantity:
                                    nextOutcome === 'Not delivered'
                                      ? '0'
                                      : nextOutcome === 'Fully received'
                                      ? item.orderedQuantity
                                      : item.receivedQuantity,
                                };
                              })
                            );
                          }}
                          options={LINE_OUTCOMES.map((o) => ({ value: o, label: o }))}
                        />
                      </div>

                      <div className="md:col-span-3">
                        <Select
                          label="Purchase unit"
                          value={line.unit}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, unit: e.target.value } : item
                              )
                            )
                          }
                          options={unitOptions.map((u) => ({ value: u, label: u }))}
                        />
                      </div>

                      <div className="md:col-span-3">
                        <Input
                          label="Invoiced / ordered qty"
                          type="number"
                          min="0"
                          value={line.orderedQuantity}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLines((prev) =>
                              prev.map((item) => {
                                if (item.id !== line.id) return item;
                                return {
                                  ...item,
                                  orderedQuantity: val,
                                  // Keep Usable received qty synced while outcome is Fully received
                                  receivedQuantity:
                                    item.outcome === 'Fully received' ? val : item.receivedQuantity,
                                };
                              })
                            );
                          }}
                        />
                      </div>

                      <div className="md:col-span-3">
                        <Input
                          label="Usable received qty"
                          type="number"
                          min="0"
                          inputMode="decimal"
                          placeholder="0"
                          value={line.receivedQuantity}
                          helperText={
                            line.outcome === 'Not delivered'
                              ? 'Set to 0. Type a qty if goods arrived.'
                              : undefined
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            setLines((prev) =>
                              prev.map((item) => {
                                if (item.id !== line.id) return item;
                                // Never lock or flip to Not delivered while user clears input to type a new qty
                                if (val.trim() === '') {
                                  return { ...item, receivedQuantity: '' };
                                }
                                const ord = Number(item.orderedQuantity) || 0;
                                const rcv = Number(val);
                                if (Number.isNaN(rcv) || rcv < 0) {
                                  return { ...item, receivedQuantity: val };
                                }
                                const autoOutcome: PurchaseLineOutcome =
                                  item.outcome === 'Damaged' || item.outcome === 'Substituted'
                                    ? item.outcome
                                    : rcv === 0
                                    ? 'Not delivered'
                                    : rcv < ord
                                    ? 'Partially received'
                                    : 'Fully received';
                                return { ...item, receivedQuantity: val, outcome: autoOutcome };
                              })
                            );
                          }}
                        />
                      </div>

                      {line.outcome === 'Damaged' && (
                        <div className="md:col-span-3">
                          <Input
                            label="Damaged qty"
                            type="number"
                            min="0"
                            value={line.damagedQuantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((item) =>
                                  item.id === line.id
                                    ? { ...item, damagedQuantity: e.target.value }
                                    : item
                                )
                              )
                            }
                          />
                        </div>
                      )}

                      {line.outcome === 'Substituted' && (
                        <div className="md:col-span-6">
                          <Select
                            label="Substitute product received"
                            value={line.substituteProductId}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((item) =>
                                  item.id === line.id
                                    ? { ...item, substituteProductId: e.target.value }
                                    : item
                                )
                              )
                            }
                            options={[
                              { value: '', label: 'Select substitute product...' },
                              ...merchantProducts.map((p) => ({ value: p.id, label: p.name })),
                            ]}
                          />
                        </div>
                      )}

                      <div className="md:col-span-3">
                        <Input
                          label={`Cost per ${singularizeUnit(line.unit)}`}
                          type="number"
                          min="0"
                          value={line.costPerUnit}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, costPerUnit: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>

                      <div className="md:col-span-3">
                        <Input
                          label="Notes"
                          value={line.notes}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, notes: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>
                    </div>

                    {/* Unit conversion prompt when purchase unit != baseUnit (Page 25) */}
                    {selectedProd && needsPrompt && (
                      <div className="mt-3 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)]/40 p-3 text-[12px]">
                        <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--text-primary)]">
                          <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
                          <span>
                            How many <strong>{selectedProd.baseUnit}</strong> are in 1{' '}
                            <strong>{line.unit}</strong>?
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <input
                            aria-label={`Base units per ${line.unit}`}
                            type="number"
                            min="1"
                            placeholder="e.g. 12"
                            value={line.conversionToBase}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((item) =>
                                  item.id === line.id
                                    ? { ...item, conversionToBase: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="min-h-[38px] w-28 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] tabular-nums"
                          />
                          <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={line.rememberConversion}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((item) =>
                                    item.id === line.id
                                      ? { ...item, rememberConversion: e.target.checked }
                                      : item
                                  )
                                )
                              }
                              className="h-4 w-4 accent-[var(--accent)]"
                            />
                            Remember for this product
                          </label>
                          {multiplier > 0 && (
                            <span className="text-[12px] text-[var(--text-primary)] tabular-nums">
                              = {(Number(line.receivedQuantity) || 0) * multiplier}{' '}
                              {selectedProd.baseUnit}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <Button variant="secondary" onClick={() => navigate(ROUTES.PURCHASES)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  if (validateLines()) setReviewStep(true);
                }}
              >
                Review delivery
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Review confirmed goods received
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Inventory will increase only by the usable received quantities below. Missing or damaged goods become open supplier discrepancies.
          </p>

          {lines.every((l) => (Number(l.receivedQuantity) || 0) <= 0) && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>No stock will be added.</strong> Every line has 0 usable received quantity.
                Tap <strong>Back to edit</strong> to enter the quantity delivered if goods arrived.
              </span>
            </div>
          )}

          <dl className="mt-4 grid grid-cols-1 gap-3 rounded-[8px] bg-[var(--app-bg)] p-4 text-[13px] sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <dt className="text-[var(--text-secondary)]">Supplier</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {merchantSuppliers.find((s) => s.id === supplierId)?.name ??
                  'Open market / unspecified'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Paid via</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {paidFrom === 'Cash' ? 'Cash in hand (drawer)' : paidFrom}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Money bucket</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {formatFundingBucketLabel(fundingSource)}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Delivery date</dt>
              <dd className="font-medium text-[var(--text-primary)]">{purchaseDate}</dd>
            </div>
            <div>
              <dt className="text-[var(--text-secondary)]">Invoice reference</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {invoiceReference || 'None'}
              </dd>
            </div>
          </dl>
          {paymentNote.trim() && (
            <p className="mt-2.5 text-[12px] text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">Payment note:</strong> {paymentNote.trim()}
            </p>
          )}

          <div className="mt-4 divide-y divide-[var(--border-subtle)]">
            {lines.map((line) => {
              const prod = merchantProducts.find((p) => p.id === line.productId);
              const prodName = line.isCreatingNew ? `${line.createNewName} (New)` : prod?.name ?? 'Product';
              const { multiplier } = getMultiplier(line);
              const baseQty = (Number(line.receivedQuantity) || 0) * Math.max(1, multiplier);

              return (
                <div
                  key={line.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-[var(--text-primary)]">{prodName}</p>
                      <Badge variant={line.outcome === 'Fully received' ? 'success' : 'warning'}>
                        {line.outcome}
                      </Badge>
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                      Ordered: {line.orderedQuantity} {line.unit} • Receiving:{' '}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {line.receivedQuantity} {line.unit}
                      </span>
                      {prod && line.unit !== prod.baseUnit && ` (${baseQty} ${prod.baseUnit})`}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {line.costPerUnit
                      ? formatCurrency(
                          Number(line.costPerUnit) * Number(line.receivedQuantity || 0),
                          activeMerchant.currency
                        )
                      : 'Cost not entered'}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-[8px] bg-[var(--surface-muted)] px-4 py-3 text-[14px]">
            <span className="font-medium text-[var(--text-secondary)]">
              Confirmed goods bought value
            </span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {formatCurrency(totalCost, activeMerchant.currency)}
            </span>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button variant="secondary" onClick={() => setReviewStep(false)} disabled={submitting}>
              Back to edit
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleConfirmReceipt}>
              Confirm delivery
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
