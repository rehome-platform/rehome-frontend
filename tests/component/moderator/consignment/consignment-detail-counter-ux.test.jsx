import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ConsignmentDetailPage from '../../../../src/features/moderator/pages/ConsignmentDetailPage.jsx';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import {
  consignmentService,
  counterService,
  endTermService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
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

function renderWithRoutes(initialEntries) {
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
          <MemoryRouter initialEntries={initialEntries}>
            <Routes>
              <Route path="/moderator/counter" element={<CounterPage />} />
              <Route path="/moderator/consignments/:formId" element={<ConsignmentDetailPage />} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('ConsignmentDetailPage Counter Inspection UX', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows formNo without UUID, date-only bringInDeadline, description, per-thumb labels, merged header status/assignee, U22 step 4, hides onsite return until INSPECTING, and navigates back to selected counter member', async () => {
    const formUuid = '69a3b6cb-2c5a-42c6-8b7b-94c0fc786d10';
    const member = {
      memberId: 'mem-1',
      accountId: 'mem-1',
      memberCode: 'MB000001',
      fullName: 'Nguyễn Văn An',
      phone: '0900000011',
    };

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [
        {
          id: formUuid,
          formNo: 'KG-000142',
          productName: 'Áo kiểu Adidas',
          desiredPrice: 300000,
          status: 'APPROVED',
          resumeStep: 'START_INSPECTION',
        },
      ],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
    });

    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000142',
      name: 'Áo kiểu Adidas',
      productName: 'Áo kiểu Adidas',
      category: 'Áo kiểu',
      brand: 'Adidas',
      size: 'Free size',
      condition: 'LIKE_NEW',
      desiredPrice: 300000,
      bringDeadline: '2026-12-09',
      bringInDeadline: '2026-12-09',
      description: 'Mặc đúng 1 lần đi sự kiện, vải mát không xù lông.',
      status: 'APPROVED',
      allowedActions: ['START_INSPECTION'],
      claimedBy: null,
      member: {
        id: 'mem-1',
        fullName: 'Nguyễn Văn An',
        memberCode: 'MB000001',
        phone: '0900000011',
      },
      photos: [
        { url: 'https://cdn.rehome.test/p1.jpg' },
        { url: 'https://cdn.rehome.test/p2.jpg' },
        { url: 'https://cdn.rehome.test/p3.jpg' },
        { url: 'https://cdn.rehome.test/p4.jpg' },
        { url: 'https://cdn.rehome.test/p5.jpg' },
      ],
    });
    vi.spyOn(consignmentService, 'start').mockResolvedValue({
      id: formUuid,
      status: 'INSPECTING',
      resumeStep: 'INSPECTION',
    });

    renderWithRoutes(['/moderator/counter?memberCode=MB000001']);

    // Mở chi tiết ký gửi từ màn Quầy của khách đang chọn
    const startLinkBtn = await screen.findByRole('button', { name: 'Bắt đầu kiểm định' });
    fireEvent.click(startLinkBtn);

    // 1. Mã form KG-000142 trong header, không hiển thị UUID
    const heading = await screen.findByRole('heading', { name: /Chi tiết ký gửi · Áo kiểu Adidas/i });
    const header = heading.closest('header');
    expect(within(header).getByText(/Mã form: KG-000142/i)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(formUuid, 'i'))).not.toBeInTheDocument();
    expect(screen.queryByText(/Mã đơn:/i)).not.toBeInTheDocument();

    // 6. Gộp chip trạng thái + người phụ trách ngay trên dòng tiêu đề (header)
    expect(within(header).getByText('Đã duyệt')).toBeInTheDocument();
    expect(within(header).getByText('Chưa có ai nhận việc')).toBeInTheDocument();

    // 2. Hạn mang đến chỉ hiện "09/12/2026" (không có "07:00:00")
    const deadlineRow = screen.getByText('Hạn mang đến điểm ký gửi').parentElement;
    expect(deadlineRow).toHaveTextContent('09/12/2026');
    expect(deadlineRow.textContent).not.toContain('07:00:00');

    // 3. Hiển thị Mô tả Member khai
    expect(screen.getByText('Mô tả')).toBeInTheDocument();
    expect(screen.getByText('Mặc đúng 1 lần đi sự kiện, vải mát không xù lông.')).toBeInTheDocument();

    // 5. Bước 4 đồng bộ tên với bộ lọc quầy (U22)
    expect(screen.getByText('4. Nhận hàng vào điểm ký gửi & in tem')).toBeInTheDocument();
    expect(screen.queryByText('4. Nhập kho & in tem')).not.toBeInTheDocument();

    // 7. Nhãn trên từng ảnh nhỏ + bỏ dòng chú thích thứ tự ở cuối
    expect(screen.queryByText(/Thứ tự ảnh: mặt trước/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mặt trước' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mặt sau' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhãn mác' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tem thương hiệu' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ảnh 5' })).toBeInTheDocument();

    // 4. Form APPROVED ẩn nút "Trả đồ tại chỗ", chỉ hiện sau khi bấm "Bắt đầu kiểm định tại quầy"
    expect(screen.queryByRole('button', { name: 'Trả đồ tại chỗ' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm định tại quầy' }));
    expect(await screen.findByRole('button', { name: 'Trả đồ tại chỗ' })).toBeInTheDocument();

    // 8. Nút Quay lại trỏ về đúng màn quầy của khách đang chọn (MB000001)
    const backLink = screen.getByRole('link', { name: /Quay lại quầy tiếp nhận.*Nguyễn Văn An.*MB000001/i });
    expect(backLink).toHaveAttribute('href', '/moderator/counter?memberCode=MB000001');
    fireEvent.click(backLink);
    expect(await screen.findByRole('heading', { name: 'Hồ sơ Member tại quầy' })).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn An \(MB000001\)/)).toBeInTheDocument();
  });
});
