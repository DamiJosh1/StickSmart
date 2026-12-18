export interface SiteAnalyticsDailyDoc {
  dateKey: string; // UTC YYYY-MM-DD
  visits: number;
  sessions: number;
  newVisitors: number;
  clicks: number;
  updatedAt: string;
}

export interface SiteClickTargetDoc {
  targetId: string;
  routeKey: string;
  label: string;
  kind: 'route' | 'click';
  visits: number;
  clicks: number;
  lastSeenAt: string;
}

export interface SiteAnalyticsSummary {
  totalVisits: number;
  totalSessions: number;
  uniqueVisitors: number;
  totalClicks: number;
  todayDateKey: string;
  todayVisits: number;
  todaySessions: number;
  todayNewVisitors: number;
  todayClicks: number;
  dailyHistory: SiteAnalyticsDailyDoc[];
  topRoutes: SiteClickTargetDoc[];
  topClickTargets: SiteClickTargetDoc[];
}

export function getUtcDateKey(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Normalizes concrete paths (e.g. /inventory/abc123/edit) into stable route keys
 * without dynamic Firestore document IDs or PII query parameters.
 */
export function normalizeAnalyticsRoute(pathname: string): string {
  const raw = (pathname || '/').split('?')[0].split('#')[0].trim();
  const collapsed = raw.replace(/\/+/g, '/');
  const trimmed = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
  const parts = trimmed.split('/').filter(Boolean);

  if (parts.length === 0) return '/';

  // Parameterize known detail routes so entity IDs are never stored as distinct analytics keys
  if (parts[0] === 'inventory' && parts.length >= 2 && parts[1] !== 'new') {
    if (parts[2] === 'edit') return '/inventory/:id/edit';
    return '/inventory/:id';
  }
  if (
    parts[0] === 'sales' &&
    parts.length === 2 &&
    parts[1] !== 'new' &&
    parts[1] !== 'quick-entry' &&
    parts[1] !== 'catch-up'
  ) {
    return '/sales/:id';
  }
  if (parts[0] === 'purchases' && parts.length === 2 && parts[1] !== 'new') {
    return '/purchases/:id';
  }
  if (parts[0] === 'suppliers' && parts.length === 2) {
    return '/suppliers/:id';
  }

  return `/${parts.join('/')}`.slice(0, 64);
}

export function sanitizeClickLabel(raw: string): string {
  const cleaned = raw
    // Strip email addresses if accidentally present inside text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    // Strip long numeric IDs / phone numbers (6+ digits)
    .replace(/\b\d{6,}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Interactive control';
  return cleaned.slice(0, 60);
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildTargetId(
  kind: 'route' | 'click',
  routeKey: string,
  label: string
): string {
  const prefix = kind === 'route' ? 'rt' : 'ck';
  const slugRoute = routeKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'root';
  const slugLabel = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'action';
  const hash = fnv1aHex(`${kind}|${routeKey}|${label}`);
  return `${prefix}_${slugRoute}_${slugLabel}_${hash}`.slice(0, 96);
}

export function summarizeSiteAnalytics(
  dailyDocs: SiteAnalyticsDailyDoc[],
  targetDocs: SiteClickTargetDoc[],
  nowMs: number = Date.now()
): SiteAnalyticsSummary {
  const todayDateKey = getUtcDateKey(nowMs);
  let totalVisits = 0;
  let totalSessions = 0;
  let uniqueVisitors = 0;
  let totalClicks = 0;

  let todayVisits = 0;
  let todaySessions = 0;
  let todayNewVisitors = 0;
  let todayClicks = 0;

  for (const day of dailyDocs) {
    const visits = Math.max(0, Number(day.visits) || 0);
    const sessions = Math.max(0, Number(day.sessions) || 0);
    const newVisitors = Math.max(0, Number(day.newVisitors) || 0);
    const clicks = Math.max(0, Number(day.clicks) || 0);

    totalVisits += visits;
    totalSessions += sessions;
    uniqueVisitors += newVisitors;
    totalClicks += clicks;

    if (day.dateKey === todayDateKey) {
      todayVisits += visits;
      todaySessions += sessions;
      todayNewVisitors += newVisitors;
      todayClicks += clicks;
    }
  }

  const dailyHistory = [...dailyDocs].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const topRoutes = targetDocs
    .filter((t) => t.kind === 'route')
    .sort((a, b) => b.visits - a.visits || b.clicks - a.clicks);
  const topClickTargets = targetDocs
    .filter((t) => t.kind === 'click')
    .sort((a, b) => b.clicks - a.clicks);

  return {
    totalVisits,
    totalSessions,
    uniqueVisitors,
    totalClicks,
    todayDateKey,
    todayVisits,
    todaySessions,
    todayNewVisitors,
    todayClicks,
    dailyHistory,
    topRoutes,
    topClickTargets,
  };
}
