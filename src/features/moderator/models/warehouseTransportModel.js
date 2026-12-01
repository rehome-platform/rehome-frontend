export function unwrap(response) {
  if (response.status === 204 || response.data === '') return null;
  const body = response.data;
  if (body && Object.hasOwn(body, 'data')) return body.data;
  if (body && Object.hasOwn(body, 'result')) return body.result;
  return body ?? null;
}

export const QUEUE_ALREADY_CLAIMED_MESSAGE = 'Việc này đang do người khác xử lý';

export class Phase2Error extends Error {
  constructor(message, status = 0, code = '', fields = {}) {
    super(message);
    this.name = 'Phase2Error';
    Object.assign(this, { status, code, fields });
  }
}

export function isQueueAlreadyClaimedError(error) {
  if (!error) return false;
  const body = error?.response?.data ?? {};
  const status = error?.response?.status ?? error?.status ?? error?.statusCode ?? 0;
  const code = String(body.code || body.errorCode || error?.code || '').trim().toUpperCase();
  if (code === 'QUEUE_ITEM_ALREADY_CLAIMED') return true;
  if (status === 409) {
    const rawMsg = String(body.message || error?.message || '');
    if (/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED\s*:/i.test(rawMsg)) return true;
  }
  return false;
}

export function normalizeError(error) {
  const body = error?.response?.data ?? {};
  const status = error?.response?.status ?? error?.status ?? error?.statusCode ?? 0;
  const code = String(body.code || body.errorCode || error?.code || '').trim();
  const fields = body.fieldErrors || body.errors || error?.fields || {};

  if (isQueueAlreadyClaimedError(error)) {
    return new Phase2Error(
      QUEUE_ALREADY_CLAIMED_MESSAGE,
      status || 409,
      'QUEUE_ITEM_ALREADY_CLAIMED',
      fields,
    );
  }
  if (error instanceof Phase2Error) return error;

  const messages = {
    403: 'Bạn không có quyền truy cập dữ liệu của điểm ký gửi này.',
    404: 'Không tìm thấy dữ liệu.',
    409: 'Dữ liệu đã thay đổi. Vui lòng kiểm tra trạng thái mới.',
    422: 'Vui lòng kiểm tra thông tin nhập.',
  };
  return new Phase2Error(
    body.message ||
      messages[status] ||
      error?.message ||
      'Không thể kết nối máy chủ. Hãy tải lại trạng thái trước khi thử tiếp.',
    status,
    code,
    fields,
  );
}
