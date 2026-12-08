import React from 'react';
import { Link } from 'react-router-dom';
import { BrandWordmark } from '../components/BrandWordmark';
import { ROUTES } from '../routes/routes';

export interface AuthLayoutProps {
  heading: string;
  helperCopy: string;
  asideContent?: React.ReactNode;
  children: React.ReactNode;
}

export function AuthLayout({ heading, helperCopy, asideContent, children }: AuthLayoutProps) {
  const hasAside = Boolean(asideContent);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--app-bg)] px-4 py-8 sm:px-6 sm:py-12">
      <div
        className={`w-full overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)] ${
          hasAside ? 'max-w-[920px] grid grid-cols-1 lg:grid-cols-12' : 'max-w-[440px]'
        }`}
      >
        <div
          className={`flex flex-col justify-between p-6 sm:p-9 lg:p-10 ${
            hasAside ? 'lg:col-span-7' : ''
          }`}
        >
          <div>
            <div className="mb-7">
              <BrandWordmark size="lg" />
            </div>

            <div className="mb-6">
              <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {heading}
              </h1>
              <p className="mt-1.5 text-[14px] leading-[21px] text-[var(--text-secondary)]">
                {helperCopy}
              </p>
            </div>

            {children}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4 text-[12px] leading-[18px] text-[var(--text-tertiary)]">
            <span>Sticksmartix Merchant Operations • Inventory truth, counter sales &amp; audit trail</span>
            <Link to={ROUTES.GUIDES} className="font-medium text-[var(--accent)] hover:underline">
              Video guides &amp; brand kit
            </Link>
          </div>
        </div>

        {hasAside && (
          <aside className="hidden border-l border-[var(--border)] bg-[var(--surface-muted)] p-8 lg:col-span-5 lg:flex lg:flex-col lg:justify-between">
            {asideContent}
          </aside>
        )}
      </div>
    </div>
  );
}
