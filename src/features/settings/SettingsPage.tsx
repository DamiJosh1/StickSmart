import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { Button } from '../../components/Button';
import { PermissionDenied } from '../../components/PermissionDenied';
import { useAppStore } from '../../hooks/useAppStore';
import { settingsService } from '../../services/settingsService';
import { authService } from '../../services/authService';
import { ROUTES } from '../../routes/routes';
import { useToast } from '../../app/ToastContext';
import type { PaymentMethod } from '../../types';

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
  const { user, activeMerchant } = useAppStore();

  // Section 1: Business profile
  const [bizName, setBizName] = useState(activeMerchant.name);
  const [bizType, setBizType] = useState(activeMerchant.businessType);
  const [location, setLocation] = useState(activeMerchant.location);
  const [currency, setCurrency] = useState(activeMerchant.currency);
  const [timezone, setTimezone] = useState(activeMerchant.timezone);
  const [bizSaving, setBizSaving] = useState(false);

  // Section 2: Inventory preferences
  const [lowThreshold, setLowThreshold] = useState(
    String(activeMerchant.preferences.lowStockDefaultThreshold)
  );
  const [preferredUnits, setPreferredUnits] = useState(
    activeMerchant.preferences.preferredUnits.join(', ')
  );
  const [allowNegativeStock, setAllowNegativeStock] = useState(
    activeMerchant.preferences.allowNegativeStock
  );
  const [invSaving, setInvSaving] = useState(false);

  // Section 3: Sales preferences
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(
    activeMerchant.preferences.defaultPaymentMethods
  );
  const [requirePrices, setRequirePrices] = useState(
    activeMerchant.preferences.requireUnitPricesOnSales
  );
  const [salesSaving, setSalesSaving] = useState(false);

  // Section 4: Notifications
  const [lowStockAlerts, setLowStockAlerts] = useState(
    activeMerchant.preferences.notifications.lowStockAlerts
  );
  const [verificationReminders, setVerificationReminders] = useState(
    activeMerchant.preferences.notifications.verificationDueReminders
  );
  const [syncAlerts, setSyncAlerts] = useState(
    activeMerchant.preferences.notifications.syncIssueAlerts
  );
  const [notifSaving, setNotifSaving] = useState(false);

  // Section 5: Account & Security
  const [accName, setAccName] = useState(user?.name ?? '');
  const [accEmail, setAccEmail] = useState(user?.email ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [accSaving, setAccSaving] = useState(false);

  useEffect(() => {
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
    setLowStockAlerts(activeMerchant.preferences.notifications.lowStockAlerts);
    setVerificationReminders(activeMerchant.preferences.notifications.verificationDueReminders);
    setSyncAlerts(activeMerchant.preferences.notifications.syncIssueAlerts);
  }, [activeMerchant]);

  if (user?.role !== 'Owner') {
    return (
      <PermissionDenied
        title="Business settings restricted"
        description="Only business Owners can modify shop settings and preferences."
      />
    );
  }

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
      await settingsService.updatePreferences(activeMerchant.id, {
        defaultPaymentMethods: paymentMethods,
        requireUnitPricesOnSales: requirePrices,
      });
      showToast({
        variant: 'success',
        title: 'Sales preferences saved',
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
      await settingsService.updateAccountName(accName, accEmail);
      if (newPassword.trim()) {
        await authService.resetPassword(newPassword);
        setNewPassword('');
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

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Settings"
        subtitle="Manage business profile, operational defaults, and your account independently."
      />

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
                label="Currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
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

            <div className="mt-5 flex justify-end">
              <Button type="submit" variant="primary" loading={salesSaving}>
                Save sales preferences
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
              Account and Security
            </h2>
            <p className="mt-0.5 mb-4 text-[12px] text-[var(--text-secondary)]">
              Personal profile and sign-in security.
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Full name"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                required
              />
              <Input
                label="Email address"
                type="email"
                value={accEmail}
                onChange={(e) => setAccEmail(e.target.value)}
                required
              />
              <Input
                label="New password (leave blank to keep current)"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <Button
                variant="secondary"
                onClick={async () => {
                  await authService.logout();
                  navigate(ROUTES.LOGIN);
                }}
              >
                Sign out
              </Button>
              <Button type="submit" variant="primary" loading={accSaving}>
                Save account details
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
