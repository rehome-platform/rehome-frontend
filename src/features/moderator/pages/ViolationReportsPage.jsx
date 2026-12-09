import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import ModeratorLayout from '../../../layouts/ModeratorLayout.jsx';
import { TableActionButton } from '../../../components/common/index.js';
import { Button, Badge, ConfirmDialog, Modal, ImageLightbox } from '../../../components/common/index.js';
import Spinner from '../../../components/common/Spinner.jsx';
import { violationReportService } from '../services/violationReportApi.js';
import { useModerationShortcuts } from '../hooks/useModerationShortcuts.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { formatDateTime, formatDate } from '../../../utils/formatters.js';
import { DEFAULT_STALE_TIME_MS, useModeratorCache } from '../hooks/warehouseHooks.jsx';
import { isQueueAlreadyClaimedError, QUEUE_ALREADY_CLAIMED_MESSAGE } from '../models/warehouseModel.js';

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Chờ xử lý' },
  { value: 'RESOLVED', label: 'Đã xử lý' },
  { value: 'DISMISSED', label: 'Bác bỏ' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const TYPE_OPTIONS = [
  { value: 'ALL', label: 'Tất cả loại đối tượng' },
  { value: 'POST', label: 'Bài viết' },
  { value: 'CAMPAIGN', label: 'Chiến dịch' },
  { value: 'ORGANIZATION_ACCOUNT', label: 'Tổ chức' },
];

const TARGET_TYPE_MAP = {
  POST: { label: 'Bài viết', color: 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]' },
  CAMPAIGN: { label: 'Chiến dịch', color: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]' },
  ORGANIZATION_ACCOUNT: { label: 'Tổ chức', color: 'bg-[#F4F3FF] text-[#5925DC] border-[#D9D6FE]' },
};

const DESTRUCTIVE_ACTIONS = new Set(['REMOVE_POST', 'HIDE_CAMPAIGN', 'WARN_ORG', 'PROPOSE_BAN']);

const ACTION_LABEL_MAP = {
  REMOVE_POST: 'Gỡ bài viết vi phạm',
  HIDE_CAMPAIGN: 'Ẩn chiến dịch vi phạm',
  WARN_ORG: 'Cảnh cáo tổ chức',
  PROPOSE_BAN: 'Đề xuất Admin khóa tài khoản',
  DISMISS: 'Bác bỏ báo cáo — Không vi phạm',
};

const POST_STATUS_LABELS = {
  VISIBLE: 'Đang hiển thị',
  PENDING_REVIEW: 'Chờ kiểm duyệt',
  REMOVED: 'Đã gỡ',
};

const CAMPAIGN_STATUS_LABELS = {
  OPEN: 'Đang mở',
  CLOSED: 'Đã đóng',
  HIDDEN: 'Đã ẩn',
};

const ORG_VERIFICATION_STATUS_LABELS = {
  VERIFIED: 'Đã xác thực',
  PENDING: 'Chờ xác thực',
  REJECTED: 'Bị từ chối',
  UNVERIFIED: 'Chưa xác thực',
};

function getActionOptions(targetType) {
  if (targetType === 'POST') {
    return [
      {
        id: 'REMOVE_POST',
        label: 'Gỡ bài viết',
        desc: 'Chuyển bài viết sang trạng thái đã gỡ và ẩn khỏi cộng đồng.',
      },
      {
        id: 'DISMISS',
        label: 'Bác bỏ báo cáo',
        desc: 'Nội dung bài viết hợp lệ, không vi phạm quy chuẩn cộng đồng.',
      },
    ];
  }
  if (targetType === 'CAMPAIGN') {
    return [
      {
        id: 'HIDE_CAMPAIGN',
        label: 'Ẩn chiến dịch',
        desc: 'Chuyển chiến dịch sang trạng thái đã ẩn, tạm dừng tiếp nhận quyên góp.',
      },
      {
        id: 'DISMISS',
        label: 'Bác bỏ báo cáo',
        desc: 'Chiến dịch hợp lệ, minh bạch và đáp ứng tiêu chí nền tảng.',
      },
    ];
  }
  if (targetType === 'ORGANIZATION_ACCOUNT') {
    return [
      {
        id: 'WARN_ORG',
        label: 'Cảnh cáo tổ chức',
        desc: 'Gửi thông báo cảnh cáo vi phạm tới tổ chức. Không thay đổi nội dung.',
      },
      {
        id: 'PROPOSE_BAN',
        label: 'Đề xuất Admin khóa tài khoản',
        desc: 'Chuyển đề xuất tới Admin để xem xét khóa tài khoản tổ chức.',
      },
      {
        id: 'DISMISS',
        label: 'Bác bỏ báo cáo',
        desc: 'Tổ chức hoạt động hợp lệ, thông tin minh bạch.',
      },
    ];
  }
  return [{ id: 'DISMISS', label: 'Bác bỏ báo cáo', desc: 'Không vi phạm quy định.' }];
}

/**
 * Trang Xử Lý Báo Cáo Vi Phạm & Kiểm Duyệt Nội Dung (Moderator)
 * Chuẩn hóa 100% Real API Backend Spring Boot:
 * - VP-01: Hàng đợi báo cáo vi phạm gom theo target, lọc status & type, badge số lượng nổi bật
 * - VP-02: Chi tiết báo cáo & quyết định (targetSnapshot, danh sách lý do Member, lịch sử vi phạm tổ chức)
 * - Nút hành động chuẩn theo từng loại đối tượng: REMOVE_POST, HIDE_CAMPAIGN, WARN_ORG, PROPOSE_BAN, DISMISS
 */
export default function ViolationReportsPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const cache = useModeratorCache();

  // Danh sách báo cáo đã gom nhóm (VP-01)
  const initialCachedReports = cache?.read('violation-reports:list:PENDING:ALL')?.data;
  const initialCachedSnapshots = cache?.read('violation-reports:snapshots')?.data;
  const [reports, setReports] = useState(() =>
    Array.isArray(initialCachedReports) ? initialCachedReports : []
  );
  const [snapshotsById, setSnapshotsById] = useState(() =>
    initialCachedSnapshots && typeof initialCachedSnapshots === 'object' ? initialCachedSnapshots : {}
  );
  const detailsCacheRef = useRef({});
  const [loading, setLoading] = useState(() => !Array.isArray(initialCachedReports));
  const [error, setError] = useState(null);

  // Bộ lọc
  const [statusFilter, setStatusFilter] = useState('PENDING'); // PENDING | RESOLVED | DISMISSED | ALL
  const [typeFilter, setTypeFilter] = useState('ALL'); // ALL | POST | CAMPAIGN | ORGANIZATION_ACCOUNT

  // View state: 'QUEUE' (VP-01) | 'DETAIL' (VP-02)
  const [viewMode, setViewMode] = useState('QUEUE');
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [selectedReport, setSelectedReport] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [lightboxState, setLightboxState] = useState(null);

  // Form xử lý vi phạm trong VP-02
  const [selectedAction, setSelectedAction] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDestructiveOpen, setConfirmDestructiveOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const listCacheRef = useRef({});

  // Tải danh sách báo cáo từ API thật GET /violation-reports (có cache theo tab/filter)
  const fetchReports = useCallback(async ({ force = false } = {}) => {
    const localKey = `${statusFilter}:${typeFilter}`;
    const sessionKey = `violation-reports:list:${localKey}`;
    const sessionEntry = cache?.read(sessionKey);

    let silent = false;
    if (!force && sessionEntry && Array.isArray(sessionEntry.data)) {
      listCacheRef.current[localKey] = sessionEntry.data;
      setReports(sessionEntry.data);
      setLoading(false);
      setError(null);
      if (cache.isFresh(sessionEntry, DEFAULT_STALE_TIME_MS)) {
        return;
      }
      silent = true;
    } else if (!force && !cache && Array.isArray(listCacheRef.current[localKey])) {
      setReports(listCacheRef.current[localKey]);
      setLoading(false);
      setError(null);
      return;
    }

    try {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      const res = await violationReportService.list({
        status: statusFilter,
        type: typeFilter,
      });
      const rawList = res?.data || [];
      const list = [...rawList].sort((a, b) => {
        const tA = a?.latestReportedAt || a?.createdAt ? Date.parse(a.latestReportedAt || a.createdAt) : NaN;
        const tB = b?.latestReportedAt || b?.createdAt ? Date.parse(b.latestReportedAt || b.createdAt) : NaN;
        if (Number.isFinite(tA) && Number.isFinite(tB)) return tB - tA;
        if (Number.isFinite(tB)) return 1;
        if (Number.isFinite(tA)) return -1;
        return 0;
      });
      listCacheRef.current[localKey] = list;
      cache?.write(sessionKey, list);
      setReports(list);

      // Làm giàu thông tin hiển thị (tên tổ chức & nội dung tóm tắt) cho các dòng trong hàng đợi VP-01
      if (list.length > 0 && typeof violationReportService.getDetail === 'function') {
        Promise.allSettled(
          list.slice(0, 20).map(async (item) => {
            if (!item?.id) return null;
            const detail = await violationReportService.getDetail(item.id);
            if (detail) {
              detailsCacheRef.current[item.id] = detail;
              cache?.write(`violation-reports:detail:${item.id}`, detail);
            }
            return detail?.targetSnapshot ? { id: item.id, snapshot: detail.targetSnapshot } : null;
          })
        ).then((results) => {
          const nextMap = {};
          results.forEach((r) => {
            if (r.status === 'fulfilled' && r.value?.id && r.value?.snapshot) {
              nextMap[r.value.id] = r.value.snapshot;
            }
          });
          if (Object.keys(nextMap).length > 0) {
            setSnapshotsById((prev) => {
              const merged = { ...prev, ...nextMap };
              cache?.write('violation-reports:snapshots', merged);
              return merged;
            });
          }
        });
      }
    } catch (err) {
      console.error('Lỗi tải danh sách báo cáo vi phạm:', err);
      if (!silent) {
        setError('Không thể tải danh sách báo cáo vi phạm từ máy chủ.');
      }
    } finally {
      setLoading(false);
    }
  }, [cache, statusFilter, typeFilter]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  // Tải chi tiết 1 báo cáo từ API thật GET /violation-reports/{id}
  const loadDetail = useCallback(async (reportId) => {
    if (!reportId) return;
    try {
      setDetailLoading(true);
      const fetched = await violationReportService.getDetail(reportId);
      const detail =
        fetched ||
        detailsCacheRef.current[reportId] ||
        cache?.read(`violation-reports:detail:${reportId}`)?.data ||
        null;
      if (fetched) {
        detailsCacheRef.current[reportId] = fetched;
        cache?.write(`violation-reports:detail:${reportId}`, fetched);
      }
      setSelectedReport(detail);

      // Yêu cầu Moderator chủ động chọn quyết định thay vì chọn sẵn hành động hủy diệt
      setSelectedAction('');
      setActionReason('');
      setConfirmDestructiveOpen(false);
      setConfirmLeaveOpen(false);
      setViewMode('DETAIL');
    } catch (err) {
      console.error('Lỗi tải chi tiết báo cáo vi phạm:', err);
      toast.error('Không thể tải chi tiết báo cáo vi phạm.');
    } finally {
      setDetailLoading(false);
    }
  }, [cache, toast]);

  // Bắt tham số ?id= trên URL
  useEffect(() => {
    const paramId = searchParams.get('id');
    if (paramId && paramId !== selectedReportId) {
      setSelectedReportId(paramId);
      loadDetail(paramId);
    }
  }, [searchParams, selectedReportId, loadDetail]);

  const handleOpenDetail = (rep) => {
    const reportId = rep?.id;
    if (!reportId) return;
    setSelectedReportId(reportId);
    setSearchParams({ id: reportId });
    loadDetail(reportId);
  };

  const handleBackToQueue = () => {
    setViewMode('QUEUE');
    setSelectedReport(null);
    setSelectedReportId(null);
    setSearchParams({});
    fetchReports({ force: true });
  };

  const isResolvedOrDismissed = selectedReport?.status === 'RESOLVED' || selectedReport?.status === 'DISMISSED';

  const handleRequestBackToQueue = () => {
    const isDirty = !isResolvedOrDismissed && Boolean(selectedAction || actionReason.trim());
    if (isDirty) {
      setConfirmLeaveOpen(true);
    } else {
      handleBackToQueue();
    }
  };

  useModerationShortcuts({
    enabled: !lightboxState && viewMode === 'DETAIL' && !confirmDestructiveOpen && !confirmLeaveOpen,
    onEscape: () => {
      if (viewMode === 'DETAIL' && !confirmDestructiveOpen && !confirmLeaveOpen) {
        handleRequestBackToQueue();
      }
    },
  });

  // Thực thi gọi API xử lý quyết định vi phạm
  const executeResolveAction = async () => {
    if (!selectedReport || !selectedAction || submitting) return;
    const isDismiss = selectedAction === 'DISMISS';

    try {
      setSubmitting(true);
      await violationReportService.resolveViolation(
        selectedReport.id,
        selectedAction,
        actionReason
      );

      const label = ACTION_LABEL_MAP[selectedAction] || selectedAction;
      toast.success(`Đã thực thi [${label}] thành công!`);
      setConfirmDestructiveOpen(false);

      // Optimistic UI: cập nhật trực tiếp trạng thái dòng trên bảng và xóa cache các tab khác
      const nextStatus = isDismiss ? 'DISMISSED' : 'RESOLVED';
      listCacheRef.current = {};
      cache?.invalidate(['violation-reports:', 'queue:', 'donations:']);
      cache?.evict(`violation-reports:detail:${selectedReport.id}`);
      setReports((prev) => {
        const updated = prev
          .map((item) => (String(item.id) === String(selectedReport.id) ? { ...item, status: nextStatus } : item))
          .filter((item) => (statusFilter === 'PENDING' ? String(item.id) !== String(selectedReport.id) : true));
        listCacheRef.current[`${statusFilter}:${typeFilter}`] = updated;
        cache?.write(`violation-reports:list:${statusFilter}:${typeFilter}`, updated);
        return updated;
      });
      setSelectedReport((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      delete detailsCacheRef.current[selectedReport.id];
      // Tải lại chi tiết để hiển thị kết quả đã xử lý
      await loadDetail(selectedReport.id);
    } catch (err) {
      console.error('Lỗi khi xử lý báo cáo vi phạm:', err);
      if (isQueueAlreadyClaimedError(err)) {
        setConfirmDestructiveOpen(false);
        toast.error(QUEUE_ALREADY_CLAIMED_MESSAGE);
        listCacheRef.current = {};
        cache?.invalidate(['violation-reports:', 'queue:']);
        if (selectedReport?.id) {
          delete detailsCacheRef.current[selectedReport.id];
          await loadDetail(selectedReport.id);
        }
        await fetchReports({ force: true });
      } else {
        toast.error(err?.message || 'Có lỗi xảy ra khi xử lý báo cáo.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Kiểm tra đầu vào và yêu cầu modal xác nhận đối với hành động hủy diệt
  const handleConfirmAction = async () => {
    if (!selectedReport) return;
    if (!selectedAction) {
      toast.warn('Vui lòng chọn quyết định xử lý vi phạm.');
      return;
    }
    const isDismiss = selectedAction === 'DISMISS';

    if (!isDismiss && !actionReason.trim()) {
      toast.warn('Vui lòng nhập lý do xử lý vi phạm.');
      return;
    }

    if (DESTRUCTIVE_ACTIONS.has(selectedAction)) {
      setConfirmDestructiveOpen(true);
      return;
    }

    await executeResolveAction();
  };

  const targetSnapshot = selectedReport?.targetSnapshot;
  const history = selectedReport?.organizationViolationHistory;

  // Gom danh sách tất cả lý do Member đã gửi
  const allReportsList = [];
  if (selectedReport) {
    allReportsList.push({
      id: selectedReport.id,
      reporterId: 'Báo cáo đầu tiên',
      reason: selectedReport.reason,
      createdAt: selectedReport.createdAt,
      isPrimary: true,
    });
    if (Array.isArray(selectedReport.otherReports)) {
      selectedReport.otherReports.forEach((other) => {
        allReportsList.push({
          id: other.id,
          reporterId: other.reporterId,
          reason: other.reason,
          createdAt: other.createdAt,
          isPrimary: false,
        });
      });
    }
  }

  const getReportSubjectName = (rep) => {
    const snapshot = snapshotsById[rep.id];
    return (
      snapshot?.organizationDisplayName ||
      snapshot?.organizationLegalName ||
      snapshot?.campaignTitle ||
      rep.organizationName ||
      rep.targetName ||
      '—'
    );
  };

  const normalizedSearchQuery = searchQuery.trim().toLowerCase();
  const filteredReports = normalizedSearchQuery
    ? reports.filter((rep) => {
        const snapshot = snapshotsById[rep.id];
        const typeLabel = TARGET_TYPE_MAP[rep.targetType]?.label || rep.targetType || '';
        const haystack = [
          getReportSubjectName(rep),
          snapshot?.organizationLegalName,
          snapshot?.campaignTitle,
          snapshot?.postContent,
          rep.targetId,
          rep.id,
          rep.sampleReason,
          typeLabel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedSearchQuery);
      })
    : reports;

  return (
    <ModeratorLayout>
      <div className="space-y-6">
        {/* VIEW 1: HÀNG ĐỢI BÁO CÁO (VP-01) */}
        {viewMode === 'QUEUE' && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3 border-b border-neutral pb-4">
              <div>
                <h1 className="text-2xl font-bold font-heading text-text">
                  Báo cáo vi phạm nội dung
                </h1>
                <p className="text-xs text-textSecondary mt-1">
                  Bài viết cộng đồng, chiến dịch quyên góp hoặc hồ sơ tổ chức bị Member báo cáo
                </p>
              </div>

              {/* Bộ lọc trạng thái nhanh & nút Tải lại */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1.5 bg-background p-1 rounded-xl border border-neutral">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStatusFilter(opt.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        statusFilter === opt.value
                          ? 'bg-primary text-white shadow-xs'
                          : 'text-textSecondary hover:text-text hover:bg-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <Button
                  variant="outline"
                  loading={loading}
                  onClick={() => fetchReports({ force: true })}
                  className="whitespace-nowrap"
                >
                  Tải lại
                </Button>
              </div>
            </div>

            {/* Thanh điều khiển phụ: Lọc theo loại đối tượng & tìm kiếm */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-textSecondary whitespace-nowrap">
                  Loại đối tượng:
                </span>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-neutral bg-surface text-xs font-semibold text-text focus:outline-none focus:border-primary cursor-pointer shadow-xs"
                >
                  {TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full sm:w-72">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-textSecondary text-base absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên tổ chức, chiến dịch, mã..."
                  aria-label="Tìm kiếm báo cáo vi phạm"
                  className="w-full rounded-xl border border-neutral bg-surface pl-9 pr-8 py-1.5 text-xs text-text placeholder:text-textSecondary focus:outline-none focus:border-primary shadow-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-textSecondary hover:text-text font-bold px-1 cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Bảng Hàng đợi VP-01 */}
            <div className="bg-surface border border-neutral rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-background border-b border-neutral text-xs font-semibold text-textSecondary whitespace-nowrap">
                      <th className="py-3 px-3.5">Loại đối tượng</th>
                      <th className="py-3 px-3.5">Đối tượng</th>
                      <th className="py-3 px-3.5 text-center">Số lượt báo cáo</th>
                      <th className="py-3 px-3.5">Báo cáo gần nhất</th>
                      <th className="py-3 px-3.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral">
                    {loading && (
                      <tr>
                        <td colSpan="5" className="py-12 text-center text-textSecondary">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <Spinner size="md" />
                            <span>Đang nạp dữ liệu báo cáo vi phạm từ máy chủ…</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {!loading && error && (
                      <tr>
                        <td colSpan="5" className="py-12 text-center text-error">
                          {error}
                        </td>
                      </tr>
                    )}

                    {!loading && !error && filteredReports.length === 0 && (
                      <tr>
                        <td colSpan="5" className="py-12 text-center text-textSecondary">
                          {normalizedSearchQuery ? (
                            <div className="space-y-2">
                              <p>
                                Không tìm thấy báo cáo nào khớp với từ khóa "<strong className="text-text">{searchQuery.trim()}</strong>".
                              </p>
                              <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="text-xs font-bold text-primary hover:underline cursor-pointer"
                              >
                                Xóa từ khóa tìm kiếm
                              </button>
                            </div>
                          ) : (
                            'Không có báo cáo vi phạm nào khớp với bộ lọc hiện tại.'
                          )}
                        </td>
                      </tr>
                    )}

                    {!loading &&
                      !error &&
                      filteredReports.map((rep) => {
                        const isHighPriority = rep.reportCount >= 3;
                        const typeInfo = TARGET_TYPE_MAP[rep.targetType] || {
                          label: rep.targetType,
                          color: 'bg-neutral-light text-textSecondary',
                        };
                        const subjectName = getReportSubjectName(rep);

                        return (
                          <tr
                            key={rep.id}
                            onClick={() => handleOpenDetail(rep)}
                            className={`cursor-pointer hover:bg-background/80 transition-colors ${
                              isHighPriority ? 'bg-error-light/5 border-l-4 border-l-error' : ''
                            }`}
                          >
                            {/* Loại đối tượng */}
                            <td className="py-3.5 px-3.5 font-semibold whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${typeInfo.color}`}
                              >
                                <span>{typeInfo.label}</span>
                              </span>
                            </td>

                            {/* Đối tượng: chỉ hiển thị tên tổ chức / đối tượng */}
                            <td className="py-3.5 px-3.5 font-semibold text-text">
                              {subjectName}
                            </td>

                            {/* Số lượt báo cáo gom nhóm */}
                            <td className="py-3.5 px-3.5 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center justify-center font-bold px-3 py-1 rounded-full text-xs shadow-2xs whitespace-nowrap ${
                                  isHighPriority
                                    ? 'bg-error text-white animate-pulse'
                                    : 'border border-neutral bg-background text-text'
                                }`}
                              >
                                {rep.reportCount} báo cáo
                              </span>
                            </td>

                            {/* Thời gian */}
                            <td className="py-3.5 px-3.5 text-textSecondary whitespace-nowrap">
                              {rep.latestReportedAt ? formatDateTime(rep.latestReportedAt) : '—'}
                            </td>

                            {/* Nút xử lý */}
                            <td className="py-3.5 px-3.5 text-right whitespace-nowrap">
                              <TableActionButton
                                action="view"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenDetail(rep);
                                }}
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: CHI TIẾT BÁO CÁO & XỬ LÝ (VP-02) */}
        {viewMode === 'DETAIL' && (
          <div className="space-y-5">
            {/* Header VP-02 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral pb-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleRequestBackToQueue}
                  className="inline-flex items-center px-3 py-1.5 rounded-xl border border-neutral text-xs font-semibold hover:bg-background text-text transition-colors whitespace-nowrap cursor-pointer"
                  aria-label="Quay lại danh sách hàng đợi"
                  title="Quay lại danh sách hàng đợi"
                >
                  Quay lại danh sách
                </button>
                <span className="text-base font-bold font-heading text-text">
                  Chi tiết báo cáo & quyết định
                </span>
              </div>

              {/* Status Badge */}
              {selectedReport?.status === 'RESOLVED' && (
                <Badge variant="success">Đã xử lý</Badge>
              )}
              {selectedReport?.status === 'DISMISSED' && (
                <Badge variant="neutral">Đã bác bỏ</Badge>
              )}
              {selectedReport?.status === 'PENDING' && (
                <Badge variant="warning">Chờ xử lý</Badge>
              )}
            </div>

            {detailLoading && (
              <div className="py-20 text-center text-textSecondary">
                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
                  <span>Đang tải thông tin chi tiết nội dung bị báo cáo...</span>
                </div>
              </div>
            )}

            {!detailLoading && selectedReport && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* ================= CỘT TRÁI (7 cols): Nội dung snapshot, Các lý do, Lịch sử vi phạm ================= */}
                <div className="lg:col-span-7 space-y-5">
                  {/* 1. KHỐI NỘI DUNG BỊ BÁO CÁO (TARGET SNAPSHOT) */}
                  <div className="border border-neutral rounded-2xl p-5 bg-surface shadow-xs space-y-4">
                    <div className="flex items-center justify-between border-b border-neutral pb-2.5">
                      <div className="text-xs font-bold font-heading uppercase text-text tracking-wider flex items-center gap-2">
                        <span>Nội dung bị báo cáo ({TARGET_TYPE_MAP[selectedReport.targetType]?.label})</span>
                      </div>
                      {targetSnapshot?.organizationDisplayName && (
                        <span className="text-xs text-textSecondary">
                          Tổ chức: <strong className="text-text">{targetSnapshot.organizationDisplayName}</strong>
                        </span>
                      )}
                    </div>

                    {/* Snapshot cho POST (Bài viết) */}
                    {selectedReport.targetType === 'POST' && (
                      <div className="space-y-3 text-xs">
                        <div className="p-3.5 rounded-xl bg-background border border-neutral text-text whitespace-pre-wrap leading-relaxed">
                          {targetSnapshot?.postContent || 'Bài viết không có nội dung văn bản.'}
                        </div>

                        {targetSnapshot?.postPhotoUrls && targetSnapshot.postPhotoUrls.length > 0 && (
                          <div>
                            <span className="block font-bold text-text mb-2">
                              Hình ảnh đính kèm ({targetSnapshot.postPhotoUrls.length}):
                            </span>
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                              {targetSnapshot.postPhotoUrls.map((imgUrl, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    setLightboxState({
                                      images: targetSnapshot.postPhotoUrls,
                                      index: idx,
                                      categoryLabel: 'Hình ảnh bài viết bị báo cáo',
                                    })
                                  }
                                  className="relative aspect-square rounded-xl overflow-hidden border border-neutral bg-neutral-light hover:opacity-90 transition-opacity cursor-pointer group"
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`Ảnh ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                    onError={(e) => {
                                      e.currentTarget.onerror = null;
                                      e.currentTarget.src =
                                        "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150'><rect width='100%' height='100%' fill='%23f3f4f6'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='%236b7280' font-size='12' font-family='sans-serif'>Ảnh lỗi</text></svg>";
                                    }}
                                  />
                                  <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold transition-opacity">
                                    Xem to
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-textSecondary text-[11px] pt-1">
                          <span>Trạng thái bài viết: <strong className="text-text">{POST_STATUS_LABELS[targetSnapshot?.postStatus] || targetSnapshot?.postStatus || '—'}</strong></span>
                        </div>
                      </div>
                    )}

                    {/* Snapshot cho CAMPAIGN (Chiến dịch) */}
                    {selectedReport.targetType === 'CAMPAIGN' && (
                      <div className="space-y-3 text-xs">
                        {targetSnapshot?.campaignCoverUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxState({
                                images: [targetSnapshot.campaignCoverUrl],
                                index: 0,
                                categoryLabel: 'Ảnh bìa chiến dịch',
                              })
                            }
                            className="relative h-44 w-full rounded-xl overflow-hidden border border-neutral bg-neutral-light cursor-zoom-in group block"
                            title="Phóng to ảnh bìa chiến dịch"
                          >
                            <img
                              src={targetSnapshot.campaignCoverUrl}
                              alt="Ảnh bìa chiến dịch"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src =
                                  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='600' height='200'><rect width='100%' height='100%' fill='%23f3f4f6'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='%236b7280' font-size='14' font-family='sans-serif'>Không tải được ảnh bìa</text></svg>";
                              }}
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              Phóng to
                            </span>
                          </button>
                        )}
                        <div>
                          <h3 className="text-sm font-bold text-text mb-1">
                            {targetSnapshot?.campaignTitle || 'Chưa cập nhật tiêu đề chiến dịch'}
                          </h3>
                          <p className="text-textSecondary leading-relaxed whitespace-pre-wrap">
                            {targetSnapshot?.campaignDescription || 'Không có mô tả chiến dịch.'}
                          </p>
                        </div>
                        <div className="flex items-center justify-between text-textSecondary text-[11px] pt-2 border-t border-neutral">
                          <span>Trạng thái chiến dịch: <strong className="text-text">{CAMPAIGN_STATUS_LABELS[targetSnapshot?.campaignStatus] || targetSnapshot?.campaignStatus || '—'}</strong></span>
                        </div>
                      </div>
                    )}

                    {/* Snapshot cho ORGANIZATION_ACCOUNT (Hồ sơ tổ chức) */}
                    {selectedReport.targetType === 'ORGANIZATION_ACCOUNT' && (
                      <div className="space-y-4 text-xs">
                        <div className="flex items-start gap-4">
                          <div className="w-16 h-16 rounded-2xl overflow-hidden border border-neutral bg-background shrink-0 flex items-center justify-center">
                            {targetSnapshot?.organizationLogoUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxState({
                                    images: [targetSnapshot.organizationLogoUrl],
                                    index: 0,
                                    categoryLabel: targetSnapshot?.organizationDisplayName || 'Logo tổ chức',
                                  })
                                }
                                className="w-full h-full block cursor-zoom-in"
                                title="Phóng to logo tổ chức"
                              >
                                <img
                                  src={targetSnapshot.organizationLogoUrl}
                                  alt="Logo tổ chức"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <span className="text-sm font-bold text-textSecondary">TC</span>
                            )}
                          </div>
                          <div className="space-y-1">
                            <h3 className="text-sm font-bold text-text">
                              {targetSnapshot?.organizationDisplayName || 'Tổ chức chưa đặt tên'}
                            </h3>
                            <div className="text-textSecondary">
                              Tên pháp lý: <strong className="text-text">{targetSnapshot?.organizationLegalName || '—'}</strong>
                            </div>
                            <div className="text-textSecondary">
                              Trạng thái xác thực:{' '}
                              <Badge variant={targetSnapshot?.organizationVerificationStatus === 'VERIFIED' ? 'success' : 'neutral'}>
                                {ORG_VERIFICATION_STATUS_LABELS[targetSnapshot?.organizationVerificationStatus] || ORG_VERIFICATION_STATUS_LABELS.UNVERIFIED}
                              </Badge>
                            </div>
                          </div>
                        </div>

                        {targetSnapshot?.organizationDescription && (
                          <div className="p-3 rounded-xl bg-background border border-neutral text-textSecondary">
                            {targetSnapshot.organizationDescription}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2. KHỐI TẤT CẢ CÁC LÝ DO BÁO CÁO MEMBER GỬI */}
                  <div className="border border-neutral rounded-2xl overflow-hidden bg-surface text-xs shadow-xs">
                    <div className="p-3.5 bg-background border-b border-neutral flex items-center justify-between">
                      <div className="font-bold text-text flex items-center gap-2">
                        <span>Danh sách các lượt báo cáo từ Member ({allReportsList.length})</span>
                      </div>
                      <span className="text-[11px] text-textSecondary">
                        Đã gom từ cùng 1 đối tượng
                      </span>
                    </div>

                    <div className="divide-y divide-neutral max-h-60 overflow-y-auto">
                      {allReportsList.map((item, idx) => (
                        <div key={item.id || idx} className="p-3.5 space-y-1 hover:bg-background/40 transition-colors">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-text">
                              {item.isPrimary
                                ? 'Báo cáo gốc'
                                : item.reporterId
                                  ? `Báo cáo viên #${String(item.reporterId).substring(0, 8)}`
                                  : 'Báo cáo viên ẩn danh'}
                            </span>
                            <span className="text-textSecondary">
                              {item.createdAt ? formatDateTime(item.createdAt) : '—'}
                            </span>
                          </div>
                          <p className="text-text text-xs italic bg-surface p-2 rounded-lg border border-neutral/60">
                            "{item.reason}"
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 3. KHỐI LỊCH SỬ VI PHẠM CỦA TỔ CHỨC */}
                  <div className="border border-neutral rounded-2xl overflow-hidden bg-surface text-xs shadow-xs">
                    <div className="p-3.5 bg-background border-b border-neutral flex items-center justify-between">
                      <div className="font-bold text-text flex items-center gap-2">
                        <span>Lịch sử vi phạm của tổ chức</span>
                      </div>
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-full text-[11px] ${
                          (history?.totalViolationCount ?? 0) > 0
                            ? 'bg-error-light text-error border border-error/30'
                            : 'bg-success-light text-success border border-success/30'
                        }`}
                      >
                        {history?.totalViolationCount ?? 0} lần vi phạm trước đây
                      </span>
                    </div>

                    <div className="p-3.5">
                      {history?.actions && history.actions.length > 0 ? (
                        <div className="divide-y divide-neutral border border-neutral rounded-xl overflow-hidden">
                          {history.actions.map((act, idx) => (
                            <div key={idx} className="p-3 space-y-1 bg-surface">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-text flex items-center gap-1.5">
                                  <Badge variant="danger">
                                    {ACTION_LABEL_MAP[act.action] || act.action}
                                  </Badge>
                                  <span className="text-textSecondary font-normal">
                                    ({TARGET_TYPE_MAP[act.targetType]?.label || act.targetType})
                                  </span>
                                </span>
                                <span className="text-[11px] text-textSecondary">
                                  {act.date ? formatDateTime(act.date) : '—'}
                                </span>
                              </div>
                              <p className="text-textSecondary text-[11px]">
                                Lý do xử lý: <strong className="text-text">{act.reason || '—'}</strong>
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 text-center text-textSecondary bg-background rounded-xl border border-neutral">
                          <span className="text-success font-bold">✓ Hồ sơ tốt:</span> Tổ chức chưa có tiền sử vi phạm nào trước đây.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* HỘP HIỂN THỊ KẾT QUẢ ĐÃ XỬ LÝ (NẾU ĐÃ RESOLVED / DISMISSED) */}
                  {isResolvedOrDismissed && (
                    <div className="border border-success/30 bg-success-light/30 rounded-2xl p-4 text-xs space-y-2">
                      <div className="font-bold text-success flex items-center gap-2">
                        <span>✓</span>
                        <span>
                          {selectedReport.status === 'RESOLVED'
                            ? 'Báo cáo vi phạm này đã được xử lý'
                            : 'Báo cáo vi phạm này đã bị bác bỏ'}
                        </span>
                      </div>
                      <div className="space-y-1 text-textSecondary">
                        <div>
                          Biện pháp đã áp dụng:{' '}
                          <strong className="text-text">
                            {ACTION_LABEL_MAP[selectedReport.resolutionAction] || selectedReport.resolutionAction || 'Bác bỏ'}
                          </strong>
                        </div>
                        <div>
                          Căn cứ / Lý do của Moderator:{' '}
                          <span className="text-text italic">
                            "{selectedReport.resolutionReason || 'Không có ghi chú'}"
                          </span>
                        </div>
                        {selectedReport.resolvedAt && (
                          <div>
                            Thời điểm giải quyết: {formatDateTime(selectedReport.resolvedAt)}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* ================= CỘT PHẢI (5 cols): Chọn hành động xử lý ================= */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="border border-neutral rounded-2xl p-5 bg-surface space-y-4 shadow-xs lg:sticky lg:top-20">
                    <div className="flex items-center justify-between border-b border-neutral pb-2.5">
                      <div className="text-xs font-bold font-heading text-text uppercase tracking-wider">
                        Quyết định xử lý (Moderator)
                      </div>
                      <span className="text-[11px] text-textSecondary font-semibold">
                        {TARGET_TYPE_MAP[selectedReport.targetType]?.label}
                      </span>
                    </div>

                    {isResolvedOrDismissed ? (
                      <div className="p-4 rounded-xl bg-background border border-neutral text-xs text-textSecondary space-y-2">
                        <span className="font-bold text-text block">Đối tượng này đã được quyết định xử lý xong.</span>
                        {(selectedReport.resolutionReason || selectedReport.resolutionNote) && (
                          <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900 font-semibold">
                            Lý do xử lý: {selectedReport.resolutionReason || selectedReport.resolutionNote}
                          </p>
                        )}
                        {(selectedReport.resolvedByName || selectedReport.resolvedBy || selectedReport.resolvedAt) && (
                          <p className="text-[11px] text-textSecondary">
                            {selectedReport.resolvedByName || selectedReport.resolvedBy
                              ? `Người xử lý: ${selectedReport.resolvedByName || selectedReport.resolvedBy}`
                              : ''}
                            {selectedReport.resolvedAt
                              ? `${selectedReport.resolvedByName || selectedReport.resolvedBy ? ' · ' : 'Thời điểm: '}${formatDateTime(selectedReport.resolvedAt)}`
                              : ''}
                          </p>
                        )}
                        <p className="text-[11px]">
                          Mọi báo cáo đang chờ xử lý cùng đối tượng đã được đóng tự động.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Radio options theo đúng targetType */}
                        <div className="space-y-2.5 text-xs">
                          {getActionOptions(selectedReport.targetType).map((opt) => {
                            const isDestructiveOpt = DESTRUCTIVE_ACTIONS.has(opt.id);
                            const isSelected = selectedAction === opt.id;
                            return (
                              <label
                                key={opt.id}
                                className={`flex items-start gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                  isSelected
                                    ? isDestructiveOpt
                                      ? 'border-error bg-error-light/40 text-error shadow-2xs'
                                      : 'border-primary bg-primary/5 text-primary shadow-2xs'
                                    : 'border-neutral hover:bg-background text-text'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="violationAction"
                                  value={opt.id}
                                  checked={isSelected}
                                  onChange={() => setSelectedAction(opt.id)}
                                  className={`mt-0.5 ${isDestructiveOpt ? 'accent-[#D92D20]' : 'text-primary focus:ring-primary'}`}
                                />
                                <div className="space-y-0.5">
                                  <span className={`font-bold block ${isSelected && isDestructiveOpt ? 'text-error' : 'text-text'}`}>
                                    {opt.label}
                                  </span>
                                  {opt.desc && (
                                    <span className="text-[11px] text-textSecondary block leading-relaxed">
                                      {opt.desc}
                                    </span>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                        </div>

                        {/* Ô nhập lý do xử lý */}
                        <div>
                          <label htmlFor="violation-action-reason" className="block text-[11px] font-bold text-text mb-1.5">
                            Lý do xử lý{' '}
                            {selectedAction === 'DISMISS' ? (
                              <span className="font-normal text-textSecondary">(Tùy chọn khi bác bỏ)</span>
                            ) : (
                              <span className="text-error font-bold">* Bắt buộc</span>
                            )}
                          </label>
                          <textarea
                            id="violation-action-reason"
                            rows="4"
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            placeholder={
                              selectedAction === 'DISMISS'
                                ? 'Nhập ghi chú bác bỏ nếu có (mặc định: Nội dung không vi phạm)...'
                                : 'Nhập căn cứ xử lý vi phạm gửi cho tổ chức / lưu vào hồ sơ kiểm toán...'
                            }
                            className="w-full text-xs p-3 border border-neutral rounded-xl text-text focus:outline-none focus:border-primary transition-colors resize-none shadow-2xs"
                          />
                        </div>

                        {/* Nút xác nhận — đổi sang đỏ khi là hành động hủy diệt */}
                        <Button
                          type="button"
                          variant={DESTRUCTIVE_ACTIONS.has(selectedAction) ? 'danger' : 'primary'}
                          loading={submitting}
                          disabled={submitting || !selectedAction}
                          onClick={handleConfirmAction}
                          className="w-full py-3 text-xs font-bold"
                        >
                          {submitting
                            ? 'Đang gửi quyết định lên hệ thống...'
                            : selectedAction
                              ? ACTION_LABEL_MAP[selectedAction] || 'Xác nhận quyết định xử lý'
                              : 'Chọn quyết định xử lý'}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL XÁC NHẬN HÀNH ĐỘNG HỦY DIỆT */}
      <Modal
        isOpen={confirmDestructiveOpen}
        onClose={() => { if (!submitting) setConfirmDestructiveOpen(false); }}
        title="Xác nhận thực thi biện pháp xử lý"
      >
        <div className="space-y-4 text-xs font-sans">
          <div className="p-3.5 rounded-xl bg-error-light/50 border border-error/30 space-y-1.5">
            <p className="font-bold text-error">
              Hành động: {ACTION_LABEL_MAP[selectedAction] || selectedAction}
            </p>
            <p className="text-text leading-relaxed">
              Thao tác này có tác động trực tiếp đến nội dung hoặc tài khoản tổ chức và sẽ được ghi nhận vào nhật ký kiểm toán. Bạn có chắc muốn tiếp tục?
            </p>
          </div>
          <div className="p-3 rounded-xl bg-background border border-neutral">
            <span className="text-[11px] font-bold text-textSecondary block mb-1">Lý do xử lý đã nhập:</span>
            <p className="text-text whitespace-pre-wrap">{actionReason.trim()}</p>
          </div>
          <div className="flex justify-end gap-3 pt-2 border-t border-neutral">
            <Button
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => setConfirmDestructiveOpen(false)}
            >
              Hủy bỏ
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={submitting}
              onClick={executeResolveAction}
            >
              {ACTION_LABEL_MAP[selectedAction] || 'Xác nhận thực thi'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* XÁC NHẬN THOÁT KHI ĐANG NHẬP DỞ */}
      <ConfirmDialog
        isOpen={confirmLeaveOpen}
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => {
          setConfirmLeaveOpen(false);
          handleBackToQueue();
        }}
        variant="warning"
        title="Thoát khỏi báo cáo đang xử lý?"
        description="Lựa chọn xử lý và ghi chú bạn vừa nhập sẽ bị mất."
        confirmLabel="Thoát"
      />

      {/* LIGHTBOX XEM & PHÓNG TO ẢNH */}
      {lightboxState && (
        <ImageLightbox
          isOpen={Boolean(lightboxState)}
          onClose={() => setLightboxState(null)}
          images={lightboxState?.images || []}
          initialIndex={lightboxState?.index ?? 0}
          categoryLabel={lightboxState?.categoryLabel || 'Xem ảnh phóng to'}
        />
      )}
    </ModeratorLayout>
  );
}
