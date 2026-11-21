import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { Button } from '../../components/Button';
import { PermissionDenied } from '../../components/PermissionDenied';
import { useAppStore } from '../../hooks/useAppStore';
import { teamService } from '../../services/teamService';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import type { UserRole } from '../../types';

const ROLE_SUMMARIES: Record<UserRole, string[]> = {
  Owner: [
    'Manage business profile, preferences, and security settings',
    'Invite, change roles, and remove team members',
    'Full access to inventory, sales, purchases, stocktakes, and reports',
  ],
  Manager: [
    'Manage products, stock adjustments, stocktakes, and suppliers',
    'View sales, purchasing, and stock reports',
    'Record sales and receive stock (cannot change business settings or remove owners)',
  ],
  Staff: [
    'Record counter sales and quick sale drafts',
    'Receive incoming stock and enter stocktake counts',
    'View inventory availability (cannot view financial reports or change settings)',
  ],
};

export function InviteTeamPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, activeMerchant } = useAppStore();

  const [contact, setContact] = useState('');
  const [role, setRole] = useState<UserRole>('Staff');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user?.role !== 'Owner') {
    return (
      <PermissionDenied
        title="Only owners can invite team members"
        description="Ask the business owner to send new team invitations."
      />
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim()) {
      setError('Enter an email address or phone number.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await teamService.inviteMember(activeMerchant.id, { contact, role, note });
      showToast({
        variant: 'success',
        title: 'Invitation created',
        description: `${contact} added as Pending invitation (${role}).`,
      });
      navigate(ROUTES.TEAM);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Invite team member"
        subtitle={`Add a manager or staff member to ${activeMerchant.name}.`}
        breadcrumbs={[
          { label: 'Team and access', to: ROUTES.TEAM },
          { label: 'Invite' },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
        <div className="md:col-span-7">
          <Card>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <Input
                label="Email or phone number"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                error={error}
                required
              />
              <Select
                label="Role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                options={[
                  { value: 'Staff', label: 'Staff' },
                  { value: 'Manager', label: 'Manager' },
                  { value: 'Owner', label: 'Owner' },
                ]}
              />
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
                  Send invitation
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <div className="md:col-span-5">
          <Card>
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {role} permissions summary
            </h2>
            <ul className="mt-3 flex flex-col gap-2 text-[13px] leading-[19px] text-[var(--text-secondary)]">
              {ROLE_SUMMARIES[role].map((line) => (
                <li key={line} className="flex gap-2">
                  <span className="text-[var(--accent)]">•</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
