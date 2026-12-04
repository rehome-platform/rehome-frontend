/**
 * ReHome - Return Processing Domain API Service
 * Wireframe: TH-01, TH-02, TH-03, TH-04, TH-07, TH-08
 * Specialization: Yêu cầu trả hàng & Kiểm tra hàng về điểm ký gửi
 */
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from '../config/warehouseContract.js';
import { callBackend } from './warehouseTransport.js';
import { returnMockApi } from './moderatorMockData.js';
import { inventoryService } from './inventoryApi.js';
import { queueService } from './queueApi.js';
import { latestDegradedCase } from '../models/degradedCaseModel.js';
import { Phase2Error } from '../models/warehouseModel.js';
import { formatDeadlineWithCountdown } from '../components/WarehouseUi.jsx';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYNTHETIC_YC_RE = /^YC-[0-9A-F]{8}$/i;
const RESOLVED_RETURN_STATUSES = new Set([
  'RESOLVED',
  'VALID',
  'INVALID',
  'LOST',
  'CANCELLED',
  'REJECTED',
  'COMPLETED',
]);

function normalizeQueueIdValue(value) {
  if (typeof value === 'string') return value.trim() || null;
  return value || null;
}

function isReturnOpenForClaim(item) {
  if (!item) return false;
  if (item.queueItemId) return true;
  return !RESOLVED_RETURN_STATUSES.has(String(item.status || '').trim().toUpperCase());
}

export function findMatchingReturnQueueItem(item, queueRows) {
  if (!item || !Array.isArray(queueRows) || queueRows.length === 0) return null;
  const itemQueueId = normalizeQueueIdValue(item.queueItemId);
  const itemId = item.id != null ? String(item.id).trim() : '';
  return (
    queueRows.find((q) => {
      if (!q) return false;
      const qId = normalizeQueueIdValue(q.queueId ?? q.id);
      const qRefId = String(q.returnId ?? q.refId ?? '').trim();
      return (
        (itemQueueId && qId && String(qId) === String(itemQueueId)) ||
        (itemId && qRefId && qRefId === itemId)
      );
    }) || null
  );
}

export function mergeReturnQueueClaim(item, queueRow) {
  if (!item || !queueRow) return item;
  const queueId = normalizeQueueIdValue(queueRow.queueId ?? queueRow.id);
  return {
    ...item,
    queueItemId: item.queueItemId || queueId,
    claimedBy: item.claimedBy || queueRow.claimedBy || null,
    claimedByName: item.claimedByName || queueRow.claimedByName || null,
    claimedAt: item.claimedAt || queueRow.claimedAt || null,
  };
}

async function fetchReturnQueueClaims(options = {}) {
  try {
    const res = await queueService.list({ type: 'RETURN' }, { signal: options?.signal });
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.items)) return res.items;
    return [];
  } catch (err) {
    if (options?.signal?.aborted || err?.code === 'ERR_CANCELED' || err?.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

export function getReturnPrimaryLabel(item) {
  if (!item) return '—';
  const orderNo = item.orderNo && !UUID_RE.test(String(item.orderNo).trim()) ? String(item.orderNo).trim() : '';
  if (orderNo) return orderNo;
  const orderId = item.orderId && !UUID_RE.test(String(item.orderId).trim()) ? String(item.orderId).trim() : '';
  if (orderId) return orderId;
  if (item.sku && !UUID_RE.test(String(item.sku).trim())) return String(item.sku).trim();
  if (item.code && !SYNTHETIC_YC_RE.test(String(item.code).trim())) return String(item.code).trim();
  return '—';
}

function getReturnElapsedMinutes(createdAt, resolvedAt, status) {
  if (!createdAt) return null;
  const startMs = Date.parse(createdAt);
  if (!Number.isFinite(startMs)) return null;
  if (status === 'RESOLVED') {
    if (!resolvedAt) return null;
    const endMs = Date.parse(resolvedAt);
    if (!Number.isFinite(endMs)) return null;
    return Math.max(0, Math.floor((endMs - startMs) / 60000));
  }
  return Math.max(0, Math.floor((Date.now() - startMs) / 60000));
}

function formatReturnWaitTime(createdAt, resolvedAt, status) {
  const mins = getReturnElapsedMinutes(createdAt, resolvedAt, status);
  if (mins == null) return null;
  if (mins < 1) return 'Vừa xong';
  if (mins < 60) return `${mins} phút`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
}

export function needsItemAction(item) {
  return Boolean(
    item &&
    item.rawStatus === 'VALID' &&
    !item.itemAction &&
    !item.degraded
  );
}

/**
 * Dựng yêu cầu trả hàng tối thiểu từ pendingReturnRequestId của Tồn kho (GET /inventory, GET /products/{id})
 * để mở modal chọn phương án xử lý mà không phải gọi chéo return-requests.
 */
export function pendingReturnFromInventory(item) {
  const id = item?.pendingReturnRequestId;
  if (!id) return null;
  const price = item.currentPrice ?? item.agreedPrice ?? null;
  const stockInPhotos = Array.isArray(item.photos)
    ? item.photos.map((p) => (typeof p === 'string' ? p : p?.url || p?.imageUrl)).filter(Boolean)
    : [];
  return {
    id,
    code: item.orderNo || item.sku || null,
    orderNo: item.orderNo || null,
    rawStatus: 'VALID',
    status: 'RESOLVED',
    itemAction: null,
    degraded: false,
    termExpired: Boolean(item.termExpired),
    sku: item.sku || item.id || null,
    productId: item.productId || item.id || item.sku || null,
    itemName: item.name || item.itemName || 'Sản phẩm ký gửi',
    brand: item.brandName || item.brand || null,
    size: item.size || null,
    currentTerm: item.currentTerm ?? null,
    daysIntoTerm: item.daysIntoTerm ?? null,
    termLengthDays: item.termLengthDays ?? null,
    consignPrice: price,
    amount: price ?? 0,
    commissionRate: item.commissionRate ?? null,
    degradedCompensationRate: item.degradedCompensationRate ?? null,
    compensationAmount: item.compensationAmount ?? null,
    halfCompensationAmount: item.halfCompensationAmount ?? null,
    consignorCode: item.memberCode || item.member?.memberCode || item.consignorCode || null,
    stockInPhotos,
    productImage: item.thumbnailUrl || item.photoUrl || stockInPhotos[0] || null,
  };
}

/**
 * Chuẩn hóa một bản ghi yêu cầu trả hàng từ Backend thành model hiển thị cho UI
 */
export function mapReturnItem(raw) {
  if (!raw) return null;
  const id = raw.id || raw.returnId;
  const code = raw.code || raw.returnCode || raw.orderNo || null;

  // Mapping status: Backend uses PENDING, APPROVED, SHIPPED_BACK, INSPECTING, VALID, INVALID, LOST, CANCELLED
  // Frontend tabs: PENDING_APPROVAL, WAITING_BUYER_DISPATCH, RETURNING, RECEIVED_INSPECT, RESOLVED
  let status = raw.status || 'PENDING_APPROVAL';
  if (status === 'PENDING') status = 'PENDING_APPROVAL';
  else if (status === 'APPROVED') status = 'WAITING_BUYER_DISPATCH';
  else if (status === 'SHIPPED_BACK') status = 'RETURNING';
  else if (status === 'INSPECTING') status = 'RECEIVED_INSPECT';
  else if (['VALID', 'INVALID', 'LOST', 'CANCELLED', 'REJECTED', 'COMPLETED', 'RESOLVED'].includes(status)) status = 'RESOLVED';

  const buyerPhotos = Array.isArray(raw.buyerPhotos)
    ? raw.buyerPhotos
    : (Array.isArray(raw.photoUrls) ? raw.photoUrls : []);

  const stockInPhotos = Array.isArray(raw.stockInPhotos)
    ? raw.stockInPhotos
    : (Array.isArray(raw.initialConsignmentPhotoUrls) ? raw.initialConsignmentPhotoUrls : []);

  const packingPhotoUrls = Array.isArray(raw.packingPhotoUrls) ? raw.packingPhotoUrls : [];

  const compensationAmount = raw.compensationAmount ?? null;
  const halfCompensationAmount = raw.halfCompensationAmount ?? (
    compensationAmount != null && raw.degradedCompensationRate != null
      ? Number(compensationAmount) * Number(raw.degradedCompensationRate) : null);
  const amount = raw.amount ?? raw.itemPrice ?? raw.priceAtOrder ?? raw.consignPrice ?? compensationAmount ?? raw.refundAmount ?? 0;

  const prevHistory = Array.isArray(raw.returnHistory) ? raw.returnHistory : [];
  const sellerCode = raw.sellerCode || raw.senderCode || raw.consignorCode || null;
  const senderCode = sellerCode || (raw.sellerName ? `MB-${String(raw.sellerName).substring(0, 6).toUpperCase()}` : null);
  const submittedAt = raw.submittedAt || (raw.createdAt ? new Date(raw.createdAt).toLocaleDateString('vi-VN') : 'Gần đây');

  const shipBackFeeDeadline = raw.shipBackFeeDeadline || raw.shipBackFeePaymentDeadline || null;
  const shipBackPaidAt = raw.shipBackPaidAt || raw.shipBackFeePaidAt || null;
  const shipBackShipDeadline = raw.shipBackShipDeadline || raw.shipBackDeadline || null;
  const shipBackFailedAt = raw.shipBackFailedAt || raw.shipBackDeliveryFailedAt || null;
  const composedShipBackAddress = [
    raw.shipBackAddressDetail,
    raw.shipBackWardName,
    raw.shipBackProvinceName,
  ].filter(Boolean).join(', ');
  const shipBackAddress = raw.shipBackAddress || composedShipBackAddress || null;
  const shipBackStatus = raw.shipBackStatus || null;
  const elapsedMinutes = getReturnElapsedMinutes(raw.createdAt, raw.resolvedAt, status);
  const waitTime = raw.waitTime || formatReturnWaitTime(raw.createdAt, raw.resolvedAt, status);
  const isOverdue = typeof raw.isOverdue === 'boolean'
    ? raw.isOverdue
    : Boolean(status === 'PENDING_APPROVAL' && elapsedMinutes != null && elapsedMinutes >= 24 * 60);
  const rawQueueItemId = raw.queueItemId ?? raw.queueId ?? null;
  const queueItemId =
    typeof rawQueueItemId === 'string'
      ? (rawQueueItemId.trim() || null)
      : (rawQueueItemId || null);

  return {
    id,
    code,
    rawOrderId: raw.orderId || null,
    orderId: raw.orderNo || raw.orderId || null,
    orderNo: raw.orderNo || raw.orderId || null,
    waitTime,
    isOverdue,
    sku: raw.sku || raw.productId || null,
    productId: raw.productId || null,
    resolvedAt: raw.resolvedAt || null,
    createdAt: raw.createdAt || null,
    itemName: raw.productName || raw.itemName || 'Sản phẩm ký gửi',
    itemDetails: raw.itemDetails || [raw.brandName || raw.brand, raw.size, raw.condition].filter(Boolean).join(' · ') || 'Chưa có thông tin chi tiết',
    brand: raw.brandName || raw.brand || null,
    category: raw.categoryName || raw.category || null,
    size: raw.size || null,
    condition: raw.condition || null,
    consignPrice: raw.consignPrice ?? raw.originalPrice ?? null,
    amount,
    orderTotalAmount: raw.orderTotalAmount ?? raw.totalAmount ?? null,
    refundAmount: raw.refundAmount ?? null,
    discountAmount: raw.discountAmount ?? raw.voucherDiscount ?? null,
    shippingFee: raw.shippingFee ?? null,
    buyerName: raw.buyerName || null,
    buyerPhone: raw.buyerPhone || null,
    buyerAddress: raw.buyerAddress || 'Điểm ký gửi ReHome nhận hàng trả tại bưu cục GHN',
    buyerNote: raw.buyerNote || raw.conditionNote || '',
    consignorName: raw.sellerName || raw.consignorName || null,
    consignorCode: sellerCode || raw.consignorCode || senderCode,
    sellerCode,
    senderCode,
    sellerName: raw.sellerName || raw.consignorName || null,
    currentTerm: raw.currentTerm ?? raw.term ?? null,
    daysIntoTerm: raw.daysIntoTerm ?? raw.daysInTerm ?? null,
    termLengthDays: raw.termLengthDays ?? null,
    termExpired: Boolean(raw.termExpired),
    commissionRate: raw.commissionRate ?? null,
    degradedCompensationRate: raw.degradedCompensationRate ?? null,
    prevReturns: prevHistory.length > 0 ? `${prevHistory.length} lần` : 'Chưa có vi phạm',
    submittedAt,
    initialConsignmentPhotoUrls: stockInPhotos,
    stockInPhotos,
    packingPhotoUrls,
    returnHistory: prevHistory,
    compensationAmount,
    halfCompensationAmount,
    reason: raw.reason || 'Không đúng mô tả hoặc ảnh',
    rawReason: raw.reason ? String(raw.reason).trim() : null,
    actorName:
      raw.actorName ||
      raw.resolvedByName ||
      raw.inspectorName ||
      raw.moderatorName ||
      raw.handledByName ||
      null,
    conditionNote: raw.conditionNote || '',
    photoUrls: buyerPhotos,
    photos: buyerPhotos,
    buyerPhotos,
    status,
    rawStatus: raw.status,
    carrierStatus: raw.carrierStatus || (
      status === 'PENDING_APPROVAL' ? 'Chờ duyệt' :
      status === 'WAITING_BUYER_DISPATCH' ? (
        raw.handoverDeadline
          ? `Đã duyệt${raw.ghnFallbackUsed ? ' (mã thu hồi nội bộ)' : ''} · Hạn bàn giao GHN: ${formatDeadlineWithCountdown(raw.handoverDeadline)}`
          : (raw.ghnFallbackUsed ? 'Đã duyệt · Mã thu hồi nội bộ (GHN fallback)' : 'Đã duyệt · Chờ người mua bàn giao GHN')
      ) :
      status === 'RETURNING' ? 'Đang chuyển về điểm ký gửi qua GHN' :
      status === 'RECEIVED_INSPECT' ? 'Hàng đã về điểm ký gửi · Chờ kiểm tra' :
      raw.status === 'VALID' && !raw.itemAction && !raw.degraded
        ? 'Đã hoàn tiền · Chờ chọn phương án xử lý' :
      raw.status === 'INVALID' ? (
        raw.pickedUpAt
          ? 'Hàng không hợp lệ · Đã bàn giao tại quầy'
          : shipBackStatus === 'FAILED' || shipBackFailedAt
            ? 'Hàng không hợp lệ · Giao thất bại, chờ nhận tại quầy'
            : shipBackStatus === 'DELIVERED' || raw.shipBackDeliveredAt
              ? 'Hàng không hợp lệ · Đã giao lại cho người mua'
              : shipBackStatus === 'SHIPPING' || raw.shipBackTrackingCode
                ? 'Hàng không hợp lệ · Đang gửi lại qua GHN'
                : shipBackStatus === 'PAID' || shipBackPaidAt
                  ? 'Hàng không hợp lệ · Đã trả phí gửi lại, chờ tạo vận đơn'
                  : shipBackStatus === 'AWAITING_PAYMENT' || shipBackFeeDeadline
                    ? 'Hàng không hợp lệ · Chờ người mua trả phí gửi lại'
                    : raw.pickupDeadline
                      ? `Hàng không hợp lệ · Hạn nhận lại: ${formatDeadlineWithCountdown(raw.pickupDeadline)}`
                      : 'Hàng không hợp lệ · Chờ khách nhận lại'
      ) :
      'Đã hoàn tất xử lý'
    ),
    counterfeitSuspected: Boolean(raw.counterfeitSuspected),
    counterfeitConclusion: raw.counterfeitConclusion || null,
    degraded: Boolean(raw.degraded),
    matchesOriginal: raw.matchesOriginal !== false,
    ghnReturnTrackingCode: raw.ghnReturnTrackingCode || '',
    ghnFallbackUsed: Boolean(raw.ghnFallbackUsed),
    handoverDeadline: raw.handoverDeadline || null,
    pickupDeadline: raw.pickupDeadline || null,
    pickedUpAt: raw.pickedUpAt || null,
    invalidReturnChoice: raw.invalidReturnChoice || null,
    shipBackFee: raw.shipBackFee ?? null,
    shipBackPaymentMethod: raw.shipBackPaymentMethod || null,
    shipBackFeeDeadline,
    shipBackFeePaymentDeadline: shipBackFeeDeadline,
    shipBackPaidAt,
    shipBackFeePaidAt: shipBackPaidAt,
    shipBackShipDeadline,
    shipBackDeadline: shipBackShipDeadline,
    shipBackTrackingCode: raw.shipBackTrackingCode || '',
    shipBackShippedAt: raw.shipBackShippedAt || null,
    shipBackDeliveredAt: raw.shipBackDeliveredAt || null,
    shipBackFailedAt,
    shipBackDeliveryFailedAt: shipBackFailedAt,
    shipBackDeliveryFailReason: raw.shipBackDeliveryFailReason || '',
    shipBackStatus,
    shipBackAddressId: raw.shipBackAddressId || null,
    shipBackRecipientName: raw.shipBackRecipientName || null,
    shipBackPhone: raw.shipBackPhone || null,
    shipBackAddressDetail: raw.shipBackAddressDetail || null,
    shipBackWardName: raw.shipBackWardName || null,
    shipBackAddress,
    shipBackProvinceName: raw.shipBackProvinceName || null,
    shipBackPrintUrl: raw.shipBackPrintUrl || null,
    returnDeadline: raw.returnDeadline || null,
    autoCompleteDeadline: raw.autoCompleteDeadline || null,
    paymentDeadline: raw.paymentDeadline || null,
    deliveredAt: raw.deliveredAt || null,
    itemAction: raw.itemAction || null,
    outcome: raw.itemAction || raw.outcome || null,
    rejectReason: raw.rejectReason || null,
    firstModNote: raw.firstModNote || raw.conditionNote || '',
    queueItemId,
    claimedBy: raw.claimedBy || null,
    claimedByName: raw.claimedByName || null,
    claimedAt: raw.claimedAt || null,
  };
}

export const returnService = {
  /**
   * API 80 / F-131: Lấy danh sách hàng đợi yêu cầu trả hàng
   */
  list: async (params = {}, options = {}) => {
    const fallback = () => returnMockApi.list(params);
    if (isFixtureMode) return fallback();

    const status = params?.status && params.status !== 'ALL' ? params.status : undefined;
    const res = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.RETURNS,
        params: {
          ...(status ? { status } : {}),
          ...(params?.page !== undefined ? { page: params.page } : {}),
          ...(params?.size !== undefined ? { size: params.size } : {}),
        },
      },
      { signal: options?.signal }
    );

    if (res && Array.isArray(res.content)) {
      return {
        data: res.content.map(mapReturnItem),
        total: res.totalElements ?? res.content.length,
        page: res.page ?? 0,
        totalPages: res.totalPages ?? 1,
      };
    }
    if (res && Array.isArray(res.data)) {
      return {
        data: res.data.map(mapReturnItem),
        total: res.total ?? res.data.length,
        page: res.page ?? 0,
        totalPages: res.totalPages ?? 1,
      };
    }
    if (Array.isArray(res)) {
      return { data: res.map(mapReturnItem), total: res.length, page: 0, totalPages: 1 };
    }
    if (res && Array.isArray(res.items)) {
      return {
        data: res.items.map(mapReturnItem),
        total: res.total ?? res.items.length,
        page: res.page ?? 0,
        totalPages: res.totalPages ?? 1,
      };
    }
    throw new Error('Invalid response structure from return queue');
  },

  /**
   * Tải toàn bộ các trang của hàng đợi theo một trạng thái (hoặc hàng đợi mở mặc định khi bỏ trống status)
   */
  listAllByStatus: async (status, options = {}) => {
    const collected = [];
    let page = 0;
    let totalPages = 1;
    const maxPages = 10;

    while (page < Math.min(totalPages, maxPages)) {
      if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const res = await returnService.list(
        { ...(status ? { status } : {}), page, size: 100 },
        options
      );
      const rows = Array.isArray(res?.data) ? res.data : [];
      collected.push(...rows);
      totalPages = Number(res?.totalPages) || 1;
      if (rows.length === 0 || page + 1 >= totalPages) break;
      page += 1;
    }
    return collected;
  },

  /**
   * Danh sách yêu cầu đã hoàn tiền (VALID) nhưng chưa chọn phương án xử lý món (itemAction == null, !degraded)
   */
  listPendingDispositions: async (options = {}) => {
    const validRows = await returnService.listAllByStatus('VALID', options);
    return validRows.filter(needsItemAction);
  },

  /**
   * Tìm yêu cầu trả hàng đang chờ chọn phương án xử lý theo SKU sản phẩm
   */
  findPendingDispositionBySku: async (sku, options = {}) => {
    const targetSku = String(sku || '').trim().toUpperCase();
    if (!targetSku) return null;
    const pending = await returnService.listPendingDispositions(options);
    return (
      pending.find(
        (item) => String(item?.sku || item?.productId || '').trim().toUpperCase() === targetSku
      ) || null
    );
  },

  /**
   * Tải tổng hợp cho workspace Moderator: hàng đợi mở + các đơn VALID (bao gồm đơn chờ xử lý món) + lịch sử
   */
  listForWorkspace: async (options = {}) => {
    if (isFixtureMode) {
      return returnService.list({}, options);
    }

    const [openRows, validRows, returnQueueRows] = await Promise.all([
      returnService.listAllByStatus(undefined, options),
      returnService.listAllByStatus('VALID', options).catch(() => []),
      fetchReturnQueueClaims(options),
    ]);

    const historySettled = await Promise.allSettled(
      ['INVALID', 'LOST', 'CANCELLED'].map((st) => returnService.listAllByStatus(st, options))
    );
    const historyRows = historySettled.flatMap((entry) =>
      entry.status === 'fulfilled' && Array.isArray(entry.value) ? entry.value : []
    );

    const mergedMap = new Map();
    for (const item of [...openRows, ...validRows, ...historyRows]) {
      if (!item?.id) continue;
      const key = String(item.id);
      const existing = mergedMap.get(key);
      mergedMap.set(key, existing ? { ...existing, ...item } : item);
    }
    const merged = Array.from(mergedMap.values()).map((item) => {
      if (item.claimedBy || !isReturnOpenForClaim(item)) return item;
      const queueMatch = findMatchingReturnQueueItem(item, returnQueueRows);
      return queueMatch ? mergeReturnQueueClaim(item, queueMatch) : item;
    });
    return { data: merged, total: merged.length, page: 0, totalPages: 1 };
  },

  /**
   * API 80: Lấy chi tiết một yêu cầu trả hàng
   */
  detail: async (retId, options = {}) => {
    const fallback = () => returnMockApi.detail(retId);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.RETURN_DETAIL(retId),
      },
      { signal: options?.signal }
    );
    const raw = res?.data || res;
    let mapped = mapReturnItem(raw);

    const orderIdToFetch = raw?.orderId;
    const shouldSyncQueueClaim = Boolean(mapped && !mapped.claimedBy && isReturnOpenForClaim(mapped));

    const [orderRes, returnQueueRows] = await Promise.all([
      mapped && orderIdToFetch
        ? callBackend(
            {
              method: 'get',
              url: `/orders/${encodeURIComponent(orderIdToFetch)}`,
            },
            { signal: options?.signal }
          ).catch(() => null)
        : Promise.resolve(null),
      shouldSyncQueueClaim ? fetchReturnQueueClaims(options) : Promise.resolve([]),
    ]);

    if (mapped && orderRes) {
      const order = orderRes?.data || orderRes;
      if (order) {
        const firstItem = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
        if (firstItem) {
          mapped.sku = firstItem.productId || firstItem.sku || mapped.sku;
          mapped.productId = firstItem.productId || mapped.productId;
          mapped.itemName = (mapped.itemName === 'Sản phẩm ký gửi' && firstItem.name) ? firstItem.name : mapped.itemName;
          mapped.brand = firstItem.brandName || mapped.brand;
          mapped.size = firstItem.size || mapped.size;
          mapped.condition = firstItem.condition || mapped.condition;
          mapped.amount = firstItem.priceAtOrder ?? firstItem.price ?? mapped.amount;
          mapped.itemDetails = [firstItem.brandName, firstItem.size].filter(Boolean).join(' · ');
        }
        const fullAddress = [order.shippingAddressDetail, order.shippingWardName, order.shippingProvinceName]
          .filter(Boolean)
          .join(', ');
        if (fullAddress) mapped.buyerAddress = fullAddress;
        if (order.shippingPhone) mapped.buyerPhone = order.shippingPhone;
        if (order.shippingRecipientName) mapped.buyerName = order.shippingRecipientName;
        if (order.returnDeadline) mapped.returnDeadline = order.returnDeadline;
        if (order.autoCompleteDeadline) mapped.autoCompleteDeadline = order.autoCompleteDeadline;
        if (order.paymentDeadline) mapped.paymentDeadline = order.paymentDeadline;
        if (order.deliveredAt) mapped.deliveredAt = order.deliveredAt;
        if (mapped.discountAmount == null && (order.discountAmount != null || order.voucherDiscount != null)) {
          mapped.discountAmount = order.discountAmount ?? order.voucherDiscount;
        }
        if (mapped.shippingFee == null && order.shippingFee != null) {
          mapped.shippingFee = order.shippingFee;
        }
        if (mapped.orderTotalAmount == null && order.totalAmount != null) {
          mapped.orderTotalAmount = order.totalAmount;
        }
        if (mapped.refundAmount == null && order.refundAmount != null) {
          mapped.refundAmount = order.refundAmount;
        }
        if ((!mapped.packingPhotoUrls || mapped.packingPhotoUrls.length === 0) && Array.isArray(order.packingPhotoUrls) && order.packingPhotoUrls.length > 0) {
          mapped.packingPhotoUrls = order.packingPhotoUrls;
        }
      }
    }

    if (shouldSyncQueueClaim) {
      const queueMatch = findMatchingReturnQueueItem(mapped, returnQueueRows);
      if (queueMatch) {
        mapped = mergeReturnQueueClaim(mapped, queueMatch);
      }
    }
    return mapped;
  },

  /**
   * API 83 / F-131: Duyệt yêu cầu trả hàng & Tạo vận đơn thu hồi GHN
   */
  approveReturnAndCreateWaybill: async (retId, options = {}) => {
    const fallback = () => returnMockApi.approveReturnAndCreateWaybill(retId);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.APPROVE_RETURN(retId),
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 84 / F-131: Từ chối yêu cầu trả hàng kèm lý do
   */
  rejectReturn: async (retId, reason, options = {}) => {
    const fallback = () => returnMockApi.rejectReturn(retId, reason);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.REJECT_RETURN(retId),
        data: { reason },
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 85 / F-132: Kiểm tra hàng về điểm ký gửi (Đối chiếu SKU, tình trạng hàng)
   */
  inspect: async (retId, inspectionData = {}, options = {}) => {
    const evidenceImageUrls = inspectionData.evidenceImageUrls;
    if (!Array.isArray(evidenceImageUrls) || evidenceImageUrls.length < 2 || evidenceImageUrls.length > 5 ||
        evidenceImageUrls.some(url => typeof url !== 'string' || !/^https?:\/\//i.test(url))) {
      throw new Error('Cần tải lên từ 2 đến 5 ảnh bằng chứng kiểm hàng.');
    }
    const fallback = () => returnMockApi.inspect(retId, inspectionData);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.INSPECT_RETURN(retId),
        data: {
          matchesOriginal: inspectionData.matchesOriginal ?? true,
          degraded: inspectionData.degraded ?? false,
          counterfeitSuspected: inspectionData.counterfeitSuspected ?? false,
          conditionNote: inspectionData.conditionNote || 'Đã kiểm tra hàng về điểm ký gửi',
          evidenceImageUrls,
        },
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 88 / F-133: Chốt xử lý hợp lệ (Bước 1: Hoàn tiền người mua; hoặc 1 lần kèm degraded + ảnh + mô tả khi hỏng lúc trả về)
   */
  resolveValid: async (retId, outcome, options = {}) => {
    const fallback = () => returnMockApi.resolveValid(retId, outcome, options);
    if (isFixtureMode) return fallback();

    const isDegraded = options?.degraded === true;
    const payload = {
      resolution: 'VALID',
      resolutionNote:
        options?.resolutionNote ||
        (isDegraded
          ? (options?.conditionNote || 'Hàng hỏng khi vận chuyển trả về')
          : 'Hàng đúng tình trạng, duyệt hoàn tiền'),
    };
    if (outcome) {
      payload.action = outcome;
    }
    if (isDegraded) {
      payload.degraded = true;
      if (Array.isArray(options?.evidenceImageUrls)) {
        payload.evidenceImageUrls = options.evidenceImageUrls;
      }
      if (options?.conditionNote != null) {
        payload.conditionNote = options.conditionNote;
      }
    }

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RESOLVE_RETURN(retId),
        data: payload,
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * Bước 2 (TH-04): Chọn phương án xử lý món hàng sau khi đã hoàn tiền cho người mua (RELIST | DEGRADED)
   */
  applyItemAction: async (retId, outcome, options = {}) => {
    const fallback = () => returnMockApi.resolveValid(retId, outcome, options);
    if (isFixtureMode) return fallback();

    const data = {
      action: outcome,
    };
    if (outcome === 'DEGRADED') {
      if (Array.isArray(options?.evidenceImageUrls)) {
        data.evidenceImageUrls = options.evidenceImageUrls;
      }
      if (options?.conditionNote != null) {
        data.conditionNote = options.conditionNote;
      }
    }

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RETURN_ITEM_ACTION(retId),
        data,
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 88 / F-133: Chốt xử lý không hợp lệ (Lưu tại điểm ký gửi 7 ngày chờ khách nhận lại)
   */
  resolveInvalid: async (retId, reason, options = {}) => {
    const fallback = () => returnMockApi.resolveInvalid(retId, reason);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RESOLVE_RETURN(retId),
        data: {
          resolution: 'INVALID',
          resolutionNote: reason,
        },
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 89 / F-136: Đánh dấu hàng trả thất lạc do vận chuyển (TH-08) & Hoàn tiền người mua
   */
  markLost: async (retId, note, options = {}) => {
    const fallback = () => returnMockApi.markLost(retId, note);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.MARK_LOST(retId),
        data: { note: note || 'GHN làm thất lạc trên đường vận chuyển về điểm ký gửi' },
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 93: Moderator mở ca hàng xuống cấp đề xuất đền (TH-04-XuongCap)
   */
  createDegradedCase: async (payload = {}, options = {}) => {
    const fallback = () => returnMockApi.createDegradedCase(payload);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.CREATE_DEGRADED_CASE,
        data: payload,
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  /**
   * API 94: Xem chi tiết một ca hàng xuống cấp
   */
  getDegradedCase: async (id, options = {}) => {
    const fallback = () => returnMockApi.getDegradedCase(id);
    if (isFixtureMode) return fallback();

    const res = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.DEGRADED_CASE_DETAIL(id),
      },
      { signal: options?.signal }
    );
    return res?.data || res;
  },

  findDegradedCase: async (productId, options = {}) => {
    if (!productId) throw new Phase2Error('Chưa xác định được sản phẩm để tra cứu biên bản hàng xuống cấp. Vui lòng tải lại chi tiết yêu cầu trả hàng.', 404);
    const cases = await inventoryService.degradedCases({}, options);
    const item = latestDegradedCase(cases, productId, options.notBefore);
    if (!item) throw new Phase2Error('Chưa tải được biên bản hàng xuống cấp. Vui lòng thử lại để tải biên bản; không cần chốt hoàn tiền lại.', 404);
    return returnService.getDegradedCase(item.id, options);
  },

  /**
   * Tạo vận đơn GHN gửi lại hàng trả không hợp lệ cho người mua (QueueType.RETURN_SHIP_BACK)
   * Chỉ dùng khi shipBackStatus === 'PAID': POST /return-requests/{id}/ship-back/ship
   */
  shipBack: async (retId, options = {}) => {
    if (isFixtureMode) {
      return {
        id: retId,
        shipBackTrackingCode: `GHN-SB-${String(retId).slice(0, 6).toUpperCase()}`,
        shipBackShippedAt: new Date().toISOString(),
        shipBackPrintUrl: '',
      };
    }

    try {
      const res = await callBackend(
        {
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.SHIP_BACK_RETURN(retId),
        },
        { signal: options?.signal }
      );
      const raw = res?.data || res;
      return mapReturnItem(raw) || raw;
    } catch (err) {
      if (err?.code === 'RETURN_SHIP_BACK_PAYMENT_IN_PROGRESS') {
        throw new Phase2Error(
          err?.message || 'Người mua đang có giao dịch VNPay chưa xác nhận. Vui lòng kiểm tra trạng thái thanh toán trước khi tạo vận đơn.',
          409,
          err.code,
        );
      }
      if (err?.status === 502 || /GHN/i.test(String(err?.code || ''))) {
        throw new Phase2Error('GHN chưa tạo được vận đơn, thử lại', 502, err?.code || 'GHN_ERROR');
      }
      throw err;
    }
  },
  /**
   * Lấy link in nhãn GHN chiều người mua -> điểm ký gửi (ghnReturnTrackingCode)
   * GET /return-requests/{id}/shipment-label?size=A5|80x80|52x70
   */
  shipmentLabel: async (retId, size = 'A5', options = {}) => {
    if (isFixtureMode) {
      return { id: retId, ghnTrackingCode: `GHN-RT-${String(retId).slice(0, 6).toUpperCase()}`, size, printUrl: '' };
    }

    try {
      const res = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.RETURN_SHIPMENT_LABEL(retId),
          params: { size },
        },
        { signal: options?.signal }
      );
      return res?.data || res;
    } catch (err) {
      if (err?.code === 'GHN_FALLBACK_LABEL_UNAVAILABLE') {
        throw new Phase2Error('Vận đơn dùng mã thu hồi nội bộ dự phòng nên không có phiếu in GHN.', 409, err.code);
      }
      if (err?.code === 'SHIPMENT_NOT_CREATED') {
        throw new Phase2Error('Yêu cầu này chưa có mã vận đơn GHN thật để in nhãn.', 409, err.code);
      }
      throw err;
    }
  },

  /**
   * Lấy link in nhãn GHN cho vận đơn gửi lại hàng trả không hợp lệ (điểm ký gửi -> người mua)
   * GET /return-requests/{id}/reshipment-label?size=A5|80x80|52x70
   */
  shipBackLabel: async (retId, size = 'A5', options = {}) => {
    if (isFixtureMode) {
      return { id: retId, ghnTrackingCode: `GHN-SB-${String(retId).slice(0, 6).toUpperCase()}`, size, printUrl: '' };
    }

    try {
      const res = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.RETURN_RESHIPMENT_LABEL(retId),
          params: { size },
        },
        { signal: options?.signal }
      );
      return res?.data || res;
    } catch (err) {
      if (err?.code === 'GHN_FALLBACK_LABEL_UNAVAILABLE') {
        throw new Phase2Error('Vận đơn dùng mã nội bộ dự phòng nên không có phiếu in GHN.', 409, err.code);
      }
      if (err?.code === 'SHIPMENT_NOT_CREATED') {
        throw new Phase2Error('Chưa có vận đơn gửi lại GHN thật để in nhãn.', 409, err.code);
      }
      throw err;
    }
  },
};

export default returnService;
