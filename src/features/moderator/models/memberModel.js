import { Phase2Error } from './warehouseTransportModel.js';

export function listItems(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  return taskGroups(data).flat();
}

function taskGroups(data) {
  return [
    data?.pendingForms || [],
    data?.pendingWithdrawals || [],
    data?.pendingEndOfTerm || [],
    data?.pendingInvalidReturns || [],
    data?.pendingDegradedItems || [],
  ];
}

const RESUME_STEP_TO_STATUS = {
  REVIEW_FORM: 'PENDING',
  START_INSPECTION: 'APPROVED',
  INSPECTION: 'INSPECTING',
  AWAIT_MEMBER_CONFIRM: 'WAITING_CONFIRMATION',
  WAITING_CONFIRMATION: 'WAITING_CONFIRMATION',
  STOCK_IN: 'WAITING_STOCK_IN',
};

export function resolveCounterFormStatus(item) {
  if (!item) return 'PENDING';
  const productStatus = item.productStatus || item.product?.status || null;
  const withdrawalStatus = String(
    item.activeWithdrawalStatus || item.withdrawalStatus || item.product?.activeWithdrawalStatus || '',
  ).trim().toUpperCase();
  if ((productStatus === 'WAREHOUSE' || productStatus === 'WITHDRAWN') && withdrawalStatus) {
    if (withdrawalStatus === 'PENDING_APPROVAL') return 'WAREHOUSE_WITHDRAWAL_PENDING_APPROVAL';
    if (withdrawalStatus === 'PENDING_PICKUP') return 'WAREHOUSE_WITHDRAWAL_PENDING_PICKUP';
  }
  if (productStatus) return productStatus;

  const hasProduct = Boolean(
    item.productSku ||
    item.product?.sku ||
    item.sku ||
    item.resumeStep === 'COMPLETED' ||
    item.displayStatus === 'COMPLETED' ||
    item.status === 'STOCKED'
  );
  if (hasProduct) return 'ON_SALE';

  if (item.displayStatus) {
    if (item.displayStatus === 'NONE') return item.status || 'PENDING';
    if (RESUME_STEP_TO_STATUS[item.displayStatus]) {
      return RESUME_STEP_TO_STATUS[item.displayStatus];
    }
    return item.displayStatus;
  }

  if (item.resumeStep && RESUME_STEP_TO_STATUS[item.resumeStep]) {
    return RESUME_STEP_TO_STATUS[item.resumeStep];
  }

  const hasReceipt = Boolean(item.receiptId || item.receipt?.id);
  const isConfirmed = Boolean(
    item.receiptConfirmed ||
    item.confirmedAt ||
    item.receipt?.confirmedAt
  );
  if (isConfirmed) return 'WAITING_STOCK_IN';
  if (hasReceipt) return 'WAITING_CONFIRMATION';

  return item.status || 'PENDING';
}

function normalizeLegacyForm(item) {
  const effectiveStatus = resolveCounterFormStatus(item);
  return {
    ...item,
    id: item.id || item.formId,
    formId: item.formId || item.id,
    productName: item.productName || item.name || '',
    name: item.name || item.productName || '',
    status: effectiveStatus,
  };
}

function normalizeTaskForm(f) {
  const effectiveStatus = resolveCounterFormStatus(f);
  return {
    ...f,
    id: f.id || f.formId,
    formId: f.id || f.formId,
    name: f.productName || f.name || '',
    productName: f.productName || f.name || '',
    formStatus: f.status || 'PENDING',
    status: effectiveStatus,
    ...(f.confirmedAt || f.receipt?.confirmedAt ? { receiptConfirmed: true } : {}),
  };
}

function normalizeReferencedTask(task) {
  const id = task.id || task.refId || task.productId || task.returnId;
  return { ...task, id, refId: id };
}

function taskTimestamp(item) {
  const raw =
    item?.createdAt ||
    item?.submittedAt ||
    item?.updatedAt ||
    item?.confirmedAt ||
    item?.stockedAt ||
    item?.queuedAt ||
    item?.pickupDeadline ||
    item?.deadline ||
    null;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function sortTasksNewestFirst(list) {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    const tA = taskTimestamp(a);
    const tB = taskTimestamp(b);
    if (tA === tB) return 0;
    if (tA === null) return 1;
    if (tB === null) return -1;
    return tB - tA;
  });
}

const ACTIONABLE_COUNTER_FORM_STEPS = new Set([
  'REVIEW_FORM',
  'START_INSPECTION',
  'INSPECTION',
  'AWAIT_MEMBER_CONFIRM',
  'STOCK_IN',
]);

const ACTIONABLE_COUNTER_FORM_STATUSES = new Set([
  'PENDING',
  'APPROVED',
  'INSPECTING',
  'WAITING_CONFIRMATION',
  'WAITING_STOCK_IN',
]);

const NON_ACTIONABLE_COUNTER_STATUSES = new Set([
  'ON_SALE',
  'SOLD',
  'RETURNED',
  'WITHDRAWN',
  'DONATED',
  'UNCLAIMED',
  'DESTROYED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'STOCKED',
  'WAREHOUSE',
]);

export function isCounterFormStocked(task) {
  if (!task) return false;
  return Boolean(
    task.productStatus ||
    task.productSku ||
    task.sku ||
    task.product?.sku ||
    String(task.resumeStep || '').toUpperCase() === 'COMPLETED' ||
    String(task.status || '').toUpperCase() === 'STOCKED',
  );
}

export function isCounterFormActionable(task) {
  if (!task) return false;
  if (isCounterFormStocked(task)) return false;
  const status = String(task.status || '').trim().toUpperCase();
  if (NON_ACTIONABLE_COUNTER_STATUSES.has(status)) return false;
  const resumeStep = String(task.resumeStep || '').trim().toUpperCase();
  if (ACTIONABLE_COUNTER_FORM_STEPS.has(resumeStep)) return true;
  return ACTIONABLE_COUNTER_FORM_STATUSES.has(status);
}

export function normalizeMemberTasks(data) {
  const [forms, withdrawals, endOfTerm, invalidReturns = [], degradedItems = []] = taskGroups(data);
  const pendingWithdrawals = sortTasksNewestFirst(withdrawals.map(normalizeReferencedTask));
  const pendingEndOfTerm = sortTasksNewestFirst(endOfTerm.map(normalizeReferencedTask));
  const pendingInvalidReturns = sortTasksNewestFirst(invalidReturns.map(normalizeReferencedTask));
  const pendingDegradedItems = sortTasksNewestFirst(degradedItems.map(normalizeReferencedTask));

  // W50b: Món đã xuất hiện ở các mục bàn giao / nhận lại (2, 3, 4, 5) không lặp lại ở mục 1.
  const handoverProductKeys = new Set(
    [...pendingWithdrawals, ...pendingEndOfTerm, ...pendingInvalidReturns, ...pendingDegradedItems]
      .flatMap((item) => [item?.productId, item?.sku, item?.productSku])
      .map((val) => String(val || '').trim().toUpperCase())
      .filter(Boolean),
  );

  const pendingWithdrawalSkus = new Set(
    pendingWithdrawals
      .map((w) => String(w?.productId || w?.sku || '').trim().toUpperCase())
      .filter(Boolean),
  );

  const rawPendingForms = Array.isArray(data)
    ? data.map(normalizeLegacyForm)
    : forms.map((f) => {
        const sku = String(f?.productSku || f?.sku || f?.product?.sku || '').trim().toUpperCase();
        const inferredWithdrawal =
          !f?.activeWithdrawalStatus && !f?.withdrawalStatus && sku && pendingWithdrawalSkus.has(sku)
            ? { activeWithdrawalStatus: 'PENDING_PICKUP' }
            : {};
        return normalizeTaskForm({ ...f, ...inferredWithdrawal });
      });

  const pendingForms = sortTasksNewestFirst(
    rawPendingForms.filter((f) => {
      if (handoverProductKeys.size === 0) return true;
      const keys = [f?.productSku, f?.sku, f?.product?.sku, f?.productId]
        .map((val) => String(val || '').trim().toUpperCase())
        .filter(Boolean);
      return !keys.some((k) => handoverProductKeys.has(k));
    }),
  );

  const actionableFormsCount = pendingForms.filter(isCounterFormActionable).length;
  const handoverTotal =
    pendingWithdrawals.length +
    pendingEndOfTerm.length +
    pendingInvalidReturns.length +
    pendingDegradedItems.length;

  return {
    pendingForms,
    pendingWithdrawals,
    pendingEndOfTerm,
    pendingInvalidReturns,
    pendingDegradedItems,
    actionableCount: actionableFormsCount + handoverTotal,
    totalCount: pendingForms.length + handoverTotal,
  };
}

export function ownsClaim(item, userId) {
  if (!userId || !item) return false;
  const claimed =
    typeof item.claimedBy === 'object' && item.claimedBy !== null
      ? item.claimedBy.id || item.claimedBy.accountId
      : item.claimedBy;
  if (!claimed) return false;
  return String(claimed).trim().toLowerCase() === String(userId).trim().toLowerCase();
}

export function lookupParams(kind, value) {
  if (!['memberCode', 'phone', 'qrPayload'].includes(kind) || !value?.trim())
    throw new Phase2Error('Nhập thông tin tra cứu hợp lệ.', 422);
  return { [kind]: value.trim() };
}

export function safeDocumentUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.origin);
    return ['https:', 'http:', 'blob:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function warehouseOf(user) {
  return {
    id: user?.warehouseId ?? user?.warehouse?.id ?? null,
    name: user?.warehouseName ?? user?.warehouse?.name ?? '',
  };
}
