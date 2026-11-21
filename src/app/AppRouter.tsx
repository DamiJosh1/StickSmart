import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAppStore } from '../hooks/useAppStore';
import { ROUTES } from '../routes/routes';
import { AppShell } from '../layouts/AppShell';
import { PermissionDenied } from '../components/PermissionDenied';
import type { UserRole } from '../types';

import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';

import { DashboardPage } from '../features/dashboard/DashboardPage';
import { InventoryListPage } from '../features/inventory/InventoryListPage';
import { ProductDetailPage } from '../features/inventory/ProductDetailPage';
import { ProductFormPage } from '../features/inventory/ProductFormPage';

import { SalesListPage } from '../features/sales/SalesListPage';
import { RecordSalePage } from '../features/sales/RecordSalePage';
import { QuickSaleEntryPage } from '../features/sales/QuickSaleEntryPage';
import { SaleDetailPage } from '../features/sales/SaleDetailPage';

import { PurchasesListPage } from '../features/purchases/PurchasesListPage';
import { ReceiveStockPage } from '../features/purchases/ReceiveStockPage';
import { PurchaseDetailPage } from '../features/purchases/PurchaseDetailPage';

import { StockMovementsPage } from '../features/stock-movements/StockMovementsPage';
import { StocktakeListPage } from '../features/stocktake/StocktakeListPage';
import { StocktakeFormPage } from '../features/stocktake/StocktakeFormPage';
import { ReconciliationPage } from '../features/stocktake/ReconciliationPage';

import { ShelfReviewPage } from '../features/ai/ShelfReviewPage';
import { InvoiceScanPage } from '../features/ai/InvoiceScanPage';
import { AssistantPage } from '../features/assistant/AssistantPage';
import { ReportsPage } from '../features/reports/ReportsPage';

import { SuppliersListPage } from '../features/suppliers/SuppliersListPage';
import { SupplierDetailPage } from '../features/suppliers/SupplierDetailPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { TeamPage } from '../features/team/TeamPage';
import { InviteTeamPage } from '../features/team/InviteTeamPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { NotFoundPage } from '../features/not-found/NotFoundPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user } = useAppStore();
  const location = useLocation();

  if (!user) {
    return <Navigate to={ROUTES.LOGIN} state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}

function AuthenticatedShellRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { user } = useAppStore();

  return (
    <RequireAuth>
      <AppShell>
        {allowedRoles && user && !allowedRoles.includes(user.role) ? (
          <PermissionDenied />
        ) : (
          children
        )}
      </AppShell>
    </RequireAuth>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Root redirect */}
        <Route path="/" element={<Navigate to={ROUTES.DASHBOARD} replace />} />

        {/* Public authentication routes */}
        <Route path={ROUTES.LOGIN} element={<LoginPage />} />
        <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
        <Route path={ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
        <Route path={ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />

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
          path={ROUTES.SALES_DETAIL}
          element={
            <AuthenticatedShellRoute>
              <SaleDetailPage />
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
            <AuthenticatedShellRoute allowedRoles={['Owner', 'Manager']}>
              <TeamPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.TEAM_INVITE}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner']}>
              <InviteTeamPage />
            </AuthenticatedShellRoute>
          }
        />
        <Route
          path={ROUTES.SETTINGS}
          element={
            <AuthenticatedShellRoute allowedRoles={['Owner']}>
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
