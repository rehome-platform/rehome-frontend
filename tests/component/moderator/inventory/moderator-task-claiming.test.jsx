import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ReConsignNegotiationPage from '../../../../src/features/moderator/pages/ReConsignNegotiationPage.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { endTermService } from '../../../../src/features/moderator/services/endTermApi.js';
import { consignmentService } from '../../../../src/features/moderator/services/consignmentApi.js';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { formatReConsignError } from '../../../../src/features/moderator/models/reConsignModel.js';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="mod-layout">{children}</div>,
}));

function renderAsModerator(user, initialEntry, element, routePath) {
  return render(
    <AuthContext.Provider
      value={{
        user,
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
              <Route path={routePath} element={element} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('Moderator task claiming rules (re-consign negotiation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const baseProduct = {
    id: 'HCM-AT-000101',
    name: 'Áo thun Uniqlo AIRism xám',
    status: 'WAREHOUSE',
    currentPrice: 160000,
    originalPrice: 160000,
    floorPrice: 80000,
    currentTerm: 3,
    daysIntoTerm: 31,
    termLengthDays: 30,
  };

  it('locks counter-response form as read-only when another moderator owns the negotiation', async () => {
    const nam = { id: 'mod-nam', accountId: 'mod-nam', email: 'nam@rehome.vn', role: 'MODERATOR', warehouseId: 'wh-1' };
    vi.spyOn(inventoryService, 'read').mockResolvedValue(baseProduct);
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-1',
        productId: 'HCM-AT-000101',
        productName: baseProduct.name,
        reConsignStatus: 'COUNTER_OFFERED',
        previousAgreedPrice: 160000,
        memberCounterPrice: 190000,
        counteredAt: '2026-12-01T08:00:00Z',
        moderatorResponseDeadline: '2026-12-03T08:00:00Z',
        overdue: false,
        queueItemId: 'q-rc-1',
        claimedBy: 'mod-lan',
        claimedByName: 'lan@rehome.vn',
      },
    ]);
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue(null);

    renderAsModerator(
      nam,
      '/moderator/inventory/HCM-AT-000101/re-consign',
      <ReConsignNegotiationPage />,
      '/moderator/inventory/:sku/re-consign',
    );

    const banner = await screen.findByTestId('reconsign-claim-banner');
    expect(banner.textContent).toContain('Moderator khác đang phụ trách cuộc thương lượng này');
    expect(banner.textContent).toContain('lan@rehome.vn');
    expect(banner.textContent).toContain('Bạn chỉ có thể xem');

    const radios = screen.getAllByRole('radio');
    for (const radio of radios) {
      expect(radio).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: /Gửi phản hồi cho Member/i })).toBeDisabled();
  });

  it('allows the owning moderator to release the negotiation back to the queue', async () => {
    const lan = { id: 'mod-lan', accountId: 'mod-lan', email: 'lan@rehome.vn', role: 'MODERATOR', warehouseId: 'wh-1' };
    vi.spyOn(inventoryService, 'read').mockResolvedValue(baseProduct);
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-1',
        productId: 'HCM-AT-000101',
        productName: baseProduct.name,
        reConsignStatus: 'COUNTER_OFFERED',
        previousAgreedPrice: 160000,
        memberCounterPrice: 190000,
        queueItemId: 'q-rc-1',
        claimedBy: 'mod-lan',
        claimedByName: 'lan@rehome.vn',
      },
    ]);
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue(null);
    const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });

    renderAsModerator(
      lan,
      '/moderator/inventory/HCM-AT-000101/re-consign',
      <ReConsignNegotiationPage />,
      '/moderator/inventory/:sku/re-consign',
    );

    const releaseBtn = await screen.findByRole('button', { name: 'Nhả việc' });
    fireEvent.click(releaseBtn);
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Nhả việc' }));

    await waitFor(() => {
      expect(releaseSpy).toHaveBeenCalledWith('q-rc-1', expect.any(Object));
    });
  });

  it('shows owner badges in EndOfTermPage pending-pricing list', async () => {
    const lan = { id: 'mod-lan', accountId: 'mod-lan', email: 'lan@rehome.vn', role: 'MODERATOR', warehouseId: 'wh-1' };
    vi.spyOn(endTermService, 'list').mockResolvedValue({ content: [], totalElements: 0 });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-mine',
        productId: 'HCM-AT-000101',
        productName: 'Áo thun của Lan',
        currentPrice: 160000,
        previousAgreedPrice: 160000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 190000,
        claimedBy: 'mod-lan',
      },
      {
        decisionId: 'dec-other',
        productId: 'HCM-AT-000102',
        productName: 'Áo sơ mi của Nam',
        currentPrice: 200000,
        previousAgreedPrice: 200000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 220000,
        claimedBy: 'mod-nam',
      },
    ]);

    renderAsModerator(lan, '/moderator/end-of-term', <EndOfTermPage />, '/moderator/end-of-term');

    expect(await screen.findByText('Bạn đang phụ trách')).toBeInTheDocument();
    expect(screen.getByText('Moderator khác đang giữ')).toBeInTheDocument();
  });

  it('maps QUEUE_ITEM_NOT_CLAIMED_BY_YOU to Vietnamese guidance', () => {
    expect(formatReConsignError({ code: 'QUEUE_ITEM_NOT_CLAIMED_BY_YOU' })).toContain('Moderator khác phụ trách');
  });
});
