import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import {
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
        { id: 'f-pending', productName: 'Áo chờ duyệt', desiredPrice: 100000, status: 'PENDING', resumeStep: 'REVIEW_FORM' },
        { id: 'f-inspect', productName: 'Váy cần kiểm định', desiredPrice: 200000, status: 'APPROVED', resumeStep: 'START_INSPECTION' },
        { id: 'f-stockin', productName: 'Áo chờ nhận hàng vào điểm ký gửi', desiredPrice: 300000, status: 'WAITING_STOCK_IN', resumeStep: 'STOCK_IN' },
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

    // U9: Phần 1 "Cần làm ngay" chỉ gồm việc có nút, theo thứ tự bàn giao -> nhận hàng vào điểm ký gửi -> kiểm định -> chờ duyệt
    expect(screen.getByText('Cần làm ngay')).toBeInTheDocument();
    expect(screen.getByText('4 việc đang chờ')).toBeInTheDocument();
    expect(screen.getByText('1. Khách đến nhận lại hàng rút giữa kỳ')).toBeInTheDocument();
    expect(screen.getByText('2. Tiếp nhận hàng ký gửi & Kiểm định')).toBeInTheDocument();

    const filterGroup = screen.getByRole('group', { name: 'Lọc việc cần làm ngay tại quầy' });
    expect(within(filterGroup).getByRole('button', { name: 'Nhận hàng vào điểm ký gửi' })).toBeInTheDocument();
    expect(within(filterGroup).queryByRole('button', { name: 'Nhập điểm ký gửi' })).not.toBeInTheDocument();

    const formSectionHeading = screen.getByText('2. Tiếp nhận hàng ký gửi & Kiểm định').closest('div').parentElement;
    const textOrder = formSectionHeading.textContent;
    expect(textOrder.indexOf('Áo chờ nhận hàng vào điểm ký gửi')).toBeLessThan(textOrder.indexOf('Váy cần kiểm định'));
    expect(textOrder.indexOf('Váy cần kiểm định')).toBeLessThan(textOrder.indexOf('Áo chờ duyệt'));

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
});
