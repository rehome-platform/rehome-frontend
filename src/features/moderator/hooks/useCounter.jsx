import React, { useRef, useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";

import { counterService } from "../services/warehouseApi.js";
import { normalizeMemberCodeForCompare } from "../services/counterApi.js";
import { money } from "../components/WarehouseUi.jsx";
import { notifyWarehouseChanged, usePhase2, useResource } from "./warehouseHooks.jsx";
import { listItems, lookupParams, normalizeMemberTasks, Phase2Error } from "../models/warehouseModel.js";
import { useRecentServed } from './useRecentServed.jsx';

export function detectLookupKind(value) {
  const trimmed = String(value || '').trim();
  const compactPhone = trimmed.replace(/[\s.-]+/g, '');
  // Nếu toàn chữ số bắt đầu bằng 0 thì coi là phone, ngược lại memberCode
  return /^0\d+$/.test(compactPhone) ? 'phone' : 'memberCode';
}

export function useCounter() {
  const { identity, setIdentity, scope } = usePhase2();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlMemberCode = searchParams.get('memberCode')?.trim();
  const urlPhone = searchParams.get('phone')?.trim();
  const urlAccountId = searchParams.get('accountId')?.trim();
  const urlRefId = searchParams.get('refId')?.trim();

  const [kind, setKind] = useState('memberCode');
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState(null);
  const [selected, setSelected] = useState(null);
  const [scanner, setScanner] = useState(false);
  const [confirmHandover, setConfirmHandover] = useState(null);
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [handoverFeedback, setHandoverFeedback] = useState(null);
  const [identityVersion, setIdentityVersion] = useState(0);
  const [identityNow, setIdentityNow] = useState(() => Date.now());
  const { recentServed, rememberServed } = useRecentServed(scope);
  const lookupRequestRef = useRef(null);
  const selectionVersionRef = useRef(0);
  const handoverLockRef = useRef(false);

  const memberCodeInputRef = useRef(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useEffect(() => {
    // API 25 accepts memberCode, phone or qrPayload, not accountId.
    const lookupVal = urlMemberCode || urlPhone;
    if (lookupVal && !selectedRef.current && !submitted) {
      const detectedKind = urlMemberCode ? 'memberCode' : 'phone';
      setKind(detectedKind);
      setQuery(lookupVal);
      const request = { params: lookupParams(detectedKind, lookupVal), reopen: true };
      lookupRequestRef.current = request;
      setSubmitted(request);
    }
  }, [urlMemberCode, urlPhone, urlAccountId, submitted]);

  useEffect(() => {
    if (!selected) {
      memberCodeInputRef.current?.focus();
    }
  }, [selected]);

  const results = useResource(async (options) => {
    const members = await counterService.lookup(submitted.params, options);
    if (submitted.reopen && !options.signal.aborted && lookupRequestRef.current === submitted) {
      const items = listItems(members);
      const member = items.find((item) => {
        if (
          submitted.params.memberCode &&
          normalizeMemberCodeForCompare(item.memberCode) ===
            normalizeMemberCodeForCompare(submitted.params.memberCode)
        ) {
          return true;
        }
        if (submitted.params.phone && item.phone === submitted.params.phone) return true;
        if (submitted.params.accountId && (item.memberId === submitted.params.accountId || item.id === submitted.params.accountId)) return true;
        return false;
      }) || (items.length === 1 ? items[0] : null);
      if (!member) throw new Phase2Error('Không tìm thấy Member phù hợp với thông tin đã nhập.', 404);
      choose(member);
    }
    return members;
  }, [submitted], { enabled: !!submitted });

  const tasks = useResource(
    (options) => counterService.tasks(selected.memberId, options),
    [selected?.memberId, identityVersion],
    { enabled: !!selected?.memberId },
  );

  const tasksIdentityFlag =
    tasks.data && !Array.isArray(tasks.data) && typeof tasks.data.identityConfirmed === 'boolean'
      ? tasks.data.identityConfirmed
      : null;
  const tasksExpiresAt =
    tasks.data && !Array.isArray(tasks.data) ? tasks.data.identityExpiresAt || null : null;
  const tasksConfirmedAt =
    tasks.data && !Array.isArray(tasks.data) ? tasks.data.identityConfirmedAt || null : null;
  const tasksConfirmedBy =
    tasks.data && !Array.isArray(tasks.data) ? tasks.data.identityConfirmedBy || null : null;

  const isExpiryValid = (isoValue) => {
    if (!isoValue) return true;
    const ms = Date.parse(isoValue);
    return Number.isFinite(ms) ? ms > identityNow : true;
  };

  // Trạng thái xác nhận danh tính do BE trả về qua GET /counter/members/{id}/tasks (hạn 15 phút),
  // không lưu trên trình duyệt và không suy ra từ lastWarehouseVisit.
  const localConfirmed = Boolean(
    selected &&
    identity?.memberId === selected.memberId &&
    isExpiryValid(identity?.expiresAt),
  );
  const backendConfirmed = Boolean(
    selected &&
    tasksIdentityFlag === true &&
    isExpiryValid(tasksExpiresAt),
  );
  const confirmed =
    tasksIdentityFlag !== null
      ? backendConfirmed
      : localConfirmed;

  // Đồng bộ proof trong bộ nhớ phiên (Phase2Provider) với trạng thái BE trả về sau F5 hoặc confirm.
  useEffect(() => {
    if (!selected?.memberId || tasksIdentityFlag === null) return;
    if (backendConfirmed) {
      setIdentity((prev) => {
        if (
          prev?.memberId === selected.memberId &&
          prev?.expiresAt === tasksExpiresAt &&
          prev?.confirmedAt === tasksConfirmedAt
        ) {
          return prev;
        }
        return {
          memberId: selected.memberId,
          accountId: selected.memberId,
          memberCode: selected.memberCode,
          fullName: selected.fullName || selected.name,
          phone: selected.phone,
          warehouseId: scope?.warehouseId || null,
          identityToken: prev?.memberId === selected.memberId && prev?.identityToken
            ? prev.identityToken
            : `be-identity-${selected.memberId}`,
          confirmedAt: tasksConfirmedAt,
          expiresAt: tasksExpiresAt,
          confirmedBy: tasksConfirmedBy,
        };
      });
    } else if (tasksIdentityFlag === false) {
      setIdentity((prev) => (prev?.memberId === selected.memberId ? null : prev));
    }
  }, [selected?.memberId, selected?.memberCode, selected?.fullName, selected?.name, selected?.phone, scope?.warehouseId, tasksIdentityFlag, backendConfirmed, tasksConfirmedAt, tasksExpiresAt, tasksConfirmedBy, setIdentity]);

  // Tự động hết hạn phiên xác nhận đúng thời điểm identityExpiresAt do BE cấp
  useEffect(() => {
    const activeExpiry = tasksIdentityFlag === true ? tasksExpiresAt : identity?.expiresAt;
    if (!confirmed || !activeExpiry) return undefined;
    const expiresMs = Date.parse(activeExpiry);
    if (!Number.isFinite(expiresMs)) return undefined;
    const remainingMs = expiresMs - Date.now();
    if (remainingMs <= 0) {
      setIdentityNow(Date.now());
      setIdentity((prev) => (prev?.memberId === selected?.memberId ? null : prev));
      return undefined;
    }
    const timer = setTimeout(() => {
      setIdentityNow(Date.now());
      setIdentity((prev) => (prev?.memberId === selected?.memberId ? null : prev));
    }, Math.min(remainingMs + 250, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [confirmed, tasksIdentityFlag, tasksExpiresAt, identity?.expiresAt, selected?.memberId, setIdentity]);

  const clearUrlMemberParams = () => {
    setSearchParams((prev) => {
      if (!prev.has('memberCode') && !prev.has('phone') && !prev.has('accountId') && !prev.has('refId')) {
        return prev;
      }
      const next = new URLSearchParams(prev);
      next.delete('memberCode');
      next.delete('phone');
      next.delete('accountId');
      next.delete('refId');
      return next;
    }, { replace: true });
  };

  const reset = () => {
    selectionVersionRef.current += 1;
    lookupRequestRef.current = null;
    selectedRef.current = null;
    setSelected(null);
    setIdentity(null);
    setSubmitted(null);
    setConfirmHandover(null);
    setHandoverFeedback(null);
    results.clearActionError();
    clearUrlMemberParams();
  };

  const executeLookup = (lookupKind, value) => {
    reset();
    const request = { params: lookupParams(lookupKind, value), reopen: false };
    lookupRequestRef.current = request;
    setSubmitted(request);
  };

  const reopen = (member) => {
    if (results.loading) return;
    reset();
    const request = { params: lookupParams('memberCode', member.memberCode), reopen: true };
    lookupRequestRef.current = request;
    setSubmitted(request);
    setKind('memberCode');
    setQuery(member.memberCode);
  };

  const handleFormSubmit = (event) => {
    event?.preventDefault?.();
    const trimmed = query.trim();
    if (trimmed) {
      const detectedKind = detectLookupKind(trimmed);
      setKind(detectedKind);
      const lookupValue =
        detectedKind === 'phone' ? trimmed.replace(/[\s.-]+/g, '') : trimmed;
      executeLookup(detectedKind, lookupValue);
    }
  };

  const choose = (member) => {
    selectionVersionRef.current += 1;
    lookupRequestRef.current = null;
    selectedRef.current = member;
    setIdentityNow(Date.now());
    setIdentity(null);
    setSelected(member);
    setConfirmHandover(null);
    setHandoverFeedback(null);
    results.clearActionError();
    if (member?.memberCode) {
      setSearchParams((prev) => {
        if (prev.get('memberCode') === member.memberCode) return prev;
        const next = new URLSearchParams(prev);
        next.set('memberCode', member.memberCode);
        next.delete('phone');
        return next;
      }, { replace: true });
    }
  };

  const confirmIdentity = () => {
    const member = selectedRef.current;
    const version = selectionVersionRef.current;
    if (!member?.memberId) return;
    return results.mutate((options) => counterService.confirm(member.memberId, options), {
      onSuccess: (proof) => {
        if (selectionVersionRef.current !== version || proof?.memberId !== member.memberId) return;
        setIdentityNow(Date.now());
        setIdentity({
          ...proof,
          memberCode: member.memberCode,
          fullName: member.fullName || member.name,
          phone: member.phone,
          warehouseId: scope?.warehouseId || null,
        });
        setIdentityVersion((v) => v + 1);
        rememberServed(member);
      },
    });
  };

  const executeHandover = async (item, context) => {
    if (handoverLockRef.current) return;
    handoverLockRef.current = true;
    setHandoverLoading(true);
    setHandoverFeedback(null);
    try {
      await counterService.handover({
        accountId: selected.memberId,
        refId: item.refId || item.productId || item.returnId || item.id,
        context,
      });
      setHandoverFeedback({
        type: 'success',
        message: `Đã bàn giao thành công. Đã hoàn tất bàn giao "${item.productName || item.itemName || item.name || item.productId || 'sản phẩm'}" cho khách hàng!`,
      });
      rememberServed(selected, `Bàn giao hàng · ${new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}`);
      setConfirmHandover(null);
      notifyWarehouseChanged(['queue:', 'inventory:', 'end-of-term:', 'returns:', 'history:']);
      tasks.refresh();
    } catch (err) {
      const unpaidFeeMessage =
        item?.feeCharged > 0
          ? `Member chưa trả phí rút hàng ${money(item.feeCharged)}. Nhắc Member trả trên app ReHome (Ví hoặc VNPay), trả xong bấm Tải lại để bàn giao.`
          : err.message ||
            'Member chưa trả phí rút hàng. Nhắc Member trả trên app ReHome (Ví hoặc VNPay), trả xong bấm Tải lại để bàn giao.';
      setHandoverFeedback({
        type: 'error',
        message:
          err.code === 'COUNTER_IDENTITY_NOT_CONFIRMED'
            ? 'Phiên xác nhận danh tính đã hết hạn hoặc chưa được xác nhận. Vui lòng đối chiếu lại danh tính khách hàng.'
            : err.code === 'WITHDRAWAL_FEE_NOT_PAID'
              ? unpaidFeeMessage
              : (err.message || 'Không thể thực hiện bàn giao.'),
      });
      if (err.code === 'COUNTER_IDENTITY_NOT_CONFIRMED') {
        setIdentity(null);
        setIdentityVersion((v) => v + 1);
      }
      setConfirmHandover(null);
    } finally {
      handoverLockRef.current = false;
      setHandoverLoading(false);
    }
  };

  const resultList = listItems(results.data);
  const taskGroups = normalizeMemberTasks(tasks.data);
  const identityExpiresAt = tasksIdentityFlag === true ? tasksExpiresAt : identity?.expiresAt || null;

  useEffect(() => {
    if (!confirmHandover || confirmHandover.context !== 'ITEM_WITHDRAWAL') return;
    const currentId = confirmHandover.item?.id || confirmHandover.item?.refId;
    const currentProductId = confirmHandover.item?.productId;
    const updated = taskGroups.pendingWithdrawals.find(
      (w) =>
        (currentId && (w.id === currentId || w.refId === currentId)) ||
        (currentProductId && w.productId === currentProductId),
    );
    if (!updated) return;
    const prev = confirmHandover.item;
    if (
      Boolean(prev?.feePaid) !== Boolean(updated.feePaid) ||
      (prev?.feePaidAt ?? null) !== (updated.feePaidAt ?? null) ||
      Number(prev?.feeCharged ?? 0) !== Number(updated.feeCharged ?? 0)
    ) {
      setConfirmHandover((cur) => (cur ? { ...cur, item: updated } : cur));
    }
  }, [tasks.data, confirmHandover]);

    return {
    selected,
    needsMemberLookup: Boolean(urlAccountId && !urlMemberCode && !urlPhone && !selected && !submitted),
    confirmed,
    identityExpiresAt,
    reset,
    results,
    handleFormSubmit,
    kind,
    setKind,
    memberCodeInputRef,
    query,
    setQuery,
    setScanner,
    selectedRef,
    setIdentity,
    handoverFeedback,
    setHandoverFeedback,
    taskGroups,
    tasks,
    setConfirmHandover,
    submitted,
    resultList,
    choose,
    recentServed,
    reopen,
    scanner,
    executeLookup,
    confirmHandover,
    handoverLoading,
    executeHandover,
      activeRefId: urlRefId,
    sections: {
      CounterLookupForm: { handleFormSubmit, kind, setKind, memberCodeInputRef, query, setQuery, setScanner },
      CounterIdentityPanel: { selected, results, confirmed, confirmIdentity, reset },
      CounterMemberResults: { submitted, results, resultList, selected, choose },
      CounterHandoverDialog: {
        confirmHandover,
        selected,
        handoverLoading,
        setConfirmHandover,
        executeHandover,
        onRefreshTasks: tasks.refresh,
        tasksLoading: tasks.loading,
      },
    },
  };
}
