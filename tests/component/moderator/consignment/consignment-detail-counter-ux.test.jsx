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
  queueService,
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
      queueId: 'queue-form-142',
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
    const claimSpy = vi.spyOn(queueService, 'claim').mockResolvedValue({ id: 'queue-form-142', claimedBy: 'mod-a' });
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

    // 2. Hạn mang đến chỉ hiện "09/12/2026" (không có "07:00:00") — chờ dữ liệu chi tiết từ consignmentService.read
    expect(await screen.findByText('Mô tả')).toBeInTheDocument();
    const deadlineRow = screen.getByText('Hạn mang đến điểm ký gửi').parentElement;
    expect(deadlineRow).toHaveTextContent('09/12/2026');
    expect(deadlineRow.textContent).not.toContain('07:00:00');

    // 3. Hiển thị Mô tả Member khai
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

    // Sau khi start: tự claim (nếu BE chưa trả claimedBy) & hiện đúng người phụ trách
    expect(claimSpy).toHaveBeenCalledWith('queue-form-142', expect.anything());
    expect(within(header).getByText('Bạn đang nhận việc này')).toBeInTheDocument();
    expect(within(header).queryByText('Chưa có ai nhận việc')).not.toBeInTheDocument();

    // Khi đang kiểm định (INSPECTING): ẩn "Hạn mang đến", bỏ dòng lặp "Mặc định mỗi kỳ..."
    expect(screen.queryByText('Hạn mang đến điểm ký gửi')).not.toBeInTheDocument();
    expect(screen.queryByText(/Mặc định mỗi kỳ/i)).not.toBeInTheDocument();

    // "Tình trạng phân loại" để trống mặc định + hiện "Khách khai: Như mới (99%)" bên cạnh
    const conditionSelect = screen.getByLabelText('Tình trạng phân loại');
    expect(conditionSelect.value).toBe('');
    expect(screen.getByText(/Khách khai:/i).parentElement).toHaveTextContent('Khách khai: Như mới (99%)');

    // Dưới nút "Đạt kiểm định" hiện rõ lý do bị khóa
    const lockReason = screen.getByTestId('inspection-submit-lock-reason');
    expect(lockReason).toHaveTextContent('Còn 5 mục chưa tích');
    expect(lockReason).toHaveTextContent('Thiếu ghi chú tình trạng');

    // Tích đủ checklist -> chỉ còn "Thiếu ghi chú tình trạng"; chọn phân loại -> mở khóa nút
    for (const box of screen.getAllByRole('checkbox')) {
      fireEvent.click(box);
    }
    expect(screen.getByTestId('inspection-submit-lock-reason')).not.toHaveTextContent('chưa tích');
    expect(screen.getByTestId('inspection-submit-lock-reason')).toHaveTextContent('Thiếu ghi chú tình trạng');
    fireEvent.change(conditionSelect, { target: { value: 'LIKE_NEW' } });
    expect(screen.queryByTestId('inspection-submit-lock-reason')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Đạt kiểm định/i })).toBeEnabled();

    // 8. Nút Quay lại trỏ về đúng màn quầy của khách đang chọn (MB000001)
    const backLink = screen.getByRole('link', { name: /Quay lại quầy tiếp nhận.*Nguyễn Văn An.*MB000001/i });
    expect(backLink).toHaveAttribute('href', '/moderator/counter?memberCode=MB000001');
    fireEvent.click(backLink);
    expect(await screen.findByRole('heading', { name: 'Hồ sơ Member tại quầy' })).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn An \(MB000001\)/)).toBeInTheDocument();
  });

  it('U27: keeps 4-step bar on step 3, removes duplicate waiting texts & duplicate reload button, formats commission tiers, and links to customer inbox', async () => {
    const formUuid = '69a3b6cb-2c5a-42c6-8b7b-94c0fc786d10';
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000142',
      name: 'Áo kiểu Adidas',
      productName: 'Áo kiểu Adidas',
      status: 'INSPECTING',
      resumeStep: 'AWAIT_MEMBER_CONFIRM',
      receiptId: 'rcpt-104',
      claimedBy: 'mod-a',
      member: {
        id: 'mem-1',
        fullName: 'Nguyễn Văn An',
        memberCode: 'MB000001',
        phone: '0900000011',
      },
    });
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      id: 'rcpt-104',
      receiptId: 'rcpt-104',
      receiptNo: 'KG-2026-000104',
      confirmedAt: null,
      agreedPrice: 300000,
      floorPrice: 150000,
      termLengthDays: 30,
      commissionRateTerm1: 0.1,
      commissionRateTerm2: 0.15,
      commissionRateTerm3: 0.2,
      conditionNote: 'Mới 100%, còn nguyên tem mác',
    });

    renderWithRoutes([`/moderator/consignments/${formUuid}`]);

    expect(await screen.findByText('Đang chờ khách xác nhận biên nhận')).toBeInTheDocument();

    // 1. Bỏ khung "Chưa nhập kho được..." và dòng "Đang chờ Member xác nhận... Chưa thể nhập kho"
    expect(screen.queryByText(/Chưa nhập kho được cho tới khi khách xác nhận/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đang chờ Member xác nhận trên ứng dụng\. Chưa thể nhập kho\./i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhận hàng vào điểm ký gửi — chờ khách xác nhận' })).toBeDisabled();

    // 2. Hoa hồng theo kỳ: 10% → 15% → 20%
    const commissionRow = screen.getByText('Hoa hồng theo kỳ:').parentElement;
    expect(commissionRow).toHaveTextContent('10% → 15% → 20%');
    expect(screen.queryByText(/Hoa hồng: 10%/)).not.toBeInTheDocument();

    // 3. Giữ thanh 4 bước, đang ở bước 3 "Chốt giá & ký"
    expect(screen.getByText('1. Đối chiếu tại quầy')).toBeInTheDocument();
    expect(screen.getByText('2. Ghi kết quả kiểm định')).toBeInTheDocument();
    const step3 = screen.getByText('3. Chốt giá & ký').closest('[aria-current]');
    expect(step3).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('4. Nhận hàng vào điểm ký gửi & in tem')).toBeInTheDocument();

    // 4. Chỉ giữ 1 nút Tải lại trên màn biên nhận
    const reloadButtons = screen.getAllByRole('button', { name: /Tải lại/i });
    expect(reloadButtons).toHaveLength(1);
    expect(reloadButtons[0]).toHaveTextContent('Tải lại biên nhận');

    // 5. Dòng "Khách chưa thấy biên nhận? Nhắn cho khách" dẫn tới hộp thư
    expect(screen.getByText(/Khách chưa thấy biên nhận\?/i)).toBeInTheDocument();
    const inboxLink = screen.getByRole('link', { name: 'Nhắn cho khách' });
    expect(inboxLink).toHaveAttribute('href', '/moderator/inbox');
  });
});
