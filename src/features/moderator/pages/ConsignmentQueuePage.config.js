export const WARNING_WAIT_THRESHOLD_HOURS = 24;
export const OVERDUE_THRESHOLD_HOURS = 48;

export const WORK_TYPES = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'FORM_REVIEW', label: 'Duyệt form' },
  { key: 'INSPECTION', label: 'Kiểm định' },
  { key: 'PACKING', label: 'Đóng gói' },
  { key: 'WITHDRAWAL', label: 'Rút hàng' },
  { key: 'DONATION_PICKUP', label: 'Lấy đồ quyên góp' },
  { key: 'DONATION_REASSIGN', label: 'Chuyển lượt tạm giữ' },
  { key: 'DONATION_PREP', label: 'Chuẩn bị quyên góp' },
  { key: 'RETURN', label: 'Trả hàng' },
  { key: 'RETURN_SHIP_BACK', label: 'Gửi lại hàng trả không hợp lệ' },
  { key: 'RECONSIGN_COUNTER', label: 'Trả giá ký gửi lại' },
  { key: 'ORG_VERIFICATION', label: 'Xác minh tổ chức' },
  { key: 'LEGAL_CHANGE', label: 'Thay đổi pháp lý' },
  { key: 'VIOLATION_REPORT', label: 'Vi phạm' },
];

export const WORK_TYPE_GROUPS = [
  {
    key: 'ALL',
    label: 'Tất cả',
    types: null,
  },
  {
    key: 'CONSIGNMENT',
    label: 'Ký gửi',
    types: ['FORM_REVIEW', 'INSPECTION', 'WITHDRAWAL', 'ITEM_WITHDRAWAL', 'RECONSIGN_COUNTER'],
    subTypes: [
      { key: 'FORM_REVIEW', label: 'Duyệt form' },
      { key: 'INSPECTION', label: 'Kiểm định' },
      { key: 'WITHDRAWAL', label: 'Rút hàng' },
      { key: 'RECONSIGN_COUNTER', label: 'Trả giá ký gửi lại' },
    ],
  },
  {
    key: 'ORDERS',
    label: 'Đơn hàng & Trả hàng',
    types: ['PACKING', 'RETURN', 'RETURN_SHIP_BACK'],
    subTypes: [
      { key: 'PACKING', label: 'Đóng gói' },
      { key: 'RETURN', label: 'Trả hàng' },
      { key: 'RETURN_SHIP_BACK', label: 'Gửi lại hàng trả không hợp lệ' },
    ],
  },
  {
    key: 'DONATIONS',
    label: 'Quyên góp',
    types: ['DONATION_PICKUP', 'DONATION_REASSIGN', 'DONATION_PREP'],
    subTypes: [
      { key: 'DONATION_PICKUP', label: 'Lấy đồ quyên góp' },
      { key: 'DONATION_REASSIGN', label: 'Chuyển lượt tạm giữ' },
      { key: 'DONATION_PREP', label: 'Chuẩn bị quyên góp' },
    ],
  },
  {
    key: 'COMMUNITY',
    label: 'Cộng đồng & Tổ chức',
    types: ['ORG_VERIFICATION', 'LEGAL_CHANGE', 'VIOLATION_REPORT'],
    subTypes: [
      { key: 'ORG_VERIFICATION', label: 'Xác minh tổ chức' },
      { key: 'LEGAL_CHANGE', label: 'Thay đổi pháp lý' },
      { key: 'VIOLATION_REPORT', label: 'Vi phạm' },
    ],
  },
];

export function resolveWorkGroupForType(type) {
  if (!type || type === 'ALL') return 'ALL';
  const found = WORK_TYPE_GROUPS.find((g) => Array.isArray(g.types) && g.types.includes(type));
  return found ? found.key : 'ALL';
}

export function matchesWorkGroup(item, groupKey) {
  if (!groupKey || groupKey === 'ALL') return true;
  const group = WORK_TYPE_GROUPS.find((g) => g.key === groupKey);
  if (!group || !Array.isArray(group.types)) return true;
  return group.types.includes(item?.type);
}

export function matchesWorkType(item, typeKey) {
  if (!typeKey || typeKey === 'ALL') return true;
  if (typeKey === 'WITHDRAWAL') {
    return item?.type === 'WITHDRAWAL' || item?.type === 'ITEM_WITHDRAWAL';
  }
  return item?.type === typeKey;
}
