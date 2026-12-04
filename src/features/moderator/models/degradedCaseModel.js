export const DEGRADED_DECISION_POLICY = 'Hạn chọn 30 ngày. Nhắc mỗi 7 ngày trong thời hạn chọn phương án. Quá hạn không chọn, hệ thống tự động đền 100% vào ví người ký gửi và món thuộc ReHome.';

export const DEGRADED_OVERDUE_LABEL = 'Quá hạn — đã đền 100%, món thuộc ReHome';

export function isOverdueAutoCompensated(item) {
  if (!item) return false;
  const decision = String(item.decision || '').trim().toUpperCase();
  if (
    decision === 'UNCLAIMED' ||
    decision === 'AUTO_FULL_COMPENSATION' ||
    decision === 'EXPIRED_AUTO_COMPENSATED'
  ) {
    return true;
  }
  if (item.autoDecided === true && (decision === 'FULL_COMPENSATION' || !decision)) {
    return true;
  }
  return false;
}

export function normalizeDegradedSource(item) {
  const raw = typeof item === 'string' ? item : item?.source;
  const norm = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!norm) {
    if (item && typeof item === 'object' && (item.returnRequestId || item.returnId)) {
      return 'RETURN';
    }
    return null;
  }
  if (norm.includes('RETURN')) return 'RETURN';
  if (
    norm.includes('STORAGE') ||
    norm.includes('WAREHOUSE') ||
    norm === 'ON_SALE' ||
    norm === 'INVENTORY'
  ) {
    return 'STORAGE';
  }
  return null;
}

export function degradedSourceLabel(item) {
  const kind = normalizeDegradedSource(item);
  if (kind === 'RETURN') return 'Hỏng khi trả về';
  if (kind === 'STORAGE') return 'Hỏng khi bảo quản';
  return null;
}

export function degradedCaseLabel(item) {
  if (isOverdueAutoCompensated(item)) {
    return DEGRADED_OVERDUE_LABEL;
  }
  switch (item?.decision) {
    case 'FULL_COMPENSATION': return 'Đã chọn nhận đền đủ';
    case 'PARTIAL_WITH_ITEM_BACK': return 'Đã chọn đền một phần + nhận lại';
    default: return item?.status === 'DECIDED' ? 'Chưa có kết quả quyết định' : 'Chờ Member chọn';
  }
}

export function partialCompensation(item) {
  if (item?.compensationAmount != null && item?.degradedCompensationRate != null) {
    return Number(item.compensationAmount) * Number(item.degradedCompensationRate);
  }
  return item?.halfCompensationAmount ?? null;
}

// A return resolution opens its case in the same transaction. Allow timestamp precision
// differences of at most one second; never reuse an older case for the same product.
export function latestDegradedCase(cases, productId, notBefore) {
  if (!productId) return null;
  const cutoff = notBefore ? Date.parse(notBefore) - 1000 : -Infinity;
  if (Number.isNaN(cutoff)) return null;
  return (cases || [])
    .filter(item => item.productId === productId &&
      (!notBefore || Date.parse(item.receivedAt || item.createdAt) >= cutoff))
    .sort((a, b) => (Date.parse(b.receivedAt || b.createdAt) || 0) - (Date.parse(a.receivedAt || a.createdAt) || 0))[0] || null;
}

export function degradedInventoryItem(item) {
  const overdueAuto = isOverdueAutoCompensated(item);
  return {
    ...item,
    id: item.id,
    caseId: item.id,
    sku: item.productId,
    name: item.productName || 'Sản phẩm ký gửi',
    source: item.source || null,
    sourceLabel: degradedSourceLabel(item),
    degradedDate: item.receivedAt,
    degradedReason: item.moderatorNote || item.reason || 'Chưa có mô tả hư hỏng',
    decisionStatus: overdueAuto ? 'AUTO_FULL_COMPENSATION' : (item.decision || 'PENDING_DECISION'),
    decisionStatusLabel: degradedCaseLabel(item),
  };
}
