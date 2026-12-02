import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import Button from '../../../../src/components/common/Button.jsx';
import Badge from '../../../../src/components/common/Badge.jsx';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a' },
  }),
}));

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

function renderQueueApp(entry = '/moderator/queue') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Phase2Provider>
        <Location />
        <Routes>
          <Route path="/moderator/queue" element={<ConsignmentQueuePage />} />
          <Route path="/moderator/returns" element={<p>Màn hình Trả hàng</p>} />
          <Route path="/moderator/verifications" element={<p>Màn hình Xác minh tổ chức</p>} />
          <Route path="/moderator/reports" element={<p>Màn hình Báo cáo vi phạm</p>} />
          <Route path="/moderator/consignments/:id" element={<p>Màn hình Duyệt form</p>} />
          <Route path="/moderator/packing" element={<p>Màn hình Đóng gói</p>} />
        </Routes>
      </Phase2Provider>
    </MemoryRouter>,
  );
}

const mockReturnItem = {
  queueId: 'q-return-1',
  refId: 'ret-101',
  returnId: 'ret-101',
  type: 'RETURN',
  typeLabel: 'Yêu cầu trả hàng',
  name: 'Đơn hàng hoàn RET-101',
  targetName: 'Đơn hàng hoàn RET-101',
  subjectSubtitle: 'Lý do: Hàng lỗi kỹ thuật',
  status: 'PENDING',
  claimedBy: null,
  createdAt: '2026-10-01T00:00:00Z',
};

const mockOrgItem = {
  queueId: 'q-org-1',
  refId: 'org-202',
  type: 'ORG_VERIFICATION',
  typeLabel: 'Xác minh tổ chức',
  name: 'Quỹ Nụ Cười Xanh',
  targetName: 'Quỹ Nụ Cười Xanh',
  subjectSubtitle: 'Tổ chức từ thiện · MST: 0312999888',
  status: 'PENDING',
  claimedBy: null,
  createdAt: '2026-10-01T00:00:00Z',
};

const mockReportItem = {
  queueId: 'q-rep-1',
  refId: 'rep-303',
  type: 'VIOLATION_REPORT',
  typeLabel: 'Báo cáo vi phạm',
  name: 'Bài đăng nghi vấn gian lận',
  targetName: 'Bài đăng nghi vấn gian lận',
  subjectSubtitle: '3 báo cáo vi phạm nội dung',
  status: 'PENDING',
  claimedBy: null,
  createdAt: '2026-10-01T00:00:00Z',
};

describe('HQ-01: Tab selection in place, Claim flow, and "Mở việc" without arrows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('switches 4 grouped tabs + sub-filters in place inside Hàng đợi công việc for RETURN, ORG_VERIFICATION, VIOLATION_REPORT', async () => {
    const user = userEvent.setup();
    vi.spyOn(queueService, 'list').mockResolvedValue([mockReturnItem, mockOrgItem, mockReportItem]);

    renderQueueApp();

    // 1. Nhóm "Đơn hàng & Trả hàng" -> lọc "Trả hàng" (RETURN)
    await user.click(screen.getByRole('tab', { name: /Đơn hàng & Trả hàng/i }));
    await user.click(screen.getByRole('button', { name: /^Trả hàng/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('type=RETURN');
    expect(await screen.findByText('Đơn hàng hoàn RET-101')).toBeInTheDocument();
    expect(screen.getByText('Lý do: Hàng lỗi kỹ thuật')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(within(screen.getByRole('dialog')).getByText('Đơn hàng hoàn RET-101')).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Đóng' })[0]);
    expect(screen.getByRole('button', { name: 'Nhận & xử lý' })).toBeInTheDocument();

    // 2. Nhóm "Cộng đồng & Tổ chức" -> lọc "Xác minh tổ chức" (ORG_VERIFICATION)
    await user.click(screen.getByRole('tab', { name: /Cộng đồng & Tổ chức/i }));
    await user.click(screen.getByRole('button', { name: /^Xác minh tổ chức/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('type=ORG_VERIFICATION');
    expect(await screen.findByText('Quỹ Nụ Cười Xanh')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(within(screen.getByRole('dialog')).getByText('Quỹ Nụ Cười Xanh')).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Đóng' })[0]);
    expect(screen.getByRole('button', { name: 'Nhận & xử lý' })).toBeInTheDocument();

    // 3. Lọc "Vi phạm" (VIOLATION_REPORT)
    await user.click(screen.getByRole('button', { name: /^Vi phạm/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('type=VIOLATION_REPORT');
    expect(await screen.findByText('Bài đăng nghi vấn gian lận')).toBeInTheDocument();
    expect(screen.getByText('3 báo cáo vi phạm nội dung')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(within(screen.getByRole('dialog')).getByText('Bài đăng nghi vấn gian lận')).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Đóng' })[0]);
    expect(screen.getByRole('button', { name: 'Nhận & xử lý' })).toBeInTheDocument();
  });

  it('shows "Nhận & xử lý" when unclaimed and opens detail screen directly after claiming (U5/U6)', async () => {
    const user = userEvent.setup();
    const claimedReturnItem = {
      ...mockReturnItem,
      claimedBy: 'mod-a',
    };

    vi.spyOn(queueService, 'list').mockResolvedValue([mockReturnItem]);
    vi.spyOn(queueService, 'claim').mockResolvedValue(claimedReturnItem);

    renderQueueApp('/moderator/queue?type=RETURN');

    // Unclaimed state: U5 shows targetName line 1 and subjectSubtitle line 2
    expect(await screen.findByText('Đơn hàng hoàn RET-101')).toBeInTheDocument();
    expect(screen.getByText('Lý do: Hàng lỗi kỹ thuật')).toBeInTheDocument();
    expect(screen.getByText('chưa ai nhận')).toBeInTheDocument();

    // The unclaimed item title should not be a navigation link
    expect(screen.queryByRole('link', { name: 'Đơn hàng hoàn RET-101' })).not.toBeInTheDocument();

    // U6: Click "Nhận & xử lý" -> claims and navigates directly to detail screen
    const claimBtn = screen.getByRole('button', { name: 'Nhận & xử lý' });
    await user.click(claimBtn);

    expect(await screen.findByText('Màn hình Trả hàng')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/moderator/returns?id=ret-101');
  });

  it('HQ-01: does not render checkboxes in queue table header or rows', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([mockReturnItem]);
    renderQueueApp();
    await screen.findByText('Yêu cầu trả hàng');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('HQ-01: aligns Work Queue action buttons uniformly without arrows or awkward wrapping', async () => {
    const claimedPacking = {
      queueId: 'q-pack-1',
      refId: 'ord-1',
      orderId: 'ord-1',
      type: 'PACKING',
      typeLabel: 'Đóng gói đơn hàng',
      name: 'Đơn #OD-01',
      targetName: 'Đơn #OD-01',
      subjectSubtitle: 'Nguyễn Văn B',
      status: 'PAID',
      claimedBy: 'mod-a',
      createdAt: '2026-10-01T00:00:00Z',
    };
    const claimedWithdrawal = {
      queueId: 'q-with-1',
      refId: 'w-1',
      type: 'WITHDRAWAL',
      typeLabel: 'Rút hàng',
      name: 'Áo thun',
      targetName: 'Áo thun',
      subjectSubtitle: 'Trần Thị C',
      productImageUrl: 'https://cdn.rehome.test/ao-thun.jpg',
      status: 'PENDING_APPROVAL',
      claimedBy: 'mod-a',
      createdAt: '2026-10-01T00:00:00Z',
    };

    vi.spyOn(queueService, 'list').mockImplementation(async () => [claimedPacking, claimedWithdrawal]);
    renderQueueApp();

    const packRow = (await screen.findByText('Nguyễn Văn B')).closest('tr');
    // U17: 6 columns (gộp Tạo lúc vào Đã chờ, Nhận/Nhả việc trong cột Thao tác)
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent.trim());
    expect(headers).toEqual(['Loại việc', 'Đối tượng', 'Đã chờ', 'Người nhận', 'Chi tiết', 'Thao tác']);

    const packDetailBtn = within(packRow).getByRole('button', { name: 'Xem chi tiết' });
    const packReleaseBtn = within(packRow).getByRole('button', { name: 'Nhả việc' });
    const packActionLink = within(packRow).getByRole('link', { name: 'Đóng gói' });
    const packActionsWrap = packActionLink.parentElement;
    // Nhả việc + Mở việc nằm cùng ô Hành động, căn trái, lưới cố định
    expect(packDetailBtn.closest('td')).not.toBe(packReleaseBtn.closest('td'));
    expect(packReleaseBtn.closest('td')).toBe(packActionLink.closest('td'));
    expect(packActionLink.closest('td').className).toContain('text-left');
    expect(packActionsWrap.className).toContain('grid');
    expect(packActionsWrap.className).toContain('justify-items-start');
    expect(packActionsWrap.className).toContain('gap-2');

    [packReleaseBtn, packActionLink].forEach((el) => {
      expect(el.className).toContain('h-8');
      expect(el.className).toContain('px-3');
      expect(el.className).toContain('text-xs');
      expect(el.className).toContain('font-semibold');
      expect(el.className).toContain('whitespace-nowrap');
      expect(el.className).toContain('shrink-0');
      expect(el.textContent).not.toContain('→');
      expect(el.textContent).not.toContain('->');
    });

    const withdrawRow = screen.getByText('Trần Thị C').closest('tr');
    // Check đơn button is removed and no thumbnail image is rendered inside Loại việc column
    expect(within(withdrawRow).queryByRole('button', { name: 'Check đơn' })).not.toBeInTheDocument();
    expect(within(withdrawRow).queryByRole('img')).not.toBeInTheDocument();

    const withdrawDetailBtn = within(withdrawRow).getByRole('button', { name: 'Xem chi tiết' });
    const withdrawReleaseBtn = within(withdrawRow).getByRole('button', { name: 'Nhả việc' });
    const withdrawApproveBtn = within(withdrawRow).getByRole('button', { name: 'Duyệt yêu cầu' });
    expect(withdrawDetailBtn.closest('td')).not.toBe(withdrawReleaseBtn.closest('td'));
    expect(withdrawReleaseBtn.closest('td')).toBe(withdrawApproveBtn.closest('td'));
    [withdrawReleaseBtn, withdrawApproveBtn].forEach((el) => {
      expect(el.className).toContain('h-8');
      expect(el.className).toContain('px-3');
      expect(el.className).toContain('text-xs');
      expect(el.className).toContain('font-semibold');
      expect(el.className).toContain('whitespace-nowrap');
      expect(el.className).toContain('shrink-0');
    });
  });
});

describe('Design Tokens: Button & Badge components', () => {
  it('Button adheres to 12px border-radius (rounded-xl) and correct color hierarchy', () => {
    const { rerender } = render(<Button variant="primary" size="sm">Primary SM</Button>);
    let btn = screen.getByRole('button', { name: 'Primary SM' });
    expect(btn.className).toContain('rounded-xl');
    expect(btn.className).toContain('bg-[#006B2C]');
    expect(btn.className).toContain('text-white');
    expect(btn.className).toContain('hover:bg-[#005523]');

    rerender(<Button variant="outline" size="md">Outline MD</Button>);
    btn = screen.getByRole('button', { name: 'Outline MD' });
    expect(btn.className).toContain('rounded-xl');
    expect(btn.className).toContain('border-[#DDE5D9]');
    expect(btn.className).toContain('bg-white');
    expect(btn.className).toContain('text-[#1F2A37]');
    expect(btn.className).toContain('hover:bg-[#F6F9F4]');
    expect(btn.className).toContain('hover:border-[#006B2C]');

    rerender(<Button variant="danger">Danger</Button>);
    btn = screen.getByRole('button', { name: 'Danger' });
    expect(btn.className).toContain('rounded-xl');
    expect(btn.className).toContain('bg-[#D92D20]');
    expect(btn.className).toContain('text-white');
    expect(btn.className).toContain('hover:bg-[#B42318]');
  });

  it('Badge adheres to fully rounded chip (rounded-full) and soft pastel warning tokens', () => {
    const { rerender } = render(<Badge variant="warning">Cần xử lý</Badge>);
    let badge = screen.getByText('Cần xử lý');
    expect(badge.className).toContain('rounded-full');
    expect(badge.className).toContain('bg-[#FFFAEB]');
    expect(badge.className).toContain('text-[#B54708]');

    rerender(<Badge variant="secondary">Điểm nhấn</Badge>);
    badge = screen.getByText('Điểm nhấn');
    expect(badge.className).toContain('rounded-full');
    expect(badge.className).toContain('bg-[#FFFAEB]');
    expect(badge.className).toContain('text-[#B54708]');
  });
});

