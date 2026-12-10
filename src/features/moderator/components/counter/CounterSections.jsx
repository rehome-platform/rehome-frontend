import { CounterHandoverTask } from './CounterHandoverTask.jsx';
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import Button from "../../../../components/common/Button.jsx";
import Modal from "../../../../components/common/Modal.jsx";
import TableActionButton from "../../../../components/common/TableActionButton.jsx";
import ImageLightbox from "../../../../components/common/ImageLightbox.jsx";

import { Status, DetailLink, money, date, formatDateTimeNoSeconds, formatDeadlineWithCountdown, getDeadlineUrgency } from "../WarehouseUi.jsx";
import { formatConditionLabel, isCounterFormStocked } from "../../models/warehouseModel.js";
import { consignmentService } from "../../services/warehouseApi.js";

export function CounterHandoverDialog({
  confirmHandover,
  selected,
  handoverLoading,
  setConfirmHandover,
  executeHandover,
  onRefreshTasks,
  tasksLoading,
}) {
  const item = confirmHandover?.item || {};
  const context = confirmHandover?.context || 'ITEM_WITHDRAWAL';
  const targetSku = item.sku || item.productId || item.returnId || '';

  const [skuInput, setSkuInput] = useState('');
  const [isIdentityConfirmed, setIsIdentityConfirmed] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !handoverLoading) {
        setConfirmHandover(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handoverLoading, setConfirmHandover]);

  const isFeePaid = Boolean(item.feePaid || item.feePaidAt);
  const requiresFeeConfirmation = Boolean(context === 'ITEM_WITHDRAWAL' && Number(item.feeCharged) > 0 && !isFeePaid);
  const isSkuMatched = Boolean(targetSku && skuInput.trim().toUpperCase() === targetSku.toUpperCase());
  const canHandover = Boolean(isSkuMatched && isIdentityConfirmed && !requiresFeeConfirmation);

  const reasonLabels = {
    ITEM_WITHDRAWAL: 'Member rút hàng',
    END_OF_TERM_TAKE_BACK: 'Nhận lại cuối kỳ',
    INVALID_RETURN_PICKUP: 'Người mua nhận hàng trả',
    DEGRADED_ITEM_PICKUP: 'Hàng xuống cấp (Đền một phần & nhận lại)',
  };

  const dialog = (
    <div
      className="fixed inset-0 !m-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !handoverLoading) {
          setConfirmHandover(null);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-surface p-6 shadow-card space-y-4 border border-neutral font-sans"
      >
        <div className="flex items-center justify-between border-b border-neutral pb-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-secondary text-text font-bold px-2.5 py-0.5">
              {reasonLabels[context] || 'Bàn giao tại quầy'}
            </span>
            <h3 className="text-base font-bold text-[#191C19] mt-1">
              Xác nhận bàn giao hiện vật tại quầy
            </h3>
          </div>
          <span className="text-xs font-semibold text-[#5B6776]">
            {selected?.memberCode}
          </span>
        </div>

        {/* Thông tin người nhận */}
        <div className="rounded-xl border border-neutral bg-background p-3 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-[#5B6776]">Người nhận:</span>
            <span className="font-bold text-[#191C19]">{selected?.fullName || selected?.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5B6776]">Số điện thoại:</span>
            <span className="font-medium text-[#191C19]">{selected?.phone || '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5B6776]">Sản phẩm:</span>
            <span className="font-bold text-[#006B2C]">{item.productName || item.name || item.productId}</span>
          </div>
          {context === 'DEGRADED_ITEM_PICKUP' && (
            <>
              <div className="flex justify-between">
                <span className="text-[#5B6776]">Tiền đền bù:</span>
                <span className="font-bold text-[#006B2C]">{money(item.paidAmount ?? item.compensationAmount ?? 0)} (đã cộng vào ví)</span>
              </div>
              {item.pickupDeadline && (
                <div className="flex justify-between">
                  <span className="text-[#5B6776]">Hạn nhận hàng:</span>
                  <span className="font-semibold text-[#B54708]">{formatDeadlineWithCountdown(item.pickupDeadline)}</span>
                </div>
              )}
            </>
          )}
          {context === 'ITEM_WITHDRAWAL' && (
            <div className="flex justify-between items-center pt-1 border-t border-dashed border-neutral">
              <span className="text-[#5B6776]">Phí rút hàng:</span>
              <span>
                {Number(item.feeCharged) > 0 ? (
                  <>
                    <strong className="text-[#191C19] mr-1.5">{money(item.feeCharged)}</strong>
                    {isFeePaid ? (
                      <span className="font-bold text-[#006B2C]">(Đã thanh toán)</span>
                    ) : (
                      <span className="font-bold text-[#BA1A1A]">(Chưa thanh toán)</span>
                    )}
                  </>
                ) : (
                  <strong className="text-[#006B2C]">Miễn phí</strong>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Bước 2: Đối chiếu Mã hàng hóa */}
        <div className="rounded-xl border-2 border-neutral p-3.5 space-y-2.5 bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <label htmlFor="counter-sku-verify" className="text-xs font-bold text-[#191C19] uppercase tracking-wide whitespace-nowrap">
              Nhập Mã hàng hóa để đối chiếu
            </label>
            {targetSku && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#5B6776] whitespace-nowrap">
                <span>Mã cần so khớp:</span>
                <strong className="font-mono font-bold text-[#191C19] bg-[#F6F9F4] border border-[#DDE5D9] px-2 py-0.5 rounded-md whitespace-nowrap">
                  {targetSku}
                </strong>
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              id="counter-sku-verify"
              type="text"
              placeholder={targetSku ? `Nhập ${targetSku}` : 'Nhập Mã hàng hóa...'}
              value={skuInput}
              onChange={(e) => setSkuInput(e.target.value)}
              className={`flex-1 min-w-0 min-h-[42px] rounded-xl border-2 px-3 py-2 text-base sm:text-sm font-mono font-bold focus:outline-none focus:ring-2 transition-colors ${skuInput.trim()
                ? isSkuMatched
                  ? 'border-[#006B2C] bg-[#E8F5E9]/30 text-[#006B2C] focus:ring-[#006B2C]/25'
                  : 'border-[#D92D20] bg-[#FEF3F2] text-[#B42318] focus:ring-[#D92D20]/25'
                : 'border-[#76857D] bg-white text-[#1F2A37] focus:border-[#006B2C] focus:ring-[#006B2C]/25'
                }`}
            />
          </div>
          {targetSku && (
            <p className="text-[11px] text-[#5B6776]">
              {isSkuMatched
                ? '✓ Đã đối chiếu khớp Mã hàng hóa sản phẩm'
                : 'Vui lòng quét hoặc gõ đúng Mã hàng hóa dán trên hiện vật để tránh giao nhầm'}
            </p>
          )}
        </div>

        {/* Bước 3: Xác nhận danh tính */}
        <div className="rounded-xl rounded-xl border border-neutral p-3.5 space-y-2 bg-background">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={isIdentityConfirmed}
              onChange={(e) => setIsIdentityConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#8a8a8a] text-[#006B2C] focus:ring-[#006B2C]"
            />
            <span className="text-xs font-bold text-[#191C19] leading-snug">
              Tôi đã hỏi và xác nhận đúng người nhận
            </span>
          </label>
          <p className="text-[11px] text-[#717971] pl-6.5">
            Chưa tích thì nút bàn giao vẫn khoá. Thao tác được ghi nhận vào audit log kèm tài khoản của bạn.
          </p>
        </div>

        {/* Cảnh báo khi Member chưa thanh toán phí rút hàng trên app */}
        {requiresFeeConfirmation && (
          <div
            role="alert"
            className="rounded-xl border-2 border-[#BA1A1A] bg-[#FFEBEE]/30 p-3.5 space-y-2.5 text-xs"
          >
            <p className="font-bold text-[#BA1A1A] leading-snug">
              Member chưa trả phí rút hàng {money(item.feeCharged)}. Nhắc Member trả trên app ReHome (Ví hoặc VNPay), trả xong bấm Tải lại để bàn giao.
            </p>
            {onRefreshTasks && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  loading={tasksLoading}
                  className="text-xs px-3 py-1.5 border-[#BA1A1A] text-[#BA1A1A] hover:bg-[#FFEBEE]"
                  onClick={() => onRefreshTasks()}
                >
                  Tải lại
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="pt-3 border-t border-neutral space-y-3">
          <p className={`text-[11px] leading-relaxed ${canHandover ? 'font-semibold text-[#006B2C]' : 'text-[#5B6776]'}`}>
            {requiresFeeConfirmation
              ? 'Member cần trả phí rút hàng trên app trước khi bàn giao.'
              : !canHandover
                ? 'Cần đối chiếu Mã hàng hóa và tích xác nhận để hoàn tất.'
                : 'Sẵn sàng bàn giao.'}
          </p>
          <div className="flex items-center justify-end gap-2.5">
            <Button
              variant="outline"
              type="button"
              size="sm"
              disabled={handoverLoading}
              className="min-w-[96px] whitespace-nowrap"
              onClick={() => setConfirmHandover(null)}
            >
              Hủy bỏ
            </Button>
            <Button
              type="button"
              size="sm"
              loading={handoverLoading}
              disabled={!canHandover}
              className={`min-w-[160px] whitespace-nowrap font-bold ${canHandover
                ? 'bg-[#006B2C] text-white hover:bg-[#005523]'
                : 'bg-[#efefef] text-[#9a9a9a] cursor-not-allowed'
                }`}
              onClick={() => executeHandover(confirmHandover.item, confirmHandover.context)}
            >
              {context === 'ITEM_WITHDRAWAL' ? 'Xác nhận bàn giao' : 'Xác nhận đã bàn giao'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}

export function CounterWorkflowGuide({ recentServed, reopen, loading }) {
  if (!recentServed || !recentServed.length) return null;

  return (
    <div className="rounded-2xl border border-neutral bg-surface overflow-hidden shadow-sm">
      <div className="bg-background border-b border-neutral px-4 py-3 text-xs font-bold text-text">
        Đã phục vụ gần đây
      </div>
      <div className="divide-y divide-neutral">
        {recentServed.map((item) => (
          <div key={item.memberCode} className="p-3.5 flex items-center justify-between text-xs">
            <div>
              <p className="font-semibold text-text">
                {item.name} · {item.memberCode}
              </p>
              <p className="text-[11px] text-textSecondary">{item.taskNote}</p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => reopen(item)}
              className="px-2.5 py-1 text-xs border border-[#8a8a8a] rounded bg-white hover:bg-[#F0F5EE] font-semibold cursor-pointer"
            >
              Mở lại
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CounterMemberResults({ submitted, results, resultList, selected, choose }) {
  return (
    <div className="rounded-2xl border border-[#8a8a8a] bg-white overflow-hidden shadow-sm">
      <div className="bg-[#f4f4f4] border-b border-[#8a8a8a] px-4 py-3 text-xs font-bold text-[#191C19]">
        Kết quả
      </div>
      <div className="p-4 space-y-3">
        {!submitted && !results.loading && !resultList.length && (
          <div className="py-3 text-center space-y-1">
            <p className="text-xs font-semibold text-[#5B6776]">Chưa tra cứu</p>
            <p className="text-[11px] text-[#717971]">
              Nhập mã Member, số điện thoại hoặc quét QR bên trái để tìm khách.
            </p>
          </div>
        )}

        {submitted && !results.loading && !resultList.length && (
          <p className="text-xs text-[#BA1A1A] font-semibold py-2">
            Không tìm thấy Member phù hợp với thông tin đã nhập.
          </p>
        )}

        {resultList.map((member) => {
          const isItemChosen = selected?.memberId === member.memberId;
          return (
            <div
              key={member.memberId}
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${isItemChosen ? 'border-2 border-[#2b2b2b] bg-[#f4f5f4]' : 'border-[#c4c4c4] bg-[#fcfdfc]'
                }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#006B2C]/10 text-[#006B2C] font-bold flex items-center justify-center text-xs shrink-0">
                  {(member.fullName || member.name || 'M')[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#191C19] truncate">
                    {member.fullName || member.name}
                  </p>
                  <p className="text-[11px] text-[#717971] truncate">
                    {member.memberCode} · {member.phone}
                  </p>
                </div>
              </div>
              <Button
                variant={isItemChosen ? 'primary' : 'outline'}
                onClick={() => choose(member)}
                className="text-xs py-1.5 px-3 shrink-0"
              >
                Chọn Member {member.memberCode}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const COUNTER_STEP_META = {
  START_INSPECTION: {
    header: 'Đã duyệt online — Tiếp nhận & Kiểm định',
    actionLabel: 'Bắt đầu kiểm định',
  },
  INSPECTION: {
    header: 'Đang kiểm định tại quầy',
    actionLabel: 'Tiếp tục kiểm định',
  },
  AWAIT_MEMBER_CONFIRM: {
    header: 'Đã lập biên nhận — Chờ Member xác nhận',
    actionLabel: 'Xem biên nhận chờ xác nhận',
  },
  STOCK_IN: {
    header: 'Member đã xác nhận — Sẵn sàng nhận hàng vào điểm ký gửi',
    actionLabel: 'Tiếp tục nhận hàng vào điểm ký gửi',
  },
  REVIEW_FORM: {
    header: 'Form ký gửi chờ duyệt',
    actionLabel: 'Mở duyệt form',
  },
};

function resolveCounterSellingPrice(task) {
  if (!task) return null;
  const candidate =
    task.currentPrice ??
    task.sellingPrice ??
    task.agreedPrice ??
    task.product?.currentPrice ??
    null;
  return candidate != null && candidate !== '' ? candidate : null;
}

export function counterFormWorkflowPriority(task) {
  if (!task) return 99;
  const step = String(task.resumeStep || '').trim().toUpperCase();
  const status = String(task.status || '').trim().toUpperCase();
  // Luồng U9: nhận hàng vào điểm ký gửi -> kiểm định -> chờ duyệt
  if (step === 'STOCK_IN' || status === 'WAITING_STOCK_IN') return 0;
  if (
    ['START_INSPECTION', 'INSPECTION', 'AWAIT_MEMBER_CONFIRM'].includes(step) ||
    ['APPROVED', 'INSPECTING', 'WAITING_CONFIRMATION'].includes(status)
  ) {
    return 1;
  }
  if (step === 'REVIEW_FORM' || status === 'PENDING') return 2;
  return 3;
}

function resolveCounterTaskAction(task) {
  if (isCounterFormStocked(task)) {
    return { header: 'Sản phẩm đã nhận vào điểm ký gửi', actionLabel: null };
  }
  const step = String(task?.resumeStep || '').trim().toUpperCase();
  if (step && COUNTER_STEP_META[step]) {
    return COUNTER_STEP_META[step];
  }
  const status = String(task?.status || '').trim().toUpperCase();
  if (status === 'WAITING_STOCK_IN') return COUNTER_STEP_META.STOCK_IN;
  if (status === 'WAITING_CONFIRMATION') return COUNTER_STEP_META.AWAIT_MEMBER_CONFIRM;
  if (status === 'INSPECTING') return COUNTER_STEP_META.INSPECTION;
  if (status === 'APPROVED') return COUNTER_STEP_META.START_INSPECTION;
  if (status === 'PENDING') return COUNTER_STEP_META.REVIEW_FORM;
  return { header: 'Form ký gửi', actionLabel: null };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveCounterFormCode(task) {
  const explicit = String(task?.formNo || task?.formCode || '').trim();
  if (explicit && !UUID_RE.test(explicit)) return explicit;
  const rawId = String(task?.formId || task?.id || explicit || '').trim();
  if (!rawId) return '';
  if (UUID_RE.test(rawId)) return `#${rawId.slice(0, 8).toUpperCase()}`;
  return rawId;
}

function resolveCounterTaskPhotos(task) {
  if (!task) return [];
  const seen = new Set();
  const urls = [];
  const push = (val) => {
    const url = typeof val === 'string' ? val.trim() : String(val?.url || val?.imageUrl || '').trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  };
  push(task.thumbnailUrl);
  push(task.productPhotoUrl);
  push(task.photoUrl);
  push(task.coverPhoto);
  push(task.imageUrl);
  push(task.product?.thumbnailUrl);
  push(task.product?.photoUrl);
  for (const list of [task.photos, task.photoUrls, task.product?.photos, task.product?.photoUrls]) {
    if (Array.isArray(list)) list.forEach(push);
  }
  return urls;
}

  function buildCounterConsignmentNavState(form, selectedMember) {
    return {
      form,
      identified: true,
      fromCounter: true,
      counterMember: selectedMember
        ? {
          memberId: selectedMember.memberId || selectedMember.accountId || selectedMember.id || null,
          memberCode: selectedMember.memberCode || '',
          phone: selectedMember.phone || '',
          fullName: selectedMember.fullName || selectedMember.name || '',
        }
        : null,
    };
  }

  function CounterItemDetailModal({ detailTask, selectedMember = null, onClose }) {
    const [lightboxIndex, setLightboxIndex] = useState(null);
    const [fetchedDetail, setFetchedDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const taskFormId = detailTask?.formId || detailTask?.id || null;

    useEffect(() => {
      setLightboxIndex(null);
      setFetchedDetail(null);
      if (!detailTask || !taskFormId) {
        setDetailLoading(false);
        return undefined;
      }

      const controller = new AbortController();
      let active = true;
      setDetailLoading(true);

      Promise.resolve(consignmentService.read(taskFormId, { signal: controller.signal }))
        .then((res) => {
          if (!active || !res) return;
          setFetchedDetail(res);
        })
        .catch(() => {
          // Keep available summary fields if detail fetch fails or is unavailable
        })
        .finally(() => {
          if (active) setDetailLoading(false);
        });

      return () => {
        active = false;
        controller.abort();
      };
    }, [detailTask, taskFormId]);

    const mergedTask = React.useMemo(() => {
      if (!detailTask) return null;
      if (!fetchedDetail) return detailTask;
      const fetchedFormNo = String(fetchedDetail.formNo || '').trim();
      const taskFormNo = String(detailTask.formNo || detailTask.formCode || '').trim();
      const resolvedFormNo =
        (fetchedFormNo && !UUID_RE.test(fetchedFormNo) ? fetchedFormNo : '') ||
        (taskFormNo && !UUID_RE.test(taskFormNo) ? taskFormNo : '') ||
        null;
      const fetchedPhotos = resolveCounterTaskPhotos(fetchedDetail);
      const taskPhotos = resolveCounterTaskPhotos(detailTask);
      return {
        ...fetchedDetail,
        ...detailTask,
        ...(resolvedFormNo ? { formNo: resolvedFormNo } : {}),
        categoryName: detailTask.categoryName || fetchedDetail.categoryName || (typeof fetchedDetail.category === 'string' ? fetchedDetail.category : fetchedDetail.category?.name) || '',
        brandName: detailTask.brandName || fetchedDetail.brandName || (typeof fetchedDetail.brand === 'string' ? fetchedDetail.brand : fetchedDetail.brand?.name) || '',
        size: detailTask.size || fetchedDetail.size || '',
        condition: detailTask.condition || detailTask.itemCondition || fetchedDetail.condition || fetchedDetail.itemCondition || '',
        description: detailTask.description || fetchedDetail.description || '',
        bringInDeadline: detailTask.bringInDeadline || detailTask.bringDeadline || fetchedDetail.bringInDeadline || fetchedDetail.bringDeadline || null,
        approvedAt: detailTask.approvedAt || detailTask.reviewedAt || fetchedDetail.approvedAt || fetchedDetail.reviewedAt || null,
        createdAt: detailTask.createdAt || fetchedDetail.createdAt || null,
        photos: fetchedPhotos.length > 0 ? fetchedPhotos : taskPhotos,
        status: detailTask.status || fetchedDetail.status,
        resumeStep: detailTask.resumeStep || fetchedDetail.resumeStep,
      };
    }, [detailTask, fetchedDetail]);

    const detailSku = mergedTask?.productSku || mergedTask?.sku || mergedTask?.product?.sku || '';
    const detailFormCode = resolveCounterFormCode(mergedTask);
    const detailIsStocked = isCounterFormStocked(mergedTask);
    const detailSellingPrice = resolveCounterSellingPrice(mergedTask);
    const detailPhotos = React.useMemo(() => resolveCounterTaskPhotos(mergedTask), [mergedTask]);
    const detailCategory = mergedTask?.categoryName || (typeof mergedTask?.category === 'object' ? mergedTask?.category?.name : mergedTask?.category) || '';
    const detailBrand = mergedTask?.brandName || (typeof mergedTask?.brand === 'object' ? mergedTask?.brand?.name : mergedTask?.brand) || '';
    const detailSize = mergedTask?.size || '';
    const detailCondition = mergedTask?.condition || mergedTask?.itemCondition || '';
    const detailDescription = mergedTask?.description || '';
    const detailBringDeadline = mergedTask?.bringInDeadline || mergedTask?.bringDeadline || null;
    const detailApprovedAt = mergedTask?.approvedAt || mergedTask?.reviewedAt || null;
    const { actionLabel: detailActionLabel } = resolveCounterTaskAction(mergedTask);

    return (
      <>
        <Modal
          isOpen={Boolean(detailTask)}
          title="Chi tiết sản phẩm tại quầy"
          onClose={() => {
            setLightboxIndex(null);
            onClose?.();
          }}
          size="md"
        >
          {mergedTask && (
            <div className="space-y-4 text-xs text-textSecondary">
              {detailPhotos.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#5B6776]">
                    Ảnh khách chụp ({detailPhotos.length}) · bấm để xem ảnh lớn
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {detailPhotos.map((src, idx) => (
                      <button
                        key={`${src}-${idx}`}
                        type="button"
                        onClick={() => setLightboxIndex(idx)}
                        className="group relative h-20 w-20 rounded-xl overflow-hidden border border-[#DDE5D9] bg-[#F6F9F4] cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
                        title={`Phóng to ảnh ${idx + 1}`}
                      >
                        <img
                          src={src}
                          alt={`${mergedTask.name || mergedTask.productName || 'Ảnh sản phẩm'} ${idx + 1}`}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/65 text-white text-[9px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          Phóng to
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {detailLoading && (
                <p role="status" className="text-[11px] text-[#5B6776]">
                  Đang tải thêm thông tin chi tiết phiếu ký gửi...
                </p>
              )}
              <div className="rounded-xl border border-neutral bg-[#F6F9F4] p-3.5 space-y-2">
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Sản phẩm:</span>
                  <span className="font-bold text-text text-right">{mergedTask.name || mergedTask.productName || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Mã form:</span>
                  <span className="font-mono font-bold text-text text-right break-all">{detailFormCode || '—'}</span>
                </div>
                {detailSku && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Mã hàng hóa:</span>
                    <span className="font-mono font-bold text-text text-right">{detailSku}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Danh mục:</span>
                  <span className="text-text text-right">{detailCategory || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Thương hiệu:</span>
                  <span className="text-text text-right">{detailBrand || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Kích cỡ:</span>
                  <span className="text-text text-right">{detailSize || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Tình trạng:</span>
                  <span className="text-text text-right">{detailCondition ? formatConditionLabel(detailCondition) : '—'}</span>
                </div>
                {detailBringDeadline && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Hạn mang tới:</span>
                    <span className="font-semibold text-text text-right">{formatDateTimeNoSeconds(detailBringDeadline)}</span>
                  </div>
                )}
                {!detailIsStocked && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Giá mong muốn:</span>
                    <span className="font-bold text-text text-right">{mergedTask.desiredPrice != null ? money(mergedTask.desiredPrice) : '—'}</span>
                  </div>
                )}
                {detailSellingPrice != null && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">{detailIsStocked ? 'Giá bán:' : 'Giá bán / chốt:'}</span>
                    <span className="font-bold text-[#006B2C] text-right">{money(detailSellingPrice)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center gap-4">
                  <span className="font-semibold shrink-0">Trạng thái:</span>
                  <Status>{mergedTask.status}</Status>
                </div>
                {
                  mergedTask.receiptId && (
                    <div className="flex justify-between gap-4">
                      <span className="font-semibold shrink-0">Biên nhận:</span>
                      <span className="font-semibold text-text text-right">
                        {mergedTask.confirmedAt ? 'Biên nhận đã xác nhận' : 'Biên nhận chờ xác nhận'}
                      </span>
                    </div>
                  )
                }
                {
                  mergedTask.createdAt && (
                    <div className="flex justify-between gap-4">
                      <span className="font-semibold shrink-0">Ngày tạo:</span>
                      <span className="text-text text-right">{formatDateTimeNoSeconds(mergedTask.createdAt)}</span>
                    </div>
                  )
                }
                {detailApprovedAt && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Duyệt lúc:</span>
                    <span className="text-text text-right">{formatDateTimeNoSeconds(detailApprovedAt)}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-neutral">
                  <span className="font-semibold block mb-1">Mô tả:</span>
                  <p className="text-text leading-relaxed whitespace-pre-line">{detailDescription || '—'}</p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={onClose} className="whitespace-nowrap">
                  Đóng
                </Button>
                {taskFormId && (
                  <Link
                    to={`/moderator/consignments/${encodeURIComponent(taskFormId)}`}
                    state={buildCounterConsignmentNavState(mergedTask, selectedMember)}
                    className="inline-flex items-center justify-center rounded-xl border border-neutral bg-white px-3 py-1.5 text-xs font-semibold text-text hover:bg-[#F6F9F4] whitespace-nowrap"
                  >
                    Mở phiếu ký gửi
                  </Link>
                )}
                {detailActionLabel && taskFormId ? (
                  <Link
                    to={`/moderator/consignments/${encodeURIComponent(taskFormId)}`}
                    state={buildCounterConsignmentNavState(mergedTask, selectedMember)}
                    className="inline-flex items-center justify-center rounded-xl bg-[#006B2C] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#005523] whitespace-nowrap"
                  >
                    {detailActionLabel}
                  </Link>
                ) : (
                  detailSku && (
                    <Link
                      to={`/moderator/inventory/${encodeURIComponent(detailSku)}`}
                      className="inline-flex items-center justify-center rounded-xl bg-[#006B2C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#005523] whitespace-nowrap"
                    >
                      Xem sản phẩm
                    </Link>
                  )
                )}
              </div>
            </div>
          )}
        </Modal>
        {lightboxIndex !== null && detailPhotos.length > 0 && (
          <ImageLightbox
            isOpen={lightboxIndex !== null}
            onClose={() => setLightboxIndex(null)}
            images={detailPhotos}
            initialIndex={lightboxIndex}
            title={mergedTask?.name || mergedTask?.productName || 'Ảnh sản phẩm'}
          />
        )}
      </>
    );
  }

    export function CounterConsignmentTasks({ taskGroups, sectionNumber = 1, selectedMember = null }) {
      const [detailTask, setDetailTask] = useState(null);
      const [lightboxState, setLightboxState] = useState(null);

      return (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#191C19]">
              {sectionNumber}. Ký gửi của khách
            </h4>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8F5E9] text-[#006B2C]">
              {taskGroups.pendingForms.length}
            </span>
          </div>
          {taskGroups.pendingForms.map((task) => {
            const { actionLabel } = resolveCounterTaskAction(task);
            const sku = task.productSku || task.sku || task.product?.sku;
            const formCode = resolveCounterFormCode(task);
            const stocked = isCounterFormStocked(task);
            const sellingPrice = resolveCounterSellingPrice(task);
            const photos = resolveCounterTaskPhotos(task);
            const firstPhoto = photos[0] || null;
            const productTitle = task.name || task.productName || 'Sản phẩm ký gửi';
            const deadlineValue = task.bringInDeadline || task.deadline || task.pickupDeadline || null;
            const urgency = getDeadlineUrgency(deadlineValue);

            const cardBorderClass =
              urgency === 'overdue'
                ? 'border border-[#F04438] bg-[#FEF3F2]/25 ring-1 ring-[#F04438]/15'
                : urgency === 'urgent'
                  ? 'border border-[#F79009] bg-[#FFFAEB]/30 ring-1 ring-[#F79009]/15'
                  : 'border border-[#DDE5D9] bg-white hover:border-[#C5D4BF]';

            return (
              <div
                key={task.formId}
                data-deadline-urgency={urgency}
                className={`rounded-2xl ${cardBorderClass} overflow-hidden shadow-xs transition-colors`}
              >
                <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3.5">
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="w-14 h-14 rounded-xl border border-[#DDE5D9] bg-[#F6F9F4] overflow-hidden flex items-center justify-center shrink-0">
                      {firstPhoto ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxState({
                              images: photos,
                              index: 0,
                              title: productTitle,
                            })
                          }
                          className="w-full h-full block cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
                          title="Phóng to ảnh sản phẩm"
                        >
                          <img src={firstPhoto} alt={productTitle} className="w-full h-full object-cover" />
                        </button>
                      ) : (
                        <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-[#8FA092]">
                          checkroom
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {formCode && (
                          <span className="font-mono text-[11px] font-bold text-[#1F2A37] bg-[#F6F9F4] px-2 py-0.5 rounded-md border border-[#DDE5D9] whitespace-nowrap">
                            {formCode}
                          </span>
                        )}
                        <Status>{task.status}</Status>
                        {sku && (
                          <span className="font-mono text-[11px] font-semibold text-[#5B6776] bg-[#F6F9F4] px-2 py-0.5 rounded-md border border-[#DDE5D9] whitespace-nowrap">
                            Mã hàng hóa: {sku}
                          </span>
                        )}
                        {deadlineValue && (
                          <span
                            className={`text-[11px] whitespace-nowrap ${urgency === 'overdue'
                              ? 'font-semibold text-[#B42318]'
                              : urgency === 'urgent'
                                ? 'font-semibold text-[#B54708]'
                                : 'text-[#5B6776]'
                              }`}
                          >
                            Hạn mang đến: {formatDeadlineWithCountdown(deadlineValue)}
                          </span>
                        )}
                      </div>
                      <p className="font-bold text-sm text-[#191C19] truncate">{productTitle}</p>
                      {stocked ? (
                        sellingPrice != null ? (
                          <p className="text-xs text-[#5B6776]">
                            Giá bán: <span className="font-semibold text-[#006B2C]">{money(sellingPrice)}</span>
                          </p>
                        ) : null
                      ) : (
                        <p className="text-xs text-[#5B6776]">
                          {task.desiredPrice ? `Giá mong muốn: ${money(task.desiredPrice)}` : 'Đang có mặt tại quầy'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                    <TableActionButton
                      action="view"
                      onClick={() => setDetailTask(task)}
                    />
                    {actionLabel && (
                      <Link
                        to={`/moderator/consignments/${encodeURIComponent(task.formId)}`}
                        state={buildCounterConsignmentNavState(task, selectedMember)}
                      >
                        <Button size="sm" className="bg-[#2b2b2b] text-white hover:bg-black text-xs font-bold px-4 py-1.5 whitespace-nowrap">
                          {actionLabel}
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          <CounterItemDetailModal detailTask={detailTask} selectedMember={selectedMember} onClose={() => setDetailTask(null)} />
          {lightboxState && (
            <ImageLightbox
              isOpen={Boolean(lightboxState)}
              onClose={() => setLightboxState(null)}
              images={lightboxState.images || []}
              initialIndex={lightboxState.index ?? 0}
              title={lightboxState.title || 'Ảnh sản phẩm'}
            />
          )}
        </div>
      );
    }

    const OTHER_ITEM_FILTERS = [
      { key: 'ALL', label: 'Tất cả' },
      { key: 'ON_SALE', label: 'Đang bán' },
      { key: 'SOLD', label: 'Đã bán' },
      { key: 'OTHER', label: 'Trạng thái khác' },
    ];

    function matchesOtherItemFilter(task, filterKey) {
      if (filterKey === 'ALL') return true;
      const status = String(task?.status || '').trim().toUpperCase();
      if (filterKey === 'ON_SALE') return status === 'ON_SALE';
      if (filterKey === 'SOLD') return status === 'SOLD';
      if (filterKey === 'OTHER') return status !== 'ON_SALE' && status !== 'SOLD';
      return true;
    }

      export function CounterOtherItemsSection({ items = [], selectedMember = null }) {
        const [expanded, setExpanded] = useState(false);
        const [filterKey, setFilterKey] = useState('ALL');
        const [detailTask, setDetailTask] = useState(null);

        if (!items.length) return null;

        const filteredItems = items.filter((item) => matchesOtherItemFilter(item, filterKey));

        return (
          <section
            aria-label="Món khác của khách"
            className="rounded-2xl border border-neutral bg-white overflow-hidden shadow-sm"
          >
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="w-full px-4 py-3 bg-[#F6F9F4] hover:bg-[#EDF4EA] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#191C19]">
                  Món khác của khách
                </h4>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-neutral text-[#5B6776]">
                  {items.length} món
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#006B2C] shrink-0">
                <span>{expanded ? 'Thu gọn' : 'Mở rộng'}</span>
                <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">
                  {expanded ? 'expand_less' : 'expand_more'}
                </span>
              </span>
            </button>

            {expanded && (
              <div className="p-4 space-y-3 border-t border-neutral">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc món khác của khách">
                  {OTHER_ITEM_FILTERS.map((f) => {
                    const count = items.filter((item) => matchesOtherItemFilter(item, f.key)).length;
                    const active = filterKey === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setFilterKey(f.key)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${active
                          ? 'border-[#006B2C] bg-[#006B2C] text-white'
                          : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4] hover:text-text'
                          }`}
                      >
                        {f.label} ({count})
                      </button>
                    );
                  })}
                </div>

                {filteredItems.length === 0 ? (
                  <p className="py-3 text-center text-xs text-textSecondary">
                    Không có món nào khớp bộ lọc đã chọn.
                  </p>
                ) : (
                  <div className="divide-y divide-neutral rounded-xl border border-neutral/80 overflow-hidden">
                    {filteredItems.map((task) => {
                      const sku = task.productSku || task.sku || task.product?.sku;
                      const stocked = isCounterFormStocked(task);
                      const sellingPrice = resolveCounterSellingPrice(task);
                      return (
                        <div
                          key={task.formId || task.id}
                          className="px-3.5 py-2.5 bg-white hover:bg-[#F6F9F4]/60 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-semibold text-[#191C19] truncate">
                              {task.name || task.productName || 'Sản phẩm ký gửi'}
                            </span>
                            {sku && (
                              <span className="font-mono text-[11px] text-[#5B6776] bg-[#F6F9F4] px-1.5 py-0.5 rounded border border-neutral shrink-0">
                                {sku}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            {stocked && sellingPrice != null && (
                              <span className="text-xs font-semibold text-[#006B2C] whitespace-nowrap">
                                Giá bán: {money(sellingPrice)}
                              </span>
                            )}
                            <Status>{task.status}</Status>
                            <TableActionButton action="view" onClick={() => setDetailTask(task)} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <CounterItemDetailModal detailTask={detailTask} selectedMember={selectedMember} onClose={() => setDetailTask(null)} />
          </section>
        );
      }

      export function CounterStepBar({ selected, confirmed }) {
        const activeStep = !selected ? 1 : !confirmed ? 2 : 3;
        const steps = [
          { num: 1, label: 'Tra cứu khách' },
          { num: 2, label: 'Đối chiếu danh tính' },
          { num: 3, label: 'Xử lý tại quầy' },
        ];

        return (
          <nav aria-label="Tiến trình tiếp nhận tại quầy" className="rounded-2xl border border-neutral bg-white px-4 py-3 shadow-sm">
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4">
              {steps.map((step) => {
                const isDone = step.num < activeStep;
                const isCurrent = step.num === activeStep;
                return (
                  <li
                    key={step.num}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${isCurrent
                      ? 'bg-[#E8F5E9] text-[#006B2C] border border-[#A5D6A7]'
                      : isDone
                        ? 'bg-[#F6F9F4] text-[#006B2C] border border-neutral'
                        : 'bg-background/60 text-[#5B6776] border border-transparent'
                      }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${isCurrent || isDone
                        ? 'bg-[#006B2C] text-white'
                        : 'bg-[#DDE5D9] text-[#5B6776]'
                        }`}
                    >
                      {isDone ? '✓' : step.num}
                    </span>
                    <span className="truncate">{step.label}</span>
                  </li>
                );
              })}
            </ol>
          </nav>
        );
      }

      export function CounterCollapsedLookup({ selected }) {
        if (!selected) return null;
        return (
          <div className="rounded-2xl border border-neutral bg-white px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 text-xs">
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#006B2C] shrink-0">
                person_search
              </span>
              <span className="text-[#5B6776] shrink-0">Khách đang chọn:</span>
              <span className="font-bold text-[#191C19] truncate">
                {selected.fullName || selected.name || 'Member'}
              </span>
              {selected.memberCode && (
                <span className="font-mono font-semibold text-[#5B6776] shrink-0">
                  · {selected.memberCode}
                </span>
              )}
              {selected.phone && (
                <span className="text-[#5B6776] shrink-0 hidden sm:inline">
                  · {selected.phone}
                </span>
              )}
            </div>
          </div>
        );
      }

      export function CounterMemberSummary({ selected, expiresAt }) {
        const expiryTimeLabel = (() => {
          if (!expiresAt) return null;
          const ms = Date.parse(expiresAt);
          if (!Number.isFinite(ms)) return null;
          return new Date(ms).toLocaleTimeString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            hour: '2-digit',
            minute: '2-digit',
          });
        })();
        return (
          <div className="rounded-2xl border border-[#006B2C] bg-[#E8F5E9]/50 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-[#006B2C] text-white font-extrabold flex items-center justify-center text-xl shadow-sm">
                {(selected.fullName || selected.name || 'M')[0].toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-[#191C19]">{selected.fullName || selected.name}</h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#006B2C] text-white">
                    Đã xác nhận danh tính
                  </span>
                </div>
                <p className="text-xs text-[#5B6776] mt-0.5">
                  {selected.memberCode} · {selected.phone || '—'} ·{' '}
                  {expiryTimeLabel ? `Phiên xác nhận hiệu lực đến ${expiryTimeLabel}` : 'Phiên xác nhận hiệu lực 15 phút'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/moderator/donations?donorName=${encodeURIComponent(selected.fullName || selected.name || '')}`}
              >
                <Button variant="outline" className="text-xs whitespace-nowrap">
                  Ghi nhận quyên góp
                </Button>
              </Link>
              <Link to="/moderator/inbox">
                <Button variant="outline" className="text-xs whitespace-nowrap">
                  Nhắn cho khách
                </Button>
              </Link>
            </div>
          </div>
        );
      }

      export function CounterIdentityPanel({ selected, results, confirmed, confirmIdentity, reset }) {
        return (
          <div className="rounded-2xl border-2 border-[#2b2b2b] bg-white p-6 shadow-sm space-y-5">
            <div className="border-b border-[#d4d4d4] pb-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#717971]">Họ và tên</p>
              <h2 className="text-2xl font-extrabold text-[#191C19] mt-1">
                {selected.fullName || selected.name}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-[#d4d4d4] pb-4 text-xs">
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Mã Member</p>
                <p className="font-bold text-sm text-[#191C19] mt-0.5">{selected.memberCode}</p>
              </div>
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Số điện thoại</p>
                <p className="font-bold text-sm text-[#191C19] mt-0.5">{selected.phone || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Email đăng ký</p>
                <p className="font-bold text-sm text-[#191C19] mt-0.5">{selected.email || '—'}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-[#5B6776]">
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Tham gia từ</p>
                <p className="font-medium text-[#191C19] mt-0.5">
                  {selected.joinedAt
                    ? new Date(selected.joinedAt).toLocaleDateString('vi-VN', { month: '2-digit', year: 'numeric' })
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Đến điểm ký gửi gần nhất</p>
                <p className="font-medium text-[#191C19] mt-0.5">
                  {selected.lastWarehouseVisit
                    ? new Date(selected.lastWarehouseVisit).toLocaleDateString('vi-VN')
                    : 'Lần đầu đến điểm ký gửi'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#717971] uppercase font-bold">Lịch sử</p>
                <p className="font-medium text-[#191C19] mt-0.5">
                  {typeof selected.violationSummary === 'object' && selected.violationSummary !== null
                    ? (selected.violationSummary.totalViolations > 0
                      ? `${selected.violationSummary.totalViolations} lần vi phạm`
                      : 'Chưa có vi phạm')
                    : (selected.violationSummary || 'Chưa có vi phạm')}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#8a8a8a] bg-[#fcfdfc] p-4 space-y-2">
              <h3 className="text-xs font-bold text-[#191C19] uppercase tracking-wide">
                Đang ký gửi tại điểm ký gửi này · {selected.activeConsignments?.length || 0} món
              </h3>
              {selected.activeConsignments && selected.activeConsignments.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {selected.activeConsignments.map((tag, i) => {
                    const name = typeof tag === 'object' && tag !== null
                      ? (tag.productName || tag.formNo || 'Món ký gửi')
                      : tag;
                    return (
                      <span key={i} className="px-2.5 py-1 rounded border border-[#a8a8a8] bg-white text-xs text-[#414942]">
                        {name}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#717971]">Không có món hàng nào đang ký gửi tại điểm ký gửi này.</p>
              )}
            </div>

            <div className="flex gap-4">
              <Button
                className="flex-[2] py-3.5 text-sm font-bold bg-[#2b2b2b] text-white hover:bg-black"
                loading={results.busy}
                disabled={confirmed}
                onClick={confirmIdentity}
              >
                Tôi đã đối chiếu đúng Member
              </Button>
              <Button variant="outline" className="flex-1 py-3.5 text-sm font-semibold" onClick={reset}>
                Tra cứu lại
              </Button>
            </div>
          </div>
        );
      }

      export function CounterLookupForm({ handleFormSubmit, kind, setKind, memberCodeInputRef, query, setQuery, setScanner }) {
        return (
          <div className="rounded-2xl border-2 border-[#2b2b2b] bg-white p-6 shadow-sm space-y-5">
            <div>
              <h2 className="text-base font-bold text-[#191C19]">
                Hỏi khách mã Member hoặc số điện thoại
              </h2>
              <p className="mt-1 text-xs text-[#5B6776] leading-relaxed">
                Mã Member nằm ở mục Cá nhân trong ứng dụng. Khách không mở được app thì dùng số điện thoại đã đăng ký.
              </p>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              {/* Hidden select kept for backwards-compatibility with legacy test queries */}
              <select
                id="lookup-kind-select"
                aria-label="Tra cứu bằng"
                className="hidden"
                tabIndex={-1}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="memberCode">Mã Member</option>
                <option value="phone">Số điện thoại</option>
              </select>

              <div>
                <label htmlFor="lookup-query-input" className="block text-xs font-bold text-[#191C19] mb-1.5">
                  Mã Member hoặc số điện thoại
                </label>
                <input
                  ref={memberCodeInputRef}
                  id="lookup-query-input"
                  type="text"
                  aria-label={kind === 'phone' ? 'Số điện thoại' : 'Mã Member'}
                  placeholder="VD: MB000001 hoặc 0901234567"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border-2 border-[#006B2C] bg-white px-4 py-3 text-base sm:text-lg font-semibold tracking-wide text-[#1F2A37] placeholder:text-[#5B6776] focus:border-[#006B2C] focus:outline-none focus:ring-2 focus:ring-[#006B2C]/25 transition-colors"
                />
                <p className="mt-1.5 text-[11px] text-[#5B6776]">
                  Hệ thống tự động nhận diện mã Member (có hoặc không có dấu gạch ngang) hoặc số điện thoại bắt đầu bằng 0.
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Button
                  type="submit"
                  disabled={!query.trim()}
                  className="flex-1 py-3 text-sm font-bold bg-[#2b2b2b] text-white hover:bg-black"
                >
                  Tra cứu
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setScanner(true)}
                  className="py-3 px-4 text-xs font-semibold"
                >
                  Quét QR Member
                </Button>
              </div>
            </form>
          </div>
        );
      }
