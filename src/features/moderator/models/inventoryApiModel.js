import { Phase2Error } from './warehouseTransportModel.js';

const UI_ONLY_STATUSES = new Set(['WAITING_END_OF_TERM', 'TERM_EXPIRED', 'PENDING_TAKE_BACK', 'PLATFORM_FINAL', 'DEGRADED']);

function supportedStatus(params) {
  return params?.status && !UI_ONLY_STATUSES.has(params.status) ? params.status : undefined;
}

export function inventoryQuery(params) {
  const status = supportedStatus(params);
  return {
    ...(status ? { status } : {}),
    page: params?.page ?? 0,
    size: params?.size ?? 20,
  };
}

function inventoryItem(item) {
  const sku = item.id || item.sku;
  const { shelfLocation: _sl, shelf: _s, ...rest } = item;
  return {
    ...rest, sku, id: sku,
    allowedActions: inventoryActions(item),
    name: item.name || '',
    status: item.status || 'ON_SALE',
  };
}

export function normalizeInventorySearch(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function filterInventory(items, params) {
  if (!params?.sku || !String(params.sku).trim()) return items;
  const rawTerm = String(params.sku).trim().toLowerCase();
  const normTerm = normalizeInventorySearch(rawTerm);
  return items.filter((item) => {
    const skuText = String(item.sku || item.id || '').toLowerCase();
    const nameText = String(item.name || '').toLowerCase();
    if (skuText.includes(rawTerm) || nameText.includes(rawTerm)) return true;
    return (
      normalizeInventorySearch(skuText).includes(normTerm) ||
      normalizeInventorySearch(nameText).includes(normTerm)
    );
  });
}

export function inventoryResult(result, params) {
  const raw = result?.content || result?.items || (Array.isArray(result) ? result : []);
  const hasSearch = Boolean(params?.sku && String(params.sku).trim());
  const items = filterInventory(raw.map(inventoryItem), params);
  const size = params?.size ?? 20;
  return {
    ...result,
    items,
    content: items,
    totalElements: hasSearch ? items.length : (result?.totalElements ?? items.length),
    totalPages: hasSearch ? Math.ceil(items.length / size) : (result?.totalPages ?? Math.ceil(items.length / size)),
  };
}

function inventoryActions(res) {
  const actions = (Array.isArray(res?.allowedActions) ? res.allowedActions : [])
    .filter(action => !['RE_CONSIGN', 'TRANSFER', 'HANDOVER', 'CHANGE_SHELF'].includes(action));
  if (['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(res?.status) && res?.pricingEligible) {
    if (!actions.includes('RE_CONSIGN')) actions.push('RE_CONSIGN');
  }
  if (res?.status === 'UNCLAIMED' && !actions.includes('TRANSFER')) actions.push('TRANSFER');
  if (res?.status === 'WITHDRAWN' && (res?.pendingTakeBack === true || (res?.decision === 'TAKE_BACK' && !res?.takenBackAt))) {
    actions.push('HANDOVER');
  }
  return actions;
}

export function inventoryDetail(res, sku) {
  if (!res) throw new Phase2Error(`Không tìm thấy sản phẩm Mã hàng hóa ${sku}`, 404);
  const { shelfLocation: _sl, shelf: _s, ...rest } = res;
  const resolvedFullName = res.memberFullName || res.member?.fullName || res.memberName || null;
  const resolvedMemberCode = res.memberCode || res.member?.memberCode || null;
  return {
    ...rest,
    sku: res.id || res.sku || sku,
    name: res.name || sku,
    status: res.status || 'ON_SALE',
    memberFullName: resolvedFullName,
    memberName: res.memberName || resolvedFullName,
    memberCode: resolvedMemberCode,
    allowedActions: inventoryActions(res),
  };
}

function optionalText(value) {
  return value ? String(value).trim() : null;
}

function requireReceipt(data) {
  const receiptId = data?.receiptId || data?.id;
  if (!receiptId) throw new Phase2Error('receiptId là bắt buộc.', 400);
  return receiptId;
}

export function productPayload(data) {
  const receiptId = requireReceipt(data);
  return {
    receiptId,
    name: String(data?.name || '').trim(),
    size: optionalText(data?.size),
    photoUrls: Array.isArray(data?.photoUrls) ? data.photoUrls : [],
      ...(data?.categoryId ? { categoryId: data.categoryId } : {}),
      ...(data?.brandId ? { brandId: data.brandId } : {}),
      ...(data?.color ? { color: optionalText(data.color) } : {}),
      ...(data?.description ? { description: optionalText(data.description) } : {}),
  };
}

export function createdProduct(res, payload) {
  const sku = res?.id || res?.sku;
  return { ...res, sku, id: sku, name: res?.name || payload.name, status: res?.status || 'ON_SALE' };
}

export function uploadedPhoto(res) {
  const url = res?.url || res?.fileUrl || (typeof res === 'string' ? res : '');
  return typeof res === 'object' && res !== null ? { ...res, url } : { url };
}
