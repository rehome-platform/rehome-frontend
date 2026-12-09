import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import PrivateRoute from './PrivateRoute.jsx';
import LoginPage from '../features/auth/pages/LoginPage.jsx';

// Auth & Payment Pages (lazy-loaded theo route để giảm bundle ban đầu; LoginPage tải trực tiếp cho FCP/LCP)
const ForgotPassword = lazy(() => import('../features/auth/pages/ForgotPassword.jsx'));
const ProfilePage = lazy(() => import('../features/auth/pages/ProfilePage.jsx'));
const ResetPassword = lazy(() => import('../features/auth/pages/ResetPassword.jsx'));
const VnpayReturnPage = lazy(() => import('../features/payment/pages/VnpayReturnPage.jsx'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage.jsx'));
const LandingPage = lazy(() => import('../features/landing/pages/LandingPage.jsx'));

// Moderator Pages (Cổng Vận Hành Điểm Ký Gửi & Kiểm Duyệt)
const CounterPage = lazy(() => import('../features/moderator/pages/CounterPage.jsx'));
const ConsignmentListPage = lazy(() => import('../features/moderator/pages/ConsignmentListPage.jsx'));
const ConsignmentDetailPage = lazy(() => import('../features/moderator/pages/ConsignmentDetailPage.jsx'));
const ConsignmentPrintQueuePage = lazy(() => import('../features/moderator/pages/ConsignmentPrintQueuePage.jsx'));
const InventoryDetailPage = lazy(() => import('../features/moderator/pages/InventoryDetailPage.jsx'));
const EndOfTermPage = lazy(() => import('../features/moderator/pages/EndOfTermPage.jsx'));
const ConsignmentQueuePage = lazy(() => import('../features/moderator/pages/ConsignmentQueuePage.jsx'));
const WarehouseInventoryPage = lazy(() => import('../features/moderator/pages/WarehouseInventoryPage.jsx'));
const PackingOrdersPage = lazy(() => import('../features/moderator/pages/PackingOrdersPage.jsx'));
const ReturnProcessingPage = lazy(() => import('../features/moderator/pages/ReturnProcessingPage.jsx'));
const ReturnShipBackDetailPage = lazy(() => import('../features/moderator/pages/ReturnShipBackDetailPage.jsx'));
const OrgVerificationPage = lazy(() => import('../features/moderator/pages/OrgVerificationPage.jsx'));
const ViolationReportsPage = lazy(() => import('../features/moderator/pages/ViolationReportsPage.jsx'));
const DonationsPage = lazy(() => import('../features/moderator/pages/DonationsPage.jsx'));
const CategoryBrandPage = lazy(() => import('../features/moderator/pages/CategoryBrandPage.jsx'));
const WarehouseInboxPage = lazy(() => import('../features/moderator/pages/WarehouseInboxPage.jsx'));
const WarehouseHomePage = lazy(() => import('../features/moderator/pages/WarehouseHomePage.jsx'));
const ReConsignNegotiationPage = lazy(() => import('../features/moderator/pages/ReConsignNegotiationPage.jsx'));

// Admin Pages & Shared Layout (Cổng Quản Trị Hệ Thống)
const AdminLayout = lazy(() => import('../layouts/AdminLayout.jsx'));
const AdminDashboardPage = lazy(() => import('../features/admin/pages/AdminDashboardPage.jsx'));
const AdminFundLedgerPage = lazy(() => import('../features/admin/pages/AdminFundLedgerPage.jsx'));
const AdminAccountsPage = lazy(() => import('../features/admin/pages/AdminAccountsPage.jsx'));
const AdminModeratorsPage = lazy(() => import('../features/admin/pages/AdminModeratorsPage.jsx'));
const AdminBanProposalsPage = lazy(() => import('../features/admin/pages/AdminBanProposalsPage.jsx'));
const AdminWarehousesPage = lazy(() => import('../features/admin/pages/AdminWarehousesPage.jsx'));
const ConfigPage = lazy(() => import('../features/admin/pages/ConfigPage.jsx'));
const AdminAuditLogsPage = lazy(() => import('../features/admin/pages/AdminAuditLogsPage.jsx'));
const AdminContentReviewsPage = lazy(() => import('../features/admin/pages/AdminContentReviewsPage.jsx'));
const ViolationWordsPage = lazy(() => import('../features/admin/pages/ViolationWordsPage.jsx'));
const ReceiptClauseTemplatesPage = lazy(() => import('../features/admin/pages/ReceiptClauseTemplatesPage.jsx'));
const MembershipPlansPage = lazy(() => import('../features/admin/membership/MembershipPlansPage.jsx'));
const MembershipSubscriptionsPage = lazy(() => import('../features/admin/membership/MembershipSubscriptionsPage.jsx'));
const MembershipSubscriptionDetailPage = lazy(() => import('../features/admin/membership/MembershipSubscriptionDetailPage.jsx'));
const VoucherTemplatesPage = lazy(() => import('../features/admin/membership/VoucherTemplatesPage.jsx'));

function RouteFallback() {
  return (
    <div role="status" className="min-h-screen flex flex-col items-center justify-center bg-[#F6F9F4] text-[#1F2A37]">
      <div className="w-9 h-9 border-4 border-[#006B2C] border-t-transparent rounded-full animate-spin mb-3" />
      <p className="text-xs font-semibold text-[#5B6776]">Đang tải trang ReHome...</p>
    </div>
  );
}

/**
 * Root Redirect Handler (Điều hướng gốc /)
 * - Người dùng chưa đăng nhập truy cập / được chuyển trực tiếp đến trang Login.
 * - Nếu đã có session hợp lệ, chuyển thẳng tới dashboard theo vai trò:
 *     ADMIN -> /admin
 *     STAFF / MODERATOR -> /moderator
 */
function RootRedirect() {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return (
      <div role="status" className="min-h-screen flex flex-col items-center justify-center bg-[#F6F9F4] text-[#1F2A37]">
        <div className="w-10 h-10 border-4 border-[#006B2C] border-t-transparent rounded-full animate-spin mb-3"></div>
        <p className="text-xs font-semibold text-[#5B6776]">Đang kiểm tra phiên đăng nhập ReHome...</p>
      </div>
    );
  }

  if (isAuthenticated && user) {
    const role = user.role;
    if (role === 'admin') {
      return <Navigate to="/admin" replace />;
    }
    if (role === 'staff' || role === 'moderator') {
      return <Navigate to="/moderator" replace />;
    }
  }

  return <Navigate to="/login" replace />;
}

export default function AppRouter() {
  const location = useLocation();
  return (
    <Suspense fallback={<RouteFallback />}>
    <Routes>
      {/* 1. Public & Auth Routes (Tách riêng /landing cho Trang đích và / -> /login cho Admin & Moderator) */}
      <Route path="/" element={<RootRedirect />} />
      <Route path="/landing" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/payment/vnpay-return" element={<VnpayReturnPage />} />
      <Route
        path="/profile"
        element={
          <PrivateRoute roles={['admin', 'moderator', 'staff']}>
            <ProfilePage />
          </PrivateRoute>
        }
      />

      {/* 2. Moderator Routes (Điểm ký gửi & Kiểm duyệt) */}
      <Route
        path="/moderator"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <WarehouseHomePage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/counter"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <CounterPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/queue"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ConsignmentQueuePage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/consignments"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ConsignmentListPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/consignments/queue"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ConsignmentQueuePage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/consignments/print-queue"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ConsignmentPrintQueuePage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/print-queue"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ConsignmentPrintQueuePage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/inventory"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <WarehouseInventoryPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/packing"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <PackingOrdersPage />
          </PrivateRoute>
        }
      />
      <Route path="/moderator/consignments/:formId" element={<PrivateRoute roles={['moderator', 'staff']}><ConsignmentDetailPage key={location.pathname} /></PrivateRoute>} />
      <Route path="/moderator/inventory/:sku" element={<PrivateRoute roles={['moderator', 'staff']}><InventoryDetailPage key={location.pathname} /></PrivateRoute>} />
      <Route path="/moderator/inventory/:sku/re-consign" element={<PrivateRoute roles={['moderator', 'staff']}><ReConsignNegotiationPage key={location.pathname} /></PrivateRoute>} />
      <Route path="/moderator/consignments/re-consign/:sku" element={<PrivateRoute roles={['moderator', 'staff']}><ReConsignNegotiationPage key={location.pathname} /></PrivateRoute>} />
      <Route path="/moderator/end-of-term" element={<PrivateRoute roles={['moderator', 'staff']}><EndOfTermPage /></PrivateRoute>} />
      <Route
        path="/moderator/returns"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ReturnProcessingPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/returns/ship-back/:returnId"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ReturnShipBackDetailPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/donations"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <DonationsPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/verifications"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <OrgVerificationPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/reports"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <ViolationReportsPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/categories"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <CategoryBrandPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/moderator/inbox"
        element={
          <PrivateRoute roles={['moderator', 'staff']}>
            <WarehouseInboxPage />
          </PrivateRoute>
        }
      />

      {/* 3. Admin Routes (Quản trị hệ thống - Dùng chung MỘT Shared AdminLayout) */}
      <Route
        path="/admin"
        element={
          <PrivateRoute roles={['admin']}>
            <AdminLayout />
          </PrivateRoute>
        }
      >
        <Route index element={<AdminDashboardPage />} />
        <Route path="fund-ledger" element={<AdminFundLedgerPage />} />
        <Route path="users" element={<AdminAccountsPage />} />
        <Route path="moderators" element={<AdminModeratorsPage />} />
        <Route path="ban-proposals" element={<AdminBanProposalsPage />} />
        <Route path="warehouses" element={<AdminWarehousesPage />} />
        <Route path="configs" element={<ConfigPage />} />
        <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        <Route path="content-reviews" element={<AdminContentReviewsPage />} />
        <Route path="violation-words" element={<ViolationWordsPage />} />
        <Route path="membership-plans" element={<MembershipPlansPage />} />
        <Route path="membership-subscriptions" element={<MembershipSubscriptionsPage />} />
        <Route path="membership-subscriptions/:id" element={<MembershipSubscriptionDetailPage />} />
        <Route path="voucher-templates" element={<VoucherTemplatesPage />} />
        <Route path="receipt-clause-templates" element={<ReceiptClauseTemplatesPage />} />
        <Route path="system" element={<Navigate to="/admin/users" replace />} />
      </Route>

      {/* Fallback 404 */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}
