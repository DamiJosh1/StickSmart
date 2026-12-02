// Clean-Start Genuine Empty State & Data-Status Model (Batch 1 PDF Page 43)

export type DataStatus =
  | 'no_data'
  | 'incomplete'
  | 'unknown'
  | 'not_applicable'
  | 'zero';

export interface MetricReadiness<T = number> {
  status: DataStatus;
  value: T | null;
  reason?: string;
}

export function classifyCountMetric(
  recordCount: number,
  numericValue: number | null
): MetricReadiness<number> {
  if (recordCount <= 0) {
    return {
      status: 'no_data',
      value: null,
      reason: 'No records exist yet for this business.',
    };
  }
  if (numericValue === null || Number.isNaN(numericValue)) {
    return {
      status: 'incomplete',
      value: null,
      reason: 'Some records are missing required figures.',
    };
  }
  if (numericValue === 0) {
    return {
      status: 'zero',
      value: 0,
    };
  }
  return {
    status: 'zero',
    value: numericValue,
  };
}

export function isWorkspaceCleanStart(stats: {
  merchantCount: number;
  storeCount?: number;
  recordCount?: number;
}): boolean {
  return stats.merchantCount === 0 || (stats.recordCount ?? 0) === 0;
}
