import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { API_BASE_URL } from '../../../src/configs/api.config.js';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';
import AdminBanProposalsView from '../../../src/features/admin/components/AdminBanProposalsView.jsx';
import AdminAccountsPage from '../../../src/features/admin/pages/AdminAccountsPage.jsx';

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', fullName: 'Quản trị viên', email: 'admin@rehome.vn', role: 'admin' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('W22: Ban suggestion dismissal persists on backend (B15)', () => {
  it('calls POST /ban-suggestions/{accountId}/dismiss in AdminBanProposalsView and reads banSuggestionDismissed from BE without localStorage', async () => {
    const accountId = '33333333-3333-4333-8333-333333333333';
    let dismissedOnBe = false;
    let dismissCalls = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/admin/audit-logs`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            content: [
              {
                id: 'aud-w22-1',
                actorName: 'Mod A',
                actorRole: 'MODERATOR',
                actionType: 'VIOLATION_RESOLVE_PROPOSE_BAN',
                targetType: 'ORGANIZATION_ACCOUNT',
                targetId: accountId,
                detail: { reason: 'Vi phạm quy chế chiến dịch', closedReportCount: 3 },
                createdAt: '2026-11-30T03:00:00Z',
              },
            ],
            totalElements: 1,
            totalPages: 1,
          },
        }),
      ),
      http.get(`${API_BASE_URL}/api/admin/accounts`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            content: [
              {
                accountId,
                fullName: 'Quỹ Tình Thương W22',
                email: 'w22@org.vn',
                phone: '0909000111',
                role: 'ORGANIZATION',
                status: 'ACTIVE',
                banSuggestionDismissed: dismissedOnBe,
                banSuggestionDismissedAt: dismissedOnBe ? '2026-11-30T05:00:00Z' : null,
                createdAt: '2026-01-01T00:00:00Z',
              },
            ],
            totalElements: 1,
            totalPages: 1,
          },
        }),
      ),
      http.post(`${API_BASE_URL}/ban-suggestions/${accountId}/dismiss`, () => {
        dismissCalls += 1;
        dismissedOnBe = true;
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { accountId, dismissed: true, dismissedAt: '2026-11-30T05:00:00Z', dismissedBy: 'admin-1' },
        });
      }),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminBanProposalsView />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Quỹ Tình Thương W22')).toBeInTheDocument();
    const row = screen.getByText('Quỹ Tình Thương W22').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /Xem chi tiết/i }));

    const dismissBtn = await screen.findByRole('button', { name: 'Bỏ qua đề xuất' });
    fireEvent.click(dismissBtn);
    const dismissDialog = await screen.findByRole('dialog');
    fireEvent.click(within(dismissDialog).getByRole('button', { name: 'Bỏ qua đề xuất' }));

    await waitFor(() => expect(dismissCalls).toBe(1));
    expect(localStorage.getItem('rehome_admin_dismissed_ban_proposals')).toBeNull();

    // After reload from BE, item moves out of PENDING into DISMISSED
    await waitFor(() => {
      expect(screen.getByText(/Không có đề xuất khóa tài khoản nào trong mục này/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Đã bỏ qua/i }));
    expect((await screen.findAllByText('Quỹ Tình Thương W22')).length).toBeGreaterThan(0);
  });

  it('calls POST /ban-suggestions/{accountId}/dismiss in AdminAccountsPage banner and hides dismissed proposals on reload', async () => {
    const accountId = '44444444-4444-4444-8444-444444444444';
    let dismissedOnBe = false;

    server.use(
      http.get(`${API_BASE_URL}/api/admin/accounts`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            content: [
              {
                accountId,
                fullName: 'Tổ Chức W22 Banner',
                email: 'banner@org.vn',
                role: 'ORGANIZATION',
                status: 'ACTIVE',
                banSuggestionDismissed: dismissedOnBe,
                createdAt: '2026-01-01T00:00:00Z',
              },
            ],
            totalElements: 1,
            totalPages: 1,
          },
        }),
      ),
      http.get(`${API_BASE_URL}/api/admin/audit-logs`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            content: [
              {
                id: 'aud-w22-2',
                actorName: 'Mod B',
                actionType: 'VIOLATION_RESOLVE_PROPOSE_BAN',
                targetType: 'ORGANIZATION_ACCOUNT',
                targetId: accountId,
                detail: { reason: 'Quảng cáo sai lệch', closedReportCount: 2 },
                createdAt: '2026-11-30T03:00:00Z',
              },
            ],
          },
        }),
      ),
      http.post(`${API_BASE_URL}/ban-suggestions/${accountId}/dismiss`, () => {
        dismissedOnBe = true;
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { accountId, dismissed: true },
        });
      }),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminAccountsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Đề xuất khóa tài khoản từ Moderator/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua đề xuất' }));
    const dismissDialog = await screen.findByRole('dialog');
    fireEvent.click(within(dismissDialog).getByRole('button', { name: 'Bỏ qua đề xuất' }));

    await waitFor(() => {
      expect(screen.queryByText(/Đề xuất khóa tài khoản từ Moderator/i)).not.toBeInTheDocument();
    });
    expect(dismissedOnBe).toBe(true);
    expect(localStorage.getItem('rehome_admin_dismissed_ban_proposals')).toBeNull();
  });
});
