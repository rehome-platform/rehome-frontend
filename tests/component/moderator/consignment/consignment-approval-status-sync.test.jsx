import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ConsignmentDetailPage from '../../../../src/features/moderator/pages/ConsignmentDetailPage.jsx';
import ConsignmentListPage from '../../../../src/features/moderator/pages/ConsignmentListPage.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import AuthContext from '../../../../src/context/AuthContext.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import { consignmentService, queueService } from '../../../../src/features/moderator/services/warehouseApi.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

const modAuth = {
  isAuthenticated: true,
  user: {
    id: 'mod-w31',
    accountId: 'mod-w31',
    role: 'moderator',
    warehouseId: 'wh-1',
    warehouseName: 'Điểm ký gửi Quận 1',
    fullName: 'Moderator W31',
  },
  logout: vi.fn(),
};

describe('W31: Consignment form status updates immediately after approve/reject without reverting to stale route state', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('immediately switches status from Chờ duyệt to Đã duyệt when approving a form opened with stale location.state', async () => {
    const stalePendingForm = {
      id: 'form-w31-1',
      formId: 'form-w31-1',
      name: 'Áo sơ mi linen trắng',
      productName: 'Áo sơ mi linen trắng',
      status: 'PENDING',
      allowedActions: ['APPROVE', 'REJECT'],
      claimedBy: 'mod-w31',
      desiredPrice: 400000,
    };

    vi.spyOn(consignmentService, 'read').mockResolvedValue(stalePendingForm);
    vi.spyOn(queueService, 'approve').mockResolvedValue({
      id: 'form-w31-1',
      status: 'APPROVED',
      bringInDeadline: '2026-12-07T00:00:00Z',
    });

    render(
      <MemoryRouter
        initialEntries={[
          { pathname: '/moderator/consignments/form-w31-1', state: { form: stalePendingForm } },
        ]}
      >
        <AuthContext.Provider value={modAuth}>
          <ToastProvider>
            <Phase2Provider>
              <Routes>
                <Route path="/moderator/consignments/:formId" element={<ConsignmentDetailPage />} />
              </Routes>
            </Phase2Provider>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Chờ duyệt')).toBeInTheDocument();
    const approveBtn = screen.getByRole('button', { name: /Duyệt form/i });
    fireEvent.click(approveBtn);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Duyệt form' }));

    expect(await screen.findByText(/Đã duyệt form ký gửi thành công/i)).toBeInTheDocument();
    expect(screen.getByText('Đã duyệt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Duyệt form/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Quay lại danh sách form \(Đã duyệt, chờ mang đến\)/i)).toBeInTheDocument();
  });

  it('evicts stale consignments list cache on approve so navigating back loads updated list', async () => {
    let approved = false;
    const pendingItem = {
      id: 'form-w31-2',
      formId: 'form-w31-2',
      name: 'Túi tote canvas',
      productName: 'Túi tote canvas',
      status: 'PENDING',
      resumeStep: 'REVIEW_FORM',
      allowedActions: ['APPROVE', 'REJECT'],
      claimedBy: 'mod-w31',
      desiredPrice: 250000,
    };

    const listSpy = vi.spyOn(consignmentService, 'listForms').mockImplementation(async ({ status }) => {
      if (status === 'PENDING') {
        return { items: approved ? [] : [pendingItem], content: approved ? [] : [pendingItem], totalPages: 1 };
      }
      if (status === 'APPROVED') {
        const next = { ...pendingItem, status: 'APPROVED', resumeStep: 'START_INSPECTION' };
        return { items: approved ? [next] : [], content: approved ? [next] : [], totalPages: 1 };
      }
      return { items: [], content: [], totalPages: 1 };
    });
    vi.spyOn(consignmentService, 'read').mockResolvedValue(pendingItem);
    vi.spyOn(queueService, 'approve').mockImplementation(async () => {
      approved = true;
      return { id: 'form-w31-2', status: 'APPROVED', bringInDeadline: '2026-12-08T00:00:00Z' };
    });

    render(
      <MemoryRouter initialEntries={['/moderator/consignments?status=PENDING']}>
        <AuthContext.Provider value={modAuth}>
          <ToastProvider>
            <Phase2Provider>
              <Routes>
                <Route path="/moderator/consignments" element={<ConsignmentListPage />} />
                <Route path="/moderator/consignments/:formId" element={<ConsignmentDetailPage />} />
              </Routes>
            </Phase2Provider>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Túi tote canvas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Mở duyệt' }));

    const approveBtn = await screen.findByRole('button', { name: /Duyệt form/i });
    fireEvent.click(approveBtn);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Duyệt form' }));

    const backLink = await screen.findByRole('link', { name: /Quay lại danh sách form \(Đã duyệt, chờ mang đến\)/i });
    fireEvent.click(backLink);

    expect(await screen.findByText('Túi tote canvas')).toBeInTheDocument();
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'APPROVED' }), expect.anything());
    });
  });
});
