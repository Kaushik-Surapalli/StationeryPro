import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider, LoadingState } from './components/ui';
import { Layout } from './components/Layout';

import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { POSPage } from './pages/POSPage';
import { ProductsPage } from './pages/ProductsPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { InventoryPage } from './pages/InventoryPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { CustomersPage } from './pages/CustomersPage';
import { CreditPage } from './pages/CreditPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';

function ProtectedRoute({
  children,
  perm,
  ownerOnly = false,
}: {
  children: React.ReactNode;
  perm?: string;
  ownerOnly?: boolean;
}) {
  const { user, loading, hasPermission, isOwner } = useAuth();
  if (loading) return <LoadingState message="Checking session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (ownerOnly && !isOwner) {
    return (
      <div className="p-10 text-center">
        <h2 className="text-xl font-bold text-slate-900">Access Restricted</h2>
        <p className="text-sm text-slate-500 mt-1">Only the shop owner can access this page.</p>
      </div>
    );
  }
  if (perm && !hasPermission(perm)) {
    return (
      <div className="p-10 text-center">
        <h2 className="text-xl font-bold text-slate-900">Permission Required</h2>
        <p className="text-sm text-slate-500 mt-1">You do not have permission to view the '{perm}' module.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<ProtectedRoute perm="dashboard"><DashboardPage /></ProtectedRoute>} />
              <Route path="pos" element={<ProtectedRoute perm="pos"><POSPage /></ProtectedRoute>} />
              <Route path="products" element={<ProtectedRoute perm="products"><ProductsPage /></ProtectedRoute>} />
              <Route path="categories" element={<ProtectedRoute perm="categories"><CategoriesPage /></ProtectedRoute>} />
              <Route path="inventory" element={<ProtectedRoute perm="inventory"><InventoryPage /></ProtectedRoute>} />
              <Route path="transactions" element={<ProtectedRoute perm="transactions"><TransactionsPage /></ProtectedRoute>} />
              <Route path="payments" element={<ProtectedRoute perm="payments"><PaymentsPage /></ProtectedRoute>} />
              <Route path="customers" element={<ProtectedRoute perm="customers"><CustomersPage /></ProtectedRoute>} />
              <Route path="credit" element={<ProtectedRoute perm="credit"><CreditPage /></ProtectedRoute>} />
              <Route path="suppliers" element={<ProtectedRoute perm="suppliers"><SuppliersPage /></ProtectedRoute>} />
              <Route path="purchases" element={<ProtectedRoute perm="purchases"><PurchasesPage /></ProtectedRoute>} />
              <Route path="expenses" element={<ProtectedRoute perm="expenses"><ExpensesPage /></ProtectedRoute>} />
              <Route path="reports" element={<ProtectedRoute perm="reports"><ReportsPage /></ProtectedRoute>} />
              <Route path="notifications" element={<ProtectedRoute perm="notifications"><NotificationsPage /></ProtectedRoute>} />
              <Route path="settings" element={<ProtectedRoute ownerOnly><SettingsPage /></ProtectedRoute>} />
              <Route path="users" element={<ProtectedRoute ownerOnly><UsersPage /></ProtectedRoute>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
