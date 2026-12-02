import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import {
  endTermService,
  queueService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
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

function renderWithApp(ui, initialEntry = '/moderator/queue') {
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
              <Route path="/moderator/queue" element={ui} />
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

describe('Queue Grouping, Claim & Quick Detail Popup UX (U4, U5, U6, U16)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
