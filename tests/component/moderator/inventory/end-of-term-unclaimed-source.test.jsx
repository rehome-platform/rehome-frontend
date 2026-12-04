import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import WarehouseInventoryPage from '../../../../src/features/moderator/pages/WarehouseInventoryPage.jsx';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import { endTermService, inventoryService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { orgVerificationService } from '../../../../src/features/moderator/services/orgVerificationApi.js';
import { consignmentService } from '../../../../src/features/moderator/services/consignmentApi.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-1', accountId: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1', warehouseName: 'Kho Q7' },
  }),
}));

function Wrapper({ initialEntries = ['/moderator/end-of-term'], children }) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <Phase2Provider>{children}</Phase2Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
  vi.spyOn(orgVerificationService, 'getExistingOrganizations').mockResolvedValue({
    data: [
      {
        id: 'org-charity-1',
        name: 'Quỹ Tình Thương TP.HCM',
        orgType: 'Tổ chức từ thiện',
        verificationStatus: 'VERIFIED',
        status: 'ACTIVE',
      },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('U66: Unclaimed source labels and owner display on EndOfTermPage & Inventory', () => {
  it('renders source labels for END_OF_TERM, DEGRADED_NO_DECISION, INVALID_RETURN_NOT_COLLECTED and keeps legacy fallback', async () => {
    const items = [
      {
        id: 'Q7-END-001',
        sku: 'Q7-END-001',
        name: 'Áo khoác hết kỳ',
        status: 'UNCLAIMED',
        unclaimedReason: 'END_OF_TERM',
        currentPrice: 250000,
        memberFullName: 'Trần Thị Ký Gửi',
        memberCode: 'MEM-KG-01',
        allowedActions: ['TRANSFER'],
      },
      {
        id: 'Q7-DEG-002',
        sku: 'Q7-DEG-002',
        name: 'Đầm xuống cấp',
        status: 'UNCLAIMED',
        unclaimedReason: 'DEGRADED_NO_DECISION',
        currentPrice: 300000,
        memberFullName: 'Lê Văn Ký Gửi',
        memberCode: 'MEM-KG-02',
        allowedActions: ['TRANSFER'],
      },
      {
        id: 'Q7-INV-003',
        sku: 'Q7-INV-003',
        name: 'Áo sơ mi trả không hợp lệ',
        status: 'UNCLAIMED',
        unclaimedReason: 'INVALID_RETURN_NOT_COLLECTED',
        unclaimedOrderNo: 'ORD-2026-0048',
        currentPrice: 180000,
        memberFullName: 'Người Ký Gửi Không Phải Chủ',
        memberCode: 'MEM-KG-03',
        allowedActions: ['TRANSFER'],
      },
      {
        id: 'Q7-OLD-004',
        sku: 'Q7-OLD-004',
        name: 'Quần dữ liệu cũ',
        status: 'UNCLAIMED',
        currentPrice: 120000,
        memberFullName: 'Phạm Dữ Liệu Cũ',
        memberCode: 'MEM-KG-04',
        allowedActions: ['TRANSFER'],
      },
    ];

    vi.spyOn(endTermService, 'list').mockResolvedValue({
      items,
      content: items,
      totalElements: items.length,
      totalPages: 1,
    });

    // Simulate BE detail returning consignor info, and omitting unclaimedReason on /products/{sku}
    // so EndTermDetail falls back to listItem's unclaimedReason/unclaimedOrderNo.
    vi.spyOn(endTermService, 'read').mockImplementation(async (sku) => {
      const found = items.find((it) => it.sku === sku);
      return {
        id: found.id,
        sku: found.sku,
        name: found.name,
        status: found.status,
        currentPrice: found.currentPrice,
        member: {
          fullName: found.memberFullName,
          memberCode: found.memberCode,
          phone: '0901234567',
        },
        memberFullName: found.memberFullName,
        memberCode: found.memberCode,
        allowedActions: ['TRANSFER'],
      };
    });

    render(
      <Wrapper>
        <EndOfTermPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Q7-END-001')).toBeInTheDocument();
    expect(screen.getByText('Hết kỳ ký gửi, người ký gửi không nhận lại')).toBeInTheDocument();
    expect(screen.getByText('Hàng xuống cấp, người ký gửi không chọn phương án')).toBeInTheDocument();
    expect(screen.getByText('Hàng trả không hợp lệ, người mua không nhận lại · Đơn ORD-2026-0048')).toBeInTheDocument();
    // Legacy item without unclaimedReason keeps existing label
    expect(screen.getByText('Đã quá hạn xử lý')).toBeInTheDocument();
    // Consignor name must not appear on the list rows
    expect(screen.queryByText('Người Ký Gửi Không Phải Chủ')).not.toBeInTheDocument();

    // Open INVALID_RETURN_NOT_COLLECTED item detail
    const openButtons = screen.getAllByRole('button', { name: 'Mở xử lý' });
    fireEvent.click(openButtons[2]);

    const sourceBlock = await screen.findByTestId('endterm-unclaimed-source');
    expect(within(sourceBlock).getByText('Hàng trả không hợp lệ, người mua không nhận lại · Đơn ORD-2026-0048')).toBeInTheDocument();
    // Critical U66 rule: for INVALID_RETURN_NOT_COLLECTED, former owner is BUYER, so consignor must NOT be shown as owner
    expect(screen.queryByText('Người Ký Gửi Không Phải Chủ')).not.toBeInTheDocument();
    expect(screen.queryByText(/MEM-KG-03/)).not.toBeInTheDocument();
    // Charity transfer flow remains available
    expect(screen.getByRole('button', { name: 'Chuyển giao hàng vô thừa nhận' })).toBeInTheDocument();

    // Open END_OF_TERM item detail: consignor MemberSummary IS shown
    fireEvent.click(openButtons[0]);
    expect(await screen.findByText('Trần Thị Ký Gửi')).toBeInTheDocument();
    expect(within(screen.getByTestId('endterm-unclaimed-source')).getByText('Hết kỳ ký gửi, người ký gửi không nhận lại')).toBeInTheDocument();

    // Open legacy item detail (missing unclaimedReason): keeps existing MemberSummary and omits Nguồn vô thừa nhận
    fireEvent.click(openButtons[3]);
    expect(await screen.findByText('Phạm Dữ Liệu Cũ')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('endterm-unclaimed-source')).not.toBeInTheDocument();
    });
  });

  it('shows unclaimed source label on WarehouseInventoryPage UNCLAIMED tab and hides consignor on InventoryDetailPage for INVALID_RETURN_NOT_COLLECTED', async () => {
    const invalidReturnItem = {
      id: 'Q7-INV-099',
      sku: 'Q7-INV-099',
      name: 'Áo len trả không hợp lệ',
      status: 'UNCLAIMED',
      unclaimedReason: 'INVALID_RETURN_NOT_COLLECTED',
      unclaimedOrderNo: 'ORD-2026-9901',
      currentPrice: 220000,
      memberFullName: 'Người Ký Gửi Cũ',
      memberCode: 'MEM-OLD-99',
      photos: [],
    };
    const legacyItem = {
      id: 'Q7-OLD-100',
      sku: 'Q7-OLD-100',
      name: 'Váy vô thừa nhận cũ',
      status: 'UNCLAIMED',
      currentPrice: 150000,
      photos: [],
    };

    vi.spyOn(inventoryService, 'list').mockResolvedValue({
      items: [invalidReturnItem, legacyItem],
      content: [invalidReturnItem, legacyItem],
      totalElements: 2,
      totalPages: 1,
    });

    const { unmount } = render(
      <Wrapper initialEntries={['/moderator/inventory?status=UNCLAIMED']}>
        <WarehouseInventoryPage />
      </Wrapper>,
    );

    expect(
      await screen.findByText('Hàng trả không hợp lệ, người mua không nhận lại · Đơn ORD-2026-9901'),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('inventory-unclaimed-source-label')).toHaveLength(1);
    unmount();

    vi.spyOn(inventoryService, 'read').mockResolvedValue(invalidReturnItem);
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue(null);

    render(
      <Wrapper initialEntries={['/moderator/inventory/Q7-INV-099']}>
        <Routes>
          <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        </Routes>
      </Wrapper>,
    );

    const detailSource = await screen.findByTestId('inventory-detail-unclaimed-source');
    expect(
      within(detailSource).getByText('Hàng trả không hợp lệ, người mua không nhận lại · Đơn ORD-2026-9901'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Người Ký Gửi Cũ')).not.toBeInTheDocument();
    expect(screen.queryByText('Người ký gửi:')).not.toBeInTheDocument();
  });
});
