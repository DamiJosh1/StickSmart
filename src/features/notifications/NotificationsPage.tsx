import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { getComputedNotifications, notificationService } from '../../services/notificationService';
import { formatRelativeDate } from '../../utils/formatters';
import type { AppNotification } from '../../types';

export function NotificationsPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const { activeMerchant } = store;
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const prefs = activeMerchant.preferences.notifications;

  const merchantNotifs = useMemo(() => {
    const computed = getComputedNotifications(store, activeMerchant.id);
    return computed.filter((n) => {
      if (n.type === 'low_stock' && !prefs.lowStockAlerts) return false;
      if (n.type === 'verification_due' && !prefs.verificationDueReminders) return false;
      if ((n.type === 'sync_issue' || n.type === 'failed_action') && !prefs.syncIssueAlerts)
        return false;
      if (filter === 'unread' && n.read) return false;
      return true;
    });
  }, [store, activeMerchant.id, prefs, filter]);

  // Group into active/attention items vs earlier read activity
  const attentionGroup = useMemo(
    () => merchantNotifs.filter((n) => !n.read || n.priority === 'high'),
    [merchantNotifs]
  );
  const earlierGroup = useMemo(
    () => merchantNotifs.filter((n) => n.read && n.priority !== 'high'),
    [merchantNotifs]
  );

  const renderItem = (item: AppNotification) => {
    const isRealError = item.type === 'sync_issue' || item.type === 'failed_action';
    return (
      <li
        key={item.id}
        className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
          !item.read ? 'bg-[var(--app-bg)]' : ''
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold text-[var(--text-primary)]">
              {item.title}
            </span>
            {isRealError && <Badge variant="danger">Error</Badge>}
            {!isRealError && item.priority === 'high' && (
              <Badge variant="warning">Attention needed</Badge>
            )}
            {!item.read && <Badge variant="teal">Unread</Badge>}
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{item.context}</p>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
            {formatRelativeDate(item.timestamp)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!item.read && (
            <Button
              variant="tertiary"
              size="sm"
              onClick={() => notificationService.markAsRead(item.id)}
            >
              Mark read
            </Button>
          )}
          {item.actionLabel && item.actionRoute && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                notificationService.markAsRead(item.id);
                navigate(item.actionRoute!);
              }}
            >
              {item.actionLabel}
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Batched attention items and operational alerts grouped by status."
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<CheckCheck className="h-4 w-4" />}
            onClick={() => notificationService.markAllAsRead(activeMerchant.id)}
          >
            Mark all read
          </Button>
        }
      />

      <div className="mb-4 flex gap-2">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`min-h-[38px] rounded-[8px] border px-3.5 text-[13px] font-medium cursor-pointer ${
            filter === 'all'
              ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
          }`}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`min-h-[38px] rounded-[8px] border px-3.5 text-[13px] font-medium cursor-pointer ${
            filter === 'unread'
              ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
          }`}
        >
          Unread
        </button>
      </div>

      {merchantNotifs.length === 0 ? (
        <Card>
          <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
            {filter === 'unread'
              ? 'No unread notifications.'
              : 'No notifications matching your notification preferences.'}
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          {attentionGroup.length > 0 && (
            <Card padding="none">
              <div className="border-b border-[var(--border-subtle)] px-5 py-3">
                <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Needs attention ({attentionGroup.length})
                </h2>
              </div>
              <ul className="divide-y divide-[var(--border-subtle)]">
                {attentionGroup.map(renderItem)}
              </ul>
            </Card>
          )}

          {earlierGroup.length > 0 && (
            <Card padding="none">
              <div className="border-b border-[var(--border-subtle)] px-5 py-3">
                <h2 className="text-[13px] font-semibold text-[var(--text-secondary)]">
                  Earlier activity ({earlierGroup.length})
                </h2>
              </div>
              <ul className="divide-y divide-[var(--border-subtle)]">
                {earlierGroup.map(renderItem)}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
