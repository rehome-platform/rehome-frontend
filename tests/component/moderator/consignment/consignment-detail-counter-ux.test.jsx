import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ConsignmentDetailPage from '../../../../src/features/moderator/pages/ConsignmentDetailPage.jsx';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import {
  catalogService,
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

  it('Stock-in after CONFIRMED: shows step 4 active, removes "(Đang kiểm định)" from back link, puts Void in "..." menu, composes description without stub, supports 3 try-on slot buttons + non-tryon message + member photos', async () => {
    const formUuid = '69a3b6cb-2c5a-42c6-8b7b-94c0fc786d10';
    vi.spyOn(catalogService, 'list').mockResolvedValue({
      categories: [
        { id: 'cat-top', name: 'Áo kiểu', tryonSlot: 'TOP', hidden: false },
        { id: 'cat-bottom', name: 'Chân váy', tryonSlot: 'BOTTOM', hidden: false },
        { id: 'cat-bag', name: 'Túi xách', tryonSlot: 'NONE', hidden: false },
      ],
      brands: [{ id: 'brand-1', name: 'Adidas', hidden: false }],
    });
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000142',
      name: 'Áo kiểu Adidas',
      productName: 'Áo kiểu Adidas',
      categoryId: 'cat-top',
      brandId: 'brand-1',
      size: 'Free size',
      description: 'Size Free size · Như mới',
      photoUrls: [
        'https://cdn.rehome.test/customer-1.jpg',
        'https://cdn.rehome.test/customer-2.jpg',
      ],
      status: 'INSPECTING',
      resumeStep: 'STOCK_IN',
      receiptId: 'rcpt-104',
      confirmedAt: '2026-12-02T07:17:59Z',
      claimedBy: 'mod-a',
    });
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      id: 'rcpt-104',
      receiptId: 'rcpt-104',
      receiptNo: 'KG-2026-000104',
      status: 'CONFIRMED',
      confirmedAt: '2026-12-02T07:17:59Z',
      agreedPrice: 300000,
      floorPrice: 150000,
      termLengthDays: 30,
      commissionRateTerm1: 0.1,
      commissionRateTerm2: 0.15,
      commissionRateTerm3: 0.2,
      conditionNote: 'Mới 100%, còn nguyên tem mác, chưa qua sử dụng',
      categoryId: 'cat-top',
      brandId: 'brand-1',
    });

    renderWithRoutes([`/moderator/consignments/${formUuid}`]);

    // 1. Mã form KG-000142, không hiện UUID
    const heading = await screen.findByRole('heading', { name: /Chi tiết ký gửi · Áo kiểu Adidas/i });
    expect(within(heading.closest('header')).getByText(/Mã form: KG-000142/i)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(formUuid, 'i'))).not.toBeInTheDocument();

    // 2. Thanh 4 bước sáng bước 4; link quay lại bỏ "(Đang kiểm định)"
    const step4 = await screen.findByText('4. Nhận hàng vào điểm ký gửi & in tem');
    expect(step4.closest('[aria-current]')).toHaveAttribute('aria-current', 'step');
    const backLink = screen.getByRole('link', { name: /Quay lại danh sách form/i });
    expect(backLink.textContent).not.toContain('(Đang kiểm định)');
    expect(backLink.className).toContain('rounded-xl');
    expect(backLink.className).toContain('border');
    expect(backLink.className).toContain('bg-white');

    // 3. "Huỷ biên nhận" nằm trong menu "...", không hiển thị sẵn ngoài toolbar
    expect(screen.queryByRole('button', { name: 'Huỷ biên nhận' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tác vụ biên nhận' })).toBeInTheDocument();

    // 4. "Mô tả bán hàng" loại bỏ chuỗi mẫu "Size Free size · Như mới" và dùng ghi chú kiểm định
    const descField = await screen.findByLabelText('Mô tả bán hàng');
    expect(descField).toHaveValue('Mới 100%, còn nguyên tem mác, chưa qua sử dụng');
    expect(descField.value).not.toContain('Size Free size · Như mới');

    // 5. Slot thử đồ AI: 3 nút trước ô Danh mục, hỗ trợ non-tryon và cảnh báo lệch Member khai
    expect(screen.getByRole('button', { name: 'Áo' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('stockin-tryon-slot-badge')).toHaveTextContent('Thử đồ AI: ghép vào Áo');

    // Bỏ lọc "Áo" để chọn "Túi xách" (không dùng thử đồ AI)
    fireEvent.click(screen.getByRole('button', { name: 'Áo' }));
    fireEvent.change(screen.getByLabelText('Danh mục'), { target: { value: 'cat-bag' } });
    expect(screen.getByTestId('stockin-tryon-slot-badge')).toHaveTextContent('Món này không dùng thử đồ AI');
    expect(screen.getByTestId('stockin-member-category-warning')).toHaveTextContent('Khác với Member khai: Áo kiểu');

    // 6. Nút "Dùng ảnh khách gửi" nạp toàn bộ photoUrls của form vào Ảnh sản phẩm
    const useMemberPhotosBtn = screen.getByRole('button', { name: /Dùng ảnh khách gửi \(2\)/i });
    fireEvent.click(useMemberPhotosBtn);
    expect(await screen.findByAltText('customer-1.jpg')).toHaveAttribute('src', 'https://cdn.rehome.test/customer-1.jpg');
    expect(screen.getByAltText('customer-2.jpg')).toHaveAttribute('src', 'https://cdn.rehome.test/customer-2.jpg');

    // 7. "+ Thêm nhanh thương hiệu" nằm sát ô Thương hiệu (cùng khối cha)
    const brandContainer = screen.getByLabelText('Thương hiệu').closest('div');
    expect(within(brandContainer).getByRole('button', { name: '+ Thêm nhanh thương hiệu' })).toBeInTheDocument();
  });

  it('B47: shows yellow resubmitted banner on review page with previous formNo, rejectedAt, reason, old form link, and multi-reject badge when resubmitCount >= 2', async () => {
    const prevUuid = '11111111-2222-4333-8444-555555555555';
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: '22222222-3333-4444-8555-666666666666',
      formId: '22222222-3333-4444-8555-666666666666',
      formNo: 'KG-000210',
      productName: 'Áo sơ mi gửi lại',
      name: 'Áo sơ mi gửi lại',
      status: 'PENDING',
      resumeStep: 'REVIEW_FORM',
      desiredPrice: 250000,
      allowedActions: ['APPROVE', 'REJECT'],
      claimedBy: 'mod-a',
      photos: [{ url: 'https://cdn.test/front.jpg' }],
      resubmittedFrom: {
        id: prevUuid,
        formNo: 'KG-000105',
        rejectReason: 'Ảnh nhãn mác bị mờ, cần chụp rõ hơn',
        rejectedAt: '2026-12-01T08:15:00Z',
      },
      resubmitCount: 2,
    });

    renderWithRoutes(['/moderator/consignments/22222222-3333-4444-8555-666666666666']);

    const banner = await screen.findByTestId('resubmitted-from-banner');
    expect(banner).toHaveTextContent(/Gửi lại sau khi bị từ chối · KG-000105 · \d{2}:\d{2} 01\/12\/2026/);
    expect(banner).toHaveTextContent('Lý do lần trước: Ảnh nhãn mác bị mờ, cần chụp rõ hơn');
    expect(banner).toHaveTextContent('Đã bị từ chối 2 lần');
    expect(within(banner).getByRole('link', { name: /Xem form cũ/i })).toHaveAttribute(
      'href',
      `/moderator/consignments/${prevUuid}`,
    );
  });

  it('U60: REJECTED form never enters receiptStep, shows REVIEW result screen with rejectedAt/handler/reason and "(Đã từ chối)" back link', async () => {
    const formUuid = '33333333-4444-4555-8666-777777777777';
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000310',
      productName: 'Váy hoa bị từ chối',
      name: 'Váy hoa bị từ chối',
      status: 'REJECTED',
      rejectStage: 'REVIEW',
      rejectedAt: '2026-12-02T11:47:00Z',
      rejectReason: 'Ảnh chụp mờ, thiếu tem thương hiệu',
      resumeStep: 'COMPLETED',
      allowedActions: [],
      moderator: { id: 'mod-a', fullName: 'Phạm Thị Thu Hà' },
      photos: [{ url: 'https://cdn.test/f1.jpg' }],
    });

    renderWithRoutes([`/moderator/consignments/${formUuid}`]);

    const resultCard = await screen.findByTestId('consignment-rejected-result');
    expect(resultCard).toHaveTextContent(/Đã từ chối form lúc \d{2}:\d{2} 02\/12\/2026 · Phạm Thị Thu Hà/);
    expect(resultCard).toHaveTextContent('Lý do: Ảnh chụp mờ, thiếu tem thương hiệu');
    expect(within(resultCard).getByRole('link', { name: /Về danh sách form/i })).toHaveAttribute(
      'href',
      '/moderator/consignments?status=REJECTED',
    );
    expect(screen.queryByText(/Chưa có mã biên nhận để tiếp tục/i)).not.toBeInTheDocument();

    const backLink = screen.getByRole('link', { name: /Quay lại danh sách form \(Đã từ chối\)/i });
    expect(backLink).toHaveAttribute('href', '/moderator/consignments?status=REJECTED');
  });

  it('U60 & U62: Counter return modal uses "điểm ký gửi" wording without "Đóng" text button and transitions to COUNTER result screen without receiptStep error', async () => {
    const formUuid = '44444444-5555-4666-8777-888888888888';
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
          formNo: 'KG-000410',
          productName: 'Áo khoác có vết ố',
          desiredPrice: 350000,
          status: 'INSPECTING',
          resumeStep: 'INSPECTION',
        },
      ],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
    });
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: formUuid,
      formId: formUuid,
      formNo: 'KG-000410',
      name: 'Áo khoác có vết ố',
      productName: 'Áo khoác có vết ố',
      status: 'INSPECTING',
      resumeStep: 'INSPECTION',
      allowedActions: ['COMPLETE_INSPECTION', 'RETURN_ONSITE'],
      claimedBy: 'mod-a',
      moderator: { id: 'mod-a', fullName: 'Phạm Thị Thu Hà' },
      member: {
        id: 'mem-1',
        fullName: 'Nguyễn Văn An',
        memberCode: 'MB000001',
        phone: '0900000011',
      },
      photos: [{ url: 'https://cdn.test/stain.jpg' }],
    });
    vi.spyOn(consignmentService, 'returnOnsite').mockResolvedValue({
      id: formUuid,
      status: 'REJECTED',
      rejectStage: 'COUNTER',
      rejectedAt: '2026-12-02T11:47:00Z',
      rejectReason: 'Hàng có vết bẩn / rách không đạt chuẩn: Vết ố cổ áo',
    });

    renderWithRoutes(['/moderator/counter?memberCode=MB000001']);

    const continueBtn = await screen.findByRole('button', { name: /Tiếp tục kiểm định/i });
    fireEvent.click(continueBtn);

    const openReturnBtn = await screen.findByRole('button', { name: 'Trả đồ tại chỗ' });
    fireEvent.click(openReturnBtn);

    const dialog = await screen.findByRole('dialog');
    // U62: chuẩn "điểm ký gửi", bỏ câu cũ và bỏ nút chữ "Đóng" bên trong panel
    expect(dialog).toHaveTextContent(
      'Hàng được trả lại ngay, không nhập điểm ký gửi. Khách nhận thông báo kèm lý do.',
    );
    expect(dialog.textContent).not.toContain('không nhập kho');
    expect(within(dialog).queryByText(/^Đóng$/)).not.toBeInTheDocument();

    const reasonSelect = within(dialog).getByLabelText(/Lý do không nhận \/ trả đồ/i);
    fireEvent.change(reasonSelect, { target: { value: reasonSelect.options[1].value } });
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú thêm/i), {
      target: { value: 'Vết ố cổ áo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Xác nhận trả đồ tại chỗ/i }));

    // U60: hiện màn kết quả COUNTER, không vào receiptStep báo thiếu mã biên nhận
    const resultCard = await screen.findByTestId('consignment-rejected-result');
    expect(resultCard).toHaveTextContent(/Đã trả lại món tại quầy lúc \d{2}:\d{2} 02\/12\/2026 · Phạm Thị Thu Hà/);
    expect(resultCard).toHaveTextContent('Lý do: Hàng có vết bẩn / rách không đạt chuẩn: Vết ố cổ áo');
    expect(within(resultCard).getByRole('link', { name: /Về Quầy tiếp nhận/i })).toHaveAttribute(
      'href',
      '/moderator/counter?memberCode=MB000001',
    );
    expect(within(resultCard).getByRole('link', { name: /Về danh sách form/i })).toHaveAttribute(
      'href',
      '/moderator/consignments?status=REJECTED',
    );
    expect(screen.queryByText(/Chưa có mã biên nhận để tiếp tục/i)).not.toBeInTheDocument();
  });
});
