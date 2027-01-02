import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Archive, Camera, CreditCard, Pencil, Plus, Store, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { PermissionDenied } from '../../components/PermissionDenied';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { UserAvatar } from '../../components/UserAvatar';
import { useAppStore } from '../../hooks/useAppStore';
import { settingsService } from '../../services/settingsService';
import { authService } from '../../services/authService';
import { compressAvatarFile } from '../../utils/avatarImage';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import type { PaymentMethod } from '../../types';
import type { StoreDoc } from '../../shared';

const ALL_PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'Transfer',
  'POS',
  'Credit / unpaid',
  'Other',
];

export function SettingsPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, activeMerchant, merchantStores, entitlement, isReadOnly, can, isDemoMode } =
    useAppStore();

  // Section 1: Business profile
  const [bizName, setBizName] = useState(activeMerchant?.name ?? '');
  const [bizType, setBizType] = useState(activeMerchant?.businessType ?? '');
  const [location, setLocation] = useState(activeMerchant?.location ?? '');
  const [currency, setCurrency] = useState(activeMerchant?.currency ?? 'NGN');
  const [timezone, setTimezone] = useState(activeMerchant?.timezone ?? 'Africa/Lagos');
  const [bizSaving, setBizSaving] = useState(false);

  // Branch Stores CRUD state
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<StoreDoc | null>(null);
  const [storeName, setStoreName] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeSaving, setStoreSaving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<StoreDoc | null>(null);
  const [archivingStore, setArchivingStore] = useState(false);

  // Section 2: Inventory preferences
  const [lowThreshold, setLowThreshold] = useState(
    String(activeMerchant?.preferences.lowStockDefaultThreshold ?? 10)
  );
  const [preferredUnits, setPreferredUnits] = useState(
    activeMerchant?.preferences.preferredUnits.join(', ') ?? ''
  );
  const [allowNegativeStock, setAllowNegativeStock] = useState(
    activeMerchant?.preferences.allowNegativeStock ?? false
  );
  const [invSaving, setInvSaving] = useState(false);

  // Section 3: Sales & calculation preferences
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(
    activeMerchant?.preferences.defaultPaymentMethods ?? ALL_PAYMENT_METHODS
  );
  const [requirePrices, setRequirePrices] = useState(
    activeMerchant?.preferences.requireUnitPricesOnSales ?? false
  );
  const [weekStartsOn, setWeekStartsOn] = useState<'Monday' | 'Sunday'>(
    activeMerchant?.preferences.weekStartsOn ?? 'Monday'
  );
  const [stockLossReducesOp, setStockLossReducesOp] = useState<boolean>(
    Boolean(activeMerchant?.preferences.stockLossReducesOperatingResult)
  );
  const [monthlyRentNaira, setMonthlyRentNaira] = useState<string>(
    activeMerchant?.preferences.monthlyRentAllocationNaira != null
      ? String(activeMerchant.preferences.monthlyRentAllocationNaira)
      : ''
  );
  const [salesSaving, setSalesSaving] = useState(false);

  // Section 4: Notifications
  const [lowStockAlerts, setLowStockAlerts] = useState(
    activeMerchant?.preferences.notifications.lowStockAlerts ?? true
  );
  const [verificationReminders, setVerificationReminders] = useState(
    activeMerchant?.preferences.notifications.verificationDueReminders ?? true
  );
  const [syncAlerts, setSyncAlerts] = useState(
    activeMerchant?.preferences.notifications.syncIssueAlerts ?? true
  );
  const [notifSaving, setNotifSaving] = useState(false);

  // Section 5: Account, Password & Lifecycle
  const [accName, setAccName] = useState(user?.name ?? '');
  const [accAvatarUrl, setAccAvatarUrl] = useState<string>(user?.avatarUrl ?? '');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [accSaving, setAccSaving] = useState(false);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!activeMerchant) return;
    setBizName(activeMerchant.name);
    setBizType(activeMerchant.businessType);
    setLocation(activeMerchant.location);
    setCurrency(activeMerchant.currency);
    setTimezone(activeMerchant.timezone);
    setLowThreshold(String(activeMerchant.preferences.lowStockDefaultThreshold));
    setPreferredUnits(activeMerchant.preferences.preferredUnits.join(', '));
    setAllowNegativeStock(activeMerchant.preferences.allowNegativeStock);
    setPaymentMethods(activeMerchant.preferences.defaultPaymentMethods);
    setRequirePrices(activeMerchant.preferences.requireUnitPricesOnSales);
    setWeekStartsOn(activeMerchant.preferences.weekStartsOn ?? 'Monday');
    setStockLossReducesOp(Boolean(activeMerchant.preferences.stockLossReducesOperatingResult));
    setMonthlyRentNaira(
      activeMerchant.preferences.monthlyRentAllocationNaira != null
        ? String(activeMerchant.preferences.monthlyRentAllocationNaira)
        : ''
    );
    setLowStockAlerts(activeMerchant.preferences.notifications.lowStockAlerts);
    setVerificationReminders(activeMerchant.preferences.notifications.verificationDueReminders);
    setSyncAlerts(activeMerchant.preferences.notifications.syncIssueAlerts);
  }, [activeMerchant]);

  useEffect(() => {
    setAccName(user?.name ?? '');
    setAccAvatarUrl(user?.avatarUrl ?? '');
  }, [user?.name, user?.avatarUrl]);

  const handleAccountAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarBusy(true);
    try {
      const compressed = await compressAvatarFile(file);
      setAccAvatarUrl(compressed);
      await settingsService.updateAccountProfile({
        name: accName.trim() || user?.name || 'User',
        avatarDataUrl: compressed,
      });
      showToast({ variant: 'success', title: 'Profile picture updated' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not update photo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarBusy(true);
    try {
      setAccAvatarUrl('');
      await settingsService.updateAccountProfile({
        name: accName.trim() || user?.name || 'User',
        avatarDataUrl: '',
      });
      showToast({ variant: 'success', title: 'Profile picture removed' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not remove photo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  if (!activeMerchant) return null;

  if (!can('business.manage')) {
    return (
      <PermissionDenied
        title="Business settings restricted"
        description="Only business Owners and Administrators can modify shop settings and stores."
      />
    );
  }

  const activeStoresCount = merchantStores.filter((s) => s.status === 'active').length;

  const openCreateStoreModal = () => {
    setEditingStore(null);
    setStoreName('');
    setStoreAddress('');
    setStorePhone('');
    setStoreModalOpen(true);
  };

  const openEditStoreModal = (st: StoreDoc) => {
    setEditingStore(st);
    setStoreName(st.name);
    setStoreAddress(st.address ?? '');
    setStorePhone(st.phone ?? '');
    setStoreModalOpen(true);
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim()) return;
    setStoreSaving(true);
    try {
      if (editingStore) {
        await settingsService.updateStore({
          merchantId: activeMerchant.id,
          storeId: editingStore.storeId,
          name: storeName.trim(),
          address: storeAddress.trim() || undefined,
          phone: storePhone.trim() || undefined,
        });
        showToast({ variant: 'success', title: 'Store updated' });
      } else {
        await settingsService.createStore({
          merchantId: activeMerchant.id,
          name: storeName.trim(),
          address: storeAddress.trim() || undefined,
          phone: storePhone.trim() || undefined,
        });
        showToast({ variant: 'success', title: 'Store added' });
      }
      setStoreModalOpen(false);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Store save failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setStoreSaving(false);
    }
  };

  const handleConfirmArchiveStore = async () => {
    if (!archiveTarget) return;
    setArchivingStore(true);
    try {
      await settingsService.archiveStore(activeMerchant.id, archiveTarget.storeId);
      showToast({ variant: 'success', title: 'Store archived' });
      setArchiveTarget(null);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Cannot archive store',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setArchivingStore(false);
    }
  };

  const saveBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBizSaving(true);
    try {
      await settingsService.updateBusinessProfile(activeMerchant.id, {
        name: bizName,
        businessType: bizType,
        location,
        currency,
        timezone,
      });
      showToast({
        variant: 'success',
        title: 'Business profile saved',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not save business profile',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBizSaving(false);
    }
  };

  const saveInventoryPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setInvSaving(true);
    try {
      await settingsService.updatePreferences(activeMerchant.id, {
        lowStockDefaultThreshold: Number(lowThreshold) || 0,
        preferredUnits: preferredUnits
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean),
        allowNegativeStock,
      });
      showToast({
        variant: 'success',
        title: 'Inventory preferences saved',
      });
    } finally {
      setInvSaving(false);
    }
  };

  const saveSalesPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (paymentMethods.length === 0) {
      showToast({
        variant: 'error',
        title: 'Select at least one payment method',
      });
      return;
    }
    setSalesSaving(true);
    try {
      const parsedRent = Number(monthlyRentNaira);
      await settingsService.updatePreferences(activeMerchant.id, {
        defaultPaymentMethods: paymentMethods,
        requireUnitPricesOnSales: requirePrices,
        weekStartsOn,
        stockLossReducesOperatingResult: stockLossReducesOp,
        monthlyRentAllocationNaira:
          monthlyRentNaira.trim() && Number.isFinite(parsedRent) && parsedRent >= 0
            ? parsedRent
            : undefined,
      });
      showToast({
        variant: 'success',
        title: 'Sales & calculation preferences saved',
      });
    } finally {
      setSalesSaving(false);
    }
  };

  const saveNotificationPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifSaving(true);
    try {
      await settingsService.updatePreferences(activeMerchant.id, {
        notifications: {
          lowStockAlerts,
          verificationDueReminders: verificationReminders,
          syncIssueAlerts: syncAlerts,
        },
      });
      showToast({
        variant: 'success',
        title: 'Notification preferences saved',
      });
    } finally {
      setNotifSaving(false);
    }
  };

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccSaving(true);
    try {
      await settingsService.updateAccountProfile({
        name: accName,
        avatarDataUrl: accAvatarUrl,
      });
      if (newPassword.trim()) {
        await authService.resetPassword(newPassword, currentPassword || undefined);
        setNewPassword('');
        setCurrentPassword('');
      }
      showToast({
        variant: 'success',
        title: 'Account details saved',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not update account',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAccSaving(false);
    }
  };

  const handleDeactivateAccount = async () => {
    setDeactivating(true);
    try {
      await settingsService.deactivateAccount();
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Deactivation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeactivating(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError('');
    setDeletingAccount(true);
    try {
      await settingsService.requestAccountDeletion(deleteConfirmText, deletePassword || undefined);
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Settings"
        subtitle="Manage business profile, branch stores, operational defaults, and account lifecycle."
        actions={
          <div className="flex flex-wrap gap-2">
            {can('billing.manage') && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<CreditCard className="h-3.5 w-3.5" />}
                onClick={() => navigate(ROUTES.BILLING)}
              >
                Billing &amp; Plan
              </Button>
            )}
          </div>
        }
      />

      <PWAInstallButton variant="card" />

      <div className="flex flex-col gap-6">
        {/* 1. Business profile */}
        <Card>
          <form onSubmit={saveBusinessProfile}>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Business profile
            </h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Displayed in navigation, reports, and sale records.
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Business name"
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                required
              />
              <Input
                label="Business type"
                value={bizType}
                onChange={(e) => setBizType(e.target.value)}
              />
              <Input
                label="Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
              <Select
                label="Currency (locked after creation)"
                value={currency}
                disabled
                onChange={(e) => setCurrency(e.target.value)}
                helperText="Base ledger currency is permanent to preserve minor-unit consistency."
                options={[
                  { value: 'NGN', label: 'NGN (₦)' },
                  { value: 'GHS', label: 'GHS' },
                  { value: 'KES', label: 'KES' },
                  { value: 'USD', label: 'USD' },
                ]}
              />
              <Select
                label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                options={[
                  { value: 'Africa/Lagos', label: 'Africa/Lagos (WAT)' },
                  { value: 'Africa/Accra', label: 'Africa/Accra (GMT)' },
                  { value: 'Africa/Nairobi', label: 'Africa/Nairobi (EAT)' },
                ]}
              />
            </div>
            <div className="mt-5 flex justify-end">
              <Button type="submit" variant="primary" loading={bizSaving}>
                Save business profile
              </Button>
            </div>
          </form>
        </Card>

        {/* 1B. Stores & Branches */}
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Stores &amp; branches
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                Every workspace maintains at least one active primary store. Using{' '}
                <span className="font-semibold tabular-nums">
                  {activeStoresCount} / {entitlement.limits.maxStores}
                </span>{' '}
                active store slot(s) on {entitlement.planName}.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isReadOnly || entitlement.storeLimitReached}
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreateStoreModal}
            >
              Add branch store
            </Button>
          </div>

          {(isReadOnly || entitlement.storeLimitReached) && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-3.5 py-2.5 text-[12px] text-[var(--warning)]">
              <span>
                {isReadOnly
                  ? 'Account is in read-only mode. Store changes are locked until subscription is restored.'
                  : `Store limit (${entitlement.limits.maxStores}) reached for ${entitlement.planName}.`}
              </span>
              <Link to={ROUTES.BILLING} className="font-semibold underline">
                Upgrade plan
              </Link>
            </div>
          )}

          {merchantStores.length === 0 ? (
            <p className="text-[13px] text-[var(--text-secondary)]">No stores configured yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border)]">
              {merchantStores.map((st) => {
                const archiveBlocked = st.isPrimary || activeStoresCount <= 1 || st.status === 'archived';
                return (
                  <li
                    key={st.storeId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex items-start gap-3">
                      <Store className="mt-0.5 h-4 w-4 text-[var(--accent)]" />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                            {st.name}
                          </span>
                          {st.isPrimary && <Badge variant="neutral">Primary</Badge>}
                          <Badge variant={st.status === 'active' ? 'success' : 'warning'}>
                            {st.status === 'active' ? 'Active' : 'Archived'}
                          </Badge>
                        </div>
                        {(st.address || st.phone) && (
                          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            {[st.address, st.phone].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {st.status === 'active' && (
                        <Button
                          type="button"
                          variant="tertiary"
                          size="sm"
                          leftIcon={<Pencil className="h-3.5 w-3.5" />}
                          onClick={() => openEditStoreModal(st)}
                        >
                          Edit
                        </Button>
                      )}
                      {!archiveBlocked && (
                        <Button
                          type="button"
                          variant="tertiary"
                          size="sm"
                          leftIcon={<Archive className="h-3.5 w-3.5 text-[var(--danger)]" />}
                          onClick={() => setArchiveTarget(st)}
                        >
                          Archive
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* 2. Inventory preferences */}
        <Card>
          <form onSubmit={saveInventoryPrefs}>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Inventory preferences
            </h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Defaults for newly created products and stock movements.
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Default low-stock threshold"
                type="number"
                min="0"
                value={lowThreshold}
                onChange={(e) => setLowThreshold(e.target.value)}
              />
              <Input
                label="Preferred units (comma separated)"
                value={preferredUnits}
                onChange={(e) => setPreferredUnits(e.target.value)}
              />
            </div>
            <label className="mt-4 flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={allowNegativeStock}
                onChange={(e) => setAllowNegativeStock(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                Allow recording sales even if expected stock drops below zero (useful when receipts
                are logged later)
              </span>
            </label>
            <div className="mt-5 flex justify-end">
              <Button type="submit" variant="primary" loading={invSaving}>
                Save inventory preferences
              </Button>
            </div>
          </form>
        </Card>

        {/* 3. Sales preferences */}
        <Card>
          <form onSubmit={saveSalesPrefs}>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Sales preferences
            </h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Payment options and pricing requirements during counter entry.
            </p>
            <div className="mb-4">
              <p className="mb-2 text-[12px] font-medium text-[var(--text-primary)]">
                Enabled payment methods
              </p>
              <div className="flex flex-wrap gap-3">
                {ALL_PAYMENT_METHODS.map((method) => {
                  const checked = paymentMethods.includes(method);
                  return (
                    <label
                      key={method}
                      className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--app-bg)] px-3 py-2 text-[13px] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setPaymentMethods((prev) =>
                            checked ? prev.filter((m) => m !== method) : [...prev, method]
                          )
                        }
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <span>{method}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={requirePrices}
                onChange={(e) => setRequirePrices(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Require unit prices on every sale line item</span>
            </label>

            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 md:grid-cols-2">
              <Select
                label="Business week starts on"
                value={weekStartsOn}
                onChange={(e) => setWeekStartsOn(e.target.value as 'Monday' | 'Sunday')}
                options={[
                  { value: 'Monday', label: 'Monday (standard)' },
                  { value: 'Sunday', label: 'Sunday' },
                ]}
              />
              <Input
                label={`Optional monthly rent reference (${currency})`}
                type="number"
                min="0"
                step="100"
                placeholder="e.g. 50000"
                value={monthlyRentNaira}
                onChange={(e) => setMonthlyRentNaira(e.target.value)}
                helperText="Used as a reference suggestion when logging monthly rent expenses."
              />
            </div>

            <label className="mt-4 flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={stockLossReducesOp}
                onChange={(e) => setStockLossReducesOp(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                Include confirmed stock losses inside Estimated operating result (when unchecked,
                stock losses are shown separately)
              </span>
            </label>

            <div className="mt-5 flex justify-end">
              <Button type="submit" variant="primary" loading={salesSaving}>
                Save sales & calculation preferences
              </Button>
            </div>
          </form>
        </Card>

        {/* 4. Notifications */}
        <Card>
          <form onSubmit={saveNotificationPrefs}>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Notifications</h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Control which attention items appear in your notification centre.
            </p>
            <div className="flex flex-col gap-3">
              <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={lowStockAlerts}
                  onChange={(e) => setLowStockAlerts(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Low-stock and out-of-stock summaries</span>
              </label>
              <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={verificationReminders}
                  onChange={(e) => setVerificationReminders(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Stock verification due reminders</span>
              </label>
              <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncAlerts}
                  onChange={(e) => setSyncAlerts(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Offline sync failures and retry alerts</span>
              </label>
            </div>
            <div className="mt-5 flex justify-end">
              <Button type="submit" variant="primary" loading={notifSaving}>
                Save notification preferences
              </Button>
            </div>
          </form>
        </Card>

        {/* 5. Account and Security */}
        <Card>
          <form onSubmit={saveAccount}>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Account &amp; Security
            </h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Profile picture, personal details, password updates, and account controls.
            </p>
            <div className="mb-5 flex flex-wrap items-center gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)]/50 p-4">
              <button
                type="button"
                onClick={() => avatarFileRef.current?.click()}
                disabled={avatarBusy}
                className="relative shrink-0 rounded-full cursor-pointer"
                aria-label="Change profile picture"
              >
                <UserAvatar
                  src={accAvatarUrl}
                  initials={user?.avatarInitials ?? 'US'}
                  alt={user?.name ?? 'User'}
                  size="xl"
                  className="ring-2 ring-[var(--surface)]"
                />
                <span className="absolute right-0 bottom-0 flex h-6 w-6 items-center justify-center rounded-full bg-[#147D73] text-white ring-2 ring-[var(--surface)]">
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Profile picture
                </p>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                  Appears in your top bar, sidebar, and any testimonial you publish.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={avatarBusy}
                    onClick={() => avatarFileRef.current?.click()}
                  >
                    {accAvatarUrl ? 'Change photo' : 'Upload photo'}
                  </Button>
                  {accAvatarUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="tertiary"
                      disabled={avatarBusy}
                      onClick={handleRemoveAvatar}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
              <input
                ref={avatarFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAccountAvatarSelected}
                className="hidden"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Full name"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                required
              />
              <Input label="Email address" type="email" value={user?.email ?? ''} disabled />
              <Input
                label="Current password (required for password change)"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                label="New password (min 8 chars, leave blank to keep)"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    await authService.logout();
                    navigate(ROUTES.LOGIN);
                  }}
                >
                  Sign out
                </Button>
                {!isDemoMode && (
                  <>
                    <Button
                      type="button"
                      variant="tertiary"
                      onClick={() => setDeactivateOpen(true)}
                    >
                      Deactivate account
                    </Button>
                    <Button
                      type="button"
                      variant="tertiary"
                      leftIcon={<Trash2 className="h-4 w-4 text-[var(--danger)]" />}
                      onClick={() => {
                        setDeleteError('');
                        setDeleteOpen(true);
                      }}
                    >
                      Delete account
                    </Button>
                  </>
                )}
              </div>
              <Button type="submit" variant="primary" loading={accSaving}>
                Save account details
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Add / Edit Branch Store Modal */}
      <Modal
        open={storeModalOpen}
        onClose={() => setStoreModalOpen(false)}
        title={editingStore ? `Edit ${editingStore.name}` : 'Add branch store'}
        description="Branch stores appear in staff permissions and top-bar store filters."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveStore} className="flex flex-col gap-4">
          <Input
            label="Store name"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            required
          />
          <Input
            label="Store address"
            value={storeAddress}
            onChange={(e) => setStoreAddress(e.target.value)}
            placeholder="Street, area, or market"
          />
          <Input
            label="Store phone"
            value={storePhone}
            onChange={(e) => setStorePhone(e.target.value)}
            placeholder="e.g. 0803 000 0000"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setStoreModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={storeSaving}>
              {editingStore ? 'Save changes' : 'Add store'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchiveStore}
        loading={archivingStore}
        destructive
        title={`Archive ${archiveTarget?.name ?? 'store'}?`}
        consequence="Archived stores stop appearing in active counter selectors while keeping historical records intact."
        confirmLabel="Archive store"
      />

      <ConfirmDialog
        open={deactivateOpen}
        onClose={() => setDeactivateOpen(false)}
        onConfirm={handleDeactivateAccount}
        loading={deactivating}
        destructive
        title="Deactivate your Sticksmartix account?"
        consequence="You will be signed out immediately and blocked from signing back in until reactivated by support."
        confirmLabel="Deactivate account"
      />

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete your account permanently"
        description="Account deletion is blocked if you remain the sole Owner of any active business workspace."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleDeleteAccount} className="flex flex-col gap-4">
          {deleteError && (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3 text-[13px] text-[var(--danger)]"
            >
              {deleteError}
            </div>
          )}
          <Input
            label='Type "DELETE MY ACCOUNT" to confirm'
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            required
          />
          <Input
            label="Current password (if email/password account)"
            type="password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={deletingAccount}>
              Request deletion
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
