import { doc, increment, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  buildTargetId,
  getUtcDateKey,
  normalizeAnalyticsRoute,
  sanitizeClickLabel,
} from '../shared';

const SESSION_FLAG_KEY = 'ss_analytics_session_counted_v1';
const VISITOR_FLAG_KEY = 'ss_analytics_visitor_counted_v1';
const CLICK_FLUSH_DELAY_MS = 1200;
const MAX_BATCH_CLICKS_PER_FLUSH = 50;

let lastVisitedRoute = '';
let lastVisitedAt = 0;
let lastClickRecordedAt = 0;

let pendingDailyClicks = 0;
const pendingRouteClicks = new Map<string, number>();
const pendingControlClicks = new Map<
  string,
  { targetId: string; routeKey: string; label: string; count: number }
>();
let flushTimer: number | null = null;
let listenersAttached = false;

function isAdminRoute(routeKey: string): boolean {
  return routeKey === '/admin' || routeKey.startsWith('/admin/');
}

function consumeSessionIncrement(): number {
  if (typeof window === 'undefined') return 0;
  try {
    if (!window.sessionStorage.getItem(SESSION_FLAG_KEY)) {
      window.sessionStorage.setItem(SESSION_FLAG_KEY, '1');
      return 1;
    }
  } catch {
    // Storage unavailable (e.g. restricted webview)
  }
  return 0;
}

function consumeNewVisitorIncrement(): number {
  if (typeof window === 'undefined') return 0;
  try {
    if (!window.localStorage.getItem(VISITOR_FLAG_KEY)) {
      window.localStorage.setItem(VISITOR_FLAG_KEY, '1');
      return 1;
    }
  } catch {
    // Storage unavailable
  }
  return 0;
}

function extractInteractiveTarget(
  target: EventTarget | null,
  routeKey: string
): { targetId: string; label: string } | null {
  if (!(target instanceof Element)) return null;

  const interactive = target.closest(
    'button, a, [role="button"], [role="tab"], summary, input[type="submit"], input[type="button"], [data-track-click]'
  );
  if (!interactive) return null;

  const explicitTrack = interactive.getAttribute('data-track-click');
  const aria = interactive.getAttribute('aria-label');
  const rawText =
    explicitTrack ||
    aria ||
    (interactive instanceof HTMLInputElement ? interactive.value : interactive.textContent) ||
    interactive.tagName.toLowerCase();

  const label = sanitizeClickLabel(rawText);
  return {
    targetId: buildTargetId('click', routeKey, label),
    label,
  };
}

async function flushPendingClicks(): Promise<void> {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (
    pendingDailyClicks === 0 &&
    pendingRouteClicks.size === 0 &&
    pendingControlClicks.size === 0
  ) {
    return;
  }

  const dailyDelta = Math.min(pendingDailyClicks, MAX_BATCH_CLICKS_PER_FLUSH);
  pendingDailyClicks = Math.max(0, pendingDailyClicks - dailyDelta);

  const routeEntries: Array<[string, number]> = [];
  for (const [routeKey, count] of pendingRouteClicks.entries()) {
    const chunk = Math.min(count, MAX_BATCH_CLICKS_PER_FLUSH);
    if (chunk > 0) {
      routeEntries.push([routeKey, chunk]);
      const rem = count - chunk;
      if (rem > 0) pendingRouteClicks.set(routeKey, rem);
      else pendingRouteClicks.delete(routeKey);
    }
  }

  const controlEntries: Array<{
    targetId: string;
    routeKey: string;
    label: string;
    count: number;
  }> = [];
  for (const [id, item] of pendingControlClicks.entries()) {
    const chunk = Math.min(item.count, MAX_BATCH_CLICKS_PER_FLUSH);
    if (chunk > 0) {
      controlEntries.push({ ...item, count: chunk });
      const rem = item.count - chunk;
      if (rem > 0) pendingControlClicks.set(id, { ...item, count: rem });
      else pendingControlClicks.delete(id);
    }
  }

  const dateKey = getUtcDateKey();
  const writes: Promise<void>[] = [];

  if (dailyDelta > 0) {
    writes.push(
      setDoc(
        doc(db, 'site_analytics_daily', dateKey),
        {
          dateKey,
          visits: increment(0),
          sessions: increment(0),
          newVisitors: increment(0),
          clicks: increment(dailyDelta),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
    );
  }

  for (const [routeKey, count] of routeEntries) {
    const targetId = buildTargetId('route', routeKey, 'Page visit');
    writes.push(
      setDoc(
        doc(db, 'site_click_targets', targetId),
        {
          targetId,
          routeKey,
          label: 'Page visit',
          kind: 'route',
          visits: increment(0),
          clicks: increment(count),
          lastSeenAt: serverTimestamp(),
        },
        { merge: true }
      )
    );
  }

  for (const item of controlEntries) {
    writes.push(
      setDoc(
        doc(db, 'site_click_targets', item.targetId),
        {
          targetId: item.targetId,
          routeKey: item.routeKey,
          label: item.label,
          kind: 'click',
          visits: increment(0),
          clicks: increment(item.count),
          lastSeenAt: serverTimestamp(),
        },
        { merge: true }
      )
    );
  }

  try {
    await Promise.all(writes);
  } catch {
    // Non-blocking telemetry: never disrupt visitor UX
  }

  if (
    pendingDailyClicks > 0 ||
    pendingRouteClicks.size > 0 ||
    pendingControlClicks.size > 0
  ) {
    scheduleClickFlush();
  }
}

function scheduleClickFlush(): void {
  if (typeof window === 'undefined') return;
  if (pendingDailyClicks >= 25) {
    void flushPendingClicks();
    return;
  }
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushPendingClicks();
  }, CLICK_FLUSH_DELAY_MS);
}

export const siteAnalyticsService = {
  async trackRouteVisit(pathname: string): Promise<void> {
    const routeKey = normalizeAnalyticsRoute(pathname);
    if (isAdminRoute(routeKey)) return;

    const now = Date.now();
    // Collapse React StrictMode double-effects in dev within 1.5s on identical route
    if (lastVisitedRoute === routeKey && now - lastVisitedAt < 1500) {
      return;
    }
    lastVisitedRoute = routeKey;
    lastVisitedAt = now;

    // Flush any queued clicks from the previous route before counting new visit
    if (pendingDailyClicks > 0) {
      void flushPendingClicks();
    }

    const dateKey = getUtcDateKey(now);
    const sessionDelta = consumeSessionIncrement();
    const visitorDelta = consumeNewVisitorIncrement();
    const routeTargetId = buildTargetId('route', routeKey, 'Page visit');

    try {
      await Promise.all([
        setDoc(
          doc(db, 'site_analytics_daily', dateKey),
          {
            dateKey,
            visits: increment(1),
            sessions: increment(sessionDelta),
            newVisitors: increment(visitorDelta),
            clicks: increment(0),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'site_click_targets', routeTargetId),
          {
            targetId: routeTargetId,
            routeKey,
            label: 'Page visit',
            kind: 'route',
            visits: increment(1),
            clicks: increment(0),
            lastSeenAt: serverTimestamp(),
          },
          { merge: true }
        ),
      ]);
    } catch {
      // Telemetry failures are strictly non-blocking
    }
  },

  recordClick(event: MouseEvent): void {
    if (typeof window === 'undefined') return;
    const routeKey = normalizeAnalyticsRoute(window.location.pathname);
    if (isAdminRoute(routeKey)) return;

    // Collapse synthetic label -> input duplicate click fires in the same tick
    const now = Date.now();
    if (now - lastClickRecordedAt < 40) return;
    lastClickRecordedAt = now;

    pendingDailyClicks += 1;
    pendingRouteClicks.set(routeKey, (pendingRouteClicks.get(routeKey) ?? 0) + 1);

    const interactive = extractInteractiveTarget(event.target, routeKey);
    if (interactive) {
      const existing = pendingControlClicks.get(interactive.targetId);
      if (existing) {
        existing.count += 1;
      } else {
        pendingControlClicks.set(interactive.targetId, {
          targetId: interactive.targetId,
          routeKey,
          label: interactive.label,
          count: 1,
        });
      }
    }

    scheduleClickFlush();
  },

  flush(): Promise<void> {
    return flushPendingClicks();
  },

  installGlobalClickListeners(): () => void {
    if (typeof window === 'undefined' || listenersAttached) {
      return () => {};
    }
    listenersAttached = true;

    const onClick = (event: MouseEvent) => {
      siteAnalyticsService.recordClick(event);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingClicks();
      }
    };
    const onPageHide = () => {
      void flushPendingClicks();
    };

    window.addEventListener('click', onClick, { capture: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      listenersAttached = false;
      window.removeEventListener('click', onClick, { capture: true });
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  },
};
