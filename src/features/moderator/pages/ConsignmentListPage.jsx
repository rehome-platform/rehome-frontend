import { WarehouseHistoryTabs } from '../components/WarehouseHistoryTabs.jsx';
import { TABLE_COLUMN_LABELS } from '../../../constants/tableColumns.js';
import React, { useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Page,
  ResourceState,
  Pager,
  money,
  formatDateTimeNoSeconds,
} from '../components/WarehouseUi.jsx';
import { STATUS_TONES } from '../config/statusTheme.js';
import Button, { getButtonClasses } from '../../../components/common/Button.jsx';
import Modal from '../../../components/common/Modal.jsx';
import TableActionButton from '../../../components/common/TableActionButton.jsx';
import ImageLightbox from '../../../components/common/ImageLightbox.jsx';
import { usePhase2, useResource } from '../hooks/warehouseHooks.jsx';
import { consignmentService } from '../services/warehouseApi.js';
import { isCompletedInspectionItem } from '../services/consignmentApi.js';
import { listItems, formatConditionLabel } from '../models/warehouseModel.js';
import { sortQueueItemsNewestFirst } from '../models/queueModel.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS = [
  { key: 'PENDING', label: 'Chờ duyệt', countKey: 'pending' },
  { key: 'APPROVED', label: 'Đã duyệt, chờ mang đến', countKey: 'approved' },
  { key: 'INSPECTING', label: 'Đang kiểm định', countKey: 'inspecting' },
  { key: 'STOCKED', label: 'Nhập điểm ký gửi hôm nay', countKey: 'stocked' },
  { key: 'REJECTED', label: 'Đã từ chối', countKey: 'rejected' },
];

// Nhãn nút theo resumeStep của backend (ModeratorResumeStep) và tên cũ còn dùng trong fixture
const RESUME_LABELS = {
  REVIEW_FORM: 'Mở duyệt',
  START_INSPECTION: 'Bắt đầu kiểm định',
  INSPECTION: 'Tiếp tục kiểm định',
  AWAIT_MEMBER_CONFIRM: 'Chờ xác nhận',
  WAITING_CONFIRMATION: 'Chờ xác nhận',
  STOCK_IN: 'Tiếp tục nhập điểm ký gửi',
  COMPLETED: 'Xem kết quả',
  PRINT: 'In tem',
};

function resolveDisplayFormNo(item) {
  const candidates = [item?.formNo, item?.formCode, item?.formId, item?.id];
  for (const candidate of candidates) {
    const trimmed = String(candidate || '').trim();
    if (trimmed && !UUID_RE.test(trimmed)) return trimmed;
  }
  return '';
}

function resolveStepMeta(item) {
  const step = String(item?.resumeStep || '').trim().toUpperCase();
  const status = String(item?.status || '').trim().toUpperCase();

  if (step === 'STOCK_IN' || (!step && item?.receiptConfirmed && !item?.productSku)) {
    return {
      stepLabel: 'Chờ nhập điểm ký gửi',
      bannerStatusLabel: 'Chờ nhập điểm ký gửi',
      bannerAction: 'Tiếp tục nhập điểm ký gửi',
      tone: 'warning',
      tabKey: 'INSPECTING',
    };
  }
  if (step === 'AWAIT_MEMBER_CONFIRM' || step === 'WAITING_CONFIRMATION' || status === 'WAITING_CONFIRMATION') {
    return {
      stepLabel: 'Chờ khách xác nhận',
      bannerStatusLabel: 'Chờ khách xác nhận',
      bannerAction: 'Xem biên nhận',
      tone: 'warning',
      tabKey: 'INSPECTING',
    };
  }
  if (step === 'PRINT') {
    return {
      stepLabel: 'Chờ in tem',
      bannerStatusLabel: 'Chờ in tem',
      bannerAction: 'In tem',
      tone: 'info',
      tabKey: 'STOCKED',
    };
  }
  if (step === 'COMPLETED' || status === 'STOCKED') {
    return {
      stepLabel: 'Đã nhập điểm ký gửi',
      bannerStatusLabel: 'Đã nhập điểm ký gửi',
      bannerAction: 'Xem kết quả',
      tone: 'success',
      tabKey: 'STOCKED',
    };
  }
  if (step === 'INSPECTION' || status === 'INSPECTING') {
    return {
      stepLabel: 'Đang kiểm định',
      bannerStatusLabel: 'Đang kiểm định',
      bannerAction: 'Tiếp tục kiểm định',
      tone: 'info',
      tabKey: 'INSPECTING',
    };
  }
  if (step === 'START_INSPECTION' || status === 'APPROVED') {
    return {
      stepLabel: 'Chờ mang đến',
      bannerStatusLabel: 'Đã duyệt',
      bannerAction: 'Bắt đầu kiểm định',
      tone: 'success',
      tabKey: 'APPROVED',
    };
  }
  if (step === 'REVIEW_FORM' || status === 'PENDING') {
    return {
      stepLabel: 'Chờ duyệt',
      bannerStatusLabel: 'Chờ duyệt',
      bannerAction: 'Mở duyệt',
      tone: 'warning',
      tabKey: 'PENDING',
    };
  }
  if (status === 'REJECTED') {
    return {
      stepLabel: 'Đã từ chối',
      bannerStatusLabel: 'Đã từ chối',
      bannerAction: 'Xem chi tiết',
      tone: 'danger',
      tabKey: 'REJECTED',
    };
  }
  if (status === 'EXPIRED') {
    return {
      stepLabel: 'Đã hết hạn',
      bannerStatusLabel: 'Đã hết hạn',
      bannerAction: 'Xem chi tiết',
      tone: 'neutral',
      tabKey: null,
    };
  }
  if (status === 'CANCELLED') {
    return {
      stepLabel: 'Đã huỷ',
      bannerStatusLabel: 'Đã huỷ',
      bannerAction: 'Xem chi tiết',
      tone: 'neutral',
      tabKey: null,
    };
  }
  return {
    stepLabel: 'Chờ duyệt',
    bannerStatusLabel: status || 'Đang xử lý',
    bannerAction: 'Mở form',
    tone: 'neutral',
    tabKey: null,
  };
}

function resolveAssigneeLabel(form, currentUser, scope) {
  const explicitName =
    form?.moderator?.fullName ||
    form?.moderator?.name ||
    form?.moderatorName ||
    form?.claimedByName ||
    form?.assigneeName ||
    '';
  if (explicitName) return explicitName;
  const claimedBy = form?.claimedBy ?? form?.moderator?.id ?? null;
  if (!claimedBy) return 'Chưa có người nhận';
  const currentIds = [scope?.userId, currentUser?.id, currentUser?.accountId, currentUser?.email]
    .filter(Boolean)
    .map(String);
  if (currentIds.includes(String(claimedBy))) {
    return currentUser?.fullName || currentUser?.name || 'Bạn phụ trách';
  }
  return 'Đã có người nhận';
}

function StepBadge({ tone = 'neutral', label }) {
  const style = STATUS_TONES[tone] || STATUS_TONES.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border whitespace-nowrap ${style.badgeClass}`}
    >
      <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dotClass}`} />
      <span>{label}</span>
    </span>
  );
}

export default function ConsignmentListPage() {
  const { scope, user } = usePhase2();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentStatus = searchParams.get('status') || 'PENDING';
  const page = Math.max(0, Number(searchParams.get('page')) || 0);

  const resource = useResource(
    (options) => consignmentService.listForms({ status: currentStatus, page }, options),
    [currentStatus, page],
    {
      cacheKey: `consignments:list:${currentStatus}:${page}`,
    },
  );

  const countsResource = useResource(
    (options) => consignmentService.getTabCounts(options),
    [],
    {
      cacheKey: 'consignments:tab-counts',
    },
  );

  const rawItems = listItems(resource.data);
  const filteredItems = useMemo(() => {
    if (currentStatus === 'INSPECTING') {
      return rawItems.filter((item) => !isCompletedInspectionItem(item));
    }
    return rawItems;
  }, [rawItems, currentStatus]);
  const sortedItems = useMemo(() => sortQueueItemsNewestFirst(filteredItems), [filteredItems]);
  const totalPages = resource.data?.totalPages || 1;
  const [detailForm, setDetailForm] = useState(null);
  const [detailFetched, setDetailFetched] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [lightboxState, setLightboxState] = useState(null);

  React.useEffect(() => {
    const targetId = detailForm?.formId || detailForm?.id || detailForm?.refId;
    if (!targetId) {
      setDetailFetched(null);
      setDetailLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    setDetailLoading(true);

    consignmentService
      .read(targetId, { signal: controller.signal })
      .then((loaded) => {
        if (!active || !loaded) return;
        setDetailFetched({ formId: targetId, data: loaded });
      })
      .catch(() => { })
      .finally(() => {
        if (active) setDetailLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [detailForm]);

  const activeDetail = useMemo(() => {
    if (!detailForm) return null;
    const baseId = detailForm.formId || detailForm.id || detailForm.refId;
    const loaded =
      detailFetched && String(detailFetched.formId) === String(baseId) ? detailFetched.data : null;
    if (!loaded) return detailForm;
    return {
      ...detailForm,
      ...loaded,
      brand: loaded.brand || loaded.brandName || detailForm.brand || detailForm.brandName || '',
      brandName: loaded.brandName || loaded.brand || detailForm.brandName || detailForm.brand || '',
      category: loaded.category || loaded.categoryName || detailForm.category || detailForm.categoryName || '',
      categoryName: loaded.categoryName || loaded.category || detailForm.categoryName || detailForm.category || '',
      size: loaded.size || detailForm.size || '',
      member: loaded.member || detailForm.member || null,
      moderator: loaded.moderator || detailForm.moderator || null,
      claimedBy: loaded.claimedBy ?? detailForm.claimedBy ?? null,
      receipt: loaded.receipt || detailForm.receipt || null,
      confirmedAt: loaded.confirmedAt || loaded.receipt?.confirmedAt || detailForm.confirmedAt || null,
      photos: Array.isArray(loaded.photos) && loaded.photos.length > 0 ? loaded.photos : detailForm.photos,
    };
  }, [detailForm, detailFetched]);

  const activeTabCount = useMemo(() => {
    if (!resource.data) return null;
    if (currentStatus === 'INSPECTING' && filteredItems.length !== rawItems.length) {
      const removed = rawItems.length - filteredItems.length;
      const baseTotal = typeof resource.data?.totalElements === 'number' ? resource.data.totalElements : rawItems.length;
      return Math.max(filteredItems.length, baseTotal - removed);
    }
    if (typeof resource.data?.totalElements === 'number') return resource.data.totalElements;
    return sortedItems.length;
  }, [resource.data, currentStatus, sortedItems.length, filteredItems.length, rawItems.length]);

  const tabCounts = useMemo(() => {
    const base = countsResource.data && typeof countsResource.data === 'object' ? countsResource.data : {};
    return {
      ...base,
      ...(activeTabCount != null ? { [currentStatus]: activeTabCount } : {}),
    };
  }, [countsResource.data, currentStatus, activeTabCount]);

  const [lastConsignment, setLastConsignment] = useState(null);
  React.useEffect(() => {
    try {
      const stored = sessionStorage.getItem('rehome_last_consignment');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Date.now() - parsed.timestamp < 3600000 * 6) {
          setLastConsignment(parsed);
        }
      }
    } catch { }
  }, []);

  // Nếu sessionStorage cũ thiếu formNo hoặc resumeStep và không có trong bảng hiện tại, tải nhẹ chi tiết để đồng bộ banner
  const hydratedLastIdRef = React.useRef(null);
  const matchedLastInList = useMemo(() => {
    if (!lastConsignment?.formId) return null;
    return sortedItems.find(
      (item) => String(item.formId || item.id || '') === String(lastConsignment.formId),
    ) || null;
  }, [lastConsignment?.formId, sortedItems]);

  React.useEffect(() => {
    if (!lastConsignment?.formId || matchedLastInList) return;
    const hasFormNo = Boolean(resolveDisplayFormNo({ formNo: lastConsignment.formNo }));
    const hasResumeStep = Boolean(lastConsignment.resumeStep);
    if (hasFormNo && hasResumeStep) return;
    if (hydratedLastIdRef.current === lastConsignment.formId) return;
    hydratedLastIdRef.current = lastConsignment.formId;

    let active = true;
    consignmentService
      .read(lastConsignment.formId)
      .then((detail) => {
        if (!active || !detail) return;
        const resolvedNo = resolveDisplayFormNo(detail) || null;
        const next = {
          ...lastConsignment,
          formNo: resolvedNo || lastConsignment.formNo || null,
          name: detail.name || detail.productName || lastConsignment.name,
          status: detail.status || lastConsignment.status,
          resumeStep: detail.resumeStep || lastConsignment.resumeStep || null,
        };
        setLastConsignment(next);
        try {
          sessionStorage.setItem('rehome_last_consignment', JSON.stringify(next));
        } catch { }
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [lastConsignment, matchedLastInList]);

  const bannerItem = useMemo(() => {
    if (!lastConsignment) return null;
    if (!matchedLastInList) return lastConsignment;
    return {
      ...lastConsignment,
      formNo: resolveDisplayFormNo(matchedLastInList) || lastConsignment.formNo || null,
      name: matchedLastInList.name || matchedLastInList.productName || lastConsignment.name,
      status: matchedLastInList.status || lastConsignment.status,
      resumeStep: matchedLastInList.resumeStep || lastConsignment.resumeStep || null,
      receiptConfirmed: matchedLastInList.receiptConfirmed,
      productSku: matchedLastInList.productSku,
    };
  }, [lastConsignment, matchedLastInList]);

  const bannerFormNo = bannerItem ? resolveDisplayFormNo({ formNo: bannerItem.formNo, formId: bannerItem.formId }) : '';
  const bannerMeta = bannerItem ? resolveStepMeta(bannerItem) : null;

  const handleTabChange = (key) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('status', key);
      next.set('page', '0');
      return next;
    });
  };

  const handlePageChange = (newPage) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('page', String(newPage));
      return next;
    });
  };

  return (
    <Page
      title="Form ký gửi"
      subtitle="Kiểm định & nhập điểm ký gửi · Điểm ký gửi ReHome"
      actions={
        <div className="flex gap-2">
          <Link
            to="/moderator/queue"
            className={getButtonClasses({ variant: 'outline', className: 'whitespace-nowrap' })}
          >
            Hàng đợi công việc
          </Link>
          <Button
            variant="outline"
            onClick={() => {
              resource.clearActionError?.();
              resource.refresh();
              countsResource.refresh();
            }}
          >
            Tải lại
          </Button>
        </div>
      }
    >

      <WarehouseHistoryTabs type="INSPECTION">
        {/* THẺ GHIM FORM VỪA MỞ */}
        {bannerItem && bannerMeta && (
          <div
            data-testid="recent-consignment-banner"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-surface border border-neutral rounded-2xl text-xs shadow-sm"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-textSecondary">
                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                <span>Form vừa mở</span>
                {bannerFormNo && (
                  <>
                    <span className="text-neutral font-normal">·</span>
                    <span className="font-mono normal-case tracking-normal text-text bg-background px-2 py-0.5 rounded-md border border-neutral/60">
                      {bannerFormNo}
                    </span>
                  </>
                )}
              </span>
              <span className="text-neutral">·</span>
              <span className="font-bold text-text truncate">{bannerItem.name}</span>
              <StepBadge tone={bannerMeta.tone} label={bannerMeta.bannerStatusLabel || bannerMeta.stepLabel} />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {bannerMeta.tabKey && bannerMeta.tabKey !== currentStatus && (
                <button
                  type="button"
                  onClick={() => handleTabChange(bannerMeta.tabKey)}
                  className="px-3 py-1.5 rounded-xl border border-neutral bg-background text-xs font-semibold text-textSecondary hover:text-text hover:bg-neutral/20 transition-colors cursor-pointer"
                >
                  Mở tab {TABS.find((t) => t.key === bannerMeta.tabKey)?.label || bannerMeta.tabKey}
                </button>
              )}
              <Link
                to={`/moderator/consignments/${encodeURIComponent(bannerItem.formId)}`}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition-colors shadow-xs"
              >
                {bannerMeta.bannerAction}
              </Link>
              <button
                type="button"
                aria-label="Ẩn thông báo form vừa mở"
                onClick={() => {
                  setLastConsignment(null);
                  try { sessionStorage.removeItem('rehome_last_consignment'); } catch { }
                }}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-textSecondary hover:text-text hover:bg-background transition-colors cursor-pointer"
                title="Ẩn"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* 1. THANH SUBTABS TRẠNG THÁI (KD-01-DanhSachForm.dc.html) */}
        <div role="tablist" aria-label="Trạng thái form ký gửi" className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const isSelected = currentStatus === tab.key;
            const tabCount = tabCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleTabChange(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border whitespace-nowrap ${isSelected
                  ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-sm'
                  : 'border-neutral bg-white text-textSecondary hover:bg-[#F6F9F4]'
                  }`}
              >
                <span>{tab.label}</span>
                {typeof tabCount === 'number' && (
                  <span
                    className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-bold leading-none ${isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-[#EEF3EC] text-[#2F4F37]'
                      }`}
                  >
                    {tabCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <ResourceState resource={resource} empty={!sortedItems.length} />

        {/* 3. BẢNG DANH SÁCH FORM KÝ GỬI (KD-01) */}
        {!!sortedItems.length && (
          <div className="rounded-2xl border border-neutral bg-surface overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead>
                  <tr className="bg-background border-b border-neutral text-xs font-semibold text-textSecondary whitespace-nowrap">
                    <th className="py-2.5 px-3.5 w-16">Ảnh</th>
                    <th className="py-2.5 px-3">Sản phẩm</th>
                    <th className="py-2.5 px-3">Thương hiệu</th>
                    <th className="py-2.5 px-3">Member</th>
                    <th className="py-2.5 px-3">Giá mong muốn</th>
                    <th className="py-2.5 px-3">Bước / Người phụ trách</th>
                    <th className="py-2.5 px-3">Gửi lúc</th>
                    <th className="py-2.5 px-3 text-right">{TABLE_COLUMN_LABELS.ACTIONS}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral">
                  {sortedItems.map((form) => {
                    const formId = form.formId || form.id || form.refId;
                    const displayFormNo = resolveDisplayFormNo(form);
                    const isResubmitted = Boolean(
                      form.resubmittedFrom || form.resubmitted || Number(form.resubmitCount || 0) > 0,
                    );
                    const stepMeta = resolveStepMeta(form);
                    const assigneeDisplay = resolveAssigneeLabel(form, user, scope);
                    const formPhotos = Array.isArray(form.photos)
                      ? form.photos.map((p) => (typeof p === 'string' ? p : p?.url || p?.imageUrl)).filter(Boolean)
                      : form.coverPhoto
                        ? [form.coverPhoto]
                        : [];
                    const firstPhoto = formPhotos[0] || null;
                    const formTitle = form.name || form.productName || 'Ảnh sản phẩm ký gửi';

                    return (
                      <tr key={formId} className="hover:bg-[#F6F9F4] transition-colors">
                        <td className="py-3 px-3.5">
                          <div className="w-[52px] h-[52px] rounded-xl border border-neutral bg-[#F6F9F4] overflow-hidden flex items-center justify-center shrink-0">
                            {firstPhoto ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxState({
                                    images: formPhotos,
                                    index: 0,
                                    title: formTitle,
                                  });
                                }}
                                className="w-full h-full block cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
                                aria-label={`Phóng to ảnh ${formTitle}`}
                                title="Phóng to ảnh"
                              >
                                <img
                                  src={firstPhoto}
                                  alt={formTitle}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <span className="text-[10px] text-textSecondary">RH</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[240px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-text line-clamp-2 break-words">
                              {form.name || form.productName || '—'}
                            </span>
                            {isResubmitted && (
                              <span className="inline-flex items-center rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2 py-0.5 text-[10px] font-semibold text-[#B54708] whitespace-nowrap">
                                Gửi lại
                              </span>
                            )}
                          </div>
                          {displayFormNo && (
                            <div className="mt-0.5 font-mono text-[11px] text-textSecondary">
                              {displayFormNo}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-textSecondary whitespace-nowrap">
                          {form.brand || form.brandName || '—'}
                        </td>
                        <td className="py-3 px-3 text-textSecondary whitespace-nowrap">
                          {form.member?.fullName || form.memberName || '—'}
                        </td>
                        <td className="py-3 px-3 font-bold text-text whitespace-nowrap">
                          {money(form.desiredPrice ?? form.price)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <StepBadge tone={stepMeta.tone} label={stepMeta.stepLabel} />
                            <span className="text-[11px] text-textSecondary">{assigneeDisplay}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-textSecondary whitespace-nowrap">
                          {form.createdAt ? formatDateTimeNoSeconds(form.createdAt) : '—'}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <TableActionButton
                              action="view"
                              onClick={() => setDetailForm(form)}
                            />
                            <Link
                              to={`/moderator/consignments/${encodeURIComponent(formId)}`}
                              state={{ form }}
                              className="inline-flex items-center justify-center font-semibold text-xs py-1.5 px-3 bg-[#006B2C] text-white hover:bg-[#005523] rounded-xl shadow-sm transition-colors whitespace-nowrap"
                            >
                              {RESUME_LABELS[form.resumeStep] || 'Mở duyệt'}
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {totalPages > 1 && (
          <Pager page={page} totalPages={totalPages} onChange={handlePageChange} />
        )}
      </WarehouseHistoryTabs>

      <Modal
        isOpen={Boolean(activeDetail)}
        title="Chi tiết form ký gửi"
        onClose={() => setDetailForm(null)}
        size="md"
      >
        {activeDetail && (() => {
          const detailFormId = activeDetail.formId || activeDetail.id || activeDetail.refId;
          const detailFormNo = resolveDisplayFormNo(activeDetail);
          const detailStepMeta = resolveStepMeta(activeDetail);
          const isMine = activeDetail.claimedBy === scope.userId;
          const receiptInfo = activeDetail.receipt || null;
          const hasReceipt = Boolean(
            receiptInfo ||
            activeDetail.receiptId ||
            activeDetail.receiptNo ||
            activeDetail.agreedPrice != null,
          );
          const receiptNo = receiptInfo?.receiptNo || activeDetail.receiptNo || '';
          const agreedPrice = receiptInfo?.agreedPrice ?? activeDetail.agreedPrice ?? null;
          const receiptConfirmedAt = receiptInfo?.confirmedAt || activeDetail.confirmedAt || null;
          const detailPhotos = Array.isArray(activeDetail.photos)
            ? activeDetail.photos.map((p) => (typeof p === 'string' ? p : p?.url || p?.imageUrl)).filter(Boolean)
            : activeDetail.coverPhoto
              ? [activeDetail.coverPhoto]
              : [];
          return (
            <div className="space-y-4 text-xs text-textSecondary">
              {detailPhotos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {detailPhotos.map((src, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setLightboxState({
                          images: detailPhotos,
                          index: idx,
                          title: activeDetail.name || activeDetail.productName || 'Ảnh sản phẩm ký gửi',
                        })
                      }
                      className="w-20 h-20 rounded-xl overflow-hidden border border-neutral cursor-zoom-in group hover:ring-2 hover:ring-[#006B2C]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
                      title={`Phóng to ảnh ${idx + 1}`}
                    >
                      <img
                        src={src}
                        alt={activeDetail.name || activeDetail.productName || `Ảnh ${idx + 1}`}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              )}
              <div className="rounded-xl border border-neutral bg-[#F6F9F4] p-3.5 space-y-2">
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Mã form:</span>
                  <span className="font-mono font-bold text-text text-right">
                    {detailFormNo || (detailLoading ? 'Đang tải…' : '—')}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Sản phẩm:</span>
                  <span className="font-bold text-text text-right">{activeDetail.name || activeDetail.productName || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Danh mục:</span>
                  <span className="text-text text-right">
                    {activeDetail.categoryName || activeDetail.category || (detailLoading ? 'Đang tải…' : '—')}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Thương hiệu:</span>
                  <span className="text-text text-right">{activeDetail.brand || activeDetail.brandName || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Size:</span>
                  <span className="text-text text-right">
                    {activeDetail.size || (detailLoading ? 'Đang tải…' : '—')}
                  </span>
                </div>
                {activeDetail.condition && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Tình trạng khai báo:</span>
                    <span className="text-text text-right">{formatConditionLabel(activeDetail.condition)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Member:</span>
                  <span className="font-medium text-text text-right">
                    {activeDetail.member?.fullName || activeDetail.memberName || '—'}
                    {activeDetail.member?.memberCode ? ` (${activeDetail.member.memberCode})` : ''}
                  </span>
                </div>
                {activeDetail.member?.phone && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Số điện thoại:</span>
                    <span className="text-text text-right">{activeDetail.member.phone}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Giá mong muốn:</span>
                  <span className="font-bold text-text text-right">{money(activeDetail.desiredPrice ?? activeDetail.price)}</span>
                </div>
                {hasReceipt && (
                  <div className="pt-2 mt-1 border-t border-neutral/80 space-y-2">
                    <div className="flex justify-between gap-4">
                      <span className="font-semibold shrink-0">Mã biên nhận:</span>
                      <span className="font-mono font-bold text-text text-right">
                        {receiptNo || (detailLoading ? 'Đang tải…' : '—')}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="font-semibold shrink-0">Giá chốt:</span>
                      <span className="font-bold text-[#006B2C] text-right">
                        {agreedPrice != null ? money(agreedPrice) : detailLoading ? 'Đang tải…' : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="font-semibold shrink-0">Khách xác nhận:</span>
                      <span
                        className={`text-right ${receiptConfirmedAt ? 'font-medium text-text' : 'font-medium text-[#B54708]'}`}
                      >
                        {receiptConfirmedAt ? formatDateTimeNoSeconds(receiptConfirmedAt) : 'Chờ khách xác nhận'}
                      </span>
                    </div>
                  </div>
                )}
                <div className="flex justify-between items-center gap-4">
                  <span className="font-semibold shrink-0">Trạng thái:</span>
                  <StepBadge
                    tone={detailStepMeta.tone}
                    label={detailStepMeta.bannerStatusLabel || detailStepMeta.stepLabel}
                  />
                </div>
                {isMine && (
                  <div className="flex justify-between gap-4">
                    <span className="font-semibold shrink-0">Phụ trách:</span>
                    <span className="font-bold text-[#006B2C] text-right">Bạn đang nhận việc này</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="font-semibold shrink-0">Gửi lúc:</span>
                  <span className="text-text text-right">
                    {activeDetail.createdAt ? formatDateTimeNoSeconds(activeDetail.createdAt) : '—'}
                  </span>
                </div>
                {activeDetail.description && (
                  <div className="pt-2 border-t border-neutral">
                    <span className="font-semibold block mb-1">Mô tả:</span>
                    <p className="text-text leading-relaxed">{activeDetail.description}</p>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setDetailForm(null)} className="whitespace-nowrap">
                  Đóng
                </Button>
                <Link
                  to={`/moderator/consignments/${encodeURIComponent(detailFormId)}`}
                  state={{ form: activeDetail }}
                  className="inline-flex items-center justify-center font-semibold text-xs py-1.5 px-3 bg-[#006B2C] text-white hover:bg-[#005523] rounded-xl shadow-sm transition-colors whitespace-nowrap"
                >
                  {RESUME_LABELS[activeDetail.resumeStep] || 'Mở duyệt'}
                </Link>
              </div>
            </div>
          );
        })()}
      </Modal>

      {lightboxState && (
        <ImageLightbox
          isOpen={Boolean(lightboxState)}
          onClose={() => setLightboxState(null)}
          images={lightboxState?.images || []}
          initialIndex={lightboxState?.index ?? 0}
          title={lightboxState?.title || 'Ảnh sản phẩm ký gửi'}
        />
      )}
    </Page>
  );
}

