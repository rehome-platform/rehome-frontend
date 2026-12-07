import React from 'react';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

const { mockAdminApi } = vi.hoisted(() => ({
  mockAdminApi: {
    getBanPreview: vi.fn(),
    banAccount: vi.fn(),
    unbanAccount: vi.fn(),
    getBanProposals: vi.fn(),
    getAccounts: vi.fn(),
    getOrganizationViolationAuditLogs: vi.fn(),
    getViolationReportDetail: vi.fn(),
  },
}));

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-01', accountId: 'mod-01', warehouseId: 'wh-main', role: 'moderator', fullName: 'Mod A' },
    isAuthenticated: true,
  }),
}));

vi.mock('../../../src/features/admin/services/adminApi.js', () => ({
  default: mockAdminApi,
}));

import { API_BASE_URL, API_ENDPOINTS } from '../../../src/configs/api.config.js';
import { Phase2Provider } from '../../../src/features/moderator/hooks/warehouseHooks.jsx';
import ReturnShipBackDetailPage from '../../../src/features/moderator/pages/ReturnShipBackDetailPage.jsx';
import { ReturnOutcomeDialog } from '../../../src/features/moderator/components/returns/ReturnSections.jsx';
import { returnService } from '../../../src/features/moderator/services/returnApi.js';
import AdminAccountsView from '../../../src/features/admin/components/AdminAccountsView.jsx';
import AdminBanProposalsView from '../../../src/features/admin/components/AdminBanProposalsView.jsx';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
afterAll(() => server.close());

beforeEach(() => {
  server.resetHandlers();
  server.use(
    http.get(`${API_BASE_URL}/orders/:id`, ({ params }) =>
      HttpResponse.json({
        result: { id: params.id, orderNo: 'OD-2026-000777', items: [] },
        isSuccess: true,
        statusCode: 200,
      }),
    ),
  );
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderShipBack(returnId) {
  return render(
    <MemoryRouter initialEntries={[`/moderator/returns/ship-back/${returnId}`]}>
      <ToastProvider>
        <Phase2Provider scope={{ userId: 'mod-01', warehouseId: 'wh-main' }}>
          <Routes>
            <Route path="/moderator/returns/ship-back/:returnId" element={<ReturnShipBackDetailPage />} />
          </Routes>
        </Phase2Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function detailHandler(returnId, shipBackStatus, extra = {}) {
  return http.get(`${API_BASE_URL}/return-requests/${returnId}/detail`, () =>
    HttpResponse.json({
      result: {
        id: returnId,
        orderId: `ord-${returnId}`,
        orderNo: 'OD-2026-000777',
        status: 'INVALID',
        invalidReturnChoice: 'SHIP_BACK',
        shipBackStatus,
        sku: 'HCM-AK-000777',
        productName: 'Áo khoác W34',
        packingPhotoUrls: ['https://cdn.rehome.vn/a.jpg'],
        shipBackRecipientName: 'Nguyễn Văn B',
        shipBackPhone: '0988777666',
        shipBackFee: 35000,
        shipBackPaymentMethod: 'VNPAY',
        ...extra,
      },
      isSuccess: true,
      statusCode: 200,
    }),
  );
}

describe('W34: ship-back button only enabled when shipBackStatus === PAID', () => {
  it('shows "Chờ người mua trả phí" and keeps the button disabled when fee is not paid', async () => {
    const returnId = 'rr-w34-unpaid';
    let shipCalls = 0;
    let reshipCalls = 0;
    server.use(
      detailHandler(returnId, 'AWAITING_PAYMENT'),
      http.post(`${API_BASE_URL}/return-requests/${returnId}/ship-back/ship`, () => {
        shipCalls += 1;
        return HttpResponse.json({ result: {}, isSuccess: true, statusCode: 200 });
      }),
      http.post(`${API_BASE_URL}/return-requests/${returnId}/reshipment`, () => {
        reshipCalls += 1;
        return HttpResponse.json({ result: {}, isSuccess: true, statusCode: 200 });
      }),
    );

    renderShipBack(returnId);

    expect(await screen.findByText('Chờ người mua trả phí')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Tạo vận đơn GHN' });
    fireEvent.click(screen.getByLabelText('Đã kiểm Mã hàng hóa'));
    fireEvent.click(screen.getByLabelText('Đã đóng gói'));
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 50));
    expect(shipCalls).toBe(0);
    expect(reshipCalls).toBe(0);
  });

  it('does not enable the button from shipBackPaidAt alone', async () => {
    const returnId = 'rr-w34-paidat';
    server.use(detailHandler(returnId, 'AWAITING_PAYMENT', { shipBackPaidAt: '2026-11-27T04:30:00Z' }));
    renderShipBack(returnId);
    await screen.findByText('Chờ người mua trả phí');
    fireEvent.click(screen.getByLabelText('Đã kiểm Mã hàng hóa'));
    fireEvent.click(screen.getByLabelText('Đã đóng gói'));
    expect(screen.getByRole('button', { name: 'Tạo vận đơn GHN' })).toBeDisabled();
  });

  it('calls POST /ship-back/ship once (never /reshipment) when PAID', async () => {
    const returnId = 'rr-w34-paid';
    let shipCalls = 0;
    let reshipCalls = 0;
    server.use(
      detailHandler(returnId, 'PAID', { shipBackPaidAt: '2026-11-27T04:30:00Z' }),
      http.post(`${API_BASE_URL}/return-requests/${returnId}/ship-back/ship`, () => {
        shipCalls += 1;
        return HttpResponse.json({
          result: {
            id: returnId,
            status: 'INVALID',
            shipBackStatus: 'SHIPPING',
            shipBackTrackingCode: 'GHN-W34-1',
            shipBackShippedAt: '2026-11-27T05:00:00Z',
          },
          isSuccess: true,
          statusCode: 200,
        });
      }),
      http.post(`${API_BASE_URL}/return-requests/${returnId}/reshipment`, () => {
        reshipCalls += 1;
        return HttpResponse.json({ result: {}, isSuccess: true, statusCode: 200 });
      }),
    );

    renderShipBack(returnId);
    await screen.findByText('HCM-AK-000777');
    expect(screen.queryByText('Chờ người mua trả phí')).toBeNull();

    fireEvent.click(screen.getByLabelText('Đã kiểm Mã hàng hóa'));
    fireEvent.click(screen.getByLabelText('Đã đóng gói'));
    const btn = screen.getByRole('button', { name: 'Tạo vận đơn GHN' });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);

    await waitFor(() => expect(shipCalls).toBe(1));
    expect(reshipCalls).toBe(0);
  });

  it('removes returnService.createReshipment', () => {
    expect(returnService.createReshipment).toBeUndefined();
  });
});

describe('W35: ban preview uses BE message + effects and respects canBan', () => {
  const account = {
    id: 'acc-1',
    name: 'Quỹ Từ Thiện ABC',
    email: 'abc@org.vn',
    phone: '0901234567',
    role: 'ORGANIZATION',
    status: 'ACTIVE',
    initials: 'QT',
    joined: '01/11/2026',
  };

  async function openLockModal() {
    render(
      <MemoryRouter>
        <AdminAccountsView remoteAccounts={[account]} onBanAccount={vi.fn()} onUnbanAccount={vi.fn()} />
      </MemoryRouter>,
    );
    const menuBtn = screen
      .getAllByRole('button')
      .find((b) => b.textContent.includes('more_vert') || b.getAttribute('title') === 'Thao tác');
    if (menuBtn) fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText(/Khóa tài khoản/i));
  }

  it('renders message and effects, no zero-count text', async () => {
    mockAdminApi.getBanPreview.mockResolvedValue({
      canBan: true,
      message: 'Tài khoản sẽ bị khóa W35.',
      effects: ['Hiệu ứng một.', 'Hiệu ứng hai.'],
    });
    await openLockModal();
    expect(await screen.findByText('Tài khoản sẽ bị khóa W35.')).toBeInTheDocument();
    expect(screen.getByText('Hiệu ứng một.').tagName).toBe('LI');
    expect(screen.getByText('Hiệu ứng hai.').tagName).toBe('LI');
    expect(screen.queryByText(/0 báo cáo/)).toBeNull();
    expect(screen.queryByText(/Sẽ tự đóng/)).toBeNull();
  });

  it('disables confirm when canBan === false', async () => {
    mockAdminApi.getBanPreview.mockResolvedValue({
      canBan: false,
      message: 'Không thể khóa tài khoản này.',
      effects: [],
    });
    await openLockModal();
    expect(await screen.findByText('Không thể khóa tài khoản này.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác nhận khóa/i })).toBeDisabled();
  });

  it('keeps fallback text and enabled button when the preview API fails', async () => {
    mockAdminApi.getBanPreview.mockRejectedValue(new Error('boom'));
    await openLockModal();
    expect(await screen.findByText(/Các báo cáo đang chờ liên quan đến tổ chức/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác nhận khóa/i })).toBeEnabled();
  });

  it('AdminBanProposalsView shows BE message + effects, locks confirm when canBan === false, and keeps fallback on API error', async () => {
    mockAdminApi.getBanProposals.mockResolvedValue({
      content: [
        {
          id: 'aud-w35-1',
          actorName: 'Mod W35',
          actorEmail: 'mod@rehome.vn',
          actionType: 'VIOLATION_RESOLVE_PROPOSE_BAN',
          targetType: 'ORGANIZATION_ACCOUNT',
          targetId: 'org-w35-1',
          detail: { reason: 'Vi phạm cộng đồng W35', closedReportCount: 2 },
          createdAt: '2026-11-30T08:00:00Z',
        },
      ],
    });
    mockAdminApi.getAccounts.mockResolvedValue({
      content: [
        {
          accountId: 'org-w35-1',
          fullName: 'Tổ Chức W35',
          email: 'w35@org.vn',
          phone: '0909888777',
          role: 'ORGANIZATION',
          status: 'ACTIVE',
        },
      ],
    });
    mockAdminApi.getOrganizationViolationAuditLogs.mockResolvedValue([]);
    mockAdminApi.getViolationReportDetail.mockResolvedValue(null);

    const openProposalBanModal = async () => {
      const view = render(
        <MemoryRouter>
          <ToastProvider>
            <AdminBanProposalsView />
          </ToastProvider>
        </MemoryRouter>,
      );
      expect(await screen.findByText('Tổ Chức W35')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết/i }));
      fireEvent.click(await screen.findByRole('button', { name: /Khóa tài khoản ngay/i }));
      return view;
    };

    // Case 1: BE message + effects with canBan: true
    mockAdminApi.getBanPreview.mockResolvedValueOnce({
      canBan: true,
      message: 'Khóa tổ chức W35 từ đề xuất.',
      effects: ['Thu hồi phiên.', 'Tạm giữ quyên góp.'],
    });
    const v1 = await openProposalBanModal();
    expect(await screen.findByText('Khóa tổ chức W35 từ đề xuất.')).toBeInTheDocument();
    expect(screen.getByText('Thu hồi phiên.')).toBeInTheDocument();
    expect(screen.getByText('Tạm giữ quyên góp.')).toBeInTheDocument();
    expect(screen.queryByText(/0 báo cáo/)).toBeNull();
    expect(screen.getByRole('button', { name: /Xác nhận Khóa/i })).toBeEnabled();
    v1.unmount();

    // Case 2: canBan === false disables confirm button
    mockAdminApi.getBanPreview.mockResolvedValueOnce({
      canBan: false,
      message: 'Tài khoản đã bị khóa trước đó.',
      effects: [],
    });
    const v2 = await openProposalBanModal();
    expect(await screen.findByText('Tài khoản đã bị khóa trước đó.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác nhận Khóa/i })).toBeDisabled();
    v2.unmount();

    // Case 3: API error keeps fallback text & enabled button
    mockAdminApi.getBanPreview.mockRejectedValueOnce(new Error('network error'));
    const v3 = await openProposalBanModal();
    expect(await screen.findByText(/Các báo cáo đang chờ liên quan đến tổ chức/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác nhận Khóa/i })).toBeEnabled();
    v3.unmount();
  });

  it('adminApi.getBanPreview maps BE response to canBan, message, effects without legacy count fields', async () => {
    const { adminApi: realAdminApi } = await vi.importActual('../../../src/features/admin/services/adminApi.js');
    server.use(
      http.get(`${API_BASE_URL}/api/admin/accounts/acc-real-1/ban-preview`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            accountId: 'acc-real-1',
            role: 'ORGANIZATION',
            status: 'ACTIVE',
            canBan: true,
            message: '  Tài khoản sẽ bị khóa.  ',
            effects: [' Ẩn chiến dịch. ', '', '  Tạm giữ quyên góp.'],
          },
        }),
      ),
    );
    const preview = await realAdminApi.getBanPreview('acc-real-1');
    expect(preview).toEqual({
      accountId: 'acc-real-1',
      role: 'ORGANIZATION',
      status: 'ACTIVE',
      canBan: true,
      message: 'Tài khoản sẽ bị khóa.',
      effects: ['Ẩn chiến dịch.', 'Tạm giữ quyên góp.'],
    });
    expect(preview.pendingReportCount).toBeUndefined();
    expect(preview.pendingPickupDonationCount).toBeUndefined();
  });
});

describe('W36: outcome dialog only offers RELIST', () => {
  it('hides RETURN_TO_SELLER and DISCARD options and confirms RELIST', () => {
    const onConfirm = vi.fn();
    render(
      <ReturnOutcomeDialog
        isOutcomeModalOpen
        setIsOutcomeModalOpen={() => {}}
        selectedItem={{
          code: 'YC-1',
          sku: 'SKU-1',
          itemName: 'Túi',
          amount: 100000,
          consignPrice: 100000,
          commissionRate: 0.1,
          currentTerm: 1,
          daysIntoTerm: 5,
          termLengthDays: 30,
          stockInPhotos: [],
        }}
        handleConfirmOutcome={onConfirm}
      />,
    );
    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận xử lý' });
    expect(confirmBtn).toBeDisabled();
    expect(screen.getByText(/Đăng bán lại \(Đăng bán liền\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Hoàn trả cho người ký gửi/i)).toBeNull();
    expect(screen.queryByText(/Loại bỏ \/ Tiêu hủy/i)).toBeNull();

    fireEvent.click(screen.getByText(/Đăng bán lại \(Đăng bán liền\)/i));
    expect(screen.getByText('NẾU ĐĂNG BÁN LẠI')).toBeInTheDocument();
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith('RELIST');
  });

  it('returnService.applyItemAction sends exact { action } payload', async () => {
    const payloads = [];
    server.use(
      http.post(`${API_BASE_URL}${API_ENDPOINTS.MODERATOR.RETURN_ITEM_ACTION('ret-http-36')}`, async ({ request }) => {
        const body = await request.json();
        payloads.push(body);
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { id: 'ret-http-36', status: 'VALID', itemAction: body.action },
        });
      }),
    );

    const resRelist = await returnService.applyItemAction('ret-http-36', 'RELIST');
    expect(resRelist.itemAction).toBe('RELIST');
    expect(payloads).toEqual([{ action: 'RELIST' }]);
  });

  it('U67: resolveValid(degraded) and applyItemAction(DEGRADED) send exact B49 payloads', async () => {
    const resolvePayloads = [];
    const itemActionPayloads = [];
    server.use(
      http.post(`${API_BASE_URL}${API_ENDPOINTS.MODERATOR.RESOLVE_RETURN('ret-u67-1')}`, async ({ request }) => {
        const body = await request.json();
        resolvePayloads.push(body);
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { id: 'ret-u67-1', status: 'VALID', degraded: true },
        });
      }),
      http.post(`${API_BASE_URL}${API_ENDPOINTS.MODERATOR.RETURN_ITEM_ACTION('ret-u67-2')}`, async ({ request }) => {
        const body = await request.json();
        itemActionPayloads.push(body);
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { id: 'ret-u67-2', status: 'VALID', itemAction: 'DEGRADED', degraded: true },
        });
      }),
    );

    const photos = ['https://cdn.rehome.vn/dmg1.jpg', 'https://cdn.rehome.vn/dmg2.jpg'];
    await returnService.resolveValid('ret-u67-1', undefined, {
      degraded: true,
      evidenceImageUrls: photos,
      conditionNote: 'Rách bao bì và gãy khóa',
    });
    expect(resolvePayloads).toEqual([
      {
        resolution: 'VALID',
        degraded: true,
        evidenceImageUrls: photos,
        conditionNote: 'Rách bao bì và gãy khóa',
        resolutionNote: 'Rách bao bì và gãy khóa',
      },
    ]);

    await returnService.applyItemAction('ret-u67-2', 'DEGRADED', {
      evidenceImageUrls: photos,
      conditionNote: 'Phát hiện lỗi sờn rách sau hoàn',
    });
    expect(itemActionPayloads).toEqual([
      {
        action: 'DEGRADED',
        evidenceImageUrls: photos,
        conditionNote: 'Phát hiện lỗi sờn rách sau hoàn',
      },
    ]);
  });
});
