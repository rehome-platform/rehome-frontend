import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { inventoryService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { endTermService } from '../../../../src/features/moderator/services/endTermApi.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-1', warehouseId: 'wh-1' },
    isAuthenticated: true,
  }),
}));

function renderDetail(sku = 'HCM-AT-000103') {
  return render(
    <MemoryRouter initialEntries={[`/moderator/inventory/${sku}`]}>
      <Phase2Provider>
        <Routes>
          <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        </Routes>
      </Phase2Provider>
    </MemoryRouter>,
  );
}

describe('U64: InventoryDetailPage end-of-term and off-sale layout', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
  });

  it('PENDING_TAKE_BACK: places take-back banner at top with primary Counter CTA, moves print into "..." menu, hides label status & list price card, uses "Giá bán cuối" and "Đã hết kỳ 3 (đủ 90 ngày)"', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000103',
      sku: 'HCM-AT-000103',
      name: 'Áo khoác hết kỳ nhận lại',
      status: 'WITHDRAWN',
      decision: 'TAKE_BACK',
      pendingTakeBack: true,
      takenBackAt: null,
      takeBackDeadline: '2026-12-10T10:00:00Z',
      currentPrice: 280000,
      agreedPrice: 400000,
      currentTerm: 3,
      daysIntoTerm: 31,
      termLengthDays: 30,
      labelPrintedAt: '2026-09-01T08:00:00Z',
      member: { memberCode: 'MB000001', fullName: 'Nguyễn Văn An' },
      photos: [],
      allowedActions: [],
    });

    renderDetail('HCM-AT-000103');

    const banner = await screen.findByTestId('inventory-pending-takeback-banner');
    const titleHeading = screen.getByRole('heading', { name: 'Áo khoác hết kỳ nhận lại' });
    // Khung Chờ khách đến nhận lại ở ĐẦU trang (trước thẻ thông tin sản phẩm)
    expect(
      banner.compareDocumentPosition(titleHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const counterBtn = within(banner).getByRole('button', { name: 'Quầy tiếp nhận →' });
    expect(counterBtn).toBeInTheDocument();
    expect(counterBtn.closest('a')).toHaveAttribute(
      'href',
      '/moderator/counter?memberCode=MB000001&refId=HCM-AT-000103',
    );

    // Nút in tem được đưa vào menu "..." (không hiển thị sẵn trên toolbar)
    expect(screen.queryByRole('button', { name: /Mở \/ In lại tem/i })).not.toBeInTheDocument();
    const moreBtn = screen.getByRole('button', { name: 'Tác vụ sản phẩm' });
    fireEvent.click(moreBtn);
    expect(screen.getByRole('menuitem', { name: 'Mở / In lại tem Mã hàng hóa' })).toBeInTheDocument();

    // Ẩn Trạng thái tem và thẻ Giá niêm yết
    expect(screen.queryByText(/Trạng thái tem:/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Giá niêm yết')).not.toBeInTheDocument();

    // Đổi nhãn Giá bán hiện tại -> Giá bán cuối, Kỳ 3 · ngày 31 / 30 -> Đã hết kỳ 3 (đủ 90 ngày)
    expect(screen.getByText('Giá bán cuối:')).toBeInTheDocument();
    expect(screen.queryByText('Giá bán hiện tại:')).not.toBeInTheDocument();
    expect(screen.getByText('Đã hết kỳ 3 (đủ 90 ngày)')).toBeInTheDocument();
    expect(screen.queryByText(/ngày 31 \/ 30/i)).not.toBeInTheDocument();
  });

  it('WAREHOUSE waiting end-of-term decision: shows top waiting banner and applies same off-sale rules', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000201',
      sku: 'HCM-AT-000201',
      name: 'Váy chờ quyết định cuối kỳ',
      status: 'WAREHOUSE',
      decisionId: 'dec-201',
      currentPrice: 320000,
      agreedPrice: 450000,
      currentTerm: 3,
      daysIntoTerm: 31,
      termLengthDays: 30,
      photos: [],
      allowedActions: [],
    });

    renderDetail('HCM-AT-000201');

    const banner = await screen.findByTestId('inventory-endterm-waiting-banner');
    const titleHeading = screen.getByRole('heading', { name: 'Váy chờ quyết định cuối kỳ' });
    expect(
      banner.compareDocumentPosition(titleHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(screen.queryByRole('button', { name: /Mở \/ In lại tem/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tác vụ sản phẩm' })).toBeInTheDocument();
    expect(screen.queryByText(/Trạng thái tem:/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Giá niêm yết')).not.toBeInTheDocument();
    expect(screen.getByText('Giá bán cuối:')).toBeInTheDocument();
    expect(screen.getByText('Đã hết kỳ 3 (đủ 90 ngày)')).toBeInTheDocument();
  });

  it('WAREHOUSE negotiating re-consign price: places negotiate banner at top and applies same off-sale rules', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000202',
      sku: 'HCM-AT-000202',
      name: 'Túi xách chờ chốt giá',
      status: 'WAREHOUSE',
      decisionId: 'dec-202',
      pricingEligible: true,
      reConsignStatus: 'AWAITING_PRICE',
      currentPrice: 500000,
      agreedPrice: 700000,
      currentTerm: 3,
      daysIntoTerm: 31,
      termLengthDays: 30,
      photos: [],
      allowedActions: [],
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      { productId: 'HCM-AT-000202', decisionId: 'dec-202', reConsignStatus: 'AWAITING_PRICE' },
    ]);

    renderDetail('HCM-AT-000202');

    const banner = await screen.findByTestId('inventory-negotiate-banner');
    const titleHeading = screen.getByRole('heading', { name: 'Túi xách chờ chốt giá' });
    expect(
      banner.compareDocumentPosition(titleHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(banner).getByRole('button', { name: 'Đàm phán giá →' })).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /Mở \/ In lại tem/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Trạng thái tem:/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Giá niêm yết')).not.toBeInTheDocument();
    expect(screen.getByText('Giá bán cuối:')).toBeInTheDocument();
    expect(screen.getByText('Đã hết kỳ 3 (đủ 90 ngày)')).toBeInTheDocument();
  });

  it('ON_SALE product retains "Giá bán hiện tại", "Giá niêm yết", "Trạng thái tem", and direct print button', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000300',
      sku: 'HCM-AT-000300',
      name: 'Áo sơ mi đang bán',
      status: 'ON_SALE',
      currentPrice: 350000,
      agreedPrice: 400000,
      currentTerm: 2,
      daysIntoTerm: 10,
      termLengthDays: 30,
      labelPrintedAt: '2026-11-20T08:00:00Z',
      photos: [],
      allowedActions: [],
    });

    renderDetail('HCM-AT-000300');

    await screen.findByRole('heading', { name: 'Áo sơ mi đang bán' });
    expect(screen.getByRole('button', { name: 'Mở / In lại tem Mã hàng hóa' })).toBeInTheDocument();
    expect(screen.getByText('Giá bán hiện tại:')).toBeInTheDocument();
    expect(screen.getByText('Giá niêm yết')).toBeInTheDocument();
    expect(screen.getByText('Trạng thái tem:')).toBeInTheDocument();
    expect(screen.getByText(/Kỳ 2 · ngày 10 \/ 30/)).toBeInTheDocument();
  });
});
