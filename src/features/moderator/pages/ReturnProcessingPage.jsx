import { useReturnProcessing } from '../hooks/useReturnProcessing.jsx';
import { useModerationShortcuts } from '../hooks/useModerationShortcuts.js';
import { WarehouseHistoryTabs } from '../components/WarehouseHistoryTabs.jsx';
import { mapReturnHistoryRow } from '../models/historyTableModel.js';
import { getReturnPrimaryLabel } from '../services/returnApi.js';
import {
  ReturnCompareDialog,
  ReturnOutcomeDialog,
  ReturnRejectDialog,
  ReturnMarkLostDialog,
  ReturnInspectionVerdict,
  ReturnInspectionProduct,
  ReturnReviewDecision,
  ReturnRequestDetails,
  ReturnQueueTable,
  ReturnQueueTabs,
  ReturnQuickDetailModal,
  DegradedCaseViewTH07,
} from "../components/returns/ReturnSections.jsx";
import { ReturnGhnSimulatorPanels } from "../components/returns/ReturnGhnSimulatorPanels.jsx";
import React from "react";
import { Button, ConfirmDialog, Tooltip } from '../../../components/common/index.js';
import ModeratorLayout from '../../../layouts/ModeratorLayout.jsx';

/**
 * Trang Xử Lý Yêu Cầu Trả Hàng & Kiểm Tra Hàng Về Điểm Ký Gửi
 * Chuẩn hóa 100% theo các wireframe:
 * - TH-01: Hàng đợi yêu cầu trả hàng
 * - TH-02: Chi tiết yêu cầu trả & duyệt form
 * - TH-03: Kiểm tra hàng trả về điểm ký gửi (checklist đối chiếu SKU & ảnh nhập điểm ký gửi)
 * - TH-04: Xử lý món hàng (Đăng bán lại / Trả người ký gửi / Hàng xuống cấp)
 * - TH-08: Hàng thất lạc & hoàn tiền ví người mua
 * - F-134, F-135: Quy trình hội chẩn 2 Moderator khi nghi hàng giả
 * - Chuẩn hóa theo Design tokens.pdf: #006B2C (primary), #FEA619 (secondary), #DDE5D9 (neutral), #1F2A37 (text), #5B6776 (textSecondary)
 */
export default function ReturnProcessingPage() {
  const model = useReturnProcessing();
  const [confirmApproveOpen, setConfirmApproveOpen] = React.useState(false);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = React.useState(false);
  const [confirmVerdictOpen, setConfirmVerdictOpen] = React.useState(false);
  const returnHistoryRows = React.useMemo(
    () =>
      model.historyRequests.map((r) =>
        mapReturnHistoryRow(r, { onViewDetail: model.setQuickDetailItem }),
      ),
    [model.historyRequests, model.setQuickDetailItem],
  );
  const canReviewShortcuts =
    model.viewMode === 'REVIEW' &&
    model.selectedItem?.status === 'PENDING_APPROVAL' &&
    !model.isClaimedByOther &&
    !model.sections.ReturnReviewDecision?.approvingReturn &&
    !model.sections.ReturnRejectDialog?.isRejectModalOpen &&
    !model.sections.ReturnCompareDialog?.isCompareModalOpen;

  const renderReturnClaimBanner = () => {
    if (!model.isSelectedOpen) return null;
    if (!model.selectedItem?.claimedBy && !model.selectedItem?.queueItemId) return null;
    const canRelease = Boolean(model.isReturnOwnedByMe && model.selectedItem?.queueItemId);
    return (
      <div
        role={model.isClaimedByOther ? 'note' : 'status'}
        data-testid="return-claim-banner"
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
          model.isClaimedByOther
            ? 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]'
            : model.isReturnOwnedByMe
              ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]'
              : 'border-neutral bg-surface text-textSecondary'
        }`}
      >
        <span className="font-medium">
          {model.isClaimedByOther
            ? 'Moderator khác đang phụ trách yêu cầu trả hàng này. Bạn chỉ có thể xem.'
            : model.isReturnOwnedByMe
              ? (canRelease
                ? 'Bạn đang phụ trách yêu cầu trả hàng này. Nếu bận có thể nhả việc (hệ thống tự nhả sau 48 giờ).'
                : 'Bạn đang phụ trách yêu cầu trả hàng này.')
              : 'Chưa có ai nhận xử lý yêu cầu trả hàng này.'}
        </span>
        <div className="flex items-center gap-2">
          {!model.selectedItem?.claimedBy && model.selectedItem?.queueItemId && (
            <Button
              type="button"
              size="sm"
              loading={model.claimingReturn}
              onClick={model.handleClaimReturn}
            >
              Nhận việc
            </Button>
          )}
          {canRelease && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={model.releasingReturn}
              onClick={() => setConfirmReleaseOpen(true)}
            >
              Nhả việc
            </Button>
          )}
        </div>
      </div>
    );
  };

  useModerationShortcuts({
    enabled:
      (model.viewMode === 'REVIEW' || model.viewMode === 'INSPECT') &&
      !confirmApproveOpen &&
      !confirmReleaseOpen &&
      !confirmVerdictOpen,
    onApprove: canReviewShortcuts ? () => setConfirmApproveOpen(true) : undefined,
    onReject: canReviewShortcuts ? () => model.sections.ReturnReviewDecision?.setIsRejectModalOpen?.(true) : undefined,
    onEscape:
      !model.sections.ReturnRejectDialog?.isRejectModalOpen &&
      !model.sections.ReturnCompareDialog?.isCompareModalOpen &&
      !model.sections.ReturnOutcomeDialog?.isOutcomeModalOpen
        ? model.handleBackToQueue
        : undefined,
  });

  return (
    <ModeratorLayout>
      <div className="space-y-6 min-w-0">
        {/* VIEW 1: QUEUE (TH-01) */}
        {model.viewMode === 'QUEUE' && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-neutral pb-4">
              <div>
                <div className="flex items-center space-x-2">
                  <h1 className="text-2xl font-bold font-heading text-text">
                    Yêu cầu trả hàng
                  </h1>
                </div>
                <p className="text-xs text-textSecondary mt-1">
                  Sắp theo hạn xử lý, sắp quá hạn lên trước. Người mua đang chờ tiền — để lâu là một khiếu nại.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-xs text-textSecondary font-medium">
                  Hạn duyệt: 1 ngày làm việc kể từ khi nhận yêu cầu
                </div>
                <Button
                  variant="outline"
                  loading={model.loading}
                  onClick={() => model.fetchReturns?.({ force: true })}
                  className="whitespace-nowrap"
                >
                  Tải lại
                </Button>
              </div>
            </div>

            {/* Work / History Tabs + Search Filter */}
            <WarehouseHistoryTabs
              tabListLabel="Công việc và lịch sử trả hàng"
              historyCount={model.historyRequests.length}
              tabBarExtra={
                <div className="relative flex-1 max-w-md min-w-0 w-full sm:min-w-[240px]">
                  <input
                    id="return-queue-search"
                    name="returnQueueSearch"
                    type="search"
                    aria-label="Tìm theo mã đơn, Mã hàng hóa hoặc người mua"
                    value={model.searchQuery}
                    onChange={(e) => model.setSearchQuery(e.target.value)}
                    placeholder="Tìm theo mã đơn (OD-...), Mã hàng hóa hoặc người mua..."
                    className="w-full text-xs py-2 px-3 rounded-xl border border-neutral bg-surface text-text placeholder:text-textSecondary focus:outline-none focus:border-primary"
                  />
                  {model.searchQuery && (
                    <Tooltip content="Xóa từ khóa tìm kiếm" className="absolute right-2 top-1/2 -translate-y-1/2">
                      <button
                        type="button"
                        aria-label="Xóa từ khóa tìm kiếm"
                        onClick={() => model.setSearchQuery('')}
                        className="text-textSecondary hover:text-text text-xs p-0.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        ✕
                      </button>
                    </Tooltip>
                  )}
                </div>
              }
              historySource={{
                rows: returnHistoryRows,
                loading: model.loading,
                error: model.error,
                onRefresh: () => model.fetchReturns?.({ force: true }),
                emptyText: 'Chưa có yêu cầu trả hàng nào đã xử lý.',
                sectionLabel: 'Lịch sử xử lý yêu cầu trả hàng',
                pageSize: 20,
              }}
            >
              {!model.loading && model.error && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 flex items-center justify-between gap-3">
                  <span>{model.error}</span>
                  <Button variant="outline" size="sm" onClick={() => model.fetchReturns?.({ force: true })}>
                    Thử lại
                  </Button>
                </div>
              )}

              {/* Tabs */}
              <ReturnQueueTabs {...model.sections.ReturnQueueTabs} />

              {/* Bảng TH-01 */}
              <ReturnQueueTable {...model.sections.ReturnQueueTable} />
            </WarehouseHistoryTabs>
          </div>
        )}

        {/* VIEW 2: CHI TIẾT DUYỆT FORM (TH-02) */}
        {model.viewMode === 'REVIEW' && model.selectedItem && (
          <div className="space-y-4 min-w-0">
            {/* Header TH-02 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral pb-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                <Tooltip content="Quay lại hàng đợi" shortcut="Esc">
                  <button
                    type="button"
                    aria-label="Quay lại hàng đợi"
                    title="Quay lại hàng đợi"
                    onClick={model.handleBackToQueue}
                    className="inline-flex items-center px-3 py-1.5 rounded-xl border border-neutral text-xs font-semibold text-text hover:bg-background transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Quay lại hàng đợi
                  </button>
                </Tooltip>
                <div className="min-w-0 break-words">
                  <span className="text-xs text-textSecondary">Yêu cầu trả hàng · </span>
                  <span className="text-sm font-bold text-text break-all">{getReturnPrimaryLabel(model.selectedItem)}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                {model.selectedItem.isOverdue && model.selectedItem.status === 'PENDING_APPROVAL' && (
                  <span className="text-[10px] font-bold px-2.5 py-1 bg-secondary text-text rounded-full shadow-sm">
                    QUÁ HẠN DUYỆT
                  </span>
                )}
                <span className="text-xs font-semibold px-2.5 py-1 rounded-2xl sm:rounded-full bg-success-light text-primary max-w-full break-words leading-snug">
                  {model.selectedItem.carrierStatus || 'Chờ xử lý'}
                </span>
              </div>
            </div>

            {renderReturnClaimBanner()}

            {/* GIẢ LẬP GHN KHI DEMO: hàng trả về kho / gửi lại hàng trả không hợp lệ */}
            <ReturnGhnSimulatorPanels item={model.selectedItem} onSimulated={model.reloadSelectedReturn} />

            {/* Bố cục 2 cột TH-02 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
              {/* Cột trái (7 cols): Người mua nói gì & Ảnh */}
              <ReturnRequestDetails selectedItem={model.selectedItem} setIsCompareModalOpen={model.setIsCompareModalOpen} />

              {/* Cột phải (5 cols): Đơn và món liên quan + Hành động */}
              <ReturnReviewDecision
                {...model.sections.ReturnReviewDecision}
                onRequestApprove={() => setConfirmApproveOpen(true)}
              />
            </div>
          </div>
        )}

        {/* VIEW 3: KIỂM TRA HÀNG VỀ ĐIỂM KÝ GỬI (TH-03) */}
        {model.viewMode === 'INSPECT' && model.selectedItem && (
          <div className="space-y-4 min-w-0">
            {/* Header TH-03 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral pb-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                <Tooltip content="Quay lại hàng đợi" shortcut="Esc">
                  <button
                    type="button"
                    aria-label="Quay lại hàng đợi"
                    title="Quay lại hàng đợi"
                    onClick={model.handleBackToQueue}
                    className="inline-flex items-center px-3 py-1.5 rounded-xl border border-neutral text-xs font-semibold text-text hover:bg-background transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Quay lại hàng đợi
                  </button>
                </Tooltip>
                <div className="min-w-0 break-words">
                  <span className="text-xs text-textSecondary">Yêu cầu trả hàng · </span>
                  <span className="text-sm font-bold text-text break-words">
                    {getReturnPrimaryLabel(model.selectedItem)} · kiểm tra hàng về điểm ký gửi
                  </span>
                </div>
              </div>
              <span className="text-xs font-bold px-3 py-1 border border-neutral rounded-full bg-surface text-text shadow-sm self-start sm:self-auto">
                HÀNG VỀ {model.selectedItem.stockInDate || 'Hôm nay'}
              </span>
            </div>

            {renderReturnClaimBanner()}

            {/* GIẢ LẬP GHN KHI DEMO: hàng trả đang trên đường về điểm ký gửi */}
            <ReturnGhnSimulatorPanels item={model.selectedItem} onSimulated={model.reloadSelectedReturn} />

            {/* Bố cục 2 cột TH-03 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
              {/* Cột trái (6 cols): Đối chiếu hàng về */}
              <ReturnInspectionProduct {...model.sections.ReturnInspectionProduct} />

              {/* Cột phải (6 cols): Kết luận & Hoàn tiền */}
              <ReturnInspectionVerdict
                {...model.sections.ReturnInspectionVerdict}
                onConfirmVerdictOpenChange={setConfirmVerdictOpen}
              />
            </div>
          </div>
        )}

        {/* VIEW 4: KẾT LUẬN HÀNG XUỐNG CẤP (TH-07) */}
        {model.viewMode === 'DEGRADED_CASE' && model.selectedItem && (
          <DegradedCaseViewTH07 {...model.sections.DegradedCaseViewTH07} />
        )}

        {/* MODAL: Từ chối yêu cầu trả (TH-02) */}
        <ReturnRejectDialog {...model.sections.ReturnRejectDialog} />

        {/* MODAL: Xác nhận bưu kiện thất lạc (TH-08) */}
        <ReturnMarkLostDialog {...model.sections.ReturnMarkLostDialog} />

        {/* MODAL: Xử lý món hàng TH-04 sau khi hoàn tiền */}
        <ReturnOutcomeDialog {...model.sections.ReturnOutcomeDialog} />

        {/* MODAL: So sánh ảnh cạnh nhau */}
        <ReturnCompareDialog {...model.sections.ReturnCompareDialog} />

        {/* MODAL: Xem chi tiết nhanh yêu cầu trả hàng */}
        <ReturnQuickDetailModal
          item={model.quickDetailItem}
          onClose={() => model.setQuickDetailItem(null)}
          onOpenFullReview={model.handleOpenReview}
        />

        <ConfirmDialog
          isOpen={confirmApproveOpen}
          onClose={() => {
            if (!model.sections.ReturnReviewDecision?.approvingReturn) {
              setConfirmApproveOpen(false);
            }
          }}
          onConfirm={async () => {
            await model.sections.ReturnReviewDecision?.handleApproveAndCreateWaybill?.();
            setConfirmApproveOpen(false);
          }}
          variant="primary"
          title="Xác nhận duyệt & tạo vận đơn GHN?"
          description="Hệ thống sẽ chấp thuận yêu cầu trả hàng và tạo vận đơn hoàn hàng GHN ngay lập tức."
          confirmLabel="Duyệt & tạo vận đơn"
          loading={Boolean(model.sections.ReturnReviewDecision?.approvingReturn)}
        />

        <ConfirmDialog
          isOpen={confirmReleaseOpen}
          onClose={() => {
            if (!model.releasingReturn) {
              setConfirmReleaseOpen(false);
            }
          }}
          onConfirm={async () => {
            await model.handleReleaseReturn?.();
            setConfirmReleaseOpen(false);
          }}
          variant="danger"
          title="Xác nhận nhả yêu cầu trả hàng?"
          description="Yêu cầu trả hàng sẽ được trả về hàng chờ chung cho nhân viên khác nhận."
          confirmLabel="Nhả việc"
          loading={Boolean(model.releasingReturn)}
        />
      </div>
    </ModeratorLayout>
  );
}
