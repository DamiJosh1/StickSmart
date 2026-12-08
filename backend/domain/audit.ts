import { createReferenceId, type AuditLogDoc } from '../../src/shared';

const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'token',
  'rawtoken',
  'tokenhash',
  'secret',
  'apikey',
  'authorization',
  'idtoken',
  'refreshtoken',
]);

export function sanitizeAuditRecord(input: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const output: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      output[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      output[k] = sanitizeAuditRecord(v as Record<string, unknown>);
    } else {
      output[k] = v;
    }
  }
  return output;
}

export function buildAuditLogEntry(params: {
  logId?: string;
  merchantId: string;
  storeId?: string | null;
  actorUid: string;
  actorRoleId: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  source: AuditLogDoc['source'] | 'client' | 'job';
  requestId: string;
  createdAt: string;
}): AuditLogDoc {
  const sanitizedBefore = sanitizeAuditRecord(params.before);
  const sanitizedAfter = sanitizeAuditRecord(params.after);
  const normalizedSource: AuditLogDoc['source'] =
    params.source === 'client' ? 'web' : params.source === 'job' ? 'function' : params.source;

  return {
    logId: params.logId ?? createReferenceId('log'),
    merchantId: params.merchantId,
    ...(params.storeId ? { storeId: params.storeId } : {}),
    actorUid: params.actorUid,
    actorRoleId: params.actorRoleId,
    action: params.action,
    target: {
      collection: params.targetCollection,
      id: params.targetId,
    },
    summary: params.summary.slice(0, 280),
    ...(sanitizedBefore || sanitizedAfter
      ? {
          changes: {
            ...(sanitizedBefore ? { before: sanitizedBefore } : {}),
            ...(sanitizedAfter ? { after: sanitizedAfter } : {}),
          },
        }
      : {}),
    source: normalizedSource,
    requestId: params.requestId,
    createdAt: params.createdAt,
  };
}
