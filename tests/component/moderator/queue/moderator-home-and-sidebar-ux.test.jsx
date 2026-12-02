import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ModeratorLayout from '../../../../src/layouts/ModeratorLayout.jsx';
import WarehouseHomePage from '../../../../src/features/moderator/pages/WarehouseHomePage.jsx';
import {
  endTermService,
  inventoryService,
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
            <Routes>
              <Route path="/moderator" element={ui} />
              <Route path="/moderator/end-of-term" element={ui} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('Moderator Home & Sidebar UX (U1, U2, U3)', () => {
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
});
