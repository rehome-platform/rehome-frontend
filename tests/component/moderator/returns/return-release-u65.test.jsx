import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import baseApi from '../../../../src/services/baseApi.js';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import ReturnProcessingPage from '../../../../src/features/moderator/pages/ReturnProcessingPage.jsx';
import { ReturnInspectionVerdict } from '../../../../src/features/moderator/components/returns/ReturnSections.jsx';
import { mapReturnItem, returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'mod-01', accountId: 'mod-01', email: 'mod01@rehome.vn', warehouseId: 'wh-main', role: 'MODERATOR' },
    isAuthenticated: true,
  }),
}));

function renderReturnsPage(initialEntry = '/moderator/returns') {
  return render(
    <ToastProvider>
      <Phase2Provider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/moderator/returns" element={<ReturnProcessingPage />} />
          </Routes>
        </MemoryRouter>
      </Phase2Provider>
    </ToastProvider>,
  );
}

describe('U65: Return shift release uses queueService.release(queueItemId) and hides button when queueItemId is null', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('mapReturnItem extracts raw.queueItemId accurately and normalizes empty/missing values to null', () => {
    expect(mapReturnItem({ id: 'ret-1', queueItemId: 'q-ret-100' }).queueItemId).toBe('q-ret-100');
    expect(mapReturnItem({ id: 'ret-2', queueItemId: '  q-ret-200  ' }).queueItemId).toBe('q-ret-200');
    expect(mapReturnItem({ id: 'ret-3', queueId: 'q-ret-300' }).queueItemId).toBe('q-ret-300');
    expect(mapReturnItem({ id: 'ret-4', queueItemId: null }).queueItemId).toBeNull();
    expect(mapReturnItem({ id: 'ret-5', queueItemId: '   ' }).queueItemId).toBeNull();
    expect(mapReturnItem({ id: 'ret-6' }).queueItemId).toBeNull();
  });

  it('removes legacy returnService.release pointing to /return-requests/{id}/release', () => {
    expect(returnService.release).toBeUndefined();
  });

  it('calls POST /queues/{queueItemId}/release via queueService.release when confirming "Nhả việc"', async () => {
    const returnItem = {
      id: 'ret-u65-1',
      orderId: 'ord-u65-1',
      orderNo: 'OD-2026-00065',
      status: 'PENDING_APPROVAL',
      rawStatus: 'PENDING',
      reason: 'Không đúng mô tả',
      buyerName: 'Nguyễn Văn A',
      sku: 'HCM-AT-000065',
      itemName: 'Áo sơ mi linen',
      amount: 250000,
      queueItemId: 'q-ret-u65-1',
      claimedBy: 'mod-01',
    };

    vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: [returnItem] });
    vi.spyOn(returnService, 'detail').mockResolvedValue(returnItem);
    const reqSpy = vi.spyOn(baseApi, 'request').mockResolvedValue({ data: { isSuccess: true, result: null } });

    renderReturnsPage('/moderator/returns?id=ret-u65-1');

    const releaseBtn = await screen.findByRole('button', { name: 'Nhả việc' });
    fireEvent.click(releaseBtn);

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nhả việc' }));

    await waitFor(() => {
      expect(reqSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'post',
          url: '/queues/q-ret-u65-1/release',
        }),
      );
    });
    expect(reqSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('/return-requests/'),
      }),
    );
  });

  it('hides "Nhả việc" button in ReturnProcessingPage banner when queueItemId is null', async () => {
    const returnItemNoQueue = {
      id: 'ret-u65-2',
      orderId: 'ord-u65-2',
      orderNo: 'OD-2026-00066',
      status: 'PENDING_APPROVAL',
      rawStatus: 'PENDING',
      reason: 'Sai kích thước',
      buyerName: 'Trần Thị B',
      sku: 'HCM-AT-000066',
      itemName: 'Váy midi',
      amount: 320000,
      queueItemId: null,
      claimedBy: 'mod-01',
    };

    vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: [returnItemNoQueue] });
    vi.spyOn(returnService, 'detail').mockResolvedValue(returnItemNoQueue);
    const releaseSpy = vi.spyOn(queueService, 'release');

    renderReturnsPage('/moderator/returns?id=ret-u65-2');

    const banner = await screen.findByTestId('return-claim-banner');
    expect(banner.textContent).toContain('Bạn đang phụ trách yêu cầu trả hàng này.');
    expect(screen.queryByRole('button', { name: 'Nhả việc' })).not.toBeInTheDocument();
    expect(releaseSpy).not.toHaveBeenCalled();
  });

  it('hides "Chuyển cho người khác" button in ReturnInspectionVerdict when queueItemId is null and shows it when present', () => {
    const onRelease = vi.fn();
    const { rerender } = render(
      <ToastProvider>
        <ReturnInspectionVerdict
          selectedItem={{ id: 'ret-u65-3', queueItemId: null, isInspectorSelf: true, stockInDate: '01/12/2026' }}
          inspectionVerdict=""
          setInspectionVerdict={() => {}}
          invalidReason=""
          setInvalidReason={() => {}}
          handleSaveInspection={() => {}}
          handleReleaseReturn={onRelease}
          releasingReturn={false}
        />
      </ToastProvider>,
    );

    expect(screen.getByText(/kiểm định lúc nhập điểm ký gửi/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chuyển cho/i })).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <ReturnInspectionVerdict
          selectedItem={{ id: 'ret-u65-3', queueItemId: 'q-ret-u65-3', isInspectorSelf: true, stockInDate: '01/12/2026' }}
          inspectionVerdict=""
          setInspectionVerdict={() => {}}
          invalidReason=""
          setInvalidReason={() => {}}
          handleSaveInspection={() => {}}
          handleReleaseReturn={onRelease}
          releasingReturn={false}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Chuyển cho/i }));
    expect(onRelease).toHaveBeenCalledTimes(1);
  });
});
