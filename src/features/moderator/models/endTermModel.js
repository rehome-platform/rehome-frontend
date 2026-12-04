export function validatePartnerName(partnerName) {
  if (typeof partnerName !== 'string') {
    return { valid: false, message: 'Tên tổ chức từ thiện phải là chuỗi ký tự.' };
  }
  const trimmed = partnerName.trim();
  if (!trimmed) {
    return { valid: false, message: 'Vui lòng nhập tên tổ chức từ thiện tiếp nhận.' };
  }
  if (trimmed.length > 255) {
    return { valid: false, message: 'Tên tổ chức không được vượt quá 255 ký tự.' };
  }
  return { valid: true, value: trimmed };
}

export function validateCharityOrganization(organization) {
  const id =
    typeof organization === 'string'
      ? organization.trim()
      : String(organization?.id || organization?.accountId || organization?.organizationId || '').trim();
  if (!id) {
    return { valid: false, message: 'Vui lòng chọn tổ chức từ thiện đã xác minh tiếp nhận.' };
  }
  return { valid: true, value: id };
}

export function canTransferUnclaimed(product) {
  if (!product) return false;
  const statusMatch = product.status === 'UNCLAIMED';
  const actionAllowed = !product.allowedActions || product.allowedActions.includes('TRANSFER');
  return Boolean(statusMatch && actionAllowed);
}

export const UNCLAIMED_REASON = {
  END_OF_TERM: 'END_OF_TERM',
  DEGRADED_NO_DECISION: 'DEGRADED_NO_DECISION',
  INVALID_RETURN_NOT_COLLECTED: 'INVALID_RETURN_NOT_COLLECTED',
};

const UNCLAIMED_REASON_SET = new Set(Object.values(UNCLAIMED_REASON));

export function normalizeUnclaimedReason(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return UNCLAIMED_REASON_SET.has(normalized) ? normalized : null;
}

export function normalizeUnclaimedOrderNo(value) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
}

export function isInvalidReturnUnclaimed(item) {
  if (!item) return false;
  return normalizeUnclaimedReason(item.unclaimedReason) === UNCLAIMED_REASON.INVALID_RETURN_NOT_COLLECTED;
}

export function formatUnclaimedSourceLabel(item) {
  if (!item || item.status !== 'UNCLAIMED') return null;
  const reason = normalizeUnclaimedReason(item.unclaimedReason);
  if (!reason) return null;
  if (reason === UNCLAIMED_REASON.END_OF_TERM) {
    return 'Hết kỳ ký gửi, người ký gửi không nhận lại';
  }
  if (reason === UNCLAIMED_REASON.DEGRADED_NO_DECISION) {
    return 'Hàng xuống cấp, người ký gửi không chọn phương án';
  }
  if (reason === UNCLAIMED_REASON.INVALID_RETURN_NOT_COLLECTED) {
    const orderNo = normalizeUnclaimedOrderNo(item.unclaimedOrderNo);
    return orderNo
      ? `Hàng trả không hợp lệ, người mua không nhận lại · Đơn ${orderNo}`
      : 'Hàng trả không hợp lệ, người mua không nhận lại';
  }
  return null;
}

export function normalizeUnclaimedItem(item) {
  if (!item) return null;
  const sku = item.id || item.sku || '';
  const status = item.status || 'UNCLAIMED';
  const { shelfLocation: _sl, shelf: _s, ...rest } = item;
  const unclaimedReason = normalizeUnclaimedReason(item.unclaimedReason);
  const unclaimedOrderNo = normalizeUnclaimedOrderNo(item.unclaimedOrderNo);
  return {
    ...rest,
    id: sku,
    sku,
    name: item.name || 'Sản phẩm chưa đặt tên',
    status,
    decision: item.decision || (status === 'UNCLAIMED' ? 'UNCLAIMED' : null),
    deadline: item.deadline || null,
    unclaimedReason,
    unclaimedOrderNo,
    allowedActions: item.allowedActions || (status === 'UNCLAIMED' ? ['TRANSFER'] : []),
  };
}

export function filterUnclaimedItems(items = [], keyword = '') {
  if (!keyword || !keyword.trim()) return items;
  const term = keyword.trim().toLowerCase();
  return items.filter((it) => {
    const sku = String(it.sku || it.id || '').toLowerCase();
    const name = String(it.name || '').toLowerCase();
    const orderNo = String(it.unclaimedOrderNo || '').toLowerCase();
    return sku.includes(term) || name.includes(term) || (orderNo && orderNo.includes(term));
  });
}

export function hasNoEndTermActions(data, { showTransfer, isDonated, receiptId }) {
  if (showTransfer || isDonated || receiptId || data.newReceiptId) return false;
  return !['HANDOVER', 'RE_CONSIGN'].some(action => data.allowedActions?.includes(action));
}
