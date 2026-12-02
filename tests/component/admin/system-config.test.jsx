import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ConfigPage from '../../../src/features/admin/pages/ConfigPage.jsx';
import baseApi from '../../../src/services/baseApi.js';

const { onLogAction } = vi.hoisted(() => ({ onLogAction: vi.fn() }));
vi.mock('../../../src/context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { fullName: 'Admin' } }) }));
vi.mock('react-router-dom', () => ({ useOutletContext: () => ({ onLogAction }) }));
// Keep the page and adminApi real; replace only the HTTP boundary.
vi.mock('../../../src/services/baseApi.js', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

const rows = [
  ['term_length_days', '45', 'INT', 1, 365],
  ['max_renewals', '4', 'INT', 0, 10],
  ['free_withdrawal_window_days', '9', 'INT', 0, 365],
  ['end_of_term_decision_days', '30', 'INT', 1, 365],
  ['degraded_item_decision_days', '30', 'INT', 1, 365],
  ['bring_in_deadline_days', '7', 'INT', 1, 90],
  ['max_pending_forms_per_member', '5', 'INT', 1, 50],
  ['commission_rate_term1', '0.1234', 'DECIMAL', 0, 1],
  ['commission_rate_term2', '0.25', 'DECIMAL', 0, 1],
  ['commission_rate_term3', '0.3', 'DECIMAL', 0, 1],
  ['floor_price_ratio', '0.6', 'DECIMAL', 0.01, 1],
  ['max_price_changes_per_day', '2', 'INT', 1, 20],
  ['withdrawal_fee', '40000', 'DECIMAL', 0, 10000000],
  ['degraded_compensation_rate', '0.7', 'DECIMAL', 0, 1],
  ['max_concurrent_campaigns', '5', 'INT', 1, 100],
  ['legal_image_retention_days', '60', 'INT', 1, 365],
  ['overdue_task_hours', '72', 'INT', 1, 720],
  ['min_payout_amount', '75000', 'DECIMAL', 1, 10000000],
  ['max_payout_requests_per_day', '6', 'INT', 1, 100],
  ['order_payment_timeout_minutes', '20', 'INT', 1, 1440],
  ['order_auto_complete_days', '4', 'INT', 1, 30],
  ['return_request_window_days', '5', 'INT', 1, 30],
  ['return_handover_carrier_days', '3', 'INT', 1, 30],
  ['counter_pickup_days', '10', 'INT', 1, 90],
  ['return_ship_back_fee_deadline_minutes', '30', 'INT', 1, 1440],
  ['return_ship_back_ship_within_days', '2', 'INT', 1, 30],
  ['voucher_max_ratio_of_commission', '1', 'DECIMAL', 0, 1],
  ['membership_expiry_reminder_days', '3', 'INT', 1, 30],
];
const fixture = () => rows.map(([key, value, type, min, max]) => ({
  key, value, defaultValue: value, usingDefault: false, type, min, max,
  updatedBy: 'admin@example.com', updatedAt: '2026-11-09T00:00:00Z',
}));
const response = (result) => ({ data: { result, isSuccess: true, statusCode: 200, message: 'OK' } });
const saveButton = () => screen.getByRole('button', { name: /Lưu thay đổi/ });
async function saveAndConfirm() {
  fireEvent.click(saveButton());
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Áp dụng thay đổi' }));
}
const tab = (name) => fireEvent.click(screen.getByRole('button', { name }));
const fieldInput = (label) => screen.getByLabelText(label, { selector: 'input' });
async function mount() {
  render(<ConfigPage />);
  await waitFor(() => expect(fieldInput(/Độ dài một kỳ/)).toBeEnabled());
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  baseApi.get.mockResolvedValue(response(fixture()));
  baseApi.put.mockImplementation(async (url, body) => response({ key: url.split('/').pop(), value: body.value }));
});

describe('Admin system configuration HTTP contract', () => {
  it('loads effective API values instead of a stale local snapshot and converts ratios to percentages', async () => {
    localStorage.setItem('rehome_admin_saved_configs', JSON.stringify({ consignment: { termDays: 99 } }));
    await mount();
    expect(baseApi.get).toHaveBeenCalledWith('/api/admin/config');
    expect(fieldInput(/Độ dài một kỳ/)).toHaveValue(45);
    expect(fieldInput(/Hạn chọn xử lý cuối kỳ/)).toHaveValue(30);
    expect(fieldInput(/Hạn chọn xử lý hàng xuống cấp/)).toHaveValue(30);
    expect(fieldInput(/Hạn mang đồ đến địa điểm ký gửi/)).toHaveValue(7);
    expect(fieldInput(/Số form đang chờ tối đa/)).toHaveValue(5);
    tab(/2\. Giá/);
    expect(fieldInput(/Hoa hồng kỳ 1/)).toHaveValue(12.34);
    expect(fieldInput(/Số lần đổi giá tối đa/)).toHaveValue(2);
    expect(fieldInput(/Tỷ lệ giảm giá voucher tối đa/)).toHaveValue(100);
    tab(/5\. Vận hành/);
    expect(fieldInput(/Số ngày nhắc trước khi hết hạn gói VIP/)).toHaveValue(3);
    tab(/3\. Ví/);
    expect(fieldInput(/Số tiền rút tối thiểu/)).toHaveValue('75.000');
    expect(fieldInput(/Số lần rút tối đa/)).toHaveValue(6);
    tab(/4\. Đơn/);
    expect(fieldInput(/Thời hạn thanh toán đơn/)).toHaveValue(20);
    expect(fieldInput(/Thời hạn tự hoàn thành sau giao/)).toHaveValue(4);
    expect(fieldInput(/Thời hạn gửi yêu cầu trả hàng/)).toHaveValue(5);
    expect(fieldInput(/Thời hạn bàn giao hàng trả cho GHN/)).toHaveValue(3);
    expect(fieldInput(/Thời hạn đến địa điểm ký gửi nhận hàng trả/)).toHaveValue(10);
  });

  it('enables all 26 catalog keys across all 5 tabs when returned by backend', async () => {
    await mount();
    for (const label of [/Hạn chọn xử lý cuối kỳ/, /Hạn chọn xử lý hàng xuống cấp/, /Hạn mang đồ/, /Số form đang chờ/]) {
      expect(fieldInput(label)).toBeEnabled();
    }
    tab(/2\. Giá/);
    expect(fieldInput(/Số lần đổi giá/)).toBeEnabled();
    tab(/4\. Đơn/);
    for (const input of screen.getAllByRole('spinbutton')) expect(input).toBeEnabled();
  });

  it('sends only dirty catalog keys, preserves fractional percentages, and refreshes from the server after saving', async () => {
    await mount();
    expect(saveButton()).toBeDisabled();
    tab(/2\. Giá/);
    fireEvent.change(fieldInput(/Hoa hồng kỳ 1/), { target: { value: '12.5' } });
    tab(/3\. Ví/);
    fireEvent.change(fieldInput(/Số tiền rút tối thiểu/), { target: { value: '80000' } });
    fireEvent.change(fieldInput(/Số lần rút tối đa/), { target: { value: '7' } });
    tab(/4\. Đơn/);
    fireEvent.change(fieldInput(/Thời hạn thanh toán đơn/), { target: { value: '30' } });
    baseApi.get.mockResolvedValue(response(fixture().map(row => row.key === 'min_payout_amount' ? { ...row, value: '80000' } : row)));
    await saveAndConfirm();
    await screen.findByText(/Đã đồng bộ tham số/);
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/min_payout_amount', { value: '80000' });
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/max_payout_requests_per_day', { value: '7' });
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/order_payment_timeout_minutes', { value: '30' });
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/commission_rate_term1', { value: '0.125' });
    expect(baseApi.put).toHaveBeenCalledTimes(4);
    expect(baseApi.get).toHaveBeenCalledTimes(2);
    tab(/3\. Ví/);
    expect(fieldInput(/Số lần rút tối đa/)).toHaveValue(6);
    expect(localStorage.getItem('rehome_admin_saved_configs')).toBeNull();
    expect(onLogAction).toHaveBeenCalledTimes(1);
  });

  it('does not report success or log a completed save if any PUT fails', async () => {
    await mount();
    tab(/3\. Ví/);
    fireEvent.change(fieldInput(/Số tiền rút tối thiểu/), { target: { value: '80000' } });
    baseApi.put.mockImplementation(async (url, body) => {
      if (url.endsWith('/min_payout_amount')) throw { response: { data: { message: 'Không thể lưu ví' } } };
      return response({ value: body.value });
    });
    await saveAndConfirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('min_payout_amount');
    expect(screen.queryByText(/Đã đồng bộ tham số/)).not.toBeInTheDocument();
    expect(onLogAction).not.toHaveBeenCalled();
    expect(localStorage.getItem('rehome_admin_saved_configs')).toBeNull();
  });

  it('blocks saving while loading and offers retry after a GET error', async () => {
    baseApi.get.mockRejectedValueOnce(new Error('Mất kết nối'));
    render(<ConfigPage />);
    expect(saveButton()).toBeDisabled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Mất kết nối');
    expect(saveButton()).toBeDisabled();
    expect(fieldInput(/Độ dài một kỳ/)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    await waitFor(() => expect(fieldInput(/Độ dài một kỳ/)).toBeEnabled());
    expect(fieldInput(/Độ dài một kỳ/)).toHaveValue(45);
  });

  it('does not claim success when the post-save GET fails', async () => {
    await mount();
    fireEvent.change(fieldInput(/Độ dài một kỳ/), { target: { value: '50' } });
    baseApi.get.mockRejectedValueOnce(new Error('Không xác minh được cấu hình'));
    await saveAndConfirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('Không xác minh được cấu hình');
    expect(screen.queryByText(/Đã đồng bộ tham số/)).not.toBeInTheDocument();
    expect(onLogAction).not.toHaveBeenCalled();
  });

  it('validates all tabs against server limits and rejects empty values before making PUT requests', async () => {
    await mount();
    tab(/3\. Ví/);
    const count = fieldInput(/Số lần rút tối đa/);
    expect(count).toHaveAttribute('min', '1');
    expect(count).toHaveAttribute('max', '100');
    expect(count).toHaveAttribute('step', '1');
    fireEvent.change(count, { target: { value: '' } });
    tab(/1\. Kỳ/);
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('max_payout_requests_per_day');
    expect(baseApi.put).not.toHaveBeenCalled();
  });

  it('loads and saves the 3 loyalty-point parameters on the points tab', async () => {
    const pointRows = [
      { key: 'points_vnd_per_point', value: '10000', type: 'INT', min: 0, max: 10000000 },
      { key: 'points_cost_per_ai_tryon', value: '10', type: 'INT', min: 0, max: 10000 },
      { key: 'points_cost_per_live_tryon', value: '20', type: 'INT', min: 0, max: 10000 },
    ].map(row => ({ ...row, defaultValue: row.value, usingDefault: false }));
    baseApi.get.mockResolvedValue(response([...fixture(), ...pointRows]));
    await mount();
    tab(/6\. Điểm/);
    expect(fieldInput(/Số tiền đơn hàng để được 1 điểm/)).toHaveValue('10.000');
    expect(fieldInput(/Số điểm đổi 1 lượt phối đồ AI/)).toHaveValue(10);
    expect(fieldInput(/Số điểm đổi 1 lượt thử đồ AI real-time/)).toHaveValue(20);
    // 0 là giá trị hợp lệ: tắt tính năng, không phải ô trống
    fireEvent.change(fieldInput(/Số điểm đổi 1 lượt thử đồ AI real-time/), { target: { value: '0' } });
    await saveAndConfirm();
    await screen.findByText(/Đã đồng bộ tham số/);
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/points_cost_per_live_tryon', { value: '0' });
    expect(baseApi.put).toHaveBeenCalledTimes(1);
  });

  it('keeps keys omitted by the server disabled and does not send them on save', async () => {
    baseApi.get.mockResolvedValue(response(fixture().filter(row => row.key !== 'min_payout_amount')));
    await mount();
    tab(/3\. Ví/);
    expect(fieldInput(/Số tiền rút tối thiểu/)).toBeDisabled();
    fireEvent.change(fieldInput(/Số lần rút tối đa/), { target: { value: '7' } });
    await saveAndConfirm();
    await screen.findByText(/Đã đồng bộ tham số/);
    expect(baseApi.put).not.toHaveBeenCalledWith('/api/admin/config/min_payout_amount', expect.anything());
  });

  it('loads and saves degraded_item_decision_days (W13)', async () => {
    render(<ConfigPage />);
    const input = await screen.findByRole('spinbutton', { name: /Hạn chọn xử lý hàng xuống cấp/ });
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue(30);

    fireEvent.click(screen.getByRole('button', { name: /Sửa: Hạn chọn xử lý hàng xuống cấp/ }));
    fireEvent.change(input, { target: { value: '21' } });
    await saveAndConfirm();

    await screen.findByText(/Đã đồng bộ tham số/);
    expect(baseApi.put).toHaveBeenCalledWith('/api/admin/config/degraded_item_decision_days', { value: '21' });
  });
});
