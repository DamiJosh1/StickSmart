import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { MessageSquareQuote, Quote, Star } from 'lucide-react';
import {
  computeAverageRating,
  subscribePublishedFeedback,
  type PublicFeedbackEntry,
} from '../services/feedbackService';
import { UserAvatar } from './UserAvatar';

interface TestimonialsMarqueeProps {
  compact?: boolean;
  tone?: 'light' | 'dark';
  onLeaveFeedback?: () => void;
  ctaLabel?: string;
  title?: string;
  subtitle?: string;
  canPreviewDesign?: boolean;
  hideWhenEmpty?: boolean;
  sectionId?: string;
  sectionClassName?: string;
}

const ADMIN_LAYOUT_PREVIEW_CARDS: PublicFeedbackEntry[] = [
  {
    id: 'preview-1',
    uid: 'preview-1',
    authorName: 'Sample Layout 1',
    authorAvatarUrl: '',
    businessName: 'Provision Store (Preview)',
    roleLabel: 'Owner',
    rating: 5,
    comment:
      'Before I started using Sticksmartix, fuel and transport expenses scattered my daily profit. Now everything adds up clearly before I lock the shop.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
  {
    id: 'preview-2',
    uid: 'preview-2',
    authorName: 'Sample Layout 2',
    authorAvatarUrl: '',
    businessName: 'Wholesale Mart (Preview)',
    roleLabel: 'Owner',
    rating: 5,
    comment:
      'Omo, before I no even know where my profit dey enter. Now once I record wetin I sell and expenses, Sticksmartix sharp sharp show my real balance.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
  {
    id: 'preview-3',
    uid: 'preview-3',
    authorName: 'Sample Layout 3',
    authorAvatarUrl: '',
    businessName: 'Retail Store (Preview)',
    roleLabel: 'Manager',
    rating: 5,
    comment:
      'O dara gan! Everyday sales and stock ti wa clear now. Anytime customer buy goods on credit, I just log am so I no go forget who still dey owe shop.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
  {
    id: 'preview-4',
    uid: 'preview-4',
    authorName: 'Sample Layout 4',
    authorAvatarUrl: '',
    businessName: 'Mini Supermarket (Preview)',
    roleLabel: 'Owner',
    rating: 4,
    comment:
      'The voice notes tab saves real time during busy hours. Even when customers pack the counter, I speak what I sold and confirm it in seconds.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
  {
    id: 'preview-5',
    uid: 'preview-5',
    authorName: 'Sample Layout 5',
    authorAvatarUrl: '',
    businessName: 'Boutique & Wear (Preview)',
    roleLabel: 'Owner',
    rating: 5,
    comment:
      'Ko si confusion mo! Daily closeout used to take long, now with the clean bar and donut charts I see money in and money out at a glance.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
  {
    id: 'preview-6',
    uid: 'preview-6',
    authorName: 'Sample Layout 6',
    authorAvatarUrl: '',
    businessName: 'Pharmacy Store (Preview)',
    roleLabel: 'Store Lead',
    rating: 5,
    comment:
      'Easy to use on phone and laptop. No complicated accounting grammar, just clear stock count, sales summary, and real profit every evening.',
    status: 'published',
    createdAtMs: 0,
    updatedAtMs: 0,
  },
];

function StarRow({ rating, tone }: { rating: number; tone: 'light' | 'dark' }) {
  return (
    <div className="flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={
            star <= rating
              ? 'h-3.5 w-3.5 fill-amber-400 text-amber-400'
              : tone === 'dark'
              ? 'h-3.5 w-3.5 text-slate-700'
              : 'h-3.5 w-3.5 text-slate-200'
          }
        />
      ))}
    </div>
  );
}

function TestimonialCard({
  entry,
  tone,
  compact,
}: {
  entry: PublicFeedbackEntry;
  tone: 'light' | 'dark';
  compact?: boolean;
}) {
  const initials =
    entry.authorName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'S';

  const cardSurface =
    tone === 'dark'
      ? 'border-white/10 bg-[#111827]/90 text-slate-100 hover:border-[#2DD4BF]/40'
      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[#147D73]/40';

  const metaClass = tone === 'dark' ? 'text-slate-400' : 'text-[var(--text-secondary)]';
  const quoteClass = tone === 'dark' ? 'text-slate-100/95' : 'text-[var(--text-primary)]';
  const dividerClass = tone === 'dark' ? 'border-white/10' : 'border-[var(--border)]';
  const quoteIconClass = tone === 'dark' ? 'text-[#2DD4BF]/45' : 'text-[#147D73]/30';
  const ringClass = tone === 'dark' ? 'ring-1 ring-white/15' : 'ring-1 ring-slate-200';

  return (
    <article
      className={`group flex h-full shrink-0 flex-col justify-between rounded-[16px] border p-6 transition-all duration-200 hover:-translate-y-0.5 ${
        compact ? 'w-[300px] sm:w-[330px]' : 'w-[320px] sm:w-[380px]'
      } ${cardSurface}`}
    >
      <div>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <StarRow rating={entry.rating} tone={tone} />
            <span className={`text-[12px] font-medium tabular-nums ${metaClass}`}>
              {entry.rating}.0
            </span>
          </div>
          <Quote className={`h-5 w-5 shrink-0 ${quoteIconClass}`} aria-hidden="true" />
        </div>

        <p
          className={`${
            compact ? 'line-clamp-4 text-[14px] leading-[22px]' : 'line-clamp-5 text-[15px] leading-[25px]'
          } ${quoteClass}`}
        >
          {entry.comment}
        </p>
      </div>

      <div className={`mt-6 flex items-center gap-3.5 border-t pt-4 ${dividerClass}`}>
        <div className={`shrink-0 rounded-full p-0.5 ${ringClass}`}>
          <UserAvatar
            src={entry.authorAvatarUrl}
            initials={initials}
            alt={entry.authorName}
            size="md"
          />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold leading-snug">{entry.authorName}</p>
          {(entry.businessName || entry.roleLabel) && (
            <p className={`mt-0.5 truncate text-[12px] leading-snug ${metaClass}`}>
              {[entry.roleLabel, entry.businessName].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

export function TestimonialsMarquee({
  compact = false,
  tone = 'light',
  onLeaveFeedback,
  ctaLabel = 'Rate & share feedback',
  title = 'What business owners are saying',
  subtitle = 'Real ratings and stories shared by Sticksmartix users.',
  canPreviewDesign = false,
  hideWhenEmpty = false,
  sectionId,
  sectionClassName,
}: TestimonialsMarqueeProps) {
  const [entries, setEntries] = useState<PublicFeedbackEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewDesign, setPreviewDesign] = useState(canPreviewDesign);

  useEffect(() => {
    if (canPreviewDesign && entries.length === 0) {
      setPreviewDesign(true);
    }
  }, [canPreviewDesign, entries.length]);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribePublishedFeedback(
      (items) => {
        setEntries(items);
        if (items.length > 0) {
          setPreviewDesign(false);
        }
        setLoadError(null);
        setLoading(false);
      },
      () => {
        setLoadError('Reviews could not be loaded right now.');
        setLoading(false);
      },
      30
    );
    return () => unsub();
  }, []);

  const activeEntries = canPreviewDesign && previewDesign ? ADMIN_LAYOUT_PREVIEW_CARDS : entries;
  const stats = computeAverageRating(entries);
  const useMarquee = activeEntries.length >= 2;
  const secondLaneEntries =
    !compact && activeEntries.length >= 4
      ? [
          ...activeEntries.slice(Math.ceil(activeEntries.length / 2)),
          ...activeEntries.slice(0, Math.ceil(activeEntries.length / 2)),
        ]
      : [];

  const titleColor = tone === 'dark' ? 'text-white' : 'text-[var(--text-primary)]';
  const subColor = tone === 'dark' ? 'text-slate-300' : 'text-[var(--text-secondary)]';
  const emptyBg =
    tone === 'dark'
      ? 'border-white/10 bg-white/[0.03] text-slate-300'
      : 'border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--text-secondary)]';
  const previewBtnClass =
    tone === 'dark'
      ? 'border-white/15 bg-white/[0.06] text-white hover:bg-white/12'
      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]';

  if (hideWhenEmpty && !loading && !loadError && activeEntries.length === 0) {
    return null;
  }

  const content = (
    <div className="w-full overflow-hidden">
      <div
        className={`flex flex-wrap items-end justify-between gap-4 ${compact ? 'mb-4' : 'mb-10'}`}
      >
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2
              className={`font-semibold tracking-[-0.02em] ${
                compact
                  ? 'text-[16px] leading-[24px]'
                  : 'text-[28px] leading-[34px] sm:text-[38px] sm:leading-[44px]'
              } ${titleColor}`}
              style={compact ? undefined : { fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
            >
              {title}
            </h2>
            {stats.count > 0 && (
              <span
                className={`inline-flex items-center gap-1.5 text-[13px] font-medium tabular-nums ${subColor}`}
              >
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {stats.average.toFixed(1)} · {stats.count}{' '}
                {stats.count === 1 ? 'review' : 'reviews'}
              </span>
            )}
          </div>
          <p className={`mt-2 ${compact ? 'text-[12px]' : 'text-[15px] leading-[24px]'} ${subColor}`}>
            {subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canPreviewDesign && (
            <button
              type="button"
              onClick={() => setPreviewDesign((prev) => !prev)}
              className={`inline-flex shrink-0 items-center rounded-[10px] border px-4 py-2 text-[12px] font-medium transition-colors cursor-pointer ${previewBtnClass}`}
            >
              {previewDesign ? 'Exit layout preview' : 'Preview 6-card layout'}
            </button>
          )}
          {onLeaveFeedback && (
            <button
              type="button"
              onClick={onLeaveFeedback}
              className="inline-flex shrink-0 items-center gap-2 rounded-[10px] bg-[#147D73] px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#10665E] cursor-pointer"
            >
              <Star className="h-3.5 w-3.5 fill-white" />
              {ctaLabel}
            </button>
          )}
        </div>
      </div>

      {canPreviewDesign && previewDesign && (
        <div
          className={`mb-6 rounded-[10px] border px-4 py-3 text-[12px] font-medium ${
            tone === 'dark'
              ? 'border-amber-400/40 bg-amber-500/10 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          Admin-only layout preview (not saved to Firestore and not visible to visitors). Real customer reviews appear here automatically once submitted.
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].slice(0, compact ? 2 : 3).map((idx) => (
            <div
              key={idx}
              className={`h-[188px] animate-pulse rounded-[16px] border ${
                tone === 'dark'
                  ? 'border-white/10 bg-white/[0.04]'
                  : 'border-[var(--border)] bg-[var(--surface-muted)]'
              }`}
            />
          ))}
        </div>
      ) : loadError ? (
        <div className={`rounded-[16px] border px-6 py-7 text-[14px] ${emptyBg}`}>
          {loadError}
        </div>
      ) : activeEntries.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.35 }}
          className={`flex flex-col items-start justify-between gap-5 rounded-[16px] border px-6 py-8 sm:flex-row sm:items-center ${emptyBg}`}
        >
          <div className="flex items-start gap-4">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] ${
                tone === 'dark' ? 'bg-[#147D73]/25 text-[#2DD4BF]' : 'bg-[#147D73]/12 text-[#147D73]'
              }`}
            >
              <MessageSquareQuote className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-[15px] font-semibold ${titleColor}`}>Submit a review</p>
              <p className={`mt-1 text-[14px] ${subColor}`}>
                Tell us how the service has been for you.
              </p>
            </div>
          </div>
          {onLeaveFeedback && (
            <button
              type="button"
              onClick={onLeaveFeedback}
              className="inline-flex shrink-0 items-center gap-2 rounded-[10px] bg-[#147D73] px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#10665E] cursor-pointer"
            >
              Submit a review
            </button>
          )}
        </motion.div>
      ) : !useMarquee ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {activeEntries.map((entry) => (
            <motion.div
              key={entry.id}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.35 }}
            >
              <TestimonialCard entry={entry} tone={tone} compact={compact} />
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          <div
            className="marquee-viewport relative overflow-hidden"
            style={{
              maskImage: 'linear-gradient(to right, transparent, black 6%, black 94%, transparent)',
              WebkitMaskImage:
                'linear-gradient(to right, transparent, black 6%, black 94%, transparent)',
            }}
          >
            <div
              className="marquee-track animate-marquee-left flex w-max gap-5 py-1"
              style={{
                animationDuration: `${Math.max(26, activeEntries.length * 9)}s`,
              }}
            >
              {[...activeEntries, ...activeEntries].map((entry, idx) => (
                <TestimonialCard
                  key={`${entry.id}-${idx}`}
                  entry={entry}
                  tone={tone}
                  compact={compact}
                />
              ))}
            </div>
          </div>

          {secondLaneEntries.length > 0 && (
            <div
              className="marquee-viewport relative overflow-hidden"
              style={{
                maskImage:
                  'linear-gradient(to right, transparent, black 6%, black 94%, transparent)',
                WebkitMaskImage:
                  'linear-gradient(to right, transparent, black 6%, black 94%, transparent)',
              }}
            >
              <div
                className="marquee-track animate-marquee-right flex w-max gap-5 py-1"
                style={{
                  animationDuration: `${Math.max(30, secondLaneEntries.length * 10)}s`,
                }}
              >
                {[...secondLaneEntries, ...secondLaneEntries].map((entry, idx) => (
                  <TestimonialCard
                    key={`lane2-${entry.id}-${idx}`}
                    entry={entry}
                    tone={tone}
                    compact={compact}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (sectionClassName) {
    return (
      <section id={sectionId} className={sectionClassName}>
        <div className="mx-auto max-w-6xl px-5 sm:px-6">{content}</div>
      </section>
    );
  }

  return content;
}
