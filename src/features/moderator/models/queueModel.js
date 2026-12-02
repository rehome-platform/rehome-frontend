import { ownsClaim } from './memberModel.js';
import { isQueueAlreadyClaimedError, QUEUE_ALREADY_CLAIMED_MESSAGE } from './warehouseTransportModel.js';
import { OVERDUE_THRESHOLD_HOURS } from '../pages/ConsignmentQueuePage.config.js';

export function queueListCacheKey(type, claim = '', page = 0) {
  return `queue:list:${type || 'ALL'}:${claim || ''}:${page}`;
}

export const ALL_QUEUE_CACHE_KEY = queueListCacheKey('ALL', '', 0);

export const QUEUE_TYPE_LABELS = {
  FORM_REVIEW: 'Duyệt form ký gửi',
  INSPECTION: 'Kiểm định tại quầy',
  PACKING: 'Đóng gói đơn hàng',
  WITHDRAWAL: 'Rút hàng',
  ITEM_WITHDRAWAL: 'Rút hàng',
  DONATION_PICKUP: 'Lấy món quyên góp',
  DONATION_REASSIGN: 'Chuyển lượt quyên góp tạm giữ',
  DONATION_PREP: 'Chuẩn bị quyên góp',
  RETURN: 'Yêu cầu trả hàng',
  RETURN_SHIP_BACK: 'Gửi lại hàng trả không hợp lệ',
  RECONSIGN_COUNTER: 'Phản hồi trả giá ký gửi lại',
  ORG_VERIFICATION: 'Xác minh tổ chức',
  LEGAL_CHANGE: 'Thay đổi pháp lý',
  VIOLATION_REPORT: 'Báo cáo vi phạm',
};

export function taskTypeLabel(item, typeParam) {
  const type = item?.type || typeParam;
  return QUEUE_TYPE_LABELS[type] || 'Công việc điểm ký gửi';
}

export function withdrawalCounterLink(item) {
  const params = new URLSearchParams();
  const refId = item.refId || item.id;
  if (refId) params.set('refId', refId);
  if (item.memberCode) params.set('memberCode', item.memberCode);
  if (item.accountId) params.set('accountId', item.accountId);
  const query = params.toString();
  return query ? `/moderator/counter?${query}` : '/moderator/counter';
}

export function getQueueLinkTarget(item, typeParam) {
  const type = item?.type || typeParam;
  const refId = item?.refId || item?.id || '';
  if (type === 'PACKING') {
    return `/moderator/packing?orderId=${encodeURIComponent(item?.orderId || refId)}`;
  }
  if (type === 'WITHDRAWAL' || type === 'ITEM_WITHDRAWAL') {
    if (item?.status === 'PENDING_APPROVAL') return null;
    return withdrawalCounterLink(item);
  }
  if (type === 'DONATION_PICKUP' || type === 'DONATION_PREP') {
    const params = new URLSearchParams();
    const donationId = item?.donationId || refId;
    if (donationId) params.set('donationId', donationId);
    if (item?.campaignId) params.set('campaignId', item.campaignId);
    const query = params.toString();
    return query ? `/moderator/donations?${query}` : '/moderator/donations';
  }
  if (type === 'DONATION_REASSIGN') {
    const donationId = item?.donationId || (refId && refId !== item?.id ? refId : null);
    return donationId
      ? `/moderator/donations?tab=ON_HOLD&donationId=${encodeURIComponent(donationId)}`
      : '/moderator/donations?tab=ON_HOLD';
  }
  if (type === 'FORM_REVIEW' || type === 'INSPECTION') {
    return `/moderator/consignments/${encodeURIComponent(item?.formId || refId)}`;
  }
  if (type === 'RETURN') {
    const id = item?.returnId || refId;
    return id ? `/moderator/returns?id=${encodeURIComponent(id)}` : `/moderator/returns`;
  }
  if (type === 'RETURN_SHIP_BACK') {
    const id = item?.returnId || refId;
    return id ? `/moderator/returns/ship-back/${encodeURIComponent(id)}` : '/moderator/returns';
  }
  if (type === 'RECONSIGN_COUNTER') {
    const targetSku = item?.sku || item?.productId;
    return targetSku ? `/moderator/inventory/${encodeURIComponent(targetSku)}/re-consign` : '/moderator/end-of-term';
  }
  if (type === 'ORG_VERIFICATION') {
    return refId ? `/moderator/verifications?id=${encodeURIComponent(refId)}` : `/moderator/verifications`;
  }
  if (type === 'LEGAL_CHANGE') {
    return refId ? `/moderator/verifications?tab=LEGAL_CHANGES&id=${encodeURIComponent(refId)}` : `/moderator/verifications?tab=LEGAL_CHANGES`;
  }
  if (type === 'VIOLATION_REPORT') {
    return refId ? `/moderator/reports?id=${encodeURIComponent(refId)}` : `/moderator/reports`;
  }
  return `/moderator/consignments/${encodeURIComponent(item?.formId || refId)}`;
}

export function formatElapsedHours(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const hours = Math.max(0, Math.floor(Number(value)));
  if (hours < 1) return '< 1 giờ';
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return `${days} ngày${remainingHours ? ` ${remainingHours} giờ` : ''}`;
}

export function formatWaitTime(waitMinutes) {
  const mins = Math.max(0, Number(waitMinutes) || 0);
  if (mins < 10) return '< 10p';
  if (mins < 60) {
    const floored10 = Math.floor(mins / 10) * 10;
    return `${floored10}p`;
  }
  const hours = Math.floor(mins / 60);
  if (hours >= 24) return formatElapsedHours(hours);
  const remMinutes = mins % 60;
  const flooredRem = Math.floor(remMinutes / 10) * 10;
  if (flooredRem === 0) {
    return `${hours}h`;
  }
  return `${hours}h${flooredRem}`;
}

export function queueItemElapsedHours(item, now = Date.now()) {
  const timestamp = item?.createdAt || item?.queuedAt;
  if (!timestamp) return null;
  const parsed = new Date(timestamp).getTime();
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.floor((now - parsed) / 3600000));
}

export function isQueueItemOverdue(item, now = Date.now()) {
  const hours = queueItemElapsedHours(item, now);
  return hours !== null && hours >= OVERDUE_THRESHOLD_HOURS;
}

export function isShipBackDeadlineNear(deadline, now = Date.now(), thresholdHours = 12) {
  if (!deadline) return false;
  const ms = new Date(deadline).getTime();
  if (!Number.isFinite(ms)) return false;
  return ms - now <= thresholdHours * 3600 * 1000;
}

export function queueItemMeta(item, typeParam, now = Date.now()) {
  const timestamp = item?.createdAt || item?.queuedAt;
  const parsedTime = timestamp ? new Date(timestamp).getTime() : NaN;
  const hasValidTimestamp = Number.isFinite(parsedTime);
  const createdTime = hasValidTimestamp ? parsedTime : now - 3600000 * 2;
  const elapsedMs = Math.max(0, now - createdTime);
  const minutes = Math.floor(elapsedMs / 60000);
  const hours = Math.max(0, Math.floor(elapsedMs / 3600000));
  const waitMinutes = item.waitMinutes !== undefined && item.waitMinutes !== null ? item.waitMinutes : minutes;
  return {
    ...item,
    hours,
    waitMinutes,
    waitTimeFormatted: formatWaitTime(waitMinutes),
    isOverdue: hasValidTimestamp && hours >= OVERDUE_THRESHOLD_HOURS,
    typeLabel: taskTypeLabel(item, typeParam),
    formattedTime: new Date(createdTime).toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    }),
  };
}

export function matchesQueueFilter(item, { overdueOnly, statusFilter, claimParam, userId }) {
  if (overdueOnly && !item.isOverdue) return false;
  if (statusFilter && item.status !== statusFilter) return false;
  if (claimParam === 'mine' && !ownsClaim(item, userId)) return false;
  if (claimParam === 'unclaimed' && item.claimedBy) return false;
  return true;
}

function queueItemCreatedTimestamp(item) {
  const raw = item?.createdAt || item?.queuedAt;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function sortQueueItemsByDate(items, sortOrder = 'newest') {
  if (!Array.isArray(items)) return [];
  const isOldestFirst = sortOrder === 'oldest';
  return [...items].sort((a, b) => {
    const timeA = queueItemCreatedTimestamp(a);
    const timeB = queueItemCreatedTimestamp(b);
    if (timeA === timeB) return 0;
    if (timeA === null) return 1;
    if (timeB === null) return -1;
    return isOldestFirst ? timeA - timeB : timeB - timeA;
  });
}

export function sortQueueItemsNewestFirst(items) {
  return sortQueueItemsByDate(items, 'newest');
}

export function sortQueueItemsOldestFirst(items) {
  return sortQueueItemsByDate(items, 'oldest');
}

export function queueActionError(error) {
  if (isQueueAlreadyClaimedError(error) || error.status === 409) {
    return QUEUE_ALREADY_CLAIMED_MESSAGE;
  }
  if (error.status === 403 || error.code === 'QUEUE_ITEM_NOT_CLAIMED_BY_YOU') {
    return 'Bạn không có quyền nhả việc do nhân viên khác đang nhận.';
  }
  return error.message || 'Đã xảy ra lỗi khi thao tác trên hàng đợi.';
}

const QUEUE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(value) {
  return QUEUE_UUID_RE.test(String(value || '').trim());
}

export function cleanQueueText(value) {
  if (value == null) return '';
  const text = String(value).trim();
  if (!text) return '';
  if (text === '—' || text === '-' || text === 'N/A' || text === 'null' || text === 'undefined') {
    return '';
  }
  if (/^không xác định$/i.test(text)) return '';
  if (isUuidString(text)) return '';
  return text;
}

// U5: dòng 1 targetName, dòng 2 subjectSubtitle, trống dùng campaignTitle, không để "—"
export function resolveQueueTargetLines(item) {
  if (!item) return { primary: 'Công việc điểm ký gửi', secondary: '' };
  const targetName = cleanQueueText(item.targetName);
  const subjectSubtitle = cleanQueueText(item.subjectSubtitle);
  const campaignTitle = cleanQueueText(item.campaignTitle);

  const primary =
    targetName ||
    cleanQueueText(item.productName) ||
    cleanQueueText(item.orgName) ||
    cleanQueueText(item.orderNo) ||
    cleanQueueText(item.name) ||
    subjectSubtitle ||
    campaignTitle ||
    cleanQueueText(item.organizationName) ||
    cleanQueueText(item.memberName) ||
    cleanQueueText(item.recipientName) ||
    cleanQueueText(item.typeLabel) ||
    'Công việc điểm ký gửi';

  const secondaryRaw =
    subjectSubtitle ||
    campaignTitle ||
    cleanQueueText(item.organizationName) ||
    cleanQueueText(item.memberName) ||
    cleanQueueText(item.recipientName) ||
    '';

  const secondary =
    secondaryRaw && secondaryRaw.toLowerCase() !== primary.toLowerCase()
      ? secondaryRaw
      : '';

  return { primary, secondary };
}

// U16: hướng dẫn "CẦN LÀM" cụ thể theo loại công việc
export function resolveQueueTodoInstruction(item) {
  if (!item) return 'Mở màn hình xử lý để hoàn tất công việc này.';
  const type = item.type || item.kind;
  const status = String(item.status || '').trim().toUpperCase();

  if (type === 'FORM_REVIEW') {
    return 'Kiểm tra thông tin, ảnh và giá mong muốn để duyệt hoặc từ chối đơn ký gửi.';
  }
  if (type === 'INSPECTION') {
    return 'Kiểm định hiện vật tại quầy, chốt giá thỏa thuận và lập biên nhận.';
  }
  if (type === 'PACKING') {
    return status === 'PACKED'
      ? 'Bàn giao kiện hàng đã đóng gói cho đơn vị vận chuyển GHN.'
      : 'Lấy hàng tại điểm ký gửi, đối chiếu Mã hàng hóa, đóng gói và tạo vận đơn.';
  }
  if (type === 'WITHDRAWAL' || type === 'ITEM_WITHDRAWAL') {
    return status === 'PENDING_APPROVAL'
      ? 'Kiểm tra hiện vật tại điểm ký gửi và duyệt hoặc từ chối yêu cầu rút hàng.'
      : 'Chuẩn bị hiện vật tại điểm ký gửi và bàn giao cho khách tại Quầy tiếp nhận.';
  }
  if (type === 'DONATION_PICKUP' || type === 'DONATION_PREP') {
    return 'Kiểm tra và chuẩn bị hiện vật quyên góp theo chiến dịch.';
  }
  if (type === 'DONATION_REASSIGN') {
    return 'Chuyển lượt quyên góp đang tạm giữ sang chiến dịch khác phù hợp.';
  }
  if (type === 'RETURN') {
    return 'Xem bằng chứng trả hàng của người mua và quyết định duyệt hoặc từ chối.';
  }
  if (type === 'RETURN_SHIP_BACK') {
    return 'Đối chiếu Mã hàng hóa, đóng gói và tạo vận đơn GHN gửi lại cho người mua.';
  }
  if (type === 'RECONSIGN_COUNTER') {
    return 'Xem mức giá Member đề xuất và phản hồi (Chấp nhận / Đề xuất lại / Giữ nguyên).';
  }
  if (type === 'ORG_VERIFICATION') {
    return 'Thẩm định hồ sơ và giấy tờ pháp lý để duyệt hoặc từ chối tổ chức.';
  }
  if (type === 'LEGAL_CHANGE') {
    return 'Đối chiếu yêu cầu thay đổi thông tin pháp lý của tổ chức và quyết định duyệt hoặc từ chối.';
  }
  if (type === 'VIOLATION_REPORT') {
    return 'Xem nội dung bị báo cáo và quyết định xử lý hoặc bỏ qua vi phạm.';
  }
  return 'Mở màn hình xử lý để hoàn tất công việc này.';
}
