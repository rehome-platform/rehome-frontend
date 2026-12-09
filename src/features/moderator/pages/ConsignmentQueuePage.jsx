import { useConsignmentQueue } from '../hooks/useConsignmentQueue.jsx';

import { QueueClaimDialog, QueueReleaseDialog, QueueTaskDetailModal, QueueTaskRow, ReturnShipBackQueueRow, QueueFilters, QueueTabs, WithdrawalCheckModal } from '../components/queue/QueueSections.jsx';
import React from "react";

import Button from '../../../components/common/Button.jsx';

import { ownsClaim } from "../models/warehouseModel.js";
import { getQueueLinkTarget } from '../models/queueModel.js';
import { Page, Pager, ResourceState } from "../components/WarehouseUi.jsx";
import { TABLE_COLUMN_LABELS } from '../../../constants/tableColumns.js';

export { getQueueLinkTarget };

export default function ConsignmentQueuePage() {
  const model = useConsignmentQueue();
  const detailIsMine = model.detailTarget ? ownsClaim(model.detailTarget, model.scope.userId) : false;
  const detailIsClaimedByOther = Boolean(model.detailTarget?.claimedBy && !detailIsMine);
  const detailLinkTarget = model.detailTarget ? getQueueLinkTarget(model.detailTarget, model.typeParam) : null;

  return (
    <Page
      title="Hàng đợi công việc"
      subtitle="Việc đã nhận quá 48 giờ chưa xử lý sẽ tự nhả về hàng đợi và báo Admin"
      actions={
        <Button variant="outline" onClick={() => { model.setFeedback(null); model.resource.refresh(); }}>
          Tải lại
        </Button>
      }
    >
      {/* 1. THANH TABS NHÓM CÔNG VIỆC (U4) */}
      <QueueTabs
        activeGroup={model.activeGroup}
        typeParam={model.typeParam}
        groupCounts={model.groupCounts}
        subTypeCounts={model.subTypeCounts}
        changeGroup={model.changeGroup}
        changeFilter={model.changeFilter}
      />

      {/* 2. THANH BỘ LỌC (HQ-01) */}
      <QueueFilters {...model.sections.QueueFilters} />

      {/* Thông báo kết quả thao tác (Alert / Feedback) */}
      {model.feedback && (
        <div
          role="alert"
          className={`rounded-xl p-4 text-xs font-semibold flex items-center justify-between shadow-sm transition-all ${model.feedback.type === 'success'
            ? 'bg-[#E8F5E9] text-[#006B2C] border border-[#A5D6A7]'
            : 'bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2]'
            }`}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm">
              {model.feedback.type === 'success' ? '✓' : '⚠'}
            </span>
            <p>{model.feedback.message}</p>
          </div>
          <button
            type="button"
            className="text-xs font-bold underline ml-4 cursor-pointer hover:opacity-80"
            onClick={() => model.setFeedback(null)}
          >
            Đóng
          </button>
        </div>
      )}

      <ResourceState
        resource={{ ...model.resource, error: model.resource.actionError ? null : model.resource.error }}
        empty={!model.filteredItems.length}
      />
      {model.focusedQueueId && model.resource.data != null && !model.resource.loading && !model.resource.error &&
        !model.filteredItems.some((item) => item.queueId === model.focusedQueueId) && (
          <p
            role="status"
            className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-4 py-3 text-xs font-medium text-[#B54708]"
          >
            Công việc không còn trong hàng đợi hiện tại
          </p>
        )}

      {/* 3. BẢNG HÀNG ĐỢI CÔNG VIỆC CHUẨN WIREFRAME (HQ-01) */}
      {!!model.filteredItems.length && (
        <div className="rounded-2xl border border-neutral bg-surface overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                {model.typeParam === 'RETURN_SHIP_BACK' ? (
                  <tr className="bg-background border-b border-neutral text-xs font-semibold text-textSecondary">
                    <th className="py-2.5 px-3 xl:px-4">Mã đơn / SKU / Tên món</th>
                    <th className="py-2.5 px-2.5 xl:px-3">Người nhận / Tỉnh thành</th>
                    <th className="hidden xl:table-cell py-2.5 px-3 whitespace-nowrap">Phí đã thu / Trả lúc</th>
                    <th className="py-2.5 px-2.5 xl:px-3 whitespace-nowrap">Hạn gửi</th>
                    <th className="py-2.5 px-2.5 xl:px-3">Người nhận việc</th>
                    <th className="py-2.5 px-2 xl:px-3 text-center whitespace-nowrap">Chi tiết</th>
                    <th className="py-2.5 px-3 xl:px-4 text-left whitespace-nowrap">{TABLE_COLUMN_LABELS.ACTIONS}</th>
                  </tr>
                ) : (
                  <tr className="bg-background border-b border-neutral text-xs font-semibold text-textSecondary">
                    <th className="py-2.5 px-3 xl:px-4">Loại việc</th>
                    <th className="py-2.5 px-2.5 xl:px-3">{TABLE_COLUMN_LABELS.TARGET}</th>
                    <th className="py-2.5 px-2.5 xl:px-3 whitespace-nowrap">{TABLE_COLUMN_LABELS.WAITED}</th>
                    <th className="py-2.5 px-2.5 xl:px-3">Người nhận</th>
                    <th className="py-2.5 px-2 xl:px-3 text-center whitespace-nowrap">Chi tiết</th>
                    <th className="py-2.5 px-3 xl:px-4 text-left whitespace-nowrap">{TABLE_COLUMN_LABELS.ACTIONS}</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-neutral">
                {model.filteredItems.map((item) => {
                  const isMine = ownsClaim(item, model.scope.userId);
                  const isClaimedByOther = item.claimedBy && !isMine;
                  const linkTarget = getQueueLinkTarget(item, model.typeParam);
                  const RowComp = model.typeParam === 'RETURN_SHIP_BACK' ? ReturnShipBackQueueRow : QueueTaskRow;

                  return (
                    <RowComp
                      key={item.queueId}
                      item={item}
                      isFocused={item.queueId === model.focusedQueueId}
                      isMine={isMine}
                      isClaimedByOther={isClaimedByOther}
                      resource={model.resource}
                      busyQueueId={model.busyQueueId}
                      handleClaim={model.handleClaim}
                      onClaimAndOpen={model.handleClaimAndOpen}
                      setClaimTarget={model.setClaimTarget}
                      linkTarget={linkTarget}
                      setFeedback={model.setFeedback}
                      setReleaseTarget={model.setReleaseTarget}
                      onCheckWithdrawal={model.setWithdrawalCheckTarget}
                      onViewDetail={model.setDetailTarget}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Phân trang */}
      {!!model.resource.data && model.resource.data.totalPages > 1 && (
        <Pager
          page={model.page}
          totalPages={model.resource.data.totalPages}
          onChange={(value) => model.changeFilter('page', String(value))}
        />
      )}

      {/* 4. MODAL NHẬN VIỆC (HQ-02-NhanViec.dc.html) & MODAL NHẢ VIỆC (HQ-02-NhaViec.dc.html) */}
      <QueueClaimDialog {...model.sections.QueueClaimDialog} />
      <QueueReleaseDialog {...model.sections.QueueReleaseDialog} />
      <QueueTaskDetailModal
        target={model.detailTarget}
        busy={model.resource?.busy}
        isMine={detailIsMine}
        isClaimedByOther={detailIsClaimedByOther}
        linkTarget={detailLinkTarget}
        onClaimAndOpen={model.handleClaimAndOpen}
        onRelease={(item) => {
          model.setDetailTarget(null);
          model.setReleaseTarget(item);
        }}
        onApproveWithdrawal={model.handleApproveWithdrawal}
        onRejectWithdrawal={model.handleRejectWithdrawal}
        onClose={() => model.setDetailTarget(null)}
      />
      <WithdrawalCheckModal
        target={model.withdrawalCheckTarget}
        busy={model.resource?.busy}
        onApprove={model.handleApproveWithdrawal}
        onReject={model.handleRejectWithdrawal}
        onClose={() => model.setWithdrawalCheckTarget(null)}
      />
    </Page>
  );
}
