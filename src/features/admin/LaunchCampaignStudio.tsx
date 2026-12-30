import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useToast } from '../../app/ToastContext';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import {
  LAUNCH_CAMPAIGN_SPECS,
  READY_LAUNCH_FLYERS,
  type PlatformCampaignSpec,
  type ReadyLaunchFlyer,
  type SocialPlatformId,
} from './launchCampaignData';
import { buildZipBlob, triggerBlobDownload } from '../../utils/downloadAsset';

const LOGO_URL = '/brand/sticksmartix-symbol-dark.png';

type FlyerMode = 'banner' | 'howto';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load asset: ${src}`));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  focusX = 0.5,
  focusY = 0.5,
  zoom = 1
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const srcRatio = img.width / Math.max(1, img.height);
  const dstRatio = w / Math.max(1, h);
  let dw = w;
  let dh = h;
  if (srcRatio > dstRatio) {
    dh = h * zoom;
    dw = dh * srcRatio;
  } else {
    dw = w * zoom;
    dh = dw / srcRatio;
  }
  const dx = x + (w - dw) * focusX;
  const dy = y + (h - dh) * focusY;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function drawLogoBadge(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement | null,
  x: number,
  y: number,
  scale: number,
  darkText = true
) {
  const box = Math.round(40 * scale);
  ctx.save();
  ctx.fillStyle = '#147D73';
  drawRoundedRect(ctx, x, y, box, box, Math.round(9 * scale));
  ctx.fill();
  if (logo) {
    const pad = Math.round(box * 0.16);
    ctx.drawImage(logo, x + pad, y + pad, box - pad * 2, box - pad * 2);
  }
  ctx.fillStyle = darkText ? '#17212F' : '#FFFFFF';
  ctx.font = `700 ${Math.round(28 * scale)}px "Outfit", "Segoe UI", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText('sticksmartix', x + box + Math.round(10 * scale), y + box / 2 + 1);
  ctx.restore();
}

/**
 * Renders one of the 5 bespoke reference-matched graphic posters onto Canvas
 * (used for both pixel-perfect PNG download and smooth 4.5s WebM motion video export).
 */
function renderPosterCanvas(
  ctx: CanvasRenderingContext2D,
  spec: PlatformCampaignSpec,
  primaryImg: HTMLImageElement,
  secondaryImg: HTMLImageElement | null,
  logo: HTMLImageElement | null,
  opts: {
    countdownLabel: string;
    customHeadline: string;
    mode: FlyerMode;
    progress: number;
  }
) {
  const W = spec.exportWidth;
  const H = spec.exportHeight;
  const p = Math.max(0, Math.min(1, opts.progress));
  const easeOut = 1 - Math.pow(1 - p, 3);
  const floatY = Math.sin(p * Math.PI * 2) * 10;

  ctx.clearRect(0, 0, W, H);

  // ──────────────────────────────────────────────────────────────
  // 1. TIKTOK: Layered 3D Story Flyer (matches Reference 4)
  // ──────────────────────────────────────────────────────────────
  if (spec.styleId === 'story_card_rocket') {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#041229');
    bg.addColorStop(0.5, '#07224C');
    bg.addColorStop(1, '#041026');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle blueprint grid
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Diagonal glowing motion streak
    const streak = ctx.createLinearGradient(0, H * 0.68, W, H * 0.56);
    streak.addColorStop(0, 'rgba(20, 184, 166, 0.0)');
    streak.addColorStop(0.5, 'rgba(20, 184, 166, 0.45)');
    streak.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = streak;
    ctx.fillRect(0, H * 0.62, W, 180);

    // Top sticksmartix mark
    drawLogoBadge(ctx, logo, 74, 92, 1.35, false);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '700 28px "Outfit", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(opts.countdownLabel.toUpperCase(), W - 74, 120);
    ctx.textAlign = 'left';

    // White rounded main card
    const cardX = 110;
    const cardY = 260;
    const cardW = W - 180;
    const cardH = 980;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 45;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 64);
    ctx.fill();
    ctx.restore();

    // Attached lower bright-blue/teal feature card
    const blueX = 76;
    const blueY = 1040;
    const blueW = 680;
    const blueH = 560;
    const blueGrad = ctx.createLinearGradient(blueX, blueY, blueX + blueW, blueY + blueH);
    blueGrad.addColorStop(0, '#0D9488');
    blueGrad.addColorStop(1, '#0F5C9E');
    ctx.fillStyle = blueGrad;
    drawRoundedRect(ctx, blueX, blueY, blueW, blueH, 54);
    ctx.fill();

    // Top-right rounded trial badge
    const badgeW = 340;
    const badgeH = 160;
    const badgeX = W - 64 - badgeW;
    const badgeY = 228;
    const badgeGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY + badgeH);
    badgeGrad.addColorStop(0, '#0EA5E9');
    badgeGrad.addColorStop(1, '#147D73');
    ctx.fillStyle = badgeGrad;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 36);
    ctx.fill();

    ctx.fillStyle = '#E0F2FE';
    ctx.font = '600 30px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Kickstart Free', badgeX + badgeW / 2, badgeY + 56);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px "Outfit", sans-serif';
    ctx.fillText('7 DAYS', badgeX + badgeW / 2, badgeY + 114);
    ctx.textAlign = 'left';

    // Text inside white card
    ctx.fillStyle = '#475569';
    ctx.font = '500 28px "Inter", sans-serif';
    ctx.fillText(spec.footerWeb, cardX + 240, cardY + 170);

    const h1 = opts.customHeadline.trim() || `${spec.headlineLine1} ${spec.headlineLine2}`;
    const hLines = wrapCanvasText(ctx, h1, cardW - 260).slice(0, 3);
    let cy = cardY + 260 + Math.round((1 - easeOut) * 24);
    hLines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#0D9488' : '#17212F';
      ctx.font = '800 76px "Outfit", sans-serif';
      ctx.fillText(line, cardX + 200, cy);
      cy += 88;
    });

    ctx.fillStyle = '#475569';
    ctx.font = '400 32px "Inter", sans-serif';
    const subLines = wrapCanvasText(ctx, spec.subheadline, cardW - 240).slice(0, 3);
    cy += 18;
    for (const sl of subLines) {
      ctx.fillText(sl, cardX + 200, cy);
      cy += 44;
    }

    // CTA button
    const btnX = cardX + 200;
    const btnY = Math.min(cardY + cardH - 300, cy + 36);
    ctx.fillStyle = '#0D9488';
    drawRoundedRect(ctx, btnX, btnY, 340, 74, 37);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${spec.ctaLabel} →`, btnX + 170, btnY + 38);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Feature list inside lower teal/blue card
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, blueX + 54, blueY + 58, 250, 54, 27);
    ctx.fill();
    ctx.fillStyle = '#0F766E';
    ctx.font = '800 24px "Outfit", sans-serif';
    ctx.fillText(opts.mode === 'howto' ? 'HOW IT WORKS' : "WHAT'S COMING", blueX + 82, blueY + 72);

    const listItems =
      opts.mode === 'howto'
        ? spec.howItWorks.map((s) => `${s.step}. ${s.title}: ${s.note}`)
        : spec.comingHighlights;

    let ly = blueY + 148;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '500 31px "Inter", sans-serif';
    for (const li of listItems) {
      const wrapped = wrapCanvasText(ctx, `•  ${li}`, blueW - 108).slice(0, 2);
      for (const wl of wrapped) {
        ctx.fillText(wl, blueX + 54, ly);
        ly += 42;
      }
      ly += 18;
    }

    ctx.fillStyle = '#CCFBF1';
    ctx.font = '600 26px "Inter", sans-serif';
    ctx.fillText('Get ready for launch', blueX + 54, blueY + blueH - 118);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 36px "Outfit", sans-serif';
    ctx.fillText(spec.footerWeb, blueX + 54, blueY + blueH - 78);

    // Bottom right callout
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '700 30px "Outfit", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('FREE TRIAL', W - 76, 1480);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 66px "Outfit", sans-serif';
    ctx.fillText('7 DAY', W - 76, 1525);
    ctx.textAlign = 'left';

    // Overlapping floating 3D rocket circle badge on the left edge
    ctx.save();
    const rCenterX = 165;
    const rCenterY = 650 + floatY;
    const rRadius = 158;
    ctx.beginPath();
    ctx.arc(rCenterX, rCenterY, rRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 32;
    ctx.fillStyle = '#071636';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#5EEAD4';
    ctx.stroke();
    ctx.clip();
    drawCover(ctx, primaryImg, rCenterX - rRadius, rCenterY - rRadius, rRadius * 2, rRadius * 2, 0.5, 0.5, 1.12);
    ctx.restore();
    return;
  }

  // ──────────────────────────────────────────────────────────────
  // 2. INSTAGRAM: 3D Rocket Launching from Laptop (Reference 2)
  // ──────────────────────────────────────────────────────────────
  if (spec.styleId === 'teal_rocket_laptop') {
    drawCover(ctx, primaryImg, 0, 0, W, H, 0.35, 0.5, 1.0 + 0.04 * Math.sin(p * Math.PI));

    // Gentle right-side readability glaze
    const rg = ctx.createLinearGradient(W * 0.42, 0, W, 0);
    rg.addColorStop(0, 'rgba(13, 62, 61, 0)');
    rg.addColorStop(0.5, 'rgba(13, 62, 61, 0.35)');
    rg.addColorStop(1, 'rgba(13, 62, 61, 0.55)');
    ctx.fillStyle = rg;
    ctx.fillRect(W * 0.42, 0, W * 0.58, H);

    // Logo top-right
    drawLogoBadge(ctx, logo, W - 310, 62, 1.05, false);

    // Bold condensed white + mint display headline
    const hLines = opts.customHeadline.trim()
      ? wrapCanvasText(ctx, opts.customHeadline.trim().toUpperCase(), 470).slice(0, 3)
      : [spec.headlineLine1, spec.headlineLine2];

    let hy = 310 + Math.round((1 - easeOut) * 20);
    ctx.textBaseline = 'top';
    hLines.forEach((line, idx) => {
      ctx.fillStyle = idx === hLines.length - 1 ? '#4ADE9E' : '#FFFFFF';
      ctx.font = '800 84px "Outfit", sans-serif';
      ctx.fillText(line, 540, hy);
      hy += 88;
    });

    ctx.fillStyle = '#E6FAF5';
    ctx.font = '600 26px "Outfit", sans-serif';
    const subLines = wrapCanvasText(
      ctx,
      opts.mode === 'howto'
        ? spec.howItWorks.map((s) => `${s.step}. ${s.title}`).join('  ·  ')
        : spec.subheadline,
      465
    ).slice(0, 4);
    hy += 18;
    for (const sl of subLines) {
      ctx.fillText(sl, 540, hy);
      hy += 36;
    }

    // Mint CTA button
    const btnY = hy + 34;
    ctx.fillStyle = '#2DD4A0';
    drawRoundedRect(ctx, 540, btnY, 270, 62, 12);
    ctx.fill();
    ctx.fillStyle = '#0B2E2B';
    ctx.font = '800 26px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.ctaLabel, 540 + 135, btnY + 32);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Countdown kicker
    ctx.fillStyle = '#CCFBF1';
    ctx.font = '600 22px "Outfit", sans-serif';
    ctx.fillText(opts.countdownLabel.toUpperCase(), 540, 265);

    // Bottom contact strip
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 22px "Inter", sans-serif';
    ctx.fillText(`🌐  ${spec.footerWeb}`, 62, H - 68);
    ctx.textAlign = 'right';
    ctx.fillText(spec.footerContact, W - 62, H - 68);
    ctx.textAlign = 'left';
    return;
  }

  // ──────────────────────────────────────────────────────────────
  // 3. TWITTER / X: Photorealistic Highway Billboard (Reference 3)
  // ──────────────────────────────────────────────────────────────
  if (spec.styleId === 'highway_billboard') {
    drawCover(ctx, primaryImg, 0, 0, W, H, 0.5, 0.5, 1.0 + 0.03 * Math.sin(p * Math.PI));

    // Measured pixel ratios of the blank billboard face inside poster_x_highway_billboard
    const bx = Math.round(W * 0.204);
    const by = Math.round(H * 0.224);
    const bw = Math.round(W * 0.593);
    const bh = Math.round(H * 0.306);

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();

    // High-energy gold-to-amber gradient billboard ad face
    const bbGrad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    bbGrad.addColorStop(0, '#F5B82E');
    bbGrad.addColorStop(0.55, '#FDE047');
    bbGrad.addColorStop(1, '#147D73');
    ctx.fillStyle = bbGrad;
    ctx.fillRect(bx, by, bw, bh);

    // Dark geometric speed slash right side
    ctx.fillStyle = '#111C28';
    ctx.beginPath();
    ctx.moveTo(bx + bw * 0.72, by);
    ctx.lineTo(bx + bw, by);
    ctx.lineTo(bx + bw, by + bh);
    ctx.lineTo(bx + bw * 0.64, by + bh);
    ctx.closePath();
    ctx.fill();

    // Entrepreneur portrait inside left panel of billboard
    if (secondaryImg) {
      drawCover(ctx, secondaryImg, bx, by, Math.round(bw * 0.27), bh, 0.5, 0.22, 1.05);
    }

    // Billboard dark footer bar
    ctx.fillStyle = '#17212F';
    ctx.fillRect(bx, by + bh - 44, bw, 44);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `STICKSMARTIX  ·  VOICE NOTES (YORUBA, PIDGIN, ENGLISH)  ·  ${opts.countdownLabel.toUpperCase()}`,
      bx + bw / 2,
      by + bh - 22
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Headline inside center of billboard
    const tx = bx + Math.round(bw * 0.295);
    ctx.fillStyle = '#111C28';
    ctx.font = '700 18px "Outfit", sans-serif';
    ctx.fillText(spec.kicker.toUpperCase(), tx, by + 28);

    const headline = opts.customHeadline.trim() || spec.headlineLine1;
    ctx.fillStyle = '#0F172A';
    ctx.font = '900 44px "Outfit", sans-serif';
    ctx.fillText(headline.toUpperCase(), tx, by + 52);

    ctx.fillStyle = '#147D73';
    ctx.font = '900 40px "Outfit", sans-serif';
    ctx.fillText('STICKSMARTIX', tx, by + 100);

    // Bold red angled promo ribbon
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.moveTo(tx, by + 154);
    ctx.lineTo(tx + 320, by + 154);
    ctx.lineTo(tx + 298, by + 196);
    ctx.lineTo(tx, by + 196);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 19px "Outfit", sans-serif';
    ctx.fillText(spec.ctaLabel, tx + 16, by + 165);

    // Official Sticksmartix sticker on right dark panel
    drawLogoBadge(ctx, logo, bx + Math.round(bw * 0.72), by + 52, 0.85, false);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '700 18px "Outfit", sans-serif';
    ctx.fillText('VOICE + CHARTS', bx + Math.round(bw * 0.72), by + 112);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '500 16px "Inter", sans-serif';
    ctx.fillText('No card needed', bx + Math.round(bw * 0.72), by + 138);

    ctx.restore();
    return;
  }

  // ──────────────────────────────────────────────────────────────
  // 4. FACEBOOK: Illustrated Cream Poster + Teal Blocks (Reference 1)
  // ──────────────────────────────────────────────────────────────
  if (spec.styleId === 'illustrated_poster') {
    // Signature vibrant teal outer frame
    ctx.fillStyle = '#0F9B8E';
    ctx.fillRect(0, 0, W, H);

    // Subtle top label
    ctx.fillStyle = '#E6FFFA';
    ctx.font = '700 20px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`STICKSMARTIX LAUNCH FLYER  ·  ${opts.countdownLabel.toUpperCase()}`, W / 2, 26);

    // Centered cream poster card
    const px = 64;
    const py = 58;
    const pw = W - 128;
    const ph = H - 96;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    drawRoundedRect(ctx, px, py, pw, ph, 14);
    ctx.fillStyle = '#FDF3E7';
    ctx.fill();
    ctx.clip();

    // Illustrated people anchored at bottom
    drawCover(ctx, primaryImg, px, py, pw, ph, 0.5, 0.78, 1.0 + 0.025 * Math.sin(p * Math.PI));

    // Clean top cream wash behind headline blocks
    const topWash = ctx.createLinearGradient(0, py, 0, py + ph * 0.55);
    topWash.addColorStop(0, '#FDF3E7');
    topWash.addColorStop(0.85, '#FDF3E7');
    topWash.addColorStop(1, 'rgba(253, 243, 231, 0)');
    ctx.fillStyle = topWash;
    ctx.fillRect(px, py, pw, ph * 0.55);

    // Center Sticksmartix logo
    drawLogoBadge(ctx, logo, W / 2 - 124, py + 34, 1.02, true);

    // Bold teal highlight blocks (exact Reference 1 motif)
    const headlineLines = opts.customHeadline.trim()
      ? wrapCanvasText(ctx, opts.customHeadline.trim().toUpperCase(), 680).slice(0, 2)
      : [spec.headlineLine1, spec.headlineLine2];

    let by = py + 110 + Math.round((1 - easeOut) * 16);
    headlineLines.forEach((line) => {
      ctx.font = '900 72px "Outfit", sans-serif';
      const tw = ctx.measureText(line).width;
      const bw = Math.min(pw - 120, tw + 56);
      ctx.fillStyle = '#0D9488';
      ctx.fillRect(W / 2 - bw / 2, by, bw, 86);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line, W / 2, by + 44);
      by += 98;
    });

    // Bold handwritten-feel tagline + explanation
    ctx.fillStyle = '#17212F';
    ctx.font = '800 32px "Outfit", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(spec.ctaLabel, W / 2, by + 16);

    ctx.fillStyle = '#475569';
    ctx.font = '500 21px "Inter", sans-serif';
    const expText =
      opts.mode === 'howto'
        ? spec.howItWorks.map((s) => `${s.step}. ${s.title} (${s.note})`).join('  ·  ')
        : spec.subheadline;
    const eLines = wrapCanvasText(ctx, expText, pw - 180).slice(0, 2);
    let ey = by + 62;
    for (const el of eLines) {
      ctx.fillText(el, W / 2, ey);
      ey += 28;
    }

    ctx.restore();
    ctx.textAlign = 'left';
    return;
  }

  // ──────────────────────────────────────────────────────────────
  // 5. YOUTUBE: Bold Yellow Promo Billboard Thumbnail (Ref 3 + Human)
  // ──────────────────────────────────────────────────────────────
  const yGrad = ctx.createLinearGradient(0, 0, W, H);
  yGrad.addColorStop(0, '#FACC15');
  yGrad.addColorStop(0.58, '#F59E0B');
  yGrad.addColorStop(1, '#111C28');
  ctx.fillStyle = yGrad;
  ctx.fillRect(0, 0, W, H);

  // Diagonal dark obsidian right frame for crisp human cutout
  ctx.fillStyle = '#0D1D28';
  ctx.beginPath();
  ctx.moveTo(W * 0.56, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(W * 0.48, H);
  ctx.closePath();
  ctx.fill();

  // Sharp entrepreneur studio portrait on right
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(W * 0.56, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(W * 0.48, H);
  ctx.closePath();
  ctx.clip();
  drawCover(ctx, primaryImg, W * 0.48, 0, W * 0.52, H, 0.5, 0.2, 1.0 + 0.04 * Math.sin(p * Math.PI));
  ctx.restore();

  // Floating 3D rocket sticker accent on corner seam
  if (secondaryImg) {
    ctx.save();
    const rx = W * 0.52;
    const ry = 135 + floatY;
    ctx.beginPath();
    ctx.arc(rx, ry, 58, 0, Math.PI * 2);
    ctx.fillStyle = '#071636';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.clip();
    drawCover(ctx, secondaryImg, rx - 58, ry - 58, 116, 116, 0.5, 0.5, 1.15);
    ctx.restore();
  }

  // Logo sticker top-left
  drawLogoBadge(ctx, logo, 58, 52, 1.08, true);

  // Big bold billboard headline left
  ctx.fillStyle = '#111C28';
  ctx.font = '800 24px "Outfit", sans-serif';
  ctx.fillText(spec.kicker.toUpperCase(), 58, 152);

  const ytLines = opts.customHeadline.trim()
    ? wrapCanvasText(ctx, opts.customHeadline.trim().toUpperCase(), 540).slice(0, 3)
    : [spec.headlineLine1, spec.headlineLine2, spec.headlineLine3 || ''].filter(Boolean);

  let yty = 192 + Math.round((1 - easeOut) * 20);
  ytLines.forEach((line, idx) => {
    ctx.font = '900 84px "Outfit", sans-serif';
    ctx.fillStyle = idx === 0 ? '#0F172A' : '#147D73';
    if (idx === 1) ctx.fillStyle = '#0F172A';
    if (idx === 2) ctx.fillStyle = '#0D5E57';
    ctx.fillText(line, 58, yty);
    yty += 88;
  });

  // Crimson callout chevron ribbon
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.moveTo(58, yty + 22);
  ctx.lineTo(480, yty + 22);
  ctx.lineTo(452, yty + 86);
  ctx.lineTo(58, yty + 86);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 28px "Outfit", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    opts.mode === 'howto' ? '3 EASY STEPS INSIDE →' : spec.ctaLabel,
    80,
    yty + 54
  );

  // Bottom dark anchor strip
  ctx.fillStyle = '#111C28';
  ctx.fillRect(0, H - 68, W, 68);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "Outfit", sans-serif';
  ctx.fillText(
    opts.mode === 'howto'
      ? spec.howItWorks.map((s) => `${s.step}. ${s.title}`).join('   ·   ')
      : `${spec.subheadline}   ·   ${opts.countdownLabel.toUpperCase()}`,
    58,
    H - 34
  );
}

/** Live React preview matching each of the 5 bespoke designer styles */
function LivePosterPreview({
  spec,
  countdownLabel,
  customHeadline,
  mode,
  isPlaying,
}: {
  spec: PlatformCampaignSpec;
  countdownLabel: string;
  customHeadline: string;
  mode: FlyerMode;
  isPlaying: boolean;
}) {
  const headline = customHeadline.trim();

  // 1. TIKTOK: Layered 3D Story Flyer (Reference 4)
  if (spec.styleId === 'story_card_rocket') {
    const lines = headline
      ? [headline]
      : [spec.headlineLine1, spec.headlineLine2, spec.headlineLine3 || ''].filter(Boolean);

    return (
      <div
        className="relative aspect-[9/16] w-full max-w-[340px] overflow-hidden rounded-[16px] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)]"
        style={{
          background: 'linear-gradient(155deg, #041229 0%, #07224C 52%, #041026 100%)',
        }}
      >
        {/* Subtle blueprint grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-10"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
        />
        {/* Teal light glow */}
        <div
          className="pointer-events-none absolute inset-x-0 top-[60%] h-24 opacity-45 blur-xl"
          style={{ background: 'linear-gradient(90deg, transparent, #14B8A6, transparent)' }}
        />

        {/* Top header */}
        <div className="relative z-10 flex items-center justify-between px-4 pt-4">
          <div className="inline-flex items-center gap-1.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[#147D73] p-1">
              <img src={LOGO_URL} alt="Sticksmartix" className="h-full w-full object-contain" />
            </span>
            <span style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[13px] font-bold text-white">
              sticksmartix
            </span>
          </div>
          <span className="text-[9px] font-bold tracking-[0.06em] text-[#5EEAD4] uppercase">
            {countdownLabel}
          </span>
        </div>

        {/* White curved main card */}
        <div className="absolute left-[11%] right-[6%] top-[13%] h-[53%] rounded-[24px] bg-white p-4 pl-[20%] shadow-2xl">
          <p className="pt-8 text-[9px] font-medium text-slate-500">{spec.footerWeb}</p>
          <div className={`mt-1.5 ${isPlaying ? 'animate-launch-rise' : ''}`}>
            {lines.map((line, i) => (
              <p
                key={`${line}-${i}`}
                style={{ fontFamily: "'Outfit', sans-serif" }}
                className={`text-[21px] font-extrabold leading-[22px] tracking-[-0.02em] ${
                  i === 0 ? 'text-[#0D9488]' : 'text-[#17212F]'
                }`}
              >
                {line}
              </p>
            ))}
          </div>
          <p className="mt-2 text-[9px] leading-[13px] text-slate-600">{spec.subheadline}</p>
          <span className="mt-3 inline-flex rounded-full bg-[#0D9488] px-3 py-1 text-[9px] font-bold text-white">
            {spec.ctaLabel} →
          </span>
        </div>

        {/* Top-right Kickstart 7-day ribbon */}
        <div
          className="absolute right-[4%] top-[11.5%] z-20 rounded-[14px] px-3 py-2 text-center shadow-lg"
          style={{ background: 'linear-gradient(135deg, #0EA5E9, #147D73)' }}
        >
          <p className="text-[8px] font-semibold text-sky-100">Kickstart Free</p>
          <p style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[16px] font-extrabold leading-tight text-white">
            7 DAYS
          </p>
        </div>

        {/* Attached lower blue/teal features card */}
        <div
          className="absolute left-[6%] right-[28%] top-[55%] bottom-[13%] z-10 rounded-[22px] p-4 shadow-xl"
          style={{ background: 'linear-gradient(160deg, #0D9488, #0F5C9E)' }}
        >
          <span className="inline-block rounded-full bg-white px-2.5 py-0.5 text-[8px] font-extrabold text-[#0F766E]">
            {mode === 'howto' ? 'HOW IT WORKS' : "WHAT'S COMING"}
          </span>
          <ul className="mt-2.5 space-y-1.5 text-[9.5px] leading-[12.5px] font-medium text-white">
            {(mode === 'howto'
              ? spec.howItWorks.map((s) => `${s.step}. ${s.title}: ${s.note}`)
              : spec.comingHighlights
            ).map((txt) => (
              <li key={txt}>• {txt}</li>
            ))}
          </ul>
          <p className="mt-3 text-[8px] text-teal-100">Ready for launch</p>
          <p style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[11px] font-extrabold text-white">
            {spec.footerWeb}
          </p>
        </div>

        {/* Floating 3D rocket circle badge breaking the left edge */}
        <div
          className={`absolute left-[2%] top-[28%] z-30 h-[96px] w-[96px] overflow-hidden rounded-full border-[3px] border-[#5EEAD4] bg-[#071636] shadow-[0_12px_28px_rgba(0,0,0,0.5)] ${
            isPlaying ? 'animate-sticker-float' : ''
          }`}
        >
          <img
            src={spec.imageSrc}
            alt="3D rocket"
            className="h-full w-full scale-110 object-cover"
          />
        </div>

        {/* Bottom right 7-day callout */}
        <div className="absolute bottom-[13%] right-[6%] text-right">
          <p className="text-[9px] font-bold text-slate-300">FREE TRIAL</p>
          <p style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[20px] font-extrabold leading-none text-white">
            7 DAY
          </p>
        </div>
      </div>
    );
  }

  // 2. INSTAGRAM: 3D Rocket Launching from Laptop (Reference 2)
  if (spec.styleId === 'teal_rocket_laptop') {
    const lines = headline ? [headline.toUpperCase()] : [spec.headlineLine1, spec.headlineLine2];
    return (
      <div className="relative aspect-square w-full max-w-[460px] overflow-hidden rounded-[14px] shadow-2xl">
        <img
          src={spec.imageSrc}
          alt="3D rocket launching from laptop"
          className={`h-full w-full object-cover ${isPlaying ? 'animate-ken-burns' : ''}`}
          style={{ objectPosition: '35% 50%' }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(13,62,61,0) 40%, rgba(13,62,61,0.45) 75%, rgba(13,62,61,0.68) 100%)',
          }}
        />
        <div className="absolute right-4 top-4 inline-flex items-center gap-1.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[#147D73] p-1">
            <img src={LOGO_URL} alt="Sticksmartix" className="h-full w-full object-contain" />
          </span>
          <span style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[14px] font-bold text-white">
            sticksmartix
          </span>
        </div>

        <div className={`absolute right-5 top-[25%] w-[48%] ${isPlaying ? 'animate-launch-rise' : ''}`}>
          <p className="text-[10px] font-bold tracking-[0.06em] text-teal-100 uppercase">
            {countdownLabel}
          </p>
          <div className="mt-1">
            {lines.map((line, i) => (
              <p
                key={`${line}-${i}`}
                style={{ fontFamily: "'Outfit', sans-serif" }}
                className={`text-[26px] leading-[28px] font-extrabold tracking-[-0.02em] sm:text-[34px] sm:leading-[35px] ${
                  i === lines.length - 1 ? 'text-[#4ADE9E]' : 'text-white'
                }`}
              >
                {line}
              </p>
            ))}
          </div>
          <p className="mt-2 text-[10px] font-semibold leading-[14px] text-teal-50/95 sm:text-[11px]">
            {mode === 'howto'
              ? spec.howItWorks.map((s) => `${s.step}. ${s.title}`).join(' · ')
              : spec.subheadline}
          </p>
          <span className="mt-3 inline-flex rounded-[7px] bg-[#2DD4A0] px-3.5 py-1.5 text-[11px] font-extrabold text-[#0B2E2B]">
            {spec.ctaLabel}
          </span>
        </div>

        <div className="absolute inset-x-4 bottom-3 flex items-center justify-between text-[10px] font-semibold text-white/95">
          <span>{spec.footerWeb}</span>
          <span>{spec.footerContact}</span>
        </div>
      </div>
    );
  }

  // 3. TWITTER / X: Highway Billboard Mockup (Reference 3)
  if (spec.styleId === 'highway_billboard') {
    const bbHeadline = (headline || spec.headlineLine1).toUpperCase();
    return (
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[12px] shadow-2xl">
        <img
          src={spec.imageSrc}
          alt="Outdoor highway billboard"
          className={`h-full w-full object-cover ${isPlaying ? 'animate-ken-burns' : ''}`}
        />

        {/* Snapped directly into the blank steel billboard panel */}
        <div
          className="absolute overflow-hidden"
          style={{
            left: '20.4%',
            top: '22.4%',
            width: '59.3%',
            height: '30.6%',
            background: 'linear-gradient(115deg, #F5B82E 0%, #FDE047 58%, #111C28 58%, #111C28 100%)',
          }}
        >
          {/* Portrait left */}
          {spec.secondaryImageSrc && (
            <img
              src={spec.secondaryImageSrc}
              alt="Shop owner"
              className="absolute bottom-0 left-0 h-full w-[27%] object-cover object-top"
            />
          )}

          {/* Center headline */}
          <div className="absolute left-[29%] top-[10%] w-[42%]">
            <p className="text-[6px] font-bold tracking-[0.06em] text-slate-900 uppercase sm:text-[8px]">
              {spec.kicker}
            </p>
            <p
              style={{ fontFamily: "'Outfit', sans-serif" }}
              className="truncate text-[11px] font-black leading-none text-slate-900 sm:text-[18px]"
            >
              {bbHeadline}
            </p>
            <p
              style={{ fontFamily: "'Outfit', sans-serif" }}
              className="text-[10px] font-black leading-tight text-[#147D73] sm:text-[16px]"
            >
              STICKSMARTIX
            </p>
            <span
              className="mt-1 inline-block bg-[#DC2626] px-1.5 py-0.5 text-[6px] font-extrabold text-white sm:text-[8px]"
              style={{ clipPath: 'polygon(0 0, 100% 0, 92% 100%, 0 100%)' }}
            >
              {spec.ctaLabel}
            </span>
          </div>

          {/* Right logo zone */}
          <div className="absolute right-[3%] top-[20%] text-left">
            <div className="inline-flex items-center gap-1">
              <span className="flex h-4 w-4 items-center justify-center rounded-[3px] bg-[#147D73] p-0.5 sm:h-5 sm:w-5">
                <img src={LOGO_URL} alt="" className="h-full w-full object-contain" />
              </span>
              <span style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[8px] font-bold text-white sm:text-[12px]">
                sticksmartix
              </span>
            </div>
            <p className="mt-1 text-[5px] font-bold text-[#5EEAD4] sm:text-[7px]">VOICE + CHARTS</p>
          </div>

          {/* Bottom dark strip */}
          <div className="absolute inset-x-0 bottom-0 bg-[#17212F] py-0.5 text-center text-[5px] font-bold tracking-[0.04em] text-white sm:text-[7.5px]">
            STICKSMARTIX · YORUBA, PIDGIN &amp; ENGLISH · {countdownLabel.toUpperCase()}
          </div>
        </div>
      </div>
    );
  }

  // 4. FACEBOOK: Illustrated Cream Poster + Teal Blocks (Reference 1)
  if (spec.styleId === 'illustrated_poster') {
    const lines = headline
      ? [headline.toUpperCase()]
      : [spec.headlineLine1, spec.headlineLine2];
    return (
      <div className="relative flex aspect-[4/3] w-full max-w-[540px] flex-col items-center justify-center overflow-hidden rounded-[12px] bg-[#0F9B8E] p-4 shadow-2xl sm:p-6">
        <p className="mb-2 text-[9px] font-bold tracking-[0.06em] text-teal-50 uppercase sm:text-[10px]">
          Sticksmartix Launch Flyer · {countdownLabel}
        </p>
        <div className="relative flex h-full w-full flex-col items-center overflow-hidden rounded-[10px] bg-[#FDF3E7] shadow-xl">
          <img
            src={spec.imageSrc}
            alt="Illustrated Nigerian shop owners celebrating"
            className={`h-full w-full object-cover object-bottom ${isPlaying ? 'animate-ken-burns' : ''}`}
          />
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[56%]"
            style={{ background: 'linear-gradient(180deg, #FDF3E7 0%, #FDF3E7 78%, rgba(253,243,231,0) 100%)' }}
          />
          <div className={`absolute inset-x-4 top-3 flex flex-col items-center text-center sm:top-4 ${isPlaying ? 'animate-launch-rise' : ''}`}>
            <div className="mb-2 inline-flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[#147D73] p-0.5">
                <img src={LOGO_URL} alt="Sticksmartix" className="h-full w-full object-contain" />
              </span>
              <span style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[12px] font-bold text-[#17212F]">
                sticksmartix
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              {lines.map((line, i) => (
                <span
                  key={`${line}-${i}`}
                  style={{ fontFamily: "'Outfit', sans-serif" }}
                  className="inline-block bg-[#0D9488] px-3 py-0.5 text-[20px] font-black leading-tight tracking-[0.01em] text-white sm:text-[28px]"
                >
                  {line}
                </span>
              ))}
            </div>
            <p style={{ fontFamily: "'Outfit', sans-serif" }} className="mt-1.5 text-[12px] font-extrabold text-[#17212F] sm:text-[14px]">
              {spec.ctaLabel}
            </p>
            <p className="mt-0.5 max-w-[380px] text-[8.5px] leading-[11.5px] text-slate-600 sm:text-[9.5px]">
              {mode === 'howto'
                ? spec.howItWorks.map((s) => `${s.step}. ${s.title}`).join(' · ')
                : spec.subheadline}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 5. YOUTUBE: Bold Yellow Promo Billboard Thumbnail
  const ytLines = headline
    ? [headline.toUpperCase()]
    : [spec.headlineLine1, spec.headlineLine2, spec.headlineLine3 || ''].filter(Boolean);
  return (
    <div
      className="relative aspect-[16/9] w-full overflow-hidden rounded-[12px] shadow-2xl"
      style={{ background: 'linear-gradient(115deg, #FACC15 0%, #F59E0B 56%, #0D1D28 56%, #0D1D28 100%)' }}
    >
      {/* Portrait right angled */}
      <div
        className="absolute inset-y-0 right-0 w-[52%] overflow-hidden bg-[#0D1D28]"
        style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 100%, 0 100%)' }}
      >
        <img
          src={spec.imageSrc}
          alt="Confident Nigerian business owner"
          className={`h-full w-full object-cover object-top ${isPlaying ? 'animate-ken-burns' : ''}`}
        />
      </div>

      {/* Floating 3D rocket seal */}
      {spec.secondaryImageSrc && (
        <div
          className={`absolute left-[48%] top-[10%] z-20 h-12 w-12 overflow-hidden rounded-full border-2 border-white bg-[#071636] shadow-xl sm:h-16 sm:w-16 ${
            isPlaying ? 'animate-sticker-float' : ''
          }`}
        >
          <img src={spec.secondaryImageSrc} alt="" className="h-full w-full scale-110 object-cover" />
        </div>
      )}

      {/* Left bold headline stack */}
      <div className={`absolute left-4 top-4 bottom-10 flex w-[50%] flex-col justify-center sm:left-6 ${isPlaying ? 'animate-launch-rise' : ''}`}>
        <div className="mb-2 inline-flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[#147D73] p-0.5">
            <img src={LOGO_URL} alt="Sticksmartix" className="h-full w-full object-contain" />
          </span>
          <span style={{ fontFamily: "'Outfit', sans-serif" }} className="text-[12px] font-bold text-[#17212F]">
            sticksmartix
          </span>
        </div>
        <p className="text-[9px] font-extrabold tracking-[0.06em] text-slate-900 uppercase sm:text-[10px]">
          {spec.kicker}
        </p>
        <div className="mt-0.5">
          {ytLines.map((line, i) => (
            <p
              key={`${line}-${i}`}
              style={{ fontFamily: "'Outfit', sans-serif" }}
              className={`text-[22px] font-black leading-[22px] tracking-[-0.02em] sm:text-[34px] sm:leading-[33px] ${
                i === 2 ? 'text-[#0D5E57]' : 'text-[#0F172A]'
              }`}
            >
              {line}
            </p>
          ))}
        </div>
        <span
          className="mt-2.5 inline-block w-fit bg-[#DC2626] px-3 py-1 text-[9px] font-extrabold text-white sm:text-[11px]"
          style={{ clipPath: 'polygon(0 0, 100% 0, 93% 100%, 0 100%)' }}
        >
          {mode === 'howto' ? '3 EASY STEPS INSIDE →' : spec.ctaLabel}
        </span>
      </div>

      {/* Bottom dark anchor bar */}
      <div className="absolute inset-x-0 bottom-0 bg-[#111C28] px-4 py-1.5 text-[9px] font-bold tracking-[0.03em] text-white sm:px-6 sm:text-[10px]">
        {mode === 'howto'
          ? spec.howItWorks.map((s) => `${s.step}. ${s.title}`).join(' · ')
          : `${spec.subheadline} · ${countdownLabel.toUpperCase()}`}
      </div>
    </div>
  );
}

export function LaunchCampaignStudio() {
  const { showToast } = useToast();
  const [activeId, setActiveId] = useState<SocialPlatformId>('tiktok');
  const [flyerMode, setFlyerMode] = useState<FlyerMode>('banner');
  const [daysUntilLaunch, setDaysUntilLaunch] = useState('3');
  const [customHeadlines, setCustomHeadlines] = useState<Partial<Record<SocialPlatformId, string>>>({});
  const [isPlaying, setIsPlaying] = useState(true);
  const [motionKey, setMotionKey] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);

  const spec =
    LAUNCH_CAMPAIGN_SPECS.find((s) => s.id === activeId) ?? LAUNCH_CAMPAIGN_SPECS[0];

  const countdownLabel =
    Number(daysUntilLaunch) === 0
      ? 'Launching today'
      : Number(daysUntilLaunch) === 1
      ? 'Launching tomorrow'
      : `Launching in ${daysUntilLaunch || '3'} days`;

  const customHeadline = customHeadlines[spec.id] ?? '';

  const copyText = useCallback(
    async (text: string, fieldKey: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedField(fieldKey);
        showToast({ variant: 'success', title: `${label} copied` });
        window.setTimeout(() => {
          setCopiedField((prev) => (prev === fieldKey ? null : prev));
        }, 1800);
      } catch {
        showToast({ variant: 'error', title: 'Could not copy to clipboard' });
      }
    },
    [showToast]
  );

  useEffect(() => {
    setMotionKey((k) => k + 1);
  }, [activeId, flyerMode]);

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const [primary, secondary, logo] = await Promise.all([
        loadImage(spec.imageSrc),
        spec.secondaryImageSrc ? loadImage(spec.secondaryImageSrc).catch(() => null) : Promise.resolve(null),
        loadImage(LOGO_URL).catch(() => null),
      ]);
      const canvas = document.createElement('canvas');
      canvas.width = spec.exportWidth;
      canvas.height = spec.exportHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported.');

      renderPosterCanvas(ctx, spec, primary, secondary, logo, {
        countdownLabel,
        customHeadline,
        mode: flyerMode,
        progress: 1,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png', 1)
      );
      if (!blob) throw new Error('PNG export failed.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sticksmartix-${spec.id}-${flyerMode}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showToast({
        variant: 'success',
        title: `${spec.name} ${flyerMode === 'banner' ? 'poster' : 'flyer'} downloaded`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Export failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingPng(false);
    }
  };

  const handleExportMotionClip = async () => {
    setExportingVideo(true);
    try {
      if (typeof MediaRecorder === 'undefined') {
        throw new Error('This browser does not support video export. Download the PNG poster instead.');
      }
      const [primary, secondary, logo] = await Promise.all([
        loadImage(spec.imageSrc),
        spec.secondaryImageSrc ? loadImage(spec.secondaryImageSrc).catch(() => null) : Promise.resolve(null),
        loadImage(LOGO_URL).catch(() => null),
      ]);
      const canvas = document.createElement('canvas');
      const scaleDown = Math.max(spec.exportWidth, spec.exportHeight) > 1280 ? 0.75 : 1;
      canvas.width = Math.round(spec.exportWidth * scaleDown);
      canvas.height = Math.round(spec.exportHeight * scaleDown);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not available.');

      const streamFn = (canvas as HTMLCanvasElement & { captureStream?: (fps: number) => MediaStream })
        .captureStream;
      if (typeof streamFn !== 'function') {
        throw new Error('Video export unavailable here. Download the PNG poster instead.');
      }

      const stream = streamFn.call(canvas, 30);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_500_000 })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mime || 'video/webm' }));
        };
      });

      recorder.start();
      const durationMs = 4500;
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          const progress = Math.min(1, (now - startTime) / durationMs);
          ctx.save();
          ctx.scale(scaleDown, scaleDown);
          renderPosterCanvas(ctx, spec, primary, secondary, logo, {
            countdownLabel,
            customHeadline,
            mode: flyerMode,
            progress,
          });
          ctx.restore();
          if (progress < 1) {
            requestAnimationFrame(tick);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(tick);
      });

      recorder.stop();
      const blob = await done;
      stream.getTracks().forEach((t) => t.stop());

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sticksmartix-${spec.id}-motion-${flyerMode}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showToast({
        variant: 'success',
        title: `${spec.name} motion clip downloaded`,
        description: '4.5-second animated WebM video ready to post.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Motion export unavailable',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingVideo(false);
    }
  };

  const fullPostPack = [
    `PLATFORM: ${spec.name} (${spec.styleName})`,
    `TITLE: ${spec.postTitle}`,
    '',
    `CAPTION:\n${spec.postCaption}`,
    '',
    `DESCRIPTION:\n${spec.postDescription}`,
    '',
    `TAGS: ${spec.postTags.join(' ')}`,
  ].join('\n');

  const [downloadingFlyerId, setDownloadingFlyerId] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingVideoId, setDownloadingVideoId] = useState<string | null>(null);

  const handleDownloadVideo = async (video: { id: string; title: string; src: string; filename: string }) => {
    setDownloadingVideoId(video.id);
    try {
      const candidates = [
        video.src,
        `/api/v1/assets/download?file=${encodeURIComponent(`videos/${video.filename}`)}`,
      ];
      let validBlob: Blob | null = null;
      for (const url of candidates) {
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) continue;
          const ct = (res.headers.get('content-type') ?? '').toLowerCase();
          if (ct.includes('text/html')) continue;
          const blob = await res.blob();
          const blobType = (blob.type ?? '').toLowerCase();
          if (blobType.includes('text/html') || blob.size < 10_000) continue;
          validBlob = blob.type ? blob : new Blob([blob], { type: 'video/mp4' });
          break;
        } catch {
          // Try next download candidate
        }
      }
      if (!validBlob) {
        throw new Error(
          'The video file is not available on this URL yet. Push the latest update to GitHub so Vercel serves the new MP4 files, or download from your preview link.'
        );
      }
      triggerBlobDownload(validBlob, video.filename);
      showToast({
        variant: 'success',
        title: `Downloaded ${video.title}`,
        description: video.filename,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'MP4 download unavailable',
        description:
          err instanceof Error
            ? err.message
            : 'Please try again in a moment.',
      });
    } finally {
      setDownloadingVideoId(null);
    }
  };

  const handleDownloadReadyFlyer = async (flyer: ReadyLaunchFlyer) => {
    setDownloadingFlyerId(flyer.id);
    try {
      const res = await fetch(flyer.imageSrc);
      if (!res.ok) throw new Error('Could not fetch flyer image.');
      const blob = await res.blob();
      triggerBlobDownload(blob, flyer.filename);
      showToast({
        variant: 'success',
        title: `Downloaded ${flyer.title}`,
        description: flyer.filename,
      });
    } catch {
      showToast({
        variant: 'error',
        title: 'Download failed',
        description: 'Please try again in a moment.',
      });
    } finally {
      setDownloadingFlyerId(null);
    }
  };

  const handleDownloadAllReadyFlyers = async () => {
    setDownloadingZip(true);
    try {
      const entries = await Promise.all(
        READY_LAUNCH_FLYERS.map(async (flyer) => {
          const res = await fetch(flyer.imageSrc);
          if (!res.ok) throw new Error(`Could not fetch ${flyer.title}`);
          return {
            name: flyer.filename,
            data: new Uint8Array(await res.arrayBuffer()),
          };
        })
      );
      const zipBlob = buildZipBlob(entries);
      triggerBlobDownload(zipBlob, 'sticksmartix-launch-flyers.zip');
      showToast({
        variant: 'success',
        title: 'All 6 flyers downloaded',
        description: 'Saved as sticksmartix-launch-flyers.zip',
      });
    } catch {
      showToast({
        variant: 'error',
        title: 'ZIP export failed',
        description: 'Try downloading the flyers individually.',
      });
    } finally {
      setDownloadingZip(false);
    }
  };

  const nowLiveFlyers = READY_LAUNCH_FLYERS.filter((f) => f.group === 'now_live');
  const countdownFlyers = READY_LAUNCH_FLYERS.filter((f) => f.group === 'countdown');
  const launchDayFlyers = READY_LAUNCH_FLYERS.filter((f) => f.group === 'launch_day');

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[12px] font-semibold text-[var(--accent)]">
            Admin only · Launch day pack
          </p>
          <h1
            style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
            className="mt-1 text-[24px] leading-[30px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[28px] sm:leading-[34px]"
          >
            Sticksmartix Launch Studio
          </h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-[19px] text-[var(--text-secondary)]">
            Download your {READY_LAUNCH_FLYERS.length} ready-to-post launch flyers below (including the new We Are Live set with sticksmartix.app), or customize the campaign posters underneath.
          </p>
        </div>

        <Button
          variant="primary"
          loading={downloadingZip}
          leftIcon={<Download className="h-4 w-4" />}
          onClick={() => void handleDownloadAllReadyFlyers()}
        >
          Download all {READY_LAUNCH_FLYERS.length} flyers (.zip)
        </Button>
      </div>

      {/* Screen-Recorded User Help Videos (Pure Nigerian English) */}
      <section className="space-y-4 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-[var(--text-primary)]">
              <Film className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              User Walkthrough Videos (Pure Nigerian English)
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              Real screen recordings of the live site with Nigerian English voiceover (no Pidgin) and captions. Play or download to send directly to customers.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[
            {
              id: 'expenses-guide',
              title: 'Where Expenses Are Deducted From',
              duration: '1:13',
              description:
                'Shows step by step that recording an expense does not reduce shelf stock, and clearly points out Goods remaining minus Expenses, Cash at hand, Money left, and Profit in Reports.',
              src: '/videos/sticksmartix-expenses-guide.mp4',
              filename: 'sticksmartix-expenses-guide.mp4',
            },
            {
              id: 'restock-guide',
              title: 'How to Restock Sold Goods (10 to 9 to 10)',
              duration: '1:28',
              description:
                'Real example using Samsung Galaxy A15 phones: sells 1 (10 drops to 9), explains why Edit product hides quantity, then uses Receive stock to add 1 bought phone back to 10 pieces (plus Adjust stock).',
              src: '/videos/sticksmartix-restock-guide.mp4',
              filename: 'sticksmartix-restock-guide.mp4',
            },
          ].map((vid) => (
            <div
              key={vid.id}
              className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)]"
            >
              <div className="aspect-video w-full bg-[#0F1716]">
                <video
                  src={vid.src}
                  controls
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {vid.title}
                    </h3>
                    <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {vid.duration}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-[18px] text-[var(--text-secondary)]">
                    {vid.description}
                  </p>
                </div>
                <Button
                  variant="primary"
                  loading={downloadingVideoId === vid.id}
                  leftIcon={<Download className="h-4 w-4" />}
                  onClick={() => void handleDownloadVideo(vid)}
                  className="w-full"
                >
                  Download MP4
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Ready-to-Post Countdown & Launch Day Flyers */}
      <section className="space-y-6 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="space-y-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              We Are Live: Here To Stay (sticksmartix.app)
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Your flagship official launch flyers in 3:4 Portrait, 1:1 Square, and 9:16 Story formats.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {nowLiveFlyers.map((flyer) => (
              <div
                key={flyer.id}
                className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)]"
              >
                <div className="flex h-64 items-center justify-center bg-[var(--surface-muted)] p-3">
                  <img
                    src={flyer.imageSrc}
                    alt={flyer.title}
                    className="max-h-full w-auto rounded-[6px] object-contain shadow-sm"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                  <div>
                    <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {flyer.title}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {flyer.format} · {flyer.recommendedFor}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={downloadingFlyerId === flyer.id}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownloadReadyFlyer(flyer)}
                  >
                    Download flyer
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t border-[var(--border)] pt-5">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Hour-countdown flyers (no clock time)
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Post in order leading up to launch: 24 hours, 06 hours, and 1 hour left.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {countdownFlyers.map((flyer) => (
              <div
                key={flyer.id}
                className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)]"
              >
                <div className="flex h-64 items-center justify-center bg-[var(--surface-muted)] p-3">
                  <img
                    src={flyer.imageSrc}
                    alt={flyer.title}
                    className="max-h-full w-auto rounded-[6px] object-contain shadow-sm"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                  <div>
                    <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {flyer.title}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {flyer.format} · {flyer.recommendedFor}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={downloadingFlyerId === flyer.id}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownloadReadyFlyer(flyer)}
                  >
                    Download flyer
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t border-[var(--border)] pt-5">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Launch day flyers (12:30 PM)
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              High-resolution posters ready for Instagram, Facebook, X, TikTok, and WhatsApp.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {launchDayFlyers.map((flyer) => (
              <div
                key={flyer.id}
                className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--app-bg)]"
              >
                <div className="flex h-64 items-center justify-center bg-[var(--surface-muted)] p-3">
                  <img
                    src={flyer.imageSrc}
                    alt={flyer.title}
                    className="max-h-full w-auto rounded-[6px] object-contain shadow-sm"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                  <div>
                    <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {flyer.title}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {flyer.format} · {flyer.recommendedFor}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={downloadingFlyerId === flyer.id}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownloadReadyFlyer(flyer)}
                  >
                    Download flyer
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-5">
        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
          Customizable poster studio (earlier designs)
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <span>Days to launch</span>
            <input
              type="number"
              min="0"
              max="60"
              value={daysUntilLaunch}
              onChange={(e) => setDaysUntilLaunch(e.target.value)}
              className="min-h-[38px] w-16 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-center text-[13px] font-semibold tabular-nums text-[var(--text-primary)]"
            />
          </label>

          <div className="inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--surface)] p-0.5">
            <button
              type="button"
              onClick={() => setFlyerMode('banner')}
              className={`min-h-[34px] rounded-[7px] px-3 text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                flyerMode === 'banner'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Promo poster
            </button>
            <button
              type="button"
              onClick={() => setFlyerMode('howto')}
              className={`min-h-[34px] rounded-[7px] px-3 text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                flyerMode === 'howto'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              How-to flyer
            </button>
          </div>
        </div>
      </div>

      {/* Platform Selector Strip */}
      <div
        role="tablist"
        aria-label="Social media platforms"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {LAUNCH_CAMPAIGN_SPECS.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveId(item.id)}
              className={`min-h-[40px] shrink-0 rounded-[9px] border px-4 text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-pale)] font-semibold text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.name} · {item.styleName}
            </button>
          );
        })}
      </div>

      {/* Main Split Studio Stage */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">{spec.name}</strong> · {spec.formatLabel}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(true);
                  setMotionKey((k) => k + 1);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Replay
              </button>
            </div>
          </div>

          <div className="flex justify-center rounded-[14px] border border-[var(--border)] bg-[#0E1621] p-4 sm:p-6">
            <div key={`${spec.id}-${flyerMode}-${motionKey}`} className="flex w-full justify-center">
              <LivePosterPreview
                spec={spec}
                countdownLabel={countdownLabel}
                customHeadline={customHeadline}
                mode={flyerMode}
                isPlaying={isPlaying}
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="studio-headline"
                className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Custom headline (leave blank for designed default)
              </label>
              <input
                id="studio-headline"
                type="text"
                value={customHeadline}
                placeholder={`${spec.headlineLine1} ${spec.headlineLine2}`.trim()}
                onChange={(e) =>
                  setCustomHeadlines((prev) => ({ ...prev, [spec.id]: e.target.value }))
                }
                className="min-h-[40px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 text-[13px] text-[var(--text-primary)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={exportingVideo}
                leftIcon={<Film className="h-4 w-4" />}
                onClick={() => void handleExportMotionClip()}
              >
                Export motion clip
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={exportingPng}
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => void handleDownloadPng()}
              >
                Download PNG
              </Button>
            </div>
          </div>
        </div>

        {/* Copy Pack Column */}
        <div className="space-y-4 xl:col-span-5">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  {spec.name} copy pack
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {spec.styleName} · Ready to post
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={
                  copiedField === 'all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />
                }
                onClick={() => void copyText(fullPostPack, 'all', `${spec.name} post pack`)}
              >
                {copiedField === 'all' ? 'Copied' : 'Copy all'}
              </Button>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] text-[13px]">
              <div className="py-3.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">Title</span>
                  <button
                    type="button"
                    onClick={() => void copyText(spec.postTitle, 'title', 'Title')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {copiedField === 'title' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedField === 'title' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="font-semibold text-[var(--text-primary)]">{spec.postTitle}</p>
              </div>

              <div className="py-3.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">Caption</span>
                  <button
                    type="button"
                    onClick={() => void copyText(spec.postCaption, 'caption', 'Caption')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {copiedField === 'caption' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedField === 'caption' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="leading-[20px] text-[var(--text-secondary)]">{spec.postCaption}</p>
              </div>

              <div className="py-3.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">Description</span>
                  <button
                    type="button"
                    onClick={() => void copyText(spec.postDescription, 'desc', 'Description')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {copiedField === 'desc' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedField === 'desc' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="whitespace-pre-line leading-[20px] text-[var(--text-secondary)]">
                  {spec.postDescription}
                </p>
              </div>

              <div className="pt-3.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">Tags</span>
                  <button
                    type="button"
                    onClick={() => void copyText(spec.postTags.join(' '), 'tags', 'Tags')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {copiedField === 'tags' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedField === 'tags' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-[12px] leading-[20px] text-[var(--accent)]">
                  {spec.postTags.join('  ·  ')}
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
              How users operate Sticksmartix
            </h3>
            <ul className="mt-2.5 space-y-2 text-[13px] text-[var(--text-secondary)]">
              {spec.howItWorks.map((st) => (
                <li key={st.step} className="flex items-start gap-2.5">
                  <span className="font-mono text-[11px] font-semibold text-[var(--accent)] pt-0.5">
                    {st.step}
                  </span>
                  <span>
                    <strong className="font-semibold text-[var(--text-primary)]">{st.title}:</strong>{' '}
                    {st.note}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* All 5 Reference-Matched Designs Contact Sheet */}
      <div className="space-y-3 pt-2">
        <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
          All 5 redesigned campaign posters
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {LAUNCH_CAMPAIGN_SPECS.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveId(item.id)}
                className={`group overflow-hidden rounded-[11px] border bg-[var(--surface)] text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="relative h-36 w-full overflow-hidden bg-[#0F1824]">
                  <img
                    src={item.imageSrc}
                    alt={`${item.name} ${item.styleName}`}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: 'linear-gradient(180deg, rgba(13,21,31,0.12) 0%, rgba(13,21,31,0.82) 100%)',
                    }}
                  />
                  <p className="absolute inset-x-2.5 bottom-2 text-[12px] font-semibold text-white">
                    {item.name}
                  </p>
                </div>
                <div className="p-2.5">
                  <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                    {item.styleName}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-[var(--text-tertiary)]">
                    {item.exportWidth} × {item.exportHeight} px
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
