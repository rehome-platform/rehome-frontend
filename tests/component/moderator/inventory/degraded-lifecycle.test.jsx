import React from 'react';
import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useReturnProcessing } from '../../../../src/features/moderator/hooks/useReturnProcessing.jsx';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import {
  ReturnInspectionVerdict,
  ReturnOutcomeDialog,
} from '../../../../src/features/moderator/components/returns/ReturnSections.jsx';
import { DegradedCaseSummary } from '../../../../src/features/moderator/components/DegradedCaseDetails.jsx';
import { CounterHandoverTask } from '../../../../src/features/moderator/components/counter/CounterHandoverTask.jsx';

const item = {
  id: 'return-1',
  productId: 'product-1',
  sku: 'display-sku',
  status: 'RECEIVED_INSPECT',
  rawStatus: 'INSPECTING',
  compensationAmount: 200000,
  degradedCompensationRate: 0.5,
  halfCompensationAmount: 100000,
};
const wrapper = ({ children }) => <MemoryRouter>{children}</MemoryRouter>;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: [item] });
  vi.spyOn(returnService, 'list').mockResolvedValue({ data: [item] });
  vi.spyOn(returnService, 'detail').mockResolvedValue(item);
  vi.spyOn(returnService, 'inspect').mockResolvedValue({});
  vi.spyOn(returnService, 'resolveValid').mockResolvedValue({ status: 'VALID', resolvedAt: '2026-11-11T10:00:00Z', refundAmount: 200000 });
  vi.spyOn(returnService, 'applyItemAction').mockResolvedValue({ status: 'VALID', itemAction: 'DEGRADED', degraded: true });
  vi.spyOn(returnService, 'createDegradedCase').mockResolvedValue({ id: 'case-1' });
  vi.spyOn(inventoryService, 'upload').mockImplementation(async file => ({ url: `https://photos.test/${file.name}` }));
});

async function openInspection() {
  const hook = renderHook(() => useReturnProcessing(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await act(async () => { await hook.result.current.handleOpenInspect(item); });
  return hook;
}

it('VALID verdict opens step 2/2 modal, keeps item in PENDING_DISPOSITION if dismissed, and submits DEGRADED via applyItemAction with 2+ photos & note', async () => {
  const { result } = await openInspection();
  await act(async () => {
    await result.current.uploadEvidence([
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
    result.current.setInspectionVerdict('VALID');
  });

  // Step 1/2: VALID verdict -> inspect (degraded: false) + resolveValid -> opens modal Bước 2/2
  returnService.listForWorkspace.mockResolvedValue({
    data: [{ ...item, status: 'RESOLVED', rawStatus: 'VALID', itemAction: null, degraded: false }],
  });
  await act(async () => { await result.current.handleSaveInspection(); });

  expect(returnService.inspect).toHaveBeenCalledWith(
    item.id,
    expect.objectContaining({
      matchesOriginal: true,
      degraded: false,
      evidenceImageUrls: ['https://photos.test/a.jpg', 'https://photos.test/b.jpg'],
    }),
  );
  expect(returnService.resolveValid).toHaveBeenCalledTimes(1);
  expect(returnService.resolveValid).toHaveBeenCalledWith(item.id);
  expect(result.current.isOutcomeModalOpen).toBe(true);

  // Closing modal keeps the item in PENDING_DISPOSITION (Chờ phân loại hoàn)
  await act(async () => {
    result.current.setIsOutcomeModalOpen(false);
    result.current.handleBackToQueue();
  });
  expect(result.current.activeTab).toBe('PENDING_DISPOSITION');
  expect(result.current.tabCounts.PENDING_DISPOSITION).toBe(1);

  // Re-open modal from queue and submit DEGRADED without enough photos/note -> blocked
  returnService.detail.mockResolvedValue({ ...item, status: 'RESOLVED', rawStatus: 'VALID', itemAction: null, degraded: false });
  await act(async () => { await result.current.sections.ReturnQueueTable.handleOpenOutcomeModal(item); });
  expect(result.current.isOutcomeModalOpen).toBe(true);

  await act(async () => {
    await result.current.handleConfirmOutcome('DEGRADED', {
      evidenceImageUrls: ['https://photos.test/d1.jpg'],
      conditionNote: 'Rách đường may',
    });
  });
  expect(returnService.applyItemAction).not.toHaveBeenCalled();

  await act(async () => {
    await result.current.handleConfirmOutcome('DEGRADED', {
      evidenceImageUrls: ['https://photos.test/d1.jpg', 'https://photos.test/d2.jpg'],
      conditionNote: '   ',
    });
  });
  expect(returnService.applyItemAction).not.toHaveBeenCalled();

  // Submit DEGRADED with 2 photos + note -> calls applyItemAction
  await act(async () => {
    await result.current.handleConfirmOutcome('DEGRADED', {
      evidenceImageUrls: ['https://photos.test/d1.jpg', 'https://photos.test/d2.jpg'],
      conditionNote: 'Móp góc hộp khi trả về',
    });
  });
  expect(returnService.applyItemAction).toHaveBeenCalledTimes(1);
  expect(returnService.applyItemAction).toHaveBeenCalledWith(item.id, 'DEGRADED', {
    evidenceImageUrls: ['https://photos.test/d1.jpg', 'https://photos.test/d2.jpg'],
    conditionNote: 'Móp góc hộp khi trả về',
  });
  expect(result.current.isOutcomeModalOpen).toBe(false);
  expect(result.current.viewMode).toBe('QUEUE');
});

it('ReturnOutcomeDialog Bước 2/2 requires 2-5 photos and description for DEGRADED and submits them', async () => {
  const handleConfirmOutcome = vi.fn();
  render(
    <ReturnOutcomeDialog
      isOutcomeModalOpen={true}
      setIsOutcomeModalOpen={() => {}}
      selectedItem={{ ...item, status: 'RESOLVED', rawStatus: 'VALID', itemAction: null }}
      handleConfirmOutcome={handleConfirmOutcome}
    />,
  );

  expect(screen.getByText(/Bước 2 \/ 2/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Hàng xuống cấp/i }));

  const confirmBtn = screen.getByRole('button', { name: 'Xác nhận xử lý' });
  expect(confirmBtn).toBeDisabled();

  const fileInput = screen.getByLabelText('Tải ảnh hàng xuống cấp');
  await act(async () => {
    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(['1'], 'dmg1.jpg', { type: 'image/jpeg' }),
          new File(['2'], 'dmg2.jpg', { type: 'image/jpeg' }),
        ],
      },
    });
  });
  expect(confirmBtn).toBeDisabled();

  fireEvent.change(screen.getByLabelText(/Mô tả hiện trạng hư hỏng/i), {
    target: { value: 'Hỏng khóa kéo khi hoàn về' },
  });
  expect(confirmBtn).toBeEnabled();

  fireEvent.click(confirmBtn);
  expect(handleConfirmOutcome).toHaveBeenCalledWith('DEGRADED', {
    evidenceImageUrls: ['https://photos.test/dmg1.jpg', 'https://photos.test/dmg2.jpg'],
    conditionNote: 'Hỏng khóa kéo khi hoàn về',
  });

  // Degraded case opened from return displays "Hỏng khi trả về"
  render(
    <DegradedCaseSummary
      item={{
        id: 'case-ret-1',
        productId: 'product-1',
        productName: 'Túi xách',
        source: 'RETURN',
        compensationAmount: 200000,
        degradedCompensationRate: 0.5,
      }}
    />,
  );
  expect(screen.getByTestId('degraded-source-badge')).toHaveTextContent('Hỏng khi trả về');
});

it('calls inspect with degraded: false before resolveValid when handleConfirmOutcome runs on non-VALID item', async () => {
  const { result } = await openInspection();
  await act(async () => {
    await result.current.uploadEvidence([
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
  });
  const callOrder = [];
  returnService.inspect.mockImplementation(async (...args) => {
    callOrder.push(['inspect', args]);
    return {};
  });
  returnService.resolveValid.mockImplementation(async (...args) => {
    callOrder.push(['resolveValid', args]);
    return { status: 'VALID', itemAction: 'RELIST' };
  });

  await act(async () => {
    await result.current.handleConfirmOutcome('RELIST');
  });

  expect(callOrder.map(([name]) => name)).toEqual(['inspect', 'resolveValid']);
  expect(returnService.inspect).toHaveBeenCalledWith(
    item.id,
    expect.objectContaining({
      degraded: false,
      evidenceImageUrls: ['https://photos.test/a.jpg', 'https://photos.test/b.jpg'],
    }),
  );
  expect(returnService.resolveValid).toHaveBeenCalledWith(item.id, 'RELIST');
});

it('U70: Step 3 verdict only offers 2 options (VALID and INVALID) without duplicate degraded option', () => {
  const setVerdict = vi.fn();
  render(
    <ReturnInspectionVerdict
      evidenceReady={true}
      selectedItem={item}
      inspectionVerdict=""
      setInspectionVerdict={setVerdict}
      invalidReason=""
      setInvalidReason={() => {}}
      handleSaveInspection={() => {}}
    />,
  );
  expect(screen.queryByText(/Quy trình phát hiện bất thường/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Báo hàng xuống cấp/i })).not.toBeInTheDocument();
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  expect(screen.getByLabelText(/Hợp lệ — hoàn tiền cho người mua/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Không hợp lệ — không hoàn tiền/i)).toBeInTheDocument();
  expect(screen.queryByLabelText(/Hợp lệ — hàng hỏng khi vận chuyển trả về/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/nếu chọn hàng hỏng khi trả về/i)).not.toBeInTheDocument();
});

it('does not invent a pickup deadline when absent, and shows pickupDeadline + source badge when present at the counter', () => {
  const { rerender } = render(
    <CounterHandoverTask
      context="DEGRADED_ITEM_PICKUP"
      item={{ id: 'case-1', productId: 'product-1', paidAmount: 0, compensationAmount: 100000 }}
      setConfirmHandover={() => {}}
    />,
  );
  expect(screen.queryByText(/30 ngày/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Hạn lấy:/)).not.toBeInTheDocument();
  expect(screen.getByText(/0.*₫/)).toBeInTheDocument();

  rerender(
    <CounterHandoverTask
      context="DEGRADED_ITEM_PICKUP"
      item={{
        id: 'case-1',
        productId: 'product-1',
        paidAmount: 100000,
        compensationAmount: 200000,
        source: 'STORAGE',
        pickupDeadline: '2026-12-20T10:00:00Z',
      }}
      setConfirmHandover={() => {}}
    />,
  );
  expect(screen.getByText(/Hạn lấy:/)).toBeInTheDocument();
  expect(screen.getByText(/20\/12\/2026/)).toBeInTheDocument();
  expect(screen.getByText('Hỏng khi bảo quản')).toBeInTheDocument();
});
