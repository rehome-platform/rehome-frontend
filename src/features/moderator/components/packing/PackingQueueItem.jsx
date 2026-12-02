import React, { useState } from "react";
import { warehouseDateTime, waitingDuration } from "../../models/warehouseTime.js";
import { Button, ConfirmDialog } from "../../../../components/common/index.js";

/**
 * Dòng dữ liệu hàng đợi đóng gói theo chuẩn bảng Wireframe DG-01-HangDoi
 */
export function PackingQueueItem({
  item,
  targetOrderId,
  isMine,
  setSearch,
  page,
  queue,
  handleClaim,
  handleRelease,
}) {
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const isClaimedByOther = item.claimedBy && !isMine;
  const isPacked = String(item.status || '').toUpperCase() === 'PACKED';
  const releaseBusy = Boolean(releasing || queue?.busy);

  return (
    <tr
      key={item.queueId || targetOrderId}
      className={`border-b border-[#e0e0e0] hover:bg-[#fafafa] transition-colors text-xs ${
        isMine ? 'bg-[#F0F5EE]/40 font-medium' : ''
      }`}
    >
      {/* 1. Mã đơn */}
      <td className="py-3 px-3 font-mono font-bold text-[#191C19] whitespace-nowrap">
        {item.orderNo || (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(targetOrderId || '').trim()) ? 'Đơn hàng' : targetOrderId)}
      </td>

      {/* 2. Người mua */}
      <td className="py-3 px-3 text-[#191C19] whitespace-nowrap">
        {item.buyerName || item.recipientName || item.memberName || 'Chưa có thông tin'}
      </td>

      {/* 3. Số món */}
      <td className="py-3 px-3 text-[#414942] whitespace-nowrap">
        {item.itemCount != null ? `${item.itemCount} món` : 'Chưa có thông tin'}
      </td>

      {/* 4. Thời gian đặt */}
      <td className="py-3 px-3 text-[#5f5f5f] whitespace-nowrap">
        {warehouseDateTime(item.orderCreatedAt)}
      </td>

      {/* 6. Thời gian chờ */}
      <td className="py-3 px-3 font-semibold text-[#191C19] whitespace-nowrap">
        {waitingDuration(item.waitingMinutes)}
      </td>

      {/* 7. Trạng thái người giữ & tiến độ đóng gói */}
      <td className="py-3 px-3 whitespace-nowrap">
        <div className="flex flex-wrap items-center gap-1.5">
          {isMine ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-[#ECFDF3] text-[#067647] border-[#ABEFC6] whitespace-nowrap">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#12B76A]" />
              Bạn đang giữ
            </span>
          ) : isClaimedByOther ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-[#FFFAEB] text-[#B54708] border-[#FEDF89] whitespace-nowrap">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#F79009]" />
              {item.claimedByName || 'Người khác giữ'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-[#F2F4F7] text-[#344054] border-[#D0D5DD] whitespace-nowrap">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#667085]" />
              Chưa ai nhận
            </span>
          )}
          {isPacked && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-[#FFFAEB] text-[#B54708] border-[#FEDF89] whitespace-nowrap">
              Đã đóng gói · Chờ bàn giao GHN
            </span>
          )}
        </div>
      </td>

      {/* 8. Thao tác */}
      <td className="py-3 px-3 text-right whitespace-nowrap">
        <div className="flex items-center justify-end gap-2">
          {isMine ? (
            <>
              <Button
                size="sm"
                variant="primary"
                className="whitespace-nowrap"
                onClick={() => setSearch({ page: String(page), orderId: targetOrderId })}
              >
                {isPacked ? 'Bàn giao GHN' : 'Mở đơn'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={releaseBusy}
                onClick={() => setConfirmReleaseOpen(true)}
                className="text-xs text-[#BA1A1A] hover:bg-red-50 whitespace-nowrap"
                title="Nhả đơn để người khác nhận"
              >
                Nhả
              </Button>
            </>
          ) : !item.claimedBy ? (
            <Button
              size="sm"
              variant="primary"
              className="whitespace-nowrap"
              disabled={queue.busy}
              onClick={() => handleClaim(item.queueId || targetOrderId)}
            >
              Nhận việc
            </Button>
          ) : (
            <Button
              size="sm"
              disabled
              variant="outline"
              className="opacity-50 cursor-not-allowed whitespace-nowrap"
            >
              Đã có người nhận
            </Button>
          )}
        </div>
        <ConfirmDialog
          isOpen={confirmReleaseOpen}
          onClose={() => {
            if (!releaseBusy) setConfirmReleaseOpen(false);
          }}
          onConfirm={async () => {
            if (releaseBusy) return;
            setReleasing(true);
            try {
              await handleRelease(item.queueId || targetOrderId);
            } finally {
              setReleasing(false);
              setConfirmReleaseOpen(false);
            }
          }}
          variant="danger"
          title="Xác nhận nhả đơn đóng gói?"
          description="Đơn hàng sẽ được trả về hàng chờ chung để nhân viên khác tiếp nhận."
          confirmLabel="Nhả việc"
          loading={releaseBusy}
        />
      </td>
    </tr>
  );
}
