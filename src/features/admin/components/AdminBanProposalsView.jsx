import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import adminApi from '../services/adminApi.js';
import { Badge, Button, ConfirmDialog, Modal, Spinner, TableActionButton } from '../../../components/common/index.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { formatDateTime } from '../../../utils/formatters.js';
import {
  DEFAULT_STALE_TIME_MS,
  useAdminCache,
  useAdminCacheActions,
} from '../hooks/useAdminQuery.jsx';

const BAN_PROPOSALS_CACHE_KEY = 'admin:ban-proposals:list';

const TARGET_TYPE_LABEL = {
  ORGANIZATION_ACCOUNT: 'Tài khoản Tổ chức',
  POST: 'Bài viết cộng đồng',
  CAMPAIGN: 'Chiến dịch quyên góp',
};

const VIOLATION_ACTION_LABEL = {
  REMOVE_POST: 'Gỡ bài viết vi phạm',
  HIDE_CAMPAIGN: 'Ẩn chiến dịch vi phạm',
  WARN_ORG: 'Cảnh cáo tổ chức',
  PROPOSE_BAN: 'Đề xuất khóa tài khoản',
  VIOLATION_RESOLVE_REMOVE_POST: 'Gỡ bài viết vi phạm',
  VIOLATION_RESOLVE_HIDE_CAMPAIGN: 'Ẩn chiến dịch vi phạm',
  VIOLATION_RESOLVE_WARN_ORG: 'Cảnh cáo tổ chức',
  VIOLATION_RESOLVE_PROPOSE_BAN: 'Đề xuất khóa tài khoản',
};

/**
 * Giao diện Admin xem & xử lý đề xuất khóa tài khoản từ Moderator (PROPOSE_BAN)
 * - Nối API GET /api/admin/audit-logs?actionType=VIOLATION_RESOLVE_PROPOSE_BAN
 * - Đối chiếu trạng thái tài khoản qua GET /api/admin/accounts
 * - Xem chi tiết lý do đề xuất & Lịch sử vi phạm của tổ chức
 * - Thực hiện Khóa tài khoản (POST /api/admin/accounts/{id}/ban) hoặc Bỏ qua
 */
export default function AdminBanProposalsView({ onPendingCountChange }) {
  const toast = useToast();
  const cache = useAdminCache();
  const cacheActions = useAdminCacheActions();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const onPendingCountChangeRef = useRef(onPendingCountChange);
  onPendingCountChangeRef.current = onPendingCountChange;

  const initialCached = cache?.read(BAN_PROPOSALS_CACHE_KEY)?.data || null;
  const [proposals, setProposals] = useState(() => initialCached ?? []);
  const [loading, setLoading] = useState(() => !initialCached);
  const [statusFilter, setStatusFilter] = useState('PENDING'); // PENDING | BANNED | DISMISSED | ALL
  const [searchTerm, setSearchTerm] = useState('');

  // Drawer xem chi tiết & lịch sử vi phạm
  const [selectedProposal, setSelectedProposal] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [violationHistory, setViolationHistory] = useState([]);
  const [reportSnapshot, setReportSnapshot] = useState(null);

  // Modal xác nhận khóa tài khoản
  const [banModalTarget, setBanModalTarget] = useState(null);
  const [banReason, setBanReason] = useState('');
  const [banSubmitting, setBanSubmitting] = useState(false);
  const [dismissingId, setDismissingId] = useState(null);
  const [dismissConfirmTarget, setDismissConfirmTarget] = useState(null);
  const [banPreview, setBanPreview] = useState(null);
  const [banPreviewLoading, setBanPreviewLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!selectedProposal) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !banModalTarget && !dismissConfirmTarget) {
        setSelectedProposal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedProposal, banModalTarget, dismissConfirmTarget]);

  const reqSeqRef = useRef(0);
  const banPreviewReqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadProposals = useCallback(async ({ force = false } = {}) => {
    const cachedEntry = cache?.read(BAN_PROPOSALS_CACHE_KEY) || null;
    if (!force && cachedEntry && cache.isFresh(cachedEntry, DEFAULT_STALE_TIME_MS)) {
      const cachedList = cachedEntry.data ?? [];
      setProposals(cachedList);
      setLoadError('');
      setLoading(false);
      if (typeof onPendingCountChangeRef.current === 'function') {
        onPendingCountChangeRef.current(cachedList.filter((p) => p.status === 'PENDING').length);
      }
      return;
    }

    const reqId = ++reqSeqRef.current;
    const hasCached = Boolean(cachedEntry?.data);
    if (hasCached) {
      const cachedList = cachedEntry.data;
      setProposals(cachedList);
      setLoadError('');
      setLoading(false);
      if (typeof onPendingCountChangeRef.current === 'function') {
        onPendingCountChangeRef.current(cachedList.filter((p) => p.status === 'PENDING').length);
      }
    } else {
      setLoading(true);
      setLoadError('');
    }

    try {
      const [auditRes, accountsRes] = await Promise.allSettled([
        adminApi.getBanProposals({ page: 0, size: 50 }),
        adminApi.getAccounts({ page: 0, size: 100 }),
      ]);
      if (!mountedRef.current || reqId !== reqSeqRef.current) return;

      if (auditRes.status === 'rejected') {
        if (hasCached && !force) {
          return;
        }
        const err = auditRes.reason;
        setLoadError(
          err?.response?.data?.message || err?.message || 'Không thể tải danh sách đề xuất khóa tài khoản.'
        );
      }

      const rawLogs =
        auditRes.status === 'fulfilled'
          ? Array.isArray(auditRes.value)
            ? auditRes.value
            : auditRes.value?.content || []
          : [];

      const rawAccounts =
        accountsRes.status === 'fulfilled'
          ? Array.isArray(accountsRes.value)
            ? accountsRes.value
            : accountsRes.value?.content || []
          : [];

      const accountMap = new Map();
      rawAccounts.forEach((acc) => {
        if (acc.accountId) {
          accountMap.set(String(acc.accountId), acc);
        }
      });

      // Nếu tài khoản đề xuất không nằm trong trang đầu của /api/admin/accounts, tra cứu trực tiếp /ban-suggestions/{accountId}
      const missingTargetIds = [
        ...new Set(
          rawLogs
            .map((log) => String(log.targetId || '').trim())
            .filter((tid) => tid && !accountMap.has(tid)),
        ),
      ];
      const suggestionStateMap = new Map();
      if (missingTargetIds.length > 0 && typeof adminApi.getBanSuggestionState === 'function') {
        const states = await Promise.allSettled(
          missingTargetIds.map((tid) => adminApi.getBanSuggestionState(tid)),
        );
        if (!mountedRef.current || reqId !== reqSeqRef.current) return;
        states.forEach((entry, idx) => {
          if (entry.status === 'fulfilled' && entry.value) {
            suggestionStateMap.set(missingTargetIds[idx], entry.value);
          }
        });
      }

      const mapped = rawLogs.map((log) => {
        const detailObj = typeof log.detail === 'object' && log.detail !== null ? log.detail : {};
        const targetId = String(log.targetId || '');
        const matchedAccount = accountMap.get(targetId);
        const suggestionState = suggestionStateMap.get(targetId);

        const isBanned =
          matchedAccount?.status === 'BANNED' || matchedAccount?.status === 'LOCKED';
        const isDismissed =
          typeof matchedAccount?.banSuggestionDismissed === 'boolean'
            ? matchedAccount.banSuggestionDismissed
            : Boolean(suggestionState?.dismissed);

        let status = 'PENDING';
        if (isBanned) {
          status = 'BANNED';
        } else if (isDismissed) {
          status = 'DISMISSED';
        }

        const orgName =
          matchedAccount?.fullName ||
          detailObj.organizationDisplayName ||
          (matchedAccount?.email ? matchedAccount.email.split('@')[0] : `Tổ chức #${targetId.slice(0, 8).toUpperCase()}`);

        return {
          id: String(log.id),
          targetId,
          targetType: log.targetType || 'ORGANIZATION_ACCOUNT',
          orgName,
          orgEmail: matchedAccount?.email || '—',
          orgPhone: matchedAccount?.phone || '—',
          orgRole: matchedAccount?.role || 'ORGANIZATION',
          accountId: matchedAccount?.accountId || targetId,
          moderatorName: log.actorName || (log.actorEmail ? log.actorEmail.split('@')[0] : 'Moderator'),
          moderatorEmail: log.actorEmail || '—',
          proposeReason: detailObj.reason || 'Vi phạm quy định cộng đồng nhiều lần',
          closedReportCount: detailObj.closedReportCount || 1,
          primaryReportId: detailObj.primaryReportId || null,
          createdAt: log.createdAt,
          banReasonOnAccount: matchedAccount?.banReason || null,
          status,
        };
      });

      if (auditRes.status === 'fulfilled') {
        cache?.write(BAN_PROPOSALS_CACHE_KEY, mapped);
        setLoadError('');
      }
      setProposals(mapped);

      const pendingCount = mapped.filter((p) => p.status === 'PENDING').length;
      if (typeof onPendingCountChangeRef.current === 'function') {
        onPendingCountChangeRef.current(pendingCount);
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== reqSeqRef.current) return;
      console.error('Lỗi tải danh sách đề xuất khóa:', err);
      if (!hasCached || force) {
        toastRef.current?.error?.('Không thể tải danh sách đề xuất khóa tài khoản.');
      }
    } finally {
      if (mountedRef.current && reqId === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [cache]);

  useEffect(() => {
    loadProposals();
  }, [loadProposals]);

  // Mở Drawer xem chi tiết đề xuất & Lịch sử vi phạm của tổ chức
  const handleInspectProposal = async (proposal) => {
    setSelectedProposal(proposal);
    setViolationHistory([]);
    setReportSnapshot(null);
    setHistoryLoading(true);

    try {
      const [detailRes, auditHistoryRes] = await Promise.allSettled([
        proposal.primaryReportId
          ? adminApi.getViolationReportDetail(proposal.primaryReportId)
          : Promise.resolve(null),
        adminApi.getOrganizationViolationAuditLogs(proposal.targetId),
      ]);

      const reportDetail = detailRes.status === 'fulfilled' ? detailRes.value : null;
      const auditHistory = auditHistoryRes.status === 'fulfilled' ? auditHistoryRes.value : [];

      if (reportDetail?.targetSnapshot) {
        setReportSnapshot(reportDetail.targetSnapshot);
      }

      // Ưu tiên lấy lịch sử từ reportDetail.organizationViolationHistory.actions nếu có,
      // nếu không (hoặc bổ sung) lấy từ AuditLog của hệ thống
      if (reportDetail?.organizationViolationHistory?.actions?.length > 0) {
        setViolationHistory(
          reportDetail.organizationViolationHistory.actions.map((item, idx) => ({
            id: `hist-${idx}`,
            action: item.action,
            targetType: item.targetType,
            targetId: item.targetId,
            reason: item.reason,
            date: item.date,
          }))
        );
      } else if (auditHistory.length > 0) {
        setViolationHistory(
          auditHistory.map((item) => ({
            id: item.id,
            action: item.actionType,
            targetType: item.targetType,
            targetId: item.targetId,
            reason: item.detail?.reason || 'Vi phạm quy chuẩn cộng đồng',
            date: item.createdAt,
            actorName: item.actorName,
          }))
        );
      }
    } catch (err) {
      console.warn('Không thể tải chi tiết lịch sử mở rộng:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  const closeBanModal = () => {
    banPreviewReqRef.current += 1;
    setBanModalTarget(null);
    setBanPreview(null);
    setBanPreviewLoading(false);
  };

  // Mở Modal xác nhận khóa tài khoản
  const handleOpenBanModal = async (proposal) => {
    const previewReqId = ++banPreviewReqRef.current;
    setBanModalTarget(proposal);
    setBanReason(
      `Khóa theo đề xuất của Moderator (${proposal.moderatorName}): ${proposal.proposeReason}`
    );
    setBanPreview(null);
    if (proposal?.accountId) {
      setBanPreviewLoading(true);
      try {
        const preview = await adminApi.getBanPreview(proposal.accountId);
        if (mountedRef.current && previewReqId === banPreviewReqRef.current) {
          setBanPreview(preview);
        }
      } catch {
        if (mountedRef.current && previewReqId === banPreviewReqRef.current) {
          setBanPreview(null);
        }
      } finally {
        if (mountedRef.current && previewReqId === banPreviewReqRef.current) {
          setBanPreviewLoading(false);
        }
      }
    } else {
      setBanPreviewLoading(false);
    }
  };

  // Thực thi gọi API POST /api/admin/accounts/{id}/ban
  const handleConfirmBan = async () => {
    if (!banModalTarget) return;
    if (banPreviewLoading || banPreview?.canBan === false) return;
    if (!banReason.trim()) {
      toast.warn('Vui lòng nhập lý do khóa tài khoản.');
      return;
    }

    try {
      setBanSubmitting(true);
      await adminApi.banAccount(banModalTarget.accountId, banReason.trim());
      toast.success(`Đã khóa tài khoản [${banModalTarget.orgName}] thành công!`);
      setBanModalTarget(null);
      setBanReason('');

      if (selectedProposal?.id === banModalTarget.id) {
        setSelectedProposal((prev) => (prev ? { ...prev, status: 'BANNED' } : null));
      }
      cacheActions?.invalidate(['admin:ban-proposals:', 'admin:accounts:', 'admin:audit-logs:', 'admin:dashboard:']);
      await loadProposals({ force: true });
    } catch (err) {
      console.error('Lỗi khi khóa tài khoản từ đề xuất:', err);
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          'Không thể khóa tài khoản. Vui lòng kiểm tra mã tài khoản tổ chức.'
      );
    } finally {
      setBanSubmitting(false);
    }
  };

  // Thực thi Bỏ qua đề xuất (B15 / W22: lưu bền vững trên BE qua POST /ban-suggestions/{accountId}/dismiss)
  const handleDismissProposal = async (proposal) => {
    const accountId = proposal?.accountId || proposal?.targetId;
    if (!accountId || dismissingId === proposal.id) return;
    setDismissingId(proposal.id);
    try {
      const dismissFn =
        typeof adminApi.dismissBanSuggestion === 'function'
          ? adminApi.dismissBanSuggestion
          : adminApi.dismissBanProposal;
      await dismissFn(accountId);
      toast.info(`Đã bỏ qua đề xuất khóa đối với [${proposal.orgName}].`);

      if (selectedProposal?.id === proposal.id) {
        setSelectedProposal((prev) => (prev ? { ...prev, status: 'DISMISSED' } : null));
      }
      cacheActions?.invalidate(['admin:ban-proposals:', 'admin:accounts:']);
      await loadProposals({ force: true });
    } catch (err) {
      console.error('Lỗi khi bỏ qua đề xuất khóa:', err);
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          'Không thể bỏ qua đề xuất khóa tài khoản. Vui lòng thử lại.',
      );
    } finally {
      if (mountedRef.current) setDismissingId(null);
    }
  };

  // Đếm số lượng theo từng trạng thái
  const counts = {
    ALL: proposals.length,
    PENDING: proposals.filter((p) => p.status === 'PENDING').length,
    BANNED: proposals.filter((p) => p.status === 'BANNED').length,
    DISMISSED: proposals.filter((p) => p.status === 'DISMISSED').length,
  };

  const filteredProposals = proposals.filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const matchOrg = p.orgName.toLowerCase().includes(q);
      const matchId = p.targetId.toLowerCase().includes(q);
      const matchMod = p.moderatorName.toLowerCase().includes(q);
      const matchReason = p.proposeReason.toLowerCase().includes(q);
      if (!matchOrg && !matchId && !matchMod && !matchReason) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header & Bộ lọc */}
      <div className="bg-white p-5 rounded-2xl border border-[#DDE5D9] shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#DDE5D9] pb-4">

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 bg-[#F6F9F4] p-1 rounded-xl border border-[#DDE5D9]">
            {[
              { id: 'PENDING', label: 'Chờ xử lý', count: counts.PENDING },
              { id: 'BANNED', label: 'Đã khóa', count: counts.BANNED },
              { id: 'DISMISSED', label: 'Đã bỏ qua', count: counts.DISMISSED },
              { id: 'ALL', label: 'Tất cả', count: counts.ALL },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#006B2C] text-white shadow-2xs'
                    : 'text-[#5B6776] hover:bg-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === tab.id
                      ? 'bg-white/20 text-white'
                      : tab.id === 'PENDING' && tab.count > 0
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-[#DDE5D9] text-[#5B6776]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Thanh tìm kiếm & Làm mới */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[#5B6776] text-[18px]">
              search
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm theo tên tổ chức, mã ID, nhân viên đề xuất hoặc lý do..."
              className="w-full min-h-[42px] pl-9 pr-4 py-2 text-base sm:text-xs rounded-xl border border-[#76857D] bg-[#F6F9F4] text-[#1F2A37] placeholder:text-[#5B6776] hover:border-[#006B2C] focus:outline-none focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20 focus:bg-white transition-colors"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadProposals({ force: true })}
            className="gap-1.5 whitespace-nowrap"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">refresh</span>
            <span>Làm mới danh sách</span>
          </Button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C] flex items-center justify-between gap-3"
        >
          <span>{loadError}</span>
          <Button
            type="button"
            variant="danger-outline"
            size="sm"
            onClick={() => loadProposals({ force: true })}
          >
            Thử lại
          </Button>
        </div>
      )}

      {/* Bảng Danh sách Đề xuất khóa */}
      <div
        className={`bg-white border border-[#DDE5D9] rounded-2xl overflow-hidden shadow-xs transition-opacity duration-150 ${
          loading && proposals.length > 0 ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F6F9F4] border-b border-[#DDE5D9] text-[11px] font-bold text-[#5B6776] tracking-wider">
                <th className="py-3.5 px-4 whitespace-nowrap w-[18%]">Tổ chức</th>
                <th className="py-3.5 px-4 whitespace-nowrap w-[15%]">Nhân viên đề xuất</th>
                <th className="py-3.5 px-4 whitespace-nowrap w-[21%]">Lý do đề xuất</th>
                <th className="py-3.5 px-4 whitespace-nowrap text-center w-[8%]">Số báo cáo</th>
                <th className="py-3.5 px-4 whitespace-nowrap w-[12%]">Thời gian</th>
                <th className="py-3.5 px-4 whitespace-nowrap w-[10%]">Trạng thái</th>
                <th className="py-3.5 px-6 text-center whitespace-nowrap w-[16%]">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE5D9]">
              {loading && proposals.length === 0 && (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-[#5B6776]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Spinner size="lg" />
                      <span>Đang tải danh sách đề xuất khóa từ hệ thống...</span>
                    </div>
                  </td>
                </tr>
              )}

              {!(loading && proposals.length === 0) && filteredProposals.length === 0 && (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-[#5B6776]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <span className="material-symbols-outlined text-3xl text-[#006B2C]/60">
                        verified_user
                      </span>
                      <span className="font-semibold text-[#1F2A37]">
                        Không có đề xuất khóa tài khoản nào trong mục này
                      </span>
                    </div>
                  </td>
                </tr>
              )}

              {!(loading && proposals.length === 0) &&
                filteredProposals.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#F6F9F4]/80 transition-colors"
                  >
                    {/* Tổ chức */}
                    <td className="py-3.5 px-4 font-bold text-[#1F2A37] whitespace-nowrap overflow-hidden text-ellipsis" title={item.orgName}>
                      {item.orgName}
                    </td>

                    {/* Moderator đề xuất */}
                    <td className="py-3.5 px-4 font-semibold text-[#1F2A37] whitespace-nowrap overflow-hidden text-ellipsis" title={item.moderatorName}>
                      {item.moderatorName}
                    </td>

                    {/* Lý do */}
                    <td className="py-3.5 px-4 text-[#5B6776] whitespace-nowrap overflow-hidden text-ellipsis" title={item.proposeReason}>
                      {item.proposeReason}
                    </td>

                    {/* Số báo cáo */}
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]">
                        {item.closedReportCount}
                      </span>
                    </td>

                    {/* Thời gian */}
                    <td className="py-3.5 px-4 text-[#5B6776] whitespace-nowrap">
                      {item.createdAt ? formatDateTime(item.createdAt) : '—'}
                    </td>

                    {/* Trạng thái */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {item.status === 'PENDING' && (
                        <Badge variant="warning">Chờ xử lý</Badge>
                      )}
                      {item.status === 'BANNED' && (
                        <Badge variant="error">Đã khóa</Badge>
                      )}
                      {item.status === 'DISMISSED' && (
                        <Badge variant="neutral">Đã bỏ qua</Badge>
                      )}
                    </td>

                    {/* Thao tác */}
                    <td className="py-3.5 px-6 text-right align-middle whitespace-nowrap">
                      <TableActionButton
                        action="view"
                        onClick={() => handleInspectProposal(item)}
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ================= DRAWER / MODAL XEM CHI TIẾT & LỊCH SỬ VI PHẠM ================= */}
      {selectedProposal && (() => {
        const drawerNode = (
        <div
          className="fixed inset-0 !m-0 z-[60] bg-black/40 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedProposal(null)}
        >
          <div
            role="region"
            aria-label="Chi tiết hồ sơ đề xuất khóa tài khoản"
            className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-[#DDE5D9] flex flex-col justify-between overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 space-y-6">
              {/* Drawer Header */}
              <div className="flex items-start justify-between border-b border-[#DDE5D9] pb-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-[#DC2626]">
                    Hồ sơ đề xuất khóa tài khoản
                  </span>
                  <h3 className="text-lg font-extrabold text-[#1F2A37] font-heading mt-0.5">
                    {selectedProposal.orgName}
                  </h3>
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                    <div className="px-3 py-2 rounded-xl border border-[#DDE5D9] bg-[#F6F9F4]">
                      <div className="text-[10px] tracking-wide text-[#5B6776] font-semibold">Loại đối tượng</div>
                      <div className="font-semibold text-[#1F2A37]">{TARGET_TYPE_LABEL[selectedProposal.targetType] || selectedProposal.targetType}</div>
                    </div>
                    <div className="px-3 py-2 rounded-xl border border-[#DDE5D9] bg-[#F6F9F4]">
                      <div className="text-[10px] tracking-wide text-[#5B6776] font-semibold">Email</div>
                      <div className="font-mono text-[#1F2A37] break-all">{selectedProposal.orgEmail}</div>
                    </div>
                    <div className="px-3 py-2 rounded-xl border border-[#DDE5D9] bg-[#F6F9F4]">
                      <div className="text-[10px] tracking-wide text-[#5B6776] font-semibold">Số điện thoại</div>
                      <div className="font-mono text-[#1F2A37]">{selectedProposal.orgPhone}</div>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => setSelectedProposal(null)}
                  className="w-8 h-8 rounded-xl border border-[#DDE5D9] flex items-center justify-center text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4] cursor-pointer shrink-0"
                >
                  ✕
                </button>
              </div>

              {/* Thông tin Đề xuất từ Moderator */}
              <div className="p-4 rounded-2xl bg-[#FEF2F2]/60 border border-[#FECACA] space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#DC2626] flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px]">report</span>
                    <span>Kiến nghị từ nhân viên: {selectedProposal.moderatorName}{selectedProposal.moderatorEmail !== "—" ? ` (${selectedProposal.moderatorEmail})` : ""}</span>
                  </span>
                  <span className="text-[#5B6776]">
                    {selectedProposal.createdAt ? formatDateTime(selectedProposal.createdAt) : '—'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-[#FECACA] text-[#1F2A37]">
                  <span className="text-[#5B6776] block text-[11px] mb-0.5">Lý do đề xuất khóa:</span>
                  <strong className="text-xs">"{selectedProposal.proposeReason}"</strong>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#5B6776]">
                  <span>Số báo cáo từ thành viên trong đợt này: <strong>{selectedProposal.closedReportCount} báo cáo</strong></span>
                </div>
              </div>

              {/* Thông tin Snapshot Tổ chức (nếu có) */}
              {reportSnapshot && (
                <div className="p-4 rounded-2xl bg-[#F6F9F4] border border-[#DDE5D9] space-y-2 text-xs">
                  <div className="font-bold text-[#1F2A37]">Thông tin Hồ sơ Tổ chức / Nội dung</div>
                  {reportSnapshot.organizationLegalName && (
                    <div>Tên pháp lý: <strong>{reportSnapshot.organizationLegalName}</strong></div>
                  )}
                  {reportSnapshot.organizationDescription && (
                    <div className="text-[#5B6776]">{reportSnapshot.organizationDescription}</div>
                  )}
                </div>
              )}

              {/* Khối Lịch sử vi phạm của Tổ chức */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold tracking-wider text-[#1F2A37]">
                    Lịch sử bị xử lý vi phạm ({violationHistory.length})
                  </h4>
                  <span className="text-[11px] text-[#5B6776]">
                    Trích xuất từ Nhật ký kiểm duyệt
                  </span>
                </div>

                {historyLoading ? (
                  <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-xs text-[#5B6776] bg-[#F6F9F4] rounded-xl border border-[#DDE5D9]">
                    <Spinner size="md" />
                    <span>Đang tải lịch sử vi phạm...</span>
                  </div>
                ) : violationHistory.length === 0 ? (
                  <div className="p-4 text-xs text-[#5B6776] bg-[#F6F9F4] rounded-xl border border-[#DDE5D9]">
                    Chỉ ghi nhận lần đề xuất khóa hiện tại ({selectedProposal.proposeReason}).
                  </div>
                ) : (
                  <div className="divide-y divide-[#DDE5D9] border border-[#DDE5D9] rounded-2xl overflow-hidden text-xs">
                    {violationHistory.map((h, i) => (
                      <div key={h.id || i} className="p-3.5 bg-white space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#1F2A37]">
                            {VIOLATION_ACTION_LABEL[h.action] || h.action}
                          </span>
                          <span className="text-[11px] text-[#5B6776]">
                            {h.date ? formatDateTime(h.date) : '—'}
                          </span>
                        </div>
                        <p className="text-[#5B6776]">
                          Lý do: <span>"{h.reason}"</span>
                        </p>
                        {h.actorName && (
                          <div className="text-[11px] text-[#5B6776]">
                            Người xử lý: {h.actorName}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-5 border-t border-[#DDE5D9] bg-[#F6F9F4] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setSelectedProposal(null)}
                className="px-4 py-2.5 rounded-xl border border-[#DDE5D9] bg-white text-xs font-bold text-[#5B6776] hover:bg-[#F6F9F4] cursor-pointer"
              >
                Đóng
              </button>

              {selectedProposal.status === 'PENDING' && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={dismissingId === selectedProposal.id}
                    disabled={dismissingId === selectedProposal.id}
                    onClick={() => setDismissConfirmTarget(selectedProposal)}
                  >
                    Bỏ qua đề xuất
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => handleOpenBanModal(selectedProposal)}
                  >
                    Khóa tài khoản ngay
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
        );
        return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
      })()}

      {/* ================= MODAL XÁC NHẬN KHÓA TÀI KHOẢN ================= */}
      <Modal
        isOpen={Boolean(banModalTarget)}
        onClose={closeBanModal}
        title="Xác nhận khóa tài khoản tổ chức?"
        size="sm"
        preventClose={banSubmitting}
      >
        {banModalTarget && (() => {
          const previewEffects = Array.isArray(banPreview?.effects) ? banPreview.effects : [];
          const previewMessage =
            banPreview?.message || (banPreview?.canBan === false ? 'Không thể khóa tài khoản này.' : '');
          return (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FEF3F2] text-[#D92D20] flex items-center justify-center shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined">lock</span>
                </div>
                <p className="text-xs text-[#5B6776]">
                  Tổ chức: <strong className="text-[#1F2A37]">{banModalTarget.orgName}</strong>
                </p>
              </div>

              <div
                className={`p-3 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
                  banPreview?.canBan === false
                    ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                }`}
              >
                <p>
                  Khi bị khóa, tài khoản sẽ bị đăng xuất khỏi mọi thiết bị ngay lập tức và không thể tiếp tục hoạt động trên nền tảng.
                </p>
                {banPreviewLoading ? (
                  <p className="font-semibold">Đang kiểm tra báo cáo và lượt quyên góp liên quan...</p>
                ) : banPreview ? (
                  (previewMessage || previewEffects.length > 0) && (
                    <div className="space-y-1">
                      {previewMessage && <p className="font-semibold">{previewMessage}</p>}
                      {previewEffects.length > 0 && (
                        <ul className="list-disc pl-4 space-y-0.5">
                          {previewEffects.map((effect) => (
                            <li key={effect}>{effect}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                ) : (
                  <p className="font-semibold">
                    Các báo cáo đang chờ liên quan đến tổ chức sẽ được đóng tự động và các lượt quyên góp chờ lấy sẽ chuyển sang trạng thái tạm giữ.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ban-proposal-reason" className="block text-xs font-bold text-[#1F2A37] mb-1.5">
                  Lý do khóa tài khoản <span className="text-[#D92D20]">*</span>
                </label>
                <textarea
                  id="ban-proposal-reason"
                  rows="3"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Nhập lý do khóa tài khoản..."
                  className="w-full p-3 text-base sm:text-sm rounded-xl border border-[#76857D] text-[#1F2A37] placeholder:text-[#5B6776] focus:outline-none focus:border-[#D92D20] focus:ring-2 focus:ring-[#D92D20]/20 resize-none"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={banSubmitting}
                  onClick={closeBanModal}
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={banSubmitting}
                  disabled={banSubmitting || banPreviewLoading || banPreview?.canBan === false || !banReason.trim()}
                  onClick={handleConfirmBan}
                >
                  {banSubmitting ? 'Đang khóa...' : 'Xác nhận Khóa'}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(dismissConfirmTarget)}
        onClose={() => {
          if (dismissingId) return;
          setDismissConfirmTarget(null);
        }}
        onConfirm={async () => {
          if (!dismissConfirmTarget) return;
          try {
            await handleDismissProposal(dismissConfirmTarget);
          } finally {
            setDismissConfirmTarget(null);
          }
        }}
        variant="danger"
        title="Xác nhận bỏ qua đề xuất khóa?"
        description="Đề xuất khóa từ nhân viên kiểm duyệt sẽ bị đánh dấu bỏ qua và không thể hoàn tác."
        confirmLabel="Bỏ qua đề xuất"
        loading={Boolean(dismissConfirmTarget && dismissingId === dismissConfirmTarget.id)}
      />
    </div>
  );
}
