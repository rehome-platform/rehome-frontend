import { fixtureFallback } from './fixtureTransport.js';

import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from "../config/warehouseContract.js";
import { Phase2Error, isCounterFormStocked } from "../models/warehouseModel.js";
import { callBackend } from './warehouseTransport.js';
import { enrichListRows } from './listDetailEnrichment.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractFirstPhotoUrl(item) {
  if (!item) return null;
  const direct =
    item.thumbnailUrl ||
    item.productPhotoUrl ||
    item.photoUrl ||
    item.coverPhoto ||
    item.imageUrl ||
    item.product?.thumbnailUrl ||
    item.product?.photoUrl ||
    null;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const lists = [item.photos, item.photoUrls, item.product?.photos, item.product?.photoUrls];
  for (const list of lists) {
    if (!Array.isArray(list) || list.length === 0) continue;
    const first = list[0];
    const url = typeof first === 'string' ? first : first?.url || first?.imageUrl;
    if (typeof url === 'string' && url.trim()) return url.trim();
  }
  return null;
}

export function normalizeMemberCodeForCompare(code) {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

export function memberCodeLookupVariants(rawCode) {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) return [];
  const candidates = [];
  const add = (value) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };
  add(trimmed);
  const upper = trimmed.toUpperCase();
  add(upper);
  const compactMatch = upper.match(/^([A-Z]{2,4})[\s-]*(\d+)$/);
  if (compactMatch) {
    const [, prefix, digits] = compactMatch;
    add(`${prefix}${digits}`);
    add(`${prefix}-${digits}`);
  }
  return candidates;
}

async function enrichCounterPendingForms(forms, options) {
  if (!Array.isArray(forms) || forms.length === 0) return forms;
  return enrichListRows(
    forms,
    (item) => {
      const formId = item?.id || item?.formId;
      if (!formId || !UUID_RE.test(String(formId))) return false;
      const missingStatus =
        !item.displayStatus &&
        !item.productStatus &&
        !item.product?.status &&
        !item.productSku &&
  !item.resumeStep;
  const missingCounterCardMeta =
    !isCounterFormStocked(item) &&
    (!item.formNo || !extractFirstPhotoUrl(item));
  return Boolean(missingStatus || missingCounterCardMeta);
},
async (item) => {
  const formId = item.id || item.formId;
  const detail = await callBackend(
    {
      method: 'get',
      url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORM_DETAIL(formId),
    },
    { signal: options?.signal }
  );
  if (!detail) return item;
  const productStatus = detail.product?.status || detail.productStatus || null;
  const productSku = detail.productSku || detail.product?.sku || null;
  const receiptId = detail.receiptId || detail.receipt?.id || null;
  const confirmedAt = detail.confirmedAt || detail.receipt?.confirmedAt || null;
  const resumeStep = detail.resumeStep || null;
  const detailPhotos =
    Array.isArray(detail.photoUrls) && detail.photoUrls.length > 0
      ? detail.photoUrls
      : Array.isArray(detail.photos) && detail.photos.length > 0
        ? detail.photos
        : null;
  const detailThumb = extractFirstPhotoUrl(detail);
  return {
    ...item,
    formNo: detail.formNo || item.formNo,
    formStatus: detail.status || item.formStatus || item.status,
    productStatus: item.productStatus || productStatus,
    productSku: item.productSku || productSku,
    product: item.product || detail.product || null,
    receiptId: item.receiptId || receiptId,
    confirmedAt: item.confirmedAt || confirmedAt,
    receiptConfirmed: Boolean(item.receiptConfirmed || confirmedAt || detail.receiptConfirmed),
    resumeStep: item.resumeStep || resumeStep,
    thumbnailUrl: item.thumbnailUrl || detailThumb || null,
    photoUrl: item.photoUrl || detailThumb || null,
    ...(detailPhotos && !(Array.isArray(item.photos) && item.photos.length > 0) ? { photos: detailPhotos } : {}),
    ...(Array.isArray(detail.photoUrls) && detail.photoUrls.length > 0 && !(Array.isArray(item.photoUrls) && item.photoUrls.length > 0)
      ? { photoUrls: detail.photoUrls }
      : {}),
    bringInDeadline: item.bringInDeadline || detail.bringInDeadline || null,
  };
},
  options
  );
}

async function enrichCounterHandoverPhotos(items, options) {
  if (!Array.isArray(items) || items.length === 0) return items;
  return enrichListRows(
    items,
    (item) => {
      const sku = item?.sku || item?.productSku || item?.productId;
      return Boolean(sku && !extractFirstPhotoUrl(item));
    },
    async (item) => {
      const sku = item.sku || item.productSku || item.productId;
      const detail = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.PRODUCT_BY_SKU(sku),
        },
        { signal: options?.signal }
      );
      if (!detail) return item;
      const detailThumb = extractFirstPhotoUrl(detail);
      const detailPhotos =
        Array.isArray(detail.photos) && detail.photos.length > 0
          ? detail.photos
          : Array.isArray(detail.photoUrls) && detail.photoUrls.length > 0
            ? detail.photoUrls
            : null;
      if (!detailThumb && !detailPhotos) return item;
      return {
        ...item,
        thumbnailUrl: item.thumbnailUrl || detailThumb || null,
        photoUrl: item.photoUrl || detailThumb || null,
        ...(detailPhotos && !(Array.isArray(item.photos) && item.photos.length > 0) ? { photos: detailPhotos } : {}),
      };
    },
    options
  );
}

export const counterService = {
  // API 25: POST /counter/lookup
  lookup: async (params, options) => {
    const fallback = async () => {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      const res = await fixtureRequest('memberLookup', { params, ...options });
      return (Array.isArray(res) ? res : [res]).map((item) => ({ ...item, isMock: true }));
    };

    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) return fallback();

    let result = null;
    if (params?.memberCode) {
      const variants = memberCodeLookupVariants(params.memberCode);
      let lastError = null;
      for (let i = 0; i < variants.length; i += 1) {
        try {
          result = await callBackend(
            {
              method: 'post',
              url: API_ENDPOINTS.MODERATOR.COUNTER_LOOKUP,
              data: { ...params, memberCode: variants[i] },
            },
            { signal: options?.signal }
          );
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          const isNotFound = err?.status === 404 || err?.code === 'MEMBER_NOT_FOUND';
          if (!isNotFound || i === variants.length - 1) {
            throw err;
          }
        }
      }
      if (lastError) throw lastError;
    } else {
      result = await callBackend(
        {
          method: 'post',
          url: API_ENDPOINTS.MODERATOR.COUNTER_LOOKUP,
          data: params,
        },
        { signal: options?.signal }
      );
    }
    if (!result) throw new Phase2Error('Không tìm thấy thành viên', 404);
    const list = Array.isArray(result) ? result : [result];
    return list.map((item) => ({
      memberId: item.accountId || item.memberId || item.id,
      memberCode: item.memberCode || '',
      fullName: item.fullName || item.name || '',
      name: item.fullName || item.name || '',
      avatarUrl: item.avatarUrl || '',
      phone: item.phone || params?.phone || '',
      email: item.email || '',
      joinedAt: item.joinedAt || null,
      lastWarehouseVisit: item.lastWarehouseVisit || null,
      violationSummary: item.violationSummary || null,
      activeConsignments: item.activeConsignments || [],
      isMock: false,
    }));
  },

  // API 26: POST /counter/members/{accountId}/confirm-identity (Đã triển khai ở CounterController.java:24)
  confirm: async (memberId, options) => {
    if (isFixtureMode) {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('identityConfirm', { data: { memberId }, ...options });
    }

    await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.COUNTER_CONFIRM_IDENTITY(memberId),
      },
      { signal: options?.signal }
    );
    const confirmedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    return {
      memberId,
      accountId: memberId,
      identityToken: `proof-${memberId}-${Date.now()}`,
      confirmedAt,
      expiresAt,
    };
  },

  // API 27: GET /counter/members/{accountId}/tasks
  tasks: async (memberId, options) => {
    const fallback = async () => {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      const res = await fixtureRequest('memberTasks', { ids: { memberId }, ...options });
      return { ...res, isMock: true };
    };

    if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (isFixtureMode) return fallback();
    const res = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.COUNTER_TASKS(memberId),
      },
      { signal: options?.signal }
    );
    if (Array.isArray(res)) {
      return enrichCounterPendingForms(res, options);
    }
    const [
      pendingForms,
      pendingWithdrawals,
      pendingEndOfTerm,
      pendingDegradedItems,
      pendingInvalidReturns,
    ] = await Promise.all([
      Array.isArray(res?.pendingForms) ? enrichCounterPendingForms(res.pendingForms, options) : res?.pendingForms,
      Array.isArray(res?.pendingWithdrawals) ? enrichCounterHandoverPhotos(res.pendingWithdrawals, options) : res?.pendingWithdrawals,
      Array.isArray(res?.pendingEndOfTerm) ? enrichCounterHandoverPhotos(res.pendingEndOfTerm, options) : res?.pendingEndOfTerm,
      Array.isArray(res?.pendingDegradedItems) ? enrichCounterHandoverPhotos(res.pendingDegradedItems, options) : res?.pendingDegradedItems,
      Array.isArray(res?.pendingInvalidReturns) ? enrichCounterHandoverPhotos(res.pendingInvalidReturns, options) : res?.pendingInvalidReturns,
    ]);
    return {
      ...res,
      ...(pendingForms !== undefined ? { pendingForms } : {}),
      ...(pendingWithdrawals !== undefined ? { pendingWithdrawals } : {}),
      ...(pendingEndOfTerm !== undefined ? { pendingEndOfTerm } : {}),
      ...(pendingDegradedItems !== undefined ? { pendingDegradedItems } : {}),
      ...(pendingInvalidReturns !== undefined ? { pendingInvalidReturns } : {}),
      isMock: false,
    };
  },

  // API 72: POST /counter/handover (Context: ITEM_WITHDRAWAL / END_OF_TERM_TAKE_BACK)
  handover: async ({ accountId, refId, context }, options) => {
    const fallback = fixtureFallback('endTermHandover', { data: { accountId, refId, context }, ...options });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.COUNTER_HANDOVER,
        data: { accountId, refId, context },
      },
      { fallback: isFixtureMode ? fallback : undefined, signal: options?.signal }
    );
  },
};
