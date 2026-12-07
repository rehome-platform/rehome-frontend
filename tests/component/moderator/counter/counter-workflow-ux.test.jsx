import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import {
  consignmentService,
  counterService,
  endTermService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import { memberCodeLookupVariants } from '../../../../src/features/moderator/services/counterApi.js';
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

function renderWithApp(ui, initialEntry = '/moderator/counter') {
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
            <Routes>
              <Route path="/moderator/counter" element={ui} />
              <Route path="/moderator/consignments/:id" element={<div>Màn chi tiết ký gửi</div>} />
              <Route path="/moderator/donations" element={<div>Màn quyên góp</div>} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('Counter Workflow UX (U7, U8, U9, U10)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
        { id: 'f-pending', formNo: 'KG-000101', productName: 'Áo chờ duyệt', desiredPrice: 100000, status: 'PENDING', resumeStep: 'REVIEW_FORM', thumbnailUrl: 'https://cdn.rehome.test/pending.jpg' },
        { id: 'f-inspect', formNo: 'KG-000102', productName: 'Váy cần kiểm định', desiredPrice: 200000, status: 'APPROVED', resumeStep: 'START_INSPECTION', thumbnailUrl: 'https://cdn.rehome.test/inspect.jpg' },
        { id: 'f-stockin', formNo: 'KG-000103', productName: 'Áo chờ nhận hàng vào điểm ký gửi', desiredPrice: 300000, status: 'WAITING_STOCK_IN', resumeStep: 'STOCK_IN' },
        { id: 'f-onsale', formNo: 'KG-000104', productName: 'Quần đang bán', currentPrice: 250000, productSku: 'HCM-QJ-001', productStatus: 'ON_SALE', resumeStep: 'COMPLETED' },
        { id: 'f-sold', formNo: 'KG-000105', productName: 'Túi đã bán', currentPrice: 400000, productSku: 'HCM-TX-002', productStatus: 'SOLD', resumeStep: 'COMPLETED' },
      ],
      pendingWithdrawals: [
        {
          id: 'wd-1',
          productId: 'HCM-WD-001',
          productName: 'Áo khoác rút hàng',
          feeCharged: 0,
          thumbnailUrl: 'https://cdn.rehome.test/wd-1.jpg',
          pickupDeadline: new Date(Date.now() + (36 * 60 + 10) * 60 * 1000).toISOString(),
        },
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

    // U9: Phần 1 "Cần làm ngay" chỉ gồm việc có nút, theo thứ tự bàn giao -> nhận hàng vào điểm ký gửi -> kiểm định -> chờ duyệt
    expect(screen.getByText('Cần làm ngay')).toBeInTheDocument();
    expect(screen.getByText('4 việc đang chờ')).toBeInTheDocument();
    expect(screen.getByText('1. Khách đến nhận lại hàng rút giữa kỳ')).toBeInTheDocument();
    expect(screen.getByText('2. Ký gửi của khách')).toBeInTheDocument();

    const filterGroup = screen.getByRole('group', { name: 'Lọc việc cần làm ngay tại quầy' });
    expect(within(filterGroup).getByRole('button', { name: 'Nhận hàng vào điểm ký gửi' })).toBeInTheDocument();
    expect(within(filterGroup).queryByRole('button', { name: 'Nhập điểm ký gửi' })).not.toBeInTheDocument();

    // Banner vàng cam báo việc cần xử lý tại điểm ký gửi + chấm đỏ ở các tab có việc
    const actionableBanner = screen.getByTestId('counter-actionable-banner');
    expect(actionableBanner).toHaveTextContent('Có 4 việc cần xử lý tại điểm ký gửi');
    expect(actionableBanner.className).toContain('bg-[#FFFAEB]');
    expect(actionableBanner.className).toContain('border-[#F79009]');
    expect(screen.getByTestId('counter-filter-dot-ALL')).toBeInTheDocument();
    expect(screen.getByTestId('counter-filter-dot-HANDOVER')).toBeInTheDocument();
    expect(screen.getByTestId('counter-filter-dot-STOCK_IN')).toBeInTheDocument();
    expect(screen.getByTestId('counter-filter-dot-INSPECTING')).toBeInTheDocument();
    expect(screen.getByTestId('counter-filter-dot-PENDING')).toBeInTheDocument();

    const formSectionHeading = screen.getByText('2. Ký gửi của khách').closest('div').parentElement;
    const textOrder = formSectionHeading.textContent;
    expect(textOrder.indexOf('Áo chờ nhận hàng vào điểm ký gửi')).toBeLessThan(textOrder.indexOf('Váy cần kiểm định'));
    expect(textOrder.indexOf('Váy cần kiểm định')).toBeLessThan(textOrder.indexOf('Áo chờ duyệt'));

    // Thẻ hiển thị mã form (KG-000xxx), ảnh nhỏ bên trái, bỏ tiêu đề lặp trạng thái và dùng viền mảnh mặc định
    expect(within(formSectionHeading).getByText('KG-000101')).toBeInTheDocument();
    expect(within(formSectionHeading).getByText('KG-000102')).toBeInTheDocument();
    expect(within(formSectionHeading).getByText('KG-000103')).toBeInTheDocument();
    expect(within(formSectionHeading).getByAltText('Váy cần kiểm định')).toHaveAttribute('src', 'https://cdn.rehome.test/inspect.jpg');
    expect(screen.getByAltText('Áo khoác rút hàng')).toHaveAttribute('src', 'https://cdn.rehome.test/wd-1.jpg');
    expect(screen.queryByText('Đã duyệt online — Tiếp nhận & Kiểm định')).not.toBeInTheDocument();
    expect(screen.queryByText('Form ký gửi chờ duyệt')).not.toBeInTheDocument();
    const normalCards = formSectionHeading.querySelectorAll('[data-deadline-urgency="normal"]');
    expect(normalCards).toHaveLength(3);
    normalCards.forEach((card) => {
      expect(card.className).toContain('border-[#DDE5D9]');
      expect(card.className).not.toContain('border-2');
      expect(card.className).not.toContain('border-[#2b2b2b]');
    });

    // Hạn lấy bỏ giây (HH:mm dd/MM/yyyy)
    const deadlineEl = screen.getByText(/Hạn lấy:/);
    expect(deadlineEl.textContent).toMatch(/Hạn lấy:\s*\d{2}:\d{2}\s+\d{2}\/\d{2}\/\d{4}\s*\(còn 1 ngày 12 giờ\)/);
    expect(deadlineEl.textContent).not.toMatch(/\d{2}:\d{2}:\d{2}/);

    // Lọc theo "Nhận hàng vào điểm ký gửi" chỉ giữ lại món chờ nhận vào điểm ký gửi
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Nhận hàng vào điểm ký gửi' }));
    expect(screen.getByText('Áo chờ nhận hàng vào điểm ký gửi')).toBeInTheDocument();
    expect(screen.queryByText('Váy cần kiểm định')).not.toBeInTheDocument();
    expect(screen.queryByText('Áo chờ duyệt')).not.toBeInTheDocument();
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Tất cả' }));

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

  it('highlights card border only when deadline is urgent (<=24h) or overdue, keeping thin neutral border otherwise', async () => {
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(counterService, 'lookup').mockResolvedValue([
      {
        memberId: 'mem-2',
        memberCode: 'MB000002',
        fullName: 'Trần Minh Anh',
        phone: '0909888777',
      },
    ]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [],
      pendingWithdrawals: [
        {
          id: 'wd-normal',
          productId: 'HCM-WD-010',
          productName: 'Áo sơ mi hạn còn xa',
          feeCharged: 0,
          pickupDeadline: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        },
        {
          id: 'wd-urgent',
          productId: 'HCM-WD-011',
          productName: 'Váy hạn gấp 6 giờ',
          feeCharged: 0,
          pickupDeadline: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
        },
        {
          id: 'wd-overdue',
          productId: 'HCM-WD-012',
          productName: 'Quần đã quá hạn',
          feeCharged: 0,
          pickupDeadline: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        },
      ],
      pendingEndOfTerm: [],
    });

    renderWithApp(<CounterPage />, '/moderator/counter?memberCode=MB000002');
    expect(await screen.findByText('Áo sơ mi hạn còn xa')).toBeInTheDocument();

    const normalCard = screen.getByText('Áo sơ mi hạn còn xa').closest('[data-deadline-urgency]');
    const urgentCard = screen.getByText('Váy hạn gấp 6 giờ').closest('[data-deadline-urgency]');
    const overdueCard = screen.getByText('Quần đã quá hạn').closest('[data-deadline-urgency]');

    expect(normalCard).toHaveAttribute('data-deadline-urgency', 'normal');
    expect(normalCard.className).toContain('border-[#DDE5D9]');
    expect(normalCard.className).not.toContain('border-2');

    expect(urgentCard).toHaveAttribute('data-deadline-urgency', 'urgent');
    expect(urgentCard.className).toContain('border-[#F79009]');

    expect(overdueCard).toHaveAttribute('data-deadline-urgency', 'overdue');
    expect(overdueCard.className).toContain('border-[#F04438]');
  });

  it('portals CounterHandoverDialog to document.body with full-screen overlay, nowrap SKU badge, and balanced action buttons', async () => {
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(counterService, 'lookup').mockResolvedValue([
      { memberId: 'mem-3', memberCode: 'MB000003', fullName: 'Lê Thị Hoa', phone: '0912345678' },
    ]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [],
      pendingWithdrawals: [
        { id: 'wd-9207', productId: 'HCM-AL-009207', productName: 'Áo len cổ lọ', feeCharged: 0 },
      ],
      pendingEndOfTerm: [],
    });

    renderWithApp(<CounterPage />, '/moderator/counter?memberCode=MB000003');
    fireEvent.click(await screen.findByRole('button', { name: 'Bàn giao cho khách' }));

    const dialog = await screen.findByRole('dialog');
    const overlay = dialog.parentElement;
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay.className).toContain('fixed');
    expect(overlay.className).toContain('inset-0');
    expect(overlay.className).toContain('!m-0');

    const skuBadge = within(dialog).getByText('HCM-AL-009207');
    expect(skuBadge.className).toContain('whitespace-nowrap');

    const cancelBtn = within(dialog).getByRole('button', { name: 'Hủy bỏ' });
    const confirmBtn = within(dialog).getByRole('button', { name: 'Xác nhận bàn giao' });
    expect(cancelBtn.className).toContain('whitespace-nowrap');
    expect(confirmBtn.className).toContain('whitespace-nowrap');
    expect(cancelBtn.parentElement).toBe(confirmBtn.parentElement);
  });

  it('fetches consignment form detail when opening counter detail modal and shows formNo, photos, declared fields, primary CTA, and timestamps without seconds', async () => {
    const formUuid = '69a3b6cb-2c5a-42c6-8b7b-94c0fc786d10';
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(counterService, 'lookup').mockResolvedValue([
      {
        memberId: 'mem-3',
        memberCode: 'MB000003',
        fullName: 'Lê Hoàng Nam',
        phone: '0912345678',
      },
    ]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [
        {
          id: formUuid,
          productName: 'Áo kiểu Adidas',
          desiredPrice: 300000,
          status: 'APPROVED',
          resumeStep: 'START_INSPECTION',
          createdAt: new Date(2026, 11, 2, 13, 12, 40).toISOString(),
        },
      ],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
    });
    const readSpy = vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000128',
      productName: 'Áo kiểu Adidas',
      desiredPrice: 300000,
      status: 'APPROVED',
      categoryName: 'Áo kiểu nữ',
      brandName: 'Adidas',
      size: 'M',
      condition: 'LIKE_NEW',
      description: 'Mặc đúng 1 lần, không lỗi chỉ.',
      bringInDeadline: '2026-12-05',
      createdAt: new Date(2026, 11, 2, 13, 12, 40).toISOString(),
      approvedAt: new Date(2026, 11, 2, 14, 5, 19).toISOString(),
      photos: [
        { url: 'https://cdn.rehome.test/adidas-1.jpg' },
        { url: 'https://cdn.rehome.test/adidas-2.jpg' },
      ],
    });

    renderWithApp(<CounterPage />, '/moderator/counter?memberCode=MB000003');
    expect(await screen.findByText('Áo kiểu Adidas')).toBeInTheDocument();

    // Bấm mở popup "Chi tiết sản phẩm tại quầy"
    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết/i }));

    const dialog = await screen.findByRole('dialog');
    expect(readSpy).toHaveBeenCalledWith(formUuid, expect.objectContaining({ signal: expect.any(AbortSignal) }));

    // 1. Mã form dạng KG-000xxx (không hiện raw UUID)
    expect(await within(dialog).findByText('KG-000128')).toBeInTheDocument();
    expect(within(dialog).queryByText(formUuid)).not.toBeInTheDocument();

    // 2. Dãy ảnh khách chụp, bấm vào mở lightbox xem ảnh lớn
    const photoButtons = within(dialog).getAllByTitle(/Phóng to ảnh/i);
    expect(photoButtons).toHaveLength(2);
    expect(within(dialog).getByAltText('Áo kiểu Adidas 1')).toHaveAttribute('src', 'https://cdn.rehome.test/adidas-1.jpg');
    expect(within(dialog).getByAltText('Áo kiểu Adidas 2')).toHaveAttribute('src', 'https://cdn.rehome.test/adidas-2.jpg');

    // 3. Đủ thông tin khách khai
    expect(within(dialog).getByText('Áo kiểu nữ')).toBeInTheDocument();
    expect(within(dialog).getByText('Adidas')).toBeInTheDocument();
    expect(within(dialog).getByText('M')).toBeInTheDocument();
    expect(within(dialog).getByText('Như mới (99%)')).toBeInTheDocument();
    expect(within(dialog).getByText('Mặc đúng 1 lần, không lỗi chỉ.')).toBeInTheDocument();
    expect(within(dialog).getByText('05/12/2026')).toBeInTheDocument();

    // 4. Nút chính "Bắt đầu kiểm định" + nút phụ "Mở phiếu ký gửi"
    const primaryCta = within(dialog).getByRole('link', { name: 'Bắt đầu kiểm định' });
    const secondaryCta = within(dialog).getByRole('link', { name: 'Mở phiếu ký gửi' });
    expect(primaryCta.className).toContain('bg-[#006B2C]');
    expect(secondaryCta.className).toContain('bg-white');

    // 5. Ngày tạo bỏ giây (13:12 02/12/2026) và có "Duyệt lúc"
    expect(within(dialog).getByText('13:12 02/12/2026')).toBeInTheDocument();
    expect(within(dialog).queryByText(/13:12:40/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Duyệt lúc:')).toBeInTheDocument();
    expect(within(dialog).getByText('14:05 02/12/2026')).toBeInTheDocument();

    // Bấm ảnh trong popup -> mở lightbox
    fireEvent.click(photoButtons[1]);
    expect(await screen.findByText('Ảnh 2 / 2')).toBeInTheDocument();
  });
});
