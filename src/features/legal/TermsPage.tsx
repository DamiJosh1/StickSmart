import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ROUTES } from '../../routes/routes';
import { SiteFooter } from '../../components/SiteFooter';

const SECTIONS = [
  {
    title: '1. About Sticksmartix',
    body: 'Sticksmartix is a cloud-based shop management, sales, inventory, expense, and daily closeout platform built for retail shops, wholesalers, pharmacies, and growing businesses. By creating an account or using the platform, you agree to these Terms and Conditions.',
  },
  {
    title: '2. Your Account & Security',
    body: 'You are responsible for keeping your login credentials private and for all actions taken inside your shop workspace. Team owners decide which staff members can view reports, record sales, manage inventory, or update business settings.',
  },
  {
    title: '3. Ownership of Your Business Data',
    body: 'You retain full ownership of the products, sales, purchases, expenses, customer credit logs, and records you enter into Sticksmartix. We use your records only to operate your workspace, calculate your summaries, and provide features you request.',
  },
  {
    title: '4. Free Trial & Subscription Billing',
    body: 'New business workspaces start with a 7-day free trial with no card required. Paid plans and renewals are processed securely through Paystack. Subscription prices, limits, and active plan terms are always displayed clearly inside your Billing page before payment.',
  },
  {
    title: '5. User Reviews & Testimonials',
    body: 'When you choose to publish a star rating and testimonial inside Sticksmartix, your name, optional role, optional shop name, rating, and written comment may appear publicly on the landing page and inside user dashboards. Your email address and private financial figures are never displayed. You can edit or remove your review at any time.',
  },
  {
    title: '6. Voice Notes & Smart Assistance',
    body: 'Voice note transcription and automated draft suggestions are designed to save time during busy shop hours. You remain responsible for reviewing and confirming quantities, prices, and totals before saving final ledger entries.',
  },
  {
    title: '7. Acceptable Use',
    body: 'You agree not to misuse Sticksmartix, attempt unauthorized access to another shop workspace, post unlawful or abusive testimonials, or interfere with platform availability. We may suspend accounts or hide reviews that violate these rules.',
  },
  {
    title: '8. Updates & Contact',
    body: 'We may update these Terms as Sticksmartix grows. Material changes will be reflected by the updated date on this page. Questions about these Terms can be sent to sticksmartix@gmail.com.',
  },
];

export function TermsPage() {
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
          Terms & Conditions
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
