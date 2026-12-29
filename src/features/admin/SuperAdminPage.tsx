import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileCheck2,
  Globe,
  KeyRound,
  Layers,
  LogOut,
  Megaphone,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { LaunchCampaignStudio } from './LaunchCampaignStudio';
import { useToast } from '../../app/ToastContext';
import { BrandWordmark } from '../../components/BrandWordmark';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PermissionDenied } from '../../components/PermissionDenied';
import { Select } from '../../components/Select';
import { Textarea } from '../../components/Textarea';
import { useAppStore } from '../../hooks/useAppStore';
import { ROUTES } from '../../routes/routes';
import { authService } from '../../services/authService';
import { superAdminService, type PlatformSnapshot } from '../../services/superAdminService';
import {
  APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS,
  isBootstrapSuperAdminEmail,
  computeTrialCountdown,
  evaluateSubscriptionEntitlement,
  formatMinorCurrency,
  hasPlatformPermission,
  type BillingInterval,
  type MerchantDoc,
  type MerchantSubscriptionDoc,
  type PaymentTransactionDoc,
  type PlanDoc,
  type PlatformAdminDoc,
  type PlatformAdminRole,
  type PlatformSettingDoc,
  type SubscriptionState,
  type UserProfileDoc,
} from '../../shared';
import { formatDate, formatDateTime } from '../../utils/formatters';

type AdminTab =
  | 'overview'
  | 'launch_studio'
  | 'users'
  | 'merchants'
  | 'packages'
  | 'subscriptions'
  | 'payments'
  | 'usage'
  | 'admins'
  | 'notifications'
  | 'audit'
  | 'settings'
  | 'profile';

const TAB_ITEMS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview & Revenue', icon: Activity },
  { id: 'launch_studio', label: 'Launch Studio', icon: Megaphone },
  { id: 'users', label: 'Registered Users', icon: UserCheck },
  { id: 'merchants', label: 'Merchants & Trials', icon: Building2 },
  { id: 'packages', label: 'Packages', icon: Layers },
  { id: 'subscriptions', label: 'Subscriptions', icon: Clock },
  { id: 'payments', label: 'Payments & Refunds', icon: CreditCard },
  { id: 'usage', label: 'Usage Monitor', icon: Eye },
  { id: 'admins', label: 'Admins & Access', icon: Users },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'audit', label: 'Audit Logs', icon: FileCheck2 },
  { id: 'settings', label: 'Platform Settings', icon: Settings },
  { id: 'profile', label: 'Profile & Password', icon: KeyRound },
];

export function SuperAdminPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, platformAdminProfile, isPlatformAdmin, hasWorkspace } = useAppStore();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [snapshot, setSnapshot] = useState<PlatformSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [merchantSearch, setMerchantSearch] = useState('');
  const [merchantStateFilter, setMerchantStateFilter] = useState<string>('all');
  const [subStateFilter, setSubStateFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');

  // Inspect Merchant Modal
  const [inspectedMerchant, setInspectedMerchant] = useState<MerchantDoc | null>(null);
  const [supportNoteInput, setSupportNoteInput] = useState('');

  // Suspend / Reactivate Modal
  const [statusTarget, setStatusTarget] = useState<{
    merchant: MerchantDoc;
    action: 'suspend' | 'reactivate';
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  // Trial Adjust Modal
  const [trialTarget, setTrialTarget] = useState<{
    merchant: MerchantDoc;
    action: 'extend' | 'shorten' | 'end_now';
  } | null>(null);
  const [trialDaysDelta, setTrialDaysDelta] = useState('7');
  const [trialReason, setTrialReason] = useState('');
  const [trialSaving, setTrialSaving] = useState(false);

  // Delete Test User Modal
  const [deleteUserTarget, setDeleteUserTarget] = useState<{
    profile: UserProfileDoc;
    bizName: string | null;
  } | null>(null);
  const [deleteUserWorkspaceToo, setDeleteUserWorkspaceToo] = useState(true);
  const [deleteUserReason, setDeleteUserReason] = useState('');
  const [deleteUserSaving, setDeleteUserSaving] = useState(false);

  // Delete Test Workspace Modal
  const [deleteMerchantTarget, setDeleteMerchantTarget] = useState<MerchantDoc | null>(null);
  const [deleteMerchantReason, setDeleteMerchantReason] = useState('');
  const [deleteMerchantSaving, setDeleteMerchantSaving] = useState(false);

  // Subscription Override Modal
  const [overrideTarget, setOverrideTarget] = useState<MerchantDoc | null>(null);
  const [overridePlanId, setOverridePlanId] = useState('growth');
  const [overrideInterval, setOverrideInterval] = useState<BillingInterval>('monthly');
  const [overrideDurationDays, setOverrideDurationDays] = useState('30');
  const [overrideComped, setOverrideComped] = useState(true);
  const [overrideDiscountNote, setOverrideDiscountNote] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideSaving, setOverrideSaving] = useState(false);

  // Package Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planIdInput, setPlanIdInput] = useState('');
  const [planNameInput, setPlanNameInput] = useState('');
  const [planDescInput, setPlanDescInput] = useState('');
  const [ngnMonthMajor, setNgnMonthMajor] = useState('4500');
  const [ngnAnnualMajor, setNgnAnnualMajor] = useState('45000');
  const [usdMonthMajor, setUsdMonthMajor] = useState('5');
  const [usdAnnualMajor, setUsdAnnualMajor] = useState('50');
  const [maxStoresInput, setMaxStoresInput] = useState('1');
  const [maxStaffInput, setMaxStaffInput] = useState('2');
  const [maxProductsInput, setMaxProductsInput] = useState('500');
  const [maxAiInput, setMaxAiInput] = useState('20');
  const [planStatusInput, setPlanStatusInput] = useState<'draft' | 'active' | 'archived'>('active');
  const [planSortInput, setPlanSortInput] = useState('1');
  const [planFeatures, setPlanFeatures] = useState({
    reportsExport: true,
    aiAssistant: true,
    multiStore: false,
    auditHistory: true,
  });
  const [planReason, setPlanReason] = useState('');
  const [planSaving, setPlanSaving] = useState(false);

  // Refund Modal
  const [refundTarget, setRefundTarget] = useState<PaymentTransactionDoc | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundPhrase, setRefundPhrase] = useState('');
  const [refundSaving, setRefundSaving] = useState(false);
  const [reconcilingRef, setReconcilingRef] = useState<string | null>(null);

  // Platform Admin Modal
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminUidInput, setAdminUidInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminNameInput, setAdminNameInput] = useState('');
  const [adminRoleInput, setAdminRoleInput] = useState<PlatformAdminRole>('support_admin');
  const [adminStatusInput, setAdminStatusInput] = useState<'active' | 'suspended'>('active');
  const [adminReason, setAdminReason] = useState('');
  const [adminSaving, setAdminSaving] = useState(false);

  // Platform Settings & Notification Triggers form
  const [settingsForm, setSettingsForm] = useState<PlatformSettingDoc | null>(null);
  const [settingsReason, setSettingsReason] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Admin Profile & Password state
  const [adminCurrentPassword, setAdminCurrentPassword] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminPwdSaving, setAdminPwdSaving] = useState(false);
  const [adminPwdError, setAdminPwdError] = useState('');
  const [adminPwdSuccess, setAdminPwdSuccess] = useState('');
  const [adminResetSending, setAdminResetSending] = useState(false);

  const actorRole: PlatformAdminRole =
    isBootstrapSuperAdminEmail(user?.email)
      ? 'platform_super_admin'
      : platformAdminProfile?.status === 'active'
      ? platformAdminProfile.role
      : 'readonly_analyst';

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await superAdminService.loadPlatformSnapshot();
      setSnapshot(data);
      setSettingsForm(data.platformSettings);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load platform administration records.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isPlatformAdmin) {
      void loadSnapshot();
    } else {
      setLoading(false);
    }
  }, [isPlatformAdmin, loadSnapshot]);

  const subByMerchant = useMemo(() => {
    const map = new Map<string, MerchantSubscriptionDoc>();
    for (const s of snapshot?.subscriptions ?? []) {
      map.set(s.merchantId, s);
    }
    return map;
  }, [snapshot?.subscriptions]);

  const ownerByMerchant = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const mem of snapshot?.memberships ?? []) {
      if (mem.roleId === 'owner') {
        map.set(mem.merchantId, { name: mem.displayName, email: mem.email });
      }
    }
    return map;
  }, [snapshot?.memberships]);

  const staffCountByMerchant = useMemo(() => {
    const map = new Map<string, number>();
    for (const mem of snapshot?.memberships ?? []) {
      if (mem.status === 'active') {
        map.set(mem.merchantId, (map.get(mem.merchantId) ?? 0) + 1);
      }
    }
    return map;
  }, [snapshot?.memberships]);

  const evaluatedRows = useMemo(() => {
    if (!snapshot) return [];
    const nowMs = Date.parse(snapshot.serverTimeIso) || Date.now();
    return snapshot.merchants.map((m) => {
      const sub = subByMerchant.get(m.merchantId) ?? null;
      const stores = snapshot.storesByMerchant[m.merchantId] ?? [];
      const activeStores = stores.filter((s) => s.status === 'active').length || m.counters.storeCount;
      const staffCount = staffCountByMerchant.get(m.merchantId) ?? m.counters.memberCount ?? 1;
      const productCount = Number(
        (m.counters as unknown as Record<string, unknown>)?.productCount ?? 0
      );
      const ent = evaluateSubscriptionEntitlement(
        sub,
        snapshot.plans,
        snapshot.platformSettings,
        {
          storeCount: activeStores,
          staffCount,
          productCount,
          aiScansUsedThisMonth: sub?.aiScansUsedThisMonth ?? 0,
        },
        m.status,
        nowMs
      );
      return {
        merchant: m,
        sub,
        ent,
        owner: ownerByMerchant.get(m.merchantId),
        activeStores,
        staffCount,
        productCount,
        hasProductCounter:
          typeof (m.counters as unknown as Record<string, unknown>)?.productCount === 'number',
      };
    });
  }, [snapshot, subByMerchant, ownerByMerchant, staffCountByMerchant]);

  const metrics = useMemo(() => {
    if (!snapshot) return null;
    const totalMerchants = evaluatedRows.length;
    const trialingCount = evaluatedRows.filter((r) => r.ent.state === 'trialing').length;
    const activePaidCount = evaluatedRows.filter((r) => r.ent.state === 'active').length;
    const graceOrPastDueCount = evaluatedRows.filter(
      (r) => r.ent.state === 'grace_period' || r.ent.state === 'past_due'
    ).length;
    const suspendedCount = evaluatedRows.filter((r) => r.ent.state === 'suspended').length;
    const expiredCount = evaluatedRows.filter((r) => r.ent.state === 'expired').length;

    let ngnCollected = 0;
    let ngnRefunded = 0;
    let usdCollected = 0;
    let usdRefunded = 0;

    for (const tx of snapshot.transactions) {
      const cur = (tx.actualCurrency || tx.requestedCurrency) as 'NGN' | 'USD';
      const settled = tx.actualAmountMinor ?? tx.expectedAmountMinor;
      if (tx.status === 'success') {
        if (cur === 'USD') usdCollected += settled;
        else ngnCollected += settled;
      } else if (tx.status === 'refunded') {
        if (cur === 'USD') {
          usdCollected += settled;
          usdRefunded += tx.refundAmountMinor ?? settled;
        } else {
          ngnCollected += settled;
          ngnRefunded += tx.refundAmountMinor ?? settled;
        }
      }
    }

    // MRR normalized from verified Paystack-paid active recurring subscriptions (comped excluded)
    let ngnMrr = 0;
    let usdMrr = 0;
    for (const r of evaluatedRows) {
      if (
        r.ent.state !== 'active' ||
        !r.sub ||
        r.sub.provider !== 'paystack' ||
        r.sub.comped
      ) {
        continue;
      }
      const plan = snapshot.plans.find((p) => p.planId === r.sub!.planId);
      if (!plan) continue;
      if (r.sub.preferredCurrency === 'USD') {
        usdMrr +=
          r.sub.preferredInterval === 'annual'
            ? Math.round(plan.usdAnnualMinor / 12)
            : plan.usdMonthlyMinor;
      } else {
        ngnMrr +=
          r.sub.preferredInterval === 'annual'
            ? Math.round(plan.ngnAnnualMinor / 12)
            : plan.ngnMonthlyMinor;
      }
    }

    return {
      totalMerchants,
      trialingCount,
      activePaidCount,
      graceOrPastDueCount,
      suspendedCount,
      expiredCount,
      ngnCollected,
      ngnRefunded,
      ngnNet: ngnCollected - ngnRefunded,
      ngnMrr,
      ngnArr: ngnMrr * 12,
      usdCollected,
      usdRefunded,
      usdNet: usdCollected - usdRefunded,
      usdMrr,
      usdArr: usdMrr * 12,
    };
  }, [snapshot, evaluatedRows]);

  const merchantNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of snapshot?.merchants ?? []) {
      map.set(m.merchantId, m.businessName);
    }
    return map;
  }, [snapshot?.merchants]);

  const membershipByUid = useMemo(() => {
    const map = new Map<string, { merchantId: string; roleId: string }>();
    for (const m of snapshot?.memberships ?? []) {
      if (m.status === 'active' && !map.has(m.uid)) {
        map.set(m.uid, { merchantId: m.merchantId, roleId: m.roleId });
      }
    }
    return map;
  }, [snapshot?.memberships]);

  const isProtectedAdminAccount = (email?: string | null, emailVerified?: boolean | null) => {
    const norm = (email || '').trim().toLowerCase();
    if (norm === 'officialdylalux@gmail.com') return true;
    if (norm === 'sticksmartix@gmail.com' && Boolean(emailVerified)) return true;
    return false;
  };

  const userProfileByUid = useMemo(() => {
    const map = new Map<string, UserProfileDoc>();
    for (const u of snapshot?.registeredUsers ?? []) {
      map.set(u.uid, u);
    }
    return map;
  }, [snapshot?.registeredUsers]);

  const customerUsers = useMemo(
    () =>
      (snapshot?.registeredUsers ?? []).filter(
        (u) => !isProtectedAdminAccount(u.email, u.emailVerified)
      ),
    [snapshot?.registeredUsers]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return (snapshot?.registeredUsers ?? []).filter((u) => {
      if (userFilter === 'customers' && isProtectedAdminAccount(u.email, u.emailVerified)) {
        return false;
      }
      if (userFilter === 'verified' && !u.emailVerified) return false;
      if (userFilter === 'unverified' && u.emailVerified) return false;
      if (userFilter === 'onboarded' && u.onboarding?.state !== 'complete') return false;
      if (userFilter === 'pending_onboarding' && u.onboarding?.state === 'complete') return false;
      if (!q) return true;
      const linkedMerchantId =
        u.activeMerchantId ||
        u.onboarding?.merchantId ||
        membershipByUid.get(u.uid)?.merchantId ||
        '';
      const linkedBizName = merchantNameById.get(linkedMerchantId) || '';
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        linkedBizName.toLowerCase().includes(q)
      );
    });
  }, [snapshot?.registeredUsers, userSearch, userFilter, membershipByUid, merchantNameById]);

  const filteredMerchants = useMemo(() => {
    const q = merchantSearch.trim().toLowerCase();
    return evaluatedRows.filter((row) => {
      if (merchantStateFilter !== 'all' && row.ent.state !== merchantStateFilter) return false;
      if (!q) return true;
      return (
        row.merchant.businessName.toLowerCase().includes(q) ||
        row.merchant.merchantId.toLowerCase().includes(q) ||
        (row.owner?.email.toLowerCase().includes(q) ?? false) ||
        (row.owner?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [evaluatedRows, merchantSearch, merchantStateFilter]);

  const knownUserCandidates = useMemo(() => {
    const byUid = new Map<string, { uid: string; email: string; name: string }>();
    for (const u of snapshot?.registeredUsers ?? []) {
      byUid.set(u.uid, { uid: u.uid, email: u.email, name: u.displayName });
    }
    for (const m of snapshot?.memberships ?? []) {
      if (!byUid.has(m.uid)) {
        byUid.set(m.uid, { uid: m.uid, email: m.email, name: m.displayName });
      }
    }
    return Array.from(byUid.values());
  }, [snapshot?.registeredUsers, snapshot?.memberships]);

  if (!isPlatformAdmin) {
    return (
      <div className="min-h-screen bg-[var(--app-bg)] p-6">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <PermissionDenied
            title="Access denied"
            description="You do not have permission to view this page."
          />
          <div className="flex justify-center">
            <Button
              variant="secondary"
              onClick={() => navigate(ROUTES.DASHBOARD, { replace: true })}
            >
              Return to dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const openPlanModal = (plan?: PlanDoc) => {
    if (plan) {
      setEditingPlanId(plan.planId);
      setPlanIdInput(plan.planId);
      setPlanNameInput(plan.name);
      setPlanDescInput(plan.description);
      setNgnMonthMajor(String(plan.ngnMonthlyMinor / 100));
      setNgnAnnualMajor(String(plan.ngnAnnualMinor / 100));
      setUsdMonthMajor(String(plan.usdMonthlyMinor / 100));
      setUsdAnnualMajor(String(plan.usdAnnualMinor / 100));
      setMaxStoresInput(String(plan.limits.maxStores));
      setMaxStaffInput(String(plan.limits.maxStaff));
      setMaxProductsInput(String(plan.limits.maxProducts));
      setMaxAiInput(String(plan.limits.aiScansPerMonth));
      setPlanStatusInput(plan.status);
      setPlanSortInput(String(plan.sortOrder));
      setPlanFeatures({ ...plan.features });
      setPlanReason('');
    } else {
      setEditingPlanId(null);
      setPlanIdInput('');
      setPlanNameInput('');
      setPlanDescInput('');
      setNgnMonthMajor('4500');
      setNgnAnnualMajor('45000');
      setUsdMonthMajor('5');
      setUsdAnnualMajor('50');
      setMaxStoresInput('1');
      setMaxStaffInput('2');
      setMaxProductsInput('500');
      setMaxAiInput('20');
      setPlanStatusInput('active');
      setPlanSortInput(String((snapshot?.plans.length ?? 0) + 1));
      setPlanFeatures({
        reportsExport: true,
        aiAssistant: true,
        multiStore: false,
        auditHistory: true,
      });
      setPlanReason('');
    }
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanSaving(true);
    try {
      await superAdminService.upsertPlan({
        planId: planIdInput.trim().toLowerCase(),
        name: planNameInput.trim(),
        description: planDescInput.trim(),
        ngnMonthlyMinor: Math.round(Number(ngnMonthMajor) * 100),
        ngnAnnualMinor: Math.round(Number(ngnAnnualMajor) * 100),
        usdMonthlyMinor: Math.round(Number(usdMonthMajor) * 100),
        usdAnnualMinor: Math.round(Number(usdAnnualMajor) * 100),
        limits: {
          maxStores: Number(maxStoresInput),
          maxStaff: Number(maxStaffInput),
          maxProducts: Number(maxProductsInput),
          aiScansPerMonth: Number(maxAiInput),
        },
        features: planFeatures,
        sortOrder: Number(planSortInput) || 1,
        status: planStatusInput,
        reason: planReason,
      });
      setPlanModalOpen(false);
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Package saved and synced' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Package update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPlanSaving(false);
    }
  };

  const handleMovePlan = async (planId: string, dir: -1 | 1) => {
    if (!snapshot) return;
    const ordered = [...snapshot.plans].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = ordered.findIndex((p) => p.planId === planId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const next = [...ordered];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    try {
      await superAdminService.reorderPlans(next.map((p) => p.planId));
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Package display order updated' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Reorder failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleMerchantStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusTarget) return;
    setStatusSaving(true);
    try {
      await superAdminService.setMerchantAccountStatus({
        merchantId: statusTarget.merchant.merchantId,
        action: statusTarget.action,
        reason: statusReason,
      });
      setStatusTarget(null);
      setStatusReason('');
      await loadSnapshot();
      showToast({
        variant: 'success',
        title:
          statusTarget.action === 'suspend'
            ? 'Merchant account suspended'
            : 'Merchant account reactivated',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Action failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setStatusSaving(false);
    }
  };

  const handleDeleteUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteUserTarget) return;
    setDeleteUserSaving(true);
    try {
      const deletedUid = deleteUserTarget.profile.uid;
      const deletedEmail = deleteUserTarget.profile.email;
      const res = await superAdminService.deleteRegisteredUser({
        uid: deletedUid,
        reason: deleteUserReason.trim() || 'Removed test account',
        deleteWorkspace: deleteUserWorkspaceToo,
      });
      const removedMerchantSet = new Set(res.deletedMerchantIds);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              registeredUsers: prev.registeredUsers.filter((u) => u.uid !== deletedUid),
              memberships: prev.memberships.filter(
                (m) => m.uid !== deletedUid && !removedMerchantSet.has(m.merchantId)
              ),
              merchants: prev.merchants.filter((m) => !removedMerchantSet.has(m.merchantId)),
              subscriptions: prev.subscriptions.filter(
                (s) => !removedMerchantSet.has(s.merchantId)
              ),
            }
          : prev
      );
      setDeleteUserTarget(null);
      setDeleteUserReason('');
      setDeleteUserWorkspaceToo(true);
      await loadSnapshot();
      showToast({
        variant: 'success',
        title: 'User deleted from database',
        description:
          res.deletedMerchantIds.length > 0
            ? `${deletedEmail} and ${res.deletedMerchantIds.length} workspace(s) deleted.`
            : `${deletedEmail} deleted.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not delete user',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleteUserSaving(false);
    }
  };

  const handleDeleteMerchantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteMerchantTarget) return;
    setDeleteMerchantSaving(true);
    try {
      const deletedId = deleteMerchantTarget.merchantId;
      const deletedName = deleteMerchantTarget.businessName;
      await superAdminService.deleteMerchantWorkspace({
        merchantId: deletedId,
        reason: deleteMerchantReason.trim() || 'Removed test workspace',
      });
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              merchants: prev.merchants.filter((m) => m.merchantId !== deletedId),
              memberships: prev.memberships.filter((m) => m.merchantId !== deletedId),
              subscriptions: prev.subscriptions.filter((s) => s.merchantId !== deletedId),
            }
          : prev
      );
      setDeleteMerchantTarget(null);
      setDeleteMerchantReason('');
      await loadSnapshot();
      showToast({
        variant: 'success',
        title: 'Workspace deleted',
        description: `${deletedName} removed from the database.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not delete workspace',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleteMerchantSaving(false);
    }
  };

  const handleTrialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trialTarget) return;
    setTrialSaving(true);
    try {
      await superAdminService.adjustMerchantTrial({
        merchantId: trialTarget.merchant.merchantId,
        action: trialTarget.action,
        daysDelta: trialTarget.action === 'end_now' ? undefined : Number(trialDaysDelta) || 7,
        reason: trialReason,
      });
      setTrialTarget(null);
      setTrialReason('');
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Trial updated & audited' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Trial adjustment failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTrialSaving(false);
    }
  };

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setOverrideSaving(true);
    try {
      await superAdminService.overrideMerchantSubscription({
        merchantId: overrideTarget.merchantId,
        planId: overridePlanId,
        interval: overrideInterval,
        durationDays: Number(overrideDurationDays) || 30,
        comped: overrideComped,
        discountNote: overrideDiscountNote.trim() || undefined,
        reason: overrideReason,
      });
      setOverrideTarget(null);
      setOverrideReason('');
      setOverrideDiscountNote('');
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Subscription override applied' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Override failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setOverrideSaving(false);
    }
  };

  const handleReconcile = async (reference: string) => {
    setReconcilingRef(reference);
    try {
      const res = await superAdminService.reconcilePaystackPayment(reference);
      await loadSnapshot();
      showToast({
        variant: res.status === 'success' ? 'success' : 'info',
        title: 'Paystack reconciliation complete',
        description: res.message,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Reconciliation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setReconcilingRef(null);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setRefundSaving(true);
    try {
      const res = await superAdminService.issuePaystackRefund({
        reference: refundTarget.reference,
        merchantId: refundTarget.merchantId,
        reason: refundReason,
        confirmationPhrase: refundPhrase,
      });
      setRefundTarget(null);
      setRefundReason('');
      setRefundPhrase('');
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Refund issued', description: res.message });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Refund failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRefundSaving(false);
    }
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminSaving(true);
    try {
      await superAdminService.upsertPlatformAdmin({
        uid: adminUidInput.trim(),
        email: adminEmailInput.trim(),
        displayName: adminNameInput.trim(),
        role: adminRoleInput,
        status: adminStatusInput,
        reason: adminReason,
      });
      setAdminModalOpen(false);
      setAdminReason('');
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Platform admin updated' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Admin update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAdminSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSettingsSaving(true);
    try {
      const updated = await superAdminService.updatePlatformSettings(
        {
          trialDays: Number(settingsForm.trialDays),
          gracePeriodDays: Number(settingsForm.gracePeriodDays),
          requireCardForTrial: settingsForm.requireCardForTrial,
          paystackTestModeOnly: false,
          usdInternationalPaymentsEnabled: settingsForm.usdInternationalPaymentsEnabled,
          supportEmail: settingsForm.supportEmail,
          supportPhone: settingsForm.supportPhone,
          supportHours: settingsForm.supportHours,
          refundPolicySummary: settingsForm.refundPolicySummary,
          cancellationPolicySummary: settingsForm.cancellationPolicySummary,
          notificationTriggers: settingsForm.notificationTriggers,
        },
        settingsReason
      );
      setSettingsForm(updated);
      setSettingsReason('');
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Platform settings saved & audited' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Settings update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPwdError('');
    setAdminPwdSuccess('');
    const providers = authService.getSignInProviders();
    const hasPassword = providers.includes('password');
    if (hasPassword && !adminCurrentPassword) {
      setAdminPwdError('Enter your current password.');
      return;
    }
    if (adminNewPassword.length < 8) {
      setAdminPwdError('New password must be at least 8 characters.');
      return;
    }
    if (adminNewPassword !== adminConfirmPassword) {
      setAdminPwdError('New password and confirmation do not match.');
      return;
    }
    setAdminPwdSaving(true);
    try {
      const outcome = await authService.resetPassword(
        adminNewPassword,
        hasPassword ? adminCurrentPassword : undefined
      );
      setAdminCurrentPassword('');
      setAdminNewPassword('');
      setAdminConfirmPassword('');
      const msg =
        outcome === 'linked'
          ? 'Password added to your account. You can now sign in with your email and password or Google.'
          : 'Your password has been updated.';
      setAdminPwdSuccess(msg);
      showToast({ variant: 'success', title: outcome === 'linked' ? 'Password set' : 'Password updated' });
    } catch (err) {
      setAdminPwdError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setAdminPwdSaving(false);
    }
  };

  const handleSendAdminResetLink = async () => {
    if (!user?.email) return;
    setAdminPwdError('');
    setAdminPwdSuccess('');
    setAdminResetSending(true);
    try {
      await authService.requestPasswordReset(user.email);
      setAdminPwdSuccess(`Password reset email sent to ${user.email}. Check your inbox or spam folder.`);
      showToast({ variant: 'success', title: 'Reset link sent' });
    } catch (err) {
      setAdminPwdError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setAdminResetSending(false);
    }
  };

  const handleSaveSupportNote = async () => {
    if (!inspectedMerchant) return;
    try {
      await superAdminService.saveSupportNote(inspectedMerchant.merchantId, supportNoteInput);
      await loadSnapshot();
      showToast({ variant: 'success', title: 'Support note saved' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not save note',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)]">
      {/* Standalone Internal Platform Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 md:px-8">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandWordmark size="sm" />
            <span className="text-[var(--border-strong)]">|</span>
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[var(--accent)]" />
              <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                Platform Super Admin
              </span>
              <span className="rounded-[6px] border border-[var(--border)] bg-[var(--app-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {actorRole}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {snapshot && (
              <span
                className={`rounded-[6px] border px-2.5 py-1 text-[11px] font-semibold ${
                  snapshot.paystackStatus.configured
                    ? 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]'
                    : 'border-[var(--warning)]/40 bg-[var(--warning-bg)] text-[var(--warning)]'
                }`}
              >
                Paystack:{' '}
                {snapshot.paystackStatus.configured
                  ? snapshot.paystackStatus.mode.toUpperCase()
                  : 'KEY NOT SET'}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={loadSnapshot}
            >
              Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(ROUTES.HOME_PAGE)}
            >
              View Home Page
            </Button>
            {hasWorkspace && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(ROUTES.DASHBOARD)}
              >
                Merchant workspace
              </Button>
            )}
            <Button
              variant="tertiary"
              size="sm"
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              onClick={async () => {
                await authService.logout();
                navigate(ROUTES.LOGIN);
              }}
            >
              Sign out
            </Button>
          </div>
        </div>

        {/* Navigation Tab Rail */}
        <nav
          aria-label="Platform admin sections"
          className="mx-auto mt-3 flex max-w-[1440px] gap-1.5 overflow-x-auto pb-1"
        >
          {TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-pale)] text-[var(--accent)]'
                    : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-8">
        {loadError && (
          <div
            role="alert"
            className="mb-5 flex items-center gap-2 rounded-[8px] border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger)]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {tab === 'launch_studio' ? (
          <LaunchCampaignStudio />
        ) : loading && !snapshot ? (
          <Card>
            <p className="py-12 text-center text-[13px] text-[var(--text-secondary)]">
              Loading StickSmart platform telemetry &amp; ledger...
            </p>
          </Card>
        ) : snapshot && metrics ? (
          <>
            {/* 1. OVERVIEW & REVENUE */}
            {tab === 'overview' && (
              <div className="space-y-6">
                {/* Real Registered Users & Exact Site Traffic Metrics */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Card padding="sm">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Customer accounts
                      </p>
                      <UserCheck className="h-4 w-4 text-[var(--accent)]" />
                    </div>
                    <p className="mt-1.5 text-[24px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {customerUsers.length.toLocaleString()}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                      {customerUsers.filter((u) => u.emailVerified).length} verified ·{' '}
                      {customerUsers.filter((u) => u.onboarding?.state === 'complete').length} with
                      shop · {snapshot.registeredUsers.length} total incl. admin
                    </p>
                  </Card>

                  <Card padding="sm">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Total site visits
                      </p>
                      <Globe className="h-4 w-4 text-[var(--accent)]" />
                    </div>
                    <p className="mt-1.5 text-[24px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {snapshot.siteAnalytics.totalVisits.toLocaleString()}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                      {snapshot.siteAnalytics.todayVisits.toLocaleString()} today (UTC)
                    </p>
                  </Card>

                  <Card padding="sm">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Unique visitors
                      </p>
                      <Users className="h-4 w-4 text-[var(--accent)]" />
                    </div>
                    <p className="mt-1.5 text-[24px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {snapshot.siteAnalytics.uniqueVisitors.toLocaleString()}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                      {snapshot.siteAnalytics.totalSessions.toLocaleString()} total visit sessions
                    </p>
                  </Card>

                  <Card padding="sm">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Total real clicks
                      </p>
                      <MousePointerClick className="h-4 w-4 text-[var(--accent)]" />
                    </div>
                    <p className="mt-1.5 text-[24px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {snapshot.siteAnalytics.totalClicks.toLocaleString()}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                      {snapshot.siteAnalytics.todayClicks.toLocaleString()} clicks today (excludes
                      /admin)
                    </p>
                  </Card>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    { label: 'Registered merchants', value: metrics.totalMerchants },
                    { label: 'Active 7-day trials', value: metrics.trialingCount },
                    { label: 'Active paid plans', value: metrics.activePaidCount },
                    { label: 'Grace / Past-due', value: metrics.graceOrPastDueCount },
                    { label: 'Expired (Read-only)', value: metrics.expiredCount },
                    { label: 'Suspended', value: metrics.suspendedCount },
                  ].map((stat) => (
                    <Card key={stat.label} padding="sm">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {stat.label}
                      </p>
                      <p className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
                        {stat.value}
                      </p>
                    </Card>
                  ))}
                </div>

                {/* Live Site Visits & Real Clicks Breakdown */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  <Card>
                    <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                      <div>
                        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                          Daily Visits &amp; Clicks
                        </h2>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          Exact daily counters (UTC)
                        </p>
                      </div>
                      <Button variant="tertiary" size="sm" onClick={() => setTab('users')}>
                        View users ({customerUsers.length})
                      </Button>
                    </div>
                    {snapshot.siteAnalytics.dailyHistory.length === 0 ? (
                      <p className="py-6 text-center text-[12px] text-[var(--text-secondary)]">
                        No visits recorded yet. Real counts appear as visitors open any page.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[12px]">
                          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            <tr>
                              <th className="py-2 font-medium">Date</th>
                              <th className="py-2 text-right font-medium">Visits</th>
                              <th className="py-2 text-right font-medium">Visitors</th>
                              <th className="py-2 text-right font-medium">Clicks</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                            {snapshot.siteAnalytics.dailyHistory.slice(0, 10).map((d) => (
                              <tr key={d.dateKey}>
                                <td className="py-2 font-mono text-[11px]">{d.dateKey}</td>
                                <td className="py-2 text-right font-medium">{d.visits}</td>
                                <td className="py-2 text-right">{d.newVisitors}</td>
                                <td className="py-2 text-right font-semibold text-[var(--accent)]">
                                  {d.clicks}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>

                  <Card>
                    <div className="mb-3 border-b border-[var(--border-subtle)] pb-2.5">
                      <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        Visits by Page Route
                      </h2>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        Exact page views &amp; clicks per page
                      </p>
                    </div>
                    {snapshot.siteAnalytics.topRoutes.length === 0 ? (
                      <p className="py-6 text-center text-[12px] text-[var(--text-secondary)]">
                        No page routes recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                        {snapshot.siteAnalytics.topRoutes.slice(0, 10).map((rt) => (
                          <div
                            key={rt.targetId}
                            className="flex items-center justify-between gap-2 py-2"
                          >
                            <span className="truncate font-mono text-[12px] text-[var(--text-primary)]">
                              {rt.routeKey}
                            </span>
                            <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                              <strong className="text-[var(--text-primary)]">{rt.visits}</strong>{' '}
                              visits · {rt.clicks} clicks
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  <Card>
                    <div className="mb-3 border-b border-[var(--border-subtle)] pb-2.5">
                      <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        Top Clicked Actions
                      </h2>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        Real button &amp; link interactions
                      </p>
                    </div>
                    {snapshot.siteAnalytics.topClickTargets.length === 0 ? (
                      <p className="py-6 text-center text-[12px] text-[var(--text-secondary)]">
                        No interactive control clicks recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                        {snapshot.siteAnalytics.topClickTargets.slice(0, 10).map((ck) => (
                          <div
                            key={ck.targetId}
                            className="flex items-center justify-between gap-2 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[var(--text-primary)]">
                                {ck.label}
                              </p>
                              <p className="truncate font-mono text-[11px] text-[var(--text-tertiary)]">
                                {ck.routeKey}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-[6px] bg-[var(--surface-muted)] px-2 py-0.5 font-semibold tabular-nums text-[var(--accent)]">
                              {ck.clicks}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>

                {/* Strict NGN vs USD Revenue Separation */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <Card>
                    <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                      <div>
                        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                          NGN Revenue Ledger (₦)
                        </h2>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          Settled Nigerian Naira transactions &amp; normalized recurring MRR
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                        INTEGER KOBO
                      </span>
                    </div>
                    <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Gross collected (Paystack settled)</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.ngnCollected, 'NGN')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Verified refunds</dt>
                        <dd className="font-semibold tabular-nums text-[var(--danger)]">
                          −{formatMinorCurrency(metrics.ngnRefunded, 'NGN')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="font-semibold text-[var(--text-primary)]">Net NGN collections</dt>
                        <dd className="text-[15px] font-bold tabular-nums text-[var(--accent)]">
                          {formatMinorCurrency(metrics.ngnNet, 'NGN')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">
                          Normalized MRR (paid active recurring)
                        </dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.ngnMrr, 'NGN')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Run-rate ARR (MRR × 12)</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.ngnArr, 'NGN')}
                        </dd>
                      </div>
                    </dl>
                  </Card>

                  <Card>
                    <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                      <div>
                        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                          USD Revenue Ledger ($)
                        </h2>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          Tracked strictly separately from NGN, zero dynamic conversion
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                        INTEGER CENTS
                      </span>
                    </div>
                    <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Gross collected (Paystack settled)</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.usdCollected, 'USD')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Verified refunds</dt>
                        <dd className="font-semibold tabular-nums text-[var(--danger)]">
                          −{formatMinorCurrency(metrics.usdRefunded, 'USD')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="font-semibold text-[var(--text-primary)]">Net USD collections</dt>
                        <dd className="text-[15px] font-bold tabular-nums text-[var(--accent)]">
                          {formatMinorCurrency(metrics.usdNet, 'USD')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">
                          Normalized MRR (paid active recurring)
                        </dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.usdMrr, 'USD')}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Run-rate ARR (MRR × 12)</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatMinorCurrency(metrics.usdArr, 'USD')}
                        </dd>
                      </div>
                    </dl>
                  </Card>
                </div>

                {/* Recent Admin Audit Feed */}
                <Card>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      Recent sensitive platform activity
                    </h2>
                    <Button variant="tertiary" size="sm" onClick={() => setTab('audit')}>
                      View full audit trail
                    </Button>
                  </div>
                  {snapshot.auditLogs.length === 0 ? (
                    <p className="py-4 text-[13px] text-[var(--text-secondary)]">
                      No administrative audit events logged yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] text-[13px]">
                      {snapshot.auditLogs.slice(0, 6).map((log) => (
                        <div key={log.logId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                          <div>
                            <span className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">
                              {log.action}
                            </span>
                            <span className="mx-2 text-[var(--text-tertiary)]">·</span>
                            <span className="text-[var(--text-secondary)]">{log.actorEmail}</span>
                            {log.reason && (
                              <p className="text-[12px] text-[var(--text-secondary)]">
                                Reason: {log.reason}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">
                            {formatDateTime(log.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* 1B. REGISTERED USERS */}
            {tab === 'users' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Registered Users Directory ({customerUsers.length} customers)
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Every account in your database ({snapshot.registeredUsers.length} total
                      including admin accounts). Deleting a user immediately removes them from your
                      database and lowers this count.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
                      <input
                        aria-label="Search registered users"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Name, email, UID, shop..."
                        className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] pr-3 pl-8 text-[13px]"
                      />
                    </div>
                    <select
                      aria-label="Filter registered users"
                      value={userFilter}
                      onChange={(e) => setUserFilter(e.target.value)}
                      className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                    >
                      <option value="all">All accounts ({snapshot.registeredUsers.length})</option>
                      <option value="customers">Customer accounts ({customerUsers.length})</option>
                      <option value="verified">Email verified</option>
                      <option value="unverified">Email unverified</option>
                      <option value="onboarded">Shop created</option>
                      <option value="pending_onboarding">Pending onboarding</option>
                    </select>
                  </div>
                </div>

                {filteredUsers.length === 0 ? (
                  <p className="py-10 text-center text-[13px] text-[var(--text-secondary)]">
                    {snapshot.registeredUsers.length === 0
                      ? 'No user profiles recorded yet.'
                      : 'No registered users match your search filter.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                    <table className="w-full text-left text-[13px]">
                      <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">User</th>
                          <th className="px-3 py-2.5 font-medium">Email verification</th>
                          <th className="px-3 py-2.5 font-medium">Onboarding</th>
                          <th className="px-3 py-2.5 font-medium">Workspace</th>
                          <th className="px-3 py-2.5 font-medium">Registered / Last sign-in</th>
                          {actorRole === 'platform_super_admin' && (
                            <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {filteredUsers.map((u) => {
                          const membership = membershipByUid.get(u.uid);
                          const linkedMerchantId =
                            u.activeMerchantId || u.onboarding?.merchantId || membership?.merchantId;
                          const bizName = linkedMerchantId
                            ? merchantNameById.get(linkedMerchantId) || linkedMerchantId
                            : null;
                          return (
                            <tr key={u.uid} className="hover:bg-[var(--app-bg)]">
                              <td className="px-3 py-3">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {u.displayName}
                                </p>
                                <p className="text-[12px] text-[var(--text-secondary)]">{u.email}</p>
                                <p className="font-mono text-[11px] text-[var(--text-tertiary)]">
                                  {u.uid}
                                </p>
                                {actorRole === 'platform_super_admin' && (
                                  <div className="mt-2 md:hidden">
                                    {isProtectedAdminAccount(u.email, u.emailVerified) ? (
                                      <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                                        Protected
                                      </span>
                                    ) : (
                                      <Button
                                        variant="destructive"
                                        size="sm"
                                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                        onClick={() => {
                                          setDeleteUserTarget({ profile: u, bizName });
                                          setDeleteUserWorkspaceToo(true);
                                          setDeleteUserReason('');
                                        }}
                                      >
                                        Delete
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-3 text-[12px]">
                                <span
                                  className={`inline-flex rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                                    u.emailVerified
                                      ? 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]'
                                      : 'border-[var(--warning)]/40 bg-[var(--warning-bg)] text-[var(--warning)]'
                                  }`}
                                >
                                  {u.emailVerified ? 'Verified' : 'Pending'}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-[12px] capitalize text-[var(--text-secondary)]">
                                {(u.onboarding?.state || 'not_started').replace('_', ' ')}
                              </td>
                              <td className="px-3 py-3 text-[12px]">
                                {bizName ? (
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {bizName}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-tertiary)]">No shop yet</span>
                                )}
                              </td>
                              <td className="px-3 py-3 text-[12px] tabular-nums text-[var(--text-secondary)]">
                                <p>Joined {formatDateTime(u.createdAt)}</p>
                                {u.lastLoginAt && (
                                  <p className="text-[11px] text-[var(--text-tertiary)]">
                                    Last login {formatDateTime(u.lastLoginAt)}
                                  </p>
                                )}
                              </td>
                                {actorRole === 'platform_super_admin' && (
                                  <td className="px-3 py-3 text-right">
                                    {isProtectedAdminAccount(u.email, u.emailVerified) ? (
                                      <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                                        Protected
                                      </span>
                                    ) : (
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                      onClick={() => {
                                        setDeleteUserTarget({ profile: u, bizName });
                                        setDeleteUserWorkspaceToo(true);
                                        setDeleteUserReason('');
                                      }}
                                    >
                                      Delete
                                    </Button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )}

            {/* 2. MERCHANTS & TRIALS */}
            {tab === 'merchants' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Merchant Directory &amp; Trial Management
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Inspect workspace status, manage 7-day trials, or suspend/reactivate with
                      reasoned audit logs. Private shop sales/receipts remain isolated.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
                      <input
                        aria-label="Search merchants"
                        value={merchantSearch}
                        onChange={(e) => setMerchantSearch(e.target.value)}
                        placeholder="Business, owner, email..."
                        className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] pr-3 pl-8 text-[13px]"
                      />
                    </div>
                    <select
                      aria-label="Filter merchant status"
                      value={merchantStateFilter}
                      onChange={(e) => setMerchantStateFilter(e.target.value)}
                      className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                    >
                      <option value="all">All states</option>
                      <option value="trialing">Trialing</option>
                      <option value="active">Active paid</option>
                      <option value="grace_period">Grace period</option>
                      <option value="expired">Expired (Read-only)</option>
                      <option value="suspended">Suspended</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>

                {filteredMerchants.length === 0 ? (
                  <p className="py-10 text-center text-[13px] text-[var(--text-secondary)]">
                    No merchants match your filter criteria.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                    <table className="w-full text-left text-[13px]">
                      <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">Business &amp; Owner</th>
                          <th className="px-3 py-2.5 font-medium">Plan &amp; State</th>
                          <th className="px-3 py-2.5 font-medium">Trial / Period</th>
                          <th className="px-3 py-2.5 font-medium">Branches / Staff</th>
                          <th className="px-3 py-2.5 text-right font-medium">Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {filteredMerchants.map((row) => (
                          <tr key={row.merchant.merchantId} className="hover:bg-[var(--app-bg)]">
                            <td className="px-3 py-3">
                              <p className="font-semibold text-[var(--text-primary)]">
                                {row.merchant.businessName}
                              </p>
                              <p className="text-[12px] text-[var(--text-secondary)]">
                                {row.owner ? `${row.owner.name} · ${row.owner.email}` : row.merchant.ownerUid}
                              </p>
                              <p className="font-mono text-[11px] text-[var(--text-tertiary)]">
                                {row.merchant.merchantId}
                              </p>
                            </td>
                            <td className="px-3 py-3">
                              <p className="font-medium text-[var(--text-primary)]">
                                {row.ent.planName}
                              </p>
                              <p className="text-[12px] capitalize text-[var(--text-secondary)]">
                                {row.ent.state.replace('_', ' ')}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-[12px] tabular-nums">
                              {row.ent.isTrialing && row.sub?.trialExpiresAt ? (
                                <span>
                                  Ends {formatDate(row.sub.trialExpiresAt)} (
                                  {computeTrialCountdown(
                                    row.sub.trialStartedAt,
                                    row.sub.trialExpiresAt,
                                    Date.now()
                                  )?.label ?? `${row.ent.trialDaysRemaining ?? 0}d left`}
                                  )
                                </span>
                              ) : row.sub?.currentPeriodEnd ? (
                                <span>Ends {formatDate(row.sub.currentPeriodEnd)}</span>
                              ) : row.sub?.trialExpiresAt ? (
                                <span>Trial ended {formatDate(row.sub.trialExpiresAt)}</span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-3 text-[12px] tabular-nums">
                              {row.activeStores} store(s) · {row.staffCount} staff
                            </td>
                            <td className="px-3 py-3 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setInspectedMerchant(row.merchant);
                                    setSupportNoteInput(row.sub?.supportNotes ?? '');
                                  }}
                                >
                                  Inspect
                                </Button>
                                {hasPlatformPermission(actorRole, 'trials.manage') && (
                                  <>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => {
                                        setTrialTarget({ merchant: row.merchant, action: 'extend' });
                                        setTrialDaysDelta('7');
                                        setTrialReason('');
                                      }}
                                    >
                                      Extend trial
                                    </Button>
                                    {row.ent.isTrialing && (
                                      <Button
                                        variant="tertiary"
                                        size="sm"
                                        onClick={() => {
                                          setTrialTarget({ merchant: row.merchant, action: 'end_now' });
                                          setTrialReason('');
                                        }}
                                      >
                                        End trial
                                      </Button>
                                    )}
                                  </>
                                )}
                                {hasPlatformPermission(actorRole, 'merchants.suspend') && (
                                  <Button
                                    variant={row.merchant.status === 'suspended' ? 'primary' : 'destructive'}
                                    size="sm"
                                    onClick={() => {
                                      setStatusTarget({
                                        merchant: row.merchant,
                                        action:
                                          row.merchant.status === 'suspended'
                                            ? 'reactivate'
                                            : 'suspend',
                                      });
                                      setStatusReason('');
                                    }}
                                  >
                                    {row.merchant.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                                  </Button>
                                )}
                                {actorRole === 'platform_super_admin' &&
                                  !isProtectedAdminAccount(
                                    row.owner?.email,
                                    userProfileByUid.get(row.merchant.ownerUid)?.emailVerified
                                  ) && (
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                      onClick={() => {
                                        setDeleteMerchantTarget(row.merchant);
                                        setDeleteMerchantReason('');
                                      }}
                                    >
                                      Delete
                                    </Button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )}

            {/* 3. PACKAGES */}
            {tab === 'packages' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                      Subscription Packages
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      NGN and USD prices are edited independently. Edits increment plan version and
                      preserve existing subscriber terms.
                    </p>
                  </div>
                  {hasPlatformPermission(actorRole, 'plans.manage') && (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() => openPlanModal()}
                    >
                      Create package
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {[...snapshot.plans]
                    .sort((a, b) => a.sortOrder - b.sortOrder)
                    .map((plan, idx, arr) => (
                      <Card key={plan.planId}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                              {plan.name}
                            </h3>
                            <p className="font-mono text-[11px] text-[var(--text-tertiary)]">
                              {plan.planId} · v{plan.version} · order #{plan.sortOrder}
                            </p>
                          </div>
                          <span className="rounded-[6px] border border-[var(--border)] bg-[var(--app-bg)] px-2 py-0.5 text-[11px] font-semibold uppercase">
                            {plan.status}
                          </span>
                        </div>
                        <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                          {plan.description}
                        </p>

                        <dl className="mt-4 divide-y divide-[var(--border-subtle)] text-[12px]">
                          <div className="flex justify-between py-2">
                            <dt className="text-[var(--text-secondary)]">NGN Monthly / Annual</dt>
                            <dd className="font-semibold tabular-nums">
                              {formatMinorCurrency(plan.ngnMonthlyMinor, 'NGN')} /{' '}
                              {formatMinorCurrency(plan.ngnAnnualMinor, 'NGN')}
                            </dd>
                          </div>
                          <div className="flex justify-between py-2">
                            <dt className="text-[var(--text-secondary)]">USD Monthly / Annual</dt>
                            <dd className="font-semibold tabular-nums">
                              {formatMinorCurrency(plan.usdMonthlyMinor, 'USD')} /{' '}
                              {formatMinorCurrency(plan.usdAnnualMinor, 'USD')}
                            </dd>
                          </div>
                          <div className="flex justify-between py-2">
                            <dt className="text-[var(--text-secondary)]">Limits (Stores/Staff/Prod/Sticksmartix)</dt>
                            <dd className="font-medium tabular-nums">
                              {plan.limits.maxStores} / {plan.limits.maxStaff} /{' '}
                              {plan.limits.maxProducts.toLocaleString()} / {plan.limits.aiScansPerMonth}
                            </dd>
                          </div>
                        </dl>

                        {hasPlatformPermission(actorRole, 'plans.manage') && (
                          <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                            <div className="flex gap-1">
                              <Button
                                variant="tertiary"
                                size="sm"
                                disabled={idx === 0}
                                onClick={() => handleMovePlan(plan.planId, -1)}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="tertiary"
                                size="sm"
                                disabled={idx === arr.length - 1}
                                onClick={() => handleMovePlan(plan.planId, 1)}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openPlanModal(plan)}
                            >
                              Edit package
                            </Button>
                          </div>
                        )}
                      </Card>
                    ))}
                </div>
              </div>
            )}

            {/* 4. SUBSCRIPTIONS */}
            {tab === 'subscriptions' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      All Subscriptions
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Inspect active, trialing, grace period, cancelled, expired, and comped workspaces.
                    </p>
                  </div>
                  <select
                    aria-label="Filter subscriptions"
                    value={subStateFilter}
                    onChange={(e) => setSubStateFilter(e.target.value)}
                    className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                  >
                    <option value="all">All states</option>
                    {(
                      [
                        'active',
                        'trialing',
                        'grace_period',
                        'past_due',
                        'cancelled',
                        'expired',
                        'suspended',
                        'incomplete',
                      ] as SubscriptionState[]
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Business</th>
                        <th className="px-3 py-2.5 font-medium">Package</th>
                        <th className="px-3 py-2.5 font-medium">State</th>
                        <th className="px-3 py-2.5 font-medium">Provider / Currency</th>
                        <th className="px-3 py-2.5 font-medium">Period End / Trial Expiry</th>
                        <th className="px-3 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {evaluatedRows
                        .filter((r) => subStateFilter === 'all' || r.ent.state === subStateFilter)
                        .map((row) => (
                          <tr key={row.merchant.merchantId}>
                            <td className="px-3 py-2.5 font-medium">
                              {row.merchant.businessName}
                            </td>
                            <td className="px-3 py-2.5">
                              {row.ent.planName}
                              {row.sub?.comped ? ' (Comp)' : ''}
                            </td>
                            <td className="px-3 py-2.5 capitalize">
                              {row.ent.state.replace('_', ' ')}
                            </td>
                            <td className="px-3 py-2.5 text-[12px]">
                              {row.sub?.provider ?? 'none'} ·{' '}
                              {row.sub?.preferredCurrency ?? row.merchant.currency} (
                              {row.sub?.preferredInterval ?? 'monthly'})
                            </td>
                            <td className="px-3 py-2.5 text-[12px] tabular-nums">
                              {row.sub?.currentPeriodEnd
                                ? formatDate(row.sub.currentPeriodEnd)
                                : row.sub?.trialExpiresAt
                                ? formatDate(row.sub.trialExpiresAt)
                                : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {hasPlatformPermission(actorRole, 'subscriptions.manage') && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setOverrideTarget(row.merchant);
                                    setOverridePlanId(row.ent.planId || 'growth');
                                    setOverrideInterval(row.sub?.preferredInterval ?? 'monthly');
                                    setOverrideDurationDays('30');
                                    setOverrideComped(true);
                                    setOverrideReason('');
                                  }}
                                >
                                  Override / Comp
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* 5. PAYMENTS & REFUNDS */}
            {tab === 'payments' && (
              <div className="space-y-6">
                <Card>
                  <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    Paystack Transactions &amp; Refunds
                  </h2>
                  <p className="mb-4 text-[12px] text-[var(--text-secondary)]">
                    Inspect references, reconcile missed webhooks directly with Paystack, or issue
                    authorized refunds.
                  </p>
                  {snapshot.transactions.length === 0 ? (
                    <p className="py-8 text-center text-[13px] text-[var(--text-secondary)]">
                      No Paystack transactions recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                      <table className="w-full text-left text-[13px]">
                        <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-3 py-2.5 font-medium">Reference</th>
                            <th className="px-3 py-2.5 font-medium">Merchant</th>
                            <th className="px-3 py-2.5 font-medium">Package</th>
                            <th className="px-3 py-2.5 text-right font-medium">Expected / Actual</th>
                            <th className="px-3 py-2.5 font-medium">Status</th>
                            <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {snapshot.transactions.map((tx) => (
                            <tr key={tx.reference}>
                              <td className="px-3 py-2.5">
                                <span className="block font-mono text-[12px]">{tx.reference}</span>
                                <span className="text-[11px] text-[var(--text-tertiary)]">
                                  {formatDateTime(tx.createdAt)} · {tx.mode.toUpperCase()}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                {tx.merchantName || tx.merchantId}
                              </td>
                              <td className="px-3 py-2.5 capitalize">
                                {tx.planId} ({tx.interval})
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                <span>
                                  {formatMinorCurrency(
                                    tx.actualAmountMinor ?? tx.expectedAmountMinor,
                                    tx.actualCurrency || tx.requestedCurrency
                                  )}
                                </span>
                                <span className="block text-[11px] text-[var(--text-tertiary)]">
                                  {tx.actualCurrency || tx.requestedCurrency}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 capitalize">{tx.status}</td>
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex gap-1.5">
                                  {tx.status !== 'success' && tx.status !== 'refunded' && (
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      loading={reconcilingRef === tx.reference}
                                      onClick={() => handleReconcile(tx.reference)}
                                    >
                                      Reconcile
                                    </Button>
                                  )}
                                  {tx.status === 'success' &&
                                    hasPlatformPermission(actorRole, 'refunds.manage') && (
                                      <Button
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => {
                                          setRefundTarget(tx);
                                          setRefundReason('');
                                          setRefundPhrase('');
                                        }}
                                      >
                                        Refund
                                      </Button>
                                    )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card>
                  <h2 className="mb-3 text-[15px] font-semibold text-[var(--text-primary)]">
                    Verified Paystack Webhook Log
                  </h2>
                  {snapshot.webhookEvents.length === 0 ? (
                    <p className="py-4 text-[13px] text-[var(--text-secondary)]">
                      No signed Paystack webhook events received yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                      <table className="w-full text-left text-[12px]">
                        <thead className="bg-[var(--surface-muted)] text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-3 py-2 font-medium">Event ID</th>
                            <th className="px-3 py-2 font-medium">Type</th>
                            <th className="px-3 py-2 font-medium">Reference</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 font-medium">Summary</th>
                            <th className="px-3 py-2 font-medium">Received</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {snapshot.webhookEvents.map((evt) => (
                            <tr key={evt.eventId}>
                              <td className="px-3 py-2 font-mono">{evt.eventId}</td>
                              <td className="px-3 py-2 font-medium">{evt.eventType}</td>
                              <td className="px-3 py-2 font-mono">{evt.reference || '—'}</td>
                              <td className="px-3 py-2 capitalize">{evt.processingStatus}</td>
                              <td className="px-3 py-2 text-[var(--text-secondary)]">
                                {evt.summary || '—'}
                              </td>
                              <td className="px-3 py-2 tabular-nums">
                                {formatDateTime(evt.receivedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* 6. USAGE MONITOR */}
            {tab === 'usage' && (
              <Card>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Store, Staff, Product &amp; Sticksmartix Usage Monitor
                </h2>
                <p className="mb-4 text-[12px] text-[var(--text-secondary)]">
                  Monitor merchant resource consumption against their active package quotas.
                </p>
                <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Merchant</th>
                        <th className="px-3 py-2.5 font-medium">Package</th>
                        <th className="px-3 py-2.5 text-right font-medium">Stores</th>
                        <th className="px-3 py-2.5 text-right font-medium">Staff</th>
                        <th className="px-3 py-2.5 text-right font-medium">Products cap</th>
                        <th className="px-3 py-2.5 text-right font-medium">Sticksmartix scans / mo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {evaluatedRows.map((r) => (
                        <tr key={r.merchant.merchantId}>
                          <td className="px-3 py-2.5 font-medium">{r.merchant.businessName}</td>
                          <td className="px-3 py-2.5">{r.ent.planName}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.activeStores} / {r.ent.limits.maxStores}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.staffCount} / {r.ent.limits.maxStaff}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.hasProductCounter
                              ? `${r.productCount.toLocaleString()} / `
                              : 'Tenant-private · cap '}
                            {r.ent.limits.maxProducts.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.sub?.aiScansUsedThisMonth ?? 0} / {r.ent.limits.aiScansPerMonth}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* 7. ADMINS & ACCESS */}
            {tab === 'admins' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Platform Administrators &amp; Permissions
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Bootstrap owners ({APPROVED_BOOTSTRAP_SUPER_ADMIN_EMAILS.join(', ')}) retain
                      permanent platform_super_admin protection.
                    </p>
                  </div>
                  {hasPlatformPermission(actorRole, 'admins.manage') && (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() => {
                        setAdminUidInput('');
                        setAdminEmailInput('');
                        setAdminNameInput('');
                        setAdminRoleInput('support_admin');
                        setAdminStatusInput('active');
                        setAdminReason('');
                        setAdminModalOpen(true);
                      }}
                    >
                      Add / Edit platform admin
                    </Button>
                  )}
                </div>

                <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="bg-[var(--surface-muted)] text-[12px] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Administrator</th>
                        <th className="px-3 py-2.5 font-medium">Role</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {snapshot.admins.map((adm) => (
                        <tr key={adm.uid}>
                          <td className="px-3 py-2.5">
                            <p className="font-medium text-[var(--text-primary)]">
                              {adm.displayName}
                              {adm.isBootstrapOwner ? ' (Bootstrap Owner)' : ''}
                            </p>
                            <p className="text-[12px] text-[var(--text-secondary)]">{adm.email}</p>
                            <p className="font-mono text-[11px] text-[var(--text-tertiary)]">
                              {adm.uid}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[12px]">{adm.role}</td>
                          <td className="px-3 py-2.5 capitalize">{adm.status}</td>
                          <td className="px-3 py-2.5 text-right">
                            {hasPlatformPermission(actorRole, 'admins.manage') &&
                              !adm.isBootstrapOwner && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setAdminUidInput(adm.uid);
                                    setAdminEmailInput(adm.email);
                                    setAdminNameInput(adm.displayName);
                                    setAdminRoleInput(adm.role);
                                    setAdminStatusInput(adm.status);
                                    setAdminReason('');
                                    setAdminModalOpen(true);
                                  }}
                                >
                                  Edit role
                                </Button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* 8. NOTIFICATIONS */}
            {tab === 'notifications' && settingsForm && (
              <div className="space-y-6">
                <Card>
                  <form onSubmit={handleSaveSettings}>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Billing &amp; Trial Notification Triggers
                    </h2>
                    <p className="mb-4 text-[12px] text-[var(--text-secondary)]">
                      Configure automated in-app and queued email notices across trial and payment
                      events.
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(
                        [
                          ['trialStarted', 'Trial started confirmation'],
                          ['paymentSucceeded', 'Payment verified receipt notice'],
                          ['paymentFailed', 'Failed payment & grace warning'],
                          ['subscriptionRenewed', 'Subscription renewed notice'],
                          ['subscriptionCancelled', 'Subscription cancelled confirmation'],
                          ['planOrLimitChanged', 'Plan or package limit change notice'],
                          ['adminOverrideNotice', 'Admin trial/suspension override notice'],
                        ] as const
                      ).map(([key, label]) => (
                        <label
                          key={key}
                          className="flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2.5 text-[13px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={settingsForm.notificationTriggers[key]}
                            disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                            onChange={(e) =>
                              setSettingsForm((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      notificationTriggers: {
                                        ...prev.notificationTriggers,
                                        [key]: e.target.checked,
                                      },
                                    }
                                  : null
                              )
                            }
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>

                    {hasPlatformPermission(actorRole, 'settings.manage') && (
                      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <Input
                            label="Audit reason for updating notification triggers"
                            value={settingsReason}
                            onChange={(e) => setSettingsReason(e.target.value)}
                            placeholder="e.g. Enable expiry reminders for pilot"
                            required
                          />
                        </div>
                        <Button type="submit" variant="primary" loading={settingsSaving}>
                          Save triggers
                        </Button>
                      </div>
                    )}
                  </form>
                </Card>

                <Card>
                  <h2 className="mb-3 text-[15px] font-semibold text-[var(--text-primary)]">
                    Notification Delivery Log
                  </h2>
                  {snapshot.billingNotifications.length === 0 ? (
                    <p className="py-4 text-[13px] text-[var(--text-secondary)]">
                      No billing notifications sent yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] text-[13px]">
                      {snapshot.billingNotifications.slice(0, 30).map((n) => (
                        <div key={n.notifId} className="flex flex-wrap justify-between gap-2 py-2.5">
                          <div>
                            <p className="font-medium text-[var(--text-primary)]">
                              {n.title}{' '}
                              <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                                ({n.type} · {n.deliveryStatus})
                              </span>
                            </p>
                            <p className="text-[12px] text-[var(--text-secondary)]">{n.message}</p>
                          </div>
                          <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">
                            {formatDateTime(n.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* 9. AUDIT LOGS */}
            {tab === 'audit' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Immutable Platform Audit Trail
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Append-only record of all sensitive platform actions, overrides, refunds, and
                      package changes.
                    </p>
                  </div>
                  <input
                    aria-label="Filter audit logs"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter action, email, or reason..."
                    className="min-h-[38px] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                  />
                </div>
                <div className="overflow-x-auto rounded-[8px] border border-[var(--border)]">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-[var(--surface-muted)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Time</th>
                        <th className="px-3 py-2 font-medium">Actor</th>
                        <th className="px-3 py-2 font-medium">Action</th>
                        <th className="px-3 py-2 font-medium">Target</th>
                        <th className="px-3 py-2 font-medium">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {snapshot.auditLogs
                        .filter((l) => {
                          const q = auditSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            l.action.toLowerCase().includes(q) ||
                            l.actorEmail.toLowerCase().includes(q) ||
                            (l.reason?.toLowerCase().includes(q) ?? false) ||
                            l.targetId.toLowerCase().includes(q)
                          );
                        })
                        .map((log) => (
                          <tr key={log.logId}>
                            <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                              {formatDateTime(log.createdAt)}
                            </td>
                            <td className="px-3 py-2.5">
                              {log.actorEmail}
                              <span className="block font-mono text-[10px] text-[var(--text-tertiary)]">
                                {log.actorRole}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-mono font-semibold">{log.action}</td>
                            <td className="px-3 py-2.5 font-mono">
                              {log.targetType}:{log.targetId}
                            </td>
                            <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                              {log.reason || '—'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* 10. PLATFORM SETTINGS */}
            {tab === 'settings' && settingsForm && (
              <Card>
                <form onSubmit={handleSaveSettings} className="space-y-5">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Global Platform Billing &amp; Support Settings
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Changes sync to both Firestore and the Paystack server billing configuration.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Input
                      label="Default trial duration (days)"
                      type="number"
                      min="1"
                      max="60"
                      value={settingsForm.trialDays}
                      disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                      onChange={(e) =>
                        setSettingsForm((prev) =>
                          prev ? { ...prev, trialDays: Number(e.target.value) } : null
                        )
                      }
                    />
                    <Input
                      label="Failed-renewal grace period (days)"
                      type="number"
                      min="0"
                      max="30"
                      value={settingsForm.gracePeriodDays}
                      disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                      onChange={(e) =>
                        setSettingsForm((prev) =>
                          prev ? { ...prev, gracePeriodDays: Number(e.target.value) } : null
                        )
                      }
                    />
                    <Input
                      label="Public support email"
                      type="email"
                      value={settingsForm.supportEmail}
                      disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                      onChange={(e) =>
                        setSettingsForm((prev) =>
                          prev ? { ...prev, supportEmail: e.target.value } : null
                        )
                      }
                    />
                    <Input
                      label="Support phone"
                      value={settingsForm.supportPhone}
                      disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                      onChange={(e) =>
                        setSettingsForm((prev) =>
                          prev ? { ...prev, supportPhone: e.target.value } : null
                        )
                      }
                    />
                    <Input
                      label="Support hours"
                      value={settingsForm.supportHours}
                      disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                      onChange={(e) =>
                        setSettingsForm((prev) =>
                          prev ? { ...prev, supportHours: e.target.value } : null
                        )
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <label className="flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 text-[13px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.usdInternationalPaymentsEnabled}
                        disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                        onChange={(e) =>
                          setSettingsForm((prev) =>
                            prev
                              ? { ...prev, usdInternationalPaymentsEnabled: e.target.checked }
                              : null
                          )
                        }
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span>Paystack USD international payout approved</span>
                    </label>
                    <label className="flex items-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3 text-[13px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.requireCardForTrial}
                        disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                        onChange={(e) =>
                          setSettingsForm((prev) =>
                            prev ? { ...prev, requireCardForTrial: e.target.checked } : null
                          )
                        }
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span>Require card for 7-day trial</span>
                    </label>
                  </div>

                  <Textarea
                    label="Refund policy summary (displayed on Merchant Billing page)"
                    value={settingsForm.refundPolicySummary}
                    disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                    onChange={(e) =>
                      setSettingsForm((prev) =>
                        prev ? { ...prev, refundPolicySummary: e.target.value } : null
                      )
                    }
                  />
                  <Textarea
                    label="Cancellation policy summary (displayed on Merchant Billing page)"
                    value={settingsForm.cancellationPolicySummary}
                    disabled={!hasPlatformPermission(actorRole, 'settings.manage')}
                    onChange={(e) =>
                      setSettingsForm((prev) =>
                        prev ? { ...prev, cancellationPolicySummary: e.target.value } : null
                      )
                    }
                  />

                  {hasPlatformPermission(actorRole, 'settings.manage') && (
                    <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <Input
                          label="Audit reason for settings update"
                          value={settingsReason}
                          onChange={(e) => setSettingsReason(e.target.value)}
                          placeholder="e.g. Updated support hours and trial period"
                          required
                        />
                      </div>
                      <Button type="submit" variant="primary" loading={settingsSaving}>
                        Save platform settings
                      </Button>
                    </div>
                  )}
                </form>
              </Card>
            )}

            {/* 11. ADMIN PROFILE & PASSWORD */}
            {tab === 'profile' && (() => {
              const providers = authService.getSignInProviders();
              const hasPassword = providers.includes('password');
              const hasGoogle = providers.includes('google.com');
              return (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <Card className="lg:col-span-5">
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Admin Profile
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      Signed-in Super Admin account details.
                    </p>
                    <dl className="mt-4 divide-y divide-[var(--border-subtle)] text-[13px]">
                      <div className="flex items-center justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Name</dt>
                        <dd className="font-medium text-[var(--text-primary)]">
                          {user?.name || 'Admin'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Email</dt>
                        <dd className="font-medium text-[var(--text-primary)]">
                          {user?.email || '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Role</dt>
                        <dd className="font-mono text-[12px] text-[var(--accent)]">
                          {actorRole}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <dt className="text-[var(--text-secondary)]">Sign-in methods</dt>
                        <dd className="text-[var(--text-primary)]">
                          {[hasGoogle && 'Google', hasPassword && 'Email & Password']
                            .filter(Boolean)
                            .join(', ') || 'Firebase Auth'}
                        </dd>
                      </div>
                    </dl>
                  </Card>

                  <Card className="lg:col-span-7">
                    <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      {hasPassword ? 'Change Password' : 'Set Account Password'}
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      {hasPassword
                        ? 'Enter your current password and choose a new password (at least 8 characters).'
                        : 'You signed in with Google. Set a password below to also sign in with your email and password (you may be asked to confirm with Google).'}
                    </p>

                    <form onSubmit={handleChangeAdminPassword} className="mt-4 space-y-4">
                      {adminPwdError && (
                        <div
                          role="alert"
                          className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
                        >
                          {adminPwdError}
                        </div>
                      )}
                      {adminPwdSuccess && (
                        <div
                          role="status"
                          className="rounded-[8px] border border-[var(--success)]/30 bg-[var(--success-bg)] px-3.5 py-2.5 text-[13px] text-[var(--success)]"
                        >
                          {adminPwdSuccess}
                        </div>
                      )}

                      {hasPassword && (
                        <Input
                          label="Current password"
                          type="password"
                          autoComplete="current-password"
                          value={adminCurrentPassword}
                          onChange={(e) => setAdminCurrentPassword(e.target.value)}
                          required
                        />
                      )}
                      <Input
                        label="New password"
                        type="password"
                        autoComplete="new-password"
                        value={adminNewPassword}
                        onChange={(e) => setAdminNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        required
                      />
                      <Input
                        label="Confirm new password"
                        type="password"
                        autoComplete="new-password"
                        value={adminConfirmPassword}
                        onChange={(e) => setAdminConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        required
                      />

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <Button type="submit" variant="primary" loading={adminPwdSaving}>
                          {hasPassword ? 'Update password' : 'Set password'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          loading={adminResetSending}
                          onClick={handleSendAdminResetLink}
                        >
                          Email me a reset link
                        </Button>
                      </div>
                    </form>
                  </Card>
                </div>
              );
            })()}
          </>
        ) : null}
      </main>

      {/* Merchant Inspect Drawer/Modal */}
      <Modal
        open={Boolean(inspectedMerchant)}
        onClose={() => setInspectedMerchant(null)}
        title={inspectedMerchant?.businessName ?? 'Merchant details'}
        maxWidthClass="max-w-lg"
      >
        {inspectedMerchant && snapshot && (() => {
          const row = evaluatedRows.find(
            (r) => r.merchant.merchantId === inspectedMerchant.merchantId
          );
          const stores = snapshot.storesByMerchant[inspectedMerchant.merchantId] ?? [];
          return (
            <div className="space-y-4 text-[13px]">
              <dl className="divide-y divide-[var(--border-subtle)]">
                <div className="flex justify-between py-2">
                  <dt className="text-[var(--text-secondary)]">Owner</dt>
                  <dd className="font-medium">{row?.owner?.email || inspectedMerchant.ownerUid}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[var(--text-secondary)]">Created</dt>
                  <dd className="tabular-nums">{formatDate(inspectedMerchant.createdAt)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[var(--text-secondary)]">Plan &amp; State</dt>
                  <dd className="font-medium capitalize">
                    {row?.ent.planName} · {row?.ent.state.replace('_', ' ')}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-[var(--text-secondary)]">Branches</dt>
                  <dd>{stores.map((s) => s.name).join(', ') || `${row?.activeStores} active`}</dd>
                </div>
              </dl>

              {hasPlatformPermission(actorRole, 'trials.manage') && (
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                  <Textarea
                    label="Internal platform support notes"
                    value={supportNoteInput}
                    onChange={(e) => setSupportNoteInput(e.target.value)}
                    placeholder="Record support interactions or onboarding context..."
                  />
                  <div className="flex justify-end">
                    <Button size="sm" variant="primary" onClick={handleSaveSupportNote}>
                      Save note
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Suspend / Reactivate Modal */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={
          statusTarget?.action === 'suspend'
            ? `Suspend ${statusTarget.merchant.businessName}?`
            : `Reactivate ${statusTarget?.merchant.businessName}?`
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleMerchantStatusSubmit} className="space-y-4">
          <p className="text-[13px] text-[var(--text-secondary)]">
            {statusTarget?.action === 'suspend'
              ? 'Suspended merchants move to read-only mode immediately. Existing records remain readable and CSV exports stay intact.'
              : 'Reactivating restores active or trial write access based on remaining period dates.'}
          </p>
          <Textarea
            label="Audit reason (required)"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            required
            placeholder="State clear operational or compliance reason..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={statusTarget?.action === 'suspend' ? 'destructive' : 'primary'}
              loading={statusSaving}
            >
              Confirm {statusTarget?.action}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Registered Test User Modal */}
      <Modal
        open={Boolean(deleteUserTarget)}
        onClose={() => setDeleteUserTarget(null)}
        title={`Delete ${deleteUserTarget?.profile.displayName || 'user'}?`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleDeleteUserSubmit} className="space-y-4">
          <div className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[13px] text-[var(--danger)]">
            <p className="font-semibold">{deleteUserTarget?.profile.email}</p>
            <p className="mt-1 font-mono text-[11px]">{deleteUserTarget?.profile.uid}</p>
            {deleteUserTarget?.bizName && (
              <p className="mt-1.5 text-[12px]">
                Linked workspace: <strong>{deleteUserTarget.bizName}</strong>
              </p>
            )}
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={deleteUserWorkspaceToo}
              onChange={(e) => setDeleteUserWorkspaceToo(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[var(--border)] accent-[var(--danger)]"
            />
            <span>
              Also delete any shop workspace &amp; trial subscription owned solely by this user.
            </span>
          </label>
          <Textarea
            label="Reason (optional)"
            value={deleteUserReason}
            onChange={(e) => setDeleteUserReason(e.target.value)}
            placeholder="e.g. Removed test account created before launch"
          />
          <p className="text-[12px] text-[var(--text-secondary)]">
            This permanently deletes the user profile and selected workspace from the Firestore
            database immediately and lowers your user count. If you also want to free up the login
            email for a fresh sign-up, remove it once from Firebase Console &gt; Authentication &gt;
            Users.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteUserTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              leftIcon={<Trash2 className="h-4 w-4" />}
              loading={deleteUserSaving}
            >
              Delete user
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Test Workspace Modal */}
      <Modal
        open={Boolean(deleteMerchantTarget)}
        onClose={() => setDeleteMerchantTarget(null)}
        title={`Delete workspace ${deleteMerchantTarget?.businessName ?? ''}?`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleDeleteMerchantSubmit} className="space-y-4">
          <p className="text-[13px] text-[var(--text-secondary)]">
            Removes <strong>{deleteMerchantTarget?.businessName}</strong>, its store profile,
            memberships, and subscription record from your Sticksmartix admin directory. This
            cannot be undone.
          </p>
          <Textarea
            label="Reason (optional)"
            value={deleteMerchantReason}
            onChange={(e) => setDeleteMerchantReason(e.target.value)}
            placeholder="e.g. Removed test workspace"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteMerchantTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              leftIcon={<Trash2 className="h-4 w-4" />}
              loading={deleteMerchantSaving}
            >
              Delete workspace
            </Button>
          </div>
        </form>
      </Modal>

      {/* Trial Adjust Modal */}
      <Modal
        open={Boolean(trialTarget)}
        onClose={() => setTrialTarget(null)}
        title={`Manage trial, ${trialTarget?.merchant.businessName ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleTrialSubmit} className="space-y-4">
          <Select
            label="Trial action"
            value={trialTarget?.action ?? 'extend'}
            onChange={(e) =>
              setTrialTarget((prev) =>
                prev
                  ? { ...prev, action: e.target.value as 'extend' | 'shorten' | 'end_now' }
                  : null
              )
            }
            options={[
              { value: 'extend', label: 'Extend trial by days' },
              { value: 'shorten', label: 'Shorten trial by days' },
              { value: 'end_now', label: 'End trial immediately (read-only)' },
            ]}
          />
          {trialTarget?.action !== 'end_now' && (
            <Input
              label="Number of days"
              type="number"
              min="1"
              max="90"
              value={trialDaysDelta}
              onChange={(e) => setTrialDaysDelta(e.target.value)}
              required
            />
          )}
          <Textarea
            label="Audit reason (required)"
            value={trialReason}
            onChange={(e) => setTrialReason(e.target.value)}
            required
            placeholder="e.g. Pilot merchant requested 7 extra onboarding days"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTrialTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={trialSaving}>
              Apply trial change
            </Button>
          </div>
        </form>
      </Modal>

      {/* Subscription Override / Comp Modal */}
      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title={`Override subscription, ${overrideTarget?.businessName ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleOverrideSubmit} className="space-y-4">
          <Select
            label="Target package"
            value={overridePlanId}
            onChange={(e) => setOverridePlanId(e.target.value)}
            options={(snapshot?.plans ?? []).map((p) => ({ value: p.planId, label: p.name }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Interval"
              value={overrideInterval}
              onChange={(e) => setOverrideInterval(e.target.value as BillingInterval)}
              options={[
                { value: 'monthly', label: 'Monthly' },
                { value: 'annual', label: 'Annual' },
              ]}
            />
            <Input
              label="Grant duration (days)"
              type="number"
              min="1"
              max="730"
              value={overrideDurationDays}
              onChange={(e) => setOverrideDurationDays(e.target.value)}
              required
            />
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={overrideComped}
              onChange={(e) => setOverrideComped(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span>Mark as complimentary (excluded from paid Paystack MRR)</span>
          </label>
          <Input
            label="Discount / agreement note"
            value={overrideDiscountNote}
            onChange={(e) => setOverrideDiscountNote(e.target.value)}
          />
          <Textarea
            label="Audit reason (required)"
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOverrideTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={overrideSaving}>
              Apply override
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Package Modal */}
      <Modal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={editingPlanId ? `Edit package: ${planNameInput}` : 'Create subscription package'}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Stable Plan ID (slug)"
              value={planIdInput}
              disabled={Boolean(editingPlanId)}
              onChange={(e) => setPlanIdInput(e.target.value)}
              placeholder="e.g. enterprise"
              required
            />
            <Input
              label="Display name"
              value={planNameInput}
              onChange={(e) => setPlanNameInput(e.target.value)}
              required
            />
          </div>
          <Input
            label="Description"
            value={planDescInput}
            onChange={(e) => setPlanDescInput(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] p-3">
            <Input
              label="NGN Monthly (₦)"
              type="number"
              min="0"
              step="any"
              value={ngnMonthMajor}
              onChange={(e) => {
                setNgnMonthMajor(e.target.value);
                if (!editingPlanId) {
                  setNgnAnnualMajor(String((Number(e.target.value) || 0) * 10));
                }
              }}
              required
            />
            <Input
              label="NGN Annual (₦)"
              type="number"
              min="0"
              step="any"
              value={ngnAnnualMajor}
              onChange={(e) => setNgnAnnualMajor(e.target.value)}
              required
            />
            <Input
              label="USD Monthly ($)"
              type="number"
              min="0"
              step="any"
              value={usdMonthMajor}
              onChange={(e) => {
                setUsdMonthMajor(e.target.value);
                if (!editingPlanId) {
                  setUsdAnnualMajor(String((Number(e.target.value) || 0) * 10));
                }
              }}
              required
            />
            <Input
              label="USD Annual ($)"
              type="number"
              min="0"
              step="any"
              value={usdAnnualMajor}
              onChange={(e) => setUsdAnnualMajor(e.target.value)}
              required
            />
            <div className="col-span-2 flex justify-end">
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => {
                  setNgnAnnualMajor(String((Number(ngnMonthMajor) || 0) * 10));
                  setUsdAnnualMajor(String((Number(usdMonthMajor) || 0) * 10));
                }}
              >
                Set annual to 10× monthly
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input
              label="Max stores"
              type="number"
              min="1"
              value={maxStoresInput}
              onChange={(e) => setMaxStoresInput(e.target.value)}
              required
            />
            <Input
              label="Max staff"
              type="number"
              min="1"
              value={maxStaffInput}
              onChange={(e) => setMaxStaffInput(e.target.value)}
              required
            />
            <Input
              label="Max products"
              type="number"
              min="10"
              value={maxProductsInput}
              onChange={(e) => setMaxProductsInput(e.target.value)}
              required
            />
            <Input
              label="Sticksmartix scans / mo"
              type="number"
              min="0"
              value={maxAiInput}
              onChange={(e) => setMaxAiInput(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Status"
              value={planStatusInput}
              onChange={(e) => setPlanStatusInput(e.target.value as 'draft' | 'active' | 'archived')}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'draft', label: 'Draft' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <Input
              label="Sort order"
              type="number"
              min="1"
              value={planSortInput}
              onChange={(e) => setPlanSortInput(e.target.value)}
              required
            />
          </div>

          <Textarea
            label="Audit reason for package edit (required)"
            value={planReason}
            onChange={(e) => setPlanReason(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPlanModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={planSaving}>
              Save package
            </Button>
          </div>
        </form>
      </Modal>

      {/* Refund Confirmation Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Issue Paystack refund, ${refundTarget?.reference ?? ''}`}
        maxWidthClass="max-w-md"
      >
        {refundTarget && (
          <form onSubmit={handleRefundSubmit} className="space-y-4">
            <div className="rounded-[8px] border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-3 text-[12px] text-[var(--danger)]">
              Refunding{' '}
              <strong>
                {formatMinorCurrency(
                  refundTarget.actualAmountMinor ?? refundTarget.expectedAmountMinor,
                  refundTarget.actualCurrency || refundTarget.requestedCurrency
                )}
              </strong>{' '}
              via Paystack will void the invoice and end full-period access for this charge.
            </div>
            <Textarea
              label="Refund reason (required)"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              required
            />
            <Input
              label='Type "REFUND PAYMENT" to confirm'
              value={refundPhrase}
              onChange={(e) => setRefundPhrase(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRefundTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" loading={refundSaving}>
                Issue Paystack refund
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add / Edit Platform Admin Modal */}
      <Modal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        title="Platform Administrator Access"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveAdmin} className="space-y-4">
          {knownUserCandidates.length > 0 && (
            <Select
              label="Quick-fill from registered account"
              value=""
              onChange={(e) => {
                const pick = knownUserCandidates.find((c) => c.uid === e.target.value);
                if (pick) {
                  setAdminUidInput(pick.uid);
                  setAdminEmailInput(pick.email);
                  setAdminNameInput(pick.name);
                }
              }}
              options={[
                { value: '', label: 'Select user or enter UID manually below...' },
                ...knownUserCandidates.map((c) => ({
                  value: c.uid,
                  label: `${c.name} (${c.email})`,
                })),
              ]}
            />
          )}
          <Input
            label="Firebase Auth UID"
            value={adminUidInput}
            onChange={(e) => setAdminUidInput(e.target.value)}
            required
          />
          <Input
            label="Admin email (verified account)"
            type="email"
            value={adminEmailInput}
            onChange={(e) => setAdminEmailInput(e.target.value)}
            required
          />
          <Input
            label="Display name"
            value={adminNameInput}
            onChange={(e) => setAdminNameInput(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Role"
              value={adminRoleInput}
              onChange={(e) => setAdminRoleInput(e.target.value as PlatformAdminRole)}
              options={[
                { value: 'platform_super_admin', label: 'Super Admin' },
                { value: 'billing_admin', label: 'Billing Admin' },
                { value: 'support_admin', label: 'Support Admin' },
                { value: 'readonly_analyst', label: 'Read-only Analyst' },
              ]}
            />
            <Select
              label="Status"
              value={adminStatusInput}
              onChange={(e) => setAdminStatusInput(e.target.value as 'active' | 'suspended')}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'suspended', label: 'Suspended' },
              ]}
            />
          </div>
          <Textarea
            label="Audit reason (required)"
            value={adminReason}
            onChange={(e) => setAdminReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdminModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={adminSaving}>
              Save admin
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
