import React, { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Modal, ConfirmDialog, ToastContainer } from '../../../src/components/common/index.js';
import { ToastProvider, useToast } from '../../../src/context/ToastContext.jsx';

describe('P0.1a: Safe Modal, ConfirmDialog, and Toast Stack/Positioning', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('Modal focus & Escape guards', () => {
    it('focuses the first focusable element inside [data-modal-body] instead of the header close button and skips hidden inputs', () => {
      render(
        <Modal isOpen={true} onClose={vi.fn()} title="Nhập thông tin">
          <input type="hidden" name="csrf" value="abc" />
          <label htmlFor="demo-input">Ghi chú</label>
          <input id="demo-input" type="text" placeholder="Nhập ghi chú" />
          <button type="button">Lưu</button>
        </Modal>
      );

      const input = screen.getByLabelText('Ghi chú');
      const closeBtn = screen.getByRole('button', { name: 'Đóng' });
      const bodyWrapper = input.closest('[data-modal-body]');

      expect(bodyWrapper).not.toBeNull();
      expect(document.activeElement).toBe(input);
      expect(document.activeElement).not.toBe(closeBtn);
    });

    it('falls back to focusing the modal panel instead of header close button when body has no focusables', () => {
      render(
        <Modal isOpen={true} onClose={vi.fn()} title="Chỉ đọc">
          <p>Nội dung chỉ đọc</p>
        </Modal>
      );

      const dialog = screen.getByRole('dialog');
      const closeBtn = screen.getByRole('button', { name: 'Đóng' });

      expect(document.activeElement).toBe(dialog);
      expect(document.activeElement).not.toBe(closeBtn);
    });

    it('blocks Escape and disables/blocks header close button when preventClose is true', () => {
      const onClose = vi.fn();
      const { rerender } = render(
        <Modal isOpen={true} onClose={onClose} title="Đang xử lý" preventClose={false}>
          <p>Đang gửi yêu cầu...</p>
        </Modal>
      );

      // Dynamically toggle preventClose while modal stays open
      rerender(
        <Modal isOpen={true} onClose={onClose} title="Đang xử lý" preventClose={true}>
          <p>Đang gửi yêu cầu...</p>
        </Modal>
      );

      const closeBtn = screen.getByRole('button', { name: 'Đóng' });
      expect(closeBtn).toBeDisabled();

      fireEvent.click(closeBtn);
      fireEvent.keyDown(window, { key: 'Escape' });

      expect(onClose).not.toHaveBeenCalled();
    });

    it('blocks Escape when closeOnEscape is false while still allowing close button click', () => {
      const onClose = vi.fn();
      render(
        <Modal isOpen={true} onClose={onClose} title="Biểu mẫu" closeOnEscape={false}>
          <input aria-label="Tên" />
        </Modal>
      );

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('Nested Modal + ConfirmDialog Escape stacking', () => {
    it('closes ONLY the topmost ConfirmDialog on Escape and keeps parent Modal open until next Escape', () => {
      function NestedHarness() {
        const [parentOpen, setParentOpen] = useState(true);
        const [confirmOpen, setConfirmOpen] = useState(true);

        return (
          <>
            <Modal
              isOpen={parentOpen}
              onClose={() => setParentOpen(false)}
              title="Chi tiết hồ sơ"
            >
              <p>Nội dung hộp thoại cha</p>
            </Modal>
            <ConfirmDialog
              isOpen={confirmOpen}
              onClose={() => setConfirmOpen(false)}
              onConfirm={vi.fn()}
              title="Xác nhận xóa"
              description="Bạn có chắc chắn muốn xóa mục này?"
            />
          </>
        );
      }

      render(<NestedHarness />);

      expect(screen.getByText('Chi tiết hồ sơ')).toBeInTheDocument();
      expect(screen.getByText('Xác nhận xóa')).toBeInTheDocument();

      // First Escape closes only the topmost ConfirmDialog
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByText('Xác nhận xóa')).not.toBeInTheDocument();
      expect(screen.getByText('Chi tiết hồ sơ')).toBeInTheDocument();

      // Second Escape closes the parent Modal
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByText('Chi tiết hồ sơ')).not.toBeInTheDocument();
    });

    it('restores document.body overflow cleanly when stacked modals close out of order', () => {
      document.body.style.overflow = 'auto';

      function OutOfOrderHarness() {
        const [firstOpen, setFirstOpen] = useState(true);
        const [secondOpen, setSecondOpen] = useState(true);

        return (
          <>
            <button type="button" onClick={() => setFirstOpen(false)}>
              Đóng hộp thoại 1
            </button>
            <button type="button" onClick={() => setSecondOpen(false)}>
              Đóng hộp thoại 2
            </button>
            <Modal isOpen={firstOpen} onClose={() => setFirstOpen(false)} title="Hộp thoại 1">
              <p>Nội dung 1</p>
            </Modal>
            <Modal isOpen={secondOpen} onClose={() => setSecondOpen(false)} title="Hộp thoại 2">
              <p>Nội dung 2</p>
            </Modal>
          </>
        );
      }

      render(<OutOfOrderHarness />);
      expect(document.body.style.overflow).toBe('hidden');

      // Close first modal while second is still open -> body must remain hidden
      fireEvent.click(screen.getByText('Đóng hộp thoại 1'));
      expect(document.body.style.overflow).toBe('hidden');

      // Close second modal -> body overflow must restore to original 'auto'
      fireEvent.click(screen.getByText('Đóng hộp thoại 2'));
      expect(document.body.style.overflow).toBe('auto');
      document.body.style.overflow = '';
    });
  });

  describe('ConfirmDialog safe defaults & loading state', () => {
    it('focuses Hủy button by default, renders description & details, and calls onConfirm on confirm click', () => {
      const onClose = vi.fn();
      const onConfirm = vi.fn();

      render(
        <ConfirmDialog
          isOpen={true}
          onClose={onClose}
          onConfirm={onConfirm}
          title="Xóa bản ghi"
          description="Thao tác này không thể hoàn tác."
          details={<div data-testid="confirm-details">Mã đơn: #RH-1024</div>}
          confirmLabel="Xóa ngay"
        />
      );

      const cancelBtn = screen.getByRole('button', { name: 'Hủy' });
      const confirmBtn = screen.getByRole('button', { name: 'Xóa ngay' });

      expect(screen.getByText('Thao tác này không thể hoàn tác.')).toBeInTheDocument();
      expect(screen.getByTestId('confirm-details')).toHaveTextContent('Mã đơn: #RH-1024');
      expect(document.activeElement).toBe(cancelBtn);

      fireEvent.click(confirmBtn);
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('disables cancel, confirm, and close button and blocks Escape while loading is true', () => {
      const onClose = vi.fn();
      const onConfirm = vi.fn();

      const { rerender } = render(
        <ConfirmDialog
          isOpen={true}
          onClose={onClose}
          onConfirm={onConfirm}
          title="Khóa tài khoản"
          description="Tài khoản sẽ bị tạm khóa."
          loading={false}
        />
      );

      rerender(
        <ConfirmDialog
          isOpen={true}
          onClose={onClose}
          onConfirm={onConfirm}
          title="Khóa tài khoản"
          description="Tài khoản sẽ bị tạm khóa."
          loading={true}
        />
      );

      const cancelBtn = screen.getByRole('button', { name: 'Hủy' });
      const confirmBtn = screen.getByRole('button', { name: 'Xác nhận' });
      const closeBtn = screen.getByRole('button', { name: 'Đóng' });

      expect(cancelBtn).toBeDisabled();
      expect(confirmBtn).toBeDisabled();
      expect(closeBtn).toBeDisabled();

      fireEvent.click(cancelBtn);
      fireEvent.click(closeBtn);
      fireEvent.keyDown(window, { key: 'Escape' });

      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('ToastContainer positioning/stack cap & ToastItem hover pause', () => {
    function ToastTrigger() {
      const toast = useToast();
      return (
        <div>
          <button type="button" onClick={() => toast.info('Thông báo 1')}>
            Gửi 1
          </button>
          <button type="button" onClick={() => toast.info('Thông báo 2')}>
            Gửi 2
          </button>
          <button type="button" onClick={() => toast.info('Thông báo 3')}>
            Gửi 3
          </button>
          <button type="button" onClick={() => toast.info('Thông báo 4')}>
            Gửi 4
          </button>
          <button type="button" onClick={() => toast.error('Không thể kết nối máy chủ')}>
            Gửi lỗi
          </button>
        </div>
      );
    }

    it('positions ToastContainer at top-20 and caps visible stack to the 3 newest toasts', () => {
      vi.useFakeTimers();

      render(
        <ToastProvider>
          <ToastTrigger />
          <ToastContainer />
        </ToastProvider>
      );

      fireEvent.click(screen.getByText('Gửi 1'));
      fireEvent.click(screen.getByText('Gửi 2'));
      fireEvent.click(screen.getByText('Gửi 3'));
      fireEvent.click(screen.getByText('Gửi 4'));

      const container = screen.getByTestId('rehome-toast-container');
      expect(container.className).toContain('top-20');
      expect(container.className).not.toContain('top-6');

      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(3);
      expect(screen.queryByText('Thông báo 1')).not.toBeInTheDocument();
      expect(screen.getByText('Thông báo 2')).toBeInTheDocument();
      expect(screen.getByText('Thông báo 3')).toBeInTheDocument();
      expect(screen.getByText('Thông báo 4')).toBeInTheDocument();
    });

    it('evicts overflowed toasts from state so dismissing a visible toast does not resurrect evicted toast and allows re-emitting it', () => {
      vi.useFakeTimers();

      render(
        <ToastProvider>
          <ToastTrigger />
          <ToastContainer />
        </ToastProvider>
      );

      fireEvent.click(screen.getByText('Gửi 1'));
      fireEvent.click(screen.getByText('Gửi 2'));
      fireEvent.click(screen.getByText('Gửi 3'));
      fireEvent.click(screen.getByText('Gửi 4'));

      expect(screen.queryByText('Thông báo 1')).not.toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(3);

      // Dismiss visible toast 4 (last close button)
      const closeButtons = screen.getAllByRole('button', { name: 'Đóng thông báo' });
      fireEvent.click(closeButtons[closeButtons.length - 1]);

      // Toast 4 is gone and evicted Toast 1 must NOT reappear
      expect(screen.queryByText('Thông báo 4')).not.toBeInTheDocument();
      expect(screen.queryByText('Thông báo 1')).not.toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(2);

      // Evicted Toast 1 can be emitted again immediately (dedupe entry cleared on eviction)
      fireEvent.click(screen.getByText('Gửi 1'));
      expect(screen.getByText('Thông báo 1')).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(3);
    });

    it('keeps error toast for 6000ms, pauses auto-dismiss while hovered, and dismisses remaining time after mouse leave', () => {
      vi.useFakeTimers();

      render(
        <ToastProvider>
          <ToastTrigger />
          <ToastContainer />
        </ToastProvider>
      );

      fireEvent.click(screen.getByText('Gửi lỗi'));
      const alert = screen.getByRole('alert');
      expect(screen.getByText('Không thể kết nối máy chủ')).toBeInTheDocument();

      // Advance 2000ms (4000ms remaining out of 6000ms default for error)
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText('Không thể kết nối máy chủ')).toBeInTheDocument();

      // Hover pauses timer
      fireEvent.mouseEnter(alert);
      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(screen.getByText('Không thể kết nối máy chủ')).toBeInTheDocument();

      // Mouse leave resumes remaining ~4000ms
      fireEvent.mouseLeave(alert);
      act(() => {
        vi.advanceTimersByTime(3500);
      });
      expect(screen.getByText('Không thể kết nối máy chủ')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.queryByText('Không thể kết nối máy chủ')).not.toBeInTheDocument();
    });
  });
});
