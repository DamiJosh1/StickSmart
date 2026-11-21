import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { useAppStore } from '../../hooks/useAppStore';
import { notificationService } from '../../services/notificationService';
import { formatRelativeDate } from '../../utils/formatters';

export function NotificationsPage() {
  const navigate = useNavigate();
  const { activeMerchant, notifications } = useAppStore();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const prefs = activeMerchant.preferences.notifications;

  const merchantNotifs = useMemo(() => {
    return notifications.filter((n) => {
      if (n.merchantId !== activeMerchant.id) return false;
      if (n.type === 'low_stock' && !prefs.lowStockAlerts) return false;
      if (n.type === 'verification_due' && !prefs.verificationDueReminders) return false;
      if ((n.type === 'sync_issue' || n.type === 'failed_action') && !prefs.syncIssueAlerts)
        return false;
      if (filter === 'unread' && n.read) return false;
      return true;
    });
  }, [notifications, activeMerchant.id, prefs, filter]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Batched attention items and operational alerts."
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

      <Card padding="none">
        {merchantNotifs.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-[var(--text-secondary)]">
            {filter === 'unread'
              ? 'No unread notifications.'
              : 'No notifications matching your notification preferences.'}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {merchantNotifs.map((item) => (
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
                    {item.priority === 'high' && <Badge variant="danger">Action needed</Badge>}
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
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
