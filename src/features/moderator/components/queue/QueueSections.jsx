import React from "react";
import { Link } from "react-router-dom";
import Button from "../../../../components/common/Button.jsx";
import Modal from "../../../../components/common/Modal.jsx";
import TableActionButton from "../../../../components/common/TableActionButton.jsx";
import { ConfirmDialog } from "../../../../components/common/index.js";

import { WORK_TYPES, WORK_TYPE_GROUPS } from "../../pages/ConsignmentQueuePage.config.js";
import {
  cleanQueueText,
  formatElapsedHours,
  formatQueueTimestamp,
  isShipBackDeadlineNear,
  resolveQueueDetailLabels,
  resolveQueueFullName,
  resolveQueueRefCode,
  resolveQueueTargetLines,
  resolveQueueTodoInstruction,
  withdrawalCounterLink,
} from '../../models/queueModel.js';
import { getStatusMeta } from '../../config/statusTheme.js';
import { inventoryService } from '../../services/inventoryApi.js';
import { date, money, formatDeadlineWithCountdown, Status } from "../WarehouseUi.jsx";
import { ReturnImageLightbox } from "../returns/ReturnEvidence.jsx";

export function QueueClaimDialog({ claimTarget, resource, setClaimTarget, handleClaim }) {
  return (
    <Modal
      isOpen={!!claimTarget}
      title="Nhận việc này?"
      onClose={() => {
        if (!resource?.busy) setClaimTarget(null);
      }}
      size="sm"
    >
      {claimTarget && (
        <div className="space-y-4 text-sm text-textSecondary">
          <div className="p-3.5 rounded-xl border border-neutral bg-[#F6F9F4]">
            <p className="font-bold text-sm text-text">
              {claimTarget.typeLabel || claimTarget.kindLabel} · {claimTarget.formId || claimTarget.orderId || claimTarget.queueId}
            </p>
            <p className="text-xs text-textSecondary mt-1">
              {claimTarget.targetName || claimTarget.name || claimTarget.memberName || '—'} · chờ {formatElapsedHours(claimTarget.hours ?? 0)}
            </p>
          </div>

          <p className="text-xs text-textSecondary leading-relaxed">
            Nhận xong thì <strong className="text-text">chỉ bạn xử lý được</strong> việc này — Moderator khác không nhận được nữa.
            Không giới hạn thời gian giữ, nhưng quá 48 giờ không xử lý sẽ tự nhả về hàng đợi và báo Admin.
          </p>

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              className="flex-1 py-2 text-sm"
              disabled={resource?.busy}
              onClick={() => setClaimTarget(null)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              className="flex-1 py-2 text-sm font-semibold"
              loading={resource?.busy}
              onClick={() => handleClaim(claimTarget)}
            >
              Nhận việc
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function QueueReleaseDialog({ releaseTarget, resource, setReleaseTarget, handleRelease }) {
  const claimedTime = releaseTarget?.claimedAt ? new Date(releaseTarget.claimedAt).getTime() : NaN;
  const heldHours = Number.isFinite(claimedTime)
    ? (Date.now() - claimedTime) / 3600000
    : releaseTarget?.hours ?? 0;
  return (
    <Modal
      isOpen={!!releaseTarget}
      title="Nhả việc này về hàng đợi?"
      onClose={() => {
        if (!resource?.busy) setReleaseTarget(null);
      }}
      size="sm"
    >
      {releaseTarget && (
        <div className="space-y-4 text-sm text-textSecondary">
          <div className="p-3.5 rounded-xl border border-neutral bg-[#F6F9F4]">
            <p className="font-bold text-sm text-text">
              {releaseTarget.typeLabel || releaseTarget.kindLabel} · {releaseTarget.formId || releaseTarget.orderId || releaseTarget.queueId}
            </p>
            <p className="text-xs text-textSecondary mt-1">
              {releaseTarget.targetName || releaseTarget.name || releaseTarget.memberName || '—'} · Bạn đang nhận việc này {formatElapsedHours(heldHours)}
            </p>
          </div>

          <p className="text-xs text-textSecondary leading-relaxed">
            Việc quay lại hàng đợi ở trạng thái <strong className="text-text">chưa ai nhận</strong> — Moderator khác (kể cả bạn) nhận lại được bình thường.
            Dùng khi nhận nhầm hoặc không đủ thông tin để xử lý tiếp.
          </p>

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              className="flex-1 py-2 text-sm"
              disabled={resource?.busy}
              onClick={() => setReleaseTarget(null)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              className="flex-1 py-2 text-sm font-semibold"
              loading={resource?.busy}
              onClick={() => handleRelease(releaseTarget)}
            >
              Nhả việc
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// U21: dùng đúng fullName từ BE, không tự ghép hoặc cắt chuỗi
export function extractQueueSubjectName(item) {
  if (!item) return '—';
  const resolved =
    resolveQueueFullName(item) ||
    cleanQueueText(item.fieldChanged) ||
    cleanQueueText(item.orgName) ||
    cleanQueueText(item.organizationName) ||
    cleanQueueText(item.memberCode);
  return resolved || '—';
}

function queueActionLabel(item) {
  const isPackedAwaitingHandover =
    item?.type === 'PACKING' && String(item?.status || '').toUpperCase() === 'PACKED';
  if (item?.type === 'PACKING') return isPackedAwaitingHandover ? 'Bàn giao GHN' : 'Đóng gói';
  if (item?.type === 'RETURN_SHIP_BACK') return 'Gửi hàng';
  if (item?.type === 'RECONSIGN_COUNTER') return 'Phản hồi giá';
  return 'Mở việc';
}

function TodoCallout({ item }) {
  return (
    <div className="rounded-xl border border-[#ABEFC6] bg-[#ECFDF3]/75 p-3 flex items-start gap-2.5">
      <span className="px-2 py-0.5 rounded-md bg-[#006B2C] text-white text-[10px] font-bold uppercase tracking-wider shrink-0 mt-0.5">
        CẦN LÀM
      </span>
      <p className="text-xs font-medium text-[#191C19] leading-relaxed">
        {resolveQueueTodoInstruction(item)}
      </p>
    </div>
  );
}

export function QueueTaskDetailModal({
  target,
  onClose,
  busy = false,
  isMine = false,
  isClaimedByOther = false,
  linkTarget = null,
  onClaimAndOpen,
  onRelease,
  onApproveWithdrawal,
  onRejectWithdrawal,
}) {
  if (!target) return null;
  const resolvedIsMine = Boolean(isMine);
  const resolvedIsClaimedByOther = Boolean(isClaimedByOther || (target.claimedBy && !resolvedIsMine));
  const isUnclaimed = !target.claimedBy;
  const isWithdrawal = target.type === 'WITHDRAWAL' || target.type === 'ITEM_WITHDRAWAL' || target.kind === 'WITHDRAWAL';
  if (isWithdrawal) {
    return (
      <Modal
        isOpen={Boolean(target)}
        onClose={() => {
          if (!busy) onClose?.();
        }}
        title={target.status === 'PENDING_APPROVAL' ? 'Chi tiết & duyệt yêu cầu rút hàng' : 'Chi tiết yêu cầu rút hàng'}
        size="md"
      >
        <WithdrawalModalContent
          key={target.refId || target.id || target.queueId}
          target={target}
          busy={busy}
          isMine={resolvedIsMine}
          isClaimedByOther={resolvedIsClaimedByOther}
          onClaimAndOpen={onClaimAndOpen}
          onRelease={onRelease}
          onApprove={onApproveWithdrawal}
          onReject={onRejectWithdrawal}
          onClose={onClose}
        />
      </Modal>
    );
  }
  const { itemLabel, subjectLabel } = resolveQueueDetailLabels(target.type);
  const isOrgTask = target.type === 'ORG_VERIFICATION' || target.type === 'LEGAL_CHANGE';
  const isDonationTask =
    target.type === 'DONATION_PICKUP' || target.type === 'DONATION_PREP' || target.type === 'DONATION_REASSIGN';
  const refCodeValue = resolveQueueRefCode(target);
  const orderNoValue = cleanQueueText(target.orderNo);
  const titleText = isOrgTask
    ? cleanQueueText(target.orgName) ||
      cleanQueueText(target.organizationName) ||
      cleanQueueText(target.itemName) ||
      cleanQueueText(target.targetName) ||
      cleanQueueText(target.name)
    : cleanQueueText(target.itemName) ||
      cleanQueueText(target.targetName) ||
      cleanQueueText(target.productName) ||
      cleanQueueText(target.orgName) ||
      cleanQueueText(target.name);
  const subjectText = isDonationTask
    ? cleanQueueText(target.organizationName) || cleanQueueText(target.orgName) || resolveQueueFullName(target)
    : resolveQueueFullName(target);
  const skuValue = cleanQueueText(target.sku);
  const memberCodeValue = cleanQueueText(target.memberCode);
  const campaignText = cleanQueueText(target.campaignTitle);
  const campaignOrgText = isDonationTask
    ? campaignText
    : [campaignText, cleanQueueText(target.organizationName)].filter(Boolean).join(' · ');
  const waitText = cleanQueueText(target.waitTimeFormatted || formatElapsedHours(target.hours ?? 0));
  const formattedTimeText =
    cleanQueueText(target.formattedTime) || formatQueueTimestamp(target.createdAt || target.queuedAt);
  const combinedTimeLine = [formattedTimeText, waitText ? `đã chờ ${waitText}` : ''].filter(Boolean).join(' · ');
  const fee = target.feeCharged ?? target.withdrawalFee ?? 0;
  const isReturnShipBack = target.type === 'RETURN_SHIP_BACK';
  const shipBackNearDeadline = isReturnShipBack && isShipBackDeadlineNear(target.shipBackDeadline);
  const shipBackMethodLabel =
    target.shipBackPaymentMethod === 'WALLET'
      ? 'Ví ReHome'
      : target.shipBackPaymentMethod === 'VNPAY'
        ? 'VNPay'
        : target.shipBackPaymentMethod === 'GHN_RECIPIENT'
          ? 'Người nhận trả cước GHN'
          : null;
  const rawStatusMeta = target.status ? getStatusMeta(target.status) : null;
  const showStatusRow = Boolean(target.status && cleanQueueText(rawStatusMeta?.label));
  const claimedByDisplay = isUnclaimed
    ? 'Chưa ai nhận'
    : resolvedIsMine
      ? 'Bạn đang giữ'
      : cleanQueueText(target.claimedByName) || 'Moderator khác đang giữ';
  const openActionLabel = queueActionLabel(target);

  return (
    <Modal
      isOpen={Boolean(target)}
      title={isReturnShipBack ? 'Chi tiết gửi lại hàng trả không hợp lệ' : 'Chi tiết công việc'}
      onClose={onClose}
      size="md"
    >
      <div className="space-y-4 text-xs text-textSecondary">
        <TodoCallout item={target} />

        <div className="rounded-xl border border-neutral bg-[#F6F9F4] p-3.5 space-y-2">
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Loại công việc:</span>
            <span className="font-bold text-text text-right">{target.typeLabel || target.kindLabel || 'Công việc điểm ký gửi'}</span>
          </div>
          {refCodeValue && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã:</span>
              <span className="font-mono font-bold text-text text-right break-all">{refCodeValue}</span>
            </div>
          )}
          {orderNoValue && orderNoValue !== refCodeValue && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã đơn hàng:</span>
              <span className="font-mono font-bold text-text text-right">{orderNoValue}</span>
            </div>
          )}
          {titleText && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">{itemLabel}:</span>
              <span className="inline-flex flex-wrap items-center justify-end gap-1.5 font-semibold text-text text-right">
                <span>{titleText}</span>
                {(target.resubmitted || target.resubmittedFrom) && (
                  <span className="inline-flex items-center rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[10px] font-semibold text-[#B54708] whitespace-nowrap">
                    Gửi lại
                  </span>
                )}
              </span>
            </div>
          )}
          {skuValue && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã hàng hóa:</span>
              <span className="font-mono font-bold text-text text-right">{skuValue}</span>
            </div>
          )}
          {campaignOrgText && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">
                {isDonationTask ? 'Chiến dịch:' : 'Chiến dịch / Tổ chức:'}
              </span>
              <span className="font-medium text-text text-right">{campaignOrgText}</span>
            </div>
          )}
          {subjectText && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">{subjectLabel}:</span>
              <span className="font-medium text-text text-right">{subjectText}</span>
            </div>
          )}
          {isReturnShipBack && cleanQueueText(target.shippingPhone) && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Số điện thoại:</span>
              <span className="text-text text-right">{target.shippingPhone}</span>
            </div>
          )}
          {isReturnShipBack && cleanQueueText(target.shippingProvinceName) && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Tỉnh/Thành:</span>
              <span className="font-medium text-text text-right">{target.shippingProvinceName}</span>
            </div>
          )}
          {isReturnShipBack && cleanQueueText(target.shippingAddress) && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Địa chỉ:</span>
              <span className="text-text text-right">{target.shippingAddress}</span>
            </div>
          )}
          {isReturnShipBack && (
            <>
              <div className="flex justify-between gap-4">
                <span className="font-semibold text-textSecondary shrink-0">Phí đã thu:</span>
                <span className="font-bold text-[#006B2C] text-right">
                  {money(target.shipBackFee ?? fee ?? 0)}
                  {shipBackMethodLabel ? ` (${shipBackMethodLabel})` : ''}
                </span>
              </div>
              {target.shipBackFeePaidAt && (
                <div className="flex justify-between gap-4">
                  <span className="font-semibold text-textSecondary shrink-0">Thời điểm trả phí:</span>
                  <span className="text-text text-right">{date(target.shipBackFeePaidAt)}</span>
                </div>
              )}
              {target.shipBackDeadline && (
                <div className="flex justify-between gap-4">
                  <span className="font-semibold text-textSecondary shrink-0">Hạn gửi:</span>
                  <span className={`text-right font-semibold ${shipBackNearDeadline ? 'text-[#B42318]' : 'text-text'}`}>
                    {formatDeadlineWithCountdown(target.shipBackDeadline)}
                  </span>
                </div>
              )}
            </>
          )}
          {memberCodeValue && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã Member:</span>
              <span className="font-mono font-bold text-text text-right">{memberCodeValue}</span>
            </div>
          )}
          {showStatusRow && (
            <div className="flex justify-between gap-4 items-center">
              <span className="font-semibold text-textSecondary shrink-0">Trạng thái:</span>
              <span className="font-semibold text-text text-right">
                <Status>{target.status}</Status>
              </span>
            </div>
          )}
          {combinedTimeLine && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Thời gian:</span>
              <span
                className={`text-right font-semibold ${
                  target.isOverdue
                    ? 'text-[#B42318]'
                    : target.isWarningWait
                      ? 'text-[#B54708]'
                      : 'text-text'
                }`}
              >
                {combinedTimeLine}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Người phụ trách:</span>
            <span className="font-semibold text-text text-right">{claimedByDisplay}</span>
          </div>
        </div>

        {resolvedIsClaimedByOther && (
          <p className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-3 py-2 text-xs font-medium text-[#B54708]">
            Việc này đang do người khác phụ trách. Bạn chỉ có thể xem thông tin.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} className="whitespace-nowrap">
            Đóng
          </Button>
          {isUnclaimed && onClaimAndOpen && (
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => onClaimAndOpen(target)}
              className="whitespace-nowrap"
            >
              Nhận & xử lý
            </Button>
          )}
          {resolvedIsMine && onRelease && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onRelease(target)}
              className="whitespace-nowrap"
            >
              Nhả việc
            </Button>
          )}
          {resolvedIsMine && linkTarget && (
            <Link to={linkTarget} onClick={onClose} className={QUEUE_PRIMARY_LINK_CLASS}>
              {openActionLabel}
            </Link>
          )}
        </div>
      </div>
    </Modal>
  );
}

export const QUEUE_ACTION_BTN_CLASS =
  'h-8 px-3 py-0 text-xs font-semibold leading-none rounded-xl border shrink-0 whitespace-nowrap';
export const QUEUE_TEXT_LINK_CLASS =
  'h-8 px-2 py-0 text-xs font-medium leading-none rounded-xl border border-transparent bg-transparent text-textSecondary hover:bg-transparent hover:text-[#006B2C] hover:underline shrink-0 whitespace-nowrap';
export const QUEUE_SECONDARY_BTN_CLASS =
  `${QUEUE_ACTION_BTN_CLASS} border-neutral bg-white text-text hover:bg-[#F6F9F4] hover:border-[#006B2C]`;
export const QUEUE_PRIMARY_BTN_CLASS =
  `${QUEUE_ACTION_BTN_CLASS} border-transparent`;
export const QUEUE_PRIMARY_LINK_CLASS =
  `${QUEUE_ACTION_BTN_CLASS} border-transparent bg-[#006B2C] text-white hover:bg-[#005523] hover:text-white inline-flex items-center justify-center shadow-sm transition-colors`;

export function QueueTaskRow({ item, isFocused, isMine, isClaimedByOther, resource, busyQueueId, handleClaim, onClaimAndOpen, setClaimTarget, linkTarget, setFeedback, setReleaseTarget, onCheckWithdrawal, onViewDetail }) {
  const rowRef = React.useRef(null);
  React.useEffect(() => {
    if (isFocused && !resource.loading) {
      rowRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [isFocused, resource.loading]);

  const isWithdrawal = item.type === 'WITHDRAWAL' || item.type === 'ITEM_WITHDRAWAL';
  const isPendingWithdrawalApproval = isWithdrawal && item.status === 'PENDING_APPROVAL';
  const isReturnShipBack = item.type === 'RETURN_SHIP_BACK';
  const isPackedAwaitingHandover =
    item.type === 'PACKING' && String(item.status || '').toUpperCase() === 'PACKED';
  const shipBackNearDeadline = isReturnShipBack && isShipBackDeadlineNear(item.shipBackDeadline);
  const subjectName = extractQueueSubjectName(item);
  const { primary: targetPrimary, secondary: targetSecondary } = resolveQueueTargetLines(item);
  const isRowBusy = Boolean(busyQueueId && busyQueueId === item.queueId);
  const isAnyBusy = Boolean(busyQueueId || resource?.busy);
  const isRedWait = Boolean(shipBackNearDeadline || item.isOverdue);
  const isYellowWait = Boolean(!isRedWait && item.isWarningWait);

  const handleRowClick = (e) => {
    if (!onViewDetail) return;
    if (e.target.closest('button, a, input, select, textarea, [role="button"]')) return;
    onViewDetail(item);
  };

  return (
    <tr
      ref={rowRef}
      key={item.queueId}
      onClick={handleRowClick}
      className={`transition-colors ${onViewDetail ? 'cursor-pointer' : ''} ${
        isRedWait
          ? 'border-l-4 border-l-[#D92D20] bg-[#FEF3F2]/50 hover:bg-[#FEF3F2]/80'
          : isYellowWait
            ? 'border-l-4 border-l-[#F79009] bg-[#FFFAEB]/60 hover:bg-[#FFFAEB]/90'
            : 'hover:bg-[#F6F9F4]'
      } ${isFocused ? 'bg-[#EBF1E8] ring-2 ring-inset ring-primary' : ''}`}
    >
      <td className="py-3 px-3 xl:px-4 font-semibold text-text align-middle">
        <div className="flex flex-wrap items-center gap-1.5">
          <span>{item.typeLabel}</span>
          {isPackedAwaitingHandover && (
            <span className="inline-block rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[10px] font-semibold text-[#B54708] whitespace-nowrap">
              Chờ bàn giao GHN
            </span>
          )}
          {isFocused && (
            <span className="inline-block rounded-full bg-primary px-2.5 py-0.5 text-[10px] text-white font-medium whitespace-nowrap">
              Việc vừa mở
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-2.5 xl:px-3 text-text font-medium align-middle break-words">
        {isReturnShipBack ? (
          <div className="space-y-0.5">
            <p className="font-bold text-text">
              {[cleanQueueText(item.orderNo), cleanQueueText(item.sku)].filter(Boolean).join(' · ') || targetPrimary}
            </p>
            <p className="text-[11px] text-textSecondary">
              {[cleanQueueText(item.itemName || item.targetName || item.name), cleanQueueText(item.recipientName || subjectName)]
                .filter(Boolean)
                .join(' · ')}
              {item.shippingProvinceName ? ` (${item.shippingProvinceName})` : ''}
            </p>
            <p className="text-[11px] text-textSecondary">
              Phí đã thu: <strong className="text-[#006B2C]">{money(item.shipBackFee ?? item.feeCharged ?? 0)}</strong>
              {item.shipBackFeePaidAt ? ` · Trả lúc ${date(item.shipBackFeePaidAt)}` : ''}
            </p>
            {item.shipBackDeadline && (
              <p className={`text-[11px] ${shipBackNearDeadline ? 'text-[#B42318] font-bold' : 'text-textSecondary'}`}>
                Hạn gửi: {formatDeadlineWithCountdown(item.shipBackDeadline)}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold text-text break-words">{targetPrimary}</p>
              {(item.resubmitted || item.resubmittedFrom) && (
                <span className="inline-flex items-center rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[10px] font-semibold text-[#B54708] whitespace-nowrap">
                  Gửi lại
                </span>
              )}
            </div>
            {targetSecondary && (
              <p className="text-[11px] text-textSecondary font-normal break-words">{targetSecondary}</p>
            )}
          </div>
        )}
      </td>
      <td className="py-3 px-2.5 xl:px-3 whitespace-nowrap align-middle">
        <div className="space-y-0.5">
          <span
            className={`block ${
              isRedWait
                ? 'font-bold text-[#B42318]'
                : isYellowWait
                  ? 'font-semibold text-[#B54708]'
                  : 'font-semibold text-text'
            }`}
          >
            {item.waitTimeFormatted || formatElapsedHours(item.hours ?? 0)}
          </span>
          {item.formattedTime && (
            <span className="block text-[11px] text-textSecondary">
              {item.formattedTime}
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-2.5 xl:px-3 text-textSecondary xl:whitespace-nowrap align-middle">
        {isMine ? (
          <span className="font-bold text-[#006B2C]">Bạn đang nhận việc này</span>
        ) : isClaimedByOther ? (
          <span>người khác giữ</span>
        ) : (
          <span>chưa ai nhận</span>
        )}
      </td>
      <td className="py-3 px-2 xl:px-3 text-center whitespace-nowrap align-middle">
        {onViewDetail ? (
          <TableActionButton
            action="view"
            onClick={(e) => {
              e.stopPropagation();
              onViewDetail(item);
            }}
          />
        ) : (
          <span className="text-textSecondary">—</span>
        )}
      </td>
      <td className="py-3 px-3 xl:px-4 text-left align-middle">
        <div className="flex flex-wrap xl:grid xl:grid-cols-[140px_112px] items-center justify-items-start gap-1.5 xl:gap-2">
          {/* Slot 1: Nhận & xử lý / Nhả việc / Đã có người nhận (U6) */}
          {!item.claimedBy ? (
            <Button
              size="sm"
              variant="primary"
              className={`${QUEUE_PRIMARY_BTN_CLASS} w-auto xl:w-full`}
              loading={isRowBusy}
              disabled={isAnyBusy && !isRowBusy}
              onClick={(e) => {
                e.stopPropagation();
                if (onClaimAndOpen) {
                  onClaimAndOpen(item);
                } else if (setClaimTarget) {
                  setClaimTarget(item);
                } else {
                  handleClaim(item);
                }
              }}
            >
              Nhận & xử lý
            </Button>
          ) : isMine ? (
            <Button
              size="sm"
              variant="outline"
              className={`${QUEUE_SECONDARY_BTN_CLASS} w-auto xl:w-full`}
              disabled={isAnyBusy && !isRowBusy}
              loading={isRowBusy}
              onClick={(e) => {
                e.stopPropagation();
                setFeedback?.(null);
                setReleaseTarget(item);
              }}
            >
              Nhả việc
            </Button>
          ) : (
            <Button
              size="sm"
              disabled
              variant="outline"
              className={`${QUEUE_ACTION_BTN_CLASS} w-auto xl:w-full opacity-50 cursor-not-allowed`}
            >
              Đã có người nhận
            </Button>
          )}
          {/* Slot 2: thao tác nghiệp vụ (chỉ người đang nhận) */}
          {isMine && isPendingWithdrawalApproval && onCheckWithdrawal ? (
            <Button
              size="sm"
              variant="primary"
              className={`${QUEUE_PRIMARY_BTN_CLASS} w-auto xl:w-full`}
              onClick={(e) => {
                e.stopPropagation();
                onCheckWithdrawal(item);
              }}
            >
              Duyệt yêu cầu
            </Button>
          ) : isMine && linkTarget ? (
            <Link
              to={linkTarget}
              onClick={(e) => e.stopPropagation()}
              className={`${QUEUE_PRIMARY_LINK_CLASS} w-auto xl:w-full`}
            >
              {queueActionLabel(item)}
            </Link>
          ) : (
            <span aria-hidden="true" className="hidden xl:block" />
          )}
        </div>
      </td>
    </tr>
  );
}

export function ReturnShipBackQueueRow({
  item,
  isFocused,
  isMine,
  isClaimedByOther,
  resource,
  busyQueueId,
  handleClaim,
  onClaimAndOpen,
  setClaimTarget,
  linkTarget,
  setFeedback,
  setReleaseTarget,
  onViewDetail,
}) {
  const rowRef = React.useRef(null);
  React.useEffect(() => {
    if (isFocused && !resource.loading) {
      rowRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [isFocused, resource.loading]);

  const nearDeadline = isShipBackDeadlineNear(item.shipBackDeadline);
  const recipient = cleanQueueText(item.recipientName) || cleanQueueText(extractQueueSubjectName(item));
  const { primary: targetPrimary } = resolveQueueTargetLines(item);
  const isRowBusy = Boolean(busyQueueId && busyQueueId === item.queueId);
  const isAnyBusy = Boolean(busyQueueId || resource?.busy);

  const handleRowClick = (e) => {
    if (!onViewDetail) return;
    if (e.target.closest('button, a, input, select, textarea, [role="button"]')) return;
    onViewDetail(item);
  };

  return (
    <tr
      ref={rowRef}
      key={item.queueId}
      onClick={handleRowClick}
      className={`transition-colors hover:bg-[#F6F9F4] ${onViewDetail ? 'cursor-pointer' : ''} ${nearDeadline ? 'border-l-4 border-l-[#D92D20] bg-[#FEF3F2]/50' : ''} ${
        isFocused ? 'bg-[#EBF1E8] ring-2 ring-inset ring-primary' : ''
      }`}
    >
      <td className="py-3 px-3 xl:px-4 align-middle break-words">
        {cleanQueueText(item.orderNo) && <p className="font-mono font-bold text-text">{item.orderNo}</p>}
        {cleanQueueText(item.sku) && <p className="font-mono text-[11px] font-semibold text-[#006B2C]">{item.sku}</p>}
        <p className="text-xs font-medium text-text">
          {cleanQueueText(item.itemName) ||
            cleanQueueText(item.productName) ||
            (cleanQueueText(item.targetName) && item.targetName !== item.orderNo ? item.targetName : '') ||
            (cleanQueueText(item.name) && item.name !== item.orderNo ? item.name : '') ||
            targetPrimary}
        </p>
      </td>
      <td className="py-3 px-2.5 xl:px-3 align-middle break-words">
        {recipient && <p className="font-semibold text-text">{recipient}</p>}
        {cleanQueueText(item.shippingProvinceName) && (
          <p className="text-[11px] text-textSecondary">{item.shippingProvinceName}</p>
        )}
      </td>
      <td className="hidden xl:table-cell py-3 px-3 align-middle whitespace-nowrap">
        <p className="font-bold text-[#006B2C]">{money(item.shipBackFee ?? item.feeCharged ?? 0)}</p>
        {item.shipBackFeePaidAt && (
          <p className="text-[11px] text-textSecondary">
            {date(item.shipBackFeePaidAt)}
          </p>
        )}
      </td>
      <td className="py-3 px-2.5 xl:px-3 align-middle">
        <span className={`font-semibold ${nearDeadline ? 'text-[#B42318] font-bold' : 'text-text'}`}>
          {item.shipBackDeadline ? formatDeadlineWithCountdown(item.shipBackDeadline) : 'Chưa có hạn gửi'}
        </span>
      </td>
      <td className="py-3 px-2.5 xl:px-3 text-textSecondary xl:whitespace-nowrap align-middle">
        {isMine ? (
          <span className="font-bold text-[#006B2C]">Bạn đang nhận việc này</span>
        ) : isClaimedByOther ? (
          <span>người khác giữ</span>
        ) : (
          <span>chưa ai nhận</span>
        )}
      </td>
      <td className="py-3 px-2 xl:px-3 text-center whitespace-nowrap align-middle">
        {onViewDetail ? (
          <TableActionButton
            action="view"
            onClick={(e) => {
              e.stopPropagation();
              onViewDetail(item);
            }}
          />
        ) : (
          <span className="text-textSecondary">—</span>
        )}
      </td>
      <td className="py-3 px-3 xl:px-4 text-left align-middle">
        <div className="flex flex-wrap xl:grid xl:grid-cols-[140px_112px] items-center justify-items-start gap-1.5 xl:gap-2">
          {!item.claimedBy ? (
            <Button
              size="sm"
              variant="primary"
              className={`${QUEUE_PRIMARY_BTN_CLASS} w-auto xl:w-full`}
              loading={isRowBusy}
              disabled={isAnyBusy && !isRowBusy}
              onClick={(e) => {
                e.stopPropagation();
                if (onClaimAndOpen) {
                  onClaimAndOpen(item);
                } else if (setClaimTarget) {
                  setClaimTarget(item);
                } else {
                  handleClaim(item);
                }
              }}
            >
              Nhận & xử lý
            </Button>
          ) : isMine ? (
            <Button
              size="sm"
              variant="outline"
              className={`${QUEUE_SECONDARY_BTN_CLASS} w-auto xl:w-full`}
              loading={isRowBusy}
              disabled={isAnyBusy && !isRowBusy}
              onClick={(e) => {
                e.stopPropagation();
                setFeedback?.(null);
                setReleaseTarget(item);
              }}
            >
              Nhả việc
            </Button>
          ) : (
            <Button
              size="sm"
              disabled
              variant="outline"
              className={`${QUEUE_ACTION_BTN_CLASS} w-auto xl:w-full opacity-50 cursor-not-allowed`}
            >
              Đã có người nhận
            </Button>
          )}
          {isMine && linkTarget ? (
            <Link
              to={linkTarget}
              onClick={(e) => e.stopPropagation()}
              className={`${QUEUE_PRIMARY_LINK_CLASS} w-auto xl:w-full`}
            >
              Gửi hàng
            </Link>
          ) : (
            <span aria-hidden="true" className="hidden xl:block" />
          )}
        </div>
      </td>
    </tr>
  );
}

export function QueueFilters({ statusFilter, sortParam = 'oldest', changeFilter, claimParam, toggleOverdue, overdueOnly, filteredItems, rawItems }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Bộ lọc trạng thái */}
      <select
        value={statusFilter}
        onChange={(e) => changeFilter('status', e.target.value)}
        aria-label="Lọc trạng thái"
        className="min-h-[42px] sm:min-h-[36px] rounded-xl border border-[#76857D] bg-white px-3 py-1.5 text-base sm:text-xs font-semibold text-[#1F2A37] hover:border-[#006B2C] focus:border-[#006B2C] focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 transition-colors"
      >
        <option value="">Mọi trạng thái</option>
        <option value="PENDING">Chờ duyệt</option>
        <option value="PENDING_APPROVAL">Chờ duyệt yêu cầu</option>
        <option value="PENDING_PICKUP">Chờ nhận tại quầy</option>
        <option value="PROCESSING">Đang xử lý</option>
        <option value="APPROVED">Đã duyệt</option>
        <option value="INSPECTING">Đang kiểm định</option>
        <option value="PACKED">Đã đóng gói, chờ bàn giao GHN</option>
        <option value="COUNTER_OFFERED">Member trả giá ký gửi lại</option>
        <option value="PAID">Đã trả phí gửi lại</option>
        <option value="RECEIVED_INSPECT">Hàng đã về, chờ kiểm</option>
      </select>

      {/* Bộ lọc người nhận */}
      <select
        value={claimParam}
        onChange={(e) => changeFilter('claim', e.target.value)}
        aria-label="Lọc người nhận"
        className="min-h-[42px] sm:min-h-[36px] rounded-xl border border-[#76857D] bg-white px-3 py-1.5 text-base sm:text-xs font-semibold text-[#1F2A37] hover:border-[#006B2C] focus:border-[#006B2C] focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 transition-colors"
      >
        <option value="">Mọi người nhận</option>
        <option value="mine">Việc của tôi</option>
        <option value="unclaimed">Chưa ai nhận</option>
      </select>

      {/* Bộ lọc sắp xếp theo ngày (U17: mặc định Chờ lâu nhất) */}
      <select
        value={sortParam}
        onChange={(e) => changeFilter('sort', e.target.value === 'oldest' ? '' : e.target.value)}
        aria-label="Sắp xếp theo ngày"
        className="min-h-[42px] sm:min-h-[36px] rounded-xl border border-[#76857D] bg-white px-3 py-1.5 text-base sm:text-xs font-semibold text-[#1F2A37] hover:border-[#006B2C] focus:border-[#006B2C] focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 transition-colors"
      >
        <option value="oldest">Chờ lâu nhất</option>
        <option value="newest">Mới nhất</option>
      </select>

      {/* Nút toggle: Chỉ việc quá hạn (HQ-01) */}
      <button
        type="button"
        onClick={toggleOverdue}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${overdueOnly
            ? 'border-2 border-[#006B2C] bg-[#006B2C] text-white'
            : 'border border-neutral bg-white text-text hover:bg-[#F6F9F4]'
          }`}
      >
        <span>Chỉ việc quá hạn</span>
        {overdueOnly && <span>✕</span>}
      </button>

      <span className="ml-auto text-xs text-textSecondary whitespace-nowrap">
        Hiển thị {filteredItems.length} / {rawItems.length} việc
      </span>
    </div>
  );
}

export function QueueTabs({
  activeGroup = 'ALL',
  typeParam = 'ALL',
  groupCounts = {},
  subTypeCounts = {},
  changeGroup,
  changeFilter,
}) {
  const currentGroupObj = WORK_TYPE_GROUPS.find((g) => g.key === activeGroup);
  const subTypes = currentGroupObj?.subTypes || [];

  return (
    <div className="space-y-2.5">
      <div role="tablist" aria-label="Nhóm công việc" className="flex flex-wrap gap-2">
        {WORK_TYPE_GROUPS.map((group) => {
          const isSelected = activeGroup === group.key;
          const count = groupCounts[group.key] ?? 0;
          return (
            <button
              key={group.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => (changeGroup ? changeGroup(group.key) : changeFilter('type', ''))}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border whitespace-nowrap cursor-pointer ${isSelected
                  ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-sm'
                  : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4] hover:text-[#006B2C]'
                }`}
            >
              <span>{group.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-[#F2F4F7] text-[#344054]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {subTypes.length > 0 && (
        <div role="group" aria-label={`Lọc chi tiết nhóm ${currentGroupObj.label}`} className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => changeFilter('type', '')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              typeParam === 'ALL'
                ? 'border-[#006B2C] bg-[#E8F5E9] text-[#006B2C]'
                : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4]'
            }`}
          >
            Tất cả {currentGroupObj.label.toLowerCase()} ({groupCounts[activeGroup] ?? 0})
          </button>
          {subTypes.map((sub) => {
            const active = typeParam === sub.key;
            const count = subTypeCounts[sub.key] ?? 0;
            return (
              <button
                key={sub.key}
                type="button"
                onClick={() => changeFilter('type', sub.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#006B2C] bg-[#E8F5E9] text-[#006B2C]'
                    : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4]'
                }`}
              >
                {sub.label} ({count})
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function firstPhotoUrl(photos) {
  if (!Array.isArray(photos) || !photos.length) return null;
  const first = photos[0];
  return typeof first === 'string' ? first : first?.url || first?.imageUrl || null;
}

function WithdrawalModalContent({
  target,
  busy,
  isMine = true,
  isClaimedByOther = false,
  onClaimAndOpen,
  onRelease,
  onApprove,
  onReject,
  onClose,
}) {
  const [rejectMode, setRejectMode] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  const [reasonError, setReasonError] = React.useState('');
  const [detail, setDetail] = React.useState(null);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);
  const [confirmApproveOpen, setConfirmApproveOpen] = React.useState(false);

  const sku = cleanQueueText(target.sku) || cleanQueueText(target.productId) || cleanQueueText(detail?.sku) || cleanQueueText(detail?.id);
  const existingImage = target.productImageUrl || target.imageUrl || target.photoUrl || firstPhotoUrl(target.photos);

  React.useEffect(() => {
    if (!target.sku || existingImage) return undefined;
    const controller = new AbortController();
    inventoryService.read(target.sku, { signal: controller.signal })
      .then((res) => setDetail(res))
      .catch(() => { });
    return () => controller.abort();
  }, [target.sku, existingImage]);

  const productImage = existingImage || firstPhotoUrl(detail?.photos);
  const allProductImages = React.useMemo(() => {
    const rawPhotos = Array.isArray(detail?.photos)
      ? detail.photos
      : Array.isArray(target.photos)
        ? target.photos
        : [];
    const urls = rawPhotos
      .map((p) => (typeof p === 'string' ? p : p?.url || p?.imageUrl))
      .filter(Boolean);
    if (urls.length > 0) {
      return productImage && !urls.includes(productImage) ? [productImage, ...urls] : urls;
    }
    return productImage ? [productImage] : [];
  }, [detail?.photos, target.photos, productImage]);
  const productName = cleanQueueText(target.itemName) || cleanQueueText(target.targetName) || cleanQueueText(target.productName) || cleanQueueText(detail?.name) || 'Sản phẩm rút hàng';
  const requestCode = resolveQueueRefCode(target) || cleanQueueText(target.id) || cleanQueueText(target.queueId);
  const requesterName = resolveQueueFullName(target);
  const memberCode = cleanQueueText(target.memberCode);
  const isPendingApproval = target.status === 'PENDING_APPROVAL';
  const isUnclaimed = !target.claimedBy;
  const deadline = target.pickupDeadline || null;
  const formattedCreated = cleanQueueText(target.formattedTime) || formatQueueTimestamp(target.createdAt || target.queuedAt);
  const waitText = cleanQueueText(target.waitTimeFormatted || (target.hours != null ? formatElapsedHours(target.hours) : ''));
  const combinedTimeLine = [formattedCreated, waitText ? `đã chờ ${waitText}` : ''].filter(Boolean).join(' · ');
  const fee = target.feeCharged ?? target.withdrawalFee ?? 0;
  const isPaid = Boolean(target.feePaid || target.feePaidAt);

  const handleSubmitReject = () => {
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setReasonError('Vui lòng nhập lý do từ chối yêu cầu rút hàng.');
      return;
    }
    setReasonError('');
    onReject?.(target, trimmed);
  };

  return (
    <div className="space-y-4 text-xs text-textSecondary">
      <TodoCallout item={target} />

      <div className="flex items-center gap-3.5 p-3.5 rounded-xl border border-neutral bg-white">
        {productImage ? (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="w-16 h-16 rounded-xl overflow-hidden border border-neutral flex-shrink-0 cursor-pointer hover:ring-2 hover:ring-[#006B2C]/40 transition-shadow focus:outline-none focus:ring-2 focus:ring-[#006B2C]/40"
            title={`Phóng to ảnh sản phẩm: ${productName}`}
          >
            <img
              src={productImage}
              alt={productName}
              className="w-full h-full object-cover"
            />
          </button>
        ) : (
          <div className="w-16 h-16 rounded-xl border border-dashed border-neutral bg-[#F6F9F4] flex items-center justify-center text-[10px] text-textSecondary text-center px-1 flex-shrink-0">
            Không có ảnh
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-bold text-sm text-[#006B2C] truncate">{productName}</p>
          {sku && (
            <p className="text-xs text-textSecondary">
              Mã hàng hóa: <span className="font-mono font-bold text-text">{sku}</span>
            </p>
          )}
        </div>
      </div>
      {productImage && (
        <ReturnImageLightbox
          isOpen={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          images={allProductImages}
          initialIndex={0}
          categoryLabel={productName}
        />
      )}

      <div className="p-3.5 rounded-xl border border-neutral bg-[#F6F9F4] space-y-2">
        {requestCode && (
          <div className="flex justify-between items-center gap-4">
            <span className="font-semibold text-textSecondary">Mã:</span>
            <span className="font-mono font-bold text-text">{requestCode}</span>
          </div>
        )}
        {requesterName && (
          <div className="flex justify-between items-center gap-4">
            <span className="font-semibold text-textSecondary">Người ký gửi:</span>
            <span className="font-bold text-text">{requesterName}</span>
          </div>
        )}
        {memberCode && (
          <div className="flex justify-between items-center gap-4">
            <span className="font-semibold text-textSecondary">Mã Member:</span>
            <span className="font-mono font-bold text-text">{memberCode}</span>
          </div>
        )}
        {combinedTimeLine && (
          <div className="flex justify-between items-center gap-4">
            <span className="font-semibold text-textSecondary">Thời gian:</span>
            <span className="font-semibold text-text text-right">{combinedTimeLine}</span>
          </div>
        )}
        {!isPendingApproval && (
          <div className="flex justify-between items-center gap-4">
            <span className="font-semibold text-textSecondary">Thời hạn nhận hàng:</span>
            <span className="font-semibold text-text">
              {formatDeadlineWithCountdown(deadline, 'Chưa có thông tin thời hạn')}
            </span>
          </div>
        )}
        <div className="flex justify-between items-center pt-1.5 border-t border-dashed border-neutral">
          <span className="font-semibold text-textSecondary">Phí rút hàng:</span>
          <span>
            {fee > 0 ? (
              <>
                <strong className="text-text mr-1.5">{money(fee)}</strong>
                {isPaid ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#E8F5E9] text-[#006B2C]">
                    ✓ Đã thanh toán
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#FFEBEE] text-[#BA1A1A]">
                    ⚠ Chưa thanh toán
                  </span>
                )}
              </>
            ) : (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#E8F5E9] text-[#006B2C]">
                Miễn phí rút
              </span>
            )}
          </span>
        </div>
      </div>

      {isClaimedByOther ? (
        <div className="space-y-3">
          <p className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-3 py-2 text-xs font-medium text-[#B54708]">
            Việc này đang do người khác phụ trách. Bạn chỉ có thể xem thông tin.
          </p>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </div>
      ) : isUnclaimed && onClaimAndOpen ? (
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>
            Đóng
          </Button>
          <Button variant="primary" size="sm" loading={busy} onClick={() => onClaimAndOpen(target)}>
            Nhận & xử lý
          </Button>
        </div>
      ) : isPendingApproval && isMine && (onApprove || onReject) ? (
        <div className="space-y-3">
          {!rejectMode ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <Button variant="outline" className="py-2 px-4 text-xs" disabled={busy} onClick={onClose}>
                  Đóng
                </Button>
                {onRelease && (
                  <Button variant="outline" className="py-2 px-3 text-xs" disabled={busy} onClick={() => onRelease(target)}>
                    Nhả việc
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="danger-outline"
                  className="py-2 px-4 text-xs font-bold"
                  disabled={busy}
                  onClick={() => {
                    setRejectMode(true);
                    setReasonError('');
                  }}
                >
                  Từ chối
                </Button>
                <Button
                  variant="primary"
                  className="py-2 px-5 text-xs font-bold"
                  loading={busy}
                  disabled={busy}
                  onClick={() => setConfirmApproveOpen(true)}
                >
                  Duyệt
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50/50 p-3">
              <label htmlFor="withdrawal-reject-reason" className="block font-bold text-text">
                Lý do từ chối <span className="text-red-600">*</span>
              </label>
              <textarea
                id="withdrawal-reject-reason"
                rows={3}
                value={rejectReason}
                disabled={busy}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (reasonError) setReasonError('');
                }}
                placeholder="Nhập lý do từ chối yêu cầu rút hàng..."
                className="w-full rounded-xl border border-neutral bg-white p-2.5 text-xs text-text focus:border-red-600 focus:outline-none"
              />
              {reasonError && (
                <p role="alert" className="text-[11px] font-semibold text-red-600">
                  {reasonError}
                </p>
              )}
              <div className="flex gap-2 justify-end pt-1">
                <Button
                  variant="outline"
                  className="py-1.5 px-3 text-xs"
                  disabled={busy}
                  onClick={() => {
                    setRejectMode(false);
                    setReasonError('');
                  }}
                >
                  Hủy
                </Button>
                <Button
                  variant="danger"
                  className="py-1.5 px-4 text-xs font-bold"
                  loading={busy}
                  disabled={busy}
                  onClick={handleSubmitReject}
                >
                  Xác nhận từ chối
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-neutral bg-white p-3 space-y-1 leading-relaxed">
            <p className="font-bold text-text">Lưu ý nghiệp vụ trước khi ra Quầy:</p>
            <p>• Moderator kiểm tra hiện vật trong điểm ký gửi theo Mã hàng hóa, chuẩn bị sẵn để chờ giao.</p>
            <p>• Khi Member tới, vào <strong>Quầy tiếp nhận</strong> đối chiếu danh tính và quét Mã hàng hóa để bàn giao.</p>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="outline" className="flex-1 py-2 text-xs" onClick={onClose}>
              Đóng
            </Button>
            {isMine && onRelease && (
              <Button variant="outline" className="py-2 px-3 text-xs" disabled={busy} onClick={() => onRelease(target)}>
                Nhả việc
              </Button>
            )}
            <Link
              to={withdrawalCounterLink(target)}
              className="flex-1"
            >
              <Button variant="primary" className="w-full py-2 text-xs font-bold bg-[#006B2C] hover:bg-[#005523] text-white">
                Đến Quầy bàn giao
              </Button>
            </Link>
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={confirmApproveOpen}
        onClose={() => {
          if (!busy) setConfirmApproveOpen(false);
        }}
        variant="primary"
        title="Xác nhận duyệt yêu cầu rút hàng?"
        description="Yêu cầu rút hàng sẽ được chấp thuận để khách hàng đến điểm ký gửi nhận lại sản phẩm."
        confirmLabel="Duyệt yêu cầu"
        loading={busy}
        onConfirm={async () => {
          try {
            await onApprove?.(target);
          } finally {
            setConfirmApproveOpen(false);
          }
        }}
      />
    </div>
  );
}

export function WithdrawalCheckModal({ target, busy, onApprove, onReject, onClose }) {
  if (!target) return null;
  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={() => {
        if (!busy) onClose?.();
      }}
      title={target.status === 'PENDING_APPROVAL' ? 'Duyệt yêu cầu rút hàng' : 'Kiểm tra yêu cầu rút hàng'}
      size="md"
    >
      <WithdrawalModalContent
        key={target.refId || target.id || target.queueId}
        target={target}
        busy={busy}
        onApprove={onApprove}
        onReject={onReject}
        onClose={onClose}
      />
    </Modal>
  );
}
