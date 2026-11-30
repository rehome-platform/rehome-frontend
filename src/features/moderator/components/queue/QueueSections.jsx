import React from "react";
import { Link } from "react-router-dom";
import Button from "../../../../components/common/Button.jsx";
import Modal from "../../../../components/common/Modal.jsx";
import TableActionButton from "../../../../components/common/TableActionButton.jsx";

import { WORK_TYPES } from "../../pages/ConsignmentQueuePage.config.js";
import { formatElapsedHours, isShipBackDeadlineNear, withdrawalCounterLink } from '../../models/queueModel.js';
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

export function extractQueueSubjectName(item) {
  if (!item) return '—';
  const raw =
    item.memberName ||
    item.buyerName ||
    item.sellerName ||
    item.subjectSubtitle ||
    item.fieldChanged ||
    item.orgName ||
    item.organizationName ||
    item.memberCode ||
    '—';
  const cleaned = String(raw).split('·')[0].trim();
  return cleaned || '—';
}

export function QueueTaskDetailModal({ target, onClose, busy = false, onApproveWithdrawal, onRejectWithdrawal }) {
  if (!target) return null;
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
          onApprove={onApproveWithdrawal}
          onReject={onRejectWithdrawal}
          onClose={onClose}
        />
      </Modal>
    );
  }
  const codeValue = target.formId || target.orderNo || target.orderId || target.refId || target.queueId || '—';
  const titleText =
    target.targetName ||
    target.productName ||
    target.orgName ||
    target.name ||
    '—';
  const subjectText = target.subjectSubtitle || target.memberName || target.buyerName || target.sellerName || '—';
  const waitText = target.waitTimeFormatted || formatElapsedHours(target.hours ?? 0);
  const fee = target.feeCharged ?? target.withdrawalFee ?? 0;
  const isPaid = Boolean(target.feePaid || target.feePaidAt);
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
  const isPacking = target.type === 'PACKING';
  const normalizedTargetStatus = String(target.status || '').toUpperCase();
  const statusLabel =
    isWithdrawal && target.status === 'PENDING_APPROVAL'
      ? 'Chờ duyệt'
      : isWithdrawal && target.status === 'PENDING_PICKUP'
        ? 'Chờ bàn giao'
        : isReturnShipBack
          ? 'Chờ gửi lại GHN'
          : isPacking && normalizedTargetStatus === 'PACKED'
            ? 'Đã đóng gói · Chờ bàn giao GHN'
            : isPacking && normalizedTargetStatus === 'PACKING'
              ? 'Đang đóng gói'
              : isPacking && normalizedTargetStatus === 'PAID'
                ? 'Chờ đóng gói'
                : target.status || 'Đang chờ xử lý';

  return (
    <Modal
      isOpen={Boolean(target)}
      title={isReturnShipBack ? 'Chi tiết gửi lại hàng trả không hợp lệ' : 'Chi tiết công việc'}
      onClose={onClose}
      size="md"
    >
      <div className="space-y-4 text-xs text-textSecondary">
        <div className="rounded-xl border border-neutral bg-[#F6F9F4] p-3.5 space-y-2">
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Loại công việc:</span>
            <span className="font-bold text-text text-right">{target.typeLabel || target.kindLabel || 'Công việc điểm ký gửi'}</span>
          </div>
          {target.orderNo && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã đơn hàng:</span>
              <span className="font-mono font-bold text-text text-right">{target.orderNo}</span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Mã công việc:</span>
            <span className="font-mono font-bold text-text text-right break-all">{codeValue}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Nội dung / Sản phẩm:</span>
            <span className="font-semibold text-text text-right">{titleText}</span>
          </div>
          {target.sku && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã hàng hóa:</span>
              <span className="font-mono font-bold text-text text-right">{target.sku}</span>
            </div>
          )}
          {(target.campaignTitle || target.organizationName) && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Chiến dịch / Tổ chức:</span>
              <span className="font-medium text-text text-right">
                {[target.campaignTitle, target.organizationName].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">{isReturnShipBack ? 'Người nhận:' : 'Đối tượng:'}</span>
            <span className="font-medium text-text text-right">{target.recipientName || subjectText}</span>
          </div>
          {isReturnShipBack && target.shippingPhone && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Số điện thoại:</span>
              <span className="text-text text-right">{target.shippingPhone}</span>
            </div>
          )}
          {isReturnShipBack && target.shippingProvinceName && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Tỉnh/Thành:</span>
              <span className="font-medium text-text text-right">{target.shippingProvinceName}</span>
            </div>
          )}
          {isReturnShipBack && target.shippingAddress && (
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
          {target.memberCode && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Mã Member:</span>
              <span className="font-mono font-bold text-text text-right">{target.memberCode}</span>
            </div>
          )}
          {isWithdrawal && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Phí rút hàng:</span>
              <span className="text-right">
                {fee > 0 ? (
                  <>
                    <strong className="text-text mr-1.5">{money(fee)}</strong>
                    <span className={isPaid ? 'text-[#006B2C] font-semibold' : 'text-[#BA1A1A] font-semibold'}>
                      ({isPaid ? 'Đã thanh toán' : 'Chưa thanh toán'})
                    </span>
                  </>
                ) : (
                  <span className="text-[#006B2C] font-semibold">Miễn phí</span>
                )}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-4 items-center">
            <span className="font-semibold text-textSecondary shrink-0">Trạng thái:</span>
            <span className="font-semibold text-text text-right">
              {target.status ? <Status>{target.status}</Status> : statusLabel}
            </span>
          </div>
          {target.formattedTime && (
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-textSecondary shrink-0">Tạo lúc:</span>
              <span className="text-text text-right">{target.formattedTime}</span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Đã chờ:</span>
            <span className="font-semibold text-text text-right">{waitText}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="font-semibold text-textSecondary shrink-0">Người nhận:</span>
            <span className="font-semibold text-text text-right">
              {target.claimedBy ? (target.claimedByName || target.claimedBy) : 'Chưa ai nhận'}
            </span>
          </div>
        </div>
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={onClose} className="whitespace-nowrap">
            Đóng
          </Button>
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

export function QueueTaskRow({ item, isFocused, isMine, isClaimedByOther, resource, handleClaim, setClaimTarget, linkTarget, setFeedback, setReleaseTarget, onCheckWithdrawal, onViewDetail }) {
  const rowRef = React.useRef(null);
  React.useEffect(() => {
    if (isFocused && !resource.loading) {
      rowRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [isFocused, resource.loading]);

  const isWithdrawal = item.type === 'WITHDRAWAL' || item.type === 'ITEM_WITHDRAWAL';
  const isPendingWithdrawalApproval = isWithdrawal && item.status === 'PENDING_APPROVAL';
  const isReturnShipBack = item.type === 'RETURN_SHIP_BACK';
  const isReConsignCounter = item.type === 'RECONSIGN_COUNTER';
  const isPackedAwaitingHandover =
    item.type === 'PACKING' && String(item.status || '').toUpperCase() === 'PACKED';
  const shipBackNearDeadline = isReturnShipBack && isShipBackDeadlineNear(item.shipBackDeadline);
  const subjectName = extractQueueSubjectName(item);

  return (
    <tr
      ref={rowRef}
      key={item.queueId}
      className={`transition-colors hover:bg-[#F6F9F4] ${shipBackNearDeadline || (isReConsignCounter && item.isOverdue)
        ? 'border-l-4 border-l-[#B42318] bg-[#FEF3F2]/40'
        : item.isOverdue
          ? 'border-l-4 border-l-[#006B2C] bg-[#F6F9F4]'
          : ''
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
              {item.orderNo || '—'} · <span className="font-mono">{item.sku || '—'}</span>
            </p>
            <p className="text-[11px] text-textSecondary">
              {item.targetName || item.name || '—'} · {item.recipientName || subjectName}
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
          <span className="break-words">{subjectName}</span>
        )}
      </td>
      <td className="hidden xl:table-cell py-3 px-3 text-textSecondary whitespace-nowrap align-middle">
        {item.formattedTime}
      </td>
      <td className="py-3 px-2.5 xl:px-3 whitespace-nowrap align-middle">
        <span className={`font-semibold ${item.isOverdue ? 'text-error' : 'text-text'}`}>
          {item.waitTimeFormatted || formatElapsedHours(item.hours ?? 0)}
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
            onClick={() => onViewDetail(item)}
          />
        ) : (
          <span className="text-textSecondary">—</span>
        )}
      </td>
      <td className="py-3 px-3 xl:px-4 text-left align-middle">
        <div className="flex flex-wrap xl:grid xl:grid-cols-[140px_112px] items-center justify-items-start gap-1.5 xl:gap-2">
          {/* Slot 1: Nhận việc / Nhả việc / Đã có người nhận */}
          {!item.claimedBy ? (
            <Button
              size="sm"
              variant="primary"
              className={`${QUEUE_PRIMARY_BTN_CLASS} w-auto xl:w-full`}
              loading={resource.busy}
              onClick={() => (setClaimTarget ? setClaimTarget(item) : handleClaim(item))}
            >
              Nhận việc
            </Button>
          ) : isMine ? (
            <Button
              size="sm"
              variant="outline"
              className={`${QUEUE_SECONDARY_BTN_CLASS} w-auto xl:w-full`}
              onClick={() => {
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
              onClick={() => onCheckWithdrawal(item)}
            >
              Duyệt yêu cầu
            </Button>
          ) : isMine && linkTarget ? (
            <Link to={linkTarget} className={`${QUEUE_PRIMARY_LINK_CLASS} w-auto xl:w-full`}>
              {item.type === 'PACKING'
                ? (isPackedAwaitingHandover ? 'Bàn giao GHN' : 'Đóng gói')
                : item.type === 'RETURN_SHIP_BACK'
                  ? 'Gửi hàng'
                  : item.type === 'RECONSIGN_COUNTER'
                    ? 'Phản hồi giá'
                    : 'Mở việc'}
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
  handleClaim,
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
  const recipient = item.recipientName || extractQueueSubjectName(item);

  return (
    <tr
      ref={rowRef}
      key={item.queueId}
      className={`transition-colors hover:bg-[#F6F9F4] ${nearDeadline ? 'border-l-4 border-l-[#B42318] bg-[#FEF3F2]/50' : ''} ${
        isFocused ? 'bg-[#EBF1E8] ring-2 ring-inset ring-primary' : ''
      }`}
    >
      <td className="py-3 px-3 xl:px-4 align-middle break-words">
        <p className="font-mono font-bold text-text">{item.orderNo || '—'}</p>
        <p className="font-mono text-[11px] font-semibold text-[#006B2C]">{item.sku || '—'}</p>
        <p className="text-xs font-medium text-text">
          {item.productName || (item.targetName && item.targetName !== item.orderNo ? item.targetName : null) || (item.name && item.name !== item.orderNo ? item.name : null) || '—'}
        </p>
      </td>
      <td className="py-3 px-2.5 xl:px-3 align-middle break-words">
        <p className="font-semibold text-text">{recipient}</p>
        <p className="text-[11px] text-textSecondary">{item.shippingProvinceName || '—'}</p>
      </td>
      <td className="hidden xl:table-cell py-3 px-3 align-middle whitespace-nowrap">
        <p className="font-bold text-[#006B2C]">{money(item.shipBackFee ?? item.feeCharged ?? 0)}</p>
        <p className="text-[11px] text-textSecondary">
          {item.shipBackFeePaidAt ? date(item.shipBackFeePaidAt) : '—'}
        </p>
      </td>
      <td className="py-3 px-2.5 xl:px-3 align-middle">
        <span className={`font-semibold ${nearDeadline ? 'text-[#B42318] font-bold' : 'text-text'}`}>
          {item.shipBackDeadline ? formatDeadlineWithCountdown(item.shipBackDeadline) : '—'}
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
          <TableActionButton action="view" onClick={() => onViewDetail(item)} />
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
              loading={resource.busy}
              onClick={() => (setClaimTarget ? setClaimTarget(item) : handleClaim(item))}
            >
              Nhận việc
            </Button>
          ) : isMine ? (
            <Button
              size="sm"
              variant="outline"
              className={`${QUEUE_SECONDARY_BTN_CLASS} w-auto xl:w-full`}
              onClick={() => {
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
            <Link to={linkTarget} className={`${QUEUE_PRIMARY_LINK_CLASS} w-auto xl:w-full`}>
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

export function QueueFilters({ statusFilter, sortParam = 'newest', changeFilter, claimParam, toggleOverdue, overdueOnly, filteredItems, rawItems }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Bộ lọc trạng thái */}
      <select
        value={statusFilter}
        onChange={(e) => changeFilter('status', e.target.value)}
        aria-label="Lọc trạng thái"
        className="rounded-xl border border-neutral bg-white px-3 py-1.5 text-xs font-semibold text-text focus:border-[#006B2C] focus:outline-none"
      >
        <option value="">Mọi trạng thái</option>
        <option value="PENDING">Chờ duyệt</option>
        <option value="PENDING_APPROVAL">Chờ duyệt rút hàng</option>
        <option value="PENDING_PICKUP">Chờ nhận tại quầy</option>
        <option value="PROCESSING">Đang xử lý </option>
        <option value="APPROVED">Đã duyệt </option>
        <option value="INSPECTING">Đang kiểm định </option>
      </select>

      {/* Bộ lọc người nhận */}
      <select
        value={claimParam}
        onChange={(e) => changeFilter('claim', e.target.value)}
        aria-label="Lọc người nhận"
        className="rounded-xl border border-neutral bg-white px-3 py-1.5 text-xs font-semibold text-text focus:border-[#006B2C] focus:outline-none"
      >
        <option value="">Mọi người nhận</option>
        <option value="mine">Việc của tôi</option>
        <option value="unclaimed">Chưa ai nhận</option>
      </select>

      {/* Bộ lọc sắp xếp theo ngày */}
      <select
        value={sortParam}
        onChange={(e) => changeFilter('sort', e.target.value === 'newest' ? '' : e.target.value)}
        aria-label="Sắp xếp theo ngày"
        className="rounded-xl border border-neutral bg-white px-3 py-1.5 text-xs font-semibold text-text focus:border-[#006B2C] focus:outline-none"
      >
        <option value="newest">Mới nhất</option>
        <option value="oldest">Cũ nhất</option>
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

export function QueueTabs({ typeParam, changeFilter }) {
  return (
    <div role="tablist" aria-label="Loại công việc" className="flex flex-wrap gap-2">
      {WORK_TYPES.map((tab) => {
        if (tab.directUrl) {
          return (
            <Link
              key={tab.key}
              to={tab.directUrl}
              className="px-3.5 py-1.5 rounded-xl border border-neutral bg-white text-xs font-semibold text-textSecondary hover:bg-[#F6F9F4] hover:text-[#006B2C] transition-colors whitespace-nowrap"
            >
              {tab.label}
            </Link>
          );
        }
        const isSelected = typeParam === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => changeFilter('type', tab.key === 'ALL' ? '' : tab.key)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border whitespace-nowrap ${isSelected
                ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-sm'
                : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4] hover:text-[#006B2C]'
              }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function firstPhotoUrl(photos) {
  if (!Array.isArray(photos) || !photos.length) return null;
  const first = photos[0];
  return typeof first === 'string' ? first : first?.url || first?.imageUrl || null;
}

function WithdrawalModalContent({ target, busy, onApprove, onReject, onClose }) {
  const [rejectMode, setRejectMode] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  const [reasonError, setReasonError] = React.useState('');
  const [detail, setDetail] = React.useState(null);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  const sku = target.sku || target.productId || detail?.sku || detail?.id || null;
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
  const productName = target.targetName || target.productName || detail?.name || '—';
  const isPendingApproval = target.status === 'PENDING_APPROVAL';
  const deadline = target.pickupDeadline || null;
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
          <p className="text-xs text-textSecondary">
            Mã hàng hóa: <span className="font-mono font-bold text-text">{sku || '—'}</span>
          </p>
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
        <div className="flex justify-between items-center">
          <span className="font-semibold text-textSecondary">Mã yêu cầu rút:</span>
          <span className="font-mono font-bold text-text">{target.refId || target.id || target.queueId}</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="font-semibold text-textSecondary">Người gửi yêu cầu:</span>
          <span className="font-bold text-text">{target.subjectSubtitle || target.memberName || '—'}</span>
        </div>
        {target.memberCode && (
          <div className="flex justify-between items-center">
            <span className="font-semibold text-textSecondary">Mã Member:</span>
            <span className="font-mono font-bold text-text">{target.memberCode}</span>
          </div>
        )}
        {!isPendingApproval && (
          <div className="flex justify-between items-center">
            <span className="font-semibold text-textSecondary">Thời hạn nhận hàng:</span>
            <span className="font-semibold text-text">{formatDeadlineWithCountdown(deadline)}</span>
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

      {isPendingApproval && (onApprove || onReject) ? (
        <div className="space-y-3">
          {!rejectMode ? (
            <div className="flex gap-3 pt-1">
              <Button variant="outline" className="py-2 px-4 text-xs" disabled={busy} onClick={onClose}>
                Đóng
              </Button>
              <Button
                variant="danger-outline"
                className="flex-1 py-2 text-xs font-bold"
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
                className="flex-1 py-2 text-xs font-bold"
                loading={busy}
                disabled={busy}
                onClick={() => onApprove?.(target)}
              >
                Duyệt
              </Button>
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

          <div className="flex gap-3 pt-2">
            <Button variant="outline" className="flex-1 py-2 text-xs" onClick={onClose}>
              Đóng
            </Button>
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
