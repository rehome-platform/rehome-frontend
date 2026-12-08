import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { API_BASE_URL } from '../../../src/configs/api.config.js';
import { Phase2Provider } from '../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';
import ProductEditModal from '../../../src/features/moderator/components/ProductEditModal.jsx';
import InventoryDetailPage from '../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import CategoryBrandPage from '../../../src/features/moderator/pages/CategoryBrandPage.jsx';
import OrgVerificationPage from '../../../src/features/moderator/pages/OrgVerificationPage.jsx';
import EndOfTermPage from '../../../src/features/moderator/pages/EndOfTermPage.jsx';
import { catalogService, inventoryService, endTermService } from '../../../src/features/moderator/services/warehouseApi.js';
import { orgVerificationService } from '../../../src/features/moderator/services/orgVerificationApi.js';
import { catalogPayload, catalogResult } from '../../../src/features/moderator/models/catalogApiModel.js';

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-1', accountId: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1', warehouseName: 'Kho Q7' },
  }),
}));

vi.mock('../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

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

function Wrapper({ initialEntries = ['/'], children }) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <Phase2Provider>{children}</Phase2Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe('W6: Persist product color/description and brand country (B8)', () => {
  it('maps brand country in catalogResult and sends country in catalogPayload', () => {
    const res = catalogResult([[], [], [{ id: 'b1', name: 'Uniqlo', country: 'Nhật Bản', status: 'ACTIVE' }], []]);
    expect(res.brands[0].country).toBe('Nhật Bản');

    expect(catalogPayload('brand', null, { name: 'Muji', country: 'Nhật Bản' })).toEqual({
      name: 'Muji',
      country: 'Nhật Bản',
    });
    expect(catalogPayload('brand', 'b1', { name: 'Muji', country: '', status: 'ACTIVE' })).toEqual({
      name: 'Muji',
      status: 'ACTIVE',
      country: '',
    });
  });

  it('edits and sends color and description in ProductEditModal and displays them on InventoryDetailPage', async () => {
    vi.spyOn(catalogService, 'list').mockResolvedValue({
      categories: [{ id: 'c1', name: 'Áo sơ mi', tryonSlot: 'TOP', hidden: false }],
      brands: [{ id: 'b1', name: 'Uniqlo', country: 'Nhật Bản', hidden: false }],
    });
    const updateSpy = vi.spyOn(inventoryService, 'update').mockResolvedValue({
      id: 'Q7-AK-001',
      sku: 'Q7-AK-001',
      status: 'ON_SALE',
      name: 'Áo sơ mi',
      color: 'Xanh rêu',
      description: 'Vải cotton mềm',
      photos: ['https://cdn.example/1.jpg'],
    });

    const modalView = render(
      <Wrapper>
        <ProductEditModal
          isOpen
          item={{
            id: 'Q7-AK-001',
            sku: 'Q7-AK-001',
            status: 'ON_SALE',
            name: 'Áo sơ mi',
            categoryId: 'c1',
            categoryName: 'Áo sơ mi',
            color: 'Trắng',
            description: 'Mô tả cũ',
            photos: ['https://cdn.example/1.jpg'],
          }}
          onUpdated={vi.fn()}
          onClose={vi.fn()}
        />
      </Wrapper>,
    );

    fireEvent.change(screen.getByLabelText(/Màu sắc/i), { target: { value: 'Khác' } });
    fireEvent.change(screen.getByLabelText(/Nhập màu sắc khác/i), { target: { value: 'Xanh rêu' } });
    fireEvent.change(screen.getByLabelText(/Mô tả bán hàng/i), { target: { value: 'Vải cotton mềm' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('Q7-AK-001', {
        name: 'Áo sơ mi',
        photoUrls: ['https://cdn.example/1.jpg'],
        color: 'Xanh rêu',
        description: 'Vải cotton mềm',
      });
    });
    modalView.unmount();

    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'Q7-AK-001',
      sku: 'Q7-AK-001',
      status: 'ON_SALE',
      name: 'Áo sơ mi',
      brandName: 'Uniqlo',
      size: 'M',
      color: 'Xanh rêu',
      description: 'Vải cotton mềm',
      currentPrice: 200000,
      photos: [],
    });

    render(
      <Wrapper initialEntries={['/moderator/inventory/Q7-AK-001']}>
        <Routes>
          <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        </Routes>
      </Wrapper>,
    );

    expect(await screen.findByText(/Màu Xanh rêu/i)).toBeInTheDocument();
    expect(screen.getByText('Vải cotton mềm')).toBeInTheDocument();
  });

  it('displays brand country column on CategoryBrandPage brands tab', async () => {
    vi.spyOn(catalogService, 'list').mockResolvedValue({
      categories: [],
      brands: [{ id: 'b1', name: 'Uniqlo', country: 'Nhật Bản', hidden: false }],
    });

    render(
      <Wrapper initialEntries={['/moderator/catalog?tab=brands']}>
        <CategoryBrandPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Uniqlo')).toBeInTheDocument();
    expect(screen.getByText('Nhật Bản')).toBeInTheDocument();
  });
});

describe('W11: Organization verification note persists and renders (B9)', () => {
  it('sends verification note on approve and renders saved verificationNote for approved org', async () => {
    let sentBody = null;
    server.use(
      http.post(`${API_BASE_URL}/api/organizations/org-w11/verify`, async ({ request }) => {
        sentBody = await request.json();
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            accountId: 'org-w11',
            verificationStatus: 'VERIFIED',
            verificationNote: sentBody.note,
          },
        });
      }),
    );

    vi.spyOn(orgVerificationService, 'getQueue').mockResolvedValue({
      data: [{ id: 'q-org-1', refId: 'org-w11', status: 'PENDING', createdAt: '2026-11-30T01:00:00Z' }],
      total: 1,
    });
    vi.spyOn(orgVerificationService, 'getLegalChanges').mockResolvedValue({ data: [], total: 0 });
    vi.spyOn(orgVerificationService, 'getExistingOrganizations').mockResolvedValue({ data: [], total: 0 });
    vi.spyOn(orgVerificationService, 'getOrgDetail').mockResolvedValue({
      accountId: 'org-w11',
      legalName: 'Quỹ Ánh Sáng',
      displayName: 'Quỹ Ánh Sáng',
      orgType: 'Tổ chức từ thiện',
      taxCode: 'không có',
      verificationStatus: 'PENDING',
      verificationNote: null,
      documents: [],
    });

    render(
      <Wrapper>
        <OrgVerificationPage />
      </Wrapper>,
    );

    const openBtn = await screen.findByRole('button', { name: 'Xác minh' });
    fireEvent.click(openBtn);

    const checkboxes = await screen.findAllByRole('checkbox');
    checkboxes.forEach((cb) => {
      if (!cb.disabled && !cb.checked) fireEvent.click(cb);
    });

    const noteInput = screen.getByPlaceholderText(/Ghi chú chi tiết cuộc gọi/i);
    fireEvent.change(noteInput, { target: { value: 'Đã đối chiếu giấy tờ bản gốc qua video call' } });

    fireEvent.click(screen.getByRole('button', { name: /Xác thực tổ chức/i }));
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Xác thực ngay' }));

    await waitFor(() => {
      expect(sentBody).toEqual({ note: 'Đã đối chiếu giấy tờ bản gốc qua video call' });
    });

    // Switch to Approved tab and reopen detail -> saved verificationNote should appear
    fireEvent.click(screen.getByRole('button', { name: /Đã xác thực/i }));
    const reviewApproved = await screen.findByRole('button', { name: /Xem hồ sơ/i });
    fireEvent.click(reviewApproved);

    expect(await screen.findAllByText('Đã đối chiếu giấy tờ bản gốc qua video call')).not.toHaveLength(0);
  });
});

describe('W32: Charity transfer selects verified organization and sends organizationId (B7)', () => {
  it('loads verified organizations from GET /api/organizations and sends { organizationId }', async () => {
    const orgUuid = '22222222-2222-4222-8222-222222222222';
    let transferPayload = null;
    server.use(
      http.get(`${API_BASE_URL}/api/organizations`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: {
            content: [
              { id: orgUuid, displayName: 'Mái Ấm Hy Vọng', orgType: 'Tổ chức từ thiện', operationScope: 'TP.HCM' },
            ],
            totalElements: 1,
          },
        }),
      ),
      http.post(`${API_BASE_URL}/products/SKU-UNC-1/unclaimed/confirm-transfer`, async ({ request }) => {
        transferPayload = await request.json();
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { id: 'SKU-UNC-1', status: 'DONATED' },
        });
      }),
    );

    vi.spyOn(endTermService, 'list').mockResolvedValue({
      items: [{ id: 'SKU-UNC-1', sku: 'SKU-UNC-1', name: 'Áo khoác dạ', status: 'UNCLAIMED' }],
      totalPages: 1,
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(endTermService, 'read').mockResolvedValue({
      id: 'SKU-UNC-1',
      sku: 'SKU-UNC-1',
      name: 'Áo khoác dạ',
      status: 'UNCLAIMED',
      allowedActions: ['TRANSFER'],
    });

    render(
      <Wrapper initialEntries={['/moderator/end-of-term?sku=SKU-UNC-1']}>
        <EndOfTermPage />
      </Wrapper>,
    );

    const select = await screen.findByLabelText(/Tổ chức từ thiện nhận chuyển giao/i);
    await waitFor(() => expect(screen.getByText(/Mái Ấm Hy Vọng/)).toBeInTheDocument());

    fireEvent.change(select, { target: { value: orgUuid } });
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giao hàng vô thừa nhận' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(transferPayload).toEqual({ organizationId: orgUuid });
    });
  });
});
