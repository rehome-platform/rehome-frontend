import { CounterHandoverTasks } from '../components/counter/CounterHandoverTask.jsx';
import { useCounter } from '../hooks/useCounter.jsx';
import {
  CounterHandoverDialog,
  CounterWorkflowGuide,
  CounterMemberResults,
  CounterConsignmentTasks,
  CounterMemberSummary,
  CounterIdentityPanel,
  CounterLookupForm,
} from '../components/counter/CounterSections.jsx';
import React, { useState, useMemo } from "react";
import { Link } from 'react-router-dom';
import Button from '../../../components/common/Button.jsx';
import QRScannerModal from '../../../components/QRScannerModal.jsx';

import { Page, ResourceState } from "../components/WarehouseUi.jsx";

const COUNTER_TASK_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'INSPECTING', label: 'Đang kiểm định' },
  { key: 'PENDING', label: 'Chờ duyệt' },
  { key: 'ON_SALE', label: 'Đang bán' },
  { key: 'SOLD', label: 'Đã bán' },
  { key: 'HANDOVER', label: 'Bàn giao / Nhận lại' },
  { key: 'OTHER', label: 'Trạng thái khác' },
];

function matchesCounterFormFilter(task, filterKey) {
  if (filterKey === 'ALL') return true;
  const status = String(task?.status || '').toUpperCase();
  const resumeStep = String(task?.resumeStep || '').toUpperCase();
  if (filterKey === 'INSPECTING') {
    return (
      ['INSPECTING', 'WAITING_CONFIRMATION', 'WAITING_STOCK_IN'].includes(status) ||
      ['START_INSPECTION', 'INSPECTION', 'AWAIT_MEMBER_CONFIRM', 'STOCK_IN'].includes(resumeStep)
    );
  }
  if (filterKey === 'PENDING') {
    return ['PENDING', 'APPROVED'].includes(status) || resumeStep === 'REVIEW_FORM';
  }
  if (filterKey === 'ON_SALE') {
    return status === 'ON_SALE';
  }
  if (filterKey === 'SOLD') {
    return status === 'SOLD';
  }
  if (filterKey === 'HANDOVER') {
    return false;
  }
  if (filterKey === 'OTHER') {
    const known =
      matchesCounterFormFilter(task, 'INSPECTING') ||
      matchesCounterFormFilter(task, 'PENDING') ||
      matchesCounterFormFilter(task, 'ON_SALE') ||
      matchesCounterFormFilter(task, 'SOLD');
    return !known;
  }
  return true;
}

export default function CounterPage() {
  const model = useCounter();
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filteredGroups = useMemo(() => {
    const groups = model.taskGroups;
    // W50a: Khi lọc "Bàn giao / Nhận lại" thì ẩn hoàn toàn mục 1 (tiếp nhận & kiểm định).
    const forms =
      statusFilter === 'HANDOVER'
        ? []
        : (groups.pendingForms || []).filter((t) => matchesCounterFormFilter(t, statusFilter));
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
  }, [model.taskGroups, statusFilter]);

  // W50d: Đánh số mục liên tục (1, 2, 3...) theo đúng danh sách mục đang hiển thị.
  const visibleSections = useMemo(() => {
    const sections = [];
    if (filteredGroups.pendingForms.length > 0) {
      sections.push({ key: 'FORMS', kind: 'FORMS' });
    }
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
            <Button variant="outline" onClick={model.reset}>
              Tra cứu khách khác
            </Button>
          </>
        ) : null
      }
    >
      <ResourceState resource={model.results} empty={false} />
      {model.needsMemberLookup && (
        <p role="status" className="rounded-xl border border-neutral bg-background p-3 text-sm text-textSecondary">
          Yêu cầu chưa có mã Member. Nhập mã Member hoặc số điện thoại của khách để tra cứu và đối chiếu danh tính.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr] items-start">
        {/* ===================== CỘT TRÁI ===================== */}
        <div className="space-y-6">
          {/* Form tra cứu chính (QT-01) */}
          <CounterLookupForm {...model.sections.CounterLookupForm} />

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

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-[#191C19]">Việc cần xử lý tại quầy hôm nay</h3>
                  <span className="text-xs font-semibold text-[#5B6776] whitespace-nowrap">
                    {(model.taskGroups.actionableCount ?? model.taskGroups.totalCount)
                      ? `${model.taskGroups.actionableCount ?? model.taskGroups.totalCount} việc đang chờ`
                      : 'Không có việc chờ'}
                  </span>
                </div>

                {model.taskGroups.totalCount > 0 && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc việc tại quầy theo trạng thái">
                    {COUNTER_TASK_FILTERS.map((f) => {
                      const active = statusFilter === f.key;
                      return (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setStatusFilter(f.key)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${active
                            ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-sm'
                            : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4] hover:text-text'
                            }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <ResourceState resource={model.tasks} empty={model.taskGroups.totalCount === 0}>
                  <div className="space-y-4">
                    {model.taskGroups.totalCount > 0 && filteredGroups.filteredCount === 0 && (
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

                <div className="rounded-2xl border border-[#8a8a8a] bg-white p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#191C19]">Danh sách hàng cuối kỳ điểm ký gửi</p>
                    <p className="text-[11px] text-[#5B6776] mt-0.5">
                      Xem toàn bộ danh sách đồ quá hạn hoặc chuyển giao cho tổ chức từ thiện
                    </p>
                  </div>
                  <Link to="/moderator/end-of-term">
                    <Button variant="outline" className="text-xs">
                      Mở trang Hàng cuối kỳ
                    </Button>
                  </Link>
                </div>

                <div className="rounded-2xl border border-[#8a8a8a] bg-white p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#191C19]">Ghi nhận quyên góp tại quầy</p>
                    <p className="text-[11px] text-[#5B6776] mt-0.5">
                      Tiếp nhận đồ quyên góp của {model.selected.fullName || model.selected.name || 'Member'} cho chiến dịch đang mở tại điểm ký gửi
                    </p>
                  </div>
                  <Link
                    to={`/moderator/donations?donorName=${encodeURIComponent(model.selected.fullName || model.selected.name || '')}`}
                  >
                    <Button variant="outline" className="text-xs">
                      Ghi nhận quyên góp
                    </Button>
                  </Link>
                </div>

                <div className="rounded-xl border border-dashed border-[#9a9a9a] p-3.5 text-xs text-[#5B6776] leading-relaxed">
                  Khách có thể làm nhiều việc trong một lượt đến. Xong việc nào thì việc đó biến khỏi danh sách, không phải tra cứu lại từ đầu.
                </div>
              </div>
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
    </Page>
  );
}
