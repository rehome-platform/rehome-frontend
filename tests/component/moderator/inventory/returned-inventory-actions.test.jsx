import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import WarehouseInventoryPage from '../../../../src/features/moderator/pages/WarehouseInventoryPage.jsx';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import { inventoryService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';

function renderWithAuth(ui, initialEntry = '/moderator/inventory') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider
        value={{ user: { id: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1' }, isAuthenticated: true }}
      >
        <Phase2Provider>{ui}</Phase2Provider>
      </AuthContext.Provider>
    </MemoryRouter>
  );
}

describe('Task 5: Returned item ("Chờ phân loại hoàn") management in WarehouseInventoryPage & InventoryDetailPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  it('WarehouseInventoryPage includes "Chờ phân loại hoàn" tab querying status RETURNED, distinguishes ownership, and supports relist with double-submit protection', async () => {
    const returnedPendingItem = {
      id: 'RH-RET-01',
      sku: 'RH-RET-01',
      name: 'Áo khoác dạ trả về',
      status: 'RETURNED',
      pendingReturnRequestId: 'ret-uuid-01',
      currentTerm: 1,
      daysIntoTerm: 8,
      termLengthDays: 30,
      currentPrice: 450000,
    };
    const returnedLostItem = {
      id: 'RH-RET-LOST',
      sku: 'RH-RET-LOST',
      name: 'Váy trả thất lạc',
      status: 'RETURNED',
      currentTerm: 1,
      daysIntoTerm: 4,
      termLengthDays: 30,
      currentPrice: 320000,
    };
    const returnedDegradedItem = {
      id: 'RH-RET-DEG',
      sku: 'RH-RET-DEG',
      name: 'Áo sơ mi hoàn xuống cấp',
      status: 'RETURNED',
      degradedCaseId: 'deg-case-01',
      currentTerm: 1,
      daysIntoTerm: 6,
      termLengthDays: 30,
      currentPrice: 280000,
    };
    const pendingReturn = {
      id: 'ret-uuid-01',
      code: 'YC-RET01',
      sku: 'RH-RET-01',
      productId: 'RH-RET-01',
      itemName: 'Áo khoác dạ trả về',
      status: 'RESOLVED',
      rawStatus: 'VALID',
      itemAction: null,
      outcome: null,
      degraded: false,
      amount: 450000,
      refundAmount: 450000,
    };

    const listSpy = vi.spyOn(inventoryService, 'list').mockResolvedValue({
      content: [returnedPendingItem, returnedLostItem, returnedDegradedItem],
      items: [returnedPendingItem, returnedLostItem, returnedDegradedItem],
      totalElements: 3,
      totalPages: 1,
    });
    const actionSpy = vi.spyOn(returnService, 'applyItemAction').mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ id: 'ret-uuid-01', status: 'VALID', itemAction: 'RELIST' }), 30))
    );

    renderWithAuth(<WarehouseInventoryPage />);

    // Renders "Chờ phân loại hoàn" tab & queries status: 'RETURNED'
    const returnedTab = await screen.findByRole('button', { name: 'Chờ phân loại hoàn' });
    fireEvent.click(returnedTab);
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'RETURNED' }), expect.anything());
    });

    // Pending row shows Chờ phân loại hoàn + Chờ chọn phương án xử lý + Đăng bán lại + Hàng xuống cấp, and NOT Tài sản nền tảng
    const pendingRow = (await screen.findByText('Áo khoác dạ trả về')).closest('tr');
    expect(within(pendingRow).getByText('Chờ phân loại hoàn')).toBeInTheDocument();
    expect(within(pendingRow).getByText('Chờ chọn phương án xử lý')).toBeInTheDocument();
    expect(within(pendingRow).queryByText(/Tài sản nền tảng/i)).not.toBeInTheDocument();
    expect(within(pendingRow).getByRole('button', { name: 'Hàng xuống cấp' })).toBeInTheDocument();
    const relistBtn = within(pendingRow).getByRole('button', { name: 'Đăng bán lại' });

    // Non-pending RETURNED row (LOST) shows "Thất lạc khi hoàn trả" and hides both Đăng bán lại and Hàng xuống cấp
    const lostRow = screen.getByText('Váy trả thất lạc').closest('tr');
    expect(within(lostRow).getByText('Chờ phân loại hoàn')).toBeInTheDocument();
    expect(within(lostRow).getByText('Thất lạc khi hoàn trả')).toBeInTheDocument();
    expect(within(lostRow).queryByText('Chờ chọn phương án xử lý')).not.toBeInTheDocument();
    expect(within(lostRow).queryByRole('button', { name: 'Đăng bán lại' })).not.toBeInTheDocument();
    expect(within(lostRow).queryByRole('button', { name: 'Hàng xuống cấp' })).not.toBeInTheDocument();

    // Legacy RETURNED row with degradedCaseId shows "Đang xử lý xuống cấp" and hides both Đăng bán lại and Hàng xuống cấp
    const degradedRow = screen.getByText('Áo sơ mi hoàn xuống cấp').closest('tr');
    expect(within(degradedRow).getByText('Chờ phân loại hoàn')).toBeInTheDocument();
    expect(within(degradedRow).getByText('Đang xử lý xuống cấp')).toBeInTheDocument();
    expect(within(degradedRow).queryByRole('button', { name: 'Đăng bán lại' })).not.toBeInTheDocument();
    expect(within(degradedRow).queryByRole('button', { name: 'Hàng xuống cấp' })).not.toBeInTheDocument();

    // Open relist modal, verify RELIST + DEGRADED are offered (no RETURN_TO_SELLER / DISCARD), select RELIST, double-click confirm -> single applyItemAction call
    fireEvent.click(relistBtn);
    await screen.findByText(/Chọn phương án xử lý món hàng/i);
    expect(screen.queryByText(/Hoàn trả cho người ký gửi/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Loại bỏ \/ Tiêu hủy/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/Đăng bán lại \(Đăng bán liền\)/i));

    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận xử lý' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(actionSpy).toHaveBeenCalledTimes(1);
    });
    expect(actionSpy).toHaveBeenCalledWith('ret-uuid-01', 'RELIST');
  });

  it('WarehouseInventoryPage handles termExpired RETURNED items ("Đã hết kỳ" + "Chuyển xử lý cuối kỳ" calling RELIST) and DEGRADED applyItemAction with 2-5 photos + note', async () => {
    const expiredReturned = {
      id: 'RH-RET-EXP',
      sku: 'RH-RET-EXP',
      name: 'Áo dạ hết kỳ',
      status: 'RETURNED',
      pendingReturnRequestId: 'ret-exp-01',
      termExpired: true,
      currentTerm: 3,
      daysIntoTerm: 31,
      termLengthDays: 30,
      currentPrice: 600000,
    };
    vi.spyOn(inventoryService, 'list').mockResolvedValue({
      content: [expiredReturned],
      items: [expiredReturned],
      totalElements: 1,
      totalPages: 1,
    });
    vi.spyOn(inventoryService, 'upload').mockImplementation(async (file) => ({
      url: `https://photos.test/${file.name}`,
    }));
    const actionSpy = vi.spyOn(returnService, 'applyItemAction').mockResolvedValue({
      id: 'ret-exp-01',
      status: 'VALID',
      itemAction: 'RELIST',
    });

    renderWithAuth(<WarehouseInventoryPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chờ phân loại hoàn' }));

    const row = (await screen.findByText('Áo dạ hết kỳ')).closest('tr');
    expect(within(row).getByText('Đã hết kỳ')).toBeInTheDocument();
    const endTermBtn = within(row).getByRole('button', { name: 'Chuyển xử lý cuối kỳ' });
    expect(within(row).getByRole('button', { name: 'Hàng xuống cấp' })).toBeInTheDocument();

    // Clicking "Chuyển xử lý cuối kỳ" opens dialog with explanation and still calls RELIST
    fireEvent.click(endTermBtn);
    await screen.findByText(/Món hàng đã hết hạn ký gửi/i);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Chuyển xử lý cuối kỳ'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận xử lý' }));

    await waitFor(() => expect(actionSpy).toHaveBeenCalledWith('ret-exp-01', 'RELIST'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Clicking "Hàng xuống cấp" opens DEGRADED branch requiring 2-5 photos + note -> calls applyItemAction('DEGRADED', ...)
    actionSpy.mockClear();
    const refreshedRow = (await screen.findByText('Áo dạ hết kỳ')).closest('tr');
    fireEvent.click(within(refreshedRow).getByRole('button', { name: 'Hàng xuống cấp' }));
    const degDialog = await screen.findByRole('dialog');
    expect(within(degDialog).getByRole('button', { name: 'Xác nhận xử lý' })).toBeDisabled();
    const fileInput = within(degDialog).getByLabelText(/Tải ảnh hàng xuống cấp/i);
    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(['1'], 'd1.jpg', { type: 'image/jpeg' }),
          new File(['2'], 'd2.jpg', { type: 'image/jpeg' }),
        ],
      },
    });
    await within(degDialog).findByText('2 / 5 ảnh');
    fireEvent.change(within(degDialog).getByLabelText(/Mô tả hiện trạng hư hỏng/i), {
      target: { value: 'Rách tay áo khi kiểm lại' },
    });
    fireEvent.click(within(degDialog).getByRole('button', { name: 'Xác nhận xử lý' }));

    await waitFor(() =>
      expect(actionSpy).toHaveBeenCalledWith('ret-exp-01', 'DEGRADED', {
        evidenceImageUrls: ['https://photos.test/d1.jpg', 'https://photos.test/d2.jpg'],
        conditionNote: 'Rách tay áo khi kiểm lại',
      }),
    );
  });

  it('WarehouseInventoryPage DEGRADED tab shows source badges, pickupDeadline, and overdue auto-100% compensation label', async () => {
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([
      {
        id: 'deg-1',
        productId: 'SKU-DEG-1',
        productName: 'Túi hỏng trả về',
        source: 'RETURN_TRANSIT',
        moderatorNote: 'Gãy khóa khi vận chuyển trả',
        receivedAt: '2026-12-01T10:00:00Z',
        decision: 'PARTIAL_WITH_ITEM_BACK',
        status: 'DECIDED',
        pickupDeadline: '2026-12-20T10:00:00Z',
        pickedUpAt: null,
        currentTerm: 1,
        daysIntoTerm: 10,
      },
      {
        id: 'deg-2',
        productId: 'SKU-DEG-2',
        productName: 'Áo hỏng bảo quản',
        source: 'STORAGE',
        moderatorNote: 'Ẩm mốc trong kho',
        receivedAt: '2026-11-01T10:00:00Z',
        decision: 'FULL_COMPENSATION',
        autoDecided: true,
        status: 'DECIDED',
        currentTerm: 2,
        daysIntoTerm: 5,
      },
    ]);
    vi.spyOn(inventoryService, 'list').mockResolvedValue({ content: [], items: [], totalElements: 0, totalPages: 1 });

    renderWithAuth(<WarehouseInventoryPage />, '/moderator/inventory?status=DEGRADED');

    expect(await screen.findByText('Túi hỏng trả về')).toBeInTheDocument();
    expect(screen.getByText('Hỏng khi trả về')).toBeInTheDocument();
    expect(screen.getByText(/Hạn nhận hàng:/)).toBeInTheDocument();
    expect(screen.getByText('Áo hỏng bảo quản')).toBeInTheDocument();
    expect(screen.getByText('Hỏng khi bảo quản')).toBeInTheDocument();
    expect(screen.getByText('Quá hạn — đã đền 100%, món thuộc ReHome')).toBeInTheDocument();
  });

  it('InventoryDetailPage hides "Hàng xuống cấp" on RETURNED items and shows "Xử lý hàng hoàn" linking to return request', async () => {
    const productReturned = {
      id: 'RH-RET-02',
      sku: 'RH-RET-02',
      name: 'Đầm midi lụa',
      status: 'RETURNED',
      pendingReturnRequestId: 'ret-uuid-02',
      termExpired: true,
      photos: [],
      allowedActions: [],
      currentPrice: 500000,
    };

    vi.spyOn(inventoryService, 'read').mockResolvedValue(productReturned);
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);

    renderWithAuth(
      <Routes>
        <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        <Route path="/moderator/returns" element={<div data-testid="returns-page-target">Returns Page</div>} />
      </Routes>,
      '/moderator/inventory/RH-RET-02'
    );

    await screen.findByText('Đầm midi lụa');
    expect(screen.getAllByText('Chờ phân loại hoàn').length).toBeGreaterThan(0);
    expect(screen.getByText('Đã hết kỳ')).toBeInTheDocument();
    expect(screen.getByText(/không thuộc sở hữu nền tảng/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Hàng xuống cấp$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Đăng bán lại$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem yêu cầu trả hàng/i })).toHaveAttribute(
      'href',
      '/moderator/returns?id=ret-uuid-02'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xử lý hàng hoàn' }));
    expect(await screen.findByTestId('returns-page-target')).toBeInTheDocument();
  });

  it('InventoryDetailPage hides Xử lý hàng hoàn and Hàng xuống cấp on RETURNED items without pendingReturnRequestId (LOST)', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'RH-RET-LOST',
      sku: 'RH-RET-LOST',
      name: 'Váy trả thất lạc',
      status: 'RETURNED',
      pendingReturnRequestId: null,
      degradedCaseId: null,
      photos: [],
      allowedActions: [],
      currentPrice: 320000,
    });
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);

    renderWithAuth(
      <Routes>
        <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
      </Routes>,
      '/moderator/inventory/RH-RET-LOST'
    );

    await screen.findByText('Váy trả thất lạc');
    expect(screen.getByText(/Thất lạc khi hoàn trả/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Xử lý hàng hoàn$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Đăng bán lại$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Hàng xuống cấp$/i })).not.toBeInTheDocument();
  });
});
