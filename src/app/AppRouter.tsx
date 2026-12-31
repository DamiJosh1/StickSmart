import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAppStore } from '../hooks/useAppStore';
import { ROUTES } from '../routes/routes';
import { siteAnalyticsService } from '../services/siteAnalyticsService';
import { AppShell } from '../layouts/AppShell';
import { PermissionDenied } from '../components/PermissionDenied';
import { Preloader } from '../components/Preloader';
import type { PermissionKey } from '../shared';
import type { UserRole } from '../types';

import { LandingPage } from '../features/landing/LandingPage';
import { TermsPage } from '../features/legal/TermsPage';
import { PrivacyPage } from '../features/legal/PrivacyPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { AcceptInvitePage } from '../features/auth/AcceptInvitePage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';

import { DashboardPage } from '../features/dashboard/DashboardPage';
import { TimelinePage } from '../features/timeline/TimelinePage';
import { InventoryListPage } from '../features/inventory/InventoryListPage';
import { ProductDetailPage } from '../features/inventory/ProductDetailPage';
import { ProductFormPage } from '../features/inventory/ProductFormPage';
import { StockLossPage } from '../features/inventory/StockLossPage';
import { ReturnsPage } from '../features/returns/ReturnsPage';

import { SalesListPage } from '../features/sales/SalesListPage';
import { RecordSalePage } from '../features/sales/RecordSalePage';
import { QuickSaleEntryPage } from '../features/sales/QuickSaleEntryPage';
import { CatchUpSalesPage } from '../features/sales/CatchUpSalesPage';
import { SaleDetailPage } from '../features/sales/SaleDetailPage';
import { CustomerCreditPage } from '../features/credit/CustomerCreditPage';
import { ExpensesPage } from '../features/expenses/ExpensesPage';
import { MoneyManagementPage } from '../features/money/MoneyManagementPage';

import { PurchasesListPage } from '../features/purchases/PurchasesListPage';
import { ReceiveStockPage } from '../features/purchases/ReceiveStockPage';
import { PurchaseDetailPage } from '../features/purchases/PurchaseDetailPage';

import { StockMovementsPage } from '../features/stock-movements/StockMovementsPage';
import { StocktakeListPage } from '../features/stocktake/StocktakeListPage';
import { StocktakeFormPage } from '../features/stocktake/StocktakeFormPage';
import { ReconciliationPage } from '../features/stocktake/ReconciliationPage';
import { CloseoutPage } from '../features/closeout/CloseoutPage';

import { ShelfReviewPage } from '../features/ai/ShelfReviewPage';
import { InvoiceScanPage } from '../features/ai/InvoiceScanPage';
import { VoiceNotesPage } from '../features/voice/VoiceNotesPage';
import { AssistantPage } from '../features/assistant/AssistantPage';
import { ReportsPage } from '../features/reports/ReportsPage';

import { SuppliersListPage } from '../features/suppliers/SuppliersListPage';
import { SupplierDetailPage } from '../features/suppliers/SupplierDetailPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { TeamPage } from '../features/team/TeamPage';
import { InviteTeamPage } from '../features/team/InviteTeamPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { BillingPage } from '../features/billing/BillingPage';
import { SuperAdminPage } from '../features/admin/SuperAdminPage';
import { NotFoundPage } from '../features/not-found/NotFoundPage';

function SiteAnalyticsTracker() {
  const location = useLocation();

  useEffect(() => {
    return siteAnalyticsService.installGlobalClickListeners();
  }, []);

  useEffect(() => {
    void siteAnalyticsService.trackRouteVisit(location.pathname);
  }, [location.pathname]);

  return null;
}

function HomeRedirect() {
  const { authReady, user, isPlatformAdmin } = useAppStore();
  if (!authReady) {
    return <Preloader />;
  }
  if (!user) {
    return <LandingPage />;
  }
  if (user.emailVerified && isPlatformAdmin) {
    return <Navigate to={ROUTES.ADMIN} replace />;
  }
  return <Navigate to={ROUTES.DASHBOARD} replace />;
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAppStore();
  const location = useLocation();

  if (!authReady) {
    return <Preloader />;
  }

  if (!user) {
    return (
      <Navigate
        to={ROUTES.LOGIN}
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }
  return <>{children}</>;
}

function AuthenticatedShellRoute({
  children,
  allowedRoles,
  permission,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
  permission?: PermissionKey;
}) {
  const { user, workspacesLoaded, hasWorkspace, activeMerchant, isPlatformAdmin, can } =
    useAppStore();

  return (
    <RequireAuth>
      {!workspacesLoaded ? (
        <Preloader />
      ) : !hasWorkspace || !activeMerchant ? (
        user?.emailVerified && isPlatformAdmin ? (
          <Navigate to={ROUTES.ADMIN} replace />
        ) : (
          <Navigate to={ROUTES.ONBOARDING} replace />
        )
      ) : (
        <AppShell>
          {(permission && !can(permission)) ||
          (allowedRoles && user && !allowedRoles.includes(user.role)) ? (
            <PermissionDenied />
          ) : (
            children
          )}
        </AppShell>
      )}
    </RequireAuth>
  );
}

function PlatformAdminRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady, isPlatformAdmin } = useAppStore();

  if (!authReady) {
    return <Preloader />;
  }

  if (!user) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  if (!user.emailVerified || !isPlatformAdmin) {
    return (
      <div className="min-h-screen bg-[var(--app-bg)] px-4 py-12">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <PermissionDenied
            title="Access denied"
            description="You do not have permission to view this page."
          />
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => window.location.assign(ROUTES.DASHBOARD)}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--accent-pale)] cursor-pointer"
            >
              Return to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <SiteAnalyticsTracker />
      <Routes>
        {/* Root redirect */}
        <Route path="/" element={<HomeRedirect />} />

        {/* Public authentication routes */}
        <Route path={ROUTES.LOGIN} element={<LoginPage />} />
        <Route path="/admin/login" element={<Navigate to={ROUTES.LOGIN} replace />} />
        <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
        <Route path={ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
        <Route path={ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
        <Route path={ROUTES.ACCEPT_INVITE} element={<AcceptInvitePage />} />
        <Route path={ROUTES.HOME_PAGE} element={<LandingPage />} />
        <Route path={ROUTES.TERMS} element={<TermsPage />} />
        <Route path={ROUTES.PRIVACY} element={<PrivacyPage />} />
        <Route path="/guides" element={<Navigate to={ROUTES.DASHBOARD} replace />} />

        {/* Setup */}
        <Route
          path={ROUTES.ONBOARDING}
          element={
            <RequireAuth>
              <OnboardingPage />
            </RequireAuth>
          }
        />

        {/* Core */}
        <Route
          path={ROUTES.DASHBOARD}
          element={
            <AuthenticatedShellRoute>
              <DashboardPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.TIMELINE}
          element={
            <AuthenticatedShellRoute>
              <TimelinePage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.INVENTORY}
          element={
            <AuthenticatedShellRoute>
              <InventoryListPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.INVENTORY_NEW}
          element={
            <AuthenticatedShellRoute>
              <ProductFormPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.INVENTORY_DETAIL}
          element={
            <AuthenticatedShellRoute>
              <ProductDetailPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.INVENTORY_EDIT}
          element={
            <AuthenticatedShellRoute>
              <ProductFormPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.STOCK_LOSSES}
          element={
            <AuthenticatedShellRoute>
              <StockLossPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.RETURNS}
          element={
            <AuthenticatedShellRoute>
              <ReturnsPage />
            </AuthenticatedShellRoute>
          }
        />

        {/* Operations */}
        <Route
          path={ROUTES.SALES}
          element={
            <AuthenticatedShellRoute>
              <SalesListPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SALES_NEW}
          element={
            <AuthenticatedShellRoute>
              <RecordSalePage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SALES_QUICK_ENTRY}
          element={
            <AuthenticatedShellRoute>
              <QuickSaleEntryPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SALES_CATCH_UP}
          element={
            <AuthenticatedShellRoute>
              <CatchUpSalesPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SALES_DETAIL}
          element={
            <AuthenticatedShellRoute>
              <SaleDetailPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.CUSTOMER_CREDIT}
          element={
            <AuthenticatedShellRoute>
              <CustomerCreditPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.EXPENSES}
          element={
            <AuthenticatedShellRoute>
              <ExpensesPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.MONEY}
          element={
            <AuthenticatedShellRoute>
              <MoneyManagementPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.PURCHASES}
          element={
            <AuthenticatedShellRoute>
              <PurchasesListPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.PURCHASES_NEW}
          element={
            <AuthenticatedShellRoute>
              <ReceiveStockPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.PURCHASES_DETAIL}
          element={
            <AuthenticatedShellRoute>
              <PurchaseDetailPage />
            </AuthenticatedShellRoute>
          }
        />

        {/* Control */}
        <Route
          path={ROUTES.STOCK_MOVEMENTS}
          element={
            <AuthenticatedShellRoute>
              <StockMovementsPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.STOCKTAKE}
          element={
            <AuthenticatedShellRoute>
              <StocktakeListPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.STOCKTAKE_NEW}
          element={
            <AuthenticatedShellRoute>
              <StocktakeFormPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.RECONCILIATION}
          element={
            <AuthenticatedShellRoute>
              <ReconciliationPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.CLOSEOUT}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner', 'Manager']}>
              <CloseoutPage />
            </AuthenticatedShellRoute>
          }
        />

        {/* Intelligence */}
        <Route
          path={ROUTES.AI_SHELF_REVIEW}
          element={
            <AuthenticatedShellRoute>
              <ShelfReviewPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.AI_INVOICE_SCAN}
          element={
            <AuthenticatedShellRoute>
              <InvoiceScanPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.VOICE_NOTES}
          element={
            <AuthenticatedShellRoute>
              <VoiceNotesPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.ASSISTANT}
          element={
            <AuthenticatedShellRoute>
              <AssistantPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.REPORTS}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner', 'Manager']}>
              <ReportsPage />
            </AuthenticatedShellRoute>
          }
        />

        {/* Management */}
        <Route
          path={ROUTES.SUPPLIERS}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner', 'Manager']}>
              <SuppliersListPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SUPPLIERS_DETAIL}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner', 'Manager']}>
              <SupplierDetailPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.NOTIFICATIONS}
          element={
            <AuthenticatedShellRoute>
              <NotificationsPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.TEAM}
          element={
            <AuthenticatedShellRoute permission="staff.view">
              <TeamPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.TEAM_INVITE}
          element={
            <AuthenticatedShellRoute permission="staff.manage">
              <InviteTeamPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.BILLING}
          element={
            <AuthenticatedShellRoute permission="billing.manage">
              <BillingPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.ADMIN}
          element={
            <PlatformAdminRoute>
              <SuperAdminPage />
            </PlatformAdminRoute>
          }
        />
        <Route
          path={ROUTES.SETTINGS}
          element={
            <AuthenticatedShellRoute permission="business.manage">
              <SettingsPage />
            </AuthenticatedShellRoute>
          }
        />

        {/* 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
