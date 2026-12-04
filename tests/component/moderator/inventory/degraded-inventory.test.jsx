import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { id: 'mod-1', warehouseId: 'wh-1' }, isAuthenticated: true }) }));
const product = { id: 'product-id', sku: 'display-sku', name: 'Actual item', status: 'ON_SALE', photos: [], allowedActions: [] };
const pending = { id: 'case-id', productId: product.id, productName: product.name, photos: ['https://photos.test/damage'], moderatorNote: 'Actual damage', decision: null, status: 'PENDING_DECISION', decisionDeadline: '2026-12-11T10:00:00Z', compensationAmount: 0, degradedCompensationRate: 0.5 };
beforeEach(() => {
  vi.spyOn(inventoryService, 'read').mockResolvedValue(product);
  vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([pending]);
  vi.spyOn(inventoryService, 'upload').mockResolvedValue({ url: 'https://photos.test/damage' });
  vi.spyOn(returnService, 'createDegradedCase').mockResolvedValue(pending);
  vi.spyOn(returnService, 'getDegradedCase').mockResolvedValue(pending);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});
function openPage() {
  return render(<MemoryRouter initialEntries={['/moderator/inventory/display-sku']}><Phase2Provider><Routes><Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} /></Routes></Phase2Provider></MemoryRouter>);
}
async function fillProposal() {
  fireEvent.click(await screen.findByRole('button', { name: /^Hàng xuống cấp$/ }));
  expect(
    screen.getByText('Hàng hỏng trong quá trình bảo quản tại điểm ký gửi — ReHome đền, không phải lỗi người ký gửi'),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText(/VD: Sản phẩm/), { target: { value: '  Actual damage  ' } });
  const fileInput = document.querySelector('input[type=file][accept="image/*"]');
  fireEvent.change(fileInput, {
    target: {
      files: [
        new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
        new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
      ],
    },
  });
  await waitFor(() => expect(screen.getByRole('button', { name: /Gửi đề xuất cho/ })).toBeEnabled());
}
it('blocks submission with only 1 photo and creates with 2-5 photos, notes, and product ID, then refreshes WAREHOUSE status', async () => {
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: /^Hàng xuống cấp$/ }));
  fireEvent.change(screen.getByPlaceholderText(/VD: Sản phẩm/), { target: { value: '  Actual damage  ' } });
  const fileInput = document.querySelector('input[type=file][accept="image/*"]');
  fireEvent.change(fileInput, { target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] } });
  await screen.findByText(/tối thiểu 2 ảnh/i);
  expect(screen.getByRole('button', { name: /Gửi đề xuất cho/ })).toBeDisabled();

  fireEvent.change(fileInput, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
  await waitFor(() => expect(screen.getByRole('button', { name: /Gửi đề xuất cho/ })).toBeEnabled());
  inventoryService.read.mockResolvedValue({ ...product, status: 'WAREHOUSE' });
  fireEvent.click(screen.getByRole('button', { name: /Gửi đề xuất cho/ }));
  await waitFor(() =>
    expect(returnService.createDegradedCase).toHaveBeenCalledWith({
      productId: product.id,
      notes: 'Actual damage',
      photos: ['https://photos.test/damage', 'https://photos.test/damage'],
    }),
  );
  await waitFor(() => expect(screen.getAllByText(/tạm ngừng bán/i).length).toBeGreaterThan(0));
  expect(screen.queryByRole('button', { name: /^Hàng xuống cấp$/ })).not.toBeInTheDocument();
});
it.each(['WAREHOUSE', 'SOLD', 'UNCLAIMED', 'PLATFORM_OWNED', 'RETURNED'])('does not open another case for %s products', async status => {
  inventoryService.read.mockResolvedValue({ ...product, status, pendingReturnRequestId: status === 'RETURNED' ? 'ret-1' : null });
  openPage();
  await screen.findByText('Actual item');
  expect(screen.queryByRole('button', { name: /^Hàng xuống cấp$/ })).not.toBeInTheDocument();
});
it('displays snapshot commission rates and degradedCompensationRate in detail and proposal modal', async () => {
  inventoryService.read.mockResolvedValue({
    ...product,
    currentPrice: 500000,
    currentTerm: 2,
    daysIntoTerm: 5,
    termLengthDays: 45,
    commissionRateTerm1: 0.12,
    commissionRateTerm2: 0.18,
    commissionRateTerm3: 0.25,
    degradedCompensationRate: 0.6,
  });
  openPage();
  await screen.findByText(/12% \/ 18% \/ 25%/);
  expect(screen.getByText(/Đền xuống cấp \(nhận lại\): 60%/)).toBeInTheDocument();
  expect(screen.getByText(/Kỳ 2 · ngày 5 \/ 45 · hoa hồng 18%/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Hàng xuống cấp$/ }));
  expect(screen.getByText(/theo tỷ lệ trên biên nhận \(60%\)/)).toBeInTheDocument();
});

it.each([403, 404, 409])('keeps the proposal open on create error %s', async status => {
  returnService.createDegradedCase.mockRejectedValueOnce(Object.assign(new Error(`Create error ${status}`), { status }));
  openPage();
  await fillProposal();
  fireEvent.click(screen.getByRole('button', { name: /Gửi đề xuất cho/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(`Create error ${status}`);
  expect(screen.getByRole('button', { name: /Gửi đề xuất cho/ })).toBeInTheDocument();
});

it('Flow 12: shows "Chờ khách đến nhận lại" (NOT "Đã hoàn trả người bán") for WITHDRAWN degraded PARTIAL_WITH_ITEM_BACK before counter handover, and switches to "Đã hoàn trả người bán" once pickedUpAt is set', async () => {
  const withdrawnDegradedProduct = {
    id: 'HCM-AK-000062',
    sku: 'HCM-AK-000062',
    name: 'Áo khoác gió Nike xanh đen',
    status: 'WITHDRAWN',
    degradedCaseId: null,
    pendingTakeBack: false,
    memberCode: 'MB000003',
    memberFullName: 'Lê Hoàng Cường',
    currentPrice: 420000,
    currentTerm: 1,
    daysIntoTerm: 11,
    termLengthDays: 30,
    photos: [],
    allowedActions: [],
  };
  const pendingPickupCase = {
    id: 'deg-case-62',
    productId: 'HCM-AK-000062',
    productName: 'Áo khoác gió Nike xanh đen',
    status: 'DECIDED',
    decision: 'PARTIAL_WITH_ITEM_BACK',
    paidAmount: 189000,
    compensationAmount: 378000,
    degradedCompensationRate: 0.5,
    pickupDeadline: '2026-12-20T10:00:00Z',
    pickedUpAt: null,
    photos: [],
    moderatorNote: 'Hỏng khi vận chuyển trả về',
  };

  inventoryService.read.mockResolvedValue(withdrawnDegradedProduct);
  inventoryService.degradedCases.mockResolvedValue([pendingPickupCase]);

  render(
    <MemoryRouter initialEntries={['/moderator/inventory/HCM-AK-000062']}>
      <Phase2Provider>
        <Routes>
          <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        </Routes>
      </Phase2Provider>
    </MemoryRouter>,
  );

  await screen.findByText('Áo khoác gió Nike xanh đen');
  expect(await screen.findByTestId('inventory-pending-degraded-pickup-banner')).toBeInTheDocument();
  expect(screen.getByText('Chờ khách đến nhận lại')).toBeInTheDocument();
  expect(screen.queryByText(/^Đã hoàn trả người bán$/)).not.toBeInTheDocument();
  expect(screen.getByText(/Kỳ 1 · ngày 11 \/ 30/)).toBeInTheDocument();

  // After counter handover completes: pickedUpAt is set -> transitions to "Đã hoàn trả người bán"
  inventoryService.degradedCases.mockResolvedValue([
    { ...pendingPickupCase, pickedUpAt: '2026-12-04T18:35:00Z' },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));

  await waitFor(() => {
    expect(screen.getByText('Đã hoàn trả người bán')).toBeInTheDocument();
  });
  expect(screen.queryByTestId('inventory-pending-degraded-pickup-banner')).not.toBeInTheDocument();
});
