import React, { useMemo, useState } from 'react';
import { formatKobo } from '../utils/money';

export interface DonutSlice {
  id: string;
  label: string;
  value: number; // integer kobo (or positive count when unit='count')
  color: string;
  note?: string;
}

export interface ComparisonBarItem {
  id: string;
  label: string;
  value: number; // integer kobo (can be negative for loss/deficit)
  color: string;
  prefix?: '+' | '−' | '=' | '';
  detail?: string;
  sublabel?: string;
}

export interface GroupedBarBucket {
  id: string;
  label: string;
  primary: number;
  secondary?: number;
  meta?: string;
}

/**
 * Curated Sticksmartix analytical palette (distinct, warm-neutral friendly, no neon AI purple)
 */
export const CHART_PALETTE = [
  '#147D73', // Deep Teal
  '#17212F', // Ledger Ink
  '#B87419', // Warm Ochre / Amber
  '#3267A8', // Steel Blue
  '#C2413B', // Brick Crimson
  '#2FA094', // Seafoam Teal
  '#5E6C80', // Cool Slate
  '#7A5B3E', // Espresso Bronze
] as const;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeRingArc(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = Math.min(endAngle - startAngle, 359.99);
  const adjustedEnd = startAngle + sweep;
  const largeArc = sweep > 180 ? 1 : 0;

  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, adjustedEnd);
  const p3 = polarToCartesian(cx, cy, rInner, adjustedEnd);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function formatAxisCompact(kobo: number, currency: string): string {
  const abs = Math.abs(kobo) / 100;
  const sym = currency === 'NGN' ? '₦' : `${currency} `;
  const sign = kobo < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${Math.round(abs / 1_000)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

/**
 * Interactive Donut / Pie Chart with smooth hover/tap slice emphasis,
 * center focal figure, and clean unboxed legend list.
 */
export function InteractiveDonutChart({
  slices,
  currency,
  centerLabel,
  centerValue,
  emptyText = 'No figures recorded for this period yet.',
  unit = 'money',
  onSliceClick,
  size = 196,
  layout = 'responsive',
}: {
  slices: DonutSlice[];
  currency: string;
  centerLabel: string;
  centerValue?: string;
  emptyText?: string;
  unit?: 'money' | 'count';
  onSliceClick?: (sliceId: string) => void;
  size?: number;
  layout?: 'responsive' | 'stacked';
}) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const positiveSlices = useMemo(
    () => slices.filter((s) => s.value > 0),
    [slices]
  );
  const total = useMemo(
    () => positiveSlices.reduce((sum, s) => sum + s.value, 0),
    [positiveSlices]
  );

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    let angle = 0;
    const gap = positiveSlices.length > 1 ? 1.6 : 0;
    return positiveSlices.map((s) => {
      const share = s.value / total;
      const deg = share * 360;
      const start = angle + gap / 2;
      const end = Math.max(start + 0.5, angle + deg - gap / 2);
      angle += deg;
      return {
        ...s,
        pct: Math.round(share * 100),
        exactPct: (share * 100).toFixed(share * 100 < 10 && share * 100 > 0 ? 1 : 0),
        start,
        end,
      };
    });
  }, [positiveSlices, total]);

  const activeSlice = arcs.find((a) => a.id === activeId) ?? null;

  const formatVal = (val: number) =>
    unit === 'count' ? `${val}` : formatKobo(val, currency);

  const defaultCenterVal =
    centerValue ?? (unit === 'count' ? `${total}` : formatKobo(total, currency));

  if (total <= 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-6 text-center sm:flex-row sm:text-left sm:gap-5">
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: size, height: size }}
        >
          <svg viewBox="0 0 200 200" className="h-full w-full" aria-hidden="true">
            <circle
              cx="100"
              cy="100"
              r="72"
              fill="none"
              stroke="var(--surface-muted)"
              strokeWidth="28"
            />
            <circle
              cx="100"
              cy="100"
              r="72"
              fill="none"
              stroke="var(--border)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <span className="text-[11px] text-[var(--text-tertiary)]">{centerLabel}</span>
            <span className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
              {defaultCenterVal}
            </span>
          </div>
        </div>
        <p className="max-w-[240px] text-[13px] leading-[19px] text-[var(--text-secondary)]">
          {emptyText}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center gap-4 ${
        layout === 'responsive' ? 'sm:flex-row sm:items-center sm:gap-5' : ''
      }`}
    >
      <div
        className="relative max-w-full shrink-0 aspect-square"
        style={{ width: `min(100%, ${size}px)` }}
        onMouseLeave={() => setActiveId(null)}
      >
        <svg viewBox="0 0 200 200" className="h-full w-full overflow-visible" role="img" aria-label={centerLabel}>
          {arcs.map((arc) => {
            const isActive = activeId === arc.id;
            const isDimmed = activeId !== null && !isActive;
            const d = describeRingArc(
              100,
              100,
              isActive ? 90 : 84,
              isActive ? 54 : 56,
              arc.start,
              arc.end
            );
            return (
              <path
                key={arc.id}
                d={d}
                fill={arc.color}
                opacity={isDimmed ? 0.38 : 1}
                className="transition-[opacity,transform] duration-150 cursor-pointer"
                onMouseEnter={() => setActiveId(arc.id)}
                onFocus={() => setActiveId(arc.id)}
                onBlur={() => setActiveId(null)}
                onClick={() => {
                  setActiveId((prev) => (prev === arc.id ? null : arc.id));
                  onSliceClick?.(arc.id);
                }}
                tabIndex={0}
                role="button"
                aria-label={`${arc.label}: ${formatVal(arc.value)} (${arc.exactPct}%)`}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <span className="max-w-[96px] truncate text-[11px] font-medium text-[var(--text-secondary)]">
            {activeSlice ? activeSlice.label : centerLabel}
          </span>
          <span className="mt-0.5 max-w-[104px] truncate text-[16px] leading-[20px] font-semibold tabular-nums text-[var(--text-primary)]">
            {activeSlice ? formatVal(activeSlice.value) : defaultCenterVal}
          </span>
          {activeSlice && (
            <span className="mt-0.5 text-[11px] font-semibold tabular-nums text-[var(--accent)]">
              {activeSlice.exactPct}%
            </span>
          )}
        </div>
      </div>

      {/* Unboxed clean breakdown legend */}
      <div className="w-full min-w-0 flex-1 divide-y divide-[var(--border-subtle)]">
        {arcs.map((arc) => {
          const isActive = activeId === arc.id;
          return (
            <button
              key={arc.id}
              type="button"
              onMouseEnter={() => setActiveId(arc.id)}
              onMouseLeave={() => setActiveId(null)}
              onClick={() => {
                setActiveId((prev) => (prev === arc.id ? null : arc.id));
                onSliceClick?.(arc.id);
              }}
              className={`flex w-full items-center justify-between gap-3 py-2 text-left transition-opacity cursor-pointer ${
                activeId !== null && !isActive ? 'opacity-50' : 'opacity-100'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-[3px]"
                  style={{ backgroundColor: arc.color }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                    {arc.label}
                  </p>
                  {arc.note && (
                    <p className="truncate text-[11px] text-[var(--text-secondary)]">
                      {arc.note}
                    </p>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {formatVal(arc.value)}
                </p>
                <p className="text-[11px] text-[var(--text-tertiary)]">{arc.exactPct}%</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Unique vertical bar flow chart for Money Flow (Sales -> Deductions -> Profit / Loss).
 * Supports signed values cleanly and reveals an explanation strip on hover or tap.
 */
export function MoneyFlowBarChart({
  items,
  currency,
  emptyText = 'No recorded figures yet for this period.',
  onBarClick,
}: {
  items: ComparisonBarItem[];
  currency: string;
  emptyText?: string;
  onBarClick?: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const maxAbs = useMemo(
    () => Math.max(...items.map((i) => Math.abs(i.value)), 0),
    [items]
  );

  const activeItem = items.find((i) => i.id === selectedId) ?? null;

  if (maxAbs <= 0) {
    return (
      <div className="flex h-[220px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-6 text-center">
        <p className="text-[13px] font-medium text-[var(--text-primary)]">{emptyText}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto pb-1">
        <div
          className="relative pt-3"
          style={{ minWidth: items.length > 4 ? `${Math.max(items.length * 66, 360)}px` : undefined }}
        >
          {/* Subtle horizontal reference lines */}
          <div
            className="pointer-events-none absolute inset-x-0 top-3 bottom-[52px] flex flex-col justify-between"
            aria-hidden="true"
          >
            {[1, 0.5, 0].map((level) => (
              <div key={level} className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-[var(--text-tertiary)] sm:w-12">
                  {level === 0 ? '0' : formatAxisCompact(Math.round(maxAbs * level), currency)}
                </span>
                <span className="h-px flex-1 bg-[var(--border-subtle)]" />
              </div>
            ))}
          </div>

          <div
            className="relative z-10 grid items-end gap-2 pl-12 sm:gap-4 sm:pl-14"
            style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
            onMouseLeave={() => setSelectedId(null)}
          >
            {items.map((item) => {
              const absVal = Math.abs(item.value);
              const heightPct = absVal > 0 ? Math.max(Math.round((absVal / maxAbs) * 100), 8) : 3;
              const isSelected = selectedId === item.id;
              const isDimmed = selectedId !== null && !isSelected;

              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedId(item.id)}
                  onFocus={() => setSelectedId(item.id)}
                  onClick={() => {
                    setSelectedId(item.id);
                    onBarClick?.(item.id);
                  }}
                  className={`group flex flex-col items-center justify-end text-center transition-opacity duration-150 cursor-pointer ${
                    isDimmed ? 'opacity-50' : 'opacity-100'
                  }`}
                >
                  <span className="mb-1.5 whitespace-nowrap text-[10px] font-semibold tabular-nums text-[var(--text-primary)] sm:text-[11px]">
                    {item.prefix ? `${item.prefix}` : ''}
                    {formatAxisCompact(Math.abs(item.value), currency)}
                  </span>

                  <div className="flex h-[156px] w-full items-end justify-center sm:h-[168px]">
                    <div
                      className="w-full max-w-[44px] rounded-t-[7px] transition-transform duration-150 group-hover:-translate-y-0.5"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: absVal > 0 ? item.color : 'var(--border)',
                      }}
                    />
                  </div>

                  <div className="mt-2.5 flex h-[40px] flex-col items-center justify-start">
                    <span className="line-clamp-2 text-[11px] font-medium leading-[14px] text-[var(--text-primary)]">
                      {item.label}
                    </span>
                    {item.sublabel && (
                      <span className="mt-0.5 text-[10px] leading-[12px] text-[var(--text-tertiary)]">
                        {item.sublabel}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live explanation readout strip below bars */}
      <div className="mt-3 flex min-h-[42px] flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[12px]">
        {activeItem ? (
          <>
            <div className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: activeItem.color }}
                aria-hidden="true"
              />
              <span>
                <strong className="font-semibold text-[var(--text-primary)]">
                  {activeItem.label}
                </strong>
                {activeItem.detail ? (
                  <span className="text-[var(--text-secondary)]">: {activeItem.detail}</span>
                ) : null}
              </span>
            </div>
            <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
              {activeItem.prefix ?? ''}
              {formatKobo(Math.abs(activeItem.value), currency)}
            </span>
          </>
        ) : (
          <span className="text-[var(--text-secondary)]">
            Tap or hover any bar to see what it means and open its records.
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Clean Horizontal Ranking Bar Chart (great for Expenses by category, Top products,
 * Stock loss reasons, and Credit ageing buckets).
 */
export function HorizontalBarList({
  items,
  currency,
  unit = 'money',
  emptyText = 'No items recorded yet.',
  onItemClick,
}: {
  items: ComparisonBarItem[];
  currency: string;
  unit?: 'money' | 'count';
  emptyText?: string;
  onItemClick?: (id: string) => void;
}) {
  const total = useMemo(() => items.reduce((s, i) => s + Math.max(0, i.value), 0), [items]);
  const maxVal = useMemo(() => Math.max(...items.map((i) => Math.max(0, i.value)), 1), [items]);

  if (items.length === 0 || total <= 0) {
    return (
      <p className="py-5 text-[13px] text-[var(--text-secondary)]">{emptyText}</p>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const val = Math.max(0, item.value);
        const widthPct = Math.max((val / maxVal) * 100, val > 0 ? 4 : 0);
        const sharePct = total > 0 ? Math.round((val / total) * 100) : 0;

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onItemClick?.(item.id)}
            className="block w-full text-left group cursor-pointer"
          >
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                {item.label}
                {item.sublabel ? (
                  <span className="ml-1.5 text-[11px] font-normal text-[var(--text-tertiary)]">
                    {item.sublabel}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--text-primary)]">
                <strong className="font-semibold">
                  {unit === 'count' ? val : formatKobo(val, currency)}
                </strong>
                <span className="ml-1.5 text-[11px] text-[var(--text-tertiary)]">
                  {sharePct}%
                </span>
              </span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-[4px] bg-[var(--surface-muted)]">
              <div
                className="h-full rounded-[4px] transition-opacity duration-150 group-hover:opacity-85"
                style={{ width: `${widthPct}%`, backgroundColor: item.color }}
              />
            </div>
            {item.detail && (
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{item.detail}</p>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Dual-series vertical bar chart for Sales Revenue vs Money Collected over time / group.
 */
export function DualSeriesBarChart({
  buckets,
  currency,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#147D73',
  secondaryColor = '#9ECAC5',
  emptyText = 'No sales recorded in this period.',
}: {
  buckets: GroupedBarBucket[];
  currency: string;
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  emptyText?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = useMemo(
    () =>
      Math.max(
        ...buckets.map((b) => Math.max(b.primary, b.secondary ?? 0)),
        0
      ),
    [buckets]
  );

  if (buckets.length === 0 || maxVal <= 0) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--app-bg)] px-4 text-center text-[13px] text-[var(--text-secondary)]">
        {emptyText}
      </div>
    );
  }

  const visibleBuckets = buckets.slice(0, 14);
  const active = hoveredIdx !== null ? visibleBuckets[hoveredIdx] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-4 text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel}
            </span>
          )}
        </div>
        {active && (
          <span className="tabular-nums text-[var(--text-primary)]">
            <strong>{active.label}</strong>: {formatKobo(active.primary, currency)}
            {secondaryLabel && active.secondary !== undefined
              ? ` · ${secondaryLabel} ${formatKobo(active.secondary, currency)}`
              : ''}
          </span>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          className={`relative pt-2 ${visibleBuckets.length > 7 ? 'min-w-[440px] sm:min-w-0' : ''}`}
        >
          <div
            className="grid h-[180px] items-end gap-1.5 sm:gap-2.5"
            style={{ gridTemplateColumns: `repeat(${visibleBuckets.length}, minmax(0, 1fr))` }}
            onMouseLeave={() => setHoveredIdx(null)}
          >
          {visibleBuckets.map((b, idx) => {
            const pPct = b.primary > 0 ? Math.max(Math.round((b.primary / maxVal) * 100), 7) : 3;
            const sPct =
              (b.secondary ?? 0) > 0
                ? Math.max(Math.round(((b.secondary ?? 0) / maxVal) * 100), 7)
                : 3;
            const isDim = hoveredIdx !== null && hoveredIdx !== idx;

            return (
              <button
                key={b.id}
                type="button"
                onMouseEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onClick={() => setHoveredIdx(hoveredIdx === idx ? null : idx)}
                className={`flex h-full flex-col items-center justify-end gap-2 transition-opacity cursor-pointer ${
                  isDim ? 'opacity-45' : 'opacity-100'
                }`}
              >
                <div className="flex h-[148px] w-full items-end justify-center gap-1">
                  <div
                    className="w-full max-w-[18px] rounded-t-[5px]"
                    style={{
                      height: `${pPct}%`,
                      backgroundColor: b.primary > 0 ? primaryColor : 'var(--border)',
                    }}
                  />
                  {secondaryLabel && (
                    <div
                      className="w-full max-w-[18px] rounded-t-[5px]"
                      style={{
                        height: `${sPct}%`,
                        backgroundColor: (b.secondary ?? 0) > 0 ? secondaryColor : 'var(--border)',
                      }}
                    />
                  )}
                </div>
                <span className="max-w-full truncate text-[10px] text-[var(--text-tertiary)] sm:text-[11px]">
                  {b.label}
                </span>
              </button>
            );
          })}
          </div>
        </div>
      </div>
    </div>
  );
}
