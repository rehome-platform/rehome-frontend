import React from 'react';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { PackingDetail } from '../../../../src/features/moderator/pages/PackingOrdersPage.jsx';
import { packingService } from '../../../../src/features/moderator/services/packingApi.js';
import { phase4Contract } from '../../../../src/features/moderator/config/packingContract.js';
import { orderFixture } from '../../../support/fixtures/packing-fixtures.js';

const originalContract = structuredClone(phase4Contract);

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-a', warehouseId: 'warehouse-a' },
    isAuthenticated: true,
  }),
}));

describe('U63: PackingDetail UX refinements', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    phase4Contract.revision = 'test-only';
    phase4Contract.gates.scan = true;
    phase4Contract.gates.shipment = true;
    phase4Contract.gates.packingPhotos = true;
  });

  afterAll(() => {
    Object.assign(phase4Contract, originalContract);
  });

  it('renders orderNo title, HCM-AT-000103 placeholder, product photo from thumbnailUrl without "Món" box, scan panel before photos, no "Chưa có ảnh đóng gói" chip, formatted paidAt & VND with space', async () => {
    const order = {
      ...orderFixture(),
      orderNo: 'OD-2026-000103',
      subtotal: 258000,
      shippingFee: 30000,
      totalAmount: 288000,
      paymentMethod: 'VNPAY',
      paidAt: '2026-12-02T11:47:00Z',
      packingPhotoUrls: [],
      items: [
        {
          productId: 'HCM-AT-000103',
          name: 'Áo thun cotton',
          brandName: 'Uniqlo',
          size: 'M',
          condition: 'Như mới',
          thumbnailUrl: 'https://cdn.rehome.test/items/hcm-at-103.jpg',
          scanned: false,
        },
        {
          productId: 'HCM-QJ-000104',
          name: 'Quần jeans không ảnh',
          brandName: 'Zara',
          size: 'L',
          condition: 'Tốt',
          thumbnailUrl: null,
          scanned: false,
        },
      ],
    };

    vi.spyOn(packingService, 'read').mockResolvedValue(order);

    render(
      <MemoryRouter>
        <Phase2Provider>
          <PackingDetail orderId="o1" onChanged={() => {}} />
        </Phase2Provider>
      </MemoryRouter>,
    );

    // 1. Tiêu đề "Phiếu lấy hàng · OD-2026-000103"
    expect(
      await screen.findByRole('heading', { name: 'Phiếu lấy hàng · OD-2026-000103' }),
    ).toBeInTheDocument();

    // 2. Placeholder ô quét "VD: HCM-AT-000103"
    expect(screen.getByPlaceholderText('VD: HCM-AT-000103')).toBeInTheDocument();

    // 3. Cột Ảnh hiện ảnh sản phẩm (từ thumbnailUrl) và bỏ ô xám chữ "Món"
    const img = screen.getByAltText('Áo thun cotton');
    expect(img).toHaveAttribute('src', 'https://cdn.rehome.test/items/hcm-at-103.jpg');
    expect(screen.queryByText(/^Món$/)).not.toBeInTheDocument();

    // 4. Đưa "Quét đối chiếu Mã hàng hóa" lên trước "Ảnh đóng gói đơn hàng"
    const scanHeading = screen.getByRole('heading', { name: 'Quét đối chiếu Mã hàng hóa' });
    const photosHeading = screen.getByRole('heading', { name: 'Ảnh đóng gói đơn hàng' });
    expect(
      scanHeading.compareDocumentPosition(photosHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // 5. Bỏ chip "Chưa có ảnh đóng gói"
    expect(screen.queryByText('Chưa có ảnh đóng gói')).not.toBeInTheDocument();

    // 6. Giờ thanh toán "18:47 02/12/2026" và tiền có dấu cách trước "đ" ("288.000 đ")
    expect(screen.getByText('18:47 02/12/2026')).toBeInTheDocument();
    expect(screen.getByText('258.000 đ')).toBeInTheDocument();
    expect(screen.getByText('30.000 đ')).toBeInTheDocument();
    expect(screen.getByText('288.000 đ')).toBeInTheDocument();
  });
});
