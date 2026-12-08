import { ConsignmentInspectionForm } from './ConsignmentInspectionForm.jsx';
import React, { useState } from "react";
import { Link } from "react-router-dom";

import Button from "../../../../components/common/Button.jsx";
import ImageLightbox from "../../../../components/common/ImageLightbox.jsx";
import { ConfirmDialog } from "../../../../components/common/index.js";
import { consignmentService, queueService } from "../../services/warehouseApi.js";

import { Field, money, formatDateOnly, formatDateTimeNoSeconds } from "../WarehouseUi.jsx";

import { CHECKLIST_ITEMS, SAMPLE_REASONS } from "../../pages/ConsignmentDetailPage.config.js";
import { formatConditionLabel, normalizeConsignmentForm } from "../../models/consignmentModel.js";
import { notifyWarehouseChanged } from "../../hooks/warehouseHooks.jsx";

export function ConsignmentRejectedResultPanel({ form, counterBackUrl = '/moderator/counter', fromCounter = false }) {
  if (!form) return null;
  const stage = String(form.rejectStage || '').trim().toUpperCase();
  const isCounterReturn = stage === 'COUNTER' || form.status === 'RETURNED_ONSITE';
  const rawTime = form.rejectedAt ? formatDateTimeNoSeconds(form.rejectedAt) : '';
  const timeText = rawTime && rawTime !== '—' ? rawTime : '';
  const handlerName =
    form.rejectedByName ||
    form.rejectedBy?.fullName ||
    form.moderator?.fullName ||
    form.moderatorName ||
    '';

  const baseTitle = isCounterReturn ? 'Đã trả lại món tại quầy' : 'Đã từ chối form';
  const titleWithTime = timeText ? `${baseTitle} lúc ${timeText}` : baseTitle;
  const headline = handlerName ? `${titleWithTime} · ${handlerName}` : titleWithTime;

  return (
    <div
      data-testid="consignment-rejected-result"
      role="status"
      className="rounded-2xl border border-[#FECDCA] bg-[#FEF3F2] p-5 shadow-sm space-y-3"
    >
      <div className="space-y-1">
        <p className="text-sm font-bold text-[#B42318]">{headline}</p>
        {form.rejectReason && (
          <p className="text-xs text-[#7A271A] leading-relaxed">
            <span className="font-semibold">Lý do:</span> {form.rejectReason}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {isCounterReturn ? (
          <>
            <Link to={counterBackUrl}>
              <Button variant="primary" className="text-xs font-bold">
                Về Quầy tiếp nhận
              </Button>
            </Link>
            <Link to="/moderator/consignments?status=REJECTED">
              <Button variant="outline" className="text-xs font-semibold">
                Về danh sách form
              </Button>
            </Link>
          </>
        ) : (
          <>
            <Link to="/moderator/consignments?status=REJECTED">
              <Button variant="primary" className="text-xs font-bold">
                Về danh sách form
              </Button>
            </Link>
            {fromCounter && (
              <Link to={counterBackUrl}>
                <Button variant="outline" className="text-xs font-semibold">
                  Về Quầy tiếp nhận
                </Button>
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ConsignmentReturnPanel({ resource, formId, proof, returnReason, returnNote, setFeedback, setReturnReason, returnReasons, setReturnNote, errors, onClose, cache, currentUser }) {
  return (
    <div className="rounded-2xl border border-[#BA1A1A] bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-[#BA1A1A] uppercase tracking-wide">
          Trả đồ tại chỗ cho khách
        </h3>
      </div>
      <p className="text-[11px] text-[#5f5f5f] leading-relaxed">
        Hàng được trả lại ngay, <strong>không nhập điểm ký gửi</strong>. Khách nhận thông báo kèm lý do.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          resource.mutate(
            (opts) =>
              consignmentService.returnOnsite(
                formId,
                { ...proof, reason: returnReason, note: returnNote.trim() },
                opts,
              ),
            {
              skipRefresh: true,
              onSuccess: (returned) => {
                const trimmedNote = returnNote.trim();
                const reasonText = trimmedNote
                  ? (returnReason ? `${returnReason}: ${trimmedNote}` : trimmedNote)
                  : (returnReason || 'Không đạt kiểm định tại quầy');
                const currentModeratorId = currentUser?.accountId || currentUser?.id || null;
                const currentModeratorName = currentUser?.fullName || currentUser?.name || null;
                const returnedObj = returned && typeof returned === 'object' ? returned : {};
                resource.setData?.((prev) =>
                  normalizeConsignmentForm({
                    ...(prev || {}),
                    ...returnedObj,
                    status:
                      returnedObj.status && !['INSPECTING', 'APPROVED'].includes(returnedObj.status)
                        ? returnedObj.status
                        : 'REJECTED',
                    rejectStage: returnedObj.rejectStage || 'COUNTER',
                    rejectedAt: returnedObj.rejectedAt || new Date().toISOString(),
                    rejectReason: returnedObj.rejectReason || reasonText,
                    moderator:
                      returnedObj.moderator ||
                      prev?.moderator ||
                      (currentModeratorId || currentModeratorName
                        ? { id: currentModeratorId, fullName: currentModeratorName }
                        : null),
                    resumeStep: 'NONE',
                    allowedActions: [],
                  }),
                );
                cache?.evict(['consignments:', 'queue:', 'history:']);
                notifyWarehouseChanged(['consignments:', 'queue:', 'history:']);
                setFeedback({
                  type: 'success',
                  message: 'Đã xác nhận trả đồ tại chỗ cho Member.',
                });
                onClose?.();
              },
            },
          );
        }}
      >
        <Field label="Lý do không nhận / trả đồ">
          <select
            required
            className="rounded-xl border-neutral"
            value={returnReason}
            onChange={(e) => setReturnReason(e.target.value)}
          >
            <option value="">Chọn lý do theo quy định</option>
            {returnReasons.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Ghi chú thêm · tuỳ chọn"
          value={returnNote}
          onChange={(e) => setReturnNote(e.target.value)}
          error={errors.note}
          placeholder="Mô tả vết bẩn, lỗi rách..."
        />
        <div className="flex gap-2 pt-1">
          {onClose && (
            <Button
              variant="outline"
              type="button"
              onClick={onClose}
              className="flex-1 text-xs"
            >
              Hủy, quay lại
            </Button>
          )}
          <Button
            variant="danger"
            type="submit"
            disabled={!returnReason}
            loading={resource.busy}
            className="flex-1 text-xs font-bold py-2.5"
          >
            Xác nhận trả đồ tại chỗ cho Member
          </Button>
        </div>
      </form>
    </div>
  );
}

export function ConsignmentInspectionPanel({ allChecked, checkedCount, checklist, toggleCheck, price, term, conditionNote, declaredCondition, resource, formId, proof, setFeedback, setReceiptId, setCondition, errors, setPrice, setTerm, termOptions, consignmentConfig, onOpenReturn }) {
  return (
    <div className="rounded-2xl border-2 border-[#2b2b2b] bg-white p-5 space-y-5 shadow-sm">
      {/* Checklist 6 tiêu chí (KD-04) */}
      <div className="space-y-3">
        <div className="flex justify-between items-center border-b border-[#e0e0e0] pb-2">
          <h3 className="text-xs font-bold text-[#191C19] uppercase tracking-wide">
            Checklist kiểm định
          </h3>
          <span className={`text-xs font-bold ${allChecked ? 'text-[#006B2C]' : 'text-[#D97706]'}`}>
            {checkedCount} / {CHECKLIST_ITEMS.length} đã tích
          </span>
        </div>

        <div className="space-y-2">
          {CHECKLIST_ITEMS.map((item, idx) => (
            <label key={idx} className="flex items-start gap-2.5 text-xs text-[#191C19] cursor-pointer hover:bg-[#F9FAF9] p-1.5 rounded">
              <input
                type="checkbox"
                checked={!!checklist[idx]}
                onChange={() => toggleCheck(idx)}
                className="mt-0.5 rounded"
              />
              <span className="leading-tight">{item}</span>
            </label>
          ))}
        </div>

        <p className="text-[11px] text-[#5f5f5f] bg-[#f4f5f4] p-2.5 rounded border border-[#d4d4d4]">
          Phải tích đủ {CHECKLIST_ITEMS.length} mục mới chọn được kết luận <strong>Đạt</strong>. Nếu có tiêu chí không đạt, chọn Trả đồ tại chỗ.
        </p>
      </div>

      {/* Kết luận & Chốt giá (KD-05) */}
      <ConsignmentInspectionForm
        price={price}
        term={term}
        conditionNote={conditionNote}
        declaredCondition={declaredCondition}
        allChecked={allChecked}
        checkedCount={checkedCount}
        totalChecks={CHECKLIST_ITEMS.length}
        resource={resource}
        formId={formId}
        proof={proof}
        setFeedback={setFeedback}
        setReceiptId={setReceiptId}
        setCondition={setCondition}
        errors={errors}
        setPrice={setPrice}
        setTerm={setTerm}
        termOptions={termOptions}
        consignmentConfig={consignmentConfig}
        onOpenReturn={onOpenReturn}
      />
    </div>
  );
}

export function ConsignmentStartPanel({ resource, formId, queueId, currentUser, scope, proof, setFeedback, onOpenReturn, cache }) {
  return (
    <div className="rounded-2xl border-2 border-[#2b2b2b] bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-2">
        <h3 className="text-sm font-bold text-[#191C19]">Bắt đầu kiểm định tại quầy</h3>
        <span className="text-[10px] text-[#006B2C] font-semibold bg-[#E8F5E9] px-2 py-0.5 rounded-full">Đã xác nhận Member</span>
      </div>

      <p className="text-xs text-[#5B6776] leading-relaxed">
        Khách đang có mặt tại quầy cùng món hàng. Bấm bắt đầu kiểm định để lập biên bản, kiểm tra chất lượng và chốt giá với khách.
      </p>

      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          variant="primary"
          className="flex-1 py-3 font-bold text-xs shadow-sm"
          loading={resource.busy}
          onClick={() =>
            resource.mutate(
              async (opts) => {
                const started = await consignmentService.start(formId, proof, opts);
                const alreadyClaimed = Boolean(started?.claimedBy || started?.moderator?.id);
                if (!alreadyClaimed && queueId) {
                  try {
                    await queueService.claim(queueId, opts);
                  } catch (err) {
                    if (opts.signal?.aborted) throw err;
                  }
                }
                return started;
              },
              {
                skipRefresh: true,
                onSuccess: (started) => {
                  const currentModeratorId =
                    currentUser?.accountId || currentUser?.id || scope?.userId || null;
                  const currentModeratorName = currentUser?.fullName || currentUser?.name || null;
                  resource.setData?.((prev) =>
                    normalizeConsignmentForm({
                      ...(prev || {}),
                      ...(started && typeof started === 'object' ? started : {}),
                      status: started?.status && started.status !== 'APPROVED' ? started.status : 'INSPECTING',
                      resumeStep: started?.resumeStep || 'INSPECTION',
                      claimedBy:
                        started?.claimedBy ||
                        started?.moderator?.id ||
                        prev?.claimedBy ||
                        currentModeratorId,
                      moderator:
                        started?.moderator ||
                        prev?.moderator ||
                        (currentModeratorId
                          ? { id: currentModeratorId, fullName: currentModeratorName }
                          : null),
                      allowedActions: ['COMPLETE_INSPECTION', 'RETURN_ONSITE'],
                    }),
                  );
                  cache?.evict(['consignments:', 'queue:', 'history:']);
                  notifyWarehouseChanged(['consignments:', 'queue:', 'history:']);
                  setFeedback({
                    type: 'success',
                    message: 'Đã bắt đầu kiểm định tại quầy. Mời đối chiếu sản phẩm theo checklist.',
                  });
                },
              },
            )
          }
        >
          Bắt đầu kiểm định tại quầy
        </Button>
        {onOpenReturn && (
          <Button
            variant="outline"
            type="button"
            className="py-3 text-xs"
            onClick={onOpenReturn}
          >
            Trả đồ tại chỗ
          </Button>
        )}
      </div>
    </div>
  );
}

export function ConsignmentReviewPanel({ decision, setDecision, setRejectReason, rejectReason, errors, resource, formId, setFeedback, cache, currentUser }) {
  const [confirmDecision, setConfirmDecision] = useState(null);

  const executeApprove = () =>
    resource.mutate(
      async (opts) => {
        const approved = await queueService.approve(formId, opts);
        if (approved?.bringInDeadline || approved?.bringDeadline) return approved;
        try {
          return await consignmentService.read(formId, opts);
        } catch (error) {
          if (opts.signal?.aborted) throw error;
          // Approval has succeeded even if the deadline cannot be fetched.
          return approved;
        }
      },
      {
        skipRefresh: true,
        onSuccess: (approved) => {
          const deadline = approved?.bringInDeadline || approved?.bringDeadline || null;
          resource.setData?.((prev) => {
            const base = prev || {};
            const approvedObj = approved && typeof approved === 'object' ? approved : {};
            const nextStatus =
              approvedObj.status && approvedObj.status !== 'PENDING'
                ? approvedObj.status
                : 'APPROVED';
            return normalizeConsignmentForm({
              ...base,
              ...approvedObj,
              status: nextStatus,
              resumeStep: approvedObj.resumeStep || 'START_INSPECTION',
              bringDeadline: deadline ?? approvedObj.bringDeadline ?? base.bringDeadline ?? null,
              bringInDeadline: deadline ?? approvedObj.bringInDeadline ?? base.bringInDeadline ?? null,
              allowedActions: ['START_INSPECTION'],
            });
          });
          cache?.evict(['consignments:', 'queue:', 'history:']);
          notifyWarehouseChanged(['consignments:', 'queue:', 'history:']);
          setFeedback({
            type: 'success',
            message: deadline
                ? `Đã duyệt form ký gửi thành công! Hạn mang sản phẩm đến điểm ký gửi: ${formatDateOnly(deadline)}.`
                : 'Đã duyệt form ký gửi thành công!',
          });
        },
      },
    );

  const executeReject = () =>
    resource.mutate(
      (opts) => queueService.reject(formId, rejectReason.trim(), opts),
      {
        skipRefresh: true,
        onSuccess: (rejected) => {
          const reasonText = rejectReason.trim();
          const currentModeratorId = currentUser?.accountId || currentUser?.id || null;
          const currentModeratorName = currentUser?.fullName || currentUser?.name || null;
          resource.setData?.((prev) => {
            const base = prev || {};
            const rejectedObj = rejected && typeof rejected === 'object' ? rejected : {};
            return normalizeConsignmentForm({
              ...base,
              ...rejectedObj,
              status:
                rejectedObj.status && rejectedObj.status !== 'PENDING'
                  ? rejectedObj.status
                  : 'REJECTED',
              rejectStage: rejectedObj.rejectStage || 'REVIEW',
              rejectedAt: rejectedObj.rejectedAt || new Date().toISOString(),
              rejectReason: rejectedObj.rejectReason || reasonText,
              moderator:
                rejectedObj.moderator ||
                base.moderator ||
                (currentModeratorId || currentModeratorName
                  ? { id: currentModeratorId, fullName: currentModeratorName }
                  : null),
              resumeStep: 'NONE',
              allowedActions: [],
            });
          });
          cache?.evict(['consignments:', 'queue:', 'history:']);
          notifyWarehouseChanged(['consignments:', 'queue:', 'history:']);
          setFeedback({
            type: 'success',
            message: 'Đã từ chối form ký gửi và gửi lý do đến khách hàng.',
          });
        },
      },
    );

  return (
    <div className="rounded-2xl border-2 border-[#2b2b2b] bg-white p-5 space-y-4 shadow-sm">
      <h3 className="text-sm font-bold text-[#191C19]">Kết luận duyệt form</h3>

      {/* Radio 1: Duyệt */}
      <label
        className={`block p-3.5 rounded-xl border-2 cursor-pointer transition-colors ${decision === 'APPROVE' ? 'border-[#006B2C] bg-[#F0F7F2]' : 'border-[#d4d4d4]'}`}
        onClick={() => setDecision('APPROVE')}
      >
        <div className="flex items-start gap-2.5">
          <input
            type="radio"
            name="form-decision"
            checked={decision === 'APPROVE'}
            onChange={() => setDecision('APPROVE')}
            className="mt-1"
          />
          <div>
            <p className="font-bold text-xs text-[#191C19]">Duyệt — mời mang đến điểm ký gửi</p>
            <p className="text-[11px] text-[#5B6776] mt-0.5">Member mang sản phẩm đến điểm ký gửi ReHome trong thời hạn được thông báo</p>
          </div>
        </div>
      </label>

      {/* Radio 2: Từ chối */}
      <label
        className={`block p-3.5 rounded-xl border-2 cursor-pointer transition-colors ${decision === 'REJECT' ? 'border-[#D92D20] bg-[#FEF2F2]' : 'border-[#d4d4d4]'}`}
        onClick={() => setDecision('REJECT')}
      >
        <div className="flex items-start gap-2.5">
          <input
            type="radio"
            name="form-decision"
            checked={decision === 'REJECT'}
            onChange={() => setDecision('REJECT')}
            className="mt-1"
          />
          <div>
            <p className="font-bold text-xs text-[#191C19]">Từ chối kèm lý do</p>
            <p className="text-[11px] text-[#5B6776] mt-0.5">Member thấy lý do trong app, có thể sửa và gửi lại</p>
          </div>
        </div>
      </label>

      {/* Lý do mẫu (KD-02) */}
      {decision === 'REJECT' && (
        <div className="space-y-2 pt-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#717971]">Lý do mẫu</p>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_REASONS.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setRejectReason(r)}
                className="px-2.5 py-1 text-[11px] rounded border border-[#a8a8a8] bg-white hover:bg-[#F0F5EE] text-[#4a4a4a]"
              >
                {r}
              </button>
            ))}
          </div>
          <Field
            label="Lý do chi tiết"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            error={errors.reason}
            placeholder="Nhập lý do từ chối gửi tới Member..."
          />
        </div>
      )}

      <div className="flex gap-3 pt-2">
        {decision === 'APPROVE' ? (
          <Button
            variant="primary"
            className="w-full py-2.5 font-semibold text-sm"
            loading={resource.busy}
            onClick={() => setConfirmDecision('APPROVE')}
          >
            Duyệt form — Mời khách mang đến điểm ký gửi
          </Button>
        ) : (
          <Button
            variant="danger"
            className="w-full py-3 font-bold text-xs"
            disabled={!rejectReason.trim()}
            loading={resource.busy}
            onClick={() => setConfirmDecision('REJECT')}
          >
            Từ chối form ký gửi
          </Button>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmDecision === 'APPROVE'}
        onClose={() => {
          if (!resource.busy) setConfirmDecision(null);
        }}
        variant="primary"
        title="Xác nhận duyệt form ký gửi?"
        description="Khách hàng sẽ nhận được thông báo mang sản phẩm đến điểm ký gửi để kiểm định."
        confirmLabel="Duyệt form"
        loading={resource.busy}
        onConfirm={async () => {
          try {
            await executeApprove();
          } finally {
            setConfirmDecision(null);
          }
        }}
      />

      <ConfirmDialog
        isOpen={confirmDecision === 'REJECT'}
        onClose={() => {
          if (!resource.busy) setConfirmDecision(null);
        }}
        variant="danger"
        title="Xác nhận từ chối form ký gửi?"
        description="Form ký gửi sẽ bị từ chối và lý do sẽ được gửi trực tiếp đến khách hàng."
        details={
          <p className="mt-2 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
            Lý do: {rejectReason.trim()}
          </p>
        }
        confirmLabel="Từ chối form"
        loading={resource.busy}
        onConfirm={async () => {
          try {
            await executeReject();
          } finally {
            setConfirmDecision(null);
          }
        }}
      />
    </div>
  );
}

export function ConsignmentSummary({ form }) {
  return (
    <div className="rounded-2xl border border-[#8a8a8a] bg-white overflow-hidden shadow-sm">
      <div className="bg-[#f4f4f4] border-b border-[#8a8a8a] px-4 py-2.5 text-xs font-bold text-[#191C19]">
        Thông tin Member khai
      </div>
      <div className="divide-y divide-[#e0e0e0] text-xs">
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Sản phẩm</span>
          <span className="font-bold text-[#191C19] flex-1 text-right">{form.name}</span>
        </div>
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Danh mục</span>
          <span className="font-semibold text-[#191C19] flex-1 text-right">{form.category || '—'}</span>
        </div>
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Thương hiệu</span>
          <span className="font-semibold text-[#191C19] flex-1 text-right">{form.brand || '—'}</span>
        </div>
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Kích cỡ</span>
          <span className="font-semibold text-[#191C19] flex-1 text-right">{form.size || '—'}</span>
        </div>
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Tình trạng khai</span>
          <span className="font-semibold text-[#191C19] flex-1 text-right">{formatConditionLabel(form.condition)}</span>
        </div>
        <div className="px-4 py-2.5 flex justify-between">
          <span className="text-[#5f5f5f] w-32">Giá mong muốn</span>
          <span className="font-bold text-sm text-[#006B2C] flex-1 text-right">{money(form.desiredPrice)}</span>
        </div>
        {form.bringDeadline && !['INSPECTING', 'WAITING_CONFIRMATION', 'STOCKED'].includes(form.status) && (
          <div className="px-4 py-2.5 flex justify-between">
            <span className="text-[#5f5f5f] w-32">Hạn mang đến điểm ký gửi</span>
            <span className="font-medium text-[#191C19] flex-1 text-right">{formatDateOnly(form.bringDeadline)}</span>
          </div>
        )}
        {form.description && String(form.description).trim() && (
          <div className="px-4 py-2.5 space-y-1">
            <span className="text-[#5f5f5f] block">Mô tả</span>
            <p className="text-[#191C19] leading-relaxed whitespace-pre-line">{form.description}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function ConsignmentPhotoViewer({ photos, activePhotoIdx, photoUrl, setActivePhotoIdx }) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const angleLabels = ['Mặt trước', 'Mặt sau', 'Nhãn mác', 'Tem thương hiệu'];
  const lightboxItems = (Array.isArray(photos) ? photos : [])
    .map((p, idx) => {
      const src = typeof p === 'string' ? p : p?.url || p?.imageUrl;
      if (!src) return null;
      return {
        src,
        alt: `Ảnh sản phẩm ký gửi ${idx + 1}`,
        caption: angleLabels[idx] || `Ảnh ${idx + 1}`,
      };
    })
    .filter(Boolean);

  return (
    <div className="rounded-2xl border border-[#8a8a8a] bg-white p-5 space-y-4 shadow-sm">
      <div className="flex justify-between items-center">
        <h3 className="text-sm font-bold text-[#191C19]">
          Ảnh Member gửi lên · {photos.length} ảnh
        </h3>
        <span className="text-xs text-[#717971]">
          Ảnh {photos.length ? activePhotoIdx + 1 : 0} / {photos.length}
        </span>
      </div>

      {/* Ảnh to xem trước */}
      <div className="aspect-[4/3] rounded-xl border border-[#c4c4c4] bg-[#f9faf9] flex items-center justify-center overflow-hidden relative">
        {photoUrl ? (
          <>
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="w-full h-full flex items-center justify-center cursor-zoom-in group relative focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
              title="Bấm để phóng to ảnh"
            >
              <img src={photoUrl} alt="Ảnh sản phẩm ký gửi" className="w-full h-full object-contain" />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-3 right-3 px-2 py-1 rounded-md bg-black/65 text-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity"
              >
                Phóng to
              </span>
            </button>
            <span className="pointer-events-none absolute bottom-3 bg-white/90 border border-[#c4c4c4] px-3 py-1 text-[11px] font-semibold text-[#4a4a4a] rounded shadow-sm">
              {angleLabels[activePhotoIdx] || `Ảnh ${activePhotoIdx + 1}`}
            </span>
          </>
        ) : (
          <span className="text-xs text-[#717971]">Chưa có ảnh</span>
        )}
      </div>

      {/* Thumbnails kèm nhãn trên từng ảnh */}
      {photos.length > 0 && (
        <div className="grid grid-cols-4 gap-2.5">
          {photos.map((p, idx) => {
            const src = typeof p === 'string' ? p : p?.url || p?.imageUrl;
            const thumbLabel = angleLabels[idx] || `Ảnh ${idx + 1}`;
            const isSelected = activePhotoIdx === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setActivePhotoIdx(idx)}
                className={`flex flex-col rounded-lg border overflow-hidden transition-all cursor-pointer ${isSelected
                    ? 'border-[#006B2C] ring-1 ring-[#006B2C]/30 bg-white shadow-xs'
                    : 'border-[#DDE5D9] bg-white opacity-80 hover:opacity-100 hover:border-[#C5D4BF]'
                  }`}
              >
                <div className="aspect-square w-full overflow-hidden bg-[#f9faf9]">
                  <img src={src} alt="" className="w-full h-full object-cover" />
                </div>
                <span
                  className={`w-full px-1.5 py-1 text-center text-[10px] font-semibold truncate border-t ${isSelected
                      ? 'bg-[#ECFDF3] text-[#006B2C] border-[#ABEFC6]'
                      : 'bg-[#F6F9F4] text-[#5B6776] border-[#DDE5D9]'
                    }`}
                >
                  {thumbLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {lightboxOpen && lightboxItems.length > 0 && (
        <ImageLightbox
          isOpen={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          images={lightboxItems}
          initialIndex={activePhotoIdx}
          categoryLabel="Ảnh sản phẩm ký gửi"
        />
      )}
    </div>
  );
}

export function ConsignmentProgress({ identified, form, receiptStep = false, receiptConfirmed = false }) {
  const status = form?.status;
  const isStocked = status === 'STOCKED' || Boolean(form?.productSku);
  const step1Done = Boolean(identified || receiptStep || isStocked);
  const step2Done = Boolean(receiptStep || status === 'WAITING_CONFIRMATION' || isStocked);
  const step2Active = !step2Done && status === 'INSPECTING';
  const step3Done = Boolean(receiptConfirmed || isStocked);
  const step3Active = !step3Done && (receiptStep || status === 'WAITING_CONFIRMATION');
  const step4Active = !isStocked && receiptConfirmed;

  return (
    <div className="rounded-2xl border border-[#DDE5D9] bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2">
        <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step1Done ? 'bg-[#006B2C] text-white' : 'border border-[#006B2C] text-[#006B2C]'}`}>
          {step1Done ? '✓' : '1'}
        </span>
        <span className={step1Done ? 'font-semibold text-[#1F2A37]' : 'text-[#5B6776]'}>1. Đối chiếu tại quầy</span>
      </div>
      <span className="w-8 h-px bg-[#DDE5D9] hidden sm:block" />

      <div className="flex items-center gap-2">
        <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step2Active ? 'border-2 border-[#006B2C] bg-[#006B2C] text-white' : step2Done ? 'bg-[#006B2C] text-white' : 'border border-[#76857D] text-[#5B6776]'}`}>
          {step2Done ? '✓' : '2'}
        </span>
        <span className={step2Active ? 'font-bold text-[#1F2A37]' : step2Done ? 'font-semibold text-[#1F2A37]' : 'text-[#5B6776]'}>2. Ghi kết quả kiểm định</span>
      </div>
      <span className="w-8 h-px bg-[#DDE5D9] hidden sm:block" />

      <div className="flex items-center gap-2" aria-current={step3Active ? 'step' : undefined}>
        <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step3Active ? 'border-2 border-[#006B2C] bg-[#006B2C] text-white' : step3Done ? 'bg-[#006B2C] text-white' : 'border border-[#76857D] text-[#5B6776]'}`}>
          {step3Done ? '✓' : '3'}
        </span>
        <span className={step3Active ? 'font-bold text-[#1F2A37]' : step3Done ? 'font-semibold text-[#1F2A37]' : 'text-[#5B6776]'}>3. Chốt giá & ký</span>
      </div>
      <span className="w-8 h-px bg-[#DDE5D9] hidden sm:block" />

      <div className="flex items-center gap-2" aria-current={step4Active ? 'step' : undefined}>
        <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${isStocked || step4Active ? 'bg-[#006B2C] text-white' : 'border border-[#76857D] text-[#5B6776]'}`}>
          {isStocked ? '✓' : '4'}
        </span>
        <span className={isStocked || step4Active ? 'font-bold text-[#006B2C]' : 'text-[#5B6776]'}>4. Nhận hàng vào điểm ký gửi & in tem</span>
      </div>
    </div>
  );
}
