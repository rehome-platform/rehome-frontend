import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';
import MembershipSubscriptionDetailPage from '../../../src/features/admin/membership/MembershipSubscriptionDetailPage.jsx';
import MembershipSubscriptionsPage from '../../../src/features/admin/membership/MembershipSubscriptionsPage.jsx';
import AdminAccountsView from '../../../src/features/admin/components/AdminAccountsView.jsx';
import AdminWarehousesView from '../../../src/features/admin/components/AdminWarehousesView.jsx';
import AdminBanProposalsView from '../../../src/features/admin/components/AdminBanProposalsView.jsx';
import AdminAccountsPage from '../../../src/features/admin/pages/AdminAccountsPage.jsx';
import membershipAdminApi from '../../../src/features/admin/services/membershipAdminApi.js';
import adminApi from '../../../src/features/admin/services/adminApi.js';

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', fullName: 'Quản trị viên', email: 'admin@rehome.vn', role: 'ADMIN' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

vi.mock('../../../src/features/admin/services/membershipAdminApi.js', () => ({
  default: {
    getSubscriptions: vi.fn(),
    getSubscriptionById: vi.fn(),
    grantSubscription: vi.fn(),
    cancelSubscription: vi.fn(),
  },
}));

vi.mock('../../../src/features/admin/services/adminApi.js', () => ({
  default: {
    getAccounts: vi.fn(),
    getAuditLogs: vi.fn(),
    getBanProposals: vi.fn(),
    getViolationReportDetail: vi.fn(),
    getOrganizationViolationAuditLogs: vi.fn(),
    getBanPreview: vi.fn(),
    banAccount: vi.fn(),
    unbanAccount: vi.fn(),
    dismissBanSuggestion: vi.fn(),
    getWarehouses: vi.fn(),
    hideWarehouse: vi.fn(),
    unhideWarehouse: vi.fn(),
    getProvinces: vi.fn(),
    getWards: vi.fn(),
  },
}));

const baseDiamondDetail = {
  id: 'sub-diamond-1',
  memberId: 'mem-diamond-1',
  memberName: 'Nguyễn Kim Cương',
  memberEmail: 'diamond@rehome.vn',
  memberCode: 'MB000101',
  tier: 'DIAMOND',
  tierName: 'Thành viên Kim cương',
  status: 'ACTIVE',
  billingCycle: 'MONTHLY',
  pricePaid: 299000,
  startedAt: '2026-11-01T00:00:00Z',
  expiresAt: '2026-12-01T00:00:00Z',
  daysRemaining: 20,
  grantedByAdmin: false,
  payments: [],
  vouchers: [],
};

describe('P0.4a Admin critical safeguards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('1. Membership downgrade prevention & FREE/REPLACED cancel guards', () => {
    it('preserves DIAMOND defaultTier when opening GrantMembershipModal from detail page and warns on downgrade', async () => {
      membershipAdminApi.getSubscriptionById.mockResolvedValue(baseDiamondDetail);

      render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/admin/membership-subscriptions/sub-diamond-1']}>
            <Routes>
              <Route
                path="/admin/membership-subscriptions/:id"
                element={<MembershipSubscriptionDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );

      expect(await screen.findByText('Nguyễn Kim Cương')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Gia hạn \/ tặng thêm/i }));

      const dialog = await screen.findByRole('dialog');
      const tierSelect = within(dialog).getByLabelText(/Hạng gói mới/i);
      expect(tierSelect).toHaveValue('DIAMOND');
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

      // Selecting a lower tier shows amber downgrade warning
      fireEvent.change(tierSelect, { target: { value: 'GOLD' } });
      const alertBanner = within(dialog).getByRole('alert');
      expect(alertBanner).toHaveTextContent(
        'Lưu ý: Hạng đã chọn thấp hơn hạng hiện tại của thành viên (sẽ hạ hạng).',
      );

      fireEvent.change(tierSelect, { target: { value: 'SILVER' } });
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Lưu ý: Hạng đã chọn thấp hơn hạng hiện tại của thành viên (sẽ hạ hạng).',
      );

      // Switching back to DIAMOND hides warning
      fireEvent.change(tierSelect, { target: { value: 'DIAMOND' } });
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    });

    it('disables "Hủy gói" on MembershipSubscriptionDetailPage for FREE and REPLACED subscriptions', async () => {
      membershipAdminApi.getSubscriptionById.mockResolvedValueOnce({
        ...baseDiamondDetail,
        id: 'sub-free',
        tier: 'FREE',
        tierName: 'Thành viên thường',
        status: 'ACTIVE',
      });

      const { unmount } = render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/admin/membership-subscriptions/sub-free']}>
            <Routes>
              <Route
                path="/admin/membership-subscriptions/:id"
                element={<MembershipSubscriptionDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );

      const cancelFreeBtn = await screen.findByRole('button', { name: /Hủy gói/i });
      expect(cancelFreeBtn).toBeDisabled();
      unmount();

      membershipAdminApi.getSubscriptionById.mockResolvedValueOnce({
        ...baseDiamondDetail,
        id: 'sub-replaced',
        tier: 'GOLD',
        status: 'REPLACED',
      });

      render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/admin/membership-subscriptions/sub-replaced']}>
            <Routes>
              <Route
                path="/admin/membership-subscriptions/:id"
                element={<MembershipSubscriptionDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );

      const cancelReplacedBtn = await screen.findByRole('button', { name: /Hủy gói/i });
      expect(cancelReplacedBtn).toBeDisabled();
    });

    it('disables "Hủy gói" on MembershipSubscriptionsPage for REPLACED rows while keeping ACTIVE paid rows enabled', async () => {
      membershipAdminApi.getSubscriptions.mockResolvedValue({
        content: [
          {
            id: 'sub-active-gold',
            memberId: 'mem-1',
            memberEmail: 'active-gold@rehome.vn',
            tier: 'GOLD',
            status: 'ACTIVE',
            billingCycle: 'MONTHLY',
            pricePaid: 199000,
            daysRemaining: 10,
          },
          {
            id: 'sub-replaced-gold',
            memberId: 'mem-2',
            memberEmail: 'replaced-gold@rehome.vn',
            tier: 'GOLD',
            status: 'REPLACED',
            billingCycle: 'MONTHLY',
            pricePaid: 199000,
            daysRemaining: 0,
          },
        ],
        totalPages: 1,
        totalElements: 2,
      });

      render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/admin/membership-subscriptions']}>
            <MembershipSubscriptionsPage />
          </MemoryRouter>
        </ToastProvider>,
      );

      const activeRow = (await screen.findByText('active-gold@rehome.vn')).closest('tr');
      const replacedRow = screen.getByText('replaced-gold@rehome.vn').closest('tr');

      expect(within(activeRow).getByRole('button', { name: /Hủy gói/i })).not.toBeDisabled();
      expect(within(replacedRow).getByRole('button', { name: /Hủy gói/i })).toBeDisabled();
    });
  });

  describe('2. AdminAccountsView unlock ConfirmDialog & LockAccountModal previewLoading guard', () => {
    const sampleAccounts = [
      {
        id: 'acc-active',
        code: 'ACC001',
        name: 'Nguyễn Văn Active',
        initials: 'NA',
        email: 'active@example.com',
        phone: '0901111222',
        role: 'Member',
        createdAt: '01/11/2026',
        status: 'ACTIVE',
        history: [],
      },
      {
        id: 'acc-locked',
        code: 'ACC002',
        name: 'Trần Thị Locked',
        initials: 'TL',
        email: 'locked@example.com',
        phone: '0903333444',
        role: 'Organizer',
        createdAt: '02/11/2026',
        status: 'LOCKED',
        history: [],
      },
    ];

    it('gates table row and details drawer "Mở khóa" actions behind ConfirmDialog', async () => {
      const onUnbanAccount = vi.fn().mockResolvedValue(undefined);

      render(
        <AdminAccountsView
          remoteAccounts={sampleAccounts}
          onBanAccount={vi.fn()}
          onUnbanAccount={onUnbanAccount}
        />,
      );

      // Table row click opens ConfirmDialog and does not immediately unlock
      fireEvent.click(screen.getByRole('button', { name: /^Mở khóa$/i }));
      expect(onUnbanAccount).not.toHaveBeenCalled();

      let dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận mở khóa tài khoản?')).toBeInTheDocument();

      // Cancel closes dialog without calling onUnbanAccount
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(onUnbanAccount).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Open details drawer for locked account and click "Mở khóa tài khoản"
      const lockedRow = screen.getByText('Trần Thị Locked').closest('tr');
      fireEvent.click(within(lockedRow).getByRole('button', { name: /Xem chi tiết/i }));
      fireEvent.click(screen.getByRole('button', { name: /Mở khóa tài khoản/i }));
      expect(onUnbanAccount).not.toHaveBeenCalled();

      dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận mở khóa tài khoản?')).toBeInTheDocument();

      // Confirm calls onUnbanAccount
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mở khóa' }));
      await waitFor(() => {
        expect(onUnbanAccount).toHaveBeenCalledTimes(1);
        expect(onUnbanAccount).toHaveBeenCalledWith('acc-locked');
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });

    it('disables "Xác nhận khóa" in LockAccountModal while ban preview is loading', async () => {
      let resolvePreview;
      adminApi.getBanPreview.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePreview = resolve;
          }),
      );

      render(
        <AdminAccountsView
          remoteAccounts={sampleAccounts}
          onBanAccount={vi.fn()}
          onUnbanAccount={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /Khóa tài khoản/i }));
      const confirmBtn = await screen.findByRole('button', { name: /Xác nhận khóa/i });
      expect(confirmBtn).toBeDisabled();

      resolvePreview({ canBan: true, message: '', effects: [] });
      await waitFor(() => {
        expect(confirmBtn).not.toBeDisabled();
      });
    });
  });

  describe('3. AdminWarehousesView hide/unhide ConfirmDialog & stock block guard', () => {
    const warehouses = [
      {
        id: 'WH-STOCK',
        name: 'Kho Có Hàng',
        address: '10 Đường A, HCM',
        latitude: 10.7,
        longitude: 106.7,
        openingHours: '08:00 - 20:00',
        moderatorCount: 1,
        inventoryCount: 3,
        activeOrders: 1,
        status: 'ACTIVE',
      },
      {
        id: 'WH-EMPTY',
        name: 'Kho Trống',
        address: '20 Đường B, HCM',
        latitude: 10.8,
        longitude: 106.8,
        openingHours: '08:00 - 20:00',
        moderatorCount: 0,
        inventoryCount: 0,
        activeOrders: 0,
        status: 'ACTIVE',
      },
      {
        id: 'WH-HIDDEN',
        name: 'Kho Đang Ẩn',
        address: '30 Đường C, HCM',
        latitude: 10.9,
        longitude: 106.9,
        openingHours: '08:00 - 20:00',
        moderatorCount: 0,
        inventoryCount: 0,
        activeOrders: 0,
        status: 'HIDDEN',
      },
    ];

    beforeEach(() => {
      adminApi.getWarehouses.mockResolvedValue(warehouses);
      adminApi.hideWarehouse.mockResolvedValue({});
      adminApi.unhideWarehouse.mockResolvedValue({});
    });

    it('keeps stockBlockModal for ACTIVE warehouse with inventory, and gates empty hide & hidden unhide behind ConfirmDialog', async () => {
      render(
        <ToastProvider>
          <AdminWarehousesView onLogAction={vi.fn()} />
        </ToastProvider>,
      );

      expect(await screen.findByText('Kho Có Hàng')).toBeInTheDocument();

      // 1) ACTIVE with stock -> opens stock block modal, not ConfirmDialog
      const stockCard = screen.getByText('Kho Có Hàng').closest('.p-6');
      fireEvent.click(within(stockCard).getByRole('button', { name: /Ẩn điểm ký gửi/i }));
      expect(await screen.findByRole('dialog', { name: 'Chưa thể ẩn điểm ký gửi này!' })).toBeInTheDocument();
      expect(screen.queryByText('Xác nhận ẩn điểm ký gửi?')).not.toBeInTheDocument();
      expect(adminApi.hideWarehouse).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));

      // 2) ACTIVE with 0 inventory -> opens ConfirmDialog (danger)
      const emptyCard = screen.getByText('Kho Trống').closest('.p-6');
      fireEvent.click(within(emptyCard).getByRole('button', { name: /Ẩn điểm ký gửi/i }));
      expect(adminApi.hideWarehouse).not.toHaveBeenCalled();

      let dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận ẩn điểm ký gửi?')).toBeInTheDocument();

      // Cancel aborts
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(adminApi.hideWarehouse).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Confirm calls hideWarehouse
      fireEvent.click(within(emptyCard).getByRole('button', { name: /Ẩn điểm ký gửi/i }));
      dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Ẩn điểm ký gửi/i }));
      await waitFor(() => {
        expect(adminApi.hideWarehouse).toHaveBeenCalledTimes(1);
        expect(adminApi.hideWarehouse).toHaveBeenCalledWith('WH-EMPTY');
      });

      // 3) HIDDEN -> opens ConfirmDialog (primary)
      const hiddenCard = screen.getByText('Kho Đang Ẩn').closest('.p-6');
      fireEvent.click(within(hiddenCard).getByRole('button', { name: /Mở hoạt động/i }));
      expect(adminApi.unhideWarehouse).not.toHaveBeenCalled();

      dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận mở hoạt động điểm ký gửi?')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Mở hoạt động/i }));
      await waitFor(() => {
        expect(adminApi.unhideWarehouse).toHaveBeenCalledTimes(1);
        expect(adminApi.unhideWarehouse).toHaveBeenCalledWith('WH-HIDDEN');
      });
    });
  });

  describe('4. Ban proposal dismiss ConfirmDialog & banPreviewLoading guard', () => {
    const orgAccountId = 'org-acc-1';
    const sampleAuditLogs = {
      content: [
        {
          id: 'aud-1',
          actorName: 'Mod Kiểm Duyệt',
          actorRole: 'MODERATOR',
          actionType: 'VIOLATION_RESOLVE_PROPOSE_BAN',
          targetType: 'ORGANIZATION_ACCOUNT',
          targetId: orgAccountId,
          detail: { reason: 'Lặp lại hành vi gian lận', closedReportCount: 4 },
          createdAt: '2026-11-30T03:00:00Z',
        },
      ],
      totalElements: 1,
      totalPages: 1,
    };
    const sampleAccountsResponse = {
      content: [
        {
          accountId: orgAccountId,
          fullName: 'Quỹ Vi Phạm',
          email: 'org@rehome.vn',
          phone: '0909999888',
          role: 'ORGANIZATION',
          status: 'ACTIVE',
          banSuggestionDismissed: false,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      totalElements: 1,
      totalPages: 1,
    };

    beforeEach(() => {
      adminApi.getAuditLogs.mockResolvedValue(sampleAuditLogs);
      adminApi.getBanProposals.mockResolvedValue(sampleAuditLogs);
      adminApi.getAccounts.mockResolvedValue(sampleAccountsResponse);
      adminApi.dismissBanSuggestion.mockResolvedValue({ accountId: orgAccountId, dismissed: true });
      adminApi.getViolationReportDetail.mockResolvedValue(null);
      adminApi.getOrganizationViolationAuditLogs.mockResolvedValue([]);
    });

    it('gates "Bỏ qua đề xuất" behind ConfirmDialog and disables "Xác nhận Khóa" while banPreviewLoading in AdminBanProposalsView', async () => {
      let resolvePreview;
      adminApi.getBanPreview.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePreview = resolve;
          }),
      );

      render(
        <ToastProvider>
          <MemoryRouter>
            <AdminBanProposalsView />
          </MemoryRouter>
        </ToastProvider>,
      );

      expect(await screen.findByText('Quỹ Vi Phạm')).toBeInTheDocument();
      const row = screen.getByText('Quỹ Vi Phạm').closest('tr');
      fireEvent.click(within(row).getByRole('button', { name: /Xem chi tiết/i }));

      // 1) Ban modal disables confirm while banPreviewLoading
      fireEvent.click(await screen.findByRole('button', { name: /Khóa tài khoản ngay/i }));
      const confirmBanBtn = await screen.findByRole('button', { name: /Xác nhận Khóa/i });
      expect(confirmBanBtn).toBeDisabled();

      resolvePreview({ canBan: true, message: '', effects: [] });
      await waitFor(() => {
        expect(confirmBanBtn).not.toBeDisabled();
      });

      // Empty reason also disables confirm
      const reasonInput = screen.getByPlaceholderText('Nhập lý do khóa tài khoản...');
      fireEvent.change(reasonInput, { target: { value: '   ' } });
      expect(confirmBanBtn).toBeDisabled();

      // Close ban modal
      fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));

      // 2) Dismiss proposal opens ConfirmDialog
      fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua đề xuất' }));
      expect(adminApi.dismissBanSuggestion).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận bỏ qua đề xuất khóa?')).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Đề xuất khóa từ nhân viên kiểm duyệt sẽ bị đánh dấu bỏ qua và không thể hoàn tác.',
        ),
      ).toBeInTheDocument();

      // Cancel aborts
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(adminApi.dismissBanSuggestion).not.toHaveBeenCalled();

      // Confirm calls dismissBanSuggestion
      fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua đề xuất' }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Bỏ qua đề xuất' }));
      await waitFor(() => {
        expect(adminApi.dismissBanSuggestion).toHaveBeenCalledTimes(1);
        expect(adminApi.dismissBanSuggestion).toHaveBeenCalledWith(orgAccountId);
      });
    });

    it('gates "Bỏ qua đề xuất" behind ConfirmDialog in AdminAccountsPage banner', async () => {
      render(
        <ToastProvider>
          <MemoryRouter>
            <AdminAccountsPage />
          </MemoryRouter>
        </ToastProvider>,
      );

      expect(await screen.findByText(/Đề xuất khóa tài khoản từ Moderator/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua đề xuất' }));
      expect(adminApi.dismissBanSuggestion).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận bỏ qua đề xuất khóa?')).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Đề xuất khóa từ nhân viên kiểm duyệt sẽ bị đánh dấu bỏ qua và không thể hoàn tác.',
        ),
      ).toBeInTheDocument();

      // Cancel keeps proposal
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(adminApi.dismissBanSuggestion).not.toHaveBeenCalled();

      // Confirm dismisses
      fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua đề xuất' }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Bỏ qua đề xuất' }));
      await waitFor(() => {
        expect(adminApi.dismissBanSuggestion).toHaveBeenCalledTimes(1);
        expect(adminApi.dismissBanSuggestion).toHaveBeenCalledWith(orgAccountId);
      });
    });
  });
});
