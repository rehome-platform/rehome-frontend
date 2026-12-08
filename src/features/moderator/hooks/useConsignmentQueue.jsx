import {
  queueItemMeta,
  queueListCacheKey,
  matchesQueueFilter,
  queueActionError,
  sortQueueItems,
  getQueueLinkTarget,
} from '../models/queueModel.js';
import {
  WORK_TYPE_GROUPS,
  matchesWorkGroup,
  matchesWorkType,
  resolveWorkGroupForType,
} from '../pages/ConsignmentQueuePage.config.js';

import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { queueService } from "../services/warehouseApi.js";
import { usePhase2, useResource } from "./warehouseHooks.jsx";
import { listItems } from "../models/warehouseModel.js";

const VALID_GROUP_KEYS = new Set(WORK_TYPE_GROUPS.map((g) => g.key));

export function useConsignmentQueue() {
  const phase2 = usePhase2();
  const scope = phase2?.scope || 'warehouse';
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();

  const rawGroupParam = search.get('group') || '';
  const typeParam = search.get('type') || 'ALL';
  const activeGroup = VALID_GROUP_KEYS.has(rawGroupParam)
    ? rawGroupParam
    : resolveWorkGroupForType(typeParam);
  const focusedQueueId = search.get('queueId');
  const claimParam = search.get('claim') || '';
  const statusFilter = search.get('status') || '';
  const sortParam = search.get('sort') === 'newest' ? 'newest' : 'oldest';
  const overdueOnly = search.get('overdue') === '1';
  const page = Math.max(0, Number(search.get('page')) || 0);

  // Modal nhận việc & nhả việc & chi tiết (HQ-02)
  const [claimTarget, setClaimTarget] = useState(null);
  const [releaseTarget, setReleaseTarget] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);
  const [withdrawalCheckTarget, setWithdrawalCheckTarget] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [busyQueueId, setBusyQueueId] = useState(null);

  // U4: Gọi GET /queues thống nhất để có đủ số việc cho cả 4 nhóm + lọc ngay không gọi lặp
  const resource = useResource(
    (options) => queueService.list({ claim: claimParam, page }, options),
    [claimParam, page],
    {
      cacheKey: queueListCacheKey(undefined, claimParam, page),
      invalidatePrefixes: ['queue:', 'consignments:', 'inventory:', 'returns:', 'verifications:', 'violation-reports:'],
    },
  );

  // Tự động bắt lỗi mutation (409 xung đột nhận việc, 403 không có quyền nhả việc)
  useEffect(() => {
    if (resource.actionError) {
      const msg = queueActionError(resource.actionError);
      setClaimTarget(null);
      setReleaseTarget(null);
      setWithdrawalCheckTarget(null);
      setDetailTarget(null);
      setFeedback({ type: 'error', message: msg });
      resource.clearActionError();
    }
  }, [resource.actionError]);

  const rawItems = listItems(resource.data);

  // Tính số giờ đã chờ, ghim việc mình giữ lên đầu và sắp xếp mặc định Chờ lâu nhất (U13 + U17)
  const itemsWithMeta = useMemo(
    () =>
      sortQueueItems(rawItems, { sortOrder: sortParam, pinUserId: scope?.userId }).map((item) =>
        queueItemMeta(item, typeParam),
      ),
    [rawItems, sortParam, typeParam, scope?.userId],
  );

  // U4: Đếm số việc cho "Tất cả", 4 nhóm chính và các loại con (khớp với bộ lọc hiện tại)
  const { groupCounts, subTypeCounts } = useMemo(() => {
    const filterMatched = itemsWithMeta.filter((item) =>
      matchesQueueFilter(item, {
        overdueOnly,
        statusFilter,
        claimParam,
        userId: scope.userId,
      }),
    );
    const gCounts = { ALL: filterMatched.length };
    const sCounts = {};
    WORK_TYPE_GROUPS.forEach((group) => {
      if (group.key !== 'ALL') {
        gCounts[group.key] = filterMatched.filter((item) => matchesWorkGroup(item, group.key)).length;
      }
      (group.subTypes || []).forEach((sub) => {
        sCounts[sub.key] = filterMatched.filter((item) => matchesWorkType(item, sub.key)).length;
      });
    });
    return { groupCounts: gCounts, subTypeCounts: sCounts };
  }, [itemsWithMeta, overdueOnly, statusFilter, claimParam, scope.userId]);

  const groupScopedItems = useMemo(() => {
    if (typeParam && typeParam !== 'ALL') {
      return itemsWithMeta.filter((item) => matchesWorkType(item, typeParam));
    }
    if (activeGroup !== 'ALL') {
      return itemsWithMeta.filter((item) => matchesWorkGroup(item, activeGroup));
    }
    return itemsWithMeta;
  }, [itemsWithMeta, activeGroup, typeParam]);

  const filteredItems = groupScopedItems.filter((item) => matchesQueueFilter(item, {
    overdueOnly, statusFilter, claimParam, userId: scope.userId,
  }));

  const changeFilter = (key, value) => {
    setFeedback(null);
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
      if (key === 'type' && value && value !== 'ALL') {
        const parentGroup = resolveWorkGroupForType(value);
        if (parentGroup !== 'ALL') {
          next.set('group', parentGroup);
        }
      }
      if (key !== 'page') next.set('page', '0');
      return next;
    });
  };

  const changeGroup = (groupKey) => {
    setFeedback(null);
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('type');
      if (groupKey && groupKey !== 'ALL') {
        next.set('group', groupKey);
      } else {
        next.delete('group');
      }
      next.set('page', '0');
      return next;
    });
  };

  const toggleOverdue = () => {
    changeFilter('overdue', overdueOnly ? '' : '1');
  };

  const mutateTask = async (item, release) => {
    setFeedback(null);
    const action = release ? queueService.release : queueService.claim;
    setBusyQueueId(item.queueId);
    try {
      await resource.mutate(options => action(item.queueId, options), {
        onSuccess: () => {
          if (release) {
            setReleaseTarget(null);
          } else {
            setClaimTarget(null);
          }
          const isWithdrawal = item.type === 'WITHDRAWAL' || item.type === 'ITEM_WITHDRAWAL';
          const isViolationReport = item.type === 'VIOLATION_REPORT';
          const isReturnShipBack = item.type === 'RETURN_SHIP_BACK';
          const isReConsignCounter = item.type === 'RECONSIGN_COUNTER';
          const isReturn = item.type === 'RETURN';
          const isPacking = item.type === 'PACKING';
          const msg = release
            ? `Đã nhả việc "${item.typeLabel}" (${item.formId || item.orderId || item.queueId}) về hàng đợi thành công.`
            : isWithdrawal
              ? item.status === 'PENDING_APPROVAL'
                ? `Đã nhận việc "${item.typeLabel}" (${item.refId || item.queueId}) thành công! Vui lòng mở yêu cầu để duyệt hoặc từ chối.`
                : `Đã nhận việc "${item.typeLabel}" (${item.formId || item.orderId || item.refId || item.queueId}) thành công! Bạn có thể mở Quầy tiếp nhận để bàn giao cho khách khi khách đến quầy.`
              : isReturnShipBack
                ? `Đã nhận việc "${item.typeLabel}" (${item.orderNo || item.refId || item.queueId}) thành công! Bạn có thể bấm "Gửi hàng" để đối chiếu SKU, đóng gói và tạo vận đơn GHN.`
              : isReConsignCounter
                ? `Đã nhận việc "${item.typeLabel}" (${item.sku || item.productId || item.refId || item.queueId}) thành công! Bạn có thể bấm "Phản hồi giá" để chốt giá ký gửi lại với Member.`
              : isReturn
                ? `Đã nhận việc "${item.typeLabel}" (${item.returnId || item.refId || item.queueId}) thành công! Bạn có thể mở trang "Trả hàng" để duyệt và xử lý yêu cầu.`
              : isPacking
                ? `Đã nhận việc "${item.typeLabel}" (${item.orderNo || item.orderId || item.refId || item.queueId}) thành công! Bạn có thể chuyển sang trang "Đóng gói đơn hàng" để đóng gói và tạo vận đơn.`
              : isViolationReport
                ? `Đã nhận việc "${item.typeLabel}" (${item.formId || item.orderId || item.refId || item.queueId}) thành công! Bạn có thể chuyển sang trang "Báo cáo vi phạm" để kiểm duyệt và xử lý.`
                : `Đã nhận việc "${item.typeLabel}" (${item.formId || item.orderId || item.queueId}) thành công! Bạn có thể chuyển sang tab "Kiểm định & nhập điểm ký gửi" để mở duyệt.`;
          setFeedback({
            type: 'success',
            message: msg,
          });
        },
      });
    } finally {
      setBusyQueueId((current) => (current === item.queueId ? null : current));
    }
  };
  const handleClaim = item => mutateTask(item, false);
  const handleRelease = item => mutateTask(item, true);

  // U6: "Nhận & xử lý" — claim xong mở thẳng màn xử lý (hoặc modal duyệt rút hàng)
  const handleClaimAndOpen = async (item) => {
    if (!item?.queueId) return;
    setFeedback(null);
    const isWithdrawal = item.type === 'WITHDRAWAL' || item.type === 'ITEM_WITHDRAWAL';
    const isPendingWithdrawalApproval = isWithdrawal && item.status === 'PENDING_APPROVAL';
    const targetUrl = getQueueLinkTarget(item, typeParam);

    setBusyQueueId(item.queueId);
    try {
      await resource.mutate((options) => queueService.claim(item.queueId, options), {
        skipRefresh: Boolean(!isPendingWithdrawalApproval && targetUrl),
        onSuccess: () => {
          setClaimTarget(null);
          setDetailTarget(null);
          if (isPendingWithdrawalApproval) {
            setWithdrawalCheckTarget({ ...item, claimedBy: scope.userId });
            return;
          }
          if (targetUrl) {
            navigate(targetUrl);
            return;
          }
          setFeedback({
            type: 'success',
            message: `Đã nhận việc "${item.typeLabel}" thành công.`,
          });
        },
      });
    } finally {
      setBusyQueueId((current) => (current === item.queueId ? null : current));
    }
  };

  const handleApproveWithdrawal = async (item) => {
    const withdrawalId = item?.refId || item?.id;
    if (!withdrawalId) return;
    setFeedback(null);
    await resource.mutate((options) => queueService.approveWithdrawal(withdrawalId, options), {
      onSuccess: (updated) => {
        const msg = 'Đã duyệt yêu cầu rút hàng. Yêu cầu đã chuyển sang bước bàn giao tại quầy.';
        setFeedback({ type: 'success', message: msg });
        const applyApproved = (prev) => (prev ? {
          ...prev,
          status: updated?.status || 'PENDING_PICKUP',
          pickupDeadline: updated?.pickupDeadline ?? prev.pickupDeadline,
          feeCharged: updated?.feeCharged ?? prev.feeCharged,
        } : null);
        setWithdrawalCheckTarget(applyApproved);
        setDetailTarget((prev) => (prev && (prev.refId === withdrawalId || prev.id === withdrawalId) ? applyApproved(prev) : prev));
      },
    });
  };

  const handleRejectWithdrawal = async (item, reason) => {
    const withdrawalId = item?.refId || item?.id;
    if (!withdrawalId) return;
    setFeedback(null);
    await resource.mutate((options) => queueService.rejectWithdrawal(withdrawalId, reason, options), {
      onSuccess: () => {
        const msg = 'Đã từ chối yêu cầu rút hàng.';
        setFeedback({ type: 'success', message: msg });
        setWithdrawalCheckTarget(null);
        setDetailTarget((prev) => (prev && (prev.refId === withdrawalId || prev.id === withdrawalId) ? null : prev));
      },
    });
  };

  return {
    focusedQueueId,
    setFeedback,
    resource,
    busyQueueId,
    typeParam,
    activeGroup,
    groupCounts,
    subTypeCounts,
    changeGroup,
    changeFilter,
    statusFilter,
    sortParam,
    claimParam,
    toggleOverdue,
    overdueOnly,
    filteredItems,
    rawItems: groupScopedItems,
    feedback,
    scope,
    handleClaim,
    handleClaimAndOpen,
    claimTarget,
    setClaimTarget,
    setReleaseTarget,
    detailTarget,
    setDetailTarget,
    page,
    releaseTarget,
    handleRelease,
    withdrawalCheckTarget,
    setWithdrawalCheckTarget,
    handleApproveWithdrawal,
    handleRejectWithdrawal,
    sections: {
      QueueFilters: {
        statusFilter,
        sortParam,
        changeFilter,
        claimParam,
        toggleOverdue,
        overdueOnly,
        filteredItems,
        rawItems: groupScopedItems,
      },
      QueueClaimDialog: { claimTarget, resource, setClaimTarget, handleClaim },
      QueueReleaseDialog: { releaseTarget, resource, setReleaseTarget, handleRelease },
    },
  };
}
