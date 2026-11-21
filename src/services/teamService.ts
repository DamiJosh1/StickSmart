import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { TeamMember, UserRole } from '../types';

export const teamService = {
  async listTeam(merchantId: string): Promise<TeamMember[]> {
    await simulateDelay(140);
    return getStoreState().team.filter((t) => t.merchantId === merchantId);
  },

  async inviteMember(
    merchantId: string,
    input: { contact: string; role: UserRole; note?: string }
  ): Promise<TeamMember> {
    await simulateDelay(220);
    if (!input.contact.trim()) {
      throw new Error('Enter an email address or phone number.');
    }
    const created: TeamMember = {
      id: `tm_${Date.now()}`,
      merchantId,
      name: input.contact.includes('@') ? input.contact.split('@')[0] : 'Invited team member',
      contact: input.contact.trim(),
      role: input.role,
      status: 'Pending invitation',
      invitedNote: input.note?.trim() || undefined,
      joinedAt: new Date().toISOString(),
    };

    setStoreState((prev) => ({
      ...prev,
      team: [...prev.team, created],
      notifications: [
        {
          id: `notif_${Date.now()}`,
          merchantId,
          type: 'team_invitation',
          title: 'Team invitation sent',
          context: `${created.contact} was invited as ${created.role}.`,
          timestamp: new Date().toISOString(),
          read: false,
          priority: 'normal',
          actionLabel: 'View team',
          actionRoute: '/team',
        },
        ...prev.notifications,
      ],
    }));
    return created;
  },

  async updateMemberRole(memberId: string, role: UserRole): Promise<void> {
    await simulateDelay(180);
    setStoreState((prev) => ({
      ...prev,
      team: prev.team.map((m) => (m.id === memberId ? { ...m, role } : m)),
    }));
  },

  async removeMember(memberId: string): Promise<void> {
    await simulateDelay(200);
    setStoreState((prev) => ({
      ...prev,
      team: prev.team.filter((m) => m.id !== memberId),
    }));
  },
};
