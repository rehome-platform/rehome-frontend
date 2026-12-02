import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  normalizeError,
  Phase2Error,
  QUEUE_ALREADY_CLAIMED_MESSAGE,
} from '../../../../src/features/moderator/models/warehouseModel.js';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import ReConsignNegotiationPage from '../../../../src/features/moderator/pages/ReConsignNegotiationPage.jsx';
import ReturnProcessingPage from '../../../../src/features/moderator/pages/ReturnProcessingPage.jsx';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { endTermService } from '../../../../src/features/moderator/services/endTermApi.js';
import { consignmentService } from '../../../../src/features/moderator/services/consignmentApi.js';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import ToastContainer from '../../../../src/components/common/ToastContainer.jsx';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="mod-layout">{children}</div>,
}));

const modUser = {
  id: 'mod-a',
  accountId: 'mod-a',
  email: 'ha@rehome.vn',
  role: 'MODERATOR',
  warehouseId: 'wh-1',
};

function renderPage(initialEntry, element, routePath) {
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
        <ToastContainer />
        <Phase2Provider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path={routePath} element={element} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('W47: 409 QUEUE_ITEM_ALREADY_CLAIMED conflict handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizeError maps raw backend 409 QUEUE_ITEM_ALREADY_CLAIMED to clean Vietnamese message without leaking error code', () => {
    const axiosErr = {
      response: {
        status: 409,
        data: {
          code: 'QUEUE_ITEM_ALREADY_CLAIMED',
          message: 'ALREADY_CLAIMED: việc này đã được người khác nhận.',
        },
      },
    };
    const normalized = normalizeError(axiosErr);
    expect(normalized).toBeInstanceOf(Phase2Error);
    expect(normalized.status).toBe(409);
    expect(normalized.code).toBe('QUEUE_ITEM_ALREADY_CLAIMED');
    expect(normalized.message).toBe('Việc này đang do người khác xử lý');
    expect(normalized.message).not.toMatch(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED|409/i);

    const existingPhase2 = new Phase2Error(
      'ALREADY_CLAIMED: việc này đã được người khác nhận.',
      409,
      'QUEUE_ITEM_ALREADY_CLAIMED',
    );
    expect(normalizeError(existingPhase2).message).toBe(QUEUE_ALREADY_CLAIMED_MESSAGE);
  });

  it('ConsignmentQueuePage: shows clean conflict message, auto-reloads queue, and hides error code', async () => {
    const listSpy = vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-409',
        queueId: 'q-409',
        type: 'FORM_REVIEW',
        formId: 'KG-2026-000409',
        targetName: 'Áo sơ mi linen',
        claimedBy: null,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ]);
    vi.spyOn(queueService, 'claim').mockRejectedValue(
      new Phase2Error('ALREADY_CLAIMED: việc này đã được người khác nhận.', 409, 'QUEUE_ITEM_ALREADY_CLAIMED'),
    );

    renderPage('/moderator/queue', <ConsignmentQueuePage />, '/moderator/queue');

    const claimBtn = await screen.findByRole('button', { name: 'Nhận & xử lý' });
    fireEvent.click(claimBtn);

    expect(await screen.findByText('Việc này đang do người khác xử lý')).toBeInTheDocument();
    expect(screen.queryByText(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED|409/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(listSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('ReConsignNegotiationPage: shows clean conflict message, auto-reloads data, and hides error code', async () => {
    const readSpy = vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000101',
      name: 'Áo thun Uniqlo',
      status: 'WAREHOUSE',
      currentPrice: 160000,
      originalPrice: 160000,
      floorPrice: 80000,
      currentTerm: 3,
      daysIntoTerm: 31,
      termLengthDays: 30,
    });
    const pendingSpy = vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-409',
        productId: 'HCM-AT-000101',
        productName: 'Áo thun Uniqlo',
        reConsignStatus: 'COUNTER_OFFERED',
        previousAgreedPrice: 160000,
        memberCounterPrice: 190000,
        queueItemId: 'q-rc-409',
        claimedBy: null,
      },
    ]);
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue(null);
    vi.spyOn(queueService, 'claim').mockRejectedValue(
      new Phase2Error('ALREADY_CLAIMED: việc này đã được người khác nhận.', 409, 'QUEUE_ITEM_ALREADY_CLAIMED'),
    );

    renderPage(
      '/moderator/inventory/HCM-AT-000101/re-consign',
      <ReConsignNegotiationPage />,
      '/moderator/inventory/:sku/re-consign',
    );

    const claimBtn = await screen.findByRole('button', { name: 'Nhận việc' });
    fireEvent.click(claimBtn);

    expect(await screen.findByText('Việc này đang do người khác xử lý')).toBeInTheDocument();
    expect(screen.queryByText(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED|409/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(readSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(pendingSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('ReturnProcessingPage: shows clean conflict message, auto-reloads list & detail, and hides error code on approve 409', async () => {
    const baseReturn = {
      id: 'ret-409',
      orderId: 'ord-409',
      orderNo: 'DH-00409',
      status: 'PENDING_APPROVAL',
      rawStatus: 'PENDING',
      reason: 'Không đúng mô tả',
      buyerName: 'Nguyễn Văn A',
      sku: 'HCM-AT-000101',
      itemName: 'Áo thun Uniqlo',
      amount: 200000,
      queueItemId: 'q-ret-409',
      claimedBy: null,
    };
    const listSpy = vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: [baseReturn] });
    const detailSpy = vi.spyOn(returnService, 'detail').mockResolvedValue(baseReturn);
    vi.spyOn(returnService, 'approveReturnAndCreateWaybill').mockRejectedValue(
      new Phase2Error('ALREADY_CLAIMED: việc này đã được người khác nhận.', 409, 'QUEUE_ITEM_ALREADY_CLAIMED'),
    );

    renderPage('/moderator/returns?id=ret-409', <ReturnProcessingPage />, '/moderator/returns');

    const approveBtn = await screen.findByRole('button', { name: /Duyệt & tạo vận đơn trả/i });
    fireEvent.click(approveBtn);
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Duyệt & tạo vận đơn' }));

    expect(await screen.findByText('Việc này đang do người khác xử lý')).toBeInTheDocument();
    expect(screen.queryByText(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(listSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(detailSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
