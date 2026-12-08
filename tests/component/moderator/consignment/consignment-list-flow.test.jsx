import React, { StrictMode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import {
  consignmentService,
  queueService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import ConsignmentListPage from '../../../../src/features/moderator/pages/ConsignmentListPage.jsx';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';

const auth = vi.hoisted(() => ({
  user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho Quận 7' },
  isAuthenticated: true,
}));
vi.mock('../../../../src/context/AuthContext.jsx', () => ({ useAuth: () => auth }));

function Wrapper({ children, initialEntries = ['/moderator/consignments'] }) {
  return (
    <StrictMode>
      <MemoryRouter initialEntries={initialEntries}>
        <Phase2Provider>{children}</Phase2Provider>
      </MemoryRouter>
    </StrictMode>
  );
}

describe('ConsignmentListPage & Flow separation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('renders with tabs + counts, formNo under product name, step/assignee column, full date with year, and "Mở duyệt" button', async () => {
    vi.spyOn(consignmentService, 'getTabCounts').mockResolvedValue({
      PENDING: 2,
      APPROVED: 1,
      INSPECTING: 3,
      STOCKED: 0,
      REJECTED: 1,
    });
    vi.spyOn(consignmentService, 'listForms').mockResolvedValue([
      {
        formId: 'KG-F-002318',
        formNo: 'KG-F-002318',
        name: 'Áo khoác dạ nữ',
        brand: 'Uniqlo',
        memberName: 'Lê Minh C',
        desiredPrice: 1000000,
        createdAt: '2026-10-11T03:30:00Z',
        claimedBy: 'mod-a',
        moderator: { id: 'mod-a', fullName: 'Phạm Thị Thu Hà' },
        status: 'PENDING',
      },
      {
        formId: 'KG-F-002319',
        formNo: 'KG-F-002319',
        name: 'Giày sneaker trắng',
        brand: 'Adidas',
        memberName: 'Phạm Thu D',
        desiredPrice: 1400000,
        createdAt: '2026-10-11T07:15:00Z',
        claimedBy: null,
        status: 'PENDING',
      },
    ]);

    render(<ConsignmentListPage />, { wrapper: Wrapper });

    // Tiêu đề & Subtitle (chuẩn "điểm ký gửi", không dùng "kho")
    expect(await screen.findByText('Form ký gửi')).toBeInTheDocument();
    expect(screen.getByText(/Kiểm định & nhập điểm ký gửi · Điểm ký gửi ReHome/i)).toBeInTheDocument();

    // 5 Subtabs chuẩn KD-01 kèm số lượng trên từng tab
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Chờ duyệt\s*2/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Đã duyệt, chờ mang đến\s*1/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Đang kiểm định\s*3/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Nhập điểm ký gửi hôm nay\s*0/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Đã từ chối\s*1/i })).toBeInTheDocument();
    });

    // Không còn khung lưu ý hướng dẫn duyệt trên ảnh (FE-04)
    expect(
      screen.queryByText(/Ở bước này bạn duyệt trên ảnh, chưa thấy hàng thật/i)
    ).not.toBeInTheDocument();

    // Bảng dữ liệu form ký gửi (hiện mã form dưới tên món, cột Bước / Người phụ trách, Gửi lúc có năm)
    expect(screen.getByText('Bước / Người phụ trách')).toBeInTheDocument();
    expect(screen.getByText('KG-F-002318')).toBeInTheDocument();
    expect(screen.getByText('KG-F-002319')).toBeInTheDocument();
    expect(screen.getByText('Áo khoác dạ nữ')).toBeInTheDocument();
    expect(screen.getByText('Uniqlo')).toBeInTheDocument();
    expect(screen.getByText('Lê Minh C')).toBeInTheDocument();
    expect(screen.getByText('Phạm Thị Thu Hà')).toBeInTheDocument();
    expect(screen.getByText('Chưa có người nhận')).toBeInTheDocument();
    expect(screen.getAllByText(/\d{2}:\d{2}\s+\d{2}\/\d{2}\/2026/).length).toBeGreaterThanOrEqual(2);

    // Nút "Mở duyệt" (KG-F-002319 mới hơn nằm trên KG-F-002318)
    const openButtons = screen.getAllByRole('link', { name: 'Mở duyệt' });
    expect(openButtons).toHaveLength(2);
    expect(openButtons[0]).toHaveAttribute('href', '/moderator/consignments/KG-F-002319');
    expect(openButtons[1]).toHaveAttribute('href', '/moderator/consignments/KG-F-002318');

    // Nút "Chi tiết" hiển thị đầy đủ mã form và trạng thái nhận việc
    const targetRow = screen.getByText('Áo khoác dạ nữ').closest('tr');
    fireEvent.click(within(targetRow).getByRole('button', { name: 'Xem chi tiết' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('KG-F-002318')).toBeInTheDocument();
    expect(within(dialog).getByText('Bạn đang nhận việc này')).toBeInTheDocument();

    // Ghi chú chân trang thừa đã được gỡ bỏ để giữ giao diện gọn gàng
    expect(
      screen.queryByText(/Member chỉ được giữ tối đa/i)
    ).not.toBeInTheDocument();
  });

  it('shows Form vừa mở banner with formNo + resumeStep (STOCK_IN), hides UUID, filters completed rows from INSPECTING tab', async () => {
    const adidasUuid = '69a3b6cb-2c5a-42c6-8b7b-94c0fc786d10';
    sessionStorage.setItem(
      'rehome_last_consignment',
      JSON.stringify({
        formId: adidasUuid,
        formNo: 'KG-000104',
        name: 'Áo kiểu Adidas',
        status: 'INSPECTING',
        resumeStep: 'STOCK_IN',
        timestamp: Date.now(),
      })
    );

    vi.spyOn(consignmentService, 'getTabCounts').mockResolvedValue({
      PENDING: 2,
      APPROVED: 1,
      INSPECTING: 2,
      STOCKED: 1,
      REJECTED: 0,
    });
    vi.spyOn(consignmentService, 'listForms').mockResolvedValue({
      items: [
        {
          id: adidasUuid,
          formId: adidasUuid,
          formNo: 'KG-000104',
          name: 'Áo kiểu Adidas',
          brand: 'Adidas',
          memberName: 'Nguyễn Văn An',
          desiredPrice: 300000,
          createdAt: '2026-12-02T06:12:00Z',
          status: 'INSPECTING',
          resumeStep: 'STOCK_IN',
          moderator: { id: 'mod-a', fullName: 'Phạm Thị Thu Hà' },
        },
        {
          id: '79b4c7dc-3d6b-43d7-9c8c-05d1fd897e21',
          formId: '79b4c7dc-3d6b-43d7-9c8c-05d1fd897e21',
          formNo: 'KG-000099',
          name: 'Áo blazer Mango kẻ sọc nhỏ',
          brand: 'Mango',
          memberName: 'Lê Hoàng Cường',
          desiredPrice: 600000,
          createdAt: '2026-11-28T19:13:00Z',
          status: 'INSPECTING',
          resumeStep: 'AWAIT_MEMBER_CONFIRM',
          moderator: { id: 'mod-b', fullName: 'Trần Minh Quân' },
        },
        {
          id: '89c5d8ed-4e7c-44e8-0d9d-16e2ge908f32',
          formId: '89c5d8ed-4e7c-44e8-0d9d-16e2ge908f32',
          formNo: 'KG-000088',
          name: 'Áo thun Uniqlo AIRism xám',
          brand: 'Uniqlo',
          memberName: 'Nguyễn Văn An',
          desiredPrice: 160000,
          createdAt: '2026-11-28T16:13:00Z',
          status: 'INSPECTING',
          resumeStep: 'COMPLETED',
          productSku: 'HCM-AT-000088',
        },
      ],
      totalElements: 3,
      totalPages: 1,
    });

    render(
      <Wrapper initialEntries={['/moderator/consignments?status=INSPECTING']}>
        <ConsignmentListPage />
      </Wrapper>
    );

    const banner = await screen.findByTestId('recent-consignment-banner');
    expect(within(banner).getByText('Form vừa mở')).toBeInTheDocument();
    expect(within(banner).getByText('KG-000104')).toBeInTheDocument();
    expect(within(banner).queryByText(/#69a3b6cb/i)).not.toBeInTheDocument();
    expect(within(banner).getByText('Chờ nhập điểm ký gửi')).toBeInTheDocument();
    const bannerActionLink = within(banner).getByRole('link', { name: 'Tiếp tục nhập điểm ký gửi' });
    expect(bannerActionLink).toBeInTheDocument();
    expect(bannerActionLink.textContent).not.toContain('→');
    expect(within(banner).queryByText(/kho/i)).not.toBeInTheDocument();

    // Dòng đã có kết quả (COMPLETED) không nằm ở tab Đang kiểm định; tab count tự trừ dòng bị lẫn
    expect(screen.queryByText('Áo thun Uniqlo AIRism xám')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Đang kiểm định\s*2/i })).toBeInTheDocument();

    // Cột Bước / Người phụ trách và nút thao tác chuẩn "điểm ký gửi"
    const table = screen.getByRole('table');
    const adidasRow = within(table).getByText('Áo kiểu Adidas').closest('tr');
    expect(within(adidasRow).getByText('KG-000104')).toBeInTheDocument();
    expect(within(adidasRow).getByText('Chờ nhập điểm ký gửi')).toBeInTheDocument();
    expect(within(adidasRow).getByText('Phạm Thị Thu Hà')).toBeInTheDocument();
    expect(within(adidasRow).getByRole('link', { name: 'Tiếp tục nhập điểm ký gửi' })).toBeInTheDocument();

    const mangoRow = within(table).getByText('Áo blazer Mango kẻ sọc nhỏ').closest('tr');
    expect(within(mangoRow).getByText('KG-000099')).toBeInTheDocument();
    expect(within(mangoRow).getByText('Chờ khách xác nhận')).toBeInTheDocument();
    expect(within(mangoRow).getByText('Trần Minh Quân')).toBeInTheDocument();

    // Mở popup "Chi tiết form ký gửi" cho món đã xác nhận biên nhận -> hydrate đầy đủ Danh mục, Size, Giá chốt, Mã biên nhận, thời điểm xác nhận
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: adidasUuid,
      formId: adidasUuid,
      formNo: 'KG-000104',
      name: 'Áo kiểu Adidas',
      brandName: 'Adidas',
      categoryName: 'Áo kiểu',
      size: 'Free size',
      desiredPrice: 300000,
      createdAt: '2026-12-02T06:12:40Z',
      status: 'INSPECTING',
      resumeStep: 'STOCK_IN',
      claimedBy: 'mod-a',
      receiptId: 'rcpt-104',
      confirmedAt: '2026-12-02T07:17:59Z',
      receipt: {
        id: 'rcpt-104',
        receiptNo: 'KG-2026-000104',
        agreedPrice: 280000,
        confirmedAt: '2026-12-02T07:17:59Z',
      },
    });

    fireEvent.click(within(adidasRow).getByRole('button', { name: 'Xem chi tiết' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('KG-000104')).toBeInTheDocument();
    expect(within(dialog).queryByText(adidasUuid)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Chờ nhập điểm ký gửi')).toBeInTheDocument();
    expect(within(dialog).queryByText('Đang kiểm định')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Tiếp tục nhập điểm ký gửi' })).toBeInTheDocument();

    await waitFor(() => {
      expect(within(dialog).getByText('Áo kiểu')).toBeInTheDocument();
      expect(within(dialog).getByText('Free size')).toBeInTheDocument();
      expect(within(dialog).getByText('KG-2026-000104')).toBeInTheDocument();
      expect(within(dialog).getByText(/280\.000/)).toBeInTheDocument();
    });
    // Cả Gửi lúc và Khách xác nhận đều bỏ giây và có đủ năm 2026
    const dateMatches = within(dialog).getAllByText(/^\d{2}:\d{2}\s+02\/12\/2026$/);
    expect(dateMatches.length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).queryByText(/\d{2}:\d{2}:\d{2}/)).not.toBeInTheDocument();
  });

  it('HQ-02: ConsignmentQueuePage renders "Nhận & xử lý" for unclaimed and "Nhả việc" for mine with no "Mở" link', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-free-1',
        queueId: 'q-free-1',
        type: 'FORM_REVIEW',
        formId: 'KG-F-002318',
        name: 'Áo khoác dạ nữ',
        claimedBy: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'q-mine-1',
        queueId: 'q-mine-1',
        type: 'FORM_REVIEW',
        formId: 'KG-F-002319',
        name: 'Giày sneaker trắng',
        claimedBy: 'mod-a',
        createdAt: new Date().toISOString(),
      },
    ]);

    render(<ConsignmentQueuePage />, { wrapper: Wrapper });

    // Dòng chưa ai nhận -> có nút "Nhận & xử lý" (U6)
    expect(await screen.findByText('chưa ai nhận')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhận & xử lý' })).toBeInTheDocument();

    // Dòng bạn đang nhận việc -> hiển thị "Bạn đang nhận việc này" và nút "Nhả việc"
    expect(screen.getByText('Bạn đang nhận việc này')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhả việc' })).toBeInTheDocument();

    // Không có link ngắn "Mở" (chỉ có "Mở việc" cho việc đang nhận)
    expect(screen.queryByRole('link', { name: 'Mở' })).not.toBeInTheDocument();
  });

  it('B47: shows "Gửi lại" chip next to product name in both ConsignmentListPage and ConsignmentQueuePage', async () => {
    vi.spyOn(consignmentService, 'getTabCounts').mockResolvedValue({
      PENDING: 2,
      APPROVED: 0,
      INSPECTING: 0,
      STOCKED: 0,
      REJECTED: 0,
    });
    vi.spyOn(consignmentService, 'listForms').mockResolvedValue([
      {
        formId: 'f-resub-1',
        formNo: 'KG-000210',
        name: 'Áo sơ mi gửi lại',
        brand: 'Uniqlo',
        memberName: 'Nguyễn Văn An',
        desiredPrice: 250000,
        createdAt: '2026-12-02T06:12:00Z',
        status: 'PENDING',
        resumeStep: 'REVIEW_FORM',
        resubmittedFrom: {
          id: 'prev-form-105',
          formNo: 'KG-000105',
          rejectReason: 'Ảnh bị mờ',
          rejectedAt: '2026-12-01T08:00:00Z',
        },
        resubmitCount: 2,
      },
      {
        formId: 'f-normal-1',
        formNo: 'KG-000211',
        name: 'Quần jean gửi mới',
        brand: 'Zara',
        memberName: 'Lê Hoàng Cường',
        desiredPrice: 350000,
        createdAt: '2026-12-02T07:00:00Z',
        status: 'PENDING',
        resumeStep: 'REVIEW_FORM',
        resubmittedFrom: null,
        resubmitCount: 0,
      },
    ]);

    const listView = render(<ConsignmentListPage />, { wrapper: Wrapper });
    const resubRow = (await screen.findByText('Áo sơ mi gửi lại')).closest('tr');
    expect(within(resubRow).getByText('Gửi lại')).toBeInTheDocument();
    const normalRow = screen.getByText('Quần jean gửi mới').closest('tr');
    expect(within(normalRow).queryByText('Gửi lại')).not.toBeInTheDocument();
    listView.unmount();

    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-resub-1',
        queueId: 'q-resub-1',
        type: 'FORM_REVIEW',
        formId: 'f-resub-1',
        name: 'Áo sơ mi gửi lại',
        resubmitted: true,
        claimedBy: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'q-normal-1',
        queueId: 'q-normal-1',
        type: 'FORM_REVIEW',
        formId: 'f-normal-1',
        name: 'Quần jean gửi mới',
        resubmitted: false,
        claimedBy: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    render(<ConsignmentQueuePage />, { wrapper: Wrapper });
    const qResubRow = (await screen.findByText('Áo sơ mi gửi lại')).closest('tr');
    expect(within(qResubRow).getByText('Gửi lại')).toBeInTheDocument();
    const qNormalRow = screen.getByText('Quần jean gửi mới').closest('tr');
    expect(within(qNormalRow).queryByText('Gửi lại')).not.toBeInTheDocument();
  });
});

