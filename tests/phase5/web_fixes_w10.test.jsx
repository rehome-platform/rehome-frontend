import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { API_BASE_URL, API_ENDPOINTS } from '../../src/configs/api.config.js';
import { ReturnOutcomeDialog } from '../../src/features/moderator/components/returns/ReturnSections.jsx';
import { returnService } from '../../src/features/moderator/services/returnApi.js';
import { inventoryService } from '../../src/features/moderator/services/inventoryApi.js';
import InventoryDetailPage from '../../src/features/moderator/pages/InventoryDetailPage.jsx';
import { Phase2Provider } from '../../src/features/moderator/hooks/warehouseHooks.jsx';
import { AuthContext } from '../../src/context/AuthContext.jsx';
import { ToastProvider } from '../../src/context/ToastContext.jsx';
import ToastContainer from '../../src/components/common/ToastContainer.jsx';

vi.mock('../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});

afterAll(() => {
  server.close();
});

const baseSelectedItem = {
  id: 'ret-w10-1',
  code: 'OD-2026-000100',
  orderNo: 'OD-2026-000100',
  sku: 'RH-W10-001',
  itemName: 'Áo khoác kaki dáng dài',
  amount: 450000,
  consignPrice: 450000,
  commissionRate: 0.1,
  currentTerm: 1,
  daysIntoTerm: 5,
  termLengthDays: 30,
  sellerCode: 'MB-00088',
  stockInPhotos: [],
  rawStatus: 'VALID',
  itemAction: null,
};

describe('W10: Valid return disposition supports RELIST, RETURN_TO_SELLER, and DISCARD', () => {
  it('renders all 3 options with tailored preview cards and calls handleConfirmOutcome with the chosen action', () => {
    const onConfirm = vi.fn();

    render(
      <ReturnOutcomeDialog
        isOutcomeModalOpen
        setIsOutcomeModalOpen={vi.fn()}
        selectedItem={baseSelectedItem}
        handleConfirmOutcome={onConfirm}
      />
    );

    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận xử lý' });
    expect(confirmBtn).toBeDisabled();

    // 1. Select RELIST
    fireEvent.click(screen.getByText(/Đăng bán lại \(Đăng bán liền\)/i));
    expect(screen.getByText('NẾU ĐĂNG BÁN LẠI')).toBeInTheDocument();
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenNthCalledWith(1, 'RELIST');

    // 2. Select RETURN_TO_SELLER
    fireEvent.click(screen.getByText(/Hoàn trả cho người ký gửi/i));
    expect(screen.getByText('NẾU HOÀN TRẢ NGƯỜI KÝ GỬI')).toBeInTheDocument();
    expect(screen.getByText('Đã rút hàng')).toBeInTheDocument();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenNthCalledWith(2, 'RETURN_TO_SELLER');

    // 3. Select DISCARD
    fireEvent.click(screen.getByText(/Loại bỏ \/ Tiêu hủy/i));
    expect(screen.getByText('NẾU LOẠI BỎ / TIÊU HỦY')).toBeInTheDocument();
    expect(screen.getByText('Đã tiêu hủy')).toBeInTheDocument();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenNthCalledWith(3, 'DISCARD');
  });

  it('returnService.applyItemAction sends exact { action } payload for RETURN_TO_SELLER and DISCARD', async () => {
    const payloads = [];
    server.use(
      http.post(`${API_BASE_URL}${API_ENDPOINTS.MODERATOR.RETURN_ITEM_ACTION('ret-http-10')}`, async ({ request }) => {
        const body = await request.json();
        payloads.push(body);
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            id: 'ret-http-10',
            status: 'VALID',
            itemAction: body.action,
          },
        });
      })
    );

    const resReturn = await returnService.applyItemAction('ret-http-10', 'RETURN_TO_SELLER');
    expect(resReturn.itemAction).toBe('RETURN_TO_SELLER');

    const resDiscard = await returnService.applyItemAction('ret-http-10', 'DISCARD');
    expect(resDiscard.itemAction).toBe('DISCARD');

    expect(payloads).toEqual([
      { action: 'RETURN_TO_SELLER' },
      { action: 'DISCARD' },
    ]);
  });

  it('executes RETURN_TO_SELLER and DISCARD from InventoryDetailPage and shows outcome-specific success toasts', async () => {
    const returnedProduct = {
      id: 'RH-W10-DETAIL',
      sku: 'RH-W10-DETAIL',
      name: 'Túi xách da W10',
      status: 'RETURNED',
      pendingReturnRequestId: 'ret-w10-detail',
      photos: [],
      allowedActions: [],
      currentPrice: 350000,
    };

    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);
    const readSpy = vi.spyOn(inventoryService, 'read').mockResolvedValue(returnedProduct);
    const actionSpy = vi.spyOn(returnService, 'applyItemAction').mockResolvedValue({
      id: 'ret-w10-detail',
      status: 'VALID',
      itemAction: 'RETURN_TO_SELLER',
    });

    const renderDetail = () =>
      render(
        <MemoryRouter initialEntries={['/moderator/inventory/RH-W10-DETAIL']}>
          <AuthContext.Provider
            value={{ user: { id: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1' }, isAuthenticated: true }}
          >
            <ToastProvider>
              <Phase2Provider>
                <Routes>
                  <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
                </Routes>
                <ToastContainer />
              </Phase2Provider>
            </ToastProvider>
          </AuthContext.Provider>
        </MemoryRouter>
      );

    // Case A: RETURN_TO_SELLER
    const viewA = renderDetail();
    await screen.findByText('Túi xách da W10');
    readSpy.mockResolvedValue({ ...returnedProduct, status: 'WITHDRAWN', pendingReturnRequestId: null });
    fireEvent.click(screen.getByRole('button', { name: /^Đăng bán lại$/i }));
    await screen.findByText(/Chọn phương án xử lý món hàng/i);
    fireEvent.click(screen.getByText(/Hoàn trả cho người ký gửi/i));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xử lý' }));

    await waitFor(() => {
      expect(actionSpy).toHaveBeenCalledWith('ret-w10-detail', 'RETURN_TO_SELLER');
    });
    expect(
      await screen.findByText('Đã chuyển sản phẩm RH-W10-DETAIL sang hoàn trả cho người ký gửi.')
    ).toBeInTheDocument();
    viewA.unmount();

    // Case B: DISCARD
    readSpy.mockResolvedValue(returnedProduct);
    actionSpy.mockResolvedValue({ id: 'ret-w10-detail', status: 'VALID', itemAction: 'DISCARD' });
    renderDetail();
    await screen.findByText('Túi xách da W10');
    readSpy.mockResolvedValue({ ...returnedProduct, status: 'DESTROYED', pendingReturnRequestId: null });
    fireEvent.click(screen.getByRole('button', { name: /^Đăng bán lại$/i }));
    await screen.findByText(/Chọn phương án xử lý món hàng/i);
    fireEvent.click(screen.getByText(/Loại bỏ \/ Tiêu hủy/i));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xử lý' }));

    await waitFor(() => {
      expect(actionSpy).toHaveBeenCalledWith('ret-w10-detail', 'DISCARD');
    });
    expect(
      await screen.findByText('Đã ghi nhận loại bỏ / tiêu hủy sản phẩm RH-W10-DETAIL.')
    ).toBeInTheDocument();
  });
});
