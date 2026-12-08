import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRightLeft, Ban, Plus, RotateCcw, Shield, Trash2, XCircle } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { Select } from '../../components/Select';
import { PermissionDenied } from '../../components/PermissionDenied';
import { useAppStore } from '../../hooks/useAppStore';
import {
  canAssignRole,
  type MembershipRoleId,
  type PermissionKey,
  type SystemRoleId,
} from '../../shared';
import { teamService } from '../../services/teamService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import { formatDateTime } from '../../utils/formatters';
import type { TeamMember, UserRole } from '../../types';

const ROLE_DISPLAY: Record<MembershipRoleId, string> = {
  owner: 'Owner',
  administrator: 'Administrator',
  manager: 'Manager',
  cashier: 'Cashier',
  inventory_staff: 'Inventory Staff',
  viewer: 'Viewer',
  custom: 'Custom Role',
};

export function TeamPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    activeMerchant,
    activeMembership,
    team,
    invitations,
    auditLogs,
    can,
    isDemoMode,
  } = useAppStore();

  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [transferConfirmText, setTransferConfirmText] = useState('');
  const [transferPassword, setTransferPassword] = useState('');
  const [transferError, setTransferError] = useState('');
  const [transferring, setTransferring] = useState(false);

  const mId = activeMerchant?.id ?? '';
  const merchantTeam = useMemo(
    () => team.filter((t) => t.merchantId === mId),
    [team, mId]
  );
  const pendingInvitations = useMemo(
    () => invitations.filter((inv) => inv.merchantId === mId && inv.status === 'pending'),
    [invitations, mId]
  );

  if (!activeMerchant) return null;

  if (!can('staff.view')) {
    return (
      <PermissionDenied
        title="Team management restricted"
        description="Only Owners, Administrators, and Managers can view team members."
      />
    );
  }

  const actorRoleId: MembershipRoleId = isDemoMode
    ? user?.systemRoleId ?? 'owner'
    : activeMembership?.roleId ?? user?.systemRoleId ?? 'manager';
  const actorPerms = (activeMembership?.permissions ?? user?.permissions) as
    | readonly PermissionKey[]
    | undefined;
  const canManageStaff = can('staff.manage');
  const isOwner = actorRoleId === 'owner';

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await teamService.removeMember(removeTarget.id);
      showToast({
        variant: 'success',
        title: 'Access removed',
        description: `${removeTarget.name} no longer has access to ${activeMerchant.name}.`,
      });
      setRemoveTarget(null);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not remove member',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRemoving(false);
    }
  };

  const handleToggleSuspend = async (member: TeamMember) => {
    const action = member.status === 'Suspended' ? 'reinstate' : 'suspend';
    try {
      await teamService.suspendOrRemoveMember(member.id, action);
      showToast({
        variant: 'success',
        title: action === 'suspend' ? 'Access suspended' : 'Access reinstated',
        description: `${member.name} is now ${action === 'suspend' ? 'Suspended' : 'Active'}.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Action failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRevokeInvite = async (invitationId: string, email: string) => {
    try {
      await teamService.revokeInvitation(activeMerchant.id, invitationId);
      showToast({
        variant: 'success',
        title: 'Invitation revoked',
        description: `${email} can no longer use that invite link.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not revoke invitation',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const eligibleTransferTargets = merchantTeam.filter(
    (m) => m.uid && m.uid !== user?.id && m.status === 'Active' && m.systemRoleId !== 'owner'
  );

  const handleTransferOwnership = async (e: React.FormEvent) => {
    e.preventDefault();
    setTransferError('');
    if (!transferTargetUid) {
      setTransferError('Select the active team member receiving ownership.');
      return;
    }
    setTransferring(true);
    try {
      await teamService.transferOwnership(
        activeMerchant.id,
        transferTargetUid,
        transferConfirmText,
        transferPassword || undefined
      );
      showToast({
        variant: 'success',
        title: 'Ownership transferred',
        description: 'You are now assigned the Administrator role.',
      });
      setTransferOpen(false);
      setTransferConfirmText('');
      setTransferPassword('');
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Unable to transfer ownership.');
    } finally {
      setTransferring(false);
    }
  };

  const assignableOptions = (
    ['administrator', 'manager', 'cashier', 'inventory_staff'] as Exclude<SystemRoleId, 'owner'>[]
  ).filter((r) => canAssignRole(actorRoleId, r, actorPerms).allowed);

  const columns: DataTableColumn<TeamMember>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (r) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">{r.name}</p>
          {r.invitedNote && (
            <p className="text-[12px] text-[var(--text-secondary)]">{r.invitedNote}</p>
          )}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Email',
      render: (r) => <span className="text-[var(--text-secondary)]">{r.contact}</span>,
    },
    {
      key: 'role',
      header: 'Role',
      render: (r) => {
        const targetRoleId = r.systemRoleId ?? 'cashier';
        const isSelf = r.uid ? r.uid === user?.id : r.contact === user?.email;
        const canEditRow =
          canManageStaff &&
          !isSelf &&
          targetRoleId !== 'owner' &&
          assignableOptions.includes(targetRoleId as Exclude<SystemRoleId, 'owner'>);

        if (canEditRow) {
          return (
            <select
              aria-label={`Role for ${r.name}`}
              value={targetRoleId}
              onChange={async (e) => {
                const nextRoleId = e.target.value as Exclude<SystemRoleId, 'owner'>;
                try {
                  await teamService.updateMemberRole(r.id, nextRoleId);
                  showToast({
                    variant: 'success',
                    title: 'Role updated',
                    description: `${r.name} is now ${ROLE_DISPLAY[nextRoleId]}.`,
                  });
                } catch (err) {
                  showToast({
                    variant: 'error',
                    title: 'Role update failed',
                    description: err instanceof Error ? err.message : undefined,
                  });
                }
              }}
              className="min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
            >
              {assignableOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {ROLE_DISPLAY[opt]}
                </option>
              ))}
            </select>
          );
        }
        return (
          <Badge variant="neutral">
            {(ROLE_DISPLAY as Record<string, string>)[targetRoleId] ?? r.role}
          </Badge>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge
          variant={
            r.status === 'Active' ? 'success' : r.status === 'Suspended' ? 'danger' : 'warning'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    ...(canManageStaff
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (r: TeamMember) => {
              const isSelf = r.uid ? r.uid === user?.id : r.contact === user?.email;
              if (isSelf || r.systemRoleId === 'owner') {
                return (
                  <span className="text-[12px] text-[var(--text-tertiary)]">
                    {isSelf ? 'Current user' : 'Protected owner'}
                  </span>
                );
              }
              return (
                <div className="inline-flex items-center gap-1.5">
                  <Button
                    variant="tertiary"
                    size="sm"
                    leftIcon={
                      r.status === 'Suspended' ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <Ban className="h-3.5 w-3.5" />
                      )
                    }
                    onClick={() => handleToggleSuspend(r)}
                  >
                    {r.status === 'Suspended' ? 'Reinstate' : 'Suspend'}
                  </Button>
                  <Button
                    variant="tertiary"
                    size="sm"
                    leftIcon={<Trash2 className="h-4 w-4 text-[var(--danger)]" />}
                    onClick={() => setRemoveTarget(r)}
                  >
                    Remove
                  </Button>
                </div>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Team and access"
        subtitle="Manage multi-store staff roles, invitations, and ownership security."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isOwner && !isDemoMode && eligibleTransferTargets.length > 0 && (
              <Button
                variant="secondary"
                leftIcon={<ArrowRightLeft className="h-4 w-4" />}
                onClick={() => {
                  setTransferTargetUid(eligibleTransferTargets[0]?.uid ?? '');
                  setTransferOpen(true);
                }}
              >
                Transfer ownership
              </Button>
            )}
            {canManageStaff && (
              <Button
                variant="primary"
                leftIcon={<Plus className="h-[18px] w-[18px]" />}
                onClick={() => navigate(ROUTES.TEAM_INVITE)}
              >
                Invite team member
              </Button>
            )}
          </div>
        }
      />

      {/* Prototype role preview switcher ONLY in explicit demo sandbox mode */}
      {isDemoMode && (
        <Card padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="text-[var(--text-secondary)]">
              Sample preview role switcher: inspect how navigation adapts per role.
            </span>
            <div className="flex items-center gap-2">
              {(['Owner', 'Manager', 'Staff'] as UserRole[]).map((roleOpt) => (
                <button
                  key={roleOpt}
                  type="button"
                  onClick={() =>
                    setStoreState((prev) => ({
                      ...prev,
                      user: prev.user
                        ? {
                            ...prev.user,
                            role: roleOpt,
                            systemRoleId:
                              roleOpt === 'Owner'
                                ? 'owner'
                                : roleOpt === 'Manager'
                                ? 'manager'
                                : 'cashier',
                          }
                        : null,
                    }))
                  }
                  className={`min-h-[34px] rounded-[8px] border px-3 text-[12px] font-medium cursor-pointer ${
                    user?.role === roleOpt
                      ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {roleOpt}
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={merchantTeam}
        rowKey={(r) => r.id}
        emptyTitle="No additional team members yet"
        emptyDescription="Invite Administrators, Managers, Cashiers, or Inventory Staff using secure one-time links."
        emptyActionLabel={canManageStaff ? 'Invite team member' : undefined}
        onEmptyAction={canManageStaff ? () => navigate(ROUTES.TEAM_INVITE) : undefined}
      />

      {canManageStaff && pendingInvitations.length > 0 && (
        <Card padding="none">
          <div className="border-b border-[var(--border-subtle)] px-5 py-4">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Pending invitations ({pendingInvitations.length})
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Links expire automatically after 72 hours. Revoke if sent in error.
            </p>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {pendingInvitations.map((inv) => (
              <li
                key={inv.invitationId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div>
                  <p className="text-[13px] font-medium text-[var(--text-primary)]">{inv.email}</p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Role: {ROLE_DISPLAY[inv.roleId] ?? inv.roleId} • Expires:{' '}
                    {formatDateTime(inv.expiresAt)}
                  </p>
                </div>
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<XCircle className="h-4 w-4 text-[var(--danger)]" />}
                  onClick={() => handleRevokeInvite(inv.invitationId, inv.email)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {can('audit.view') && auditLogs.length > 0 && (
        <Card padding="none">
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-5 py-4">
            <Shield className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Recent workspace security log
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Immutable audit trail of business, store, role, and access events
              </p>
            </div>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {auditLogs.slice(0, 12).map((log) => (
              <li
                key={log.logId}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[12px]"
              >
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{log.summary}</p>
                  <p className="text-[11px] text-[var(--text-tertiary)]">
                    {log.action} • Actor role:{' '}
                    {(ROLE_DISPLAY as Record<string, string>)[log.actorRoleId] ?? log.actorRoleId}
                  </p>
                </div>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  {formatDateTime(log.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleConfirmRemove}
        loading={removing}
        destructive
        title={`Remove ${removeTarget?.name ?? 'member'}?`}
        consequence={`Removing ${removeTarget?.name} (${removeTarget?.contact}) immediately revokes their access to ${activeMerchant.name}. Historical audit records remain intact.`}
        confirmLabel="Remove access"
      />

      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transfer business ownership"
        description={`Hand over primary ownership of ${activeMerchant.name}. Your role will become Administrator.`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleTransferOwnership} className="flex flex-col gap-4">
          {transferError && (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[13px] text-[var(--danger)]"
            >
              {transferError}
            </div>
          )}
          <Select
            label="New Owner"
            value={transferTargetUid}
            onChange={(e) => setTransferTargetUid(e.target.value)}
            options={eligibleTransferTargets.map((m) => ({
              value: m.uid!,
              label: `${m.name} (${m.contact})`,
            }))}
          />
          <Input
            label={`Type "${activeMerchant.name}" or "TRANSFER OWNERSHIP"`}
            value={transferConfirmText}
            onChange={(e) => setTransferConfirmText(e.target.value)}
            required
          />
          <Input
            label="Current password (if signed in with email)"
            type="password"
            value={transferPassword}
            onChange={(e) => setTransferPassword(e.target.value)}
            placeholder="Required for email/password accounts"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setTransferOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={transferring}>
              Confirm transfer
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
