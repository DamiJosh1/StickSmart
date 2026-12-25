import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  MessageSquareText,
  PackageCheck,
  ShoppingBag,
  X,
} from 'lucide-react';
import { ROUTES } from '../routes/routes';
import { Button } from './Button';

export interface TrainingStep {
  id: string;
  stepNumber: number;
  title: string;
  headline: string;
  summary: string;
  tip: string;
  actionLabel: string;
  actionRoute: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TRAINING_STEPS: TrainingStep[] = [
  {
    id: 'overview-calculator',
    stepNumber: 1,
    title: 'Welcome & Daily Calculator',
    headline: 'Track real counter money without guesswork',
    summary:
      'Your Overview combines the Daily Business Calculator with live sales, cash, bank transfers, and stock confidence. New workspaces always start at zero until real shop records are entered.',
    tip: 'Click any tile in the Daily Business Calculator to inspect exact receipts, or click "?" to see the plain formula behind every number.',
    actionLabel: 'Explore calculator',
    actionRoute: ROUTES.DASHBOARD,
    icon: Calculator,
  },
  {
    id: 'inventory-confidence',
    stepNumber: 2,
    title: 'Products & Stock Confidence',
    headline: 'Know Verified counts vs Estimated shelf stock',
    summary:
      'Add your fast-moving items with their base selling unit and optional carton-to-single conversion rules. Sticksmartix clearly tags stock as Verified (counted), Estimated, or Unknown.',
    tip: 'Always confirm how many singles are inside a carton or pack, Sticksmartix never guesses pack conversions.',
    actionLabel: 'Add your first product',
    actionRoute: ROUTES.INVENTORY_NEW,
    icon: PackageCheck,
  },
  {
    id: 'sales-and-credit',
    stepNumber: 3,
    title: 'Counter Sales, Catch-Up & Credit',
    headline: 'Record sales fast in Cash, Transfer, POS, or Credit',
    summary:
      'Use Record Sale or Quick Entry during busy counter hours, log Catch-Up Sales if you missed an entry earlier, and track unpaid customer credit with clear repayment history.',
    tip: 'Every confirmed sale automatically writes a dated stock movement and deducts the exact selling quantity.',
    actionLabel: 'Open sales counter',
    actionRoute: ROUTES.SALES_NEW,
    icon: ShoppingBag,
  },
  {
    id: 'receiving-closeout',
    stepNumber: 4,
    title: 'Deliveries, Stocktakes & Closeout',
    headline: 'Confirm supplier deliveries before stock increases',
    summary:
      'Invoices marked Awaiting Delivery stay separate until you confirm physical arrival. Run quick shelf Stocktakes anytime and balance cash drawer totals in End-of-Day Closeout.',
    tip: 'Short deliveries or damaged goods are logged explicitly so your Cost of Goods Sold stays accurate.',
    actionLabel: 'Receive supplier stock',
    actionRoute: ROUTES.PURCHASES_NEW,
    icon: ClipboardCheck,
  },
  {
    id: 'ai-tools',
    stepNumber: 5,
    title: 'Sticksmartix Assistant, Shelf Photo & Invoice Scan',
    headline: 'Snap shelf photos or supplier bills for fast entry',
    summary:
      'Upload a supplier invoice or shelf photo to draft line items automatically, or ask Sticksmartix Assistant plain questions about today’s profit, low stock, movements, or general retail guidance.',
    tip: 'You stay in control: every Sticksmartix draft waits for your review before any stock or price changes.',
    actionLabel: 'Open Sticksmartix assistant',
    actionRoute: ROUTES.ASSISTANT,
    icon: MessageSquareText,
  },
  {
    id: 'trial-and-packages',
    stepNumber: 6,
    title: '7-Day Free Trial & Packages',
    headline: 'Start free with no card, upgrade anytime via Paystack',
    summary:
      'Your workspace begins with a full 7-day free trial. Choose Starter, Growth, or Business in NGN or USD (monthly or 10× annual for 12 months). If a trial ends, your records stay safe and exportable in read-only mode.',
    tip: 'Open Billing & Plan anytime from the sidebar, or launch this interactive tour again from Overview.',
    actionLabel: 'View packages & billing',
    actionRoute: ROUTES.BILLING,
    icon: CreditCard,
  },
];

export interface NewUserTrainingModalProps {
  open: boolean;
  merchantName: string;
  userName?: string;
  onClose: () => void;
  onNavigateRoute: (route: string) => void;
}

export function NewUserTrainingModal({
  open,
  merchantName,
  userName,
  onClose,
  onNavigateRoute,
}: NewUserTrainingModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  // Freeze background completely on desktop and mobile (including iOS Safari) until closed
  useEffect(() => {
    if (!open || typeof document === 'undefined' || typeof window === 'undefined') return;

    const html = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    const scrollbarWidth = window.innerWidth - html.clientWidth;

    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const prevBodyPaddingRight = body.style.paddingRight;
    const prevFocused = document.activeElement as HTMLElement | null;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }

    dialogRef.current?.focus({ preventScroll: true });

    const scrollKeys = new Set([
      'ArrowUp',
      'ArrowDown',
      'PageUp',
      'PageDown',
      'Home',
      'End',
      ' ',
    ]);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (scrollKeys.has(e.key)) {
        const target = e.target as HTMLElement | null;
        const isInteractive =
          target?.tagName === 'BUTTON' ||
          target?.tagName === 'A' ||
          target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA';
        if (e.key === ' ' && isInteractive) return;
        if (!dialogRef.current?.contains(target)) {
          e.preventDefault();
        } else if (e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Home' || e.key === 'End') {
          // Allow scrolling inside dialog body only if it actually overflows
          const bodyEl = dialogRef.current.querySelector('[data-training-scroll]');
          if (!bodyEl || bodyEl.scrollHeight <= bodyEl.clientHeight) {
            e.preventDefault();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      body.style.paddingRight = prevBodyPaddingRight;
      window.scrollTo({ top: scrollY, left: 0, behavior: 'auto' });
      prevFocused?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const current = TRAINING_STEPS[stepIndex] ?? TRAINING_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TRAINING_STEPS.length - 1;
  const StepIcon = current.icon;
  const firstName = userName?.trim().split(' ')[0];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-hidden overscroll-none p-3 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="training-modal-title"
    >
      <div
        className="animate-overlay-in fixed inset-0 touch-none bg-[#17212F]/55 backdrop-blur-[1px]"
        aria-hidden="true"
        onWheel={(e) => e.preventDefault()}
        onTouchMove={(e) => e.preventDefault()}
      />

      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-dialog-in relative z-10 flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[540px] flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-elevated)] outline-none sm:max-h-[calc(100dvh-2rem)]"
      >
        {/* Top progress header */}
        <div className="shrink-0 bg-gradient-to-r from-[#147D73] to-[#0F625A] px-5 py-4 text-white sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-white/80">
                New User Training · Step {current.stepNumber} of {TRAINING_STEPS.length}
              </p>
              <h2
                id="training-modal-title"
                className="mt-1 text-[18px] leading-[24px] font-semibold text-white"
              >
                {isFirst && firstName
                  ? `Welcome ${firstName}, ${current.title}`
                  : current.title}
              </h2>
              <p className="mt-0.5 truncate text-[12px] text-white/80">
                Workspace: {merchantName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close training guide"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-white/80 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Step progress bar */}
          <div className="mt-4 grid grid-cols-6 gap-1.5" aria-hidden="true">
            {TRAINING_STEPS.map((st, idx) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                title={st.title}
                className={`h-1.5 rounded-full transition-colors cursor-pointer ${
                  idx <= stepIndex ? 'bg-white' : 'bg-white/30'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div data-training-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent-pale)] text-[var(--accent)]">
              <StepIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] leading-[22px] font-semibold text-[var(--text-primary)]">
                {current.headline}
              </h3>
              <p className="mt-1.5 text-[13px] leading-[20px] text-[var(--text-secondary)]">
                {current.summary}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-[10px] border border-[var(--border)] bg-[var(--app-bg)] p-3.5">
            <p className="text-[11px] font-semibold tracking-[0.04em] uppercase text-[var(--accent)]">
              Quick shop tip
            </p>
            <p className="mt-1 text-[12px] leading-[18px] text-[var(--text-primary)]">
              {current.tip}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (current.actionRoute !== ROUTES.DASHBOARD) {
                  onNavigateRoute(current.actionRoute);
                }
              }}
              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              <span>{current.actionLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <span className="text-[var(--text-tertiary)] tabular-nums">
              {current.stepNumber} / {TRAINING_STEPS.length}
            </span>
          </div>
        </div>

        {/* Footer controls */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-[8px] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Skip training
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                Back
              </Button>
            )}
            {!isLast ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStepIndex((i) => Math.min(TRAINING_STEPS.length - 1, i + 1))}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>Next</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={onClose}
              >
                Finish training
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
