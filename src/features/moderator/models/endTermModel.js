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

export function normalizeUnclaimedItem(item) {
  if (!item) return null;
  const sku = item.id || item.sku || '';
  const status = item.status || 'UNCLAIMED';
  const { shelfLocation: _sl, shelf: _s, ...rest } = item;
  return {
    ...rest,
    id: sku,
    sku,
    name: item.name || 'Sản phẩm chưa đặt tên',
    status,
    decision: item.decision || (status === 'UNCLAIMED' ? 'UNCLAIMED' : null),
    deadline: item.deadline || null,
    allowedActions: item.allowedActions || (status === 'UNCLAIMED' ? ['TRANSFER'] : []),
  };
}

export function filterUnclaimedItems(items = [], keyword = '') {
  if (!keyword || !keyword.trim()) return items;
  const term = keyword.trim().toLowerCase();
  return items.filter((it) => {
    const sku = String(it.sku || it.id || '').toLowerCase();
    const name = String(it.name || '').toLowerCase();
    return sku.includes(term) || name.includes(term);
  });
}

export function hasNoEndTermActions(data, { showTransfer, isDonated, receiptId }) {
  if (showTransfer || isDonated || receiptId || data.newReceiptId) return false;
  return !['HANDOVER', 'RE_CONSIGN'].some(action => data.allowedActions?.includes(action));
}
