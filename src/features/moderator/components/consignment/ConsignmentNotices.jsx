import React, { useState } from "react";
import { Link } from "react-router-dom";
import Button from "../../../../components/common/Button.jsx";
import { ConfirmDialog } from "../../../../components/common/index.js";
import { queueService } from "../../services/warehouseApi.js";

import { Status } from "../WarehouseUi.jsx";

export function ConsignmentClaimBanner({ form, owned, resource }) {
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);

  return (
    <div className="flex items-center justify-between p-3.5 bg-white rounded-xl border border-[#8a8a8a] text-xs">
      <div className="flex items-center gap-3">
        <Status>{form.status}</Status>
        <span className="text-[#5B6776]">
          {form.claimedBy ? (owned ? 'Bạn đang nhận việc này' : 'Người khác đang xử lý') : 'Chưa có ai nhận việc'}
        </span>
      </div>
      <div className="flex gap-2">
        {!form.claimedBy && form.queueId && (
          <Button loading={resource.busy} onClick={() => resource.mutate((opts) => queueService.claim(form.queueId, opts))}>
            Nhận việc
          </Button>
        )}
        {form.claimedBy && owned && form.queueId && (
          <Button variant="outline" loading={resource.busy} onClick={() => setConfirmReleaseOpen(true)}>
            Nhả việc
          </Button>
        )}
      </div>
      <ConfirmDialog
        isOpen={confirmReleaseOpen}
        onClose={() => {
          if (!resource.busy) setConfirmReleaseOpen(false);
        }}
        variant="danger"
        title="Xác nhận nhả việc?"
        description="Đơn ký gửi sẽ được trả về hàng chờ chung để nhân viên khác tiếp nhận."
        confirmLabel="Nhả việc"
        loading={resource.busy}
        onConfirm={async () => {
          try {
            await resource.mutate((opts) => queueService.release(form.queueId, opts));
          } finally {
            setConfirmReleaseOpen(false);
          }
        }}
      />
    </div>
  );
}

export function ConsignmentAccessNotice({  }) {
  return (
    <div className="rounded-2xl border border-neutral bg-surface p-5 space-y-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="w-2 h-2 rounded-full bg-amber-500 mt-1.5 shrink-0" />
        <div className="space-y-1">
          <h3 className="font-bold text-sm text-text">
            Tài khoản hiện tại chưa được phép xem chi tiết ký gửi này
          </h3>
          <p className="text-xs text-textSecondary leading-relaxed">
            Vui lòng kiểm tra quyền truy cập và điểm ký gửi được phân công. Bạn có thể quay lại Hàng đợi công việc hoặc Quầy tiếp nhận.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pt-2">
        <Link to="/moderator/queue">
          <Button className="text-xs font-bold">Mở Hàng đợi công việc</Button>
        </Link>
        <Link to="/moderator/counter">
          <Button variant="outline" className="text-xs font-bold">Quầy tiếp nhận Member</Button>
        </Link>
      </div>
    </div>
  );
}

export function ConsignmentFeedback({ feedback, setFeedback }) {
  return (
    <div
      role={feedback.type === 'error' ? 'alert' : 'status'}
      className={`p-4 rounded-xl text-xs flex items-center justify-between border ${
        feedback.type === 'success'
          ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#166534]'
          : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
      }`}
    >
      <span>{feedback.message}</span>
      <button
        type="button"
        onClick={() => setFeedback(null)}
        className="underline ml-4 font-bold cursor-pointer"
      >
        Đóng
      </button>
    </div>
  );
}
