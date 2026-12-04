import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { GhnSimulatorPanel } from '../../../../src/features/moderator/components/packing/GhnSimulatorPanel.jsx';
import { ghnSimulatorService } from '../../../../src/features/moderator/services/ghnSimulatorApi.js';

const shippingOrder = {
  id: 'order-1',
  orderNo: 'DH-0001',
  status: 'SHIPPING',
  ghnTrackingCode: 'GHN123',
};

describe('Khung giả lập GHN (thay Postman khi demo)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    ghnSimulatorService.resetCache();
    window.sessionStorage.clear();
  });

  it('ẩn khi BE chưa bật APP_DEMO_GHN_SIMULATOR', async () => {
    const probe = vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(false);
    render(<GhnSimulatorPanel order={shippingOrder} />);
    await waitFor(() => expect(probe).toHaveBeenCalled());
    expect(screen.queryByTestId('ghn-simulator-panel')).toBeNull();
  });

  it('ẩn khi đơn chưa có mã vận đơn', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    render(<GhnSimulatorPanel order={{ ...shippingOrder, ghnTrackingCode: '' }} />);
    await Promise.resolve();
    expect(screen.queryByTestId('ghn-simulator-panel')).toBeNull();
  });

  it('ẩn khi đơn đã qua bước vận chuyển', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    render(<GhnSimulatorPanel order={{ ...shippingOrder, status: 'COMPLETED' }} />);
    await Promise.resolve();
    expect(screen.queryByTestId('ghn-simulator-panel')).toBeNull();
  });

  it('hiện 3 nút khi bật và đơn đang giao', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    render(<GhnSimulatorPanel order={shippingOrder} />);
    expect(await screen.findByTestId('ghn-simulator-panel')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'GHN đã lấy hàng' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đang giao' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đã giao' })).toBeTruthy();
  });

  it('bấm "Đã giao" gửi delivered rồi báo trang tải lại đơn', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    const response = { orderId: 'order-1', status: 'DELIVERED', ghnStatus: 'delivered', ghnStatusLabel: 'Giao thành công' };
    const simulate = vi.spyOn(ghnSimulatorService, 'simulate').mockResolvedValue(response);
    const onSimulated = vi.fn();

    render(<GhnSimulatorPanel order={shippingOrder} onSimulated={onSimulated} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đã giao' }));

    await waitFor(() => expect(onSimulated).toHaveBeenCalledWith(response));
    expect(simulate).toHaveBeenCalledWith('order-1', 'delivered');
    expect(screen.getByRole('status').textContent).toContain('Giao thành công');
  });

  it('bấm một bước thì bước đó và các bước trước mờ đi, bước sau vẫn bấm được', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    const simulate = vi.spyOn(ghnSimulatorService, 'simulate')
      .mockResolvedValue({ ghnStatus: 'delivering', ghnStatusLabel: 'Đang giao đến bạn' });

    render(<GhnSimulatorPanel order={shippingOrder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đang giao' }));
    await screen.findByRole('status');

    expect(screen.getByRole('button', { name: '✓ GHN đã lấy hàng' }).disabled).toBe(true);
    const delivering = screen.getByRole('button', { name: '✓ Đang giao' });
    expect(delivering.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Đã giao' }).disabled).toBe(false);

    fireEvent.click(delivering);
    expect(simulate).toHaveBeenCalledTimes(1);
  });

  it('tải lại trang vẫn nhớ bước đã bấm của đơn đó', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    vi.spyOn(ghnSimulatorService, 'simulate').mockResolvedValue({ ghnStatus: 'picked', ghnStatusLabel: 'GHN đã lấy hàng' });

    const { unmount } = render(<GhnSimulatorPanel order={shippingOrder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'GHN đã lấy hàng' }));
    await screen.findByRole('status');
    unmount();

    render(<GhnSimulatorPanel order={shippingOrder} />);
    expect((await screen.findByRole('button', { name: '✓ GHN đã lấy hàng' })).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Đang giao' }).disabled).toBe(false);
  });

  it('sau khi "Đã giao", đơn chuyển DELIVERED: cả 3 nút vẫn hiện nhưng mờ hết', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    vi.spyOn(ghnSimulatorService, 'simulate').mockResolvedValue({ ghnStatus: 'delivered', ghnStatusLabel: 'Giao thành công' });

    const { rerender } = render(<GhnSimulatorPanel order={shippingOrder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đã giao' }));
    await screen.findByRole('status');

    rerender(<GhnSimulatorPanel order={{ ...shippingOrder, status: 'DELIVERED' }} />);
    expect(screen.getByRole('status').textContent).toContain('Giao thành công');
    for (const name of ['✓ GHN đã lấy hàng', '✓ Đang giao', '✓ Đã giao']) {
      expect(screen.getByRole('button', { name }).disabled).toBe(true);
    }
  });

  it('lỗi thì không khoá nút, bấm lại được', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    vi.spyOn(ghnSimulatorService, 'simulate').mockRejectedValue(new Error('Mất kết nối'));

    render(<GhnSimulatorPanel order={shippingOrder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đã giao' }));
    await screen.findByRole('alert');

    expect(screen.getByRole('button', { name: 'Đã giao' }).disabled).toBe(false);
  });

  it('hiện lỗi BE trả về', async () => {
    vi.spyOn(ghnSimulatorService, 'isEnabled').mockResolvedValue(true);
    vi.spyOn(ghnSimulatorService, 'simulate').mockRejectedValue(new Error('Đơn chưa có mã vận đơn GHN.'));

    render(<GhnSimulatorPanel order={shippingOrder} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đang giao' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Đơn chưa có mã vận đơn GHN.');
  });
});
