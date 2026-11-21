import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  RefreshCw,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Badge } from './Badge';
import type {
  StockConfidence,
  StockQuantityState,
  SyncConnectionStatus,
  TransactionSyncState,
} from '../types';

export function StockConfidenceIndicator({ confidence }: { confidence: StockConfidence }) {
  if (confidence === 'Verified') {
    return (
      <Badge variant="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />}>
        Verified
      </Badge>
    );
  }
  if (confidence === 'Estimated') {
    return (
      <Badge variant="info" icon={<Clock className="h-3.5 w-3.5" />}>
        Estimated
      </Badge>
    );
  }
  return (
    <Badge variant="neutral" icon={<HelpCircle className="h-3.5 w-3.5" />}>
      Unknown
    </Badge>
  );
}

export function StockQuantityIndicator({ state }: { state: StockQuantityState }) {
  if (state === 'Out of stock') {
    return (
      <Badge variant="danger" icon={<XCircle className="h-3.5 w-3.5" />}>
        Out of stock
      </Badge>
    );
  }
  if (state === 'Low stock') {
    return (
      <Badge variant="warning" icon={<AlertTriangle className="h-3.5 w-3.5" />}>
        Low stock
      </Badge>
    );
  }
  return null;
}

export function ConnectionStatusIndicator({ status }: { status: SyncConnectionStatus }) {
  if (status === 'Offline') {
    return (
      <Badge variant="warning" icon={<WifiOff className="h-3.5 w-3.5" />}>
        Offline
      </Badge>
    );
  }
  if (status === 'Syncing') {
    return (
      <Badge variant="info" icon={<RefreshCw className="h-3.5 w-3.5 animate-spin" />}>
        Syncing
      </Badge>
    );
  }
  return (
    <Badge variant="neutral" icon={<Wifi className="h-3.5 w-3.5 text-[var(--success)]" />}>
      Online
    </Badge>
  );
}

export function TransactionSyncBadge({ syncState }: { syncState: TransactionSyncState }) {
  if (syncState === 'Pending sync') {
    return (
      <Badge variant="warning" icon={<Clock className="h-3.5 w-3.5" />}>
        Pending sync
      </Badge>
    );
  }
  if (syncState === 'Sync failed') {
    return (
      <Badge variant="danger" icon={<AlertTriangle className="h-3.5 w-3.5" />}>
        Sync failed
      </Badge>
    );
  }
  return null;
}
