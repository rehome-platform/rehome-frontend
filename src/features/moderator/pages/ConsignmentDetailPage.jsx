import {
  ConsignmentAccessNotice,
  ConsignmentFeedback,
} from '../components/consignment/ConsignmentNotices.jsx';
import { useConsignmentDetail } from '../hooks/useConsignmentDetail.jsx';

import {
  ConsignmentRejectedResultPanel,
  ConsignmentReturnPanel,
  ConsignmentInspectionPanel,
  ConsignmentStartPanel,
  ConsignmentReviewPanel,
  ConsignmentSummary,
  ConsignmentPhotoViewer,
  ConsignmentProgress,
} from '../components/consignment/ConsignmentDetailSections.jsx';
import React, { useRef, useState } from "react";
import { Link } from "react-router-dom";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import Button, { getButtonClasses } from '../../../components/common/Button.jsx';
import Modal from '../../../components/common/Modal.jsx';
import { ConfirmDialog } from '../../../components/common/index.js';
import { queueService } from '../services/warehouseApi.js';

gsap.registerPlugin(useGSAP);

import { Page, ResourceState, Status, formatDateTimeNoSeconds } from "../components/WarehouseUi.jsx";
import ReceiptPanel from '../components/ReceiptPanel.jsx';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveDisplayFormCode(form, fallbackId) {
  const candidates = [form?.formNo, form?.formCode, fallbackId];
  for (const val of candidates) {
    const trimmed = String(val || '').trim();
    if (trimmed && !UUID_RE.test(trimmed)) return trimmed;
  }
  return '';
}

export default function ConsignmentDetailPage() {
  const model = useConsignmentDetail();
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [receiptLiveState, setReceiptLiveState] = useState({ confirmed: false, voided: false, stocked: false });
  const handleReceiptStateChange = React.useCallback((next) => {
    setReceiptLiveState((prev) =>
      prev.confirmed === next.confirmed && prev.voided === next.voided && prev.stocked === next.stocked
        ? prev
        : next,
    );
    if (next.confirmed) {
      model.setFeedback((prev) =>
        prev && /hướng dẫn khách.*xác nhận/i.test(prev.message || '') ? null : prev,
      );
    }
  }, [model.setFeedback]);
  const returnModalRef = useRef(null);

  useGSAP(
    () => {
      if (!returnModalOpen || !returnModalRef.current) return;
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.fromTo(
          returnModalRef.current,
          { autoAlpha: 0, y: 8 },
          { autoAlpha: 1, y: 0, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity,visibility' }
        );
      });
      return () => mm.revert();
    },
    { dependencies: [returnModalOpen], scope: returnModalRef, revertOnUpdate: true }
  );

  const displayFormCode = resolveDisplayFormCode(model.form || model.receiptForm, model.formId);
  const rawStatus = model.form?.status;
  const isRejected = rawStatus === 'REJECTED' || rawStatus === 'RETURNED_ONSITE';
  const isReceiptConfirmed = Boolean(
    !isRejected && (
      receiptLiveState.confirmed ||
      model.form?.receiptConfirmed ||
      model.form?.confirmedAt ||
      ['STOCK_IN', 'PRINT', 'COMPLETED'].includes(model.form?.resumeStep)
    ),
  );
  const effectiveResumeStep = React.useMemo(() => {
    if (!model.form) return null;
    if (model.form.status === 'REJECTED' || model.form.status === 'RETURNED_ONSITE') return 'NONE';
    if (receiptLiveState.stocked || model.form.productSku || model.form.resumeStep === 'COMPLETED') {
      return 'COMPLETED';
    }
    if (isReceiptConfirmed) return 'STOCK_IN';
    if (model.receiptStep && !receiptLiveState.voided) return 'AWAIT_MEMBER_CONFIRM';
    if (model.form.resumeStep && model.form.resumeStep !== 'NONE') return model.form.resumeStep;
    if (model.form.status === 'PENDING') return 'REVIEW_FORM';
    if (model.form.status === 'APPROVED') return 'START_INSPECTION';
    if (model.form.status === 'INSPECTING') return 'INSPECTION';
    return null;
  }, [model.form, model.receiptStep, isReceiptConfirmed, receiptLiveState.stocked, receiptLiveState.voided]);

  React.useEffect(() => {
    if (model.form) {
      try {
        sessionStorage.setItem(
          'rehome_last_consignment',
          JSON.stringify({
            formId: model.form.id || model.form.formId,
            formNo: displayFormCode || null,
            name: model.form.name || model.form.productName,
            status: model.form.status,
            resumeStep: effectiveResumeStep,
            timestamp: Date.now(),
          })
        );
      } catch { }
    }
  }, [model.form, displayFormCode, effectiveResumeStep]);

  const backStatus =
    isRejected
      ? 'REJECTED'
      : rawStatus === 'STOCKED'
        ? 'STOCKED'
        : model.receiptStep || rawStatus === 'INSPECTING' || rawStatus === 'WAITING_CONFIRMATION'
          ? 'INSPECTING'
          : rawStatus === 'APPROVED'
            ? 'APPROVED'
            : 'PENDING';
  const backLabel =
    backStatus === 'APPROVED'
      ? 'Đã duyệt, chờ mang đến'
      : backStatus === 'INSPECTING'
        ? 'Đang kiểm định'
        : backStatus === 'STOCKED'
          ? 'Nhập điểm ký gửi hôm nay'
          : backStatus === 'REJECTED'
            ? 'Đã từ chối'
            : 'Chờ duyệt';

  const visibleFeedback =
    model.feedback &&
    !(isReceiptConfirmed && /hướng dẫn khách.*xác nhận/i.test(model.feedback.message || ''))
      ? model.feedback
      : null;
  const assigneeLabel = model.form
    ? model.form.claimedBy
      ? model.owned
        ? 'Bạn đang nhận việc này'
        : model.form.moderator?.fullName
          ? `Đang do ${model.form.moderator.fullName} xử lý`
          : 'Người khác đang xử lý'
      : 'Chưa có ai nhận việc'
    : null;

  const counterMemberCode =
    model.counterMember?.memberCode ||
    model.form?.member?.memberCode ||
    model.identity?.memberCode ||
    '';
  const counterMemberPhone =
    model.counterMember?.phone ||
    model.form?.member?.phone ||
    model.identity?.phone ||
    '';
  const counterMemberName =
    model.counterMember?.fullName ||
    model.form?.member?.fullName ||
    model.identity?.fullName ||
    model.identity?.name ||
    '';
  const counterBackUrl = counterMemberCode
    ? `/moderator/counter?memberCode=${encodeURIComponent(counterMemberCode)}`
    : counterMemberPhone
      ? `/moderator/counter?phone=${encodeURIComponent(counterMemberPhone)}`
      : '/moderator/counter';
  const counterBackSuffix = [counterMemberName, counterMemberCode].filter(Boolean).join(' · ');

  return (
    <Page
      title={
        model.form?.name
          ? `Chi tiết ký gửi · ${model.form.name}`
          : displayFormCode
            ? `Chi tiết ký gửi · ${displayFormCode}`
            : 'Chi tiết ký gửi'
      }
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span>
            {displayFormCode ? `Mã form: ${displayFormCode} · Điểm ký gửi ReHome` : 'Điểm ký gửi ReHome'}
          </span>
          {model.form && (
            <>
              <Status>{model.form.status}</Status>
              {!isRejected && <span className="text-xs font-medium text-[#5B6776]">{assigneeLabel}</span>}
            </>
          )}
        </span>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {!isRejected && model.form && !model.form.claimedBy && model.form.queueId && !model.resource.error && (
            <Button
              size="sm"
              loading={model.resource.busy}
              onClick={() => model.resource.mutate((opts) => queueService.claim(model.form.queueId, opts))}
            >
              Nhận việc
            </Button>
          )}
          {!isRejected && model.form?.claimedBy && model.owned && model.form.queueId && !model.resource.error && (
            <Button
              size="sm"
              variant="outline"
              loading={model.resource.busy}
              onClick={() => setConfirmReleaseOpen(true)}
            >
              Nhả việc
            </Button>
          )}
          {!model.receiptStep && (
            <Button
              variant="outline"
              onClick={() => {
                model.setFeedback(null);
                model.resource.clearActionError();
                model.resource.refresh();
              }}
            >
              Tải lại
            </Button>
          )}
        </div>
      }
    >
          <div className="mb-3">
            {model.fromCounter ? (
              <Link
                to={counterBackUrl}
                className={getButtonClasses({ variant: 'outline', size: 'sm', className: 'gap-1.5' })}
              >
                <span aria-hidden="true">←</span>
                <span>Quay lại quầy tiếp nhận{counterBackSuffix ? ` (${counterBackSuffix})` : ''}</span>
              </Link>
            ) : (
              <Link
                to={`/moderator/consignments?status=${backStatus}`}
                className={getButtonClasses({ variant: 'outline', size: 'sm', className: 'gap-1.5' })}
              >
                <span aria-hidden="true">←</span>
                <span>
                  {model.receiptStep && isReceiptConfirmed
                    ? 'Quay lại danh sách form'
                    : `Quay lại danh sách form (${backLabel})`}
                </span>
              </Link>
            )}
          </div>
          {!model.receiptStep && <ResourceState resource={{ ...model.resource, error: model.resource.actionError ? null : model.resource.error }} />}

          {visibleFeedback && (
            <ConsignmentFeedback feedback={visibleFeedback} setFeedback={model.setFeedback} />
          )}

          {model.resource.error?.status === 403 && !model.form && (
            <ConsignmentAccessNotice />
          )}

          {model.receiptStep && (
            <div className="space-y-5">
              <ConsignmentProgress
                identified={model.identified || model.receiptStep}
                form={model.receiptForm || model.form || { status: 'WAITING_CONFIRMATION' }}
                receiptStep
                receiptConfirmed={isReceiptConfirmed}
              />
              {model.receiptId ? (
                <ReceiptPanel
                  key={model.receiptId}
                  receiptId={model.receiptId}
                  form={model.receiptForm}
                  allowStockIn
                  onReceiptStateChange={handleReceiptStateChange}
                  onReceiptVoided={(voidedReceipt) => {
                    setReceiptLiveState({ confirmed: false, voided: true, stocked: false });
                    if (model.handleReceiptVoided) {
                      model.handleReceiptVoided(voidedReceipt);
                    } else {
                      model.setReceiptId?.(null);
                      model.resource?.refresh?.();
                    }
                  }}
                />
              ) : (
                <div role="alert" className="rounded-xl border p-4">Chưa có mã biên nhận để tiếp tục. Vui lòng tải lại trạng thái.</div>
              )}
            </div>
          )}

          {model.form && !model.receiptStep && (
            <div className="space-y-6">
              {/* MÀN KẾT QUẢ TỪ CHỐI / TRẢ ĐỒ TẠI QUẦY (U60) */}
              {isRejected && (
                <ConsignmentRejectedResultPanel
                  form={model.form}
                  counterBackUrl={counterBackUrl}
                  fromCounter={model.fromCounter}
                />
              )}

              {/* KHUNG VÀNG FORM GỬI LẠI SAU KHI BỊ TỪ CHỐI (B47) */}
              {model.form.resubmittedFrom && (() => {
                const prev = model.form.resubmittedFrom;
                const prevCode = resolveDisplayFormCode(prev);
                const prevLinkId = prev.id || prev.formNo;
                const rejectedText = prev.rejectedAt ? formatDateTimeNoSeconds(prev.rejectedAt) : '';
                const resubmitCount = Number(model.form.resubmitCount || 0);
                const headerParts = [
                  'Gửi lại sau khi bị từ chối',
                  prevCode || null,
                  rejectedText || null,
                ].filter(Boolean);
                return (
                  <div
                    data-testid="resubmitted-from-banner"
                    role="status"
                    className="rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] px-4 py-3.5 text-xs text-[#B54708] shadow-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#93370D]">
                          {headerParts.join(' · ')}
                        </span>
                        {resubmitCount >= 2 && (
                          <span className="inline-flex items-center rounded-full border border-[#F79009]/40 bg-[#FEF0C7] px-2.5 py-0.5 text-[11px] font-bold text-[#93370D]">
                            Đã bị từ chối {resubmitCount} lần
                          </span>
                        )}
                      </div>
                      {prevLinkId && (
                        <Link
                          to={`/moderator/consignments/${encodeURIComponent(prevLinkId)}`}
                          className="inline-flex items-center gap-1 font-bold text-[#93370D] underline hover:text-[#7A2E0E] whitespace-nowrap"
                        >
                          Xem form cũ →
                        </Link>
                      )}
                    </div>
                    {prev.rejectReason && (
                      <p className="text-[#7A2E0E] leading-relaxed">
                        <span className="font-semibold">Lý do lần trước:</span> {prev.rejectReason}
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* STEPPER QUY TRÌNH KIỂM ĐỊNH (KD-03, KD-04, KD-05, KD-07) */}
              {(model.form.status === 'APPROVED' || model.form.status === 'INSPECTING' || model.form.status === 'WAITING_CONFIRMATION' || model.form.status === 'STOCKED') && (
                <ConsignmentProgress identified={model.identified} form={model.form} />
              )}

              {/* BỐ CỤC 2 CỘT CHUẨN WIREFRAME (KD-02, KD-04) */}
              <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] items-start">
                {/* CỘT TRÁI: ẢNH MEMBER GỬI LÊN (KD-02) */}
                <ConsignmentPhotoViewer {...model.sections.ConsignmentPhotoViewer} />

                {/* CỘT PHẢI: THÔNG TIN KHAI BÁO & FORM THAO TÁC */}
                <div className="space-y-5">
                  {/* Card 1: Thông tin Member khai */}
                  <ConsignmentSummary form={model.form} />

                  {/* Card 2: Người ký gửi */}
                  {model.form.member && (
                    <div className="rounded-2xl border border-[#8a8a8a] bg-white p-4 shadow-sm flex items-center gap-3 text-xs">
                      <div className="w-10 h-10 rounded-full bg-[#006B2C]/10 text-[#006B2C] font-bold flex items-center justify-center text-sm shrink-0">
                        {(model.form.member.fullName || 'M')[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-[#191C19]">
                          {[model.form.member.fullName, model.form.member.memberCode].filter(Boolean).join(' · ') || '—'}
                        </p>
                        {model.form.member.phone && (
                          <p className="text-[#717971] text-[11px] truncate">
                            {model.form.member.phone}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ================= THAO TÁC 1: DUYỆT FORM ONLINE (KD-02) ================= */}
                  {(model.form.status === 'PENDING' || model.allowed('APPROVE') || model.allowed('REJECT')) && (
                    <ConsignmentReviewPanel {...model.sections.ConsignmentReviewPanel} />
                  )}

                  {/* ================= THAO TÁC 2: YÊU CẦU XÁC NHẬN TẠI QUẦY (KD-03) ================= */}
                  {(model.allowed('START_INSPECTION') || model.allowed('COMPLETE_INSPECTION') || model.allowed('RETURN_ONSITE')) && !model.identified && (
                    <div className="rounded-2xl border border-neutral bg-surface p-5 space-y-3 shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                        <p className="text-xs font-bold text-text">Cần đối chiếu danh tính Member tại quầy</p>
                      </div>
                      <p className="text-xs text-textSecondary leading-relaxed">
                        Khách phải có mặt tại quầy và được xác nhận danh tính trước khi bấm Bắt đầu kiểm định hoặc trả đồ.
                      </p>
                      <Link to="/moderator/counter" className="block">
                        <Button className="w-full text-xs font-bold">
                          Đến Quầy tiếp nhận xác nhận Member
                        </Button>
                      </Link>
                    </div>
                  )}

                  {/* Nút Bắt đầu kiểm định (KD-03) — không hiện Trả đồ tại chỗ khi APPROVED vì BE chỉ cho khi INSPECTING */}
                  {model.allowed('START_INSPECTION') && model.identified && (
                    <ConsignmentStartPanel
                      {...model.sections.ConsignmentStartPanel}
                    />
                  )}

                  {/* ================= THAO TÁC 3: CHECKLIST KIỂM ĐỊNH & CHỐT GIÁ (KD-04, KD-05) ================= */}
                  {model.allowed('COMPLETE_INSPECTION') && model.identified && (
                    <ConsignmentInspectionPanel
                      {...model.sections.ConsignmentInspectionPanel}
                      onOpenReturn={model.form?.status === 'INSPECTING' && model.allowed('RETURN_ONSITE') ? () => setReturnModalOpen(true) : undefined}
                    />
                  )}

                  {/* ================= THAO TÁC 4: TRẢ ĐỒ TẠI CHỖ (KD-06) ================= */}
                    {
                      model.form?.status === 'INSPECTING' && model.allowed('RETURN_ONSITE') && !model.allowed('COMPLETE_INSPECTION') && model.identified && (
                        <ConsignmentReturnPanel {...model.sections.ConsignmentReturnPanel} />
                      )
                    }
            </div>
              </div>

            </div>
          )}
          <Modal
            isOpen={returnModalOpen}
            onClose={() => setReturnModalOpen(false)}
            title="Trả đồ tại chỗ"
          >
            <div ref={returnModalRef}>
              <ConsignmentReturnPanel
                {...model.sections.ConsignmentReturnPanel}
                onClose={() => setReturnModalOpen(false)}
              />
            </div>
          </Modal>
          <ConfirmDialog
            isOpen={confirmReleaseOpen}
            onClose={() => {
              if (!model.resource.busy) setConfirmReleaseOpen(false);
            }}
            variant="danger"
            title="Xác nhận nhả việc?"
            description="Đơn ký gửi sẽ được trả về hàng chờ chung để nhân viên khác tiếp nhận."
            confirmLabel="Nhả việc"
            loading={model.resource.busy}
            onConfirm={async () => {
              try {
                if (model.form?.queueId) {
                  await model.resource.mutate((opts) => queueService.release(model.form.queueId, opts));
                }
              } finally {
                setConfirmReleaseOpen(false);
              }
            }}
          />
        </Page>
  );
}
