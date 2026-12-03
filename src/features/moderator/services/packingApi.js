import baseApi from '../../../services/baseApi.js';
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { normalizeError, Phase2Error, unwrap } from '../models/warehouseModel.js';
import { phase4Contract, operationReady } from '../config/packingContract.js';
import { isFixtureMode } from '../config/warehouseContract.js';
import { handoverPayload } from '../models/packingModel.js';
import { packingMockApi } from './packingMockApi.js';
import { formatWarehouseDisplayName } from '../../../utils/formatters.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveOrderUuidByOrderNo(orderNo, { signal } = {}) {
  const target = String(orderNo || '').trim().toLowerCase();
  if (!target) return null;

  try {
    const queueRaw = unwrap(
      await baseApi.request({
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.QUEUES,
        params: { type: 'PACKING' },
        signal,
        noReplay: false,
      })
    );
    const queueRows = Array.isArray(queueRaw)
      ? queueRaw
      : (queueRaw?.items || queueRaw?.content || []);
    const queueMatch = queueRows.find(
      (item) => String(item?.orderNo || '').trim().toLowerCase() === target
    );
    const queueCandidate = String(queueMatch?.refId || queueMatch?.orderId || '').trim();
    if (UUID_RE.test(queueCandidate)) {
      return queueCandidate;
    }
  } catch (queueErr) {
    if (signal?.aborted || queueErr?.code === 'ERR_CANCELED') throw queueErr;
  }

  const maxPages = 5;
  for (let page = 0; page < maxPages; page++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const soldRaw = unwrap(
      await baseApi.request({
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.WAREHOUSE_SOLD_ORDERS,
        params: { page, size: 50 },
        signal,
        noReplay: false,
      })
    );
    const ordersPage = soldRaw?.orders || soldRaw;
    const rows = Array.isArray(ordersPage)
      ? ordersPage
      : (ordersPage?.content || ordersPage?.items || []);
    const match = rows.find(
      (item) => String(item?.orderNo || '').trim().toLowerCase() === target
    );
    const candidate = String(match?.id || match?.orderId || '').trim();
    if (UUID_RE.test(candidate)) {
      return candidate;
    }
    const totalPages = ordersPage?.totalPages;
    if (!rows.length || (Number.isFinite(totalPages) && page + 1 >= totalPages)) {
      break;
    }
  }

  return null;
}

function normalizeOrderResult(result, orderId, scope) {
  if (!result) return result;
  const id = result.orderId || result.id || orderId;
  const rawItems = Array.isArray(result.items) ? result.items : (Array.isArray(result.orderItems) ? result.orderItems : []);
  const items = rawItems.map((item) => {
    const firstPhoto = Array.isArray(item?.photos) ? item.photos[0] : null;
    const firstPhotoUrl =
      typeof firstPhoto === 'string'
        ? firstPhoto
        : firstPhoto?.url || firstPhoto?.imageUrl || null;
    const resolvedPhoto =
      item?.photoUrl ||
      item?.thumbnailUrl ||
      item?.imageUrl ||
      item?.productImageUrl ||
      item?.productThumbnailUrl ||
      firstPhotoUrl ||
      null;
    return {
      ...item,
      photoUrl: resolvedPhoto,
      thumbnailUrl: item?.thumbnailUrl || resolvedPhoto,
      brand: item?.brand || item?.brandName || '',
    };
  });
  const scannedProductIds = Array.isArray(result.scannedProductIds) ? result.scannedProductIds : [];
  const allowedActions = Array.isArray(result.allowedActions)
    ? result.allowedActions
    : (['PAID', 'PACKING'].includes(result.status) ? ['SCAN', 'CREATE_SHIPMENT'] : []);

  const fullAddress = [
    result.shippingAddressDetail,
    result.shippingWardName,
    result.shippingProvinceName
  ].filter(Boolean).join(', ') || result.shippingAddress || '';

  const recipientName = result.shippingRecipientName || result.recipientName || '';
  const recipientPhone = result.shippingPhone || result.recipientPhone || '';

  return {
    ...result,
    orderId: id,
    id,
    orderNo: result.orderNo || id,
    recipientName,
    shippingRecipientName: recipientName,
    recipientPhone,
    shippingPhone: recipientPhone,
    shippingAddress: fullAddress,
    warehouseName: formatWarehouseDisplayName(result.warehouseName || scope?.warehouseName) || 'Điểm ký gửi Quận 7',
    ghnTrackingCode: result.ghnTrackingCode || '',
    packingPhotoUrls: Array.isArray(result.packingPhotoUrls) ? result.packingPhotoUrls : [],
    items,
    scannedProductIds,
    scannedCount: result.scannedCount ?? scannedProductIds.length,
    totalCount: result.totalCount ?? items.length,
    allowedActions,
    claimedBy: result.claimedBy || scope?.userId,
    claimExpiresAt: result.claimExpiresAt || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    shipmentOutcome: result.shipmentOutcome || (result.ghnTrackingCode ? 'CREATED' : 'NOT_CREATED'),
    shipmentCreatedAt: result.shipmentCreatedAt || null,
    expectedDeliveryDate: result.expectedDeliveryDate || null,
    paymentDeadline: result.paymentDeadline || null,
    autoCompleteDeadline: result.autoCompleteDeadline || null,
    returnDeadline: result.returnDeadline || null,
    deliveredAt: result.deliveredAt || null,
    handedOverAt: result.handedOverAt || null,
  };
}

export async function request(operation, { orderId, data, signal, scope } = {}) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  // Chế độ Mock API CHỈ KHI bật isFixtureMode (VITE_PHASE2_MOCK === 'true')
  if (isFixtureMode) {
    validateScope(scope);
    if (operation === 'read') return packingMockApi.getOrderDetail(orderId, scope);
    if (operation === 'scan') return packingMockApi.scanSku(orderId, data?.productId);
    if (operation === 'packingPhotos') return packingMockApi.updatePackingPhotos(orderId, data?.photoUrls);
    if (operation === 'shipment') return packingMockApi.createShipment(orderId, data);
    if (operation === 'label') throw new Phase2Error('Phiếu GHN thật chỉ có trong chế độ API.', 501);
    if (operation === 'handover') return packingMockApi.handover(data);
    if (operation === 'ghnHandover') return { orderId, status: 'SHIPPING', handedOverAt: new Date().toISOString() };
  }

  const config = operationConfig(operation);
  validateScope(scope);
  requireOrderId(config, orderId);

  try {
    let result = unwrap(
      await baseApi.request({
        method: config.method,
        url: config.path.replace(':orderId', encodeURIComponent(orderId)),
        data,
        signal,
        noReplay: config.method !== 'get',
      })
    );
    if (operation === 'read') {
      result = normalizeOrderResult(result, orderId, scope);
      validateOrder(result, orderId, scope);
    }
    return result;
  } catch (error) {
    if (signal?.aborted || error.code === 'ERR_CANCELED') throw error;
    const rawId = String(orderId || '').trim();
    const httpStatus = error?.response?.status;
    const shouldResolveByCode =
      operation === 'read' &&
      rawId &&
      !UUID_RE.test(rawId) &&
      (httpStatus === 400 || httpStatus === 404);
    if (shouldResolveByCode) {
      let resolvedId = null;
      try {
        resolvedId = await resolveOrderUuidByOrderNo(rawId, { signal });
      } catch (resolveError) {
        if (signal?.aborted || resolveError?.code === 'ERR_CANCELED' || resolveError?.name === 'AbortError') {
          throw resolveError;
        }
        throw normalizeError(error);
      }
      if (resolvedId && resolvedId !== rawId) {
        try {
          let detailResult = unwrap(
            await baseApi.request({
              method: config.method,
              url: config.path.replace(':orderId', encodeURIComponent(resolvedId)),
              data,
              signal,
              noReplay: config.method !== 'get',
            })
          );
          detailResult = normalizeOrderResult(detailResult, resolvedId, scope);
          validateOrder(detailResult, resolvedId, scope);
          return detailResult;
        } catch (retryError) {
          if (signal?.aborted || retryError?.code === 'ERR_CANCELED') throw retryError;
          throw normalizeError(retryError);
        }
      }
    }
    throw normalizeError(error);
  }
}

function operationConfig(operation) {
  const config = phase4Contract.operations[operation];
  if (!config || config.supported === false) {
    throw new Phase2Error(config?.reason || 'Backend chưa hỗ trợ thao tác này.', 501, 'OPERATION_UNSUPPORTED');
  }
  if (!contractReady(config, operation))
    throw new Phase2Error('Chờ contract backend Phase 4 được xác minh.', 0, 'CONTRACT_BLOCKED');
  return config;
}

function contractReady(config, operation) {
  return phase4Contract.revision && phase4Contract.gates[operation] && config.path;
}

function requireOrderId(config, orderId) {
  if (config.path.includes(':orderId') && !orderId) throw new Phase2Error('Thiếu mã đơn.', 422);
}

function validateScope(scope) {
  if (!scope?.warehouseId || !scope.userId) throw new Phase2Error('Chưa xác định phiên và điểm ký gửi.', 403);
}

function validateOrder(result, orderId, scope) {
  if (scope?.warehouseId && result?.warehouseId && result.warehouseId !== scope.warehouseId) {
    throw new Phase2Error('Dữ liệu không thuộc điểm ký gửi hiện tại.', 403);
  }
  if ((result.orderId !== orderId && result.id !== orderId) || !Array.isArray(result.items)) {
    throw new Phase2Error('Dữ liệu đóng gói không đúng contract đã bàn giao.', 422, 'INVALID_CONTRACT');
  }
}

function hasOrderCollections(result) {
  return Array.isArray(result.items) && Array.isArray(result.scannedProductIds) && Array.isArray(result.allowedActions);
}

export const packingService = {
  read: (orderId, options) => {
    if (isFixtureMode && typeof orderId === 'string' && orderId.startsWith('DH-')) {
      return Promise.resolve(packingMockApi.getOrderDetail(orderId, options?.scope));
    }
    return request('read', { ...options, orderId });
  },
  scan: (orderId, productId, options) =>
    request('scan', { ...options, orderId, data: { productId: String(productId || '').trim() } }),
  updatePhotos: (orderId, photoUrls, options) =>
    request('packingPhotos', {
      ...options,
      orderId,
      data: { photoUrls: Array.isArray(photoUrls) ? photoUrls : [] },
    }),
  shipment: (orderId, options) => request('shipment', { ...options, orderId, data: options?.data }),
  label: (orderId, options) => request('label', { ...options, orderId }),
  handoverOrder: (orderId, options) => request('ghnHandover', { ...options, orderId }),
  handover: (task, identity, options = {}) => {
    const data = handoverPayload(task, identity, options.scope || {});
    if (!data) throw new Phase2Error('Yêu cầu hoặc xác nhận danh tính không còn hợp lệ.', 409);
    return request('handover', { ...options, data });
  },
};
