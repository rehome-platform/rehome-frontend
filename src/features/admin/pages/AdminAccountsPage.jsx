import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import { Modal, Button, ConfirmDialog } from '../../../components/common/index.js';
import AdminAccountsView from '../components/AdminAccountsView.jsx';
import adminApi from '../services/adminApi.js';
import useAdminPeriod from '../hooks/useAdminPeriod.js';
import {
  DEFAULT_STALE_TIME_MS,
  useAdminCache,
  useAdminCacheActions,
} from '../hooks/useAdminQuery.jsx';

const PAGE_SIZE = 50;

/**
 * Trang Quản lý Tài khoản Admin (/admin/users)
 * Kết nối Real Data với Backend (API 135: GET /api/admin/accounts, API 136: ban, API 137: unban)
 * Đồng thời hiển thị danh sách Đề xuất khóa tài khoản tổ chức từ Moderator (PROPOSE_BAN - Bước 5 Luồng Báo cáo vi phạm)
 */
export default function AdminAccountsPage() {
  const { onLogAction } = useOutletContext() || {};
  const { user } = useAuth();
  const toast = useToast();
  const cache = useAdminCache();
  const cacheActions = useAdminCacheActions();

  // Phân trang thật theo API 135 (BE trả totalElements/totalPages đúng tổng số tài khoản, không phải
  // số viết cứng từ bản thiết kế mẫu); đổi trang thì tải lại đúng trang đó từ server.
  const [page, setPage] = useState(0);

  // Lọc theo ngày tạo tài khoản; mặc định "Toàn thời gian" để không ẩn tài khoản cũ khi mới vào trang.
  const dateFilter = useAdminPeriod('ALL');
  const { activeRange: dateRange, dateError } = dateFilter;

  const accountsCacheKey = `admin:accounts:${page}:${dateRange.apiFrom || ''}:${dateRange.apiTo || ''}`;
  const initialCached = cache?.read(accountsCacheKey)?.data || null;

  const [remoteAccounts, setRemoteAccounts] = useState(() => initialCached?.mappedAccounts ?? []);
  const [banProposals, setBanProposals] = useState(() => initialCached?.banProposals ?? []);
  const [processingProposalId, setProcessingProposalId] = useState(null);
  const [dismissingProposalId, setDismissingProposalId] = useState(null);
  const [dismissConfirmProposal, setDismissConfirmProposal] = useState(null);
  const [confirmProposal, setConfirmProposal] = useState(null);
  const [proposalBanReason, setProposalBanReason] = useState('');

  const [totalElements, setTotalElements] = useState(() => initialCached?.totalElements ?? 0);
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages ?? 1);
  const [accountsLoading, setAccountsLoading] = useState(() => !initialCached);

  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const prevRangeRef = useRef({ from: dateRange.apiFrom, to: dateRange.apiTo });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchAccountsAndProposals = useCallback(async ({ force = false } = {}) => {
    if (dateError) {
      setAccountsLoading(false);
      return;
    }

    const cachedEntry = cache?.read(accountsCacheKey) || null;
    if (!force && cachedEntry && cache.isFresh(cachedEntry, DEFAULT_STALE_TIME_MS)) {
      const payload = cachedEntry.data;
      setRemoteAccounts(payload.mappedAccounts ?? []);
      setTotalElements(payload.totalElements ?? 0);
      setTotalPages(payload.totalPages ?? 1);
      setBanProposals(payload.banProposals ?? []);
      setAccountsLoading(false);
      return;
    }

    const reqId = ++reqSeqRef.current;
    const hasCached = Boolean(cachedEntry?.data);
    if (hasCached) {
      const payload = cachedEntry.data;
      setRemoteAccounts(payload.mappedAccounts ?? []);
      setTotalElements(payload.totalElements ?? 0);
      setTotalPages(payload.totalPages ?? 1);
      setBanProposals(payload.banProposals ?? []);
      setAccountsLoading(false);
    } else {
      setAccountsLoading(true);
    }

    let rawAccounts = [];
    let rawLogs = [];
    let pageTotalElements = 0;
    let pageTotalPages = 1;
    let accountsFetchSucceeded = false;

    try {
      const res = await adminApi.getAccounts({
        page,
        size: PAGE_SIZE,
        from: dateRange.apiFrom,
        to: dateRange.apiTo,
      });
      if (!mountedRef.current || reqId !== reqSeqRef.current) return;
      rawAccounts = Array.isArray(res) ? res : res?.content || res?.result?.content || [];
      pageTotalElements = res?.totalElements ?? rawAccounts.length;
      pageTotalPages = res?.totalPages ?? 1;
      accountsFetchSucceeded = true;
    } catch (err) {
      console.warn('Lỗi gọi API accounts:', err);
    } finally {
      if (mountedRef.current && reqId === reqSeqRef.current) {
        setAccountsLoading(false);
      }
    }

    if (!accountsFetchSucceeded && hasCached && !force) {
      return;
    }

    try {
      if (typeof adminApi.getAuditLogs === 'function') {
        const logRes = await adminApi.getAuditLogs({ page: 0, size: 100 });
        if (!mountedRef.current || reqId !== reqSeqRef.current) return;
        rawLogs = Array.isArray(logRes) ? logRes : logRes?.content || logRes?.result?.content || [];
      }
    } catch (err) {
      console.warn('Lỗi gọi API audit-logs cho đề xuất khóa:', err);
    }

    if (!mountedRef.current || reqId !== reqSeqRef.current) return;

    // Gom lịch sử vi phạm theo targetId / accountId từ AuditLog
    const violationHistoryByTarget = {};
    rawLogs.forEach((log) => {
      if (!log?.targetId || typeof log.actionType !== 'string') return;
      if (
        log.actionType.startsWith('VIOLATION_RESOLVE_') ||
        log.actionType === 'BAN_ACCOUNT' ||
        log.actionType === 'UNBAN_ACCOUNT'
      ) {
        if (!violationHistoryByTarget[log.targetId]) {
          violationHistoryByTarget[log.targetId] = [];
        }
        const reason =
          (typeof log.detail === 'object' && log.detail?.reason) ||
          (typeof log.detail === 'string' ? log.detail : 'Ghi nhận xử lý vi phạm');
        const actionLabel =
          log.actionType === 'VIOLATION_RESOLVE_PROPOSE_BAN' || log.actionType === 'BAN_ACCOUNT'
            ? 'Khóa'
            : 'Cảnh cáo / Xử lý';
        violationHistoryByTarget[log.targetId].push({
          date: log.createdAt ? new Date(log.createdAt).toLocaleString('vi-VN') : '—',
          action: actionLabel,
          actor: log.actorName || log.actorEmail || 'Moderator',
          reason,
          rawActionType: log.actionType,
        });
      }
    });

    const mappedAccounts = rawAccounts.map((acc, idx) => {
      const roleStr = String(acc.role || '').toUpperCase();
      let roleLabel = 'Member';
      if (roleStr.includes('MODERATOR') || roleStr.includes('STAFF')) {
        roleLabel = 'Moderator';
      } else if (roleStr.includes('ORG')) {
        roleLabel = 'Organizer';
      } else if (roleStr.includes('ADMIN')) {
        roleLabel = 'Admin';
      }

      const name = acc.fullName || (acc.email ? acc.email.split('@')[0] : `User-${idx + 1}`);
      const initials =
        name
          .split(' ')
          .filter(Boolean)
          .map((w) => w[0])
          .slice(-2)
          .join('')
          .toUpperCase() || 'US';

      const isBanned = acc.status === 'BANNED' || acc.status === 'LOCKED';
      const accountId = acc.accountId || `USR-${idx + 101}`;
      const auditHistory = violationHistoryByTarget[accountId] || [];

      const initialHistory = acc.banReason
        ? [
            {
              date: new Date().toLocaleDateString('vi-VN'),
              action: 'Khóa',
              actor: 'Hệ thống / Admin',
              reason: acc.banReason,
            },
            ...auditHistory,
          ]
        : auditHistory;

      return {
        id: accountId,
        code: acc.code || (acc.accountId ? String(acc.accountId).slice(0, 6) : String(849100 + idx)),
        name,
        initials,
        email: acc.email || '',
        phone: acc.phone || '—',
        role: roleLabel,
        createdAt: acc.createdAt ? new Date(acc.createdAt).toLocaleDateString('vi-VN') : '—',
        status: isBanned ? 'LOCKED' : 'ACTIVE',
        banSuggestionDismissed: Boolean(acc.banSuggestionDismissed),
        banSuggestionDismissedAt: acc.banSuggestionDismissedAt || null,
        history: initialHistory,
      };
    });

    const proposeBanLogs = rawLogs.filter((log) => log.actionType === 'VIOLATION_RESOLVE_PROPOSE_BAN');
    const accountById = new Map(mappedAccounts.map((acc) => [String(acc.id), acc]));
    const missingTargetIds = [
      ...new Set(
        proposeBanLogs
          .map((log) => String(log.targetId || '').trim())
          .filter((tid) => tid && !accountById.has(tid)),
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

    // Lọc danh sách các đề xuất khóa từ Moderator (VIOLATION_RESOLVE_PROPOSE_BAN)
    const proposals = proposeBanLogs.map((log, idx) => {
      const targetId = String(log.targetId || '');
      const matchedAccount = accountById.get(targetId);
      const suggestionState = suggestionStateMap.get(targetId);
      const isDismissed = matchedAccount
        ? Boolean(matchedAccount.banSuggestionDismissed)
        : Boolean(suggestionState?.dismissed);
      const reason =
        (typeof log.detail === 'object' && log.detail?.reason) ||
        'Vi phạm nghiêm trọng quy định cộng đồng';
      const closedReportCount =
        (typeof log.detail === 'object' && log.detail?.closedReportCount) || 1;
      const pastViolations = (violationHistoryByTarget[log.targetId] || []).length;

      return {
        id: log.id || `PROP-${idx}`,
        targetId: log.targetId,
        targetName: matchedAccount?.name || `Tổ chức #${String(log.targetId).slice(0, 8)}`,
        targetEmail: matchedAccount?.email || '',
        accountStatus: matchedAccount?.status || 'ACTIVE',
        isDismissed,
        actorName: log.actorName || log.actorEmail || 'Moderator',
        createdAt: log.createdAt ? new Date(log.createdAt).toLocaleString('vi-VN') : '—',
        reason,
        closedReportCount,
        pastViolations,
      };
    });

    setRemoteAccounts(mappedAccounts);
    setTotalElements(pageTotalElements);
    setTotalPages(pageTotalPages);
    setBanProposals(proposals);

    if (accountsFetchSucceeded && cache) {
      cache.write(accountsCacheKey, {
        mappedAccounts,
        totalElements: pageTotalElements,
        totalPages: pageTotalPages,
        banProposals: proposals,
      });
    }
  }, [cache, accountsCacheKey, page, dateRange.apiFrom, dateRange.apiTo, dateError]);

  useEffect(() => {
    if (
      prevRangeRef.current.from !== dateRange.apiFrom ||
      prevRangeRef.current.to !== dateRange.apiTo
    ) {
      prevRangeRef.current = { from: dateRange.apiFrom, to: dateRange.apiTo };
      if (page !== 0) {
        setPage(0);
        return;
      }
    }
    fetchAccountsAndProposals();
  }, [dateRange.apiFrom, dateRange.apiTo, page, fetchAccountsAndProposals]);

  const handleBanAccount = async (accountId, reason) => {
    try {
      await adminApi.banAccount(accountId, reason);
      toast.success('Đã khóa tài khoản thành công.');
      cacheActions?.invalidate(['admin:accounts:', 'admin:ban-proposals:', 'admin:audit-logs:', 'admin:dashboard:']);
      await fetchAccountsAndProposals({ force: true });
    } catch (err) {
      console.warn('Lỗi khi khóa tài khoản:', err);
      const msg = err.response?.data?.message || err.message || 'Không thể khóa tài khoản.';
      toast.error(`Khóa tài khoản thất bại: ${msg}`);
      throw err;
    }
  };

  const handleUnbanAccount = async (accountId) => {
    try {
      await adminApi.unbanAccount(accountId);
      toast.success('Đã mở khóa tài khoản thành công.');
      cacheActions?.invalidate(['admin:accounts:', 'admin:ban-proposals:', 'admin:audit-logs:', 'admin:dashboard:']);
      await fetchAccountsAndProposals({ force: true });
    } catch (err) {
      console.warn('Lỗi khi mở khóa tài khoản:', err);
      const msg = err.response?.data?.message || err.message || 'Không thể mở khóa tài khoản.';
      toast.error(`Mở khóa thất bại: ${msg}`);
      throw err;
    }
  };

  const openConfirmProposalModal = (proposal) => {
    if (!proposal?.targetId) return;
    setConfirmProposal(proposal);
    setProposalBanReason(`Khóa theo đề xuất của Moderator (${proposal.actorName}): ${proposal.reason}`);
  };

  const handleApproveProposal = async () => {
    const proposal = confirmProposal;
    if (!proposal?.targetId || processingProposalId === proposal.id) return;
    const trimmedReason = proposalBanReason.trim();
    if (!trimmedReason) {
      toast.warn('Vui lòng nhập lý do khóa tài khoản.');
      return;
    }
    setProcessingProposalId(proposal.id);
    try {
      await adminApi.banAccount(proposal.targetId, trimmedReason);
      setConfirmProposal(null);
      setProposalBanReason('');
      toast.success(`Đã khóa tài khoản "${proposal.targetName}" theo đề xuất.`);
      if (onLogAction) {
        onLogAction({
          time: new Date().toLocaleString('vi-VN'),
          user: user?.fullName || 'Admin',
          role: 'Admin',
          action: `Khóa tài khoản Tổ chức "${proposal.targetName}" theo đề xuất khóa tài khoản`,
        });
      }
      cacheActions?.invalidate(['admin:accounts:', 'admin:ban-proposals:', 'admin:audit-logs:', 'admin:dashboard:']);
      await fetchAccountsAndProposals({ force: true });
    } catch (err) {
      console.warn('Lỗi khi khóa tài khoản theo đề xuất:', err);
      const msg = err.response?.data?.message || err.message || 'Không thể khóa tài khoản theo đề xuất.';
      toast.error(`Khóa tài khoản thất bại: ${msg}`);
    } finally {
      setProcessingProposalId(null);
    }
  };

  const handleDismissProposal = async (proposal) => {
    if (!proposal?.targetId || dismissingProposalId === proposal.id) return;
    setDismissingProposalId(proposal.id);
    try {
      const dismissFn =
        typeof adminApi.dismissBanSuggestion === 'function'
          ? adminApi.dismissBanSuggestion
          : adminApi.dismissBanProposal;
      await dismissFn(proposal.targetId);
      setBanProposals((prev) =>
        prev.map((p) => (p.targetId === proposal.targetId ? { ...p, isDismissed: true } : p)),
      );
      toast.info(`Đã bỏ qua đề xuất khóa đối với "${proposal.targetName}".`);
      cacheActions?.invalidate(['admin:accounts:', 'admin:ban-proposals:']);
      await fetchAccountsAndProposals({ force: true });
    } catch (err) {
      console.warn('Lỗi khi bỏ qua đề xuất khóa:', err);
      const msg = err.response?.data?.message || err.message || 'Không thể bỏ qua đề xuất khóa tài khoản.';
      toast.error(msg);
    } finally {
      if (mountedRef.current) setDismissingProposalId(null);
    }
  };

  const activeProposals = banProposals.filter(
    (p) => !p.isDismissed && p.accountStatus !== 'LOCKED'
  );

  return (
    <div className="space-y-6">
      {activeProposals.length > 0 && (
        <div className="bg-[#FFF5F5] border border-[#FECACA] rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#FECACA]/70 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[#DC2626] text-xl">
                gavel
              </span>
              <div>
                <h2 className="text-sm font-bold text-[#991B1B] font-heading">
                  Đề xuất khóa tài khoản từ Moderator (PROPOSE_BAN)
                </h2>
                <p className="text-xs text-[#B91C1C]">
                  Moderator đã kiểm duyệt báo cáo vi phạm và đề xuất Admin xem xét khóa các tài khoản tổ chức dưới đây.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-[#DC2626] text-white">
              {activeProposals.length} đề xuất chờ duyệt
            </span>
          </div>

          <div className="space-y-3">
            {activeProposals.map((proposal) => (
              <div
                key={proposal.id}
                className="bg-white rounded-xl border border-[#FECACA] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-[#1F2A37]">
                      {proposal.targetName}
                    </span>
                    {proposal.targetEmail && (
                      <span className="font-mono text-[#5B6776]">
                        ({proposal.targetEmail})
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#DC2626] font-bold text-[11px]">
                      {proposal.closedReportCount} báo cáo gom nhóm
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#F6F9F4] border border-[#DDE5D9] text-[#5B6776] font-semibold text-[11px]">
                      {proposal.pastViolations} lần ghi nhận vi phạm
                    </span>
                  </div>
                  <p className="text-[#5B6776]">
                    Lý do đề xuất:{' '}
                    <strong className="text-[#1F2A37] italic">"{proposal.reason}"</strong>
                  </p>
                  <p className="text-[11px] text-[#5B6776]">
                    Đề xuất bởi: <strong className="text-[#5B6776]">{proposal.actorName}</strong> · Thời gian: {proposal.createdAt}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={dismissingProposalId === proposal.id}
                    disabled={processingProposalId === proposal.id || dismissingProposalId === proposal.id}
                    onClick={() => setDismissConfirmProposal(proposal)}
                  >
                    Bỏ qua đề xuất
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    loading={processingProposalId === proposal.id}
                    disabled={processingProposalId === proposal.id}
                    onClick={() => openConfirmProposalModal(proposal)}
                    className="gap-1.5"
                  >
                    {processingProposalId !== proposal.id && (
                      <span className="material-symbols-outlined text-sm" aria-hidden="true">lock</span>
                    )}
                    <span>
                      {processingProposalId === proposal.id ? 'Đang khóa...' : 'Khóa theo đề xuất'}
                    </span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <AdminAccountsView
        onLogAction={onLogAction}
        remoteAccounts={remoteAccounts}
        onBanAccount={handleBanAccount}
        onUnbanAccount={handleUnbanAccount}
        page={page}
        onPageChange={setPage}
        totalElements={totalElements}
        totalPages={totalPages}
        accountsLoading={accountsLoading}
        dateFilter={dateFilter}
        dateError={dateError}
      />

      <Modal
        isOpen={Boolean(confirmProposal)}
        onClose={() => { if (!processingProposalId) setConfirmProposal(null); }}
        title="Xác nhận khóa tài khoản theo đề xuất"
      >
        <div className="space-y-4 text-xs font-sans">
          <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] space-y-1">
            <p className="font-bold">
              Tài khoản bị khóa: {confirmProposal?.targetName}
            </p>
            <p className="leading-relaxed">
              Thao tác này sẽ tạm khóa quyền truy cập của tài khoản và ghi nhận vào nhật ký kiểm toán. Vui lòng kiểm tra kỹ lý do trước khi xác nhận.
            </p>
          </div>
          <div>
            <label htmlFor="proposal-ban-reason" className="block font-bold text-[#1F2A37] mb-1">
              Lý do khóa tài khoản <span className="text-[#D92D20]">*</span>
            </label>
            <textarea
              id="proposal-ban-reason"
              rows={3}
              disabled={Boolean(processingProposalId)}
              value={proposalBanReason}
              onChange={(e) => setProposalBanReason(e.target.value)}
              className="w-full p-2.5 text-base sm:text-sm border border-[#76857D] rounded-xl text-[#1F2A37] placeholder:text-[#5B6776] focus:outline-none focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20"
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-[#DDE5D9]">
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(processingProposalId)}
              onClick={() => setConfirmProposal(null)}
            >
              Hủy bỏ
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={Boolean(processingProposalId)}
              disabled={Boolean(processingProposalId) || !proposalBanReason.trim()}
              onClick={handleApproveProposal}
            >
              Xác nhận khóa tài khoản
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(dismissConfirmProposal)}
        onClose={() => {
          if (dismissingProposalId) return;
          setDismissConfirmProposal(null);
        }}
        onConfirm={async () => {
          if (!dismissConfirmProposal) return;
          try {
            await handleDismissProposal(dismissConfirmProposal);
          } finally {
            setDismissConfirmProposal(null);
          }
        }}
        variant="danger"
        title="Xác nhận bỏ qua đề xuất khóa?"
        description="Đề xuất khóa từ nhân viên kiểm duyệt sẽ bị đánh dấu bỏ qua và không thể hoàn tác."
        confirmLabel="Bỏ qua đề xuất"
        loading={Boolean(dismissConfirmProposal && dismissingProposalId === dismissConfirmProposal.id)}
      />
    </div>
  );
}
