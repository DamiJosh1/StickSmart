import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { Button } from '../../components/Button';
import { PermissionDenied } from '../../components/PermissionDenied';
import { useAppStore } from '../../hooks/useAppStore';
import {
  canAssignRole,
  type MembershipRoleId,
  type PermissionKey,
  type SystemRoleId,
} from '../../shared';
import { teamService, type InviteTeamResult } from '../../services/teamService';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';

type AssignableRoleId = Exclude<SystemRoleId, 'owner'>;

const ROLE_LABELS: Record<AssignableRoleId, string> = {
  administrator: 'Administrator',
  manager: 'Manager',
  cashier: 'Cashier',
  inventory_staff: 'Inventory Staff',
  viewer: 'Viewer',
};

const ROLE_SUMMARIES: Record<AssignableRoleId, string[]> = {
  administrator: [
    'Update business profile, branch stores, and operational settings',
    'Invite and manage Managers, Cashiers, Inventory Staff, and Viewers',
    'View audit logs and reports (cannot transfer ownership or demote Owner)',
  ],
  manager: [
    'Manage branch store operations, products, stock adjustments, and stocktakes',
    'View team roster and operational/financial reports',
    'Cannot invite staff, change roles, or alter core business profile',
  ],
  cashier: [
    'Record counter sales, customer payments, and day closeout checks',
    'Inspect inventory availability and basic sales records',
    'Restricted from cost/margin settings, team management, and store edits',
  ],
  inventory_staff: [
    'Manage product catalogue, stock receiving, movements, and shelf counts',
    'Track low-stock and unverified inventory items',
    'Restricted from sales/financial settings and team management',
  ],
  viewer: [
    'Read-only access to permitted store catalogue, stock balances, and sales',
    'Cannot view cost/profit figures unless finance.view is granted',
    'Cannot create, edit, void, adjust, or approve any records',
  ],
};

export function InviteTeamPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    activeMerchant,
    activeMembership,
    merchantStores,
    usageSnapshot,
    entitlement,
    isReadOnly,
    can,
    isDemoMode,
  } = useAppStore();

  const actorRoleId: MembershipRoleId = isDemoMode
    ? user?.systemRoleId ?? 'owner'
    : activeMembership?.roleId ?? user?.systemRoleId ?? 'cashier';
  const actorPerms = (activeMembership?.permissions ?? user?.permissions) as
    | readonly PermissionKey[]
    | undefined;

  const assignableRoles = useMemo(
    () =>
      (['administrator', 'manager', 'cashier', 'inventory_staff', 'viewer'] as AssignableRoleId[]).filter(
        (r) => canAssignRole(actorRoleId, r, actorPerms).allowed
      ),
    [actorRoleId, actorPerms]
  );

  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState<AssignableRoleId>(
    assignableRoles.includes('cashier') ? 'cashier' : assignableRoles[0] ?? 'cashier'
  );
  const [storeAccess, setStoreAccess] = useState<'all' | 'selected'>('all');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<InviteTeamResult | null>(null);
  const [copied, setCopied] = useState(false);

  if (!activeMerchant) return null;

  if (!can('staff.manage')) {
    return (
      <PermissionDenied
        title="Staff invitations restricted"
        description="Only business Owners and Administrators can invite team members."
      />
    );
  }

  const activeStores = merchantStores.filter((s) => s.status === 'active');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid work email address.');
      return;
    }
    if (storeAccess === 'selected' && selectedStoreIds.length === 0) {
      setError('Select at least one active store or allow all stores.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await teamService.inviteMember(activeMerchant.id, {
        contact: email.trim(),
        roleId,
        storeAccess,
        storeIds: storeAccess === 'selected' ? selectedStoreIds : [],
        note,
      });
      setCreatedInvite(result);
      showToast({
        variant: 'success',
        title: 'Invitation prepared',
        description: `Share the one-time invite link with ${result.email}.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    if (!createdInvite) return;
    try {
      await navigator.clipboard.writeText(createdInvite.inviteLink);
      setCopied(true);
      showToast({ variant: 'success', title: 'Invite link copied' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({
        variant: 'info',
        title: 'Copy manually',
        description: 'Select the link field below and copy it.',
      });
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Invite team member"
        subtitle={`Add a team member to ${activeMerchant.name} with role-based permissions.`}
        breadcrumbs={[
          { label: 'Team and access', to: ROUTES.TEAM },
          { label: 'Invite' },
        ]}
      />

      {(isReadOnly || entitlement.staffLimitReached) ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <span>
            {isReadOnly
              ? 'Read-only mode active. New invitations are paused until subscription is restored.'
              : `Staff seat limit (${usageSnapshot.staffCount}/${entitlement.limits.maxStaff}) reached on ${entitlement.planName}.`}
          </span>
          <Link to={ROUTES.BILLING} className="font-semibold underline">
            Manage billing &amp; upgrade
          </Link>
        </div>
      ) : (
        <div className="mb-4 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
          Staff seats used:{' '}
          <strong className="tabular-nums text-[var(--text-primary)]">
            {usageSnapshot.staffCount} / {entitlement.limits.maxStaff}
          </strong>{' '}
          on {entitlement.planName}.
        </div>
      )}

      {createdInvite ? (
        <Card>
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            One-time invitation link ready
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Only the SHA-256 token hash is stored in the database. Copy this link now and send it
            to <span className="font-medium text-[var(--text-primary)]">{createdInvite.email}</span>{' '}
            ({ROLE_LABELS[createdInvite.roleId]}). It expires in 72 hours.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              value={createdInvite.inviteLink}
              aria-label="Invitation acceptance URL"
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2 text-[12px] font-mono text-[var(--text-primary)]"
            />
            <Button
              type="button"
              variant="primary"
              leftIcon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              onClick={handleCopyLink}
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
          <div className="mt-5 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              onClick={() => {
                setCreatedInvite(null);
                setEmail('');
                setNote('');
              }}
            >
              Invite another member
            </Button>
            <Button variant="primary" onClick={() => navigate(ROUTES.TEAM)}>
              Back to team
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <div className="md:col-span-7">
            <Card>
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <Input
                  label="Staff email address"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="colleague@yourshop.ng"
                  error={error}
                  required
                />
                <Select
                  label="Role"
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value as AssignableRoleId)}
                  options={assignableRoles.map((r) => ({
                    value: r,
                    label: ROLE_LABELS[r],
                  }))}
                />

                <div>
                  <p className="mb-2 text-[12px] font-medium text-[var(--text-primary)]">
                    Store access scope
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'all' as const, label: 'All active stores' },
                      { value: 'selected' as const, label: 'Specific store(s)' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setStoreAccess(opt.value)}
                        className={`min-h-[38px] rounded-[8px] border px-3 text-[13px] font-medium cursor-pointer ${
                          storeAccess === opt.value
                            ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {storeAccess === 'selected' && activeStores.length > 0 && (
                    <div className="mt-2.5 flex flex-col gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
                      {activeStores.map((st) => {
                        const checked = selectedStoreIds.includes(st.storeId);
                        return (
                          <label
                            key={st.storeId}
                            className="inline-flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedStoreIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== st.storeId)
                                    : [...prev, st.storeId]
                                )
                              }
                              className="h-4 w-4 accent-[var(--accent)]"
                            />
                            <span>{st.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <Textarea
                  label="Optional note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  helperText="For example: Morning shift cashier."
                />
                <div className="mt-2 flex justify-end gap-2.5">
                  <Button variant="secondary" onClick={() => navigate(ROUTES.TEAM)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" loading={submitting}>
                    Create invitation link
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          <div className="md:col-span-5">
            <Card>
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                {ROLE_LABELS[roleId]} permissions
              </h2>
              <ul className="mt-3 flex flex-col gap-2 text-[13px] leading-[19px] text-[var(--text-secondary)]">
                {ROLE_SUMMARIES[roleId].map((line) => (
                  <li key={line} className="flex gap-2">
                    <span className="text-[var(--accent)]">•</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
