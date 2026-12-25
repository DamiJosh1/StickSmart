import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight, Mail, ShieldCheck } from 'lucide-react';
import { BrandWordmark } from './BrandWordmark';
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
    <footer className="relative overflow-hidden bg-[#0B1120] text-slate-300">
      {/* Clean ambient motion banner with zero overlay controls */}
      <div className="relative border-b border-white/10">
        <video
          src="/videos/sticksmartix-ad-15s.mp4"
          autoPlay
          muted
          loop
          playsInline
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B1120] via-[#0B1120]/88 to-[#115E59]/75" />

        <div className="relative mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-5 py-16 sm:px-6 lg:flex-row lg:items-center lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-xl"
          >
            <h2
              className="text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-white sm:text-[38px] sm:leading-[44px]"
              style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
            >
              Close every day knowing your exact profit.
            </h2>
            <p className="mt-3 text-[15px] leading-[24px] text-slate-300">
              Start your 7-day free trial with no card required. Record sales by tap or voice note, keep expenses separate, and protect your stock.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-wrap items-center gap-3"
          >
            <Link
              to={ROUTES.REGISTER}
              className="inline-flex items-center gap-2 rounded-[10px] bg-[#147D73] px-6 py-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#0D9488]"
            >
              Get started free
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={ROUTES.LOGIN}
              className="inline-flex items-center rounded-[10px] border border-white/20 bg-white/[0.04] px-6 py-3.5 text-[14px] font-medium text-white transition-colors hover:bg-white/10"
            >
              Open dashboard
            </Link>
          </motion.div>
        </div>
      </div>

      {/* Main footer grid */}
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Link to={ROUTES.HOME} className="inline-flex items-center">
              <BrandWordmark size="md" variant="dark" fixedInk />
            </Link>
            <p className="mt-4 max-w-sm text-[14px] leading-[22px] text-slate-400">
              Built for everyday shops, wholesalers, pharmacies, and growing businesses across Nigeria. Track stock, sales, expenses, voice notes, and real profit from one calm workspace.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 text-[13px] text-slate-300">
              <a
                href="mailto:sticksmartix@gmail.com"
                className="inline-flex w-fit items-center gap-2 transition-colors hover:text-[#2DD4BF]"
              >
                <Mail className="h-4 w-4 text-[#2DD4BF]" />
                sticksmartix@gmail.com
              </a>
              <span className="inline-flex items-center gap-2 text-slate-400">
                <ShieldCheck className="h-4 w-4 text-[#2DD4BF]" />
                Business records remain private to each shop account.
              </span>
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-[13px] font-semibold text-white">Explore</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('features')}
                  className="text-slate-400 transition-colors hover:text-white cursor-pointer"
                >
                  Features
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('how-it-works')}
                  className="text-slate-400 transition-colors hover:text-white cursor-pointer"
                >
                  How it works
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('testimonials')}
                  className="text-slate-400 transition-colors hover:text-white cursor-pointer"
                >
                  Reviews
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleAnchor('pricing')}
                  className="text-slate-400 transition-colors hover:text-white cursor-pointer"
                >
                  Pricing
                </button>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-[13px] font-semibold text-white">Account</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <Link to={ROUTES.REGISTER} className="text-slate-400 transition-colors hover:text-white">
                  Create account
                </Link>
              </li>
              <li>
                <Link to={ROUTES.LOGIN} className="text-slate-400 transition-colors hover:text-white">
                  Sign in
                </Link>
              </li>
              <li>
                <Link
                  to={ROUTES.FORGOT_PASSWORD}
                  className="text-slate-400 transition-colors hover:text-white"
                >
                  Reset password
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-[13px] font-semibold text-white">Legal & Support</h3>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              <li>
                <Link to={ROUTES.TERMS} className="text-slate-400 transition-colors hover:text-white">
                  Terms & Conditions
                </Link>
              </li>
              <li>
                <Link to={ROUTES.PRIVACY} className="text-slate-400 transition-colors hover:text-white">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <a
                  href="mailto:sticksmartix@gmail.com"
                  className="text-slate-400 transition-colors hover:text-white"
                >
                  Contact support
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 h-px w-full bg-white/10" />

        <div className="mt-6 flex flex-col items-start justify-between gap-3 text-[13px] text-slate-400 sm:flex-row sm:items-center">
          <p>© {year} Sticksmartix. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <Link to={ROUTES.TERMS} className="transition-colors hover:text-white">
              Terms
            </Link>
            <Link to={ROUTES.PRIVACY} className="transition-colors hover:text-white">
              Privacy
            </Link>
            <Link to={ROUTES.LOGIN} className="transition-colors hover:text-white">
              Dashboard Login
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
