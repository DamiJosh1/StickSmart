import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Check,
  Mic,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandWordmark } from '../../components/BrandWordmark';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { SiteFooter } from '../../components/SiteFooter';
import { TestimonialsMarquee } from '../../components/TestimonialsMarquee';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import heroArtworkImg from '../../assets/images/poster_ig_rocket_laptop_1798110923447.jpg';
import shopCounterImg from '../../assets/images/sticksmartix_shop_counter_1798196032504.jpg';
import billboardImg from '../../assets/images/sticksmartix_billboard_banner_1798196032608.jpg';

const NAV_ITEMS = [
  { id: 'features', number: '01', label: 'Features' },
  { id: 'testimonials', number: '02', label: 'Reviews' },
  { id: 'how-it-works', number: '03', label: 'How it works' },
  { id: 'pricing', number: '04', label: 'Pricing' },
] as const;

const WORKFLOW_STEPS = [
  {
    number: '01',
    title: 'Add your shop goods once',
    description:
      'Set buying cost, selling price, and opening count in minutes. Every branch shares a clean, searchable catalogue.',
  },
  {
    number: '02',
    title: 'Log sales by tap or voice note',
    description:
      'Use the dedicated Voice Notes tab in English, Nigerian Pidgin, or Yoruba, or tap items quickly during market rush hour.',
  },
  {
    number: '03',
    title: 'Read real profit before you lock up',
    description:
      'Goods cost, daily expenses, and stock losses deduct automatically so your closing cash balance matches reality.',
  },
];

const DAILY_BAR_SERIES = [
  { day: 'Mon', inPct: 68, outPct: 34 },
  { day: 'Tue', inPct: 82, outPct: 40 },
  { day: 'Wed', inPct: 58, outPct: 28 },
  { day: 'Thu', inPct: 92, outPct: 46 },
  { day: 'Fri', inPct: 100, outPct: 52 },
  { day: 'Sat', inPct: 86, outPct: 38 },
];

function AnimatedHamburger({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={open ? 'Close menu' : 'Open menu'}
      aria-expanded={open}
      className="relative flex h-11 w-11 items-center justify-center rounded-[12px] border border-slate-200 bg-white text-[#1B303B] transition-colors hover:border-slate-300 hover:bg-slate-50 md:hidden cursor-pointer"
    >
      <div className="flex w-5 flex-col items-end gap-[5px]">
        <motion.span
          animate={open ? { rotate: 45, y: 6.5, width: 20 } : { rotate: 0, y: 0, width: 20 }}
          transition={{ type: 'spring', stiffness: 420, damping: 28 }}
          className="block h-[2px] rounded-full bg-[#1B303B]"
        />
        <motion.span
          animate={open ? { opacity: 0, x: 8 } : { opacity: 1, x: 0, width: 13 }}
          transition={{ duration: 0.18 }}
          className="block h-[2px] rounded-full bg-[#147D73]"
        />
        <motion.span
          animate={open ? { rotate: -45, y: -6.5, width: 20 } : { rotate: 0, y: 0, width: 17 }}
          transition={{ type: 'spring', stiffness: 420, damping: 28 }}
          className="block h-[2px] rounded-full bg-[#1B303B]"
        />
      </div>
    </button>
  );
}

export function LandingPage() {
  const { user, isPlatformAdmin } = useAppStore();
  const canPreviewDesign = Boolean(user && user.emailVerified && isPlatformAdmin);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const heroRef = useRef<HTMLElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const stageY = useTransform(scrollYProgress, [0, 1], [0, 32]);

  useEffect(() => {
    const onScroll = () => setHeaderScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#0F172A]">
      {/* Pure white sticky header with crisp dark BrandWordmark */}
      <header
        className={`sticky top-0 z-40 transition-all duration-200 ${
          headerScrolled
            ? 'border-b border-slate-200/90 bg-white/95 shadow-sm backdrop-blur-md'
            : 'border-b border-slate-100 bg-white'
        }`}
      >
        <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-5 sm:px-6">
          <Link to={ROUTES.HOME} className="inline-flex shrink-0 items-center whitespace-nowrap">
            <BrandWordmark size="md" variant="light" fixedInk />
          </Link>

          <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="group relative shrink-0 whitespace-nowrap py-1 text-[14px] font-medium text-slate-600 transition-colors hover:text-[#147D73] cursor-pointer"
              >
                {item.label}
                <span className="absolute inset-x-0 -bottom-0.5 h-[1.5px] origin-left scale-x-0 bg-[#147D73] transition-transform duration-200 group-hover:scale-x-100" />
              </button>
            ))}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <PWAInstallButton variant="header" />
            {user ? (
              <Link
                to={canPreviewDesign ? ROUTES.ADMIN : ROUTES.DASHBOARD}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] bg-[#147D73] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#10665E]"
              >
                {canPreviewDesign ? 'Open admin panel' : 'Open dashboard'}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to={ROUTES.LOGIN}
                  className="shrink-0 whitespace-nowrap px-3.5 py-2 text-[14px] font-medium text-slate-700 transition-colors hover:text-[#147D73]"
                >
                  Sign in
                </Link>
                <Link
                  to={ROUTES.REGISTER}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] bg-[#147D73] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#10665E]"
                >
                  Get started
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>

          <AnimatedHamburger
            open={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          />
        </div>
      </header>

      {/* Clean white right-side slide-in drawer for mobile (no black background) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
            <motion.button
              type="button"
              aria-label="Close navigation menu"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              onClick={() => setMobileMenuOpen(false)}
              className="absolute inset-0 bg-[#1B303B]/30 backdrop-blur-xs cursor-pointer"
            />

            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
              className="absolute bottom-0 right-0 top-0 flex w-[84%] max-w-[340px] flex-col justify-between border-t-4 border-[#147D73] bg-white p-6 text-[#0F172A] shadow-2xl"
            >
              <div>
                <div className="flex items-center justify-between border-b border-slate-200 pb-5">
                  <BrandWordmark size="md" variant="light" fixedInk />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close menu"
                    className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-slate-200 bg-slate-50 text-[#0F172A] transition-colors hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <nav className="mt-6 space-y-1" aria-label="Mobile navigation">
                  {NAV_ITEMS.map((item, idx) => (
                    <motion.button
                      key={item.id}
                      type="button"
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{
                        delay: 0.05 + idx * 0.05,
                        duration: 0.28,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      onClick={() => scrollToSection(item.id)}
                      className="flex w-full items-baseline justify-between border-b border-slate-100 py-4 text-left text-[#0F172A] transition-colors hover:text-[#147D73] cursor-pointer"
                    >
                      <span
                        className="text-[21px] font-medium tracking-[-0.015em]"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        {item.label}
                      </span>
                      <span className="text-[12px] font-mono tabular-nums text-[#147D73]">
                        {item.number}
                      </span>
                    </motion.button>
                  ))}
                </nav>
              </div>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22, duration: 0.28 }}
                className="space-y-3 pt-6"
              >
                {user ? (
                  <Link
                    to={canPreviewDesign ? ROUTES.ADMIN : ROUTES.DASHBOARD}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#147D73] px-5 py-3.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#10665E]"
                  >
                    {canPreviewDesign ? 'Open admin panel' : 'Open dashboard'}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <>
                    <Link
                      to={ROUTES.REGISTER}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#147D73] px-5 py-3.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#10665E]"
                    >
                      Start 7-day free trial
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to={ROUTES.LOGIN}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex w-full items-center justify-center rounded-[10px] border border-slate-300 bg-white px-5 py-3.5 text-[14px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                    >
                      Sign in to dashboard
                    </Link>
                  </>
                )}
                <PWAInstallButton
                  variant="drawer"
                  onBeforeOpen={() => setMobileMenuOpen(false)}
                />
              </motion.div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <main>
        {/* SECTION 1: Crisp Airy Hero + Bright Uncovered Product Video */}
        <section
          ref={heroRef}
          className="relative overflow-hidden bg-gradient-to-b from-white via-[#F9FCFB] to-[#EEF4F4] pb-16 pt-12 sm:pb-24 sm:pt-16"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-8"
              >
                <p className="text-[13px] font-semibold text-[#147D73]">
                  Retail ledger for Nigerian shops
                </p>
                <h1
                  className="mt-3 text-[38px] font-semibold leading-[44px] tracking-[-0.03em] text-[#1B303B] sm:text-[54px] sm:leading-[58px] lg:text-[60px] lg:leading-[64px]"
                  style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
                >
                  Know your exact daily profit before you close the shop.
                </h1>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-4 lg:pb-1"
              >
                <p className="text-[15px] leading-[24px] text-slate-600">
                  Track every sale, voice note, supplier restock, expense, and credit customer in one calm workspace built for phone and laptop.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    to={ROUTES.REGISTER}
                    className="inline-flex items-center gap-2 rounded-[10px] bg-[#147D73] px-6 py-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#10665E]"
                  >
                    Start free trial
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to={ROUTES.LOGIN}
                    className="inline-flex items-center rounded-[10px] border border-slate-300 bg-white px-5 py-3.5 text-[14px] font-medium text-[#1B303B] transition-colors hover:bg-slate-50"
                  >
                    Sign in
                  </Link>
                </div>
              </motion.div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-5 text-[13px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-[#147D73]" />
                7 days free, no card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-[#147D73]" />
                English, Pidgin & Yoruba voice notes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-[#147D73]" />
                Paystack-secured plans when ready
              </span>
            </div>

            {/* Bright uncovered auto-playing teaser video (zero overlay, zero controls) */}
            <motion.div
              style={{ y: stageY }}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="mt-10 overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-xl shadow-slate-900/8"
            >
              <div className="aspect-[16/9] w-full overflow-hidden bg-slate-100">
                <video
                  src="/videos/sticksmartix-teaser-16x9.mp4"
                  poster={heroArtworkImg}
                  autoPlay
                  muted
                  loop
                  playsInline
                  aria-label="Sticksmartix product walkthrough"
                  className="pointer-events-none block h-full w-full object-cover"
                />
              </div>
            </motion.div>
          </div>
        </section>

        {/* SECTION 2: Balanced Slate-Teal Contrast Features Band (matches Sticksmartix billboard tone, NOT harsh black) */}
        <section id="features" className="bg-[#1B303B] py-20 text-white sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.45 }}
              className="max-w-2xl"
            >
              <p className="text-[13px] font-semibold text-[#5EEAD4]">
                Built for real counters
              </p>
              <h2
                className="mt-2.5 text-[30px] font-semibold leading-[36px] tracking-[-0.025em] text-white sm:text-[40px] sm:leading-[46px]"
                style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
              >
                Everything your shop does each day, added up without guesswork.
              </h2>
            </motion.div>

            <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Feature 1: Voice Notes Tab + Bespoke Lagos Shop Photo */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.45 }}
                className="overflow-hidden rounded-[20px] border border-white/12 bg-[#233B48] lg:col-span-7"
              >
                <div className="grid h-full grid-cols-1 sm:grid-cols-12">
                  <div className="flex flex-col justify-between p-7 sm:col-span-7">
                    <div>
                      <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#2DD4BF]/15 text-[#5EEAD4]">
                        <Mic className="h-5 w-5" />
                      </div>
                      <h3
                        className="mt-5 text-[22px] font-semibold tracking-tight text-white"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        Dedicated Voice Notes tab
                      </h3>
                      <p className="mt-2.5 text-[14px] leading-[23px] text-slate-200">
                        Speak naturally in English, Nigerian Pidgin, or Yoruba, upload a clip, or type your daily summary. Sticksmartix sorts sales, expenses, and stock losses automatically for one-tap saving.
                      </p>
                    </div>
                    <div className="mt-7 border-t border-white/12 pt-4 text-[13px] font-medium text-[#5EEAD4]">
                      Sales, expenses, and losses sorted from one sentence
                    </div>
                  </div>
                  <div className="relative min-h-[240px] sm:col-span-5">
                    <img
                      src={shopCounterImg}
                      alt="Nigerian shop owners checking daily sales on Sticksmartix"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </motion.div>

              {/* Feature 2: Expense Deduction Breakdown */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.45, delay: 0.06 }}
                className="flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#233B48] p-7 lg:col-span-5"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#2DD4BF]/15 text-[#5EEAD4]">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <h3
                    className="mt-5 text-[22px] font-semibold tracking-tight text-white"
                    style={{ fontFamily: "'Outfit', sans-serif" }}
                  >
                    Expenses deducted cleanly
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-[23px] text-slate-200">
                    Fuel, transport, electricity, rent, and repairs sit inside your deductions breakdown so net profit is always honest.
                  </p>
                </div>

                <div className="mt-7 space-y-2.5 border-t border-white/12 pt-5 text-[13px] tabular-nums">
                  <div className="flex items-center justify-between text-slate-200">
                    <span>Total sales</span>
                    <span className="font-mono text-white">Money in</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Goods cost & losses</span>
                    <span className="font-mono">Deducted</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Operating expenses</span>
                    <span className="font-mono">Deducted</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/12 pt-2.5 font-semibold text-[#5EEAD4]">
                    <span>Real profit left</span>
                    <span className="font-mono">Net balance</span>
                  </div>
                </div>
              </motion.div>

              {/* Feature 3: Animated Flow Bar Visual */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.45 }}
                className="flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#233B48] p-7 lg:col-span-6"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#2DD4BF]/15 text-[#5EEAD4]">
                    <BarChart3 className="h-5 w-5" />
                  </div>
                  <h3
                    className="mt-5 text-[21px] font-semibold tracking-tight text-white"
                    style={{ fontFamily: "'Outfit', sans-serif" }}
                  >
                    Readable bar and category charts
                  </h3>
                  <p className="mt-2 text-[14px] leading-[23px] text-slate-200">
                    Spot busy days, top-earning goods, and rising expenses at a glance without fighting spreadsheets.
                  </p>
                </div>

                <div className="mt-7 grid grid-cols-6 items-end gap-3 border-t border-white/12 pt-6">
                  {DAILY_BAR_SERIES.map((bar, idx) => (
                    <div key={bar.day} className="flex flex-col items-center gap-2">
                      <div className="flex h-20 w-full items-end justify-center gap-1">
                        <motion.div
                          initial={{ height: 0 }}
                          whileInView={{ height: `${bar.inPct}%` }}
                          viewport={{ once: true, amount: 0.2 }}
                          transition={{ duration: 0.55, delay: idx * 0.06 }}
                          className="w-2.5 rounded-t-[4px] bg-[#2DD4BF]"
                        />
                        <motion.div
                          initial={{ height: 0 }}
                          whileInView={{ height: `${bar.outPct}%` }}
                          viewport={{ once: true, amount: 0.2 }}
                          transition={{ duration: 0.55, delay: idx * 0.06 + 0.08 }}
                          className="w-2.5 rounded-t-[4px] bg-slate-400/70"
                        />
                      </div>
                      <span className="text-[11px] text-slate-300">{bar.day}</span>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Feature 4: Team & Credit Control */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.45, delay: 0.06 }}
                className="flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#233B48] p-7 lg:col-span-6"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#2DD4BF]/15 text-[#5EEAD4]">
                    <Users className="h-5 w-5" />
                  </div>
                  <h3
                    className="mt-5 text-[21px] font-semibold tracking-tight text-white"
                    style={{ fontFamily: "'Outfit', sans-serif" }}
                  >
                    Staff roles, suppliers, and customer credit
                  </h3>
                  <p className="mt-2 text-[14px] leading-[23px] text-slate-200">
                    Give attendants clean access to record sales while owners keep full visibility over supplier debts, low stock alerts, and unpaid balances.
                  </p>
                </div>

                <div className="mt-7 divide-y divide-white/12 border-t border-white/12 text-[13px] text-slate-200">
                  <div className="flex items-center justify-between py-2.5">
                    <span>Owner & Manager views</span>
                    <span className="font-medium text-[#5EEAD4]">Full reports</span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span>Staff sales recording</span>
                    <span className="text-slate-300">Role restricted</span>
                  </div>
                  <div className="flex items-center justify-between pt-2.5">
                    <span>Customer credit ledger</span>
                    <span className="text-slate-300">Live balances</span>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Sliding Business Owner Reviews (no review prompt for visitors) */}
        <TestimonialsMarquee
          tone="light"
          title="Trusted by growing shops"
          subtitle="Words from business owners running daily sales, stock, and expenses on Sticksmartix."
          canPreviewDesign={canPreviewDesign}
          hideWhenEmpty
          sectionId="testimonials"
          sectionClassName="border-b border-slate-200/80 bg-[#EEF3F4] py-20 sm:py-24"
        />

        {/* SECTION 4: Crisp White How It Works + Brand-New Sticksmartix Billboard */}
        <section id="how-it-works" className="bg-white py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <p className="text-[13px] font-semibold text-[#147D73]">How it works</p>
                <h2
                  className="mt-2.5 text-[30px] font-semibold leading-[36px] tracking-[-0.025em] text-[#1B303B] sm:text-[40px] sm:leading-[46px]"
                  style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
                >
                  From opening bell to clean closeout in three steps.
                </h2>

                <div className="mt-10 divide-y divide-slate-200 border-t border-slate-200">
                  {WORKFLOW_STEPS.map((step, index) => (
                    <motion.div
                      key={step.number}
                      initial={{ opacity: 0, x: -16 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true, amount: 0.25 }}
                      transition={{ duration: 0.4, delay: index * 0.08 }}
                      className="flex gap-6 py-7"
                    >
                      <span
                        className="shrink-0 text-[26px] font-semibold tabular-nums text-[#147D73]"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        {step.number}
                      </span>
                      <div>
                        <h3 className="text-[18px] font-semibold text-[#1B303B]">{step.title}</h3>
                        <p className="mt-1.5 max-w-lg text-[15px] leading-[24px] text-slate-600">
                          {step.description}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5 }}
                className="lg:col-span-6"
              >
                <div className="overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-lg shadow-slate-900/6">
                  <img
                    src={billboardImg}
                    alt="Sticksmartix billboard: Track Sales. Know Real Profit."
                    className="aspect-[4/3] w-full object-cover"
                  />
                  <div className="p-6">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#147D73]">
                      <ShieldCheck className="h-4 w-4" />
                      Private to every business
                    </div>
                    <p className="mt-2 text-[14px] leading-[22px] text-slate-600">
                      Each shop keeps its own protected workspace. Signed-in owners return straight to their dashboard every time they visit.
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* SECTION 5: Balanced Slate-Teal Trial CTA Card */}
        <section id="pricing" className="border-t border-slate-200/70 bg-[#F4F7F7] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45 }}
              className="grid grid-cols-1 items-center gap-8 rounded-[24px] bg-[#1B303B] p-8 text-white shadow-lg sm:p-12 lg:grid-cols-12"
            >
              <div className="lg:col-span-7">
                <p className="text-[13px] font-semibold text-[#5EEAD4]">
                  Simple trial, Paystack secured
                </p>
                <h2
                  className="mt-2.5 text-[28px] font-semibold leading-[34px] tracking-[-0.025em] text-white sm:text-[38px] sm:leading-[44px]"
                  style={{ fontFamily: "'Outfit', sans-serif", textWrap: 'balance' }}
                >
                  Run your shop on Sticksmartix free for 7 days.
                </h2>
                <p className="mt-3 max-w-xl text-[15px] leading-[24px] text-slate-200">
                  Add products, invite your team, record sales with voice notes, and review live reports. Upgrade smoothly through Paystack whenever you are ready.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row lg:col-span-5 lg:flex-col lg:items-end">
                <Link
                  to={ROUTES.REGISTER}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#147D73] px-7 py-3.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#0D9488] sm:w-auto"
                >
                  Join now free
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to={ROUTES.LOGIN}
                  className="inline-flex w-full items-center justify-center rounded-[10px] border border-white/25 bg-white/10 px-7 py-3.5 text-[14px] font-medium text-white transition-colors hover:bg-white/15 sm:w-auto"
                >
                  Already have an account? Sign in
                </Link>
              </div>
            </motion.div>
          </div>
        </section>
      </main>

      {/* SECTION 6: Pure-White Footer with Bright Uncovered Video Banner */}
      <SiteFooter onSectionNavigate={scrollToSection} />
    </div>
  );
}
