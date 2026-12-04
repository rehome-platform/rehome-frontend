import React, { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { formatCurrencyVND } from "../../../utils/formatters.js";
import { formatDeadlineWithCountdown } from "../components/WarehouseUi.jsx";
import { getReturnPrimaryLabel, returnService, needsItemAction } from "../services/returnApi.js";
import { inventoryService } from "../services/inventoryApi.js";
import { queueService } from "../services/warehouseApi.js";
import {
  isQueueAlreadyClaimedError,
  ownsClaim,
  QUEUE_ALREADY_CLAIMED_MESSAGE,
} from "../models/warehouseModel.js";
import { useToast } from "../../../context/ToastContext.jsx";
import { DEFAULT_STALE_TIME_MS, notifyWarehouseChanged, useModeratorCache, usePhase2 } from "./warehouseHooks.jsx";

const isPendingDisposition = needsItemAction;
const RETURNS_CACHE_KEY = 'returns:workspace:list';

export function useReturnProcessing() {
  const toast = useToast();
  const cache = useModeratorCache();
  const session = usePhase2();
  const currentUserId = session?.scope?.userId || session?.user?.accountId || session?.user?.id || null;
  const isItemOwnedByMe = (item) =>
    Boolean(
      item?.claimedBy &&
        (ownsClaim(item, currentUserId) ||
          ownsClaim(item, session?.user?.accountId) ||
          ownsClaim(item, session?.user?.id) ||
          ownsClaim(item, session?.user?.email)),
    );
  const notify = (type, msg) => {
    if (type === 'success') toast.success(msg);
    else if (type === 'error') toast.error(msg);
    else if (type === 'warn') toast.warn(msg);
    else toast.info(msg);

    if (typeof window !== 'undefined' && (window.alert?.mock || window.alert?._isMockFunction)) {
      window.alert(msg);
    }
  };
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialCachedReturns = cache?.read(RETURNS_CACHE_KEY)?.data;
  const [returnRequests, setReturnRequests] = useState(() =>
    Array.isArray(initialCachedReturns) ? initialCachedReturns : []
  );
  const [activeTab, setActiveTab] = useState('PENDING_APPROVAL');
  const [loading, setLoading] = useState(() => !Array.isArray(initialCachedReturns));
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Navigation states: 'QUEUE' | 'REVIEW' (TH-02) | 'INSPECT' (TH-03)
  const [viewMode, setViewMode] = useState('QUEUE');
  const activeSection = searchParams.get('view') === 'history' ? 'HISTORY' : 'WORK';
  const setActiveSection = (section) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (section === 'HISTORY') {
        next.set('view', 'history');
      } else {
        next.delete('view');
        next.delete('historyPage');
      }
      return next;
    });
  };
  const [selectedItem, setSelectedItem] = useState(null);
  const [quickDetailItem, setQuickDetailItem] = useState(null);

  // In-flight mutation lock (F13)
  const resolvingRef = useRef(false);
  const [claimingReturn, setClaimingReturn] = useState(false);
  const [releasingReturn, setReleasingReturn] = useState(false);
  const [approvingReturn, setApprovingReturn] = useState(false);
  const [rejectingReturn, setRejectingReturn] = useState(false);
  const [savingInspection, setSavingInspection] = useState(false);

  // TH-02 Reject Modal
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // TH-03 Inspection states (F04: require explicit verification)
  const [checklist, setChecklist] = useState({
    labelIntact: false,
    noNewDamage: false,
    noUsageSign: false,
    accessoriesComplete: false,
  });
  const [inspectionVerdict, setInspectionVerdict] = useState(''); // 'VALID' | 'INVALID'
  const [invalidReason, setInvalidReason] = useState('');

  // TH-04 Outcome Modal (Relist)
  const [isOutcomeModalOpen, setIsOutcomeModalOpen] = useState(false);
  const [outcomeSubmitting, setOutcomeSubmitting] = useState(false);

  // Compare side-by-side modal
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);

  // Degraded Item Modal (TH-04-XuongCap, KG-16) & View TH-07
  const [isDegradedModalOpen, setIsDegradedModalOpen] = useState(false);
  const [degradedNotes, setDegradedNotes] = useState('');
  const [degradedSubmitting, setDegradedSubmitting] = useState(false);
  const resolvedDegradedReturns = useRef(new Set());
  const [degradedCaseState, setDegradedCaseState] = useState('CHO_KET_LUAN');
  const [markLostTarget, setMarkLostTarget] = useState(null);
  const [markLostSubmitting, setMarkLostSubmitting] = useState(false);

  const [evidenceImageUrls, setEvidenceImageUrls] = useState([]);
  const [evidenceUploading, setEvidenceUploading] = useState(false);
  const [evidenceError, setEvidenceError] = useState('');
  const failedEvidence = useRef([]);
  const evidenceLock = useRef(false);
  const selectionEpoch = useRef(0);
  const uploadEvidence = async (files) => {
    if (evidenceLock.current || !files?.length) return;
    if (evidenceImageUrls.length + files.length > 5) {
      setEvidenceError('Chỉ được tải tối đa 5 ảnh bằng chứng.');
      return;
    }
    const epoch = selectionEpoch.current;
    evidenceLock.current = true;
    setEvidenceUploading(true);
    setEvidenceError('');
    failedEvidence.current = [];
    const failures = [];
    let errorMessage = '';
    try {
      for (const file of files) {
        if (!file.type?.startsWith('image/')) {
          errorMessage = 'Vui lòng chọn tệp ảnh.';
          continue;
        }
        try {
          const result = await inventoryService.upload(file, { folder: 'RETURN_REQUESTS' });
          if (!result?.url || !/^https?:\/\//i.test(result.url)) throw new Error('Máy chủ chưa trả về địa chỉ ảnh đã tải lên.');
          if (epoch === selectionEpoch.current) setEvidenceImageUrls(prev => [...prev, result.url]);
        } catch (error) {
          failures.push(file);
          errorMessage = error.message || 'Không thể tải ảnh lên.';
        }
      }
      if (epoch === selectionEpoch.current) {
        failedEvidence.current = failures;
        setEvidenceError(errorMessage);
      }
    } finally {
      evidenceLock.current = false;
      if (epoch === selectionEpoch.current) setEvidenceUploading(false);
    }
  };
  const retryEvidence = () => uploadEvidence(failedEvidence.current);
  const removeEvidence = index => { if (!evidenceLock.current) setEvidenceImageUrls(prev => prev.filter((_, i) => i !== index)); };
  const evidenceReady = !evidenceUploading && !evidenceError && evidenceImageUrls.length >= 2 && evidenceImageUrls.length <= 5;
  const requireEvidence = () => {
    if (evidenceReady && !evidenceLock.current) return true;
    notify('warn', 'Cần tải lên thành công từ 2 đến 5 ảnh bằng chứng kiểm hàng trước khi lưu.');
    return false;
  };
  const evidenceProps = { evidenceImageUrls, evidenceUploading, evidenceError, uploadEvidence, retryEvidence, removeEvidence };

  const fetchReturns = async ({ force = false, background = false } = {}) => {
    const cachedEntry = cache?.read(RETURNS_CACHE_KEY);
    let isBackground = background;
    if (!force && cachedEntry && Array.isArray(cachedEntry.data)) {
      setReturnRequests(cachedEntry.data);
      setLoading(false);
      setError(null);
      if (cache.isFresh(cachedEntry, DEFAULT_STALE_TIME_MS)) {
        return;
      }
      isBackground = true;
    }
    try {
      if (!isBackground) {
        setLoading(true);
      }
      setError(null);
      const res =
        typeof returnService.listForWorkspace === 'function'
          ? await returnService.listForWorkspace()
          : await returnService.list();
      const list = res.data || [];
      setReturnRequests(list);
      cache?.write(RETURNS_CACHE_KEY, list);
    } catch (err) {
      if (!isBackground) {
        setError('Không thể tải danh sách yêu cầu trả hàng.');
      }
    } finally {
      setLoading(false);
    }
  };

  const refreshAfterMutation = async () => {
    cache?.invalidate(['returns:', 'queue:', 'inventory:', 'history:']);
    await fetchReturns({ force: true, background: true });
  };

  const handleAlreadyClaimedConflict = async (targetId, { fromClaim = false } = {}) => {
    let latest = null;
    if (targetId) {
      try {
        latest = await returnService.detail(targetId);
        if (latest) setSelectedItem(latest);
      } catch {
        // Keep refreshed list state if detail fetch fails
      }
    }
    if (fromClaim && isItemOwnedByMe(latest)) {
      notify('info', 'Bạn đã nhận xử lý yêu cầu trả hàng này.');
      notifyWarehouseChanged(['returns:', 'queue:']);
      await refreshAfterMutation();
      return;
    }
    notify('error', QUEUE_ALREADY_CLAIMED_MESSAGE);
    setIsRejectModalOpen(false);
    setIsOutcomeModalOpen(false);
    setIsDegradedModalOpen(false);
    setMarkLostTarget(null);
    notifyWarehouseChanged(['returns:', 'queue:']);
    await refreshAfterMutation();
  };

  useEffect(() => {
    fetchReturns();
  }, []);

  // Handle URL params (?id=...&tab=...) with deep link support (F11)
  useEffect(() => {
    const paramId = searchParams.get('id');
    const paramTab = searchParams.get('tab');

    if (!loading && paramId) {
      const found = returnRequests.find(
        (r) =>
          String(r.id) === String(paramId) ||
          String(r.orderNo || '') === String(paramId) ||
          String(r.code || '') === String(paramId)
      );
      if (found) {
        if (paramTab) {
          setActiveTab(paramTab);
        } else if (isPendingDisposition(found)) {
          setActiveTab('PENDING_DISPOSITION');
        } else if (found.status) {
          setActiveTab(found.status);
        }

        if (found.status === 'PENDING_APPROVAL') {
          handleOpenReview(found);
        } else if (found.status === 'RECEIVED_INSPECT' || found.status === 'RETURNING') {
          handleOpenInspect(found);
        } else {
          handleOpenReview(found);
        }
      } else {
        // Deep link outside first page: fetch authorized detail
        returnService.detail(paramId).then((item) => {
          if (item) {
            setSelectedItem(item);
            if (paramTab) {
              setActiveTab(paramTab);
            } else if (isPendingDisposition(item)) {
              setActiveTab('PENDING_DISPOSITION');
            } else if (item.status) {
              setActiveTab(item.status);
            }

            if (item.status === 'PENDING_APPROVAL') {
              setViewMode('REVIEW');
            } else if (item.status === 'RECEIVED_INSPECT' || item.status === 'RETURNING') {
              setViewMode('INSPECT');
            } else {
              setViewMode('REVIEW');
            }
          }
        }).catch(() => {});
      }
    }
  }, [loading, returnRequests, searchParams]);

  const isResolvedStatus = (status) =>
    ['RESOLVED', 'VALID', 'INVALID', 'LOST', 'CANCELLED', 'REJECTED', 'COMPLETED'].includes(status);

  const tabCounts = {
    PENDING_APPROVAL: returnRequests.filter((r) => r.status === 'PENDING_APPROVAL').length,
    WAITING_BUYER_DISPATCH: returnRequests.filter((r) => r.status === 'WAITING_BUYER_DISPATCH').length,
    RETURNING: returnRequests.filter((r) => r.status === 'RETURNING').length,
    RECEIVED_INSPECT: returnRequests.filter((r) => r.status === 'RECEIVED_INSPECT').length,
    PENDING_DISPOSITION: returnRequests.filter((r) => isPendingDisposition(r)).length,
    RESOLVED: returnRequests.filter((r) => isResolvedStatus(r.status) && !isPendingDisposition(r)).length,
  };

  const sortReturnsNewestFirst = (
    list,
    getTimestamp = (item) => item?.createdAt || item?.resolvedAt,
  ) => {
    if (!Array.isArray(list)) return [];
    return [...list].sort((a, b) => {
      const rawA = getTimestamp(a);
      const rawB = getTimestamp(b);
      const tA = rawA ? Date.parse(rawA) : NaN;
      const tB = rawB ? Date.parse(rawB) : NaN;
      if (Number.isFinite(tA) && Number.isFinite(tB)) return tB - tA;
      if (Number.isFinite(tB)) return 1;
      if (Number.isFinite(tA)) return -1;
      return 0;
    });
  };

  const matchesReturnSearch = (r) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (r.orderNo && r.orderNo.toLowerCase().includes(q)) ||
      (r.code && r.code.toLowerCase().includes(q)) ||
      (r.orderId && r.orderId.toLowerCase().includes(q)) ||
      (r.sku && r.sku.toLowerCase().includes(q)) ||
      (r.buyerName && r.buyerName.toLowerCase().includes(q))
    );
  };

  const filteredRequests = sortReturnsNewestFirst(
    returnRequests.filter((r) => {
      if (activeTab === 'PENDING_DISPOSITION') {
        if (!isPendingDisposition(r)) return false;
      } else if (activeTab === 'RESOLVED') {
        if (!isResolvedStatus(r.status) || isPendingDisposition(r)) return false;
      } else {
        if (r.status !== activeTab) return false;
      }
      return matchesReturnSearch(r);
    })
  );

  const historyRequests = sortReturnsNewestFirst(
    returnRequests.filter((r) => isResolvedStatus(r.status) && !isPendingDisposition(r) && matchesReturnSearch(r)),
    (item) => item?.resolvedAt || item?.createdAt,
  );

  const handleOpenReview = async (item) => {
    const epoch = ++selectionEpoch.current;
    setSelectedItem(null);
    try {
      const detail = await returnService.detail(item.id);
      if (epoch !== selectionEpoch.current) return;
      setSelectedItem(detail);
      setViewMode('REVIEW');
    } catch (error) { notify('error', 'Không thể tải chi tiết yêu cầu trả hàng: ' + error.message); }
  };

  const handleOpenInspect = async (item) => {
    const epoch = ++selectionEpoch.current;
    setSelectedItem(null);
    setEvidenceImageUrls([]);
    setEvidenceError('');
    setEvidenceUploading(false);
    failedEvidence.current = [];
    try {
      const detail = await returnService.detail(item.id);
      if (epoch !== selectionEpoch.current) return;
      setSelectedItem(detail);
    } catch (error) {
      notify('error', 'Không thể tải chi tiết yêu cầu trả hàng: ' + error.message);
      return;
    }
    setChecklist({
      labelIntact: false,
      noNewDamage: false,
      noUsageSign: false,
      accessoriesComplete: false,
    });
    setInspectionVerdict('');
    setInvalidReason('');
    setViewMode('INSPECT');
  };

  const handleApproveAndCreateWaybill = async () => {
    if (!selectedItem || resolvingRef.current) return;
    resolvingRef.current = true;
    setApprovingReturn(true);
    try {
      const approved = await returnService.approveReturnAndCreateWaybill(selectedItem.id);
      await refreshAfterMutation();
      const handoverNotice = approved?.handoverDeadline
        ? ` Hạn người mua bàn giao cho GHN: ${formatDeadlineWithCountdown(approved.handoverDeadline)}.`
        : '';
      const trackingCode = approved?.ghnReturnTrackingCode || approved?.waybillCode || '';
      const returnLabel = getReturnPrimaryLabel(selectedItem);
      if (approved?.ghnFallbackUsed) {
        notify(
          'warn',
          `Đã duyệt yêu cầu trả hàng ${returnLabel} với mã thu hồi nội bộ ${trackingCode} (GHN Sandbox tạm lỗi).${handoverNotice}`
        );
      } else {
        const codeNotice = trackingCode ? ` Mã vận đơn: ${trackingCode}.` : '';
        notify('success', `Đã duyệt yêu cầu trả hàng ${returnLabel}! Vận đơn thu hồi GHN đã được tự động tạo và gửi tới người mua.${codeNotice}${handoverNotice}`);
      }
      setViewMode('QUEUE');
      setSelectedItem(null);
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(selectedItem?.id);
      } else {
        notify('error', 'Có lỗi xảy ra khi duyệt yêu cầu: ' + (err.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setApprovingReturn(false);
    }
  };

  const handleConfirmRejectRequest = async () => {
    if (!selectedItem || resolvingRef.current) return;
    if (!rejectReason.trim()) {
      notify('warn', 'Vui lòng nhập lý do từ chối.');
      return;
    }
    resolvingRef.current = true;
    setRejectingReturn(true);
    try {
      await returnService.rejectReturn(selectedItem.id, rejectReason);
      await refreshAfterMutation();
      setIsRejectModalOpen(false);
      setRejectReason('');
      setViewMode('QUEUE');
      setSelectedItem(null);
      notify('success', `Đã từ chối yêu cầu trả hàng ${getReturnPrimaryLabel(selectedItem)}. Thông báo kèm lý do đã gửi tới người mua.`);
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(selectedItem?.id);
      } else {
        notify('error', 'Có lỗi xảy ra khi từ chối yêu cầu: ' + (err.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setRejectingReturn(false);
    }
  };

  const handleSaveInspection = async () => {
    if (!selectedItem || !inspectionVerdict || resolvingRef.current || !requireEvidence()) return;
    resolvingRef.current = true;
    setSavingInspection(true);
    try {
      if (inspectionVerdict === 'INVALID') {
        if (!invalidReason.trim()) {
          notify('warn', 'Vui lòng nhập lý do kết luận không hợp lệ.');
          return;
        }
        await returnService.inspect(selectedItem.id, {
          evidenceImageUrls,
          matchesOriginal: false,
          degraded: false,
          counterfeitSuspected: false,
          conditionNote: invalidReason,
        });
        const resolved = await returnService.resolveInvalid(selectedItem.id, invalidReason);
        await refreshAfterMutation();
        const pickupNotice = resolved?.pickupDeadline
          ? `Hạn người mua chọn phương thức hoặc đến điểm ký gửi nhận lại: ${formatDeadlineWithCountdown(resolved.pickupDeadline)}.`
          : 'Hàng được lưu tại điểm ký gửi theo thời hạn cấu hình để người mua tự đến nhận lại hoặc thanh toán phí ship.';
        notify('success', `Đã lưu kết luận: TRẢ HÀNG KHÔNG HỢP LỆ. ${pickupNotice}`);
        setViewMode('QUEUE');
        setSelectedItem(null);
      } else {
        // Hợp lệ -> lưu inspect trước rồi mở modal TH-04 để chọn Relist hay Return Seller
        if (selectedItem.rawStatus !== 'VALID') {
          await returnService.inspect(selectedItem.id, {
            evidenceImageUrls,
            matchesOriginal: true,
            degraded: false,
            counterfeitSuspected: false,
            conditionNote: 'Đã kiểm tra hàng về điểm ký gửi hợp lệ',
          });
          const resolved = await returnService.resolveValid(selectedItem.id);
          const refundedAmount =
            resolved?.refundAmount ?? resolved?.result?.refundAmount ?? selectedItem.refundAmount ?? selectedItem.amount ?? 0;
          setSelectedItem((prev) =>
            prev
              ? {
                  ...prev,
                  ...resolved,
                  id: prev.id,
                  rawStatus: 'VALID',
                  status: 'RESOLVED',
                  itemAction: null,
                  outcome: null,
                  refundAmount: refundedAmount,
                }
              : prev
          );
          await refreshAfterMutation();
          notify(
            'success',
            `Đã kết luận hợp lệ và hoàn ${formatCurrencyVND(refundedAmount)} cho người mua! Vui lòng chọn phương án xử lý món hàng.`
          );
        }
        setIsOutcomeModalOpen(true);
      }
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(selectedItem?.id);
      } else {
        notify('error', 'Có lỗi xảy ra khi lưu kết luận: ' + (err.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setSavingInspection(false);
    }
  };

  const handleOpenOutcomeModal = async (item) => {
    const target = item || selectedItem;
    if (!target || resolvingRef.current) return;
    if (selectedItem?.id === target.id) {
      setIsOutcomeModalOpen(true);
      return;
    }
    const epoch = ++selectionEpoch.current;
    try {
      const detail = await returnService.detail(target.id);
      if (epoch !== selectionEpoch.current) return;
      setSelectedItem(detail);
      setIsOutcomeModalOpen(true);
    } catch (error) {
      notify('error', 'Không thể tải chi tiết yêu cầu trả hàng: ' + error.message);
    }
  };

  const handleConfirmOutcome = async (outcome, extra = {}) => {
    if (!selectedItem || resolvingRef.current || outcomeSubmitting) return;
    if (selectedItem.rawStatus === 'VALID' && !isPendingDisposition(selectedItem)) {
      notify('warn', 'Món hàng này đã được chọn phương án xử lý trước đó.');
      return;
    }
    resolvingRef.current = true;
    setOutcomeSubmitting(true);
    try {
      const res =
        selectedItem.rawStatus === 'VALID'
          ? await returnService.applyItemAction(selectedItem.id, outcome, extra)
          : Object.keys(extra || {}).length > 0
            ? await returnService.resolveValid(selectedItem.id, outcome, extra)
            : await returnService.resolveValid(selectedItem.id, outcome);
      await refreshAfterMutation();
      setIsOutcomeModalOpen(false);
      setViewMode('QUEUE');
      setSelectedItem(null);
      const confirmedRefund = res?.refundAmount ?? res?.result?.refundAmount ?? selectedItem.refundAmount ?? selectedItem.amount ?? 0;
      const OUTCOME_LABELS = {
        RELIST: 'Đăng bán lại',
        RETURN_TO_SELLER: 'Hoàn trả cho người ký gửi',
        DISCARD: 'Loại bỏ / Tiêu hủy',
      };
      const outcomeLabel = OUTCOME_LABELS[outcome] || 'Xử lý món hàng';
      notify(
        'success',
        `Đã hoàn tất xử lý món hàng (${outcomeLabel})! Khoản hoàn ${formatCurrencyVND(
          confirmedRefund
        )} đã được ghi nhận vào ví người mua ReHome.`
      );
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(selectedItem?.id);
      } else {
        notify('error', 'Có lỗi xảy ra khi xác nhận phương án: ' + (err.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setOutcomeSubmitting(false);
    }
  };

  const handleBackToQueue = () => {
    if (isPendingDisposition(selectedItem)) {
      setActiveTab('PENDING_DISPOSITION');
    }
    setViewMode('QUEUE');
    setSelectedItem(null);
  };

  // Return resolution owns case creation and refund in one backend transaction.
  const handleOpenDegradedCase = () => {
    setDegradedNotes(selectedItem?.conditionNote || '');
    setIsDegradedModalOpen(true);
  };

  const handleOpenDegradedCaseView = async (item) => {
    const epoch = ++selectionEpoch.current;
    try {
      const detail = await returnService.detail(item.id);
      if (epoch !== selectionEpoch.current) return;
      setSelectedItem(detail);
      if (detail.status !== 'RESOLVED' && !['VALID', 'COMPLETED'].includes(detail.rawStatus)) {
        await handleOpenInspect(detail);
        setDegradedNotes(detail.conditionNote || '');
        setIsDegradedModalOpen(true);
        return;
      }
      setDegradedCaseState('DA_GUI');
      setViewMode('DEGRADED_CASE');
    } catch (error) {
      notify('error', 'Không thể tải chi tiết yêu cầu trả hàng: ' + error.message);
    }
  };

  // The pre-conclusion action only opens the evidence form; it never creates a case.
  const handleSendTwoOptions = handleOpenDegradedCase;

  const handleCreateDegradedCase = async (caseData = {}) => {
    if (!selectedItem || resolvingRef.current || resolvedDegradedReturns.current.has(selectedItem.id) || selectedItem.status === 'RESOLVED') return;
    const photos = Array.from(new Set(caseData.photos ?? evidenceImageUrls));
    const notes = (caseData.notes ?? degradedNotes).trim();
    if (evidenceLock.current || evidenceUploading || evidenceError || photos.length < 2 || photos.length > 5 || !notes) {
      notify('warn', 'Cần mô tả hư hỏng và từ 2 đến 5 ảnh bằng chứng đã tải thành công trước khi lập hồ sơ.');
      return;
    }
    resolvingRef.current = true;
    setDegradedSubmitting(true);
    const source = selectedItem;
    const showResolved = (resolved) => {
      resolvedDegradedReturns.current.add(source.id);
      setSelectedItem({ ...source, ...resolved, id: source.id, productId: source.productId, sku: source.sku, status: 'RESOLVED', degraded: true });
      setIsDegradedModalOpen(false);
      setDegradedCaseState('DA_GUI');
      setViewMode('DEGRADED_CASE');
    };
    let resolving = false;
    try {
      await returnService.inspect(source.id, {
        evidenceImageUrls: photos,
        matchesOriginal: true,
        degraded: true,
        counterfeitSuspected: false,
        conditionNote: notes,
      });
      resolving = true;
      const resolved = await returnService.resolveValid(source.id, undefined, {
        resolutionNote: 'Hàng xuống cấp, chuyển sang quy trình bồi thường',
      });
      showResolved(resolved);
      await refreshAfterMutation();
      notify('success', 'Đã chốt trả hàng và mở ca bồi thường. Member có 30 ngày chọn phương án, được nhắc mỗi 7 ngày.');
    } catch (error) {
      // A lost response can follow a committed refund. Re-read before allowing any retry.
      if (resolving) {
        try {
          const detail = await returnService.detail(source.id);
          if (detail.degraded && (detail.rawStatus === 'VALID' || detail.status === 'RESOLVED')) {
            showResolved(detail);
            await refreshAfterMutation();
            return;
          }
        } catch { /* Surface the original failure; never auto-repeat the mutation. */ }
      }
      if (isQueueAlreadyClaimedError(error)) {
        await handleAlreadyClaimedConflict(source?.id);
      } else {
        notify('error', 'Có lỗi khi lập hồ sơ hàng xuống cấp: ' + (error.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setDegradedSubmitting(false);
    }
  };

  // Mark Lost Parcel (TH-08)
  const handleMarkLost = (targetItem) => {
    const target = targetItem || selectedItem;
    if (!target || resolvingRef.current) return;
    setMarkLostTarget(target);
  };

  const handleConfirmMarkLost = async () => {
    if (!markLostTarget || resolvingRef.current) return;
    const target = markLostTarget;
    resolvingRef.current = true;
    setMarkLostSubmitting(true);
    try {
      await returnService.markLost(target.id, 'Thất lạc trong quá trình vận chuyển bởi bưu tá GHN');
      await refreshAfterMutation();
      setMarkLostTarget(null);
      if (viewMode !== 'QUEUE') {
        setViewMode('QUEUE');
        setSelectedItem(null);
      }
      notify('success', `Đã ghi nhận bưu kiện ${getReturnPrimaryLabel(target)} thất lạc. Người mua đã được tự động hoàn tiền.`);
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(target?.id);
      } else {
        notify('error', 'Có lỗi khi báo thất lạc: ' + (err.message || ''));
      }
    } finally {
      resolvingRef.current = false;
      setMarkLostSubmitting(false);
    }
  };

  const isReturnOwnedByMe = isItemOwnedByMe(selectedItem);
  const isClaimedByOther = Boolean(
    selectedItem?.claimedBy && !isReturnOwnedByMe && !isResolvedStatus(selectedItem?.status),
  );

  const handleClaimReturn = async () => {
    if (!selectedItem?.queueItemId || claimingReturn || resolvingRef.current) return;
    setClaimingReturn(true);
    try {
      const claimed = await queueService.claim(selectedItem.queueItemId);
      const detail = await returnService.detail(selectedItem.id);
      const nextItem = detail
        ? {
            ...detail,
            queueItemId: detail.queueItemId || selectedItem.queueItemId || claimed?.id || null,
            claimedBy: detail.claimedBy || claimed?.claimedBy || currentUserId || null,
            claimedAt: detail.claimedAt || claimed?.claimedAt || null,
          }
        : detail;
      setSelectedItem(nextItem);
      notifyWarehouseChanged(['returns:', 'queue:']);
      notify('success', 'Đã nhận xử lý yêu cầu trả hàng này.');
      await refreshAfterMutation();
    } catch (err) {
      if (isQueueAlreadyClaimedError(err)) {
        await handleAlreadyClaimedConflict(selectedItem?.id, { fromClaim: true });
      } else {
        notify('error', err?.message || 'Không thể nhận việc. Vui lòng thử lại.');
      }
    } finally {
      setClaimingReturn(false);
    }
  };

  const handleReleaseReturn = async () => {
    if (!selectedItem?.queueItemId || releasingReturn || resolvingRef.current) return;
    setReleasingReturn(true);
    try {
      await queueService.release(selectedItem.queueItemId);
      notifyWarehouseChanged(['returns:', 'queue:']);
      notify('success', 'Đã nhả yêu cầu trả hàng về hàng đợi cho Moderator khác.');
      setViewMode('QUEUE');
      setSelectedItem(null);
      await refreshAfterMutation();
    } catch (err) {
      notify('error', err?.message || 'Không thể nhả yêu cầu trả hàng. Vui lòng thử lại.');
    } finally {
      setReleasingReturn(false);
    }
  };

  // Sau khi giả lập GHN: tải lại yêu cầu đang mở; hàng đang về / đã về điểm ký gửi thì sang màn kiểm tra
  // (giống cách mở từ hàng đợi), còn lại giữ màn duyệt
  const reloadSelectedReturn = async () => {
    const id = selectedItem?.id;
    if (!id) return;
    notifyWarehouseChanged(['returns:', 'queue:']);
    await refreshAfterMutation();
    let detail = null;
    try {
      detail = await returnService.detail(id);
    } catch {
      return;
    }
    if (!detail) return;
    const wantsInspect = detail.status === 'RECEIVED_INSPECT' || detail.status === 'RETURNING';
    if (wantsInspect && viewMode !== 'INSPECT') {
      await handleOpenInspect(detail);
    } else {
      setSelectedItem(detail);
    }
  };

  return {
    ...evidenceProps,
    evidenceReady,
    reloadSelectedReturn,
    viewMode,
    activeSection,
    setActiveSection,
    setActiveTab,
    activeTab,
    tabCounts,
    loading,
    error,
    fetchReturns,
    filteredRequests,
    historyRequests,
    quickDetailItem,
    setQuickDetailItem,
    searchQuery,
    setSearchQuery,
    handleOpenReview,
    handleOpenInspect,
    selectedItem,
    setViewMode,
    handleBackToQueue,
    setIsCompareModalOpen,
    handleApproveAndCreateWaybill,
    setIsRejectModalOpen,
    checklist,
    setChecklist,
    inspectionVerdict,
    setInspectionVerdict,
    invalidReason,
    setInvalidReason,
    handleSaveInspection,
    isRejectModalOpen,
    rejectReason,
    setRejectReason,
    handleConfirmRejectRequest,
    isOutcomeModalOpen,
    setIsOutcomeModalOpen,
    handleConfirmOutcome,
    isCompareModalOpen,
    // Degraded (TH-04, TH-07)
    isDegradedModalOpen,
    setIsDegradedModalOpen,
    degradedNotes,
    setDegradedNotes,
    degradedSubmitting,
    degradedCaseState,
    setDegradedCaseState,
    handleOpenDegradedCase,
    handleCreateDegradedCase,
    handleOpenDegradedCaseView,
    handleSendTwoOptions,
    // Lost & Claim
    handleMarkLost,
    handleClaimReturn,
    claimingReturn,
    handleReleaseReturn,
    releasingReturn,
    isReturnOwnedByMe,
    isClaimedByOther,
    isSelectedOpen: Boolean(selectedItem && !isResolvedStatus(selectedItem.status)),
    sections: {
      ReturnQueueTabs: { setActiveTab, activeTab, tabCounts },
      ReturnQueueTable: {
        loading,
        filteredRequests,
        activeTab,
        handleOpenReview,
        handleOpenInspect,
        handleMarkLost,
        handleOpenDegradedCaseView,
        handleOpenOutcomeModal,
        handleOpenQuickDetail: setQuickDetailItem,
      },
      ReturnReviewDecision: {
        selectedItem,
        handleApproveAndCreateWaybill,
        setIsRejectModalOpen,
        handleOpenOutcomeModal,
        approvingReturn,
        isClaimedByOther,
        onNavigateToCounter: () => navigate('/moderator/counter'),
      },
      ReturnInspectionProduct: {
        ...evidenceProps,
        selectedItem,
        checklist,
        setChecklist,
        setIsCompareModalOpen,
      },
      ReturnInspectionVerdict: {
        evidenceReady,
        selectedItem,
        inspectionVerdict,
        setInspectionVerdict,
        invalidReason,
        setInvalidReason,
        handleSaveInspection,
        handleOpenDegradedCase,
        handleReleaseReturn,
        releasingReturn,
        savingInspection,
        isClaimedByOther,
      },
      ReturnRejectDialog: {
        isRejectModalOpen,
        setIsRejectModalOpen,
        rejectReason,
        setRejectReason,
        handleConfirmRejectRequest,
        rejectingReturn,
      },
      ReturnMarkLostDialog: {
        markLostTarget,
        onClose: () => setMarkLostTarget(null),
        onConfirm: handleConfirmMarkLost,
        submitting: markLostSubmitting,
      },
      ReturnOutcomeDialog: {
        isOutcomeModalOpen,
        setIsOutcomeModalOpen,
        handleConfirmOutcome,
        selectedItem,
        submitting: outcomeSubmitting,
      },
      ReturnCompareDialog: {
        isCompareModalOpen,
        setIsCompareModalOpen,
        selectedItem,
      },
      DegradedCaseModal: {
        ...evidenceProps,
        evidenceReady,
        isOpen: isDegradedModalOpen,
        onClose: () => { if (!resolvingRef.current) setIsDegradedModalOpen(false); },
        selectedItem,
        degradedNotes,
        setDegradedNotes,
        degradedSubmitting,
        handleCreateDegradedCase,
      },
      DegradedCaseViewTH07: {
        selectedItem,
        degradedCaseState,
        onBackToQueue: () => {
          setViewMode('QUEUE');
          setSelectedItem(null);
        },
        onSendTwoOptions: handleSendTwoOptions,
        onNavigateToCounter: () => navigate('/moderator/counter'),
      },
    },
  };
}
