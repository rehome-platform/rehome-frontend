import baseApi from '../../../services/baseApi.js';
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from '../config/warehouseContract.js';
import { normalizeError, unwrap } from '../models/warehouseModel.js';

/**
 * Giả lập GHN (thay Postman khi demo). Backend chỉ tạo endpoint khi bật cờ
 * APP_DEMO_GHN_SIMULATOR=true; tắt cờ thì GET trả 404 → khung giả lập tự ẩn.
 */

/** Đơn mua: kho → người mua. */
export const GHN_SIMULATOR_STEPS = [
  { status: 'picked', label: 'GHN đã lấy hàng' },
  { status: 'delivering', label: 'Đang giao' },
  { status: 'delivered', label: 'Đã giao', primary: true },
];

/** Hàng trả: người mua → điểm ký gửi (mã thu hồi). */
export const RETURN_PICKUP_STEPS = [
  { status: 'picked', label: 'GHN đã lấy hàng trả' },
  { status: 'delivered', label: 'Hàng đã về điểm ký gửi', primary: true },
];

/** Gửi lại hàng trả không hợp lệ: điểm ký gửi → người mua. Hai kết cục loại trừ nhau. */
export const SHIP_BACK_STEPS = [
  { status: 'delivered', label: 'Đã giao lại cho người mua', primary: true },
  { status: 'returned', label: 'Giao thất bại · hoàn về điểm ký gửi' },
];

let enabledPromise = null;

function probeEnabled() {
  if (isFixtureMode) return Promise.resolve(false);
  return baseApi
    .request({ method: 'get', url: API_ENDPOINTS.MODERATOR.GHN_SIMULATOR })
    .then((response) => unwrap(response)?.enabled === true)
    .catch(() => false);
}

async function post(url, status, signal) {
  try {
    return unwrap(
      await baseApi.request({
        method: 'post',
        url,
        data: { status },
        signal,
        noReplay: true,
      })
    );
  } catch (error) {
    throw normalizeError(error);
  }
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

  simulate(orderId, status, { signal } = {}) {
    return post(API_ENDPOINTS.MODERATOR.GHN_SIMULATOR_ORDER(orderId), status, signal);
  },

  simulateReturnPickup(returnId, status, { signal } = {}) {
    return post(API_ENDPOINTS.MODERATOR.GHN_SIMULATOR_RETURN_PICKUP(returnId), status, signal);
  },

  simulateReturnShipBack(returnId, status, { signal } = {}) {
    return post(API_ENDPOINTS.MODERATOR.GHN_SIMULATOR_RETURN_SHIP_BACK(returnId), status, signal);
  },

  /** Chỉ dùng trong test. */
  resetCache() {
    enabledPromise = null;
  },
};
