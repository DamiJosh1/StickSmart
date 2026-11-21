import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { PermissionDenied } from '../../components/PermissionDenied';
import { useAppStore } from '../../hooks/useAppStore';
import { teamService } from '../../services/teamService';
import { setStoreState } from '../../services/dataStore';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import type { TeamMember, UserRole } from '../../types';

export function TeamPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, activeMerchant, team } = useAppStore();

  const currentRole = user?.role ?? 'Owner';
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const merchantTeam = useMemo(
    () => team.filter((t) => t.merchantId === activeMerchant.id),
    [team, activeMerchant.id]
  );

  if (currentRole === 'Staff') {
    return (
      <PermissionDenied
        title="Team management restricted"
        description="Only Owners and Managers can view team members and invitations."
      />
    );
  }

  const canManageRolesAndRemove = currentRole === 'Owner';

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
    } finally {
      setRemoving(false);
    }
  };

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
      header: 'Email / phone',
      render: (r) => <span className="text-[var(--text-secondary)]">{r.contact}</span>,
    },
    {
      key: 'role',
      header: 'Role',
      render: (r) =>
        canManageRolesAndRemove && r.contact !== user?.email ? (
          <select
            aria-label={`Role for ${r.name}`}
            value={r.role}
            onChange={async (e) => {
              const nextRole = e.target.value as UserRole;
              await teamService.updateMemberRole(r.id, nextRole);
              showToast({
                variant: 'success',
                title: 'Role updated',
                description: `${r.name} is now ${nextRole}.`,
              });
            }}
            className="min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
          >
            <option value="Owner">Owner</option>
            <option value="Manager">Manager</option>
            <option value="Staff">Staff</option>
          </select>
        ) : (
          <Badge variant="neutral">{r.role}</Badge>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant={r.status === 'Active' ? 'success' : 'warning'}>{r.status}</Badge>
      ),
    },
    ...(canManageRolesAndRemove
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (r: TeamMember) =>
              r.contact !== user?.email ? (
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<Trash2 className="h-4 w-4 text-[var(--danger)]" />}
                  onClick={() => setRemoveTarget(r)}
                >
                  Remove
                </Button>
              ) : (
                <span className="text-[12px] text-[var(--text-tertiary)]">Current user</span>
              ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title="Team and access"
        subtitle="Manage shop roles. Actual permission enforcement will be verified by backend security rules."
        actions={
          canManageRolesAndRemove ? (
            <Button
              variant="primary"
              leftIcon={<Plus className="h-[18px] w-[18px]" />}
              onClick={() => navigate(ROUTES.TEAM_INVITE)}
            >
              Invite team member
            </Button>
          ) : undefined
        }
      />

      {/* Prototype role preview switcher for UX inspection */}
      <Card padding="sm" className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <span className="text-[var(--text-secondary)]">
            Prototype role view: preview how navigation and actions adapt for each role.
          </span>
          <div className="flex items-center gap-2">
            {(['Owner', 'Manager', 'Staff'] as UserRole[]).map((roleOpt) => (
              <button
                key={roleOpt}
                type="button"
                onClick={() =>
                  setStoreState((prev) => ({
                    ...prev,
                    user: prev.user ? { ...prev.user, role: roleOpt } : null,
                  }))
                }
                className={`min-h-[34px] rounded-[8px] border px-3 text-[12px] font-medium cursor-pointer ${
                  currentRole === roleOpt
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

      <DataTable
        columns={columns}
        data={merchantTeam}
        rowKey={(r) => r.id}
        emptyTitle="No team members added"
        emptyDescription="Invite managers or counter staff to collaborate on inventory and sales."
        emptyActionLabel={canManageRolesAndRemove ? 'Invite team member' : undefined}
        onEmptyAction={canManageRolesAndRemove ? () => navigate(ROUTES.TEAM_INVITE) : undefined}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleConfirmRemove}
        loading={removing}
        destructive
        title={`Remove ${removeTarget?.name ?? 'member'}?`}
        consequence={`Removing ${removeTarget?.name} (${removeTarget?.contact}) immediately revokes their access to ${activeMerchant.name}. Historical sales and movement logs recorded by them will remain in the audit trail.`}
        confirmLabel="Remove access"
      />
    </div>
  );
}
