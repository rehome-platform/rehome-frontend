import { fixtureFallback } from './fixtureTransport.js';
import baseApi from '../../../services/baseApi.js';
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { isFixtureMode } from "../config/warehouseContract.js";
import { normalizeConsignmentForm } from "../models/warehouseModel.js";
import { callBackend } from './warehouseTransport.js';
import { queueService } from './queueApi.js';
import { enrichListRows } from './listDetailEnrichment.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCompletedInspectionItem(item) {
  if (!item) return false;
  const step = String(item.resumeStep || '').trim().toUpperCase();
  return step === 'COMPLETED' || Boolean(item.productSku || item.product?.sku || item.sku);
}

export const consignmentService = {
  // KD-01: Moderator form list is independent from queue membership.
  listForms: async (params, options) => {
    const fallback = async () => {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      return fixtureRequest('formList', { params, ...options });
    };

    // Backend chỉ nhận stage PENDING | APPROVED | INSPECTING | STOCKED_TODAY (bỏ trống = mọi form trừ nháp)
    const requested = params?.status || 'PENDING';
    const stage = requested === 'REJECTED' ? undefined : (requested === 'STOCKED' ? 'STOCKED_TODAY' : requested);
    const clientStatus = requested === 'REJECTED' ? 'REJECTED' : null;

    if (requested === 'REJECTED' && !isFixtureMode) {
      const seenIds = new Set();
      const collected = [];
      const maxPages = 5;
      let fetchPage = 0;
      let serverTotalPages = 1;
      while (fetchPage < Math.min(serverTotalPages, maxPages)) {
        const pageRes = await callBackend(
          {
            method: 'get',
            url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORMS,
            params: { page: fetchPage, size: 100 },
          },
          { fallback, signal: options?.signal }
        );
        const pageRows = Array.isArray(pageRes)
          ? pageRes
          : (pageRes?.content || pageRes?.items || []);
        let addedOnPage = 0;
        for (const rawRow of pageRows) {
          const normalized = normalizeConsignmentForm(rawRow);
          const rowKey = normalized?.id ?? normalized?.formId;
          if (rowKey != null) {
            const strKey = String(rowKey);
            if (seenIds.has(strKey)) continue;
            seenIds.add(strKey);
          }
          collected.push(normalized);
          addedOnPage += 1;
        }
        serverTotalPages = typeof pageRes?.totalPages === 'number' ? pageRes.totalPages : 1;
        if (pageRows.length === 0 || addedOnPage === 0 || fetchPage + 1 >= serverTotalPages) break;
        fetchPage += 1;
      }
      const rejectedAll = collected.filter((item) => item.status === 'REJECTED');
      const pageSize = params?.size || 20;
      const reqPage = Math.max(0, Number(params?.page) || 0);
      const sliced = rejectedAll.slice(reqPage * pageSize, (reqPage + 1) * pageSize);
      const items = await enrichFormBrands(sliced, options);
      return {
        content: items,
        items,
        page: reqPage,
        size: pageSize,
        totalElements: rejectedAll.length,
        totalPages: Math.max(1, Math.ceil(rejectedAll.length / pageSize)),
      };
    }

    const res = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORMS,
        params: { ...(stage ? { stage } : {}), page: params?.page || 0, size: params?.size || 20 },
      },
      { fallback, signal: options?.signal }
    );

    const keep = (item) => {
      if (clientStatus && item.status !== clientStatus) return false;
      if (requested === 'INSPECTING' && isCompletedInspectionItem(item)) return false;
      return true;
    };
    if (Array.isArray(res)) return enrichFormBrands(res.map(item => normalizeConsignmentForm(item)).filter(keep), options);
    if (res && (Array.isArray(res.content) || Array.isArray(res.items))) {
      const rawRows = (res.content || res.items).map(item => normalizeConsignmentForm(item));
      const keptRows = rawRows.filter(keep);
      const removedCount = rawRows.length - keptRows.length;
      const items = await enrichFormBrands(keptRows, options);
      const adjustedTotal =
        requested === 'REJECTED'
          ? items.length
          : typeof res.totalElements === 'number'
            ? Math.max(items.length, res.totalElements - removedCount)
            : items.length;
      return {
        ...res,
        content: items,
        items,
        totalElements: adjustedTotal,
      };
    }
    return res;
  },

  // Đếm nhanh số lượng form trên từng tab trạng thái
  getTabCounts: async (options) => {
    const specs = [
      { key: 'PENDING', stage: 'PENDING', size: 1 },
      { key: 'APPROVED', stage: 'APPROVED', size: 1 },
      { key: 'INSPECTING', stage: 'INSPECTING', size: 50 },
      { key: 'STOCKED', stage: 'STOCKED_TODAY', size: 1 },
      { key: 'REJECTED', stage: undefined, size: 100 },
    ];

    const entries = await Promise.all(
      specs.map(async ({ key, stage, size }) => {
        try {
          const fallback = async () => {
            const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
            return fixtureRequest('formList', { params: { status: key, page: 0, size }, ...options });
          };
          const res = await callBackend(
            {
              method: 'get',
              url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORMS,
              params: { ...(stage ? { stage } : {}), page: 0, size },
            },
            { fallback, signal: options?.signal }
          );
          const rows = Array.isArray(res) ? res : (res?.content || res?.items || []);
          if (key === 'REJECTED') {
            if (isFixtureMode) {
              return [key, rows.filter((item) => item?.status === 'REJECTED').length];
            }
            const seenIds = new Set();
            let rejectedCount = 0;
            const consumeRows = (list) => {
              let added = 0;
              for (const item of list) {
                const rowKey = item?.id ?? item?.formId;
                if (rowKey != null) {
                  const strKey = String(rowKey);
                  if (seenIds.has(strKey)) continue;
                  seenIds.add(strKey);
                }
                added += 1;
                if (item?.status === 'REJECTED') rejectedCount += 1;
              }
              return added;
            };
            consumeRows(rows);
            const totalPages = typeof res?.totalPages === 'number' ? res.totalPages : 1;
            const maxPages = Math.min(totalPages, 5);
            for (let p = 1; p < maxPages; p += 1) {
              const nextRes = await callBackend(
                {
                  method: 'get',
                  url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORMS,
                  params: { page: p, size },
                },
                { fallback, signal: options?.signal }
              );
              const nextRows = Array.isArray(nextRes) ? nextRes : (nextRes?.content || nextRes?.items || []);
              const added = consumeRows(nextRows);
              if (nextRows.length === 0 || added === 0) break;
            }
            return [key, rejectedCount];
          }
          if (key === 'INSPECTING') {
            const leakedCompleted = rows.filter((item) => isCompletedInspectionItem(item)).length;
            const rawTotal = typeof res?.totalElements === 'number' ? res.totalElements : rows.length;
            return [key, Math.max(0, rawTotal - leakedCompleted)];
          }
          const total = typeof res?.totalElements === 'number' ? res.totalElements : rows.length;
          return [key, total];
        } catch {
          return [key, null];
        }
      })
    );

    return Object.fromEntries(entries);
  },

  // API 31: POST /consignment-forms/{id}/approve
  approve: (formId, options) => queueService.approve(formId, options),

  // API 32: POST /consignment-forms/{id}/reject
  reject: (formId, reason, options) => queueService.reject(formId, reason, options),

  // Moderator detail includes the receipt, assignee and resumeStep.
  read: async (formId, options) => {
    const fallback = async () => {
      const { fixtureRequest } = await import('../fixtures/warehouseFixtures.js');
      const res = await fixtureRequest('formRead', { ids: { formId }, ...options });
      return normalizeConsignmentForm(res, options?.scope?.userId);
    };

    try {
      const res = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORM_DETAIL(formId),
        },
        { fallback, signal: options?.signal }
      );
      return normalizeConsignmentForm(res);
    } catch (err) {
      const rawId = String(formId || '').trim();
      const shouldResolveByCode =
        !isFixtureMode &&
        rawId &&
        !UUID_RE.test(rawId) &&
        (err?.status === 400 || err?.status === 404) &&
        !options?.signal?.aborted;
      if (!shouldResolveByCode) throw err;

      try {
        const listRes = await callBackend(
          {
            method: 'get',
            url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORMS,
            params: { page: 0, size: 100 },
          },
          { signal: options?.signal }
        );
        const rows = Array.isArray(listRes)
          ? listRes
          : (listRes?.content || listRes?.items || []);
        const targetLower = rawId.toLowerCase();
        const match = rows.find((item) => {
          const code = String(item?.formNo || '').trim().toLowerCase();
          return code && code === targetLower;
        });
        const resolvedId = match?.id || match?.formId;
        if (!resolvedId || resolvedId === rawId) throw err;

        const detailRes = await callBackend(
          {
            method: 'get',
            url: API_ENDPOINTS.MODERATOR.CONSIGNMENT_FORM_DETAIL(resolvedId),
          },
          { signal: options?.signal }
        );
        return normalizeConsignmentForm(detailRes);
      } catch {
        throw err;
      }
    }
  },

  // API 33: POST /consignment-forms/{id}/inspection/start
  start: async (formId, data, options) => {
    const fallback = fixtureFallback('inspectionStart', { ids: { formId }, data, ...options });

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.START_INSPECTION(formId),
      },
      { fallback, signal: options?.signal }
    );
  },

  // API 34: POST /consignment-forms/{id}/inspection/complete
  complete: async (formId, data, options) => {
    const fallback = fixtureFallback('inspectionComplete', { ids: { formId }, data, ...options });

    const payload = {
      result: data?.result || 'PASS',
      conditionNote: data?.conditionNote || data?.condition || 'Tốt',
      agreedPrice: Number(data?.agreedPrice || data?.price || 0),
      ...(data?.termLengthDays ? { termLengthDays: Number(data.termLengthDays) } : {}),
    };

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.COMPLETE_INSPECTION(formId),
        data: payload,
      },
      { fallback, signal: options?.signal }
    );
  },

  // API 35: POST /consignment-forms/{id}/return-onsite
  returnOnsite: async (formId, data, options) => {
    const fallback = fixtureFallback('returnOnsite', { ids: { formId }, data, ...options });

    const reason = data?.note?.trim()
      ? (data?.reason ? `${data.reason}: ${data.note.trim()}` : data.note.trim())
      : (data?.reason || 'Không đạt kiểm định tại quầy');

    const payload = {
      result: data?.result || 'FAIL',
      reason,
    };

    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RETURN_ONSITE(formId),
        data: payload,
      },
      { fallback, signal: options?.signal }
    );
  },

  // API 19: GET /consignment-receipts/{id}
  receipt: async (receiptId, options) => {
    const fallback = fixtureFallback('receiptRead', { ids: { receiptId }, ...options });

    const result = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.RECEIPT_DETAIL(receiptId),
      },
      { fallback, signal: options?.signal }
    );
    return result ? { ...result, productSku: result.productSku || result.sku || null } : result;
  },

  // API 19 (F-023): GET /consignment-receipts/{id}/pdf
  pdf: async (receiptId, options) => {
    const fallback = fixtureFallback('receiptPdf', { ids: { receiptId }, ...options });

    if (isFixtureMode) return fallback();

    const response = await baseApi.get(API_ENDPOINTS.MODERATOR.RECEIPT_PDF(receiptId), {
      responseType: 'blob',
      signal: options?.signal,
    });
    const blob = new Blob([response.data], { type: 'application/pdf' });
    return { pdfUrl: URL.createObjectURL(blob) };
  },

  // PUT /consignment-receipts/{id}
  updateReceipt: async (receiptId, payload, options) => {
    const result = await callBackend(
      {
        method: 'put',
        url: API_ENDPOINTS.MODERATOR.RECEIPT_UPDATE(receiptId),
        data: payload,
      },
      { signal: options?.signal }
    );
    return result ? { ...result, productSku: result.productSku || result.sku || null } : result;
  },

  // POST /consignment-receipts/{id}/void
  voidReceipt: async (receiptId, reason, options) => {
    const result = await callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.RECEIPT_VOID(receiptId),
        data: { reason },
      },
      { signal: options?.signal }
    );
    return result ? { ...result, productSku: result.productSku || result.sku || null } : result;
  },
};

function enrichFormBrands(items, options) {
  return enrichListRows(
    items,
    item => !item.brandName || !String(item.brandName).trim(),
    async item => {
      const detail = await consignmentService.read(item.formId, options);
      return detail?.brandName ? { ...item, brand: detail.brandName, brandName: detail.brandName } : item;
    },
    options,
  );
}
