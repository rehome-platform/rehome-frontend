import baseApi from '../../../services/baseApi.js';
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from '../config/warehouseContract.js';
import { normalizeError, unwrap } from '../models/warehouseModel.js';

/**
 * Giả lập GHN (thay Postman khi demo). Backend chỉ tạo endpoint khi bật cờ
 * APP_DEMO_GHN_SIMULATOR=true; tắt cờ thì GET trả 404 → khung giả lập tự ẩn.
 */
export const GHN_SIMULATOR_STEPS = [
  { status: 'picked', label: 'GHN đã lấy hàng' },
  { status: 'delivering', label: 'Đang giao' },
  { status: 'delivered', label: 'Đã giao' },
];

let enabledPromise = null;

function probeEnabled() {
  if (isFixtureMode) return Promise.resolve(false);
  return baseApi
    .request({ method: 'get', url: API_ENDPOINTS.MODERATOR.GHN_SIMULATOR })
    .then((response) => unwrap(response)?.enabled === true)
    .catch(() => false);
}

export const ghnSimulatorService = {
  /** Đã bật thì nhớ cho cả phiên; tắt / lỗi mạng thì lần mở đơn sau hỏi lại. */
  isEnabled() {
    if (!enabledPromise) {
      enabledPromise = probeEnabled().then((enabled) => {
        if (!enabled) enabledPromise = null;
        return enabled;
      });
    }
    return enabledPromise;
  },

  async simulate(orderId, status, { signal } = {}) {
    try {
      return unwrap(
        await baseApi.request({
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.GHN_SIMULATOR_ORDER(orderId),
          data: { status },
          signal,
          noReplay: true,
        })
      );
    } catch (error) {
      throw normalizeError(error);
    }
  },

  /** Chỉ dùng trong test. */
  resetCache() {
    enabledPromise = null;
  },
};
