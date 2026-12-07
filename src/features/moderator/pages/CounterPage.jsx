import { CounterHandoverTasks } from '../components/counter/CounterHandoverTask.jsx';
import { useCounter } from '../hooks/useCounter.jsx';
import {
  CounterHandoverDialog,
  CounterWorkflowGuide,
  CounterMemberResults,
  CounterConsignmentTasks,
  CounterOtherItemsSection,
  CounterStepBar,
  CounterCollapsedLookup,
  CounterMemberSummary,
  CounterIdentityPanel,
  CounterLookupForm,
  counterFormWorkflowPriority,
} from '../components/counter/CounterSections.jsx';
import React, { useState, useMemo, useEffect } from "react";
import { Button, ConfirmDialog } from '../../../components/common/index.js';
import QRScannerModal from '../../../components/QRScannerModal.jsx';

import { Page, ResourceState } from "../components/WarehouseUi.jsx";
import { isCounterFormActionable } from "../models/warehouseModel.js";

const ACTIONABLE_COUNTER_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'HANDOVER', label: 'Bàn giao / Nhận lại' },
  { key: 'STOCK_IN', label: 'Nhận hàng vào điểm ký gửi' },
  { key: 'INSPECTING', label: 'Kiểm định' },
  { key: 'PENDING', label: 'Chờ duyệt' },
];

function matchesActionableFormFilter(task, filterKey) {
  if (filterKey === 'ALL') return true;
  if (filterKey === 'HANDOVER') return false;
  const priority = counterFormWorkflowPriority(task);
  if (filterKey === 'STOCK_IN') return priority === 0;
  if (filterKey === 'INSPECTING') return priority === 1;
  if (filterKey === 'PENDING') return priority === 2;
  return true;
}

export default function CounterPage() {
  const model = useCounter();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [confirmSwitchOpen, setConfirmSwitchOpen] = useState(false);

  useEffect(() => {
    setStatusFilter('ALL');
  }, [model.selected?.memberId]);

  const { actionableForms, otherForms } = useMemo(() => {
    const allForms = model.taskGroups.pendingForms || [];
    const actionable = allForms
      .filter(isCounterFormActionable)
      .sort((a, b) => counterFormWorkflowPriority(a) - counterFormWorkflowPriority(b));
    const other = allForms.filter((t) => !isCounterFormActionable(t));
    return { actionableForms: actionable, otherForms: other };
  }, [model.taskGroups.pendingForms]);

  const actionableTotalCount =
    actionableForms.length +
    (model.taskGroups.pendingWithdrawals?.length || 0) +
    (model.taskGroups.pendingEndOfTerm?.length || 0) +
    (model.taskGroups.pendingInvalidReturns?.length || 0) +
    (model.taskGroups.pendingDegradedItems?.length || 0);

  const filterCounts = useMemo(() => {
    const handoverCount =
      (model.taskGroups.pendingWithdrawals?.length || 0) +
      (model.taskGroups.pendingEndOfTerm?.length || 0) +
      (model.taskGroups.pendingInvalidReturns?.length || 0) +
      (model.taskGroups.pendingDegradedItems?.length || 0);
    const stockInCount = actionableForms.filter((t) => counterFormWorkflowPriority(t) === 0).length;
    const inspectingCount = actionableForms.filter((t) => counterFormWorkflowPriority(t) === 1).length;
    const pendingCount = actionableForms.filter((t) => counterFormWorkflowPriority(t) === 2).length;
    return {
      ALL: actionableTotalCount,
      HANDOVER: handoverCount,
      STOCK_IN: stockInCount,
      INSPECTING: inspectingCount,
      PENDING: pendingCount,
    };
  }, [model.taskGroups, actionableForms, actionableTotalCount]);

  const actionableSummaryParts = useMemo(
    () =>
      ACTIONABLE_COUNTER_FILTERS.filter((f) => f.key !== 'ALL' && (filterCounts[f.key] || 0) > 0).map(
        (f) => `${f.label} (${filterCounts[f.key]})`,
      ),
    [filterCounts],
  );

  const filteredGroups = useMemo(() => {
    const groups = model.taskGroups;
    const forms =
      statusFilter === 'HANDOVER'
        ? []
        : actionableForms.filter((t) => matchesActionableFormFilter(t, statusFilter));
    const showHandovers = statusFilter === 'ALL' || statusFilter === 'HANDOVER';
    const withdrawals = showHandovers ? (groups.pendingWithdrawals || []) : [];
    const endOfTerm = showHandovers ? (groups.pendingEndOfTerm || []) : [];
    const invalidReturns = showHandovers ? (groups.pendingInvalidReturns || []) : [];
    const degradedItems = showHandovers ? (groups.pendingDegradedItems || []) : [];
    return {
      pendingForms: forms,
      pendingWithdrawals: withdrawals,
      pendingEndOfTerm: endOfTerm,
      pendingInvalidReturns: invalidReturns,
      pendingDegradedItems: degradedItems,
      filteredCount: forms.length + withdrawals.length + endOfTerm.length + invalidReturns.length + degradedItems.length,
    };
  }, [model.taskGroups, actionableForms, statusFilter]);

  // U9 + W50d: Luồng "Cần làm ngay" xếp bàn giao -> nhận hàng vào điểm ký gửi -> kiểm định -> chờ duyệt, đánh số liên tục.
  const visibleSections = useMemo(() => {
    const sections = [];
    if (filteredGroups.pendingWithdrawals.length > 0) {
      sections.push({
        key: 'ITEM_WITHDRAWAL',
        kind: 'HANDOVER',
        context: 'ITEM_WITHDRAWAL',
        items: filteredGroups.pendingWithdrawals,
      });
    }
    if (filteredGroups.pendingEndOfTerm.length > 0) {
      sections.push({
        key: 'END_OF_TERM_TAKE_BACK',
        kind: 'HANDOVER',
        context: 'END_OF_TERM_TAKE_BACK',
        items: filteredGroups.pendingEndOfTerm,
      });
    }
    if (filteredGroups.pendingInvalidReturns?.length > 0) {
      sections.push({
        key: 'INVALID_RETURN_PICKUP',
        kind: 'HANDOVER',
        context: 'INVALID_RETURN_PICKUP',
        items: filteredGroups.pendingInvalidReturns,
      });
    }
    if (filteredGroups.pendingDegradedItems?.length > 0) {
      sections.push({
        key: 'DEGRADED_ITEM_PICKUP',
        kind: 'HANDOVER',
        context: 'DEGRADED_ITEM_PICKUP',
        items: filteredGroups.pendingDegradedItems,
      });
    }
    if (filteredGroups.pendingForms.length > 0) {
      sections.push({ key: 'FORMS', kind: 'FORMS' });
    }
    return sections;
  }, [filteredGroups]);
  return (
    <Page
      title={
        !model.selected
          ? 'Tra cứu Member tại quầy'
          : !model.confirmed
            ? 'Đã tìm thấy một tài khoản'
            : 'Hồ sơ Member tại quầy'
      }
      subtitle={
        !model.selected
          ? 'Mở hồ sơ và việc cần xử lý của khách đang đứng trước mặt bạn'
          : !model.confirmed
            ? 'Đọc thông tin, hỏi khách vài câu cho chắc, rồi bấm tiếp tục.'
            : `${model.selected.fullName || model.selected.name || 'Member'} (${model.selected.memberCode}) · Đang có mặt tại quầy`
      }
      actions={
        model.selected ? (
          <>
            {model.confirmed && (
              <Button
                variant="outline"
                type="button"
                loading={model.tasks.loading}
                onClick={() => model.tasks.refresh()}
              >
                Tải lại
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                if (model.confirmed) {
                  setConfirmSwitchOpen(true);
                } else {
                  model.reset();
                }
              }}
            >
              Đổi khách
            </Button>
          </>
        ) : null
      }
    >
      <CounterStepBar selected={model.selected} confirmed={model.confirmed} />

      <ResourceState resource={model.results} empty={false} />
      {model.needsMemberLookup && (
        <p role="status" className="rounded-xl border border-neutral bg-background p-3 text-sm text-textSecondary">
          Yêu cầu chưa có mã Member. Nhập mã Member hoặc số điện thoại của khách để tra cứu và đối chiếu danh tính.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr] items-start">
        {/* ===================== CỘT TRÁI ===================== */}
        <div className="space-y-6">
          {/* Form tra cứu chính (QT-01) — thu gọn sau khi đã chọn khách (U8) */}
          {model.selected ? (
            <CounterCollapsedLookup selected={model.selected} />
          ) : (
            <CounterLookupForm {...model.sections.CounterLookupForm} />
          )}

          {/* BƯỚC 2: ĐỐI CHIẾU DANH TÍNH (QT-02) */}
          {model.selected && !model.confirmed && (
            <CounterIdentityPanel {...model.sections.CounterIdentityPanel} />
          )}

          {/* BƯỚC 3: HỒ SƠ MEMBER & VIỆC CẦN XỬ LÝ (QT-03) */}
          {model.selected && model.confirmed && (
            <div className="space-y-5">
              <CounterMemberSummary selected={model.selected} expiresAt={model.identityExpiresAt} />

              {model.handoverFeedback && (
                <div
                  role="alert"
                  className={`rounded-xl p-4 text-xs font-semibold flex items-center justify-between ${model.handoverFeedback.type === 'success'
                    ? 'bg-[#E8F5E9] text-[#006B2C] border border-[#A5D6A7]'
                    : 'bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2]'
                    }`}
                >
                  <p>{model.handoverFeedback.message}</p>
                  <button
                    type="button"
                    className="text-xs font-bold underline ml-2 cursor-pointer"
                    onClick={() => model.setHandoverFeedback(null)}
                  >
                    Đóng
                  </button>
                </div>
              )}

              {/* Banner vàng cam báo khi có việc cần xử lý tại điểm ký gửi */}
              {actionableTotalCount > 0 && (
                <div
                  role="status"
                  data-testid="counter-actionable-banner"
                  className="rounded-xl border border-[#F79009] bg-[#FFFAEB] px-4 py-3 text-xs text-[#92400E] flex items-start gap-2.5 shadow-xs"
                >
                  <span
                    aria-hidden="true"
                    className="mt-1 w-2.5 h-2.5 rounded-full bg-[#F79009] shrink-0 ring-4 ring-[#F79009]/20"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-bold text-[#92400E]">
                      Có {actionableTotalCount} việc cần xử lý tại điểm ký gửi
                    </p>
                    {actionableSummaryParts.length > 0 && (
                      <p className="text-[11px] text-[#B54708]">
                        {actionableSummaryParts.join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* PHẦN 1: CẦN LÀM NGAY (U9 & U10) */}
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-[#191C19]">Cần làm ngay</h3>
                      {actionableTotalCount > 0 && (
                        <span
                          aria-hidden="true"
                          data-testid="counter-actionable-heading-dot"
                          className="w-2 h-2 rounded-full bg-[#D92D20] shrink-0"
                        />
                      )}
                    </div>
                    <span className="text-xs font-semibold text-[#5B6776] whitespace-nowrap">
                      {actionableTotalCount
                        ? `${actionableTotalCount} việc đang chờ`
                        : 'Không có việc chờ'}
                    </span>
                  </div>
                  <p className="text-xs text-[#5B6776]">
                    Xong việc nào sẽ tự ẩn khỏi danh sách, không cần tra cứu lại.
                  </p>
                </div>

                {actionableTotalCount > 0 && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc việc cần làm ngay tại quầy">
                    {ACTIONABLE_COUNTER_FILTERS.map((f) => {
                      const active = statusFilter === f.key;
                      const count = filterCounts[f.key] || 0;
                      return (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setStatusFilter(f.key)}
                          className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${active
                            ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-sm'
                            : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4] hover:text-text'
                            }`}
                        >
                          <span>{f.label}</span>
                          {count > 0 && (
                            <span
                              aria-hidden="true"
                              data-testid={`counter-filter-dot-${f.key}`}
                              className="w-2 h-2 rounded-full bg-[#D92D20] shrink-0"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <ResourceState
                  resource={model.tasks}
                  empty={actionableTotalCount === 0}
                  emptyText="Không có việc cần xử lý ngay tại quầy."
                >
                  <div className="space-y-4">
                    {actionableTotalCount > 0 && filteredGroups.filteredCount === 0 && (
                      <p className="rounded-xl border border-neutral bg-white p-4 text-xs text-textSecondary text-center">
                        Không có công việc nào khớp bộ lọc trạng thái đã chọn.
                      </p>
                    )}

                    {visibleSections.map((section, idx) => {
                      const sectionNumber = idx + 1;
                      if (section.kind === 'FORMS') {
                        return (
                          <CounterConsignmentTasks
                            key={section.key}
                            taskGroups={filteredGroups}
                            sectionNumber={sectionNumber}
                            selectedMember={model.selected}
                          />
                        );
                      }
                      return (
                        <CounterHandoverTasks
                          key={section.key}
                          items={section.items}
                          context={section.context}
                          sectionNumber={sectionNumber}
                          setConfirmHandover={model.setConfirmHandover}
                          activeRefId={model.activeRefId}
                        />
                      );
                    })}
                  </div>
                </ResourceState>
              </div>

              {/* PHẦN 2: MÓN KHÁC CỦA KHÁCH — thu gọn sẵn, mỗi món 1 dòng, filter riêng (U9) */}
              {otherForms.length > 0 && (
                <CounterOtherItemsSection
                  key={model.selected.memberId || model.selected.memberCode}
                  items={otherForms}
                  selectedMember={model.selected}
                />
              )}
            </div>
          )}
        </div>

        {/* ===================== CỘT PHẢI ===================== */}
        <div className="space-y-6">
          {/* Card: Khi tra ra nhiều kết quả (luôn hiển thị nếu có kết quả để có thể chọn đổi người) */}
          <CounterMemberResults {...model.sections.CounterMemberResults} />

          {/* Card: Đã phục vụ gần đây */}
          <CounterWorkflowGuide recentServed={model.recentServed} reopen={model.reopen} loading={model.results.loading} />
        </div>
      </div>

      <QRScannerModal
        isOpen={model.scanner}
        onClose={() => model.setScanner(false)}
        title="Quét QR Member"
        placeholder="Mã Member hoặc nội dung QR Member"
        onScanSuccess={(value) => {
          model.executeLookup('qrPayload', value);
          model.setScanner(false);
        }}
      />

      {/* Modal xác nhận bàn giao tại quầy */}
      {model.confirmHandover && (
        <CounterHandoverDialog {...model.sections.CounterHandoverDialog} />
      )}

      <ConfirmDialog
        isOpen={confirmSwitchOpen}
        onClose={() => setConfirmSwitchOpen(false)}
        onConfirm={() => {
          try {
            model.reset();
          } finally {
            setConfirmSwitchOpen(false);
          }
        }}
        variant="warning"
        title="Xác nhận đổi khách hàng?"
        description="Phiên đối chiếu danh tính hiện tại sẽ kết thúc."
        confirmLabel="Đổi khách"
      />
    </Page>
  );
}
