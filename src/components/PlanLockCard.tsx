import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { ROUTES } from '../routes/routes';
import { Button } from './Button';

export interface PlanLockCardProps {
  /** Whether the section is locked behind a paid/higher plan. */
  locked: boolean;
  /** Short clear title shown on the lock overlay (simple English). */
  title?: string;
  /** Plain-language explanation of what unlocks when they upgrade. */
  description?: string;
  /** Plan badge text, e.g. "Starter" or "Growth / Business". */
  requiredPlanLabel?: string;
  /** Button label */
  ctaLabel?: string;
  /** Preview children rendered softly blurred behind the lock overlay. */
  children: React.ReactNode;
  className?: string;
  /** Optional custom click handler instead of navigating to Billing. */
  onUpgradeClick?: () => void;
}

/**
 * Tasteful frosted lock overlay for plan-gated reports and features.
 * Keeps real content softly visible underneath (light blur) so users can
 * immediately see what they are unlocking without feeling blocked by a black wall.
 */
export function PlanLockCard({
  locked,
  title = 'Pay for a plan to open this part',
  description = 'Your shop numbers are safely saved. Upgrade your plan to unlock this full breakdown, yearly reports, and downloads.',
  requiredPlanLabel = 'Paid plan',
  ctaLabel = 'See plans & unlock',
  children,
  className = '',
  onUpgradeClick,
}: PlanLockCardProps) {
  const navigate = useNavigate();

  if (!locked) {
    return <>{children}</>;
  }

  return (
    <div className={`relative overflow-hidden rounded-[14px] border border-[var(--border-subtle)] ${className}`}>
      {/* Softly blurred real preview so users can recognize what sits underneath */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none blur-[2.5px] opacity-65 transition"
      >
        {children}
      </div>

      {/* Subtle translucent frosted overlay with crisp lock card */}
      <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-surface)]/45 p-4 backdrop-blur-[1px]">
        <div className="max-w-md rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-5 text-center shadow-[0_12px_32px_rgba(16,24,40,0.12)]">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--warning)]/25 bg-[var(--warning-bg)] text-[var(--warning)]">
            <Lock className="h-5 w-5" />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
            {requiredPlanLabel}
          </p>
          <h3 className="mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {description}
          </p>
          <div className="mt-4 flex justify-center">
            <Button
              variant="primary"
              size="sm"
              onClick={onUpgradeClick ?? (() => navigate(ROUTES.BILLING))}
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="ml-1.5 inline h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
