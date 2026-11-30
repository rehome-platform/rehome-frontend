import { fixtureFallback } from './fixtureTransport.js';

import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from "../config/warehouseContract.js";
import { Phase2Error } from "../models/warehouseModel.js";
import { formatReConsignError } from "../models/reConsignModel.js";
import { callBackend } from './warehouseTransport.js';
import { inventoryService } from './inventoryApi.js';
import { getUser } from '../../../services/baseApi.js';
import { pendingPricing, pricingForProduct } from './endTermPricingApi.js';

function resolveScope(options) {
  if (options?.scope?.userId && options?.scope?.warehouseId) {
    return options.scope;
  }
  const u = getUser() || {};
  return {
    userId: options?.scope?.userId || u.accountId || u.id || 'mod-qa',
    warehouseId: options?.scope?.warehouseId || u.warehouseId || 'warehouse-a',
    ...options?.scope,
  };
}

export const endTermService = {
  pendingPricing,

  list: async (params, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermList', { ...options, scope: resolveScope(options), params });
    }
    return inventoryService.list({ ...params, status: 'WAITING_END_OF_TERM' }, options);
  },

  read: async (sku, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermRead', { ...options, scope: resolveScope(options), ids: { sku } });
    }
    const item = await inventoryService.read(sku, options);
    const request = item.status === 'WAREHOUSE'
      ? pricingForProduct(await pendingPricing(options), item.id || sku) : null;
    const isUnclaimed = item?.status === 'UNCLAIMED';
    return {
      ...item,
      ...(request ? { decisionId: request.decisionId, pricingEligible: true } : {}),
      allowedActions: item?.allowedActions?.length
        ? (request ? [...item.allowedActions, 'RE_CONSIGN'] : item.allowedActions)
        : (request ? ['RE_CONSIGN'] : isUnclaimed ? ['TRANSFER'] : []),
    };
  },

  handover: async (sku, data, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermHandover', {
        ...options,
        scope: resolveScope(options),
        ids: { sku },
        data: { ...data, context: 'END_OF_TERM_TAKE_BACK' },
      });
    }
    // accountId and refId come from a counter task, not from the product SKU.
    if (!data?.accountId || !data?.refId) {
      throw new Phase2Error('Thiếu tài khoản hoặc mã yêu cầu bàn giao tại quầy.', 422);
    }
    return callBackend({
      method: 'post',
      url: API_ENDPOINTS.MODERATOR.COUNTER_HANDOVER,
      data: { accountId: data.accountId, refId: data.refId, context: 'END_OF_TERM_TAKE_BACK' },
    }, { signal: options?.signal });
  },

  reconsign: async (sku, data, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermReconsign', { ...options, scope: resolveScope(options), ids: { sku }, data });
    }
    throw new Phase2Error('Backend chưa hỗ trợ Moderator chốt ký gửi lại.', 501, 'OPERATION_UNSUPPORTED');
  },

  // KD-11: Moderator đề xuất giá và điều khoản ký gửi lại
  proposeReConsignPrice: async (decisionIdOrSku, data, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!decisionIdOrSku) throw new Phase2Error('Thiếu mã quyết định ký gửi lại. Vui lòng tải lại.', 422);
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermReconsignTerms', {
        ...options,
        scope: resolveScope(options),
        ids: { sku: decisionIdOrSku, decisionId: decisionIdOrSku },
        data,
      });
    }
    try {
      return await callBackend({
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RECONSIGN_TERMS(decisionIdOrSku),
        data: {
          agreedPrice: data.agreedPrice,
          floorPrice: data.floorPrice,
          conditionNote: data.conditionNote,
          moderatorNote: data.moderatorNote,
          termLengthDays: data.termLengthDays || 30,
        },
      }, { signal: options?.signal });
    } catch (err) {
      if (err?.code === 'INVALID_FLOOR_PRICE') {
        throw new Phase2Error(formatReConsignError(err), err.status || 400, err.code, err.fields);
      }
      throw err;
    }
  },

  // Moderator phản hồi đề xuất giá khác từ Member (ACCEPT / REPROPOSE / KEEP)
  respondToCounterOffer: async (decisionId, data = {}, options = {}) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!decisionId) throw new Phase2Error('Thiếu mã quyết định ký gửi lại. Vui lòng tải lại.', 422);
    const action = String(data?.action || '').trim().toUpperCase();
    if (!['ACCEPT', 'REPROPOSE', 'KEEP'].includes(action)) {
      throw new Phase2Error('Hành động phản hồi không hợp lệ (chỉ hỗ trợ ACCEPT, REPROPOSE, KEEP).', 422);
    }
    const trimmedNote = String(data?.note ?? data?.moderatorNote ?? '').trim();
    if (action === 'KEEP' && !trimmedNote) {
      throw new Phase2Error('Vui lòng nhập lý do gửi Member khi giữ nguyên giá.', 422);
    }
    if (isFixtureMode) {
      return {
        decisionId,
        action,
        reConsignStatus: 'PROPOSED',
        agreedPrice: data.agreedPrice ?? null,
        floorPrice: data.floorPrice ?? null,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      };
    }

    const payload = {
      action,
      ...(data.agreedPrice != null && data.agreedPrice !== '' ? { agreedPrice: Number(data.agreedPrice) } : {}),
      ...(data.floorPrice != null && data.floorPrice !== '' ? { floorPrice: Number(data.floorPrice) } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };

    try {
      return await callBackend({
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RECONSIGN_COUNTER_RESPONSE(decisionId),
        data: payload,
      }, { signal: options?.signal });
    } catch (err) {
      if (['RE_CONSIGN_NOT_COUNTERED', 'INVALID_FLOOR_PRICE'].includes(err?.code)) {
        throw new Phase2Error(formatReConsignError(err), err.status || (err.code === 'INVALID_FLOOR_PRICE' ? 400 : 409), err.code, err.fields);
      }
      throw err;
    }
  },

  // KG-12: Member xác nhận giá mới / biên nhận mới
  confirmReConsignReceipt: async (receiptId, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('endTermConfirmReceipt', { ...options, scope: resolveScope(options), ids: { receiptId } });
    }
    return callBackend({
      method: 'post',
      url: API_ENDPOINTS.MODERATOR.CONFIRM_RECEIPT(receiptId),
    }, { signal: options?.signal });
  },

  // API 36 (B7 / W32): POST /products/{id}/unclaimed/confirm-transfer
  transfer: async (sku, organizationInput, options) => {
    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const organizationId =
      typeof organizationInput === 'string'
        ? organizationInput.trim()
        : String(organizationInput?.organizationId || organizationInput?.accountId || organizationInput?.id || '').trim();
    if (!organizationId) {
      throw new Phase2Error('Vui lòng chọn tổ chức từ thiện đã xác minh để chuyển giao.', 422);
    }
    const fallback = fixtureFallback('unclaimedTransfer', {
      ids: { sku },
      data: { organizationId },
      scope: resolveScope(options),
      ...options,
    });

    try {
      return await callBackend(
        {
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.CONFIRM_UNCLAIMED_TRANSFER(sku),
          data: { organizationId },
        },
        { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
      );
    } catch (err) {
      if (err?.code === 'ORGANIZATION_NOT_VERIFIED') {
        throw new Phase2Error(
          'Tổ chức nhận hàng chưa được xác minh hoặc đang bị khóa. Vui lòng chọn tổ chức đã xác minh đang hoạt động.',
          409,
          err.code,
        );
      }
      throw err;
    }
  },
};
