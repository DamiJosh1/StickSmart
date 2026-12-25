import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ROUTES } from '../../routes/routes';
import { SiteFooter } from '../../components/SiteFooter';

const SECTIONS = [
  {
    title: '1. Information We Collect',
    body: 'When you create a Sticksmartix account, we store your name, email address, and business profile details. Inside your shop workspace, we store the inventory, sales, purchases, expenses, customer credit entries, and team memberships you record.',
  },
  {
    title: '2. How Your Data Is Used',
    body: 'We use your data strictly to power your dashboard, compute profit and cash balances, send account or billing alerts you expect, and keep your shop workspace secure. We do not sell your business records to advertisers.',
  },
  {
    title: '3. Public Feedback & Testimonials',
    body: 'Submitting a rating and testimonial is completely optional. Published reviews show only your display name, optional role, optional business name, star rating, and comment. Your email address and internal shop numbers are never stored in public review records.',
  },
  {
    title: '4. Payments & Paystack Security',
    body: 'Subscription payments are handled directly by Paystack. Sticksmartix does not store your full card number, CVV, or bank PIN on our servers.',
  },
  {
    title: '5. Tenant Privacy & Access Control',
    body: 'Every business workspace is isolated by access rules so only verified members of your shop (or authorized platform support administrators when troubleshooting) can access your business records.',
  },
  {
    title: '6. Managing or Deleting Your Information',
    body: 'You can edit or remove your public testimonial directly from your dashboard at any time. For workspace exports or account privacy questions, contact sticksmartix@gmail.com.',
  },
];

export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#17212F]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-6">
          <Link to={ROUTES.HOME} className="inline-flex items-center gap-2 text-[14px] font-medium text-slate-700 hover:text-[#147D73]">
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>
          <div className="flex items-center gap-3">
            <Link to={ROUTES.LOGIN} className="text-[14px] font-medium text-slate-600 hover:text-[#0F172A]">
              Sign in
            </Link>
            <Link
              to={ROUTES.REGISTER}
              className="rounded-[10px] bg-[#147D73] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#10665E]"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-6 sm:py-16">
        <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#147D73]">
          Legal
        </p>
        <h1
          className="mt-2 text-[32px] font-semibold tracking-tight text-[#0F172A] sm:text-[40px]"
          style={{ fontFamily: 'Outfit, Inter, sans-serif' }}
        >
          Privacy Policy
        </h1>
        <p className="mt-2 text-[14px] text-slate-500">Last updated: December 24, 2026</p>

        <div className="mt-10 space-y-6 rounded-[18px] border border-slate-200 bg-white p-6 sm:p-10">
          {SECTIONS.map((section) => (
            <section key={section.title} className="border-b border-slate-100 pb-6 last:border-b-0 last:pb-0">
              <h2 className="text-[17px] font-semibold text-[#0F172A]">{section.title}</h2>
              <p className="mt-2 text-[14px] leading-[24px] text-slate-600">{section.body}</p>
            </section>
          ))}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
