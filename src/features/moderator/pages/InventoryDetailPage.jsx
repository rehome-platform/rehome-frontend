import DegradedCaseDetails, { DegradedCaseSummary } from '../components/DegradedCaseDetails.jsx';
import { latestDegradedCase, DEGRADED_DECISION_POLICY } from '../models/degradedCaseModel.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Button from '../../../components/common/Button.jsx';
import Modal from '../../../components/common/Modal.jsx';
import BarcodePrintModal from '../components/BarcodePrintModal.jsx';
import PhotoUpload from '../components/PhotoUpload.jsx';
import ProductEditModal from '../components/ProductEditModal.jsx';
import { inventoryService } from '../services/warehouseApi.js';
import returnService, { pendingReturnFromInventory } from '../services/returnApi.js';
import { endTermService } from '../services/endTermApi.js';
import { pricingForProduct } from '../services/endTermPricingApi.js';
import { useModeratorCache, useResource } from '../hooks/warehouseHooks.jsx';
import {
  formatTryOnSlot,
  formatUnclaimedSourceLabel,
  isInvalidReturnUnclaimed,
  listItems,
  resolveInventoryTermAndRates,
} from '../models/warehouseModel.js';
import { Page, Card, Photos, Status, ResourceState, date, formatDeadlineWithCountdown, money } from '../components/WarehouseUi.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import {
  WAREHOUSE_REASON,
  productStatusKey,
  resolveProductStatusLabel,
  warehouseReasonOf,
} from '../../../constants/productStatus.js';

export default function InventoryDetailPage() {
  const { sku } = useParams();
  const navigate = useNavigate();
  const cache = useModeratorCache();

  const product = useResource((options) => inventoryService.read(sku, options), [sku], {
    poll: true,
    done: (value) => !value?.photos?.some((photo) => photo.status === 'PROCESSING'),
    invalidatePrefixes: ['inventory:', 'returns:', 'end-of-term:', 'queue:', 'history:'],
  });

  const [copyFeedback, setCopyFeedback] = useState(false);
  const [print, setPrint] = useState(false);
  const [photoUrls, setPhotos] = useState([]);
  const [uploadPending, setPending] = useState(false);
  const [uploadVersion, setUploadVersion] = useState(0);

  // Modal lập biên bản hàng xuống cấp (TK-02)
  const [degradedModalOpen, setDegradedModalOpen] = useState(false);
  const [degradedNotes, setDegradedNotes] = useState('');
  const [degradedPhotos, setDegradedPhotos] = useState([]);
  const [degradedUploadPending, setDegradedUploadPending] = useState(false);
  const [isSubmittingDegraded, setIsSubmittingDegraded] = useState(false);
  const [submittedCase, setSubmittedCase] = useState(null);
  const [caseDetailsOpen, setCaseDetailsOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const degradedLock = useRef(false);
  const moreMenuRef = useRef(null);
  const toast = useToast();
  useEffect(() => {
    setSubmittedCase(null);
    setCaseDetailsOpen(false);
    setDegradedModalOpen(false);
    setEditModalOpen(false);
    setMoreMenuOpen(false);
    setDegradedNotes('');
    setDegradedPhotos([]);
  }, [sku]);

  useEffect(() => {
    if (!moreMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target)) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreMenuOpen]);

  const onPhotos = useCallback((urls, pending) => {
    setPhotos(urls);
    setPending(pending);
  }, []);

  const onDegradedPhotos = useCallback((urls, pending) => {
    setDegradedPhotos(urls);
    setDegradedUploadPending(pending);
  }, []);

  const data = product.data;
  const shouldLookupDecidedDegradedCase = Boolean(
    data?.id &&
    data?.status === 'WITHDRAWN' &&
    data?.pendingTakeBack !== true &&
    data?.decision !== 'TAKE_BACK' &&
    !data?.activeWithdrawalStatus
  );
  const existingCase = useResource(async options => {
    if (data.degradedCaseId) return returnService.getDegradedCase(data.degradedCaseId, options);
    if (data.degradedCaseId === null && !shouldLookupDecidedDegradedCase) return null;
    const cases = await inventoryService.degradedCases({}, options).catch(() => []);
    return latestDegradedCase(cases, data.id);
  }, [data?.id, data?.status, data?.degradedCaseId, shouldLookupDecidedDegradedCase], {
    enabled: Boolean(data?.id && data.status !== 'ON_SALE'),
  });
  const activeCase = data?.status === 'ON_SALE'
    ? null
    : data?.degradedCaseId
      ? [existingCase.data, submittedCase].find(item => item?.id === data.degradedCaseId)
      : (data?.degradedCaseId === null && !shouldLookupDecidedDegradedCase)
        ? null
        : existingCase.data || submittedCase;
  const pricing = useResource(options => endTermService.pendingPricing(options), [sku], {
    enabled: Boolean(data && !data.activeWithdrawalStatus && ['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(data.status)),
  });
  const pendingReturnData = useMemo(() => pendingReturnFromInventory(data), [data]);
  const pendingReturn = useMemo(
    () => ({ data: pendingReturnData, refresh: () => product.refresh?.() }),
    [pendingReturnData, product]
  );
  const pricingRequest = pricingForProduct(pricing.data || [], data?.id || sku);
  const canNegotiate = Boolean(pricingRequest?.decisionId && ['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(data?.status));
  const canReportDegraded = Boolean(
    data?.status === 'ON_SALE' &&
    !submittedCase &&
    !activeCase
  );

  const handleCopySku = () => {
    if (!sku) return;
    navigator.clipboard?.writeText(sku);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  const sellingPrice = data?.currentPrice ?? data?.agreedPrice;
  const termAndRates = resolveInventoryTermAndRates(data);

  const [degradedError, setDegradedError] = useState('');

  const handleSendDegradedProposal = async () => {
    if (degradedLock.current || degradedUploadPending || !canReportDegraded || !data?.id) return;
    setDegradedError('');
    if (!degradedNotes.trim()) {
      const msg = 'Vui lòng nhập mô tả chi tiết hư hỏng hoặc nguyên nhân xuống cấp.';
      setDegradedError(msg);
      toast.warn(msg);
      return;
    }
    if (degradedPhotos.length < 2 || degradedPhotos.length > 5) {
      const msg = 'Vui lòng tải lên từ 2 đến 5 ảnh hiện trạng hư hỏng.';
      setDegradedError(msg);
      toast.warn(msg);
      return;
    }
    degradedLock.current = true;
    setIsSubmittingDegraded(true);
    try {
      const created = await returnService.createDegradedCase({
        productId: data.id,
        notes: degradedNotes.trim(),
        photos: degradedPhotos,
      });
      setDegradedModalOpen(false);
      setSubmittedCase(created);
      toast.success('Đã gửi đề xuất hàng xuống cấp thành công.');
      cache?.invalidate(['inventory:', 'returns:', 'end-of-term:', 'queue:', 'history:']);
      product.refresh();
    } catch (err) {
      const msg = err?.message || 'Lỗi khi gửi đề xuất hàng xuống cấp.';
      setDegradedError(msg);
      toast.error(msg);
    } finally {
      degradedLock.current = false;
      setIsSubmittingDegraded(false);
    }
  };

  // 1. Xử lý lỗi phân quyền (403) và không tìm thấy (404)
  const isForbidden =
    product.error?.status === 403 || product.error?.code === 'PRODUCT_NOT_IN_YOUR_WAREHOUSE';
  const isNotFound =
    product.error?.status === 404 || product.error?.code === 'PRODUCT_NOT_FOUND';

  return (
    <Page
      title="Chi tiết sản phẩm"
      subtitle={`Mã hàng hóa: ${sku}`}
      actions={
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate('/moderator/inventory')} className="gap-1.5">
            <span aria-hidden="true">←</span>
            <span>Quay lại Quản lý sản phẩm</span>
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              product.refresh();
              existingCase.refresh?.();
            }}
          >
            Tải lại
          </Button>
        </div>
      }
    >
      {/* Thông báo lỗi đặc thù nếu gặp phải */}
      {isForbidden && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-amber-900 text-base">Sản phẩm không thuộc điểm ký gửi bạn quản lý</h3>
          </div>
          <p className="text-xs text-amber-800 leading-relaxed">
            Sản phẩm với Mã hàng hóa <strong>{sku}</strong> đang được lưu trữ tại điểm ký gửi khác. Bạn chỉ có quyền kiểm kê và in tem đối với các sản phẩm thuộc điểm ký gửi bạn được phân công.
          </p>
        </div>
      )}

      {isNotFound && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-red-900 text-base">Không tìm thấy sản phẩm</h3>
          </div>
          <p className="text-xs text-red-800 leading-relaxed">
            Hệ thống không tìm thấy bất kỳ sản phẩm nào có Mã hàng hóa: <strong>{sku}</strong>. Vui lòng kiểm tra lại tem nhãn hoặc quét lại mã QR.
          </p>
        </div>
      )}

      {!isForbidden && !isNotFound && <ResourceState resource={product} />}

      {data && (() => {
        const isPendingDegradedPickup = Boolean(
          data.status === 'WITHDRAWN' &&
          (data.pendingDegradedPickup === true ||
            (activeCase && activeCase.decision === 'PARTIAL_WITH_ITEM_BACK' && !activeCase.pickedUpAt))
        );
        const statusItem = {
          ...data,
          pendingDegradedPickup: isPendingDegradedPickup,
          warehouseReason:
            data.warehouseReason ||
            (data.activeWithdrawalStatus === 'PENDING_APPROVAL' ? WAREHOUSE_REASON.WITHDRAWAL_PENDING_APPROVAL : undefined) ||
            (data.activeWithdrawalStatus === 'PENDING_PICKUP' ? WAREHOUSE_REASON.WITHDRAWAL_PENDING_PICKUP : undefined) ||
            (activeCase && !activeCase.choice && !activeCase.decision ? WAREHOUSE_REASON.DEGRADED : undefined) ||
            (canNegotiate ? WAREHOUSE_REASON.NEGOTIATING : undefined) ||
            warehouseReasonOf(data),
        };
        const isOnSale = data.status === 'ON_SALE';
        const isPendingTakeBack = Boolean(
          data.pendingTakeBack === true ||
          (data.status === 'WITHDRAWN' && data.decision === 'TAKE_BACK' && !data.takenBackAt)
        );
        const isWaitingEndTermDecision = Boolean(
          ['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(data.status) &&
          !data.activeWithdrawalStatus &&
          !canNegotiate &&
          (data.decisionId ||
            data.status === 'WAITING_END_OF_TERM' ||
            statusItem.warehouseReason === WAREHOUSE_REASON.TERM_EXPIRED)
        );
        const isEndOfTermWarehouse = Boolean(canNegotiate || isWaitingEndTermDecision);
        const unclaimedSourceLabel = formatUnclaimedSourceLabel(data);
        const isInvalidReturnUnclaimedItem = isInvalidReturnUnclaimed(data);
        const isTermEnded = Boolean(
          termAndRates.daysIntoTerm > termAndRates.termLengthDays ||
          isPendingTakeBack ||
          isEndOfTermWarehouse ||
          (data.status === 'WITHDRAWN' && data.decision === 'TAKE_BACK') ||
          data.status === 'UNCLAIMED'
        );
        const totalTermDays = termAndRates.currentTerm * termAndRates.termLengthDays;
        const termDisplayText = isTermEnded
          ? `Đã hết kỳ ${termAndRates.currentTerm} (đủ ${totalTermDays} ngày)`
          : `Kỳ ${termAndRates.currentTerm} · ngày ${termAndRates.daysIntoTerm} / ${termAndRates.termLengthDays} · hoa hồng ${termAndRates.commissionPercent}%`;

        return (
        <div className="space-y-6">
          {/* BANNER CHỜ KHÁCH ĐẾN NHẬN LẠI / CUỐI KỲ Ở ĐẦU TRANG (U64) */}
          {isPendingTakeBack && (
            <div
              data-testid="inventory-pending-takeback-banner"
              className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#B54708] text-white rounded">
                    CHỜ KHÁCH ĐẾN NHẬN LẠI
                  </span>
                  <h3 className="text-sm font-bold text-[#B54708]">Khách đã chọn nhận lại cuối kỳ (miễn phí)</h3>
                </div>
                <p className="text-xs text-[#7A2E0E]">
                  Khách đã chọn nhận lại hàng{data.takeBackDate ? ` ${date(data.takeBackDate)}` : ''}
                  {(data.takeBackDeadline || data.pickupDeadline)
                    ? ` · Hạn lấy: ${formatDeadlineWithCountdown(data.takeBackDeadline || data.pickupDeadline)}`
                    : data.daysToTakeBack != null
                      ? ` — còn ${data.daysToTakeBack} ngày đến quầy lấy`
                      : ''}. Vui lòng đối chiếu danh tính và bàn giao tại Quầy tiếp nhận.
                </p>
              </div>
              <Link
                to={
                  (data.member?.memberCode || data.memberCode)
                    ? `/moderator/counter?memberCode=${encodeURIComponent(data.member?.memberCode || data.memberCode)}&refId=${encodeURIComponent(data.id || data.sku || sku || '')}`
                    : '/moderator/counter'
                }
              >
                <Button variant="primary" className="text-xs font-bold py-2 px-4 shadow-sm">
                  Quầy tiếp nhận →
                </Button>
              </Link>
            </div>
          )}

          {isPendingDegradedPickup && (
            <div
              data-testid="inventory-pending-degraded-pickup-banner"
              className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#B54708] text-white rounded">
                    CHỜ KHÁCH ĐẾN NHẬN LẠI
                  </span>
                  <h3 className="text-sm font-bold text-[#B54708]">Khách đã chọn nhận lại hàng xuống cấp (đền một phần)</h3>
                </div>
                <p className="text-xs text-[#7A2E0E]">
                  Tiền đền bù một phần đã được cộng vào ví Member, hiện vật chưa bàn giao tại quầy
                  {(activeCase?.pickupDeadline || data.pickupDeadline)
                    ? ` · Hạn lấy: ${formatDeadlineWithCountdown(activeCase?.pickupDeadline || data.pickupDeadline)}`
                    : ''}. Trạng thái chỉ chuyển sang &ldquo;Đã hoàn trả người bán&rdquo; sau khi xác nhận bàn giao tại Quầy tiếp nhận.
                </p>
              </div>
              <Link
                to={
                  (data.member?.memberCode || data.memberCode)
                    ? `/moderator/counter?memberCode=${encodeURIComponent(data.member?.memberCode || data.memberCode)}&refId=${encodeURIComponent(activeCase?.id || data.id || data.sku || sku || '')}`
                    : '/moderator/counter'
                }
              >
                <Button variant="primary" className="text-xs font-bold py-2 px-4 shadow-sm">
                  Quầy tiếp nhận →
                </Button>
              </Link>
            </div>
          )}

          {canNegotiate && (
            <div
              data-testid="inventory-negotiate-banner"
              className="rounded-2xl border border-[#ABEFC6] bg-[#F8FAF8] p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 text-white rounded ${
                    (pricingRequest?.reConsignStatus || data.reConsignStatus) === 'COUNTER_OFFERED' ? 'bg-[#B42318]' : 'bg-[#006B2C]'
                  }`}>
                    {(pricingRequest?.reConsignStatus || data.reConsignStatus) === 'COUNTER_OFFERED'
                      ? 'MEMBER TRẢ GIÁ'
                      : ['PROPOSAL_SENT', 'PROPOSED'].includes(pricingRequest?.reConsignStatus || data.reConsignStatus)
                        ? 'ĐÃ GỬI ĐỀ XUẤT'
                        : 'ĐƯỢC YÊU CẦU KÝ GỬI LẠI'}
                  </span>
                  <h3 className="text-sm font-bold text-[#191C19]">Ký gửi lại cuối kỳ (Hết kỳ 3: 90 ngày)</h3>
                </div>
                <p className="text-xs text-[#5f5f5f]">
                  {(pricingRequest?.reConsignStatus || data.reConsignStatus) === 'COUNTER_OFFERED'
                    ? 'Member đã gửi mức giá đề xuất khác. Vui lòng mở màn ký gửi lại để chấp nhận, đề xuất giá khác hoặc giữ nguyên giá cũ.'
                    : 'Member đã chọn ký gửi lại với giá mới. Moderator cần đàm phán giá và tạo biên nhận mới tại quầy.'}
                </p>
              </div>
              <Button
                variant="primary"
                onClick={() => navigate(`/moderator/inventory/${encodeURIComponent(sku)}/re-consign`)}
                className="text-xs py-2 px-4 font-bold shadow-sm"
              >
                {(pricingRequest?.reConsignStatus || data.reConsignStatus) === 'COUNTER_OFFERED' ? 'Phản hồi trả giá →' : 'Đàm phán giá →'}
              </Button>
            </div>
          )}

          {isWaitingEndTermDecision && (
            <div
              data-testid="inventory-endterm-waiting-banner"
              className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-5 shadow-sm space-y-1"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#B54708] text-white rounded">
                  HẾT KỲ · CHỜ QUYẾT ĐỊNH
                </span>
                <h3 className="text-sm font-bold text-[#B54708]">Đã hết kỳ ký gửi — Chờ Member quyết định</h3>
              </div>
              <p className="text-xs text-[#7A2E0E]">
                Đã hết kỳ ký gửi. Đang chờ Member chọn nhận lại hoặc ký gửi lại qua app.
              </p>
            </div>
          )}

          {/* 1. THẺ THÔNG TIN SẢN PHẨM */}
          <div className="rounded-2xl border border-[#8a8a8a] bg-white p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold text-[#191C19]">{data.name}</h2>
                  <Status label={resolveProductStatusLabel(statusItem)}>{productStatusKey(statusItem)}</Status>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-bold bg-[#f4f4f4] px-2.5 py-1 rounded-lg border border-[#d0d0d0] text-[#191C19]">
                    Mã hàng hóa: {data.sku}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySku}
                    className="text-primary hover:underline font-semibold"
                  >
                    {copyFeedback ? '✓ Đã sao chép' : 'Sao chép mã'}
                  </button>
                </div>
              </div>

                <div className="flex flex-wrap items-center gap-3">
                  {data.status === 'RETURNED' && pendingReturn.data && (
                    <Button
                      onClick={() => navigate(`/moderator/returns?id=${encodeURIComponent(pendingReturn.data.id)}`)}
                      variant="primary"
                      className="font-bold py-2 px-4 shadow-sm"
                    >
                      Xử lý hàng hoàn
                    </Button>
                  )}
                  {isOnSale && (
                    <Button
                      onClick={() => setEditModalOpen(true)}
                      variant="outline"
                      className="border-[#006B2C] text-[#006B2C] hover:bg-[#F1F8F4] font-bold py-2 px-4 shadow-sm"
                    >
                      Chỉnh sửa thông tin
                    </Button>
                  )}
                  {canReportDegraded && <Button
                    onClick={() => setDegradedModalOpen(true)}
                    variant="danger-outline"
                    className="font-bold py-2 px-4 shadow-sm"
                  >
                    Hàng xuống cấp
                  </Button>}
                  {isOnSale ? (
                    <Button
                      variant="primary"
                      onClick={() => setPrint(true)}
                      className="font-bold py-2 px-4 shadow-sm"
                    >
                      Mở / In lại tem Mã hàng hóa
                    </Button>
                  ) : (
                    <div className="relative" ref={moreMenuRef}>
                      <button
                        type="button"
                        aria-label="Tác vụ sản phẩm"
                        aria-haspopup="menu"
                        aria-expanded={moreMenuOpen}
                        onClick={() => setMoreMenuOpen((prev) => !prev)}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-[#d0d0d0] bg-white text-[#5B6776] hover:bg-[#F6F9F4] hover:text-[#191C19] font-bold text-sm cursor-pointer"
                        title="Tác vụ khác"
                      >
                        ...
                      </button>
                      {moreMenuOpen && (
                        <div
                          role="menu"
                          aria-label="Tác vụ khác cho sản phẩm"
                          className="absolute right-0 mt-1.5 w-52 rounded-xl border border-neutral bg-white shadow-lg py-1 z-30"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setPrint(true);
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-semibold text-[#191C19] hover:bg-[#F6F9F4] transition-colors cursor-pointer"
                          >
                            Mở / In lại tem Mã hàng hóa
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Bảng thuộc tính chi tiết chuẩn TK-02 */}
              <div className="border border-[#c4c4c4] rounded-xl overflow-hidden divide-y divide-[#e0e0e0] text-xs">
                {!isInvalidReturnUnclaimedItem && (
                  <div className="flex items-center p-3 gap-3 bg-[#fafafa]">
                    <span className="w-28 text-[#5f5f5f] flex-shrink-0">Người ký gửi:</span>
                    <span className="text-[#191C19]">
                      <strong className="font-mono">{data.member?.memberCode || data.memberCode || data.memberId || '—'}</strong> · {data.memberFullName || data.member?.fullName || data.memberName || 'Chưa có thông tin'}
                    </span>
                  </div>
                )}
                {unclaimedSourceLabel && (
                  <div className="flex items-center p-3 gap-3 bg-[#FFFAEB]" data-testid="inventory-detail-unclaimed-source">
                    <span className="w-28 text-[#5f5f5f] flex-shrink-0">Nguồn vô thừa nhận:</span>
                    <span className={`font-semibold ${isInvalidReturnUnclaimedItem ? 'text-[#B42318]' : 'text-[#B54708]'}`}>
                      {unclaimedSourceLabel}
                    </span>
                  </div>
                )}
                <div className="flex items-center p-3 gap-3">
                  <span className="w-28 text-[#5f5f5f] flex-shrink-0">
                    {isOnSale ? 'Giá bán hiện tại:' : 'Giá bán cuối:'}
                  </span>
                  <span className="font-bold text-sm text-[#006B2C]">{money(sellingPrice)}</span>
                </div>
                <div className="flex items-center p-3 gap-3">
                  <span className="w-28 text-[#5f5f5f] flex-shrink-0">Giá sàn:</span>
                  <span className="text-[#191C19]">{money(termAndRates.floorPrice)}</span>
                </div>
                <div className="flex items-center p-3 gap-3 bg-[#fafafa]">
                  <span className="w-28 text-[#5f5f5f] flex-shrink-0">Kỳ ký gửi:</span>
                  <span className="text-[#191C19] font-medium">
                    {termDisplayText}
                  </span>
                </div>
                <div className="flex items-center p-3 gap-3">
                  <span className="w-28 text-[#5f5f5f] flex-shrink-0">Điều khoản biên nhận:</span>
                  <span className="text-[#191C19]">
                    Hoa hồng kỳ 1/2/3: {termAndRates.commissionTerm1}% / {termAndRates.commissionTerm2}% / {termAndRates.commissionTerm3}% · Đền xuống cấp (nhận lại): {termAndRates.degradedCompensationRatePercent}%
                  </span>
                </div>
                {isOnSale && (
                  <div className="flex items-center p-3 gap-3 bg-[#fafafa]">
                    <span className="w-28 text-[#5f5f5f] flex-shrink-0">Trạng thái tem:</span>
                    {data.labelPrintedAt ? (
                      <span className="font-semibold text-[#006B2C]">Đã in lúc {date(data.labelPrintedAt)}</span>
                    ) : (
                      <span className="font-semibold text-[#B54708]">Chưa xác nhận in tem</span>
                    )}
                  </div>
                )}
              </div>

              <div className={`grid gap-4 ${isOnSale ? 'sm:grid-cols-2' : ''} pt-2 border-t border-[#e5e5e5]`}>
                {isOnSale && (
                  <div className="p-3.5 rounded-xl border border-[#e0e0e0] bg-[#fafafa]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#5f5f5f]">Giá niêm yết</p>
                    <p className="text-lg font-bold text-[#191C19] mt-0.5">
                      {money(data.agreedPrice || data.currentPrice)}
                    </p>
                  </div>
                )}

                <div className="p-3.5 rounded-xl border border-[#e0e0e0] bg-[#fafafa] space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#5f5f5f]">Kích cỡ & Phân loại</p>
                  <p className="text-base font-semibold text-[#191C19]">
                    {data.categoryName ? `${data.categoryName} · ` : ''}
                    {data.brandName || data.brand || 'ReHome'}
                    {data.size ? ` · Size ${data.size}` : ''}
                    {data.color ? ` · Màu ${data.color}` : ''}
                  </p>
                  {data.tryonSlot && (() => {
                    const slotInfo = formatTryOnSlot(data.tryonSlot);
                    return (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[#5f5f5f]">Slot thử đồ AI:</span>
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${slotInfo.badgeClass}`}>
                          {slotInfo.label}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {data.description && (
                <div className="p-3.5 rounded-xl border border-[#e0e0e0] bg-[#fafafa] space-y-1 text-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#5f5f5f]">Mô tả sản phẩm</p>
                  <p className="text-[#191C19] whitespace-pre-line leading-relaxed">{data.description}</p>
                </div>
              )}

              {data.photos && data.photos.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-bold text-[#191C19] mb-2">Ảnh sản phẩm tại điểm ký gửi</p>
                  <Photos photos={data.photos} title="Ảnh sản phẩm tại điểm ký gửi" />
                </div>
              )}
            </div>

            {data.status === 'RETURNED' && (
              <div className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] p-4 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#B54708]">
                      {pendingReturn.data
                        ? 'Hàng đã bàn giao về điểm ký gửi (chưa mở bán lại · không thuộc sở hữu nền tảng)'
                        : activeCase || data.degradedCaseId
                          ? 'Đang xử lý xuống cấp tại điểm ký gửi'
                          : 'Thất lạc khi hoàn trả (đã hoàn tiền cho người mua)'}
                    </span>
                    {pendingReturn.data && data.termExpired && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF0C7] text-[#B54708] border border-[#FEDF89]">
                        Đã hết kỳ
                      </span>
                    )}
                  </div>
                  {pendingReturn.data && (
                    <Link
                      to={`/moderator/returns?id=${encodeURIComponent(pendingReturn.data.id)}`}
                      className="font-semibold text-[#006B2C] underline whitespace-nowrap"
                    >
                      Xem yêu cầu trả hàng
                    </Link>
                  )}
                </div>
                <p className="text-[#414942] leading-relaxed">
                  {pendingReturn.data
                    ? 'Người mua đã được hoàn tiền · Mở yêu cầu trả hàng để chọn phương án xử lý món hàng (Đăng bán lại / Chuyển xử lý cuối kỳ hoặc Hàng xuống cấp).'
                    : activeCase || data.degradedCaseId
                      ? 'Sản phẩm đã có biên bản hàng xuống cấp đang được xử lý đền bù với người ký gửi.'
                      : 'Đơn hoàn trả đã được ghi nhận thất lạc và hoàn tiền cho người mua. Không có hiện vật tại điểm ký gửi để xử lý.'}
                </p>
              </div>
            )}

            {data.status === 'WAREHOUSE' && !data.activeWithdrawalStatus && !isEndOfTermWarehouse && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
                Sản phẩm đang lưu tại điểm ký gửi, tạm ngừng bán trong khi chờ xử lý. {activeCase && DEGRADED_DECISION_POLICY}
              </div>
            )}

            {data.activeWithdrawalStatus === 'PENDING_APPROVAL' && (
              <div className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#B54708] text-white rounded">
                      CHỜ DUYỆT RÚT HÀNG
                    </span>
                    <h3 className="text-sm font-bold text-[#B54708]">Người ký gửi đã tạo yêu cầu rút hàng</h3>
                  </div>
                  <p className="text-xs text-[#7A2E0E]">
                    Sản phẩm đã tạm ngừng bán và đang lưu tại điểm ký gửi chờ Moderator duyệt yêu cầu rút hàng. Trạng thái chỉ chuyển sang &ldquo;Đã hoàn trả người bán&rdquo; sau khi bàn giao hoàn tất tại quầy.
                  </p>
                </div>
                <Link to="/moderator/queue?type=WITHDRAWAL">
                  <Button variant="outline" className="text-xs border-[#B54708] text-[#B54708] font-bold">
                    Hàng đợi rút hàng →
                  </Button>
                </Link>
              </div>
            )}

            {data.activeWithdrawalStatus === 'PENDING_PICKUP' && (
              <div className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#B54708] text-white rounded">
                      CHỜ NHẬN LẠI
                    </span>
                    <h3 className="text-sm font-bold text-[#B54708]">Yêu cầu rút hàng đã duyệt — Chờ khách đến nhận</h3>
                  </div>
                  <p className="text-xs text-[#7A2E0E]">
                    Khách sẽ đến quầy để nhận lại hiện vật. Trạng thái chỉ chuyển sang &ldquo;Đã hoàn trả người bán&rdquo; sau khi Moderator xác nhận bàn giao tại quầy.
                  </p>
                </div>
                <Link
                  to={
                    (data.member?.memberCode || data.memberCode)
                      ? `/moderator/counter?memberCode=${encodeURIComponent(data.member?.memberCode || data.memberCode)}&refId=${encodeURIComponent(data.activeWithdrawalId || data.id || data.sku || sku || '')}`
                      : '/moderator/counter'
                  }
                >
                  <Button variant="outline" className="text-xs border-[#B54708] text-[#B54708] font-bold">
                    Quầy tiếp nhận →
                  </Button>
                </Link>
              </div>
            )}
            <ResourceState resource={existingCase} />
            {activeCase && <div className="rounded-2xl border border-neutral bg-surface p-5 space-y-4">
              <DegradedCaseSummary item={activeCase} onNavigateToCounter={() => navigate('/moderator/counter')} />
              <Button variant="outline" onClick={() => setCaseDetailsOpen(true)}>Xem biên bản hàng xuống cấp</Button>
            </div>}


            {/* TRẠNG THÁI TẢI DỮ LIỆU ĐÀM PHÁN CUỐI KỲ */}
            <ResourceState resource={pricing} />

            {/* Bổ sung ảnh (nếu được hỗ trợ) */}
            {data.allowedActions?.includes('ADD_PHOTOS') && (
              <Card title="Bổ sung ảnh">
                <PhotoUpload key={uploadVersion} disabled={product.busy} onChange={onPhotos} />
                <Button
                  disabled={!photoUrls.length || uploadPending}
                  loading={product.busy}
                  onClick={() =>
                    product.mutate((options) => inventoryService.addPhotos(sku, photoUrls, options), {
                      onSuccess: () => {
                        setPhotos([]);
                        setUploadVersion((version) => version + 1);
                      },
                    })
                  }
                >
                  Lưu ảnh bổ sung
                </Button>
                <p className="text-sm text-textSecondary">
                  Ảnh tách nền được cập nhật theo kết quả xử lý của máy chủ.
                </p>
              </Card>
            )}
          </div>
        );
      })()}

          {/* Modal In tem mã vạch SKU */}
          <BarcodePrintModal
            isOpen={print}
            onClose={() => setPrint(false)}
            item={data}
            onMarkedPrinted={() => {
              cache?.invalidate(['print-queue:', 'inventory:', 'history:']);
              product.refresh();
            }}
          />

          {/* Modal Chỉnh sửa thông tin sản phẩm */}
          <ProductEditModal
            isOpen={editModalOpen}
            onClose={() => setEditModalOpen(false)}
            item={data}
            onUpdated={() => {
              cache?.invalidate(['inventory:', 'returns:', 'end-of-term:', 'queue:', 'history:']);
              product.refresh();
            }}
          />

          {/* Modal Lập biên bản hàng xuống cấp tại kho (TK-02) */}
          {caseDetailsOpen && activeCase && <Modal isOpen onClose={() => setCaseDetailsOpen(false)} title="Biên bản hàng xuống cấp">
            <DegradedCaseDetails caseId={activeCase.id} onNavigateToCounter={() => navigate('/moderator/counter')} />
          </Modal>}

          {degradedModalOpen && (
            <Modal
              isOpen={degradedModalOpen}
              onClose={() => !isSubmittingDegraded && setDegradedModalOpen(false)}
              title="Lập biên bản hàng xuống cấp"
            >
              <div className="space-y-4 max-w-lg text-xs">
                <div className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] p-3 text-[#7A2E0E] font-medium leading-relaxed">
                  Hàng hỏng trong quá trình bảo quản tại điểm ký gửi — ReHome đền, không phải lỗi người ký gửi
                </div>

                <div className="p-3 bg-[#fafafa] rounded-xl border border-[#e0e0e0] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#5f5f5f]">Mã hàng hóa:</span>
                    <span className="font-mono font-bold text-[#191C19]">{sku}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5f5f5f]">Tên sản phẩm:</span>
                    <span className="font-bold text-[#191C19]">{data?.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5f5f5f]">Giá bán niêm yết:</span>
                    <span className="font-bold text-[#006B2C]">{money(sellingPrice)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5f5f5f]">Kỳ ký gửi hiện tại:</span>
                    <span className="font-semibold text-[#191C19]">
                      {data?.currentTerm ? `Kỳ ${data.currentTerm}` : 'Chưa có thông tin kỳ'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-neutral p-4 space-y-2">
                  <p>Mức đền đủ = giá đang bán trừ hoa hồng kỳ hiện tại ({termAndRates.commissionPercent}%); sản phẩm trở thành tài sản nền tảng khi Member chọn nhận đền đủ.</p>
                  <p>Nếu nhận lại hàng, mức đền áp dụng theo tỷ lệ trên biên nhận ({termAndRates.degradedCompensationRatePercent}%). Backend xác định và lưu mức đền khi mở ca.</p>
                  <p>{DEGRADED_DECISION_POLICY}</p>
                </div>

                {/* Mô tả hư hỏng */}
                <div className="space-y-1">
                  <label htmlFor="degraded-notes-input" className="block font-bold text-[#191C19]">
                    Mô tả hiện trạng hư hỏng / nguyên nhân xuống cấp <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    id="degraded-notes-input"
                    rows={3}
                    value={degradedNotes}
                    onChange={(e) => {
                      setDegradedNotes(e.target.value);
                      if (degradedError) setDegradedError('');
                    }}
                    placeholder="VD: Sản phẩm bị ẩm mốc góc dưới, xước mặt kính hoặc sờn rách trong quá trình lưu tại điểm ký gửi..."
                    className="w-full rounded-xl border border-[#DDE5D9] p-2.5 text-xs text-[#191C19] focus:border-[#006B2C] focus:outline-none"
                  />
                </div>

                {degradedError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                  >
                    {degradedError}
                  </div>
                )}

                {/* Upload ảnh hư hỏng thực tế (2–5 ảnh) */}
                <div className="space-y-1">
                  <label className="block font-bold text-[#191C19]">
                    Ảnh chụp hiện trạng hư hỏng thực tế (2 đến 5 ảnh) <span className="text-red-600">*</span>
                  </label>
                  <PhotoUpload onChange={onDegradedPhotos} disabled={isSubmittingDegraded} maxFiles={5} folder="RETURN_REQUESTS" />
                  {degradedPhotos.length === 1 && (
                    <p className="text-[11px] text-[#B54708] font-medium">
                      Cần tải thêm ít nhất 1 ảnh nữa (tối thiểu 2 ảnh, tối đa 5 ảnh).
                    </p>
                  )}
                  {degradedPhotos.length >= 2 && (
                    <p className="text-[11px] text-[#006B2C] font-semibold">
                      ✓ Đã tải lên {degradedPhotos.length} / 5 ảnh bằng chứng
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                  <Button
                    variant="outline"
                    disabled={isSubmittingDegraded}
                    onClick={() => setDegradedModalOpen(false)}
                    className="px-3.5 py-1.5 text-xs"
                  >
                    Hủy bỏ
                  </Button>
                  <Button
                    variant="primary"
                    loading={isSubmittingDegraded}
                    disabled={
                      isSubmittingDegraded ||
                      degradedUploadPending ||
                      !degradedNotes.trim() ||
                      degradedPhotos.length < 2 ||
                      degradedPhotos.length > 5
                    }
                    onClick={handleSendDegradedProposal}
                    className="px-4 py-1.5 text-xs font-bold"
                  >
                    Gửi đề xuất cho người ký gửi
                  </Button>
                </div>
              </div>
            </Modal>
          )}
        </Page >
      );
}
