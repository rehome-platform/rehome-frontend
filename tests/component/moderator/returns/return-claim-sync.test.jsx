import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import ToastContainer from '../../../../src/components/common/ToastContainer.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import ReturnProcessingPage from '../../../../src/features/moderator/pages/ReturnProcessingPage.jsx';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { API_ENDPOINTS } from '../../../../src/configs/api.config.js';
import baseApi from '../../../../src/services/baseApi.js';
import { Phase2Error } from '../../../../src/features/moderator/models/warehouseModel.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: {
      id: 'mod-ha-uuid',
      accountId: 'mod-ha-uuid',
      email: 'ha@rehome.vn',
      fullName: 'Phạm Thị Thu Hà',
      moderatorCode: 'MOD000001',
      warehouseId: 'wh-main',
      role: 'MODERATOR',
    },
    isAuthenticated: true,
  }),
}));

function renderReturnsPage(initialEntry = '/moderator/returns?id=ret-42') {
  return render(
    <ToastProvider>
      <ToastContainer />
      <Phase2Provider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/moderator/returns" element={<ReturnProcessingPage />} />
          </Routes>
        </MemoryRouter>
      </Phase2Provider>
    </ToastProvider>,
  );
}

describe('Return claim sync with /queues?type=RETURN (OD-2026-000042)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows owned claim banner and hides "Nhận việc" when GET /return-requests/{id} omits claimedBy but GET /queues?type=RETURN is claimed by current moderator', async () => {
    const rawReturn = {
      id: 'ret-42',
      orderId: 'ord-42',
      orderNo: 'OD-2026-000042',
      status: 'PENDING',
      reason: 'Hàng không đúng mô tả',
      buyerName: 'Nguyễn Văn Mua',
      sku: 'HCM-AT-000042',
      productName: 'Áo khoác kaki',
      queueItemId: 'q-ret-42',
      // Matches real backend ReturnRequestResponse: no claimedBy / claimedAt fields
    };

    vi.spyOn(baseApi, 'request').mockImplementation(async (config) => {
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURNS) {
        const status = config.params?.status;
        return {
          data: {
            isSuccess: true,
            result: {
              content: status ? [] : [rawReturn],
              totalElements: status ? 0 : 1,
              page: 0,
              totalPages: 1,
            },
          },
        };
      }
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURN_DETAIL('ret-42')) {
        return { data: { isSuccess: true, result: rawReturn } };
      }
      if (config.method === 'get' && config.url === '/orders/ord-42') {
        return { data: { isSuccess: true, result: { id: 'ord-42', orderNo: 'OD-2026-000042', items: [] } } };
      }
      if (config.method === 'get' && config.url === '/queues' && config.params?.type === 'RETURN') {
        return {
          data: {
            isSuccess: true,
            result: [
              {
                id: 'q-ret-42',
                type: 'RETURN',
                refId: 'ret-42',
                orderNo: 'OD-2026-000042',
                claimedBy: 'mod-ha-uuid',
                claimedAt: '2026-12-04T10:00:00Z',
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    });

    renderReturnsPage('/moderator/returns?id=ret-42');

    const banner = await screen.findByTestId('return-claim-banner');
    expect(banner.textContent).toContain('Bạn đang phụ trách yêu cầu trả hàng này.');
    expect(banner.textContent).not.toContain('Chưa có ai nhận');
    expect(screen.queryByRole('button', { name: 'Nhận việc' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhả việc' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Duyệt & tạo vận đơn trả/i })).not.toBeDisabled();
  });

  it('marks return as claimed by another moderator when GET /queues?type=RETURN reports another claimedBy', async () => {
    const rawReturn = {
      id: 'ret-43',
      orderId: 'ord-43',
      orderNo: 'OD-2026-000043',
      status: 'PENDING',
      reason: 'Rách đường may',
      buyerName: 'Trần Thị B',
      sku: 'HCM-AT-000043',
      productName: 'Đầm midi',
      queueItemId: 'q-ret-43',
    };

    vi.spyOn(baseApi, 'request').mockImplementation(async (config) => {
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURNS) {
        const status = config.params?.status;
        return {
          data: {
            isSuccess: true,
            result: { content: status ? [] : [rawReturn], totalElements: status ? 0 : 1, page: 0, totalPages: 1 },
          },
        };
      }
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURN_DETAIL('ret-43')) {
        return { data: { isSuccess: true, result: rawReturn } };
      }
      if (config.method === 'get' && config.url === '/orders/ord-43') {
        return { data: { isSuccess: true, result: { id: 'ord-43', orderNo: 'OD-2026-000043', items: [] } } };
      }
      if (config.method === 'get' && config.url === '/queues' && config.params?.type === 'RETURN') {
        return {
          data: {
            isSuccess: true,
            result: [
              {
                id: 'q-ret-43',
                type: 'RETURN',
                refId: 'ret-43',
                orderNo: 'OD-2026-000043',
                claimedBy: 'mod-other-uuid',
                claimedAt: '2026-12-04T10:00:00Z',
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    });

    renderReturnsPage('/moderator/returns?id=ret-43');

    const banner = await screen.findByTestId('return-claim-banner');
    expect(banner.textContent).toContain('Moderator khác đang phụ trách yêu cầu trả hàng này.');
    expect(screen.queryByRole('button', { name: 'Nhận việc' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nhả việc' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Duyệt & tạo vận đơn trả/i })).toBeDisabled();
  });

  it('transitions from unclaimed to owned immediately after clicking "Nhận việc" even when detail payload omits claimedBy', async () => {
    let claimedByState = null;
    const rawReturn = {
      id: 'ret-44',
      orderId: 'ord-44',
      orderNo: 'OD-2026-000044',
      status: 'PENDING',
      reason: 'Không giống ảnh',
      buyerName: 'Lê Văn C',
      sku: 'HCM-AT-000044',
      productName: 'Túi đeo vai',
      queueItemId: 'q-ret-44',
    };

    vi.spyOn(baseApi, 'request').mockImplementation(async (config) => {
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURNS) {
        const status = config.params?.status;
        return {
          data: {
            isSuccess: true,
            result: { content: status ? [] : [rawReturn], totalElements: status ? 0 : 1, page: 0, totalPages: 1 },
          },
        };
      }
      if (config.method === 'get' && config.url === API_ENDPOINTS.MODERATOR.RETURN_DETAIL('ret-44')) {
        return { data: { isSuccess: true, result: rawReturn } };
      }
      if (config.method === 'get' && config.url === '/orders/ord-44') {
        return { data: { isSuccess: true, result: { id: 'ord-44', orderNo: 'OD-2026-000044', items: [] } } };
      }
      if (config.method === 'get' && config.url === '/queues' && config.params?.type === 'RETURN') {
        return {
          data: {
            isSuccess: true,
            result: [
              {
                id: 'q-ret-44',
                type: 'RETURN',
                refId: 'ret-44',
                orderNo: 'OD-2026-000044',
                claimedBy: claimedByState,
                claimedAt: claimedByState ? '2026-12-04T10:15:00Z' : null,
              },
            ],
          },
        };
      }
      if (config.method === 'post' && config.url === '/queues/q-ret-44/claim') {
        claimedByState = 'mod-ha-uuid';
        return {
          data: {
            isSuccess: true,
            result: { id: 'q-ret-44', claimedBy: 'mod-ha-uuid', claimedAt: '2026-12-04T10:15:00Z' },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    });

    renderReturnsPage('/moderator/returns?id=ret-44');

    const claimBtn = await screen.findByRole('button', { name: 'Nhận việc' });
    fireEvent.click(claimBtn);

    await waitFor(() => {
      const banner = screen.getByTestId('return-claim-banner');
      expect(banner.textContent).toContain('Bạn đang phụ trách yêu cầu trả hàng này.');
    });
    expect(screen.queryByRole('button', { name: 'Nhận việc' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhả việc' })).toBeInTheDocument();
  });

  it('recovers cleanly without showing "Việc này đang do người khác xử lý" when stale claim returns 409 because current user already owns it', async () => {
    const unclaimedReturn = {
      id: 'ret-45',
      orderId: 'ord-45',
      orderNo: 'OD-2026-000045',
      status: 'PENDING_APPROVAL',
      rawStatus: 'PENDING',
      reason: 'Lỗi khóa kéo',
      buyerName: 'Phạm Văn D',
      sku: 'HCM-AT-000045',
      itemName: 'Balo vải',
      amount: 180000,
      queueItemId: 'q-ret-45',
      claimedBy: null,
    };
    const ownedReturn = { ...unclaimedReturn, claimedBy: 'mod-ha-uuid' };

    vi.spyOn(returnService, 'listForWorkspace')
      .mockResolvedValueOnce({ data: [unclaimedReturn] })
      .mockResolvedValue({ data: [ownedReturn] });
    vi.spyOn(returnService, 'detail')
      .mockResolvedValueOnce(unclaimedReturn)
      .mockResolvedValue(ownedReturn);
    vi.spyOn(queueService, 'claim').mockRejectedValue(
      new Phase2Error('ALREADY_CLAIMED: việc này đã được người khác nhận.', 409, 'QUEUE_ITEM_ALREADY_CLAIMED'),
    );

    renderReturnsPage('/moderator/returns?id=ret-45');

    const claimBtn = await screen.findByRole('button', { name: 'Nhận việc' });
    fireEvent.click(claimBtn);

    await waitFor(() => {
      expect(screen.getByTestId('return-claim-banner').textContent).toContain(
        'Bạn đang phụ trách yêu cầu trả hàng này.',
      );
    });
    expect(screen.queryByText('Việc này đang do người khác xử lý')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhả việc' })).toBeInTheDocument();
  });
});
