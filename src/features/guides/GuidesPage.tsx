import { Link } from 'react-router-dom';
import { ArrowLeft, Download, PlayCircle } from 'lucide-react';
import { BrandWordmark } from '../../components/BrandWordmark';
import { Card } from '../../components/Card';
import { ROUTES } from '../../routes/routes';

interface AssetDownload {
  label: string;
  svgPath?: string;
  pngPath?: string;
  previewPath: string;
  darkBg?: boolean;
}

const LOCKUP_ASSETS: AssetDownload[] = [
  {
    label: 'Primary Horizontal (Light)',
    svgPath: '/brand/sticksmartix-logo-light.svg',
    pngPath: '/brand/sticksmartix-logo-light.png',
    previewPath: '/brand/sticksmartix-logo-light.svg',
  },
  {
    label: 'Reverse Horizontal (Dark)',
    svgPath: '/brand/sticksmartix-logo-dark.svg',
    pngPath: '/brand/sticksmartix-logo-dark.png',
    previewPath: '/brand/sticksmartix-logo-dark.svg',
    darkBg: true,
  },
  {
    label: 'Monochrome Ink (One-Colour)',
    svgPath: '/brand/sticksmartix-logo-mono-dark.svg',
    pngPath: '/brand/sticksmartix-logo-mono-dark.png',
    previewPath: '/brand/sticksmartix-logo-mono-dark.svg',
  },
  {
    label: 'Monochrome White (One-Colour)',
    svgPath: '/brand/sticksmartix-logo-mono-light.svg',
    pngPath: '/brand/sticksmartix-logo-mono-light.png',
    previewPath: '/brand/sticksmartix-logo-mono-light.svg',
    darkBg: true,
  },
  {
    label: 'Symbol Alone (Light)',
    svgPath: '/brand/sticksmartix-symbol-light.svg',
    pngPath: '/brand/sticksmartix-symbol-light.png',
    previewPath: '/brand/sticksmartix-symbol-light.svg',
  },
  {
    label: 'Symbol Alone (Dark)',
    svgPath: '/brand/sticksmartix-symbol-dark.svg',
    pngPath: '/brand/sticksmartix-symbol-dark.png',
    previewPath: '/brand/sticksmartix-symbol-dark.svg',
    darkBg: true,
  },
];

const ICON_EXPORTS = [
  { label: 'favicon.svg', path: '/brand/favicon.svg' },
  { label: '16 × 16 PNG', path: '/brand/favicon-16x16.png' },
  { label: '32 × 32 PNG', path: '/brand/favicon-32x32.png' },
  { label: '48 × 48 PNG', path: '/brand/favicon-48x48.png' },
  { label: '180 × 180 Apple Touch', path: '/brand/apple-touch-icon-180x180.png' },
  { label: '192 × 192 PNG', path: '/brand/icon-192x192.png' },
  { label: '512 × 512 App Icon', path: '/brand/icon-512x512.png' },
  { label: '512 × 512 SVG Tile', path: '/brand/sticksmartix-app-icon.svg' },
];

export function GuidesPage() {
  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <BrandWordmark size="md" />
          <div className="flex items-center gap-3">
            <Link
              to={ROUTES.LOGIN}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to sign in</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Sticksmartix Video Walkthroughs &amp; Brand Kit
          </h1>
          <p className="mt-1.5 max-w-3xl text-[14px] leading-[21px] text-[var(--text-secondary)]">
            Step-by-step narrated walkthrough guides for shop staff and business administrators,
            alongside the official flat-vector Sticksmartix identity assets.
          </p>
        </div>

        {/* Narrated Video Walkthroughs */}
        <section aria-labelledby="videos-heading" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <h2 id="videos-heading" className="sr-only">
            Narrated Walkthrough Videos
          </h2>

          <Card>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--accent)]">
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  <span>USER WALKTHROUGH • NIGERIAN ENGLISH NARRATION</span>
                </div>
                <h3 className="mt-1 text-[17px] font-semibold text-[var(--text-primary)]">
                  How the User Interface Works
                </h3>
                <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
                  Slow step-by-step guide covering account creation, signing in, checking your
                  profile, Daily Business Calculator, Inventory, Recording Sales, Expenses, and Daily
                  Closeout.
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[#17212F]">
              <video
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full"
                src="/videos/sticksmartix-user-guide.mp4"
              >
                Your browser does not support embedded MP4 playback.
              </video>
            </div>

            <div className="mt-3 flex justify-end">
              <a
                href="/videos/sticksmartix-user-guide.mp4"
                download="sticksmartix-user-guide.mp4"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download User Guide MP4</span>
              </a>
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--accent)]">
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  <span>ADMIN WALKTHROUGH • NIGERIAN ENGLISH NARRATION</span>
                </div>
                <h3 className="mt-1 text-[17px] font-semibold text-[var(--text-primary)]">
                  How Administrator Controls Work
                </h3>
                <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
                  Detailed walkthrough for owners and administrators covering multi-store switching,
                  Team &amp; Access roles, staff invitations, Stocktake &amp; Reports, and Settings.
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[#17212F]">
              <video
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full"
                src="/videos/sticksmartix-admin-guide.mp4"
              >
                Your browser does not support embedded MP4 playback.
              </video>
            </div>

            <div className="mt-3 flex justify-end">
              <a
                href="/videos/sticksmartix-admin-guide.mp4"
                download="sticksmartix-admin-guide.mp4"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download Admin Guide MP4</span>
              </a>
            </div>
          </Card>
        </section>

        {/* Scale & Legibility Verification */}
        <section aria-labelledby="scale-heading">
          <Card>
            <h2 id="scale-heading" className="text-[17px] font-semibold text-[var(--text-primary)]">
              Favicon, App Icon &amp; Scale Readability Verification
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Four ascending rounded sticks crossed by a single flat-vector fifth tally stroke with a
              clean knockout gap, verified at large, 32px, and 16px sizes on light and dark grounds.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#FFFFFF] p-5">
                <img
                  src="/brand/sticksmartix-logo-light.svg"
                  alt="Sticksmartix large horizontal lockup"
                  className="h-12 w-auto"
                />
                <span className="mt-3 text-[11px] font-medium text-[var(--text-secondary)]">
                  Large Lockup (SVG Outlined)
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#FFFFFF] p-5">
                <img
                  src="/brand/icon-512x512.png"
                  alt="Sticksmartix 512px app icon"
                  className="h-16 w-16 rounded-[14px]"
                />
                <span className="mt-3 text-[11px] font-medium text-[var(--text-secondary)]">
                  Rounded-Square App Icon (512px)
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#FFFFFF] p-5">
                <div className="flex items-center gap-4">
                  <img
                    src="/brand/favicon-32x32.png"
                    alt="Sticksmartix 32px favicon on light background"
                    width={32}
                    height={32}
                  />
                  <div className="flex h-11 w-11 items-center justify-center rounded-[8px] bg-[#17212F]">
                    <img
                      src="/brand/sticksmartix-symbol-dark.svg"
                      alt="Sticksmartix 32px symbol on dark background"
                      width={32}
                      height={32}
                    />
                  </div>
                </div>
                <span className="mt-3 text-[11px] font-medium text-[var(--text-secondary)]">
                  32 × 32 px (Light &amp; Dark)
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#FFFFFF] p-5">
                <div className="flex items-center gap-4">
                  <img
                    src="/brand/favicon-16x16.png"
                    alt="Sticksmartix 16px favicon on light background"
                    width={16}
                    height={16}
                  />
                  <div className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-[#17212F]">
                    <img
                      src="/brand/sticksmartix-symbol-dark.svg"
                      alt="Sticksmartix 16px symbol on dark background"
                      width={16}
                      height={16}
                    />
                  </div>
                </div>
                <span className="mt-3 text-[11px] font-medium text-[var(--text-secondary)]">
                  16 × 16 px (Browser Tab Size)
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {ICON_EXPORTS.map((item) => (
                <a
                  key={item.path}
                  href={item.path}
                  download
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>{item.label}</span>
                </a>
              ))}
            </div>
          </Card>
        </section>

        {/* Logo Lockups & Monochrome Matrix */}
        <section aria-labelledby="lockups-heading">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {LOCKUP_ASSETS.map((asset) => (
              <Card key={asset.label}>
                <div
                  className={`flex h-28 items-center justify-center rounded-[8px] border border-[var(--border)] p-4 ${
                    asset.darkBg ? 'bg-[#17212F]' : 'bg-[#FFFFFF]'
                  }`}
                >
                  <img
                    src={asset.previewPath}
                    alt={asset.label}
                    className="max-h-14 w-auto max-w-full"
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {asset.label}
                  </span>
                  <div className="flex items-center gap-2">
                    {asset.svgPath && (
                      <a
                        href={asset.svgPath}
                        download
                        className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                      >
                        SVG
                      </a>
                    )}
                    {asset.pngPath && (
                      <a
                        href={asset.pngPath}
                        download
                        className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                      >
                        PNG
                      </a>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
