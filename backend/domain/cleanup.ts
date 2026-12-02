// Demo-Data Cleanup Strategy (Batch 1 PDF Pages 44-45)
// Stage 1: Dry-Run Classifier -> Stage 2: Archive/Quarantine -> Stage 3: Allow-listed Purge

export interface CleanupCandidateRecord {
  collection: string;
  id: string;
  merchantId?: string;
  email?: string;
  seedTag?: string;
  isDemo?: boolean;
  hasRealUserTraffic?: boolean;
  businessName?: string;
  createdAt?: string;
}

export interface CleanupClassificationResult {
  dryRun: true;
  scannedCount: number;
  flaggedDemoIds: string[];
  preservedRealIds: string[];
  flaggedByCollection: Record<string, string[]>;
  warnings: string[];
}

export interface CleanupExecutionRequest {
  stage: 'dry_run' | 'quarantine' | 'purge';
  allowListedMerchantIds?: string[];
  confirmPhrase?: string;
}

export interface CleanupExecutionResult {
  stage: 'dry_run' | 'quarantine' | 'purge';
  affectedIds: string[];
  preservedRealIds: string[];
  quarantinedIds: string[];
  purgedIds: string[];
  warnings: string[];
}

const KNOWN_DEMO_MERCHANT_IDS = new Set([
  'mer_okafor',
  'mer_ade',
  'mer_demo',
  'demo_merchant',
]);

const KNOWN_DEMO_SEED_TAGS = new Set(['demo-seed-v1', 'sticksmart-demo', 'prototype-seed']);

export function isExplicitDemoRecord(record: CleanupCandidateRecord): boolean {
  if (record.hasRealUserTraffic === true) {
    return false;
  }
  if (record.isDemo === true) {
    return true;
  }
  if (record.seedTag && KNOWN_DEMO_SEED_TAGS.has(record.seedTag.toLowerCase())) {
    return true;
  }
  if (record.merchantId && KNOWN_DEMO_MERCHANT_IDS.has(record.merchantId)) {
    return true;
  }
  if (KNOWN_DEMO_MERCHANT_IDS.has(record.id)) {
    return true;
  }
  if (record.email) {
    const lower = record.email.toLowerCase();
    if (lower.endsWith('@sticksmart.demo') || lower === 'amina@okaforprovisions.ng') {
      return true;
    }
  }
  return false;
}

/**
 * Stage 1: Non-destructive classification pass across any scanned dataset.
 */
export function runDemoCleanupDryRun(
  records: readonly CleanupCandidateRecord[]
): CleanupClassificationResult {
  const flaggedDemoIds: string[] = [];
  const preservedRealIds: string[] = [];
  const flaggedByCollection: Record<string, string[]> = {};
  const warnings: string[] = [];

  for (const rec of records) {
    if (isExplicitDemoRecord(rec)) {
      const composite = `${rec.collection}/${rec.id}`;
      flaggedDemoIds.push(composite);
      if (!flaggedByCollection[rec.collection]) {
        flaggedByCollection[rec.collection] = [];
      }
      flaggedByCollection[rec.collection].push(rec.id);
    } else {
      preservedRealIds.push(`${rec.collection}/${rec.id}`);
    }
  }

  if (flaggedDemoIds.length === 0) {
    warnings.push('No explicit demo records matched cleanup signatures.');
  }

  return {
    dryRun: true,
    scannedCount: records.length,
    flaggedDemoIds,
    preservedRealIds,
    flaggedByCollection,
    warnings,
  };
}

/**
 * Stage 2 (Quarantine) & Stage 3 (Allow-listed Purge):
 * Refuses to delete unless explicitly allow-listed and confirmed, and never touches real records.
 */
export function executeDemoCleanupPlan(
  records: readonly CleanupCandidateRecord[],
  request: CleanupExecutionRequest
): CleanupExecutionResult {
  const dryRun = runDemoCleanupDryRun(records);

  if (request.stage === 'dry_run') {
    return {
      stage: 'dry_run',
      affectedIds: [],
      preservedRealIds: dryRun.preservedRealIds,
      quarantinedIds: [],
      purgedIds: [],
      warnings: dryRun.warnings,
    };
  }

  const allowSet = new Set(request.allowListedMerchantIds ?? []);
  const targets = records.filter((rec) => {
    if (!isExplicitDemoRecord(rec)) return false;
    if (allowSet.size === 0) return false;
    const mId = rec.merchantId ?? rec.id;
    return allowSet.has(mId) || allowSet.has(rec.id);
  });

  if (request.stage === 'quarantine') {
    return {
      stage: 'quarantine',
      affectedIds: targets.map((t) => `${t.collection}/${t.id}`),
      preservedRealIds: dryRun.preservedRealIds,
      quarantinedIds: targets.map((t) => `${t.collection}/${t.id}`),
      purgedIds: [],
      warnings:
        targets.length === 0
          ? ['No demo records matched the explicit allow-listed merchant IDs.']
          : [],
    };
  }

  if (request.confirmPhrase !== 'PURGE_ALLOWLISTED_DEMO_DATA') {
    return {
      stage: 'purge',
      affectedIds: [],
      preservedRealIds: dryRun.preservedRealIds,
      quarantinedIds: [],
      purgedIds: [],
      warnings: ['Purge blocked: explicit confirmation phrase is required.'],
    };
  }

  return {
    stage: 'purge',
    affectedIds: targets.map((t) => `${t.collection}/${t.id}`),
    preservedRealIds: dryRun.preservedRealIds,
    quarantinedIds: [],
    purgedIds: targets.map((t) => `${t.collection}/${t.id}`),
    warnings: [],
  };
}
