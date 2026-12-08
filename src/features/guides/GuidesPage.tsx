import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowLeft, Check, Copy, Download, PlayCircle } from 'lucide-react';
import { BrandWordmark } from '../../components/BrandWordmark';
import { Card } from '../../components/Card';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import {
  buildZipBlob,
  downloadAssetFile,
  fetchAssetBytes,
  triggerBlobDownload,
} from '../../utils/downloadAsset';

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

const ALL_BRAND_FILES = [
  '/brand/sticksmartix-logo-light.svg',
  '/brand/sticksmartix-logo-light.png',
  '/brand/sticksmartix-logo-dark.svg',
  '/brand/sticksmartix-logo-dark.png',
  '/brand/sticksmartix-logo-mono-dark.svg',
  '/brand/sticksmartix-logo-mono-dark.png',
  '/brand/sticksmartix-logo-mono-light.svg',
  '/brand/sticksmartix-logo-mono-light.png',
  '/brand/sticksmartix-symbol-light.svg',
  '/brand/sticksmartix-symbol-light.png',
  '/brand/sticksmartix-symbol-dark.svg',
  '/brand/sticksmartix-symbol-dark.png',
  '/brand/favicon.svg',
  '/brand/favicon-16x16.png',
  '/brand/favicon-32x32.png',
  '/brand/favicon-48x48.png',
  '/brand/apple-touch-icon-180x180.png',
  '/brand/icon-192x192.png',
  '/brand/icon-512x512.png',
  '/brand/sticksmartix-app-icon.svg',
  '/brand/sticksmartix-brand-verification-sheet.png',
];

export function GuidesPage() {
  const { showToast } = useToast();
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [copiedSvg, setCopiedSvg] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string>('');

  const handleDownload = async (assetPath: string, customName?: string) => {
    const filename = customName || assetPath.split('/').pop() || 'download';
    setDownloadError('');
    setBusyPath(assetPath);
    try {
      await downloadAssetFile(assetPath, filename);
      showToast({
        variant: 'success',
        title: 'Download ready',
        description: `Saved ${filename}.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to save file inside embedded preview.';
      setDownloadError(
        `${msg} If downloads are blocked inside this preview frame, open the app URL in a full browser tab to save directly.`
      );
      showToast({
        variant: 'error',
        title: 'Download failed',
        description: msg,
      });
    } finally {
      setBusyPath(null);
    }
  };

  const handleDownloadBrandZip = async () => {
    setDownloadError('');
    setZipBusy(true);
    try {
      const entries = await Promise.all(
        ALL_BRAND_FILES.map(async (filePath) => {
          const { bytes } = await fetchAssetBytes(filePath);
          const name = filePath.split('/').pop() || 'asset';
          return { name, data: bytes };
        })
      );
      const zipBlob = buildZipBlob(entries);
      triggerBlobDownload(zipBlob, 'sticksmartix-brand-kit.zip');
      showToast({
        variant: 'success',
        title: 'Brand kit downloaded',
        description: 'All 21 SVG and transparent PNG files bundled in sticksmartix-brand-kit.zip.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to package brand assets.';
      setDownloadError(msg);
      showToast({
        variant: 'error',
        title: 'Zip download failed',
        description: msg,
      });
    } finally {
      setZipBusy(false);
    }
  };

  const handleCopySvg = async (svgPath: string) => {
    try {
      const { bytes } = await fetchAssetBytes(svgPath);
      const text = new TextDecoder().decode(bytes);
      await navigator.clipboard.writeText(text);
      setCopiedSvg(svgPath);
      showToast({
        variant: 'success',
        title: 'SVG markup copied',
        description: `${svgPath.split('/').pop()} copied to clipboard.`,
      });
      window.setTimeout(() => setCopiedSvg(null), 2000);
    } catch {
      showToast({
        variant: 'error',
        title: 'Copy unavailable',
        description: 'Clipboard permission denied in this frame.',
      });
    }
  };

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <BrandWordmark size="md" />
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={zipBusy}
              onClick={handleDownloadBrandZip}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-[8px] bg-[#147D73] px-3.5 text-[13px] font-medium text-[#FFFFFF] hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              <Archive className="h-4 w-4" aria-hidden="true" />
              <span>{zipBusy ? 'Bundling ZIP...' : 'Download All Logos (.zip)'}</span>
            </button>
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

        {downloadError && (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
          >
            {downloadError}
          </div>
        )}

        {/* Featured 15s SaaS Motion Graphics Ad */}
        <section aria-labelledby="promo-ad-heading">
          <Card>
            <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-[var(--accent)]">
                    <PlayCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>SaaS Motion Graphics Spot</span>
                    <span aria-hidden="true">·</span>
                    <span>15s</span>
                    <span aria-hidden="true">·</span>
                    <span>1080p 60fps</span>
                  </div>
                  <h2
                    id="promo-ad-heading"
                    className="mt-2 text-[20px] leading-[28px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                  >
                    Sticksmartix Commercial Launch Ad
                  </h2>
                  <p className="mt-2 text-[13px] leading-[20px] text-[var(--text-secondary)]">
                    High-frame-rate UI motion graphics spot highlighting tally-mark identity reveal,
                    3D Daily Business Calculator roll-ups, 3-tap Quick Sale checkout with immutable
                    stock deduction, and multi-branch closeout accuracy.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busyPath === '/videos/sticksmartix-ad-15s.mp4'}
                    onClick={() =>
                      handleDownload('/videos/sticksmartix-ad-15s.mp4', 'sticksmartix-ad-15s.mp4')
                    }
                    className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-[8px] bg-[#147D73] px-4 py-2 text-[13px] font-medium text-[#FFFFFF] hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busyPath === '/videos/sticksmartix-ad-15s.mp4'
                        ? 'Downloading...'
                        : 'Download 15s Promo Ad MP4'}
                    </span>
                  </button>
                  <span className="text-[12px] text-[var(--text-tertiary)]">
                    H.264 MP4 · Stereo Narration &amp; Sound Design
                  </span>
                </div>
              </div>

              <div className="lg:col-span-7 overflow-hidden rounded-[10px] border border-[var(--border)] bg-[#17212F]">
                <video
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full"
                  src="/videos/sticksmartix-ad-15s.mp4"
                >
                  Your browser does not support embedded MP4 playback.
                </video>
              </div>
            </div>
          </Card>
        </section>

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

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyPath === '/videos/sticksmartix-user-guide.mp4'}
                onClick={() =>
                  handleDownload(
                    '/videos/sticksmartix-user-guide.mp4',
                    'sticksmartix-user-guide.mp4'
                  )
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-60 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {busyPath === '/videos/sticksmartix-user-guide.mp4'
                    ? 'Downloading...'
                    : 'Download User Guide MP4'}
                </span>
              </button>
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

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyPath === '/videos/sticksmartix-admin-guide.mp4'}
                onClick={() =>
                  handleDownload(
                    '/videos/sticksmartix-admin-guide.mp4',
                    'sticksmartix-admin-guide.mp4'
                  )
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-60 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {busyPath === '/videos/sticksmartix-admin-guide.mp4'
                    ? 'Downloading...'
                    : 'Download Admin Guide MP4'}
                </span>
              </button>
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
                <button
                  key={item.path}
                  type="button"
                  disabled={busyPath === item.path}
                  onClick={() => handleDownload(item.path)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>{busyPath === item.path ? 'Saving...' : item.label}</span>
                </button>
              ))}
            </div>
          </Card>
        </section>

        {/* Logo Lockups & Monochrome Matrix */}
        <section aria-labelledby="lockups-heading">
          <h2 id="lockups-heading" className="sr-only">
            Logo Lockups and Symbol Variants
          </h2>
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
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {asset.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {asset.svgPath && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopySvg(asset.svgPath!)}
                          title="Copy raw SVG markup"
                          className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
                        >
                          {copiedSvg === asset.svgPath ? (
                            <Check className="h-3 w-3 text-[#147D73]" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{copiedSvg === asset.svgPath ? 'Copied' : 'Copy SVG'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyPath === asset.svgPath}
                          onClick={() => handleDownload(asset.svgPath!)}
                          className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-60 cursor-pointer"
                        >
                          {busyPath === asset.svgPath ? '...' : 'SVG'}
                        </button>
                      </>
                    )}
                    {asset.pngPath && (
                      <button
                        type="button"
                        disabled={busyPath === asset.pngPath}
                        onClick={() => handleDownload(asset.pngPath!)}
                        className="rounded-[6px] border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-60 cursor-pointer"
                      >
                        {busyPath === asset.pngPath ? '...' : 'PNG'}
                      </button>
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
