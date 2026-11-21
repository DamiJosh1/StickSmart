import React from 'react';
import { BrandWordmark } from '../components/BrandWordmark';

export function AuthLayout({
  heading,
  helperCopy,
  children,
}: {
  heading: string;
  helperCopy: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--app-bg)] px-5 py-10">
      <div className="w-full max-w-[420px] rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="mb-6">
          <BrandWordmark />
          <h1 className="mt-5 text-[24px] leading-[32px] font-semibold text-[var(--text-primary)]">
            {heading}
          </h1>
          <p className="mt-1.5 text-[14px] leading-[20px] text-[var(--text-secondary)]">
            {helperCopy}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}
