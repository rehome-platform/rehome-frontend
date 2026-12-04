import React from 'react';
import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useReturnProcessing } from '../../../../src/features/moderator/hooks/useReturnProcessing.jsx';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { ReturnInspectionVerdict } from '../../../../src/features/moderator/components/returns/ReturnSections.jsx';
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
  vi.spyOn(returnService, 'resolveValid').mockResolvedValue({ status: 'VALID', degraded: true, resolvedAt: '2026-11-11T10:00:00Z' });
  vi.spyOn(returnService, 'createDegradedCase').mockResolvedValue({ id: 'case-1' });
  vi.spyOn(inventoryService, 'upload').mockImplementation(async file => ({ url: `https://photos.test/${file.name}` }));
});

async function openInspection() {
  const hook = renderHook(() => useReturnProcessing(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await act(async () => { await hook.result.current.handleOpenInspect(item); });
  return hook;
}

it('blocks VALID_DEGRADED inspection with missing evidence or notes', async () => {
  const { result } = await openInspection();
  await act(async () => {
    result.current.setInspectionVerdict('VALID_DEGRADED');
    result.current.setDegradedNotes('Damage');
  });
  await act(async () => { await result.current.handleSaveInspection(); });
  expect(returnService.inspect).not.toHaveBeenCalled();
  expect(returnService.resolveValid).not.toHaveBeenCalled();

  await act(async () => {
    await result.current.uploadEvidence([
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
    result.current.setDegradedNotes('   ');
  });
  await act(async () => { await result.current.handleSaveInspection(); });
  expect(returnService.resolveValid).not.toHaveBeenCalled();
});

it('sends 1 single resolveValid call (no inspect) for VALID_DEGRADED with degraded + evidenceImageUrls + conditionNote', async () => {
  const { result } = await openInspection();
  await act(async () => {
    await result.current.uploadEvidence([
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
    result.current.setInspectionVerdict('VALID_DEGRADED');
    result.current.setDegradedNotes('  Actual damage  ');
  });
  await act(async () => { await result.current.handleSaveInspection(); });

  expect(returnService.inspect).not.toHaveBeenCalled();
  expect(returnService.resolveValid).toHaveBeenCalledTimes(1);
  expect(returnService.resolveValid).toHaveBeenCalledWith(
    item.id,
    undefined,
    expect.objectContaining({
      degraded: true,
      conditionNote: 'Actual damage',
      evidenceImageUrls: ['https://photos.test/a.jpg', 'https://photos.test/b.jpg'],
    }),
  );
  expect(returnService.createDegradedCase).not.toHaveBeenCalled();
  expect(result.current.selectedItem.productId).toBe('product-1');
  expect(result.current.viewMode).toBe('DEGRADED_CASE');
  await act(async () => { await result.current.handleSaveInspection(); });
  expect(returnService.resolveValid).toHaveBeenCalledTimes(1);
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

it('removes "Quy trình phát hiện bất thường" block and offers 3 verdict options with 2 compensation tiers preview for VALID_DEGRADED', () => {
  const setVerdict = vi.fn();
  const setNotes = vi.fn();
  const { rerender } = render(
    <ReturnInspectionVerdict
      evidenceReady={true}
      selectedItem={item}
      inspectionVerdict=""
      setInspectionVerdict={setVerdict}
      invalidReason=""
      setInvalidReason={() => {}}
      degradedNotes=""
      setDegradedNotes={setNotes}
      handleSaveInspection={() => {}}
    />,
  );
  expect(screen.queryByText(/Quy trình phát hiện bất thường/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Báo hàng xuống cấp/i })).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Hợp lệ — hoàn tiền cho người mua/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Hợp lệ — hàng hỏng khi vận chuyển trả về/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Không hợp lệ — không hoàn tiền/i)).toBeInTheDocument();

  rerender(
    <ReturnInspectionVerdict
      evidenceReady={true}
      selectedItem={item}
      inspectionVerdict="VALID_DEGRADED"
      setInspectionVerdict={setVerdict}
      invalidReason=""
      setInvalidReason={() => {}}
      degradedNotes=""
      setDegradedNotes={setNotes}
      handleSaveInspection={() => {}}
    />,
  );
  expect(screen.getByText(/200\.000/)).toBeInTheDocument();
  expect(screen.getByText(/100\.000/)).toBeInTheDocument();
  expect(screen.getByText(/50%/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Lưu kết luận' })).toBeDisabled();

  rerender(
    <ReturnInspectionVerdict
      evidenceReady={true}
      selectedItem={item}
      inspectionVerdict="VALID_DEGRADED"
      setInspectionVerdict={setVerdict}
      invalidReason=""
      setInvalidReason={() => {}}
      degradedNotes="Móp góc hộp khi hoàn về"
      setDegradedNotes={setNotes}
      handleSaveInspection={() => {}}
    />,
  );
  expect(screen.getByRole('button', { name: 'Lưu kết luận' })).toBeEnabled();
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
