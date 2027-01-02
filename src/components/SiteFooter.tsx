import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight, Mail, ShieldCheck } from 'lucide-react';
import { BrandWordmark } from './BrandWordmark';
import { PWAInstallButton } from './PWAInstallButton';
import { ROUTES } from '../routes/routes';

interface SiteFooterProps {
  onSectionNavigate?: (sectionId: string) => void;
}

export function SiteFooter({ onSectionNavigate }: SiteFooterProps) {
  const year = new Date().getFullYear();

  const handleAnchor = (sectionId: string) => {
    if (onSectionNavigate) {
      onSectionNavigate(sectionId);
      return;
    }
    window.location.assign(`${ROUTES.HOME}#${sectionId}`);
  };

  return (
    <footer className="border-t border-slate-200 bg-white text-slate-600">
      {/* Bright uncovered video showcase band inside pure-white footer — zero black shadow overlay, zero controls */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 px-5 py-14 sm:px-6 lg:grid-cols-12 lg:py-16">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <p className="text-[13px] font-semibold text-[#147D73]">
              Ready in under 2 minutes
            </p>
            <h2
              className="mt-2 text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[#0F172A] sm:text-[36px] sm:leading-[42px]"
              style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
            >
              Close every day knowing your exact profit.
            </h2>
            <p className="mt-3 max-w-lg text-[15px] leading-[24px] text-slate-600">
              Start your 7-day free trial with no card required. Record sales by tap or voice note, keep expenses separate, and protect your stock.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to={ROUTES.REGISTER}
                className="inline-flex items-center gap-2 rounded-[10px] bg-[#147D73] px-6 py-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#10665E]"
              >
                Get started free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to={ROUTES.LOGIN}
                className="inline-flex items-center rounded-[10px] border border-slate-300 bg-white px-6 py-3.5 text-[14px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
              >
                Open dashboard
              </Link>
              <PWAInstallButton variant="header" label="Install app" className="py-3.5 px-5 text-[14px]" />
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <div className="overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-md shadow-slate-900/6">
              <div className="aspect-[16/9] w-full overflow-hidden bg-slate-100">
                <video
                  src="/videos/sticksmartix-ad-15s.mp4"
                  autoPlay
                  muted
                  loop
                  playsInline
                  aria-label="Sticksmartix overview animation"
                  className="pointer-events-none block h-full w-full object-cover"
                />
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Crisp light footer grid */}
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Link to={ROUTES.HOME} className="inline-flex items-center">
              <BrandWordmark size="md" variant="light" fixedInk />
            </Link>
            <p className="mt-4 max-w-sm text-[14px] leading-[22px] text-slate-600">
              Built for everyday shops, wholesalers, pharmacies, and growing businesses across Nigeria. Track stock, sales, expenses, voice notes, and real profit from one calm workspace.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 text-[13px] text-slate-700">
              <a
                href="mailto:sticksmartix@gmail.com"
                className="inline-flex w-fit items-center gap-2 transition-colors hover:text-[#147D73]"
              >
                <Mail className="h-4 w-4 text-[#147D73]" />
                sticksmartix@gmail.com
              </a>
              <span className="inline-flex items-center gap-2 text-slate-500">
                <ShieldCheck className="h-4 w-4 text-[#147D73]" />
                Business records remain private to each shop account.
              </span>
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-[13px] font-semibold text-[#0F172A]">Explore</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('features')}
                  className="text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer"
                >
                  Features
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('how-it-works')}
                  className="text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer"
                >
                  How it works
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('testimonials')}
                  className="text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer"
                >
                  Reviews
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('pricing')}
                  className="text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer"
                >
                  Pricing
                </button>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-[13px] font-semibold text-[#0F172A]">Account</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <Link to={ROUTES.REGISTER} className="text-slate-600 transition-colors hover:text-[#147D73]">
                  Create account
                </Link>
              </li>
              <li>
                <Link to={ROUTES.LOGIN} className="text-slate-600 transition-colors hover:text-[#147D73]">
                  Sign in
                </Link>
              </li>
              <li>
                <Link
                  to={ROUTES.FORGOT_PASSWORD}
                  className="text-slate-600 transition-colors hover:text-[#147D73]"
                >
                  Reset password
                </Link>
              </li>
              <li>
                <PWAInstallButton variant="footer-link" label="Install as app" />
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-[13px] font-semibold text-[#0F172A]">Legal & Support</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <Link to={ROUTES.TERMS} className="text-slate-600 transition-colors hover:text-[#147D73]">
                  Terms & Conditions
                </Link>
              </li>
              <li>
                <Link to={ROUTES.PRIVACY} className="text-slate-600 transition-colors hover:text-[#147D73]">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <a
                  href="mailto:sticksmartix@gmail.com"
                  className="text-slate-600 transition-colors hover:text-[#147D73]"
                >
                  Contact support
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 h-px w-full bg-slate-200" />

        <div className="mt-6 flex flex-col items-start justify-between gap-3 text-[13px] text-slate-500 sm:flex-row sm:items-center">
          <p>© {year} Sticksmartix. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <Link to={ROUTES.TERMS} className="transition-colors hover:text-[#147D73]">
              Terms
            </Link>
            <Link to={ROUTES.PRIVACY} className="transition-colors hover:text-[#147D73]">
              Privacy
            </Link>
            <Link to={ROUTES.LOGIN} className="transition-colors hover:text-[#147D73]">
              Dashboard Login
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
