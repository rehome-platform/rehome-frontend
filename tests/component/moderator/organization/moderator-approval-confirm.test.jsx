import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import OrgVerificationPage from '../../../../src/features/moderator/pages/OrgVerificationPage.jsx';
import ReturnProcessingPage from '../../../../src/features/moderator/pages/ReturnProcessingPage.jsx';
import ViolationReportsPage from '../../../../src/features/moderator/pages/ViolationReportsPage.jsx';
import { orgVerificationService } from '../../../../src/features/moderator/services/orgVerificationApi.js';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { violationReportService } from '../../../../src/features/moderator/services/violationReportApi.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-01', accountId: 'mod-01', email: 'mod01@rehome.vn', warehouseId: 'wh-main', role: 'MODERATOR' },
    isAuthenticated: true,
  }),
}));

function renderWithProviders(ui, { initialEntries = ['/'] } = {}) {
  return render(
    <ToastProvider>
      <Phase2Provider>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </Phase2Provider>
    </ToastProvider>
  );
}

describe('P0.2a: Moderator approval shortcuts & unsaved Escape guards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  describe('OrgVerificationPage', () => {
    const setupOrgMocks = () => {
      vi.spyOn(orgVerificationService, 'getQueue').mockResolvedValue({
        data: [{ id: 'q-org-1', refId: 'org-1', status: 'PENDING', createdAt: '2026-11-30T01:00:00Z' }],
        total: 1,
      });
      vi.spyOn(orgVerificationService, 'getLegalChanges').mockResolvedValue({ data: [], total: 0 });
      vi.spyOn(orgVerificationService, 'getExistingOrganizations').mockResolvedValue({ data: [], total: 0 });
      vi.spyOn(orgVerificationService, 'getOrgDetail').mockResolvedValue({
        accountId: 'org-1',
        legalName: 'Quỹ Hy Vọng',
        displayName: 'Quỹ Hy Vọng',
        orgType: 'Tổ chức từ thiện',
        taxCode: 'không có',
        verificationStatus: 'PENDING',
        verificationNote: null,
        documents: [],
      });
      const approveSpy = vi.spyOn(orgVerificationService, 'approveOrg').mockResolvedValue({
        verificationStatus: 'APPROVED',
        verificationNote: 'Đã kiểm tra đầy đủ',
      });
      return { approveSpy };
    };

    const openOrgDetailAndCompleteChecklist = async () => {
      const openBtn = await screen.findByRole('button', { name: 'Xác minh' });
      fireEvent.click(openBtn);
      const checkboxes = await screen.findAllByRole('checkbox');
      checkboxes.forEach((cb) => {
        if (!cb.disabled && !cb.checked) fireEvent.click(cb);
      });
    };

    it('pressing A shortcut opens ConfirmDialog instead of approving directly, and confirming calls approveOrg', async () => {
      const { approveSpy } = setupOrgMocks();
      renderWithProviders(<OrgVerificationPage />);
      await openOrgDetailAndCompleteChecklist();

      fireEvent.keyDown(window, { key: 'a' });

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận xác thực tổ chức?')).toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Xác thực ngay' }));

      await waitFor(() => {
        expect(approveSpy).toHaveBeenCalledWith('org-1', '');
      });
    });

    it('clicking "Xác thực tổ chức" opens ConfirmDialog instead of approving in 1 click', async () => {
      const { approveSpy } = setupOrgMocks();
      renderWithProviders(<OrgVerificationPage />);
      await openOrgDetailAndCompleteChecklist();

      fireEvent.click(screen.getByRole('button', { name: /Xác thực tổ chức/i }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận xác thực tổ chức?')).toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();
    });

    it('typing "a" inside auditNote textarea does NOT open confirm dialog or approve', async () => {
      const { approveSpy } = setupOrgMocks();
      renderWithProviders(<OrgVerificationPage />);
      await openOrgDetailAndCompleteChecklist();

      const textarea = screen.getByPlaceholderText(/Ghi chú chi tiết cuộc gọi/i);
      textarea.focus();
      fireEvent.keyDown(textarea, { key: 'a' });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();
    });

    it('Escape when dirty opens leave ConfirmDialog, Escape while ConfirmDialog is open closes ONLY the dialog, and confirming leaves detail', async () => {
      setupOrgMocks();
      renderWithProviders(<OrgVerificationPage />);

      const openBtn = await screen.findByRole('button', { name: 'Xác minh' });
      fireEvent.click(openBtn);

      const textarea = await screen.findByPlaceholderText(/Ghi chú chi tiết cuộc gọi/i);
      fireEvent.change(textarea, { target: { value: 'Đang gọi xác minh' } });

      // First Escape on dirty detail -> opens leave confirm dialog, stays in detail
      fireEvent.keyDown(window, { key: 'Escape' });
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Thoát khỏi hồ sơ đang kiểm tra?')).toBeInTheDocument();
      expect(screen.getByText('Quy trình kiểm chứng')).toBeInTheDocument();

      // Escape while ConfirmDialog is open -> closes ONLY dialog, stays in detail
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByText('Quy trình kiểm chứng')).toBeInTheDocument();

      // Escape again -> reopens confirm dialog -> click "Thoát" -> returns to list
      fireEvent.keyDown(window, { key: 'Escape' });
      const confirmDialog = await screen.findByRole('dialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Thoát' }));

      await waitFor(() => {
        expect(screen.getByText('Hồ sơ tổ chức chờ xác minh')).toBeInTheDocument();
      });
    });

    it('Escape when detail is clean returns to list immediately without opening ConfirmDialog', async () => {
      setupOrgMocks();
      renderWithProviders(<OrgVerificationPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'Xác minh' }));
      expect(await screen.findByText('Quy trình kiểm chứng')).toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.getByText('Hồ sơ tổ chức chờ xác minh')).toBeInTheDocument();
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  describe('ReturnProcessingPage & ReturnSections', () => {
    const pendingReturn = {
      id: 'ret-1',
      code: 'YC-001',
      orderId: 'ord-1',
      orderNo: 'DH-001',
      status: 'PENDING_APPROVAL',
      rawStatus: 'PENDING',
      reason: 'Sản phẩm bị rách',
      buyerName: 'Nguyễn Văn A',
      sku: 'SKU-001',
      itemName: 'Áo sơ mi',
      amount: 250000,
      queueItemId: 'q-ret-1',
      claimedBy: 'mod-01',
    };

    const inspectReturn = {
      id: 'ret-2',
      code: 'YC-002',
      orderId: 'ord-2',
      orderNo: 'DH-002',
      status: 'RECEIVED_INSPECT',
      rawStatus: 'INSPECTING',
      reason: 'Không đúng mô tả',
      buyerName: 'Trần Thị B',
      sku: 'SKU-002',
      itemName: 'Đầm midi',
      amount: 400000,
      refundAmount: 400000,
      queueItemId: 'q-ret-2',
      claimedBy: 'mod-01',
    };

    const setupReturnMocks = (items = [pendingReturn, inspectReturn]) => {
      vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: items });
      vi.spyOn(returnService, 'list').mockResolvedValue({ data: items });
      vi.spyOn(returnService, 'detail').mockImplementation(async (id) =>
        items.find((r) => String(r.id) === String(id)) || items[0]
      );
      const approveSpy = vi.spyOn(returnService, 'approveReturnAndCreateWaybill').mockResolvedValue({
        id: 'ret-1',
        status: 'APPROVED',
        ghnReturnTrackingCode: 'GHN-123',
      });
      const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });
      const inspectSpy = vi.spyOn(returnService, 'inspect').mockResolvedValue({ ok: true });
      const resolveValidSpy = vi.spyOn(returnService, 'resolveValid').mockResolvedValue({
        id: 'ret-2',
        status: 'VALID',
        refundAmount: 400000,
      });
      const resolveInvalidSpy = vi.spyOn(returnService, 'resolveInvalid').mockResolvedValue({
        id: 'ret-2',
        status: 'INVALID',
      });
      vi.spyOn(inventoryService, 'upload').mockResolvedValue({
        url: 'https://photos.test/evidence.jpg',
      });
      return { approveSpy, releaseSpy, inspectSpy, resolveValidSpy, resolveInvalidSpy };
    };

    const renderReturns = () =>
      renderWithProviders(
        <Routes>
          <Route path="/moderator/returns" element={<ReturnProcessingPage />} />
        </Routes>,
        { initialEntries: ['/moderator/returns'] }
      );

    it('pressing A shortcut and clicking approve button both require ConfirmDialog, and Escape closes only dialog', async () => {
      const { approveSpy } = setupReturnMocks();
      renderReturns();

      fireEvent.click(await screen.findByRole('button', { name: /Duyệt yêu cầu/i }));
      const approveBtn = await screen.findByRole('button', { name: /Duyệt & tạo vận đơn trả/i });

      // Shortcut hint (A) is shown on tooltip or button
      expect(screen.getByText('A')).toBeInTheDocument();

      // 1. Pressing A opens ConfirmDialog instead of calling API directly
      fireEvent.keyDown(window, { key: 'a' });
      let dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận duyệt & tạo vận đơn GHN?')).toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();

      // Pressing Escape while ConfirmDialog is open closes ONLY the dialog, staying in REVIEW
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByText('Người mua nói gì')).toBeInTheDocument();

      // 2. Clicking button opens ConfirmDialog instead of calling API directly
      fireEvent.click(approveBtn);
      dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận duyệt & tạo vận đơn GHN?')).toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();

      // Confirm inside dialog -> calls approveReturnAndCreateWaybill
      fireEvent.click(within(dialog).getByRole('button', { name: 'Duyệt & tạo vận đơn' }));
      await waitFor(() => {
        expect(approveSpy).toHaveBeenCalledWith('ret-1');
      });
    });

    it('clicking "Nhả việc" opens ConfirmDialog before calling release', async () => {
      const { releaseSpy } = setupReturnMocks();
      renderReturns();

      fireEvent.click(await screen.findByRole('button', { name: /Duyệt yêu cầu/i }));
      const releaseBtn = await screen.findByRole('button', { name: 'Nhả việc' });

      fireEvent.click(releaseBtn);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận nhả yêu cầu trả hàng?')).toBeInTheDocument();
      expect(releaseSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Nhả việc' }));
      await waitFor(() => {
        expect(releaseSpy).toHaveBeenCalledWith('q-ret-1');
      });
    });

    it('clicking "Lưu kết luận" in ReturnInspectionVerdict requires ConfirmDialog for VALID and INVALID verdicts and Escape closes only dialog', async () => {
      const { inspectSpy, resolveValidSpy } = setupReturnMocks();
      renderReturns();

      fireEvent.click(await screen.findByText(/Hàng đã về, chờ kiểm ·/i));
      fireEvent.click(await screen.findByRole('button', { name: /Kiểm tra hàng/i }));

      const fileInput = await screen.findByLabelText(/Tải ảnh bằng chứng kiểm hàng/i);
      fireEvent.change(fileInput, {
        target: {
          files: [
            new File(['a'], 'ev1.jpg', { type: 'image/jpeg' }),
            new File(['b'], 'ev2.jpg', { type: 'image/jpeg' }),
          ],
        },
      });
      await screen.findByText(/2 \/ 5 ảnh đã tải lên/i);

      // Select INVALID first to verify danger description
      fireEvent.click(screen.getByLabelText(/Không hợp lệ/i));
      fireEvent.change(screen.getByPlaceholderText(/Rách tem mác/i), {
        target: { value: 'Rách tem mác và có vết xước mới' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lưu kết luận' }));

      let dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận lưu kết luận kiểm tra?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Xác nhận khiếu nại không hợp lệ và khóa kết quả kiểm tra.')
      ).toBeInTheDocument();
      expect(inspectSpy).not.toHaveBeenCalled();

      // Escape closes only the verdict confirm dialog and stays on INSPECT view
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByText(/kiểm tra hàng về điểm ký gửi/i)).toBeInTheDocument();

      // Switch to VALID and click "Lưu kết luận"
      fireEvent.click(screen.getByLabelText(/Hợp lệ — hoàn tiền cho người mua/i));
      fireEvent.click(screen.getByRole('button', { name: 'Lưu kết luận' }));

      dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận lưu kết luận kiểm tra?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Xác nhận hàng trả hợp lệ và hoàn tiền về ví người mua.')
      ).toBeInTheDocument();
      expect(inspectSpy).not.toHaveBeenCalled();
      expect(resolveValidSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu kết luận' }));
      await waitFor(() => {
        expect(inspectSpy).toHaveBeenCalledTimes(1);
        expect(resolveValidSpy).toHaveBeenCalledWith('ret-2');
      });
    });
  });

  describe('ViolationReportsPage', () => {
    const orgReportRow = {
      id: 'REP-ORG-1',
      targetType: 'ORGANIZATION_ACCOUNT',
      targetId: 'ORG-1',
      reportCount: 2,
      latestReportedAt: '2026-11-01T10:00:00Z',
    };

    const orgReportDetail = {
      id: 'REP-ORG-1',
      targetType: 'ORGANIZATION_ACCOUNT',
      targetId: 'ORG-1',
      status: 'PENDING',
      reason: 'Thông tin gây hiểu nhầm',
      createdAt: '2026-11-01T08:00:00Z',
      targetSnapshot: {
        targetType: 'ORGANIZATION_ACCOUNT',
        organizationId: 'ORG-1',
        organizationDisplayName: 'Quỹ Ánh Sáng',
        organizationLegalName: 'Quỹ Từ Thiện Ánh Sáng',
        organizationVerificationStatus: 'VERIFIED',
      },
      otherReports: [],
      organizationViolationHistory: {
        organizationId: 'ORG-1',
        totalViolationCount: 0,
        actions: [],
      },
    };

    const setupViolationMocks = () => {
      vi.spyOn(violationReportService, 'list').mockResolvedValue({
        data: [orgReportRow],
        total: 1,
      });
      vi.spyOn(violationReportService, 'getDetail').mockResolvedValue(orgReportDetail);
      const resolveSpy = vi.spyOn(violationReportService, 'resolveViolation').mockResolvedValue({
        ok: true,
      });
      return { resolveSpy };
    };

    it('WARN_ORG requires confirmation modal instead of firing in 1 click', async () => {
      const { resolveSpy } = setupViolationMocks();
      renderWithProviders(<ViolationReportsPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
      await screen.findByText(/Chi tiết báo cáo & quyết định/i);

      fireEvent.click(screen.getByRole('radio', { name: /Cảnh cáo tổ chức/i }));
      fireEvent.change(screen.getByLabelText(/Lý do xử lý/i), {
        target: { value: 'Thiếu chứng từ minh bạch' },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Cảnh cáo tổ chức' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận thực thi biện pháp xử lý')).toBeInTheDocument();
      expect(resolveSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cảnh cáo tổ chức' }));
      await waitFor(() => {
        expect(resolveSpy).toHaveBeenCalledWith('REP-ORG-1', 'WARN_ORG', 'Thiếu chứng từ minh bạch');
      });
    });

    it('Escape when dirty opens leave ConfirmDialog, Escape while dialog is open closes only dialog, and confirming returns to queue', async () => {
      setupViolationMocks();
      renderWithProviders(<ViolationReportsPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
      await screen.findByText(/Chi tiết báo cáo & quyết định/i);

      fireEvent.change(screen.getByLabelText(/Lý do xử lý/i), {
        target: { value: 'Ghi chú chưa lưu' },
      });

      fireEvent.keyDown(window, { key: 'Escape' });
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Thoát khỏi báo cáo đang xử lý?')).toBeInTheDocument();
      expect(screen.getByText(/Chi tiết báo cáo & quyết định/i)).toBeInTheDocument();

      // Escape while dialog open closes ONLY dialog
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByText(/Chi tiết báo cáo & quyết định/i)).toBeInTheDocument();

      // Escape again and confirm "Thoát"
      fireEvent.keyDown(window, { key: 'Escape' });
      const confirmDialog = await screen.findByRole('dialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Thoát' }));

      await waitFor(() => {
        expect(screen.getByText('Báo cáo vi phạm nội dung')).toBeInTheDocument();
      });
    });

    it('Escape when clean immediately returns to queue without ConfirmDialog', async () => {
      setupViolationMocks();
      renderWithProviders(<ViolationReportsPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
      await screen.findByText(/Chi tiết báo cáo & quyết định/i);

      fireEvent.keyDown(window, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.getByText('Báo cáo vi phạm nội dung')).toBeInTheDocument();
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
