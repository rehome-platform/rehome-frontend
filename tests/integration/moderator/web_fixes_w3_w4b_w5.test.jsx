import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { API_BASE_URL } from '../../../src/configs/api.config.js';
import { Phase2Provider } from '../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';
import CounterPage from '../../../src/features/moderator/pages/CounterPage.jsx';
import PackingOrdersPage from '../../../src/features/moderator/pages/PackingOrdersPage.jsx';
import ReturnShipBackDetailPage from '../../../src/features/moderator/pages/ReturnShipBackDetailPage.jsx';
import { ReturnReviewDecision } from '../../../src/features/moderator/components/returns/ReturnSections.jsx';
import { counterService, queueService } from '../../../src/features/moderator/services/warehouseApi.js';
import returnService, { mapReturnItem } from '../../../src/features/moderator/services/returnApi.js';

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-1', accountId: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1', warehouseName: 'Kho Q7' },
  }),
}));

vi.mock('../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

function Wrapper({ initialEntries = ['/'], children }) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <Phase2Provider>{children}</Phase2Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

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

describe('W3: Counter identity confirmation reads status from backend across F5', () => {
  const member = {
    memberId: 'mem-w3-1',
    memberCode: 'MB-W3001',
    fullName: 'Nguyễn Văn F5',
    phone: '0901234567',
    lastWarehouseVisit: '2026-11-30T01:00:00Z',
  };

  it('restores confirmed state on reload purely from BE identityConfirmed=true without browser storage', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityConfirmedAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
      identityExpiresAt: new Date(Date.now() + 13 * 60 * 1000).toISOString(),
      identityConfirmedBy: 'mod-1',
      pendingForms: [{ id: 'form-w3', productName: 'Áo sơ mi linen', status: 'APPROVED' }],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
    });

    render(
      <Wrapper initialEntries={['/moderator/counter?memberCode=MB-W3001']}>
        <CounterPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Đã xác nhận danh tính')).toBeInTheDocument();
    expect(screen.getByText('Áo sơ mi linen')).toBeInTheDocument();
    expect(JSON.stringify(localStorage)).not.toContain('identityConfirmed');
    expect(JSON.stringify(sessionStorage)).not.toContain('identityConfirmed');
  });

  it('requires re-confirmation when BE returns identityConfirmed=false even if lastWarehouseVisit is recent', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: false,
      identityConfirmedAt: null,
      identityExpiresAt: null,
      identityConfirmedBy: null,
      pendingForms: [{ id: 'form-w3', productName: 'Áo sơ mi linen', status: 'APPROVED' }],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
    });

    render(
      <Wrapper initialEntries={['/moderator/counter?memberCode=MB-W3001']}>
        <CounterPage />
      </Wrapper>,
    );

    expect(await screen.findByRole('button', { name: 'Tôi đã đối chiếu đúng Member' })).toBeInTheDocument();
    expect(screen.queryByText('Đã xác nhận danh tính')).not.toBeInTheDocument();
    expect(screen.queryByText('Áo sơ mi linen')).not.toBeInTheDocument();
  });
});

describe('W4b: Packing Work tab retains PACKED orders awaiting GHN handover', () => {
  it('renders PACKED badge and Bàn giao GHN action for claimed PACKED orders', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'q-pack-1',
        orderId: 'ord-packed-1',
        orderNo: 'OD-2026-PACKED01',
        buyerName: 'Trần Minh',
        itemCount: 2,
        orderCreatedAt: '2026-11-30T03:00:00Z',
        waitingMinutes: 15,
        claimedBy: 'mod-1',
        status: 'PACKED',
        type: 'PACKING',
      },
      {
        queueId: 'q-pack-2',
        orderId: 'ord-packing-2',
        orderNo: 'OD-2026-PACKING02',
        buyerName: 'Lê Hoa',
        itemCount: 1,
        orderCreatedAt: '2026-11-30T03:10:00Z',
        waitingMinutes: 5,
        claimedBy: 'mod-1',
        status: 'PACKING',
        type: 'PACKING',
      },
    ]);

    render(
      <Wrapper initialEntries={['/moderator/packing']}>
        <PackingOrdersPage />
      </Wrapper>,
    );

    expect(await screen.findByText('OD-2026-PACKED01')).toBeInTheDocument();
    expect(screen.getByText('Đã đóng gói · Chờ bàn giao GHN')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bàn giao GHN' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở đơn' })).toBeInTheDocument();
    expect(screen.getByText(/1 chờ bàn giao GHN/i)).toBeInTheDocument();
  });
});

describe('W5: Return shipment & reshipment label APIs (B1)', () => {
  it('calls GET /return-requests/{id}/reshipment-label with selected size on ReturnShipBackDetailPage', async () => {
    const returnId = 'rr-w5-label';
    let requestedSize = null;
    server.use(
      http.get(`${API_BASE_URL}/return-requests/${returnId}/detail`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            id: returnId,
            orderId: 'ord-w5-1',
            orderNo: 'OD-2026-W5001',
            sku: 'Q7-AK-005',
            productName: 'Áo len cổ lọ',
            status: 'INVALID',
            invalidReturnChoice: 'SHIP_BACK',
            shipBackStatus: 'SHIPPING',
            shipBackPaymentMethod: 'GHN_RECIPIENT',
            shipBackTrackingCode: 'GHN-RSB-999',
          },
        }),
      ),
      http.get(`${API_BASE_URL}/orders/ord-w5-1`, () =>
        HttpResponse.json({ isSuccess: true, statusCode: 200, result: { id: 'ord-w5-1', orderNo: 'OD-2026-W5001', items: [] } }),
      ),
      http.get(`${API_BASE_URL}/return-requests/${returnId}/reshipment-label`, ({ request }) => {
        requestedSize = new URL(request.url).searchParams.get('size');
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            id: returnId,
            ghnTrackingCode: 'GHN-RSB-999',
            size: requestedSize,
            printUrl: `https://dev-online-gateway.ghn.vn/print?size=${requestedSize}`,
          },
        });
      }),
    );

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <Wrapper initialEntries={[`/moderator/returns/ship-back/${returnId}`]}>
        <Routes>
          <Route path="/moderator/returns/ship-back/:returnId" element={<ReturnShipBackDetailPage />} />
        </Routes>
      </Wrapper>,
    );

    expect(await screen.findByText('GHN-RSB-999')).toBeInTheDocument();
    expect(screen.getByText('Người nhận trả cước GHN')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Khổ nhãn GHN'), { target: { value: '80x80' } });
    fireEvent.click(screen.getByRole('button', { name: 'In nhãn GHN' }));

    await waitFor(() => {
      expect(requestedSize).toBe('80x80');
      expect(openSpy).toHaveBeenCalledWith(
        'https://dev-online-gateway.ghn.vn/print?size=80x80',
        '_blank',
        'noopener,noreferrer',
      );
    });
  });

  it('calls GET /return-requests/{id}/shipment-label and reshipment-label from ReturnReviewDecision', async () => {
    const shipmentSpy = vi.spyOn(returnService, 'shipmentLabel').mockResolvedValue({
      id: 'rr-w5-2',
      ghnTrackingCode: 'GHN-RET-111',
      size: 'A5',
      printUrl: 'https://dev-online-gateway.ghn.vn/a5/return-111',
    });
    const reshipLabelSpy = vi.spyOn(returnService, 'shipBackLabel').mockResolvedValue({
      id: 'rr-w5-2',
      ghnTrackingCode: 'GHN-RSB-222',
      size: 'A5',
      printUrl: 'https://dev-online-gateway.ghn.vn/a5/reship-222',
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const item = mapReturnItem({
      id: 'rr-w5-2',
      orderId: 'ord-w5-2',
      orderNo: 'OD-2026-W5002',
      status: 'INVALID',
      ghnReturnTrackingCode: 'GHN-RET-111',
      ghnFallbackUsed: false,
      invalidReturnChoice: 'SHIP_BACK',
      shipBackStatus: 'SHIPPING',
      shipBackTrackingCode: 'GHN-RSB-222',
      shipBackPaymentMethod: 'GHN_RECIPIENT',
    });

    render(
      <MemoryRouter>
        <ReturnReviewDecision selectedItem={item} />
      </MemoryRouter>,
    );

    const printButtons = screen.getAllByRole('button', { name: 'In nhãn GHN' });
    expect(printButtons).toHaveLength(2);

    fireEvent.click(printButtons[0]);
    await waitFor(() => {
      expect(shipmentSpy).toHaveBeenCalledWith('rr-w5-2', 'A5');
      expect(openSpy).toHaveBeenCalledWith('https://dev-online-gateway.ghn.vn/a5/return-111', '_blank', 'noopener,noreferrer');
    });

    fireEvent.click(printButtons[1]);
    await waitFor(() => {
      expect(reshipLabelSpy).toHaveBeenCalledWith('rr-w5-2', 'A5');
      expect(openSpy).toHaveBeenCalledWith('https://dev-online-gateway.ghn.vn/a5/reship-222', '_blank', 'noopener,noreferrer');
    });
  });
});
