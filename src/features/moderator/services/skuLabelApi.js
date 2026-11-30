import baseApi from '../../../services/baseApi.js';
import { API_ENDPOINTS } from '../../../configs/api.config.js';
import { normalizeError, Phase2Error } from '../models/warehouseModel.js';
import { callBackend } from './warehouseTransport.js';

const PENDING_PAGE_SIZE = 100;
const MAX_PENDING_PAGES = 10;
export const MAX_LABEL_BATCH_SIZE = 100;

function pageItems(result) {
  if (Array.isArray(result)) return result;
  return result?.content || result?.items || [];
}

function normalizeLabelItem(item) {
  const sku = item?.id || item?.sku || item?.productSku || '';
  return {
    sku,
    id: sku,
    name: item?.name || item?.productName || '',
    status: item?.status || 'ON_SALE',
    stockedAt: item?.stockInDate || item?.stockedAt || item?.createdAt || null,
    stockInDate: item?.stockInDate || null,
    labelPrintedAt: item?.labelPrintedAt || null,
    categoryName: item?.categoryName || item?.category?.name || null,
    brandName: item?.brandName || item?.brand?.name || null,
    size: item?.size || null,
    conditionNote: item?.conditionNote || item?.condition || null,
    warehouseName: item?.warehouseName || item?.warehouse?.name || null,
  };
}

/**
 * B13 / W12 + W26:
 * - GET /products/sku-labels/pending?page=0&size=100: toàn bộ tem chưa xác nhận in của kho (gồm hàng qua ngày)
 * - POST /products/sku-labels: body { productIds } -> 1 file PDF A4 (3 cột, tối đa 15 tem/trang)
 * - POST /products/sku-labels/printed: body { productIds } -> lưu labelPrintedAt bền vững trên BE
 */
async function listQueue(options = {}) {
  const { signal, sku: focusedSku } = options;
  const collected = [];
  const seen = new Set();

  let page = 0;
  let totalPages = 1;
  while (page < Math.min(totalPages, MAX_PENDING_PAGES)) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const result = await callBackend(
      {
        method: 'get',
        url: API_ENDPOINTS.MODERATOR.SKU_LABELS_PENDING,
        params: { page, size: PENDING_PAGE_SIZE },
      },
      { signal },
    );
    const rows = pageItems(result);
    for (const row of rows) {
      const mapped = normalizeLabelItem(row);
      if (mapped.sku && !mapped.labelPrintedAt && !seen.has(mapped.sku)) {
        seen.add(mapped.sku);
        collected.push(mapped);
      }
    }
    totalPages = Number(result?.totalPages) || 1;
    if (rows.length === 0 || page + 1 >= totalPages) break;
    page += 1;
  }

  // Nếu mở từ bước nhập kho (?sku=...) mà chưa nằm trong trang đầu pending, tra cứu SKU để hiển thị nếu chưa in
  if (focusedSku && !seen.has(focusedSku)) {
    try {
      const product = await callBackend(
        {
          method: 'get',
          url: API_ENDPOINTS.MODERATOR.PRODUCT_BY_SKU(focusedSku),
        },
        { signal },
      );
      if (product && !product.labelPrintedAt) {
        collected.unshift(normalizeLabelItem({ ...product, id: product.id || focusedSku }));
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  return collected;
}

async function generateA4Pdf(skus, signal) {
  const productIds = Array.isArray(skus)
    ? [...new Set(skus.map((s) => String(s || '').trim()).filter(Boolean))]
    : [];
  if (productIds.length === 0) {
    throw new Phase2Error('Vui lòng chọn ít nhất 1 sản phẩm để tải PDF tem.', 400);
  }
  if (productIds.length > MAX_LABEL_BATCH_SIZE) {
    throw new Phase2Error(`Mỗi lô in tối đa ${MAX_LABEL_BATCH_SIZE} tem.`, 400);
  }

  try {
    const response = await baseApi.post(
      API_ENDPOINTS.MODERATOR.SKU_LABELS_BATCH,
      { productIds },
      { responseType: 'blob', signal },
    );
    const blob = response.data;
    if (!blob?.size || (blob.type && !blob.type.includes('pdf'))) {
      throw new Phase2Error('Máy chủ không trả về file PDF A4 hợp lệ.', 502);
    }
    return blob.type ? blob : new Blob([blob], { type: 'application/pdf' });
  } catch (error) {
    if (signal?.aborted || error?.code === 'ERR_CANCELED') throw error;
    throw normalizeError(error);
  }
}

export const skuLabelService = {
  list: listQueue,
  pdf: async (skus, options = {}) => generateA4Pdf(skus, options.signal),
  markPrinted: async (skus, options = {}) => {
    const productIds = Array.isArray(skus)
      ? [...new Set(skus.map((s) => String(s || '').trim()).filter(Boolean))]
      : [];
    if (productIds.length === 0) {
      throw new Phase2Error('Vui lòng chọn ít nhất 1 sản phẩm để xác nhận đã in.', 400);
    }
    if (productIds.length > MAX_LABEL_BATCH_SIZE) {
      throw new Phase2Error(`Mỗi lô xác nhận tối đa ${MAX_LABEL_BATCH_SIZE} tem.`, 400);
    }
    return callBackend(
      {
        method: 'post',
        url: API_ENDPOINTS.MODERATOR.SKU_LABELS_PRINTED,
        data: { productIds },
      },
      { signal: options.signal },
    );
  },
};

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadLabelPdf(file, fileName = 'sku-labels-A4.pdf') {
  if (Array.isArray(file)) {
    file.forEach(({ sku, blob }) => saveBlob(blob, `rehome-tem-${sku}.pdf`));
    return;
  }
  saveBlob(file, fileName);
}
