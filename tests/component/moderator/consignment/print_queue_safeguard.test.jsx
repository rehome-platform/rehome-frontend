import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import ConsignmentPrintQueuePage from '../../../../src/features/moderator/pages/ConsignmentPrintQueuePage.jsx';
import { skuLabelService } from '../../../../src/features/moderator/services/warehouseApi.js';
import * as labelDownload from '../../../../src/features/moderator/services/skuLabelApi.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho A' },
    isAuthenticated: true,
  }),
}));

const SAMPLE_ITEMS = [
  { sku: 'Q7-AK-000101', name: 'Áo khoác kaki', brandName: 'Zara', warehouseName: 'KHO QUẬN 7' },
  { sku: 'Q7-QJ-000102', name: 'Quần jean xanh', brandName: 'Uniqlo', warehouseName: 'KHO QUẬN 7' },
];

function renderPage(initialEntries = ['/moderator/consignments/print-queue']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Phase2Provider>
        <ConsignmentPrintQueuePage />
      </Phase2Provider>
    </MemoryRouter>,
  );
}

function setupMocks({ items = SAMPLE_ITEMS, markPrintedImpl } = {}) {
  let currentItems = [...items];
  vi.spyOn(skuLabelService, 'list').mockImplementation(async () => currentItems);
  const pdfSpy = vi
    .spyOn(skuLabelService, 'pdf')
    .mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
  const markSpy = vi.spyOn(skuLabelService, 'markPrinted').mockImplementation(
    markPrintedImpl ||
      (async (skus) => {
        currentItems = currentItems.filter((item) => !skus.includes(item.sku));
      }),
  );
  const downloadSpy = vi.spyOn(labelDownload, 'downloadLabelPdf').mockImplementation(() => {});
  return { pdfSpy, markSpy, downloadSpy };
}

async function selectFirstAndDownload() {
  const checkbox = await screen.findByRole('checkbox', { name: 'Chọn Q7-AK-000101' });
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'Tải PDF 1 tem (A4)' }));
  await screen.findByRole('button', { name: 'Tải lại PDF A4' });
}

describe('P0.3a: Print queue anti-double-click safeguard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('downloads PDF and renders "Tải lại PDF A4" before "Xác nhận đã in" in DOM order', async () => {
    const { pdfSpy, downloadSpy, markSpy } = setupMocks();
    renderPage();

    await selectFirstAndDownload();

    expect(pdfSpy).toHaveBeenCalledWith(['Q7-AK-000101'], expect.anything());
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).not.toHaveBeenCalled();

    const reloadBtn = screen.getByRole('button', { name: 'Tải lại PDF A4' });
    const otherBatchBtn = screen.getByRole('button', { name: 'Chọn lô khác' });
    const confirmTriggerBtn = screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' });

    const reloadBeforeConfirm =
      reloadBtn.compareDocumentPosition(confirmTriggerBtn) & Node.DOCUMENT_POSITION_FOLLOWING;
    const otherBeforeConfirm =
      otherBatchBtn.compareDocumentPosition(confirmTriggerBtn) & Node.DOCUMENT_POSITION_FOLLOWING;

    expect(reloadBeforeConfirm).toBeTruthy();
    expect(otherBeforeConfirm).toBeTruthy();
  });

  it('opens ConfirmDialog "Xác nhận đã in đủ tem?" on click and calls markPrinted only after "Đã in xong" is clicked', async () => {
    const { markSpy } = setupMocks();
    renderPage();

    await selectFirstAndDownload();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Xác nhận đã in đủ tem?')).toBeInTheDocument();
    expect(markSpy).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Đã in xong' }));

    await waitFor(() => {
      expect(markSpy).toHaveBeenCalledWith(['Q7-AK-000101'], expect.anything());
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText(/Đã xác nhận in xong 1 tem và cập nhật hàng đợi/i)).toBeInTheDocument();
  });

  it('keeps pendingConfirmSkus intact without calling markPrinted when "Hủy" is clicked', async () => {
    const { markSpy } = setupMocks();
    renderPage();

    await selectFirstAndDownload();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(markSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Tải lại PDF A4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' })).toBeInTheDocument();
  });

  it('prevents closing dialog while markingBusy and closes dialog even if markPrinted fails', async () => {
    let rejectMark;
    const { markSpy } = setupMocks({
      markPrintedImpl: () =>
        new Promise((_, reject) => {
          rejectMark = reject;
        }),
    });
    renderPage();

    await selectFirstAndDownload();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đã in xong' }));

    expect(markSpy).toHaveBeenCalledTimes(1);
    // While markingBusy is true, Escape / Cancel should not close the dialog
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    rejectMark(new Error('Lỗi cập nhật trạng thái in'));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Lỗi cập nhật trạng thái in');
    // Pending batch remains available for retry
    expect(screen.getByRole('button', { name: 'Xác nhận đã in (1 tem)' })).toBeInTheDocument();
  });
});
