import { fixtureFallback } from './fixtureTransport.js';

import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from "../config/warehouseContract.js";
import { Phase2Error } from '../models/warehouseModel.js';

import { callBackend } from './warehouseTransport.js';

export const queueService = {
  // API 28 / API 68: GET /queues?type={type}
  list: async (params, options) => {
    const fallback = async () => {
      if (params?.type === 'PACKING') {
        const { packingMockApi } = await import('./packingMockApi.js');
        return packingMockApi.listQueue({
          ...params,
          ...(params?.mine === true ? { claim: 'mine', userId: options?.scope?.userId } : {}),
        });
      }
      return fixtureFallback('queueList', { params, ...options })();
    };

    const typeQuery = params?.type && params.type !== 'ALL' ? params.type : undefined;
    const queryParams = {};
    if (typeQuery) queryParams.type = typeQuery;
    if (params?.mine === true) queryParams.mine = true;

    let result;
    try {
      result = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.QUEUES,
          params: Object.keys(queryParams).length ? queryParams : undefined,
        },
        { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
      );
    } catch (err) {
      if (options?.signal?.aborted || err.code === 'ERR_CANCELED') throw err;
      if (isFixtureMode && fallback) {
        result = await fallback();
      } else {
        throw err;
      }
    }

    const map = (item) => {
      const orderCreatedAt = item.orderCreatedAt || item.createdAt || null;
      let waitingMinutes = item.waitingMinutes;
      if (waitingMinutes == null && orderCreatedAt) {
        const parsed = new Date(orderCreatedAt).getTime();
        if (!Number.isNaN(parsed)) {
          waitingMinutes = Math.max(0, Math.floor((Date.now() - parsed) / 60000));
        }
      }

      return {
        ...item,
        queueId: item.queueId ?? item.id,
        id: item.id ?? item.queueId,
        refId: item.refId ?? item.id,
        refCode: item.refCode ?? item.orderNo ?? item.formNo ?? null,
        itemName: item.itemName ?? null,
        fullName: item.fullName ?? item.memberFullName ?? item.member?.fullName ?? null,
        // RETURN & RETURN_SHIP_BACK refId point to the return request; claim/release uses queueId.
        ...((item.type === 'RETURN' || item.type === 'RETURN_SHIP_BACK') ? { returnId: item.returnId ?? item.refId } : {}),
        ...(item.type === 'RECONSIGN_COUNTER' ? { decisionId: item.decisionId ?? item.refId } : {}),
        formId: item.formId ?? item.refId ?? item.id,
        orderId: item.orderId ?? item.refId,
        orderCreatedAt,
        waitingMinutes: waitingMinutes != null ? waitingMinutes : null,
        type: item.type,
        claimedBy: item.claimedBy,
        claimedAt: item.claimedAt,
        createdAt: item.createdAt,
        name: item.itemName ?? item.targetName ?? item.name ?? item.productName ?? item.orgName ?? item.orderNo,
        memberName: item.fullName ?? item.memberFullName ?? item.member?.fullName ?? item.subjectSubtitle ?? item.memberName ?? item.buyerName ?? item.recipientName,
        sku: item.sku ?? item.productId ?? null,
        productId: item.productId ?? item.sku ?? null,
        productImageUrl: item.productImageUrl ?? item.imageUrl ?? item.photoUrl ?? null,
        shippingProvinceName: item.shipBackProvinceName ?? item.shippingProvinceName ?? item.provinceName ?? null,
        shippingPhone: item.shippingPhone ?? item.shipBackPhone ?? null,
        shippingAddress:
          item.shippingAddress ??
          ([item.shipBackAddressDetail, item.shipBackWardName, item.shipBackProvinceName].filter(Boolean).join(', ') || null),
        shipBackFee: item.shipBackFee ?? item.feeCharged ?? null,
        shipBackPaymentMethod: item.shipBackPaymentMethod ?? null,
        shipBackFeePaidAt: item.shipBackPaidAt ?? item.shipBackFeePaidAt ?? null,
        shipBackDeadline: item.shipBackShipDeadline ?? item.shipBackDeadline ?? null,
        shipBackTrackingCode: item.shipBackTrackingCode ?? null,
        shipBackStatus: item.shipBackStatus ?? (item.type === 'RETURN_SHIP_BACK' ? item.status : null),
        status: item.status || (item.claimedBy ? 'PROCESSING' : 'PENDING'),
      };
    };

    // Trả về đúng danh sách từ backend, bảo toàn trạng thái rỗng (empty state) khi không có bản ghi nào
    if (Array.isArray(result)) return result.map(map);
    if (result && Array.isArray(result.items)) return { ...result, items: result.items.map(map) };
    return result || [];
  },

  // API 29: POST /queues/{id}/claim
  claim: async (queueId, options) => {
    const fallback = async () => {
      try {
        const { packingMockApi } = await import('./packingMockApi.js');
        return await packingMockApi.claimQueue(queueId, options?.scope?.userId);
      } catch (e) {
        const fn = fixtureFallback('queueClaim', { ids: { queueId }, ...options }); return fn ? fn() : undefined;
      }
    };

    try {
      return await callBackend(
        {
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.CLAIM_QUEUE(queueId),
        },
        { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
      );
    } catch (err) {
      if (options?.signal?.aborted || err.code === 'ERR_CANCELED') throw err;
      if (isFixtureMode && fallback) return fallback();
      throw err;
    }
  },

  // API 30: POST /queues/{id}/release
  release: async (queueId, options) => {
    const fallback = async () => {
      try {
        const { packingMockApi } = await import('./packingMockApi.js');
        return await packingMockApi.releaseQueue(queueId, options?.scope?.userId);
      } catch (e) {
        const fn = fixtureFallback('queueRelease', { ids: { queueId }, ...options }); return fn ? fn() : undefined;
      }
    };

    try {
      return await callBackend(
        {
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.RELEASE_QUEUE(queueId),
        },
        { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
      );
    } catch (err) {
      if (options?.signal?.aborted || err.code === 'ERR_CANCELED') throw err;
      if (isFixtureMode && fallback) return fallback();
      throw err;
    }
  },

  // API 31: POST /consignment-forms/{id}/approve
  approve: async (formId, options) => {
    const fallback = fixtureFallback('formApprove', { ids: { formId }, ...options });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.APPROVE_FORM(formId),
      },
      { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
    );
  },

  // API 32: POST /consignment-forms/{id}/reject
  reject: async (formId, reason, options) => {
    const fallback = fixtureFallback('formReject', { ids: { formId }, data: { reason }, ...options });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.REJECT_FORM(formId),
        data: { reason },
      },
      { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
    );
  },

  approveWithdrawal: async (withdrawalId, options) => {
    const fallback = fixtureFallback('withdrawalApprove', { ids: { id: withdrawalId }, ...options });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.APPROVE_WITHDRAWAL(withdrawalId),
      },
      { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
    );
  },

  rejectWithdrawal: async (withdrawalId, reason, options) => {
    const trimmed = String(reason || '').trim();
    if (!trimmed) {
      throw new Phase2Error('Vui lòng nhập lý do từ chối yêu cầu rút hàng.', 400);
    }

    const fallback = fixtureFallback('withdrawalReject', {
      ids: { id: withdrawalId },
      data: { reason: trimmed },
      ...options,
    });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.REJECT_WITHDRAWAL(withdrawalId),
        data: { reason: trimmed },
      },
      { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
    );
  },
};
