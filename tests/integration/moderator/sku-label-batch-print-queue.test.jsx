import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { API_BASE_URL } from '../../../src/configs/api.config.js';
import { Phase2Provider } from '../../../src/features/moderator/hooks/warehouseHooks.jsx';
import ConsignmentPrintQueuePage from '../../../src/features/moderator/pages/ConsignmentPrintQueuePage.jsx';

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
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  URL.createObjectURL = vi.fn(() => 'blob:a4-batch-pdf');
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});

afterAll(() => {
  server.close();
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
});

describe('W12 + W26: Batch A4 SKU labels & persistent print queue across days (B13)', () => {
  it('loads unprinted items including older days, downloads 1 combined A4 PDF, and persists printed status on BE only after explicit confirmation', async () => {
    let pendingItems = [
      { id: 'Q7-OLD-001', name: 'Áo khoác nhập hôm qua', status: 'ON_SALE', stockInDate: '2026-11-28T04:00:00Z', labelPrintedAt: null },
      { id: 'Q7-NEW-002', name: 'Quần jean nhập hôm nay', status: 'WAREHOUSE', stockInDate: '2026-11-30T04:00:00Z', labelPrintedAt: null },
    ];
    const pdfBodies = [];
    const printedBodies = [];

    server.use(
      http.get(`${API_BASE_URL}/products/sku-labels/pending`, () =>
        HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: { content: pendingItems, totalElements: pendingItems.length, totalPages: 1, page: 0 },
        }),
      ),
      http.post(`${API_BASE_URL}/products/sku-labels`, async ({ request }) => {
        pdfBodies.push(await request.json());
        return new HttpResponse('%PDF-1.4-A4-COMBINED', { headers: { 'Content-Type': 'application/pdf' } });
      }),
      http.post(`${API_BASE_URL}/products/sku-labels/printed`, async ({ request }) => {
        const body = await request.json();
        printedBodies.push(body);
        pendingItems = pendingItems.filter((item) => !body.productIds.includes(item.id));
        return HttpResponse.json({
          isSuccess: true,
          statusCode: 200,
          result: body.productIds.map((id) => ({ id, labelPrintedAt: '2026-11-30T06:00:00Z' })),
        });
      }),
    );

    render(
      <MemoryRouter initialEntries={['/moderator/consignments/print-queue']}>
        <Phase2Provider>
          <ConsignmentPrintQueuePage />
        </Phase2Provider>
      </MemoryRouter>,
    );

    // Both yesterday's and today's unprinted items appear
    expect((await screen.findAllByText('Áo khoác nhập hôm qua')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Quần jean nhập hôm nay').length).toBeGreaterThan(0);

    // Select both items and download 1 combined A4 PDF
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn tất cả' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tải PDF 2 tem (A4)' }));

    await waitFor(() => {
      expect(pdfBodies).toEqual([{ productIds: ['Q7-OLD-001', 'Q7-NEW-002'] }]);
    });
    // Single combined download click, NOT 2 separate files
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    // Download alone does NOT call /printed or touch localStorage
    expect(printedBodies).toHaveLength(0);
    expect(localStorage.getItem('rehome_printed_sku_labels')).toBeNull();

    // Confirm printed -> opens confirm dialog -> calls POST /products/sku-labels/printed and removes items from queue
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã in (2 tem)' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Đã in xong' }));
    await waitFor(() => {
      expect(printedBodies).toEqual([{ productIds: ['Q7-OLD-001', 'Q7-NEW-002'] }]);
    });
    await waitFor(() => {
      expect(screen.queryByText('Áo khoác nhập hôm qua')).not.toBeInTheDocument();
      expect(screen.queryByText('Quần jean nhập hôm nay')).not.toBeInTheDocument();
    });
    expect(localStorage.getItem('rehome_printed_sku_labels')).toBeNull();
  });
});
