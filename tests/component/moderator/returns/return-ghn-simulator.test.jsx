import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  ReturnGhnSimulatorPanels,
  ReturnShipBackGhnSimulator,
} from '../../../../src/features/moderator/components/returns/ReturnGhnSimulatorPanels.jsx';
import { ghnSimulatorService } from '../../../../src/features/moderator/services/ghnSimulatorApi.js';

const approvedReturn = {
  id: 'ret-1',
  rawStatus: 'APPROVED',
  status: 'WAITING_BUYER_DISPATCH',
  ghnReturnTrackingCode: 'GHN-RT-1',
};

const shippingBack = {
  id: 'ret-2',
  rawStatus: 'INVALID',
  shipBackStatus: 'SHIPPING',
  shipBackTrackingCode: 'GHN-SB-1',
};

describe('Giả lập GHN cho trả hàng', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    ghnSimulatorService.resetCache();
    window.sessionStorage.clear();
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
  });

  describe('Hàng trả về điểm ký gửi (mã thu hồi)', () => {
    it('hiện 2 nút khi yêu cầu đã duyệt và có mã thu hồi', async () => {
      render(<ReturnGhnSimulatorPanels item={approvedReturn} />);
      expect(await screen.findByTestId('ghn-simulator-return-pickup')).toBeTruthy();
      expect(screen.getByText('GHN-RT-1')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'GHN đã lấy hàng trả' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Hàng đã về điểm ký gửi' })).toBeTruthy();
      expect(screen.queryByTestId('ghn-simulator-ship-back')).toBeNull();
    });

    it('ẩn khi BE chưa bật giả lập', async () => {
      ghnSimulatorService.isEnabled.mockResolvedValue(false);
      render(<ReturnGhnSimulatorPanels item={approvedReturn} />);
      await waitFor(() => expect(ghnSimulatorService.isEnabled).toHaveBeenCalled());
      expect(screen.queryByTestId('ghn-simulator-return-pickup')).toBeNull();
    });

    it('ẩn khi yêu cầu còn chờ duyệt (chưa có mã thu hồi)', async () => {
      render(<ReturnGhnSimulatorPanels item={{ id: 'ret-1', rawStatus: 'PENDING', ghnReturnTrackingCode: '' }} />);
      await waitFor(() => expect(ghnSimulatorService.isEnabled).toHaveBeenCalled());
      expect(screen.queryByTestId('ghn-simulator-return-pickup')).toBeNull();
    });

    it('người mua đã tự bàn giao (SHIPPED_BACK) → "đã lấy hàng" coi như xong', async () => {
      render(<ReturnGhnSimulatorPanels item={{ ...approvedReturn, rawStatus: 'SHIPPED_BACK' }} />);
      expect((await screen.findByRole('button', { name: '✓ GHN đã lấy hàng trả' })).disabled).toBe(true);
      expect(screen.getByRole('button', { name: 'Hàng đã về điểm ký gửi' }).disabled).toBe(false);
    });

    it('bấm "GHN đã lấy hàng trả" gọi API pickup và khoá bước đó', async () => {
      const simulate = vi.spyOn(ghnSimulatorService, 'simulateReturnPickup')
        .mockResolvedValue({ status: 'SHIPPED_BACK', ghnStatus: 'picked', ghnStatusLabel: 'GHN đã lấy hàng trả từ người mua' });
      const onSimulated = vi.fn();

      render(<ReturnGhnSimulatorPanels item={approvedReturn} onSimulated={onSimulated} />);
      fireEvent.click(await screen.findByRole('button', { name: 'GHN đã lấy hàng trả' }));

      await waitFor(() => expect(onSimulated).toHaveBeenCalled());
      expect(simulate).toHaveBeenCalledWith('ret-1', 'picked');
      expect(screen.getByRole('button', { name: '✓ GHN đã lấy hàng trả' }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: 'Hàng đã về điểm ký gửi' }).disabled).toBe(false);
    });

    it('hàng đã về (INSPECTING) sau khi giả lập → vẫn hiện nhưng khoá hết', async () => {
      vi.spyOn(ghnSimulatorService, 'simulateReturnPickup')
        .mockResolvedValue({ status: 'INSPECTING', ghnStatus: 'delivered', ghnStatusLabel: 'Hàng trả đã về điểm ký gửi' });

      const { rerender } = render(<ReturnGhnSimulatorPanels item={approvedReturn} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Hàng đã về điểm ký gửi' }));
      await screen.findByRole('status');

      rerender(<ReturnGhnSimulatorPanels item={{ ...approvedReturn, rawStatus: 'INSPECTING' }} />);
      expect(screen.getByRole('button', { name: '✓ GHN đã lấy hàng trả' }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: '✓ Hàng đã về điểm ký gửi' }).disabled).toBe(true);
    });
  });

  describe('Gửi lại hàng trả không hợp lệ', () => {
    it('hiện khi hàng không hợp lệ đang gửi lại qua GHN', async () => {
      render(<ReturnGhnSimulatorPanels item={shippingBack} />);
      expect(await screen.findByTestId('ghn-simulator-ship-back')).toBeTruthy();
      expect(screen.getByText('GHN-SB-1')).toBeTruthy();
      expect(screen.queryByTestId('ghn-simulator-return-pickup')).toBeNull();
    });

    it('ẩn khi chưa tạo vận đơn gửi lại (mới trả phí)', async () => {
      render(<ReturnShipBackGhnSimulator item={{ ...shippingBack, shipBackStatus: 'PAID', shipBackTrackingCode: '' }} />);
      await waitFor(() => expect(ghnSimulatorService.isEnabled).toHaveBeenCalled());
      expect(screen.queryByTestId('ghn-simulator-ship-back')).toBeNull();
    });

    it('"Đã giao" và "Giao thất bại" loại trừ nhau: bấm một nút là khoá cả hai', async () => {
      const simulate = vi.spyOn(ghnSimulatorService, 'simulateReturnShipBack')
        .mockResolvedValue({ shipBackStatus: 'DELIVERED', ghnStatus: 'delivered', ghnStatusLabel: 'Đã giao lại hàng cho người mua' });

      render(<ReturnShipBackGhnSimulator item={shippingBack} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Đã giao lại cho người mua' }));
      await screen.findByRole('status');

      expect(simulate).toHaveBeenCalledWith('ret-2', 'delivered');
      expect(screen.getByRole('button', { name: '✓ Đã giao lại cho người mua' }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: '✓ Giao thất bại · hoàn về điểm ký gửi' }).disabled).toBe(true);
    });

    it('bấm "Giao thất bại" gửi returned', async () => {
      const simulate = vi.spyOn(ghnSimulatorService, 'simulateReturnShipBack')
        .mockResolvedValue({ shipBackStatus: 'FAILED', ghnStatus: 'returned', ghnStatusLabel: 'Giao lại thất bại, hàng hoàn về điểm ký gửi' });

      render(<ReturnShipBackGhnSimulator item={shippingBack} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Giao thất bại · hoàn về điểm ký gửi' }));
      await screen.findByRole('status');

      expect(simulate).toHaveBeenCalledWith('ret-2', 'returned');
    });

    it('lỗi thì không khoá, bấm lại được', async () => {
      vi.spyOn(ghnSimulatorService, 'simulateReturnShipBack').mockRejectedValue(new Error('Mất kết nối'));

      render(<ReturnShipBackGhnSimulator item={shippingBack} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Đã giao lại cho người mua' }));

      expect((await screen.findByRole('alert')).textContent).toContain('Mất kết nối');
      expect(screen.getByRole('button', { name: 'Đã giao lại cho người mua' }).disabled).toBe(false);
    });
  });
});
