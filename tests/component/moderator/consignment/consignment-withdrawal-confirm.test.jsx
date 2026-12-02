import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConsignmentReviewPanel } from '../../../../src/features/moderator/components/consignment/ConsignmentDetailSections.jsx';
import { ConsignmentClaimBanner } from '../../../../src/features/moderator/components/consignment/ConsignmentNotices.jsx';
import { WithdrawalCheckModal, QueueTaskDetailModal } from '../../../../src/features/moderator/components/queue/QueueSections.jsx';
import { consignmentService, queueService } from '../../../../src/features/moderator/services/warehouseApi.js';

function createMockResource() {
  const dataRef = { current: { id: 'form-101', status: 'PENDING' } };
  const resource = {
    busy: false,
    setData: vi.fn((updater) => {
      dataRef.current = typeof updater === 'function' ? updater(dataRef.current) : updater;
    }),
    mutate: vi.fn(async (action, options = {}) => {
      const result = await action({ signal: new AbortController().signal, scope: {} });
      await options.onSuccess?.(result);
      return true;
    }),
  };
  return resource;
}

function ReviewPanelHarness({ initialDecision = 'APPROVE', resource, formId = 'form-101', setFeedback = vi.fn() }) {
  const [decision, setDecision] = useState(initialDecision);
  const [rejectReason, setRejectReason] = useState('');
  return (
    <ConsignmentReviewPanel
      decision={decision}
      setDecision={setDecision}
      rejectReason={rejectReason}
      setRejectReason={setRejectReason}
      errors={{}}
      resource={resource}
      formId={formId}
      setFeedback={setFeedback}
      cache={{ evict: vi.fn() }}
    />
  );
}

describe('P0.2b: Consignment review/release & Withdrawal approval confirmations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('ConsignmentReviewPanel', () => {
    it('visually differentiates selected Approve (green) and Reject (red) radio cards', () => {
      const resource = createMockResource();
      render(<ReviewPanelHarness initialDecision="APPROVE" resource={resource} />);

      const approveLabel = screen.getByText(/Duyệt — mời mang đến điểm ký gửi/i).closest('label');
      const rejectLabel = screen.getByText(/Từ chối kèm lý do/i).closest('label');

      expect(approveLabel.className).toContain('border-[#006B2C]');
      expect(approveLabel.className).toContain('bg-[#F0F7F2]');
      expect(rejectLabel.className).not.toContain('border-[#D92D20]');

      fireEvent.click(rejectLabel);

      expect(rejectLabel.className).toContain('border-[#D92D20]');
      expect(rejectLabel.className).toContain('bg-[#FEF2F2]');
      expect(approveLabel.className).not.toContain('border-[#006B2C]');
    });

    it('opens ConfirmDialog on Approve click and calls queueService.approve only after confirming', async () => {
      const resource = createMockResource();
      const setFeedback = vi.fn();
      const approveSpy = vi.spyOn(queueService, 'approve').mockResolvedValue({
        id: 'form-101',
        status: 'APPROVED',
        bringInDeadline: '2026-12-15T00:00:00Z',
      });
      vi.spyOn(consignmentService, 'read').mockResolvedValue({
        id: 'form-101',
        status: 'APPROVED',
        bringInDeadline: '2026-12-15T00:00:00Z',
      });

      render(<ReviewPanelHarness initialDecision="APPROVE" resource={resource} setFeedback={setFeedback} />);

      fireEvent.click(screen.getByRole('button', { name: 'Duyệt form — Mời khách mang đến điểm ký gửi' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận duyệt form ký gửi?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Khách hàng sẽ nhận được thông báo mang sản phẩm đến điểm ký gửi để kiểm định.')
      ).toBeInTheDocument();
      expect(approveSpy).not.toHaveBeenCalled();

      // Cancel closes without approving
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(approveSpy).not.toHaveBeenCalled();

      // Re-open and confirm
      fireEvent.click(screen.getByRole('button', { name: 'Duyệt form — Mời khách mang đến điểm ký gửi' }));
      const confirmDialog = await screen.findByRole('dialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Duyệt form' }));

      await waitFor(() => {
        expect(approveSpy).toHaveBeenCalledWith('form-101', expect.anything());
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(setFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    });

    it('opens ConfirmDialog showing trimmed reason on Reject click and calls queueService.reject only after confirming', async () => {
      const resource = createMockResource();
      const setFeedback = vi.fn();
      const rejectSpy = vi.spyOn(queueService, 'reject').mockResolvedValue({
        id: 'form-101',
        status: 'REJECTED',
      });

      render(<ReviewPanelHarness initialDecision="APPROVE" resource={resource} setFeedback={setFeedback} />);

      fireEvent.click(screen.getByLabelText(/Từ chối kèm lý do/i));
      const reasonInput = screen.getByPlaceholderText(/Nhập lý do từ chối gửi tới Member/i);
      fireEvent.change(reasonInput, { target: { value: '  Ảnh sản phẩm bị mờ  ' } });

      fireEvent.click(screen.getByRole('button', { name: 'Từ chối form ký gửi' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận từ chối form ký gửi?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Form ký gửi sẽ bị từ chối và lý do sẽ được gửi trực tiếp đến khách hàng.')
      ).toBeInTheDocument();
      expect(within(dialog).getByText('Lý do: Ảnh sản phẩm bị mờ')).toBeInTheDocument();
      expect(rejectSpy).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Từ chối form' }));

      await waitFor(() => {
        expect(rejectSpy).toHaveBeenCalledWith('form-101', 'Ảnh sản phẩm bị mờ', expect.anything());
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(setFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    });
  });

  describe('ConsignmentClaimBanner (ConsignmentNotices)', () => {
    it('opens ConfirmDialog on "Nhả việc" click and calls queueService.release only after confirming', async () => {
      const resource = createMockResource();
      const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });
      const form = {
        id: 'form-202',
        queueId: 'queue-202',
        status: 'PENDING',
        claimedBy: 'mod-a',
      };

      render(<ConsignmentClaimBanner form={form} owned={true} resource={resource} />);

      fireEvent.click(screen.getByRole('button', { name: 'Nhả việc' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận nhả việc?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Đơn ký gửi sẽ được trả về hàng chờ chung để nhân viên khác tiếp nhận.')
      ).toBeInTheDocument();
      expect(releaseSpy).not.toHaveBeenCalled();

      // Cancel closes without releasing
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(releaseSpy).not.toHaveBeenCalled();

      // Re-open and confirm
      fireEvent.click(screen.getByRole('button', { name: 'Nhả việc' }));
      const confirmDialog = await screen.findByRole('dialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Nhả việc' }));

      await waitFor(() => {
        expect(releaseSpy).toHaveBeenCalledWith('queue-202', expect.anything());
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('WithdrawalModalContent (QueueSections)', () => {
    const withdrawalTarget = {
      id: 'q-w-1',
      queueId: 'q-w-1',
      type: 'WITHDRAWAL',
      refId: 'w-1',
      status: 'PENDING_APPROVAL',
      targetName: 'Áo khoác denim',
      sku: 'HCM-AK-000111',
      productImageUrl: 'https://img.test/denim.jpg',
      memberName: 'Nguyễn Văn A',
      memberCode: 'MB-001',
      claimedBy: 'mod-1',
      feeCharged: 0,
    };

    it('separates neutral actions on the left from decision actions on the right, requires ConfirmDialog before onApprove, and Escape closes only the ConfirmDialog', async () => {
      const onApprove = vi.fn().mockResolvedValue(true);
      const onReject = vi.fn();
      const onRelease = vi.fn();
      const onClose = vi.fn();

      render(
        <MemoryRouter>
          <QueueTaskDetailModal
            target={withdrawalTarget}
            busy={false}
            isMine={true}
            onRelease={onRelease}
            onApproveWithdrawal={onApprove}
            onRejectWithdrawal={onReject}
            onClose={onClose}
          />
        </MemoryRouter>
      );

      const mainDialog = screen.getByRole('dialog');
      const approveBtn = within(mainDialog).getByRole('button', { name: 'Duyệt' });
      const actionBar = approveBtn.closest('.justify-between');
      expect(actionBar).not.toBeNull();
      expect(within(actionBar).getByRole('button', { name: 'Đóng' })).toBeInTheDocument();
      expect(within(actionBar).getByRole('button', { name: 'Nhả việc' })).toBeInTheDocument();
      expect(within(actionBar).getByRole('button', { name: 'Từ chối' })).toBeInTheDocument();

      // Clicking "Duyệt" opens nested ConfirmDialog without calling onApprove
      fireEvent.click(approveBtn);

      const dialogs = screen.getAllByRole('dialog');
      expect(dialogs).toHaveLength(2);
      const confirmDialog = dialogs[1];
      expect(within(confirmDialog).getByText('Xác nhận duyệt yêu cầu rút hàng?')).toBeInTheDocument();
      expect(
        within(confirmDialog).getByText(
          'Yêu cầu rút hàng sẽ được chấp thuận để khách hàng đến điểm ký gửi nhận lại sản phẩm.'
        )
      ).toBeInTheDocument();
      expect(onApprove).not.toHaveBeenCalled();

      // Pressing Escape closes ONLY the nested ConfirmDialog while keeping the parent Withdrawal modal open
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(onApprove).not.toHaveBeenCalled();

      // Re-open ConfirmDialog and confirm
      fireEvent.click(approveBtn);
      const reopenedConfirm = screen.getAllByRole('dialog')[1];
      fireEvent.click(within(reopenedConfirm).getByRole('button', { name: 'Duyệt yêu cầu' }));

      await waitFor(() => {
        expect(onApprove).toHaveBeenCalledWith(withdrawalTarget);
      });
      await waitFor(() => {
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
      });
    });

    it('WithdrawalCheckModal also gates Approve behind ConfirmDialog', async () => {
      const onApprove = vi.fn().mockResolvedValue(true);
      const onClose = vi.fn();

      render(
        <MemoryRouter>
          <WithdrawalCheckModal
            target={withdrawalTarget}
            busy={false}
            onApprove={onApprove}
            onReject={vi.fn()}
            onClose={onClose}
          />
        </MemoryRouter>
      );

      const mainDialog = screen.getByRole('dialog');
      fireEvent.click(within(mainDialog).getByRole('button', { name: 'Duyệt' }));

      const dialogs = screen.getAllByRole('dialog');
      expect(dialogs).toHaveLength(2);
      expect(onApprove).not.toHaveBeenCalled();

      fireEvent.click(within(dialogs[1]).getByRole('button', { name: 'Duyệt yêu cầu' }));
      await waitFor(() => {
        expect(onApprove).toHaveBeenCalledWith(withdrawalTarget);
      });
    });
  });
});
