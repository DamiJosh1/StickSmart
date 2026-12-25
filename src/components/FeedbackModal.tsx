import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Star, Trash2, X } from 'lucide-react';
import {
  deleteMyFeedback,
  getMyFeedback,
  submitMyFeedback,
} from '../services/feedbackService';
import { UserAvatar } from './UserAvatar';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  uid?: string;
  defaultAuthorName?: string;
  defaultAuthorAvatarUrl?: string;
  defaultBusinessName?: string;
  defaultRoleLabel?: string;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Needs work',
  2: 'Fair',
  3: 'Good',
  4: 'Very helpful',
  5: 'Love it',
};

export function FeedbackModal({
  open,
  onClose,
  uid,
  defaultAuthorName = '',
  defaultAuthorAvatarUrl = '',
  defaultBusinessName = '',
  defaultRoleLabel = 'Shop owner',
}: FeedbackModalProps) {
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [businessName, setBusinessName] = useState(defaultBusinessName);
  const [roleLabel, setRoleLabel] = useState(defaultRoleLabel);
  const [comment, setComment] = useState('');
  const [hasExisting, setHasExisting] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !uid) return;
    let active = true;
    setError(null);
    setSavedMessage(null);
    setLoadingExisting(true);

    getMyFeedback(uid)
      .then((existing) => {
        if (!active) return;
        if (existing) {
          setHasExisting(true);
          setRating(existing.rating);
          setAuthorName(existing.authorName);
          setBusinessName(existing.businessName);
          setRoleLabel(existing.roleLabel || defaultRoleLabel);
          setComment(existing.comment);
        } else {
          setHasExisting(false);
          setRating(5);
          setAuthorName(defaultAuthorName);
          setBusinessName(defaultBusinessName);
          setRoleLabel(defaultRoleLabel);
          setComment('');
        }
      })
      .catch(() => {
        if (!active) return;
        setHasExisting(false);
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });

    return () => {
      active = false;
    };
  }, [open, uid, defaultAuthorName, defaultBusinessName, defaultRoleLabel]);

  const activeStars = hoverRating ?? rating;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) {
      setError('Please sign in to submit your review.');
      return;
    }
    setError(null);
    setSavedMessage(null);
    setSubmitting(true);
    try {
      await submitMyFeedback({
        uid,
        authorName,
        authorAvatarUrl: defaultAuthorAvatarUrl,
        businessName,
        roleLabel,
        rating,
        comment,
      });
      setHasExisting(true);
      setSavedMessage('Thank you. Your review is now live across the dashboard and home page.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save your review right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!uid || !hasExisting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteMyFeedback(uid);
      setHasExisting(false);
      setComment('');
      setRating(5);
      setSavedMessage('Your review has been removed.');
    } catch {
      setError('Could not remove your review right now.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-[#0F172A]/60 backdrop-blur-[2px]"
            onClick={onClose}
          />

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-[500px] overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2
                  id="feedback-modal-title"
                  className="text-[18px] font-semibold text-[var(--text-primary)]"
                >
                  {hasExisting ? 'Update your review' : 'Rate Sticksmartix'}
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                  Your story appears live for fellow business owners (email is never shown).
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close feedback modal"
                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingExisting ? (
              <div className="space-y-3 p-6">
                <div className="h-10 w-44 animate-pulse rounded-[8px] bg-[var(--surface-muted)]" />
                <div className="h-24 w-full animate-pulse rounded-[8px] bg-[var(--surface-muted)]" />
                <div className="h-10 w-full animate-pulse rounded-[8px] bg-[var(--surface-muted)]" />
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 p-5">
                <div className="flex items-center gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 p-3">
                  <UserAvatar
                    src={defaultAuthorAvatarUrl}
                    initials={(authorName || defaultAuthorName || 'S')
                      .split(/\s+/)
                      .map((p) => p[0])
                      .join('')
                      .slice(0, 2)}
                    alt={authorName || 'Your profile'}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {authorName || defaultAuthorName || 'Your name'}
                    </p>
                    <p className="truncate text-[12px] text-[var(--text-secondary)]">
                      {[roleLabel, businessName].filter(Boolean).join(', ') || 'Role, Business name'}
                    </p>
                  </div>
                </div>

                <div>
                  <span className="mb-2 block text-[13px] font-medium text-[var(--text-primary)]">
                    How is Sticksmartix helping your shop?
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          onMouseEnter={() => setHoverRating(value)}
                          onMouseLeave={() => setHoverRating(null)}
                          onClick={() => setRating(value)}
                          aria-label={`Rate ${value} out of 5 stars`}
                          className="flex h-10 w-10 items-center justify-center rounded-[8px] transition-transform hover:scale-110 cursor-pointer"
                        >
                          <Star
                            className={
                              value <= activeStars
                                ? 'h-7 w-7 fill-amber-400 text-amber-400'
                                : 'h-7 w-7 text-slate-300'
                            }
                          />
                        </button>
                      ))}
                    </div>
                    <span className="text-[13px] font-medium text-[#147D73]">
                      {RATING_LABELS[activeStars] ?? 'Good'}
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="fb-comment"
                    className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-[var(--text-primary)]"
                  >
                    <span>Your testimonial</span>
                    <span className="text-[11px] font-normal tabular-nums text-[var(--text-tertiary)]">
                      {comment.length}/400
                    </span>
                  </label>
                  <textarea
                    id="fb-comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value.slice(0, 400))}
                    rows={4}
                    required
                    minLength={10}
                    placeholder="Share how Sticksmartix helps you track sales, expenses, profit, or daily stock..."
                    className="w-full resize-none rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[#147D73] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="fb-name"
                      className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                    >
                      Your name
                    </label>
                    <input
                      id="fb-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="e.g. Chinedu Okafor"
                      className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--text-primary)] focus:border-[#147D73] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="fb-role"
                      className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                    >
                      Role
                    </label>
                    <input
                      id="fb-role"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={roleLabel}
                      onChange={(e) => setRoleLabel(e.target.value)}
                      placeholder="e.g. Owner, Manager"
                      className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--text-primary)] focus:border-[#147D73] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="fb-shop"
                    className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Shop or business name
                  </label>
                  <input
                    id="fb-shop"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Okafor Provision Store"
                    className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--text-primary)] focus:border-[#147D73] focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded-[10px] bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
                    {error}
                  </p>
                )}

                {savedMessage && (
                  <div className="flex items-start gap-2 rounded-[10px] bg-emerald-50 px-3 py-2.5 text-[12px] font-medium text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{savedMessage}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {hasExisting ? (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={deleting || submitting}
                      className="inline-flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[12px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {deleting ? 'Removing...' : 'Remove'}
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-[10px] border border-[var(--border)] px-4 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || deleting}
                      className="rounded-[10px] bg-[#147D73] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#10665E] disabled:opacity-60 cursor-pointer"
                    >
                      {submitting
                        ? 'Publishing...'
                        : hasExisting
                          ? 'Save changes'
                          : 'Publish review'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
