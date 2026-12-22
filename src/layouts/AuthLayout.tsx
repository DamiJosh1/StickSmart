import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { SticksmartixMark } from '../components/BrandWordmark';

export interface AuthLayoutProps {
  heading: string;
  helperCopy: string;
  asideHeading?: string;
  asideTagline?: string;
  asideContent?: React.ReactNode;
  children: React.ReactNode;
}

export function AuthLayout({
  heading,
  helperCopy,
  asideHeading = 'Run Every Counter & Shelf With Clarity',
  asideTagline = 'From verified stock counts and 3-tap sales to end-of-day closeout and multi-branch control, built for real retail speed.',
  asideContent,
  children,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen w-full bg-[var(--app-bg)] lg:grid lg:grid-cols-12">
      {/* Left deep-teal split showcase panel (Desktop >= 1024px) */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-[#147D73] via-[#116B62] to-[#0B4B45] px-8 py-9 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:px-12 xl:py-11">
        {/* Subtle contour waves */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 800"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
        >
          {Array.from({ length: 18 }).map((_, idx) => {
            const y = 390 + idx * 24;
            return (
              <path
                key={idx}
                d={`M -40 ${y} Q 180 ${y - 65} 340 ${y - 12} T 660 ${y - 70}`}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1"
              />
            );
          })}
        </svg>

        {/* Brand word top + Hero copy (no duplicate logo icon) */}
        <div className="relative z-10">
          <span
            style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
            className="text-[19px] font-medium tracking-[-0.018em] text-white"
          >
            sticksmartix
          </span>

          <h2
            style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
            className="mt-8 max-w-[380px] text-[30px] leading-[36px] font-semibold tracking-[-0.02em] text-white xl:text-[34px] xl:leading-[40px]"
          >
            {asideHeading}
          </h2>
          <p className="mt-3 max-w-[390px] text-[14px] leading-[21px] text-white/80">
            {asideTagline}
          </p>
        </div>

        {/* Clean operational overview card (zero fake revenue or stock figures) */}
        <div className="relative z-10 my-6">
          <div className="relative mx-auto max-w-[420px] -rotate-2 rounded-[14px] border border-white/25 bg-[var(--surface)] p-4 text-[var(--text-primary)] shadow-[0_24px_48px_-12px_rgba(11,75,69,0.48)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
              <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                Daily Operations
              </span>
              <span className="rounded-[6px] bg-[var(--accent-pale)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                Multi-Branch
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Sales Ledger</p>
                <p className="mt-0.5 text-[12px] font-semibold text-[var(--text-primary)]">
                  Live
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Physical Stock</p>
                <p className="mt-0.5 text-[12px] font-semibold text-[var(--accent)]">
                  Verified
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Closeout</p>
                <p className="mt-0.5 text-[12px] font-semibold text-[var(--success)]">
                  Daily Audit
                </p>
              </div>
            </div>

            <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">
                  Counter Sales &amp; Stock Control
                </span>
                <span>Real-time</span>
              </div>
              <svg viewBox="0 0 280 64" className="mt-2 h-14 w-full" aria-hidden="true">
                <defs>
                  <linearGradient id="authMiniArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#147D73" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#147D73" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M 8 52 L 50 42 L 94 46 L 138 26 L 182 32 L 226 16 L 272 10 L 272 60 L 8 60 Z"
                  fill="url(#authMiniArea)"
                />
                <path
                  d="M 8 52 L 50 42 L 94 46 L 138 26 L 182 32 L 226 16 L 272 10"
                  fill="none"
                  stroke="#147D73"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {[52, 42, 46, 26, 32, 16, 10].map((y, idx) => (
                  <circle
                    key={idx}
                    cx={8 + idx * 44}
                    cy={y}
                    r="3.2"
                    fill="#FFFFFF"
                    stroke="#147D73"
                    strokeWidth="2"
                  />
                ))}
              </svg>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 rounded-[8px] bg-[#17212F] px-3 py-2 text-white">
              <div className="flex items-center gap-2 text-[11px]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#5BD4C8]" aria-hidden="true" />
                <span>7-day free trial · No card required</span>
              </div>
              <span className="text-[10px] font-semibold text-[#5BD4C8]">NGN &amp; USD</span>
            </div>
          </div>

          {asideContent && <div className="mt-5 text-white/90">{asideContent}</div>}
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center justify-between gap-4 border-t border-white/15 pt-4 text-[12px] text-white/75">
          <span>© 2026 Sticksmartix · All Rights Reserved</span>
        </div>
      </aside>

      {/* Right architectural grid canvas with centered floating auth card */}
      <main
        className="relative flex min-h-screen flex-col items-center justify-between px-4 py-6 sm:px-6 sm:py-10 lg:col-span-7"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(20, 125, 115, 0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(20, 125, 115, 0.055) 1px, transparent 1px)',
          backgroundSize: '96px 96px',
        }}
      >
        {/* Mobile/tablet word header (< 1024px) — no duplicate emblem icon */}
        <div className="flex w-full max-w-[460px] items-center justify-between gap-3 pb-4 lg:hidden">
          <span
            style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
            className="text-[19px] font-medium tracking-[-0.018em] text-[var(--text-primary)]"
          >
            sticksmartix
          </span>
        </div>

        {/* Center floating card — strictly ONE logo emblem here */}
        <div className="my-auto w-full max-w-[460px]">
          <div className="relative rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-elevated)] sm:p-8">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 left-3.5 h-2 w-2 rounded-full bg-[var(--border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 right-3.5 h-2 w-2 rounded-full bg-[var(--border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3.5 left-3.5 h-2 w-2 rounded-full bg-[var(--border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3.5 right-3.5 h-2 w-2 rounded-full bg-[var(--border)]"
            />

            <div className="mb-6 flex flex-col items-center text-center">
              <SticksmartixMark size="lg" tile />
              <h1
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
                className="mt-4 text-[24px] leading-[30px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
              >
                {heading}
              </h1>
              <p className="mt-1.5 max-w-[340px] text-[13px] leading-[19px] text-[var(--text-secondary)]">
                {helperCopy}
              </p>
            </div>

            {children}
          </div>
        </div>

        {/* Bottom mobile/desktop compact footer */}
        <div className="mt-6 flex w-full max-w-[460px] flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-tertiary)]">
          <span>Isolated multi-store merchant security</span>
          <span>NGN &amp; USD billing supported</span>
        </div>
      </main>
    </div>
  );
}
