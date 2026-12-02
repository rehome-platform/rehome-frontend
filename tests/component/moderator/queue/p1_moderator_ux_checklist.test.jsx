import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ModeratorLayout from '../../../../src/layouts/ModeratorLayout.jsx';
import WarehouseHomePage from '../../../../src/features/moderator/pages/WarehouseHomePage.jsx';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import {
  counterService,
  endTermService,
  inventoryService,
  queueService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import { memberCodeLookupVariants } from '../../../../src/features/moderator/services/counterApi.js';
import {
  cleanQueueText,
  resolveQueueTargetLines,
  resolveQueueTodoInstruction,
} from '../../../../src/features/moderator/models/queueModel.js';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';

vi.mock('../../../../src/components/notification/index.js', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

const modUser = {
  id: 'mod-a',
  accountId: 'mod-a',
  fullName: 'Phạm Thị Thu Hà',
  email: 'ha@rehome.vn',
  role: 'MODERATOR',
  warehouseId: 'wh-1',
  warehouseName: 'Điểm ký gửi TP.HCM',
};

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc">{loc.pathname}{loc.search}</output>;
}

function renderWithApp(ui, initialEntry = '/moderator') {
  return render(
    <AuthContext.Provider
      value={{
        user: modUser,
        isAuthenticated: true,
        loading: false,
        logout: vi.fn(),
        hasRole: () => true,
      }}
    >
      <ToastProvider>
        <Phase2Provider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <LocationProbe />
            <Routes>
              <Route path="/moderator" element={ui} />
              <Route path="/moderator/counter" element={ui} />
              <Route path="/moderator/queue" element={ui} />
              <Route path="/moderator/end-of-term" element={ui} />
              <Route path="/moderator/consignments/:id" element={<div>Màn chi tiết ký gửi</div>} />
              <Route path="/moderator/packing" element={<div>Màn đóng gói</div>} />
              <Route path="/moderator/returns" element={<div>Màn trả hàng</div>} />
              <Route path="/moderator/donations" element={<div>Màn quyên góp</div>} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('P1 Moderator UX Checklist (U1-U10, U16)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('U1: renders "Hàng cuối kỳ" under "Quản lý sản phẩm" with pending count badge and hides badge when 0', async () => {
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValueOnce([
      { decisionId: 'dec-1', productId: 'SKU-1' },
      { decisionId: 'dec-2', productId: 'SKU-2' },
    ]);

    const { unmount } = renderWithApp(
      <ModeratorLayout>
        <div>Body</div>
      </ModeratorLayout>,
      '/moderator/end-of-term',
    );

    const endTermLink = screen.getByRole('link', { name: /Hàng cuối kỳ/i });
    expect(endTermLink).toHaveAttribute('href', '/moderator/end-of-term');
    expect(endTermLink).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('sidebar-badge-/moderator/end-of-term')).toHaveTextContent('2');
    unmount();

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValueOnce([]);
    renderWithApp(
      <ModeratorLayout>
        <div>Body</div>
      </ModeratorLayout>,
      '/moderator',
    );
    await waitFor(() => {
      expect(endTermService.pendingPricing).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId('sidebar-badge-/moderator/end-of-term')).not.toBeInTheDocument();
  });

  it('U2 & U3: Home sorts "Việc cần làm sớm nhất" oldest-first and shows clickable "Ký gửi lại chờ xử lý" card', async () => {
    const now = new Date('2026-12-02T10:00:00Z').getTime();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    vi.spyOn(inventoryService, 'list').mockResolvedValue({ items: [], totalElements: 5 });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      { decisionId: 'dec-1', productId: 'SKU-1' },
      { decisionId: 'dec-2', productId: 'SKU-2' },
      { decisionId: 'dec-3', productId: 'SKU-3' },
    ]);
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'q-new',
        refId: 'f-new',
        type: 'FORM_REVIEW',
        targetName: 'Món mới gửi',
        subjectSubtitle: 'Trần Mới',
        claimedBy: null,
        createdAt: new Date(now - 2 * 3600 * 1000).toISOString(),
      },
      {
        queueId: 'q-oldest',
        refId: 'f-old',
        type: 'FORM_REVIEW',
        targetName: 'Món chờ lâu nhất',
        subjectSubtitle: 'Nguyễn Lâu',
        claimedBy: null,
        createdAt: new Date(now - 55 * 3600 * 1000).toISOString(),
      },
    ]);

    renderWithApp(<WarehouseHomePage />, '/moderator');

    expect(await screen.findByText('Món chờ lâu nhất')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Món chờ lâu nhất');
    expect(rows[1]).toHaveTextContent('Món mới gửi');

    const reconsignCard = screen.getByText('Ký gửi lại chờ xử lý').closest('a');
    expect(reconsignCard).toHaveAttribute('href', '/moderator/end-of-term');
    expect(within(reconsignCard).getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/Quá hạn 48h/i).closest('a')).toHaveAttribute('href', '/moderator/queue?overdue=1');
  });

  it('U7, U8, U9, U10: Counter has 3-step bar, collapses lookup with "Đổi khách", splits "Cần làm ngay" vs collapsed "Món khác của khách", moves donation CTA next to member name, removes end-of-term card', async () => {
    expect(memberCodeLookupVariants('MB000001')).toEqual(['MB000001', 'MB-000001']);
    expect(memberCodeLookupVariants('mb-000001')).toEqual(['mb-000001', 'MB-000001', 'MB000001']);

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(counterService, 'lookup').mockResolvedValue([
      {
        memberId: 'mem-1',
        memberCode: 'MB000001',
        fullName: 'Nguyễn Minh Quân',
        phone: '0901234567',
      },
    ]);
    vi.spyOn(counterService, 'confirm').mockResolvedValue({
      memberId: 'mem-1',
      accountId: 'mem-1',
      identityToken: 'tok-1',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [
        { id: 'f-pending', productName: 'Áo chờ duyệt', desiredPrice: 100000, status: 'PENDING', resumeStep: 'REVIEW_FORM' },
        { id: 'f-inspect', productName: 'Váy cần kiểm định', desiredPrice: 200000, status: 'APPROVED', resumeStep: 'START_INSPECTION' },
        { id: 'f-stockin', productName: 'Áo chờ nhập điểm ký gửi', desiredPrice: 300000, status: 'WAITING_STOCK_IN', resumeStep: 'STOCK_IN' },
        { id: 'f-onsale', productName: 'Quần đang bán', currentPrice: 250000, productSku: 'HCM-QJ-001', productStatus: 'ON_SALE', resumeStep: 'COMPLETED' },
        { id: 'f-sold', productName: 'Túi đã bán', currentPrice: 400000, productSku: 'HCM-TX-002', productStatus: 'SOLD', resumeStep: 'COMPLETED' },
      ],
      pendingWithdrawals: [
        { id: 'wd-1', productId: 'HCM-WD-001', productName: 'Áo khoác rút hàng', feeCharged: 0 },
      ],
      pendingEndOfTerm: [],
    });

    renderWithApp(<CounterPage />, '/moderator/counter');

    // U7: placeholder + step 1 active
    const input = screen.getByPlaceholderText('VD: MB000001 hoặc 0901234567');
    expect(screen.getByText('Tra cứu khách').closest('li')).toHaveAttribute('aria-current', 'step');

    fireEvent.change(input, { target: { value: 'MB-000001' } });
    fireEvent.click(screen.getByRole('button', { name: /^Tra cứu$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Chọn Member MB000001/i }));

    // U8: sau khi chọn khách -> thu gọn ô tra cứu, có nút "Đổi khách"
    expect(screen.queryByPlaceholderText('VD: MB000001 hoặc 0901234567')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Đổi khách' }).length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('Cần làm ngay')).toBeInTheDocument();
    expect(screen.getByText('Xử lý tại quầy').closest('li')).toHaveAttribute('aria-current', 'step');

    // U10: bỏ thẻ "Danh sách hàng cuối kỳ", đưa nút "Ghi nhận quyên góp" cạnh tên khách
    expect(screen.queryByText('Danh sách hàng cuối kỳ điểm ký gửi')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ghi nhận quyên góp' })).toBeInTheDocument();

    // U9: Phần 1 "Cần làm ngay" chỉ gồm việc có nút, theo thứ tự bàn giao -> nhập điểm ký gửi -> kiểm định -> chờ duyệt
    expect(screen.getByText('Cần làm ngay')).toBeInTheDocument();
    expect(screen.getByText('4 việc đang chờ')).toBeInTheDocument();
    expect(screen.getByText('1. Khách đến nhận lại hàng rút giữa kỳ')).toBeInTheDocument();
    expect(screen.getByText('2. Tiếp nhận hàng ký gửi & Kiểm định')).toBeInTheDocument();

    const formSectionHeading = screen.getByText('2. Tiếp nhận hàng ký gửi & Kiểm định').closest('div').parentElement;
    const textOrder = formSectionHeading.textContent;
    expect(textOrder.indexOf('Áo chờ nhập điểm ký gửi')).toBeLessThan(textOrder.indexOf('Váy cần kiểm định'));
    expect(textOrder.indexOf('Váy cần kiểm định')).toBeLessThan(textOrder.indexOf('Áo chờ duyệt'));

    // U9: Phần 2 "Món khác của khách" thu gọn sẵn, mở ra thấy 1 dòng/món + filter riêng
    expect(screen.queryByText('Quần đang bán')).not.toBeInTheDocument();
    const toggleOther = screen.getByRole('button', { name: /Món khác của khách/i });
    expect(toggleOther).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggleOther);
    expect(toggleOther).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Quần đang bán')).toBeInTheDocument();
    expect(screen.getByText('Túi đã bán')).toBeInTheDocument();

    const otherGroup = screen.getByRole('group', { name: 'Lọc món khác của khách' });
    fireEvent.click(within(otherGroup).getByRole('button', { name: /Đã bán \(1\)/i }));
    expect(screen.queryByText('Quần đang bán')).not.toBeInTheDocument();
    expect(screen.getByText('Túi đã bán')).toBeInTheDocument();
  });

  it('U4, U5, U6, U16: Queue groups 13 filters into 4 groups with counts, renders 2-line target without "—", claims & opens directly, and popup shows CẦN LÀM + holder buttons without UUID/empty/Không xác định', async () => {
    expect(cleanQueueText('550e8400-e29b-41d4-a716-446655440000')).toBe('');
    expect(cleanQueueText('Không xác định')).toBe('');
    expect(cleanQueueText('—')).toBe('');
    expect(resolveQueueTargetLines({ targetName: 'Áo quyên góp', subjectSubtitle: '', campaignTitle: 'Áo ấm vùng cao' }))
      .toEqual({ primary: 'Áo quyên góp', secondary: 'Áo ấm vùng cao' });
    expect(resolveQueueTodoInstruction({ type: 'FORM_REVIEW' })).toContain('duyệt hoặc từ chối');

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: '550e8400-e29b-41d4-a716-446655440001',
        refId: '550e8400-e29b-41d4-a716-446655440002',
        formId: '550e8400-e29b-41d4-a716-446655440002',
        type: 'DONATION_PICKUP',
        targetName: 'Áo khoác ấm',
        subjectSubtitle: '',
        campaignTitle: 'Mùa đông yêu thương',
        status: 'UNKNOWN_XYZ',
        claimedBy: null,
        createdAt: '2026-12-01T08:00:00Z',
      },
      {
        queueId: 'q-other-1',
        refId: 'ret-99',
        type: 'RETURN',
        targetName: 'Đơn OD-999',
        subjectSubtitle: 'Lê Minh',
        claimedBy: '550e8400-e29b-41d4-a716-446655440099',
        createdAt: '2026-12-01T09:00:00Z',
      },
      {
        queueId: 'q-form-1',
        refId: 'form-101',
        formId: 'form-101',
        type: 'FORM_REVIEW',
        targetName: 'Đầm linen',
        subjectSubtitle: 'Trần Lan',
        claimedBy: null,
        createdAt: '2026-12-01T10:00:00Z',
      },
    ]);
    const claimSpy = vi.spyOn(queueService, 'claim').mockResolvedValue({ ok: true });

    renderWithApp(<ConsignmentQueuePage />, '/moderator/queue');

    // U4: 5 tabs (Tất cả + 4 nhóm) kèm số việc
    const tablist = await screen.findByRole('tablist', { name: 'Nhóm công việc' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    expect(within(tablist).getByRole('tab', { name: /Tất cả\s*3/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Ký gửi\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Đơn hàng & Trả hàng\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Quyên góp\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Cộng đồng & Tổ chức\s*0/i })).toBeInTheDocument();

    // U5: Dòng 1 targetName, dòng 2 trống dùng campaignTitle, không có "—"
    const donationRow = screen.getByText('Áo khoác ấm').closest('tr');
    expect(within(donationRow).getByText('Mùa đông yêu thương')).toBeInTheDocument();
    expect(within(donationRow).queryByText('—')).not.toBeInTheDocument();

    // U16: Popup ẩn UUID, ẩn "Không xác định", có dòng "CẦN LÀM", có nút "Nhận & xử lý" khi chưa ai nhận
    fireEvent.click(within(donationRow).getByRole('button', { name: 'Xem chi tiết' }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('CẦN LÀM')).toBeInTheDocument();
    expect(within(dialog).queryByText(/550e8400-e29b-41d4-a716/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Không xác định/i)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Nhận & xử lý' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Đóng' })[0]);

    // U16: Popup việc do người khác giữ -> ẩn UUID claimedBy, không có nút "Nhận & xử lý"
    const otherRow = screen.getByText('Đơn OD-999').closest('tr');
    fireEvent.click(within(otherRow).getByRole('button', { name: 'Xem chi tiết' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Việc này đang do người khác phụ trách/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/550e8400-e29b-41d4-a716/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Nhận & xử lý' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Đóng' })[0]);

    // U6: Bấm "Nhận & xử lý" -> claim & mở thẳng màn xử lý
    const formRow = screen.getByText('Đầm linen').closest('tr');
    fireEvent.click(within(formRow).getByRole('button', { name: 'Nhận & xử lý' }));
    await waitFor(() => {
      expect(claimSpy).toHaveBeenCalledWith('q-form-1', expect.anything());
    });
    expect(await screen.findByText('Màn chi tiết ký gửi')).toBeInTheDocument();
    expect(screen.getByTestId('loc')).toHaveTextContent('/moderator/consignments/form-101');
  });
});
