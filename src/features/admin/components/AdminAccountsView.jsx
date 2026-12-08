import React, { useState, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import AdminPeriodFilter from './AdminPeriodFilter.jsx';
import { Button, ConfirmDialog, Spinner, TableActionButton } from '../../../components/common/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import adminApi from '../services/adminApi.js';

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

const FILTER_SELECT_CLASS =
  'w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-xl border border-[#76857D] bg-white text-[#1F2A37] font-medium outline-none hover:border-[#006B2C] focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20 transition-colors';

const PAGINATION_BTN_CLASS =
  'min-h-[40px] px-3.5 py-2 text-sm font-medium rounded-xl border border-[#76857D] bg-white text-[#1F2A37] hover:bg-[#F6F9F4] hover:border-[#006B2C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/30 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:border-[#76857D] transition-colors';

function getRoleMeta(role) {
  const normalized = String(role || '').trim().toUpperCase();
  if (normalized.includes('ORG') || normalized.includes('TỔ CHỨC')) {
    return {
      key: 'organizer',
      label: 'Tổ chức từ thiện',
      badge: 'bg-[#FFF3E0] text-[#9A3412]',
    };
  }
  if (normalized.includes('MODERATOR') || normalized.includes('STAFF')) {
    return {
      key: 'moderator',
      label: 'Nhân viên ký gửi',
      badge: 'bg-[#E0F2F1] text-[#005A52]',
    };
  }
  if (normalized.includes('ADMIN')) {
    return {
      key: 'admin',
      label: 'Quản trị viên',
      badge: 'bg-[#EEF2FF] text-[#3730A3]',
    };
  }
  return {
    key: 'member',
    label: 'Thành viên',
    badge: 'bg-[#E8F5E9] text-[#006B2C]',
  };
}

function getStatusMeta(status) {
  if (status === 'ACTIVE') {
    return {
      label: 'Hoạt động',
      badge: 'bg-[#E8F5E9] text-[#006B2C]',
      dot: 'bg-[#006B2C]',
    };
  }
  return {
    label: 'Bị khóa',
    badge: 'bg-[#FEE2E2] text-[#B91C1C]',
    dot: 'bg-[#B91C1C]',
  };
}

function useIsMobile(query = '(max-width: 1023px)') {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mql = window.matchMedia(query);
    const handleChange = (event) => setIsMobile(event.matches);
    setIsMobile(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(handleChange);
      return () => mql.removeListener(handleChange);
    }
    return undefined;
  }, [query]);

  return isMobile;
}

/**
 * View Quản lý Tài khoản ReHome
 * - Bảng danh sách tài khoản (Desktop/Tablet) & Card List (Mobile < 768px)
 * - Bộ lọc tìm kiếm theo tên, email, sđt, vai trò, trạng thái, ngày tạo
 * - Skeleton loading khi tải lần đầu & Empty State khi lọc không ra kết quả
 * - Side Drawer trượt "Chi tiết tài khoản" với dòng thời gian lịch sử khóa/mở khóa
 * - Modal "Khóa tài khoản này?" với ban preview, đếm ký tự (0/300), xác thực lý do và chuẩn A11y
 * - 100% Real Live API data - hoàn toàn không sử dụng mock data
 */

export default function AdminAccountsView({
  onLogAction,
  remoteAccounts,
  onBanAccount,
  onUnbanAccount,
  page = 0,
  onPageChange,
  totalElements,
  totalPages = 1,
  accountsLoading = false,
  dateFilter,
  dateError,
}) {
  const { user: currentUser } = useAuth();
  const isMobile = useIsMobile();

  const [accounts, setAccounts] = useState(
    Array.isArray(remoteAccounts) ? remoteAccounts : []
  );

  useEffect(() => {
    if (Array.isArray(remoteAccounts)) {
      setAccounts(remoteAccounts);
    }
  }, [remoteAccounts]);

  const [searchKeyword, setSearchKeyword] = useState('');
  const [selectedRole, setSelectedRole] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');

  // Drawer chi tiết & Modal khóa
  const [drawerAccount, setDrawerAccount] = useState(null);
  const [lockModalAccount, setLockModalAccount] = useState(null);
  const [lockReason, setLockReason] = useState('');
  const [lockError, setLockError] = useState('');

  // Loading mutation states chống spam click
  const [isLocking, setIsLocking] = useState(false);
  const [unlockingId, setUnlockingId] = useState(null);
  const [unlockTarget, setUnlockTarget] = useState(null);

  const normalizedQuery = searchKeyword.trim().toLowerCase();

  // Bộ lọc dữ liệu trên trang hiện tại (null-safe)
  const filteredAccounts = accounts.filter((acc) => {
    const name = String(acc?.name || '').toLowerCase();
    const email = String(acc?.email || '').toLowerCase();
    const phone = String(acc?.phone || '');
    const roleMeta = getRoleMeta(acc?.role);

    const matchSearch =
      !normalizedQuery ||
      name.includes(normalizedQuery) ||
      email.includes(normalizedQuery) ||
      phone.includes(searchKeyword.trim());

    const matchRole =
      selectedRole === 'ALL' || roleMeta.key === selectedRole.toLowerCase();

    const matchStatus =
      selectedStatus === 'ALL' || acc?.status === selectedStatus;

    return matchSearch && matchRole && matchStatus;
  });

  const hasClientFilter = Boolean(
    normalizedQuery || selectedRole !== 'ALL' || selectedStatus !== 'ALL'
  );

  const activeCountOnPage = accounts.filter((acc) => acc?.status === 'ACTIVE').length;
  const lockedCountOnPage = accounts.filter((acc) => acc?.status !== 'ACTIVE').length;

  const handleResetFilter = () => {
    setSearchKeyword('');
    setSelectedRole('ALL');
    setSelectedStatus('ALL');
    dateFilter?.setPeriod('ALL');
  };

  const updateAccountStatus = (account, status, historyEntry) => {
    const updated = accounts.map((acc) =>
      acc.id === account.id ? withAccountStatus(acc, status, historyEntry) : acc
    );
    setAccounts(updated);

    if (drawerAccount && drawerAccount.id === account.id) {
      setDrawerAccount(withAccountStatus(drawerAccount, status, historyEntry));
    }

    if (onLogAction) {
      onLogAction({
        time: historyEntry.date,
        user: historyEntry.actor,
        role: 'Admin',
        action: `${historyEntry.action} tài khoản ${account.role} "${account.name}"`,
      });
    }
  };

  // Xác nhận khóa tài khoản với cờ loading chống spam
  const handleConfirmLock = async () => {
    if (!lockReason.trim()) {
      setLockError('Vui lòng nhập lý do khóa');
      return;
    }
    if (isLocking) return;

    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    const nowStr = new Date().toLocaleString('vi-VN');

    try {
      setIsLocking(true);
      if (onBanAccount && lockModalAccount) {
        await onBanAccount(lockModalAccount.id, lockReason.trim());
      }

      updateAccountStatus(lockModalAccount, 'LOCKED', {
        date: nowStr,
        action: 'Khóa',
        actor,
        reason: lockReason.trim(),
      });

      setLockModalAccount(null);
      setLockReason('');
      setLockError('');
    } catch (err) {
      console.warn('Lỗi khi khóa tài khoản trong view:', err);
      if (err?.response?.data?.message) {
        setLockError(err.response.data.message);
      }
    } finally {
      setIsLocking(false);
    }
  };

  // Mở khóa tài khoản với cờ loading chống spam
  const handleUnlockAccount = async (account) => {
    if (!account || unlockingId === account.id) return;
    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    const nowStr = new Date().toLocaleString('vi-VN');

    try {
      setUnlockingId(account.id);
      if (onUnbanAccount) {
        await onUnbanAccount(account.id);
      }

      updateAccountStatus(account, 'ACTIVE', {
        date: nowStr,
        action: 'Mở khóa',
        actor,
        reason: 'Mở khóa theo yêu cầu sau khi rà soát tuân thủ.',
      });
    } catch (err) {
      console.warn('Lỗi khi mở khóa tài khoản trong view:', err);
    } finally {
      setUnlockingId(null);
    }
  };

  const resolvedTotalElements = totalElements ?? accounts.length;

  return (
    <div className="space-y-5">
      {dateError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm font-semibold text-[#B91C1C]"
        >
          {dateError}
        </div>
      )}

      {/* Filter Bar */}
      <AccountsFilters
        searchKeyword={searchKeyword}
        setSearchKeyword={setSearchKeyword}
        selectedRole={selectedRole}
        setSelectedRole={setSelectedRole}
        selectedStatus={selectedStatus}
        setSelectedStatus={setSelectedStatus}
        handleResetFilter={handleResetFilter}
        dateFilter={dateFilter}
      />

      {/* Quick Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs sm:text-sm text-[#5B6776]">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span>
            Tổng cộng:{' '}
            <strong className="text-[#1F2A37]">
              {resolvedTotalElements.toLocaleString('vi-VN')}
            </strong>{' '}
            tài khoản
          </span>
          {hasClientFilter && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E8F5E9] text-[#006B2C]">
              Khớp lọc: {filteredAccounts.length} / {accounts.length} trên trang này
            </span>
          )}
        </div>
        {accounts.length > 0 && (
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[#006B2C] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#006B2C]" aria-hidden="true" />
              Đang hoạt động: <strong>{activeCountOnPage}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#B91C1C] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#B91C1C]" aria-hidden="true" />
              Đang bị khóa: <strong>{lockedCountOnPage}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Main Content: Skeleton / Empty State / Table or Mobile Card List */}
      {accountsLoading && accounts.length === 0 ? (
        <AccountsTableSkeleton />
      ) : filteredAccounts.length === 0 ? (
        <AccountsEmptyState handleResetFilter={handleResetFilter} />
      ) : (
        <AccountsTable
          isMobile={isMobile}
          filteredAccounts={filteredAccounts}
          pageItemCount={accounts.length}
          hasClientFilter={hasClientFilter}
          setDrawerAccount={setDrawerAccount}
          setLockModalAccount={setLockModalAccount}
          setLockReason={setLockReason}
          setLockError={setLockError}
          handleUnlockAccount={setUnlockTarget}
          unlockingId={unlockingId}
          page={page}
          onPageChange={onPageChange}
          totalElements={resolvedTotalElements}
          totalPages={totalPages}
          accountsLoading={accountsLoading}
        />
      )}

      {/* Side Drawer: Chi tiết tài khoản (Trượt từ phải sang) */}
      {drawerAccount && (
        <AccountDetailsDrawer
          drawerAccount={drawerAccount}
          hasBlockingModal={Boolean(lockModalAccount || unlockTarget)}
          setDrawerAccount={setDrawerAccount}
          setLockModalAccount={setLockModalAccount}
          setLockReason={setLockReason}
          setLockError={setLockError}
          handleUnlockAccount={setUnlockTarget}
          unlockingId={unlockingId}
        />
      )}

      {/* Modal: Khóa tài khoản này? */}
      {lockModalAccount && (
        <LockAccountModal
          lockModalAccount={lockModalAccount}
          lockReason={lockReason}
          lockError={lockError}
          isLocking={isLocking}
          setLockModalAccount={setLockModalAccount}
          setLockReason={setLockReason}
          setLockError={setLockError}
          handleConfirmLock={handleConfirmLock}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(unlockTarget)}
        onClose={() => {
          if (unlockTarget && unlockingId === unlockTarget.id) return;
          setUnlockTarget(null);
        }}
        onConfirm={async () => {
          if (!unlockTarget) return;
          try {
            await handleUnlockAccount(unlockTarget);
          } finally {
            setUnlockTarget(null);
          }
        }}
        title="Xác nhận mở khóa tài khoản?"
        description={
          unlockTarget
            ? `Tài khoản "${unlockTarget.name}" sẽ được khôi phục quyền đăng nhập và sử dụng hệ thống ReHome.`
            : ''
        }
        confirmLabel="Mở khóa"
        variant="primary"
        loading={Boolean(unlockTarget && unlockingId === unlockTarget.id)}
      />
    </div>
  );
}

function withAccountStatus(account, status, historyEntry) {
  const prevHistory = Array.isArray(account?.history) ? account.history : [];
  return { ...account, status, history: [historyEntry, ...prevHistory] };
}

function AccountActions({
  acc, setDrawerAccount, setLockModalAccount, setLockReason, setLockError,
  handleUnlockAccount, unlockingId,
}) {
  return (
    <div
      data-testid="account-actions-cell"
      className="inline-grid grid-cols-[auto_144px] items-center gap-2 whitespace-nowrap"
    >
      <TableActionButton
        action="view"
        className="min-h-[36px]"
        onClick={() => setDrawerAccount(acc)}
      />
      {acc.status === 'ACTIVE' ? (
        <TableActionButton
          action="view"
          icon="lock"
          label="Khóa tài khoản"
          variant="danger-outline"
          className="w-full min-h-[36px]"
          onClick={() => {
            setLockModalAccount(acc);
            setLockReason('');
            setLockError('');
          }}
        />
      ) : (
        <TableActionButton
          action="view"
          icon="lock_open"
          label={unlockingId === acc.id ? 'Đang mở...' : 'Mở khóa'}
          disabled={unlockingId === acc.id}
          className="w-full min-h-[36px] border-[#006B2C]/40 text-[#006B2C] hover:bg-[#ECFDF3] hover:border-[#006B2C] hover:text-[#006B2C]"
          onClick={() => handleUnlockAccount(acc)}
        />
      )}
    </div>
  );
}

function AccountRow({
  acc, setDrawerAccount,
  setLockModalAccount, setLockReason, setLockError, handleUnlockAccount,
  unlockingId,
}) {
  const roleMeta = getRoleMeta(acc.role);
  const statusMeta = getStatusMeta(acc.status);

  return (
    <tr className="group hover:bg-[#F6F9F4]/80 transition-colors">
      {/* Account: Avatar + Name + Email */}
      <td className="py-3.5 px-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${roleMeta.badge}`}
          >
            {acc.initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm text-[#1F2A37] truncate" title={acc.name}>
              {acc.name}
            </p>
            <p className="text-xs text-[#5B6776] truncate" title={acc.email}>
              {acc.email}
            </p>
          </div>
        </div>
      </td>

      {/* Phone */}
      <td className="py-3.5 px-3 text-sm text-[#5B6776] whitespace-nowrap tabular-nums">
        {acc.phone}
      </td>

      {/* Role */}
      <td className="py-3.5 px-3 whitespace-nowrap">
        <span
          className={`inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-semibold ${roleMeta.badge}`}
        >
          {roleMeta.label}
        </span>
      </td>

      {/* Created Date */}
      <td className="py-3.5 px-3 text-sm text-[#5B6776] whitespace-nowrap tabular-nums">
        {acc.createdAt || acc.joined || '—'}
      </td>

      {/* Status */}
      <td className="py-3.5 px-3 whitespace-nowrap">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${statusMeta.badge}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
          <span>{statusMeta.label}</span>
        </span>
      </td>

      {/* Actions (sticky right on tablet horizontal scroll) */}
      <td className="py-3.5 px-4 text-right align-middle whitespace-nowrap sticky right-0 bg-white group-hover:bg-[#F6F9F4] shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.06)] transition-colors">
        <AccountActions
          acc={acc}
          setDrawerAccount={setDrawerAccount}
          setLockModalAccount={setLockModalAccount}
          setLockReason={setLockReason}
          setLockError={setLockError}
          handleUnlockAccount={handleUnlockAccount}
          unlockingId={unlockingId}
        />
      </td>
    </tr>
  );
}

function AccountsMobileList({
  filteredAccounts, setDrawerAccount, setLockModalAccount,
  setLockReason, setLockError, handleUnlockAccount, unlockingId,
}) {
  return (
    <div className="divide-y divide-[#DDE5D9]">
      {filteredAccounts.map((acc) => {
        const roleMeta = getRoleMeta(acc.role);
        const statusMeta = getStatusMeta(acc.status);
        return (
          <div key={acc.id} className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${roleMeta.badge}`}
                >
                  {acc.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-[#1F2A37] break-words leading-snug">
                    {acc.name}
                  </p>
                  <p className="text-xs text-[#5B6776] break-all mt-0.5">
                    {acc.email}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${statusMeta.badge}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
                <span>{statusMeta.label}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5B6776] tabular-nums">
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg font-semibold ${roleMeta.badge}`}>
                {roleMeta.label}
              </span>
              <span>
                SĐT: <strong className="text-[#1F2A37] font-semibold">{acc.phone}</strong>
              </span>
              <span>Ngày tạo: {acc.createdAt || acc.joined || '—'}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <TableActionButton
                action="view"
                className="w-full min-h-[42px]"
                onClick={() => setDrawerAccount(acc)}
              />
              {acc.status === 'ACTIVE' ? (
                <TableActionButton
                  action="view"
                  icon="lock"
                  label="Khóa tài khoản"
                  variant="danger-outline"
                  className="w-full min-h-[42px]"
                  onClick={() => {
                    setLockModalAccount(acc);
                    setLockReason('');
                    setLockError('');
                  }}
                />
              ) : (
                <TableActionButton
                  action="view"
                  icon="lock_open"
                  label={unlockingId === acc.id ? 'Đang mở...' : 'Mở khóa'}
                  disabled={unlockingId === acc.id}
                  className="w-full min-h-[42px] border-[#006B2C]/40 text-[#006B2C] hover:bg-[#ECFDF3] hover:border-[#006B2C] hover:text-[#006B2C]"
                  onClick={() => handleUnlockAccount(acc)}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AccountsTableSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Đang tải danh sách tài khoản"
      className="bg-white rounded-2xl border border-[#DDE5D9] shadow-card overflow-hidden p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-center gap-2 text-sm text-[#5B6776] pb-2 border-b border-[#EBF1E8]">
        <Spinner size="xs" />
        <span>Đang tải danh sách tài khoản...</span>
      </div>
      {Array.from({ length: 5 }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 py-2.5 animate-pulse">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#EBF1E8] shrink-0" />
            <div className="space-y-1.5 flex-1 max-w-xs">
              <div className="h-3.5 bg-[#EBF1E8] rounded w-3/4" />
              <div className="h-3 bg-[#F6F9F4] rounded w-1/2" />
            </div>
          </div>
          <div className="hidden md:block h-5 w-24 bg-[#EBF1E8] rounded-xl" />
          <div className="hidden md:block h-5 w-20 bg-[#EBF1E8] rounded-full" />
          <div className="h-8 w-28 sm:w-44 bg-[#EBF1E8] rounded-xl shrink-0" />
        </div>
      ))}
    </div>
  );
}

function AccountsPagination({
  count, pageItemCount, hasClientFilter, page, onPageChange, totalElements, totalPages,
}) {
  const currentPage = page ?? 0;
  return (
    <div className="p-4 border-t border-[#DDE5D9] flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-[#5B6776] tabular-nums">
      <span className="text-center sm:text-left">
        {hasClientFilter && (
          <>
            Hiển thị <strong className="text-[#1F2A37]">{count}</strong> / {pageItemCount} trên trang này
            {' · '}
          </>
        )}
        Trang <strong className="text-[#1F2A37]">{currentPage + 1}</strong> / {Math.max(totalPages || 1, 1)}
        {' · '}
        Tổng số <strong className="text-[#1F2A37]">{(totalElements ?? count).toLocaleString('vi-VN')}</strong> tài khoản
      </span>
      <div className="flex items-center gap-2 font-medium">
        <button
          type="button"
          onClick={() => onPageChange?.(Math.max(0, currentPage - 1))}
          disabled={currentPage <= 0}
          className={PAGINATION_BTN_CLASS}
        >
          Trước
        </button>
        <button
          type="button"
          onClick={() => onPageChange?.(currentPage + 1)}
          disabled={currentPage + 1 >= (totalPages || 1)}
          className={PAGINATION_BTN_CLASS}
        >
          Sau
        </button>
      </div>
    </div>
  );
}

function AccountsEmptyState({ handleResetFilter }) {
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-10 sm:p-12 text-center flex flex-col items-center justify-center shadow-card">
      <div className="w-16 h-16 rounded-2xl bg-[#E8F5E9] text-[#006B2C] flex items-center justify-center mb-4">
        <span aria-hidden="true" className="material-symbols-outlined text-3xl">search_off</span>
      </div>
      <h3 className="text-base font-bold text-[#1F2A37] font-heading">
        Không tìm thấy tài khoản phù hợp
      </h3>
      <p className="text-sm text-[#5B6776] max-w-sm mt-1.5 mb-5 leading-relaxed">
        Vui lòng kiểm tra lại từ khóa tìm kiếm hoặc điều chỉnh bộ lọc để xem kết quả.
      </p>
      <Button
        type="button"
        variant="primary"
        size="md"
        onClick={handleResetFilter}
        className="gap-1.5"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-base">filter_alt_off</span>
        <span>Xóa bộ lọc</span>
      </Button>
    </div>
  );
}

function AccountsTable({
  isMobile,
  filteredAccounts,
  pageItemCount,
  hasClientFilter,
  setDrawerAccount,
  setLockModalAccount, setLockReason, setLockError, handleUnlockAccount, unlockingId,
  page, onPageChange, totalElements, totalPages, accountsLoading,
}) {
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] shadow-card overflow-hidden">
      {isMobile ? (
        <AccountsMobileList
          filteredAccounts={filteredAccounts}
          setDrawerAccount={setDrawerAccount}
          setLockModalAccount={setLockModalAccount}
          setLockReason={setLockReason}
          setLockError={setLockError}
          handleUnlockAccount={handleUnlockAccount}
          unlockingId={unlockingId}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-[#F6F9F4] text-[#5B6776] text-xs uppercase tracking-wide font-semibold border-b border-[#DDE5D9]">
              <tr>
                <th className="py-3.5 px-4 min-w-[240px] whitespace-nowrap">Tài khoản</th>
                <th className="py-3.5 px-3 w-[136px] whitespace-nowrap">Số điện thoại</th>
                <th className="py-3.5 px-3 w-[160px] whitespace-nowrap">Vai trò</th>
                <th className="py-3.5 px-3 w-[112px] whitespace-nowrap">Ngày tạo</th>
                <th className="py-3.5 px-3 w-[124px] whitespace-nowrap">Trạng thái</th>
                <th className="py-3.5 px-4 w-[296px] text-right whitespace-nowrap sticky right-0 bg-[#F6F9F4] shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.06)]">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE5D9]">
              {filteredAccounts.map((acc) => (
                <AccountRow
                  key={acc.id}
                  acc={acc}
                  setDrawerAccount={setDrawerAccount}
                  setLockModalAccount={setLockModalAccount}
                  setLockReason={setLockReason}
                  setLockError={setLockError}
                  handleUnlockAccount={handleUnlockAccount}
                  unlockingId={unlockingId}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Phân trang thật theo API 135: Trước/Sau tải đúng trang đó từ server; số liệu không viết cứng */}
      <AccountsPagination
        count={filteredAccounts.length}
        pageItemCount={pageItemCount}
        hasClientFilter={hasClientFilter}
        page={page}
        onPageChange={onPageChange}
        totalElements={totalElements}
        totalPages={totalPages}
      />
      {accountsLoading && (
        <div className="px-4 pb-3 flex items-center gap-2 text-xs text-[#5B6776]" role="status" aria-live="polite">
          <Spinner size="xs" />
          <span>Đang tải trang kế tiếp...</span>
        </div>
      )}
    </div>
  );
}

function AccountsFilters({
  searchKeyword, setSearchKeyword, selectedRole, setSelectedRole,
  selectedStatus, setSelectedStatus, handleResetFilter, dateFilter,
}) {
  const hasActiveFilter = Boolean(
    searchKeyword ||
    selectedRole !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    (dateFilter && dateFilter.period !== 'ALL')
  );

  return (
    <div className="bg-white p-4 rounded-2xl border border-[#DDE5D9] shadow-card flex flex-col gap-3">
      {/* Row 1: Search + Role & Status Selects */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3">
        <div className="relative flex-1 min-w-0 xl:min-w-[260px]">
          <span
            aria-hidden="true"
            className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5B6776] text-lg pointer-events-none"
          >
            search
          </span>
          <input
            type="search"
            aria-label="Tìm tài khoản theo tên, email hoặc số điện thoại"
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            placeholder="Tìm theo tên, email hoặc số điện thoại..."
            className="w-full min-h-[44px] sm:min-h-[40px] pl-10 pr-4 py-2 text-base sm:text-sm rounded-xl border border-[#76857D] bg-[#F6F9F4]/60 text-[#1F2A37] placeholder:text-[#5B6776] focus:bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20 outline-none transition-all"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:flex xl:items-center gap-2.5 shrink-0">
          <select
            aria-label="Lọc theo vai trò"
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className={FILTER_SELECT_CLASS}
          >
            <option value="ALL">Vai trò: Tất cả</option>
            <option value="member">Thành viên</option>
            <option value="organizer">Tổ chức từ thiện</option>
            <option value="moderator">Nhân viên điểm ký gửi</option>
          </select>

          <select
            aria-label="Lọc theo trạng thái"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className={FILTER_SELECT_CLASS}
          >
            <option value="ALL">Trạng thái: Tất cả</option>
            <option value="ACTIVE">Hoạt động</option>
            <option value="LOCKED">Bị khóa</option>
          </select>
        </div>
      </div>

      {/* Row 2: Period Filter & Reset Action */}
      {(dateFilter || hasActiveFilter) && (
        <div className="flex flex-wrap items-end justify-between gap-3 pt-2.5 border-t border-[#EBF1E8]">
          {dateFilter ? (
            <AdminPeriodFilter filter={dateFilter} name="tài khoản" label="Ngày tạo" />
          ) : (
            <div />
          )}

          {hasActiveFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetFilter}
              className="min-h-[38px] gap-1 text-[#006B2C] hover:bg-[#E8F5E9]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">restart_alt</span>
              <span>Xóa bộ lọc</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function AccountInformation({ drawerAccount }) {
  const roleMeta = getRoleMeta(drawerAccount.role);

  return (
    <>
      <div className="space-y-2.5">
        <p className="text-xs font-bold text-[#5B6776] uppercase tracking-wider">
          Thông tin liên hệ
        </p>
        <div className="bg-white rounded-xl border border-[#DDE5D9] p-4 space-y-2.5 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="text-[#5B6776] shrink-0">Email:</span>
            <span className="font-medium text-[#1F2A37] text-right break-all min-w-0">
              {drawerAccount.email || '—'}
            </span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[#5B6776] shrink-0">Số điện thoại:</span>
            <span className="font-medium text-[#1F2A37] text-right tabular-nums">
              {drawerAccount.phone || '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Thông tin tài khoản */}
      <div className="space-y-2.5">
        <p className="text-xs font-bold text-[#5B6776] uppercase tracking-wider">
          Thông tin tài khoản
        </p>
        <div className="bg-white rounded-xl border border-[#DDE5D9] p-4 space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#5B6776] shrink-0">Vai trò:</span>
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold ${roleMeta.badge}`}>
              {roleMeta.label}
            </span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[#5B6776] shrink-0">Ngày tạo:</span>
            <span className="text-[#1F2A37] tabular-nums">
              {drawerAccount.createdAt || drawerAccount.joined || '—'}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

function AccountHistory({ history }) {
  const entries = Array.isArray(history) ? history : [];

  return (
    <div className="space-y-2.5">
      <p className="text-xs font-bold text-[#5B6776] uppercase tracking-wider">
        Lịch sử Khóa / Mở khóa
      </p>
      {entries.length === 0 ? (
        <div className="p-4 bg-[#F6F9F4] rounded-xl text-center text-sm text-[#5B6776]">
          Chưa ghi nhận lịch sử xử phạt nào.
        </div>
      ) : (
        <div className="border-l-2 border-[#DDE5D9] ml-2 pl-4 space-y-4">
          {entries.map((hist, idx) => {
            const isLockAction = hist.action === 'Khóa';
            return (
              <div key={`${hist.date || idx}-${hist.action || idx}-${idx}`} className="relative text-sm">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full ${
                    isLockAction ? 'bg-[#B91C1C]' : 'bg-[#006B2C]'
                  }`}
                />
                <p className="text-xs text-[#5B6776] tabular-nums">
                  {hist.date} -{' '}
                  <span
                    className={`font-bold ${
                      isLockAction ? 'text-[#B91C1C]' : 'text-[#006B2C]'
                    }`}
                  >
                    {hist.action}
                  </span>{' '}
                  bởi {hist.actor}
                </p>
                <p className="mt-1.5 text-xs text-[#414942] bg-[#F6F9F4] p-2.5 rounded-lg border border-[#DDE5D9] break-words leading-relaxed">
                  Lý do: {hist.reason}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AccountDetailsDrawer({
  drawerAccount, hasBlockingModal, setDrawerAccount, setLockModalAccount,
  setLockReason, setLockError, handleUnlockAccount, unlockingId,
}) {
  const closeBtnRef = useRef(null);
  const titleId = useId();
  const statusMeta = getStatusMeta(drawerAccount.status);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus?.();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !hasBlockingModal) {
        setDrawerAccount(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocus?.focus?.();
    };
  }, [hasBlockingModal, setDrawerAccount]);

  const drawer = (
    <div className="fixed inset-0 !m-0 !mt-0 z-[55] overflow-hidden">
      <div
        aria-hidden="true"
        onClick={() => setDrawerAccount(null)}
        className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity animate-fadeIn"
      />
      <div className="fixed inset-y-0 right-0 max-w-full flex pl-6 sm:pl-10">
        <aside
          aria-labelledby={titleId}
          className="w-screen max-w-md bg-white shadow-2xl flex flex-col justify-between border-l border-[#DDE5D9] animate-slideLeft"
        >
          {/* Drawer Header */}
          <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-[#DDE5D9] flex items-center justify-between gap-3">
            <h3 id={titleId} className="text-base font-bold text-[#1F2A37] font-heading">
              Chi tiết tài khoản
            </h3>
            <button
              ref={closeBtnRef}
              type="button"
              aria-label="Đóng chi tiết tài khoản"
              onClick={() => setDrawerAccount(null)}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/30 transition-colors shrink-0"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-xl">close</span>
            </button>
          </div>

          {/* Drawer Content */}
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
            {/* Profile Card */}
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-[#F6F9F4] border border-[#DDE5D9]">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#006B2C] text-white flex items-center justify-center font-bold text-base sm:text-lg shadow-sm shrink-0">
                {drawerAccount.initials}
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-base font-bold text-[#1F2A37] break-words leading-snug">
                  {drawerAccount.name}
                </h4>
                <p className="text-xs text-[#5B6776] tabular-nums mt-0.5">#{drawerAccount.code}</p>
                <span
                  className={`inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusMeta.badge}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
                  <span>{statusMeta.label}</span>
                </span>
              </div>
            </div>

            {/* Thông tin liên hệ & tài khoản */}
            <AccountInformation drawerAccount={drawerAccount} />

            {/* Lịch sử khóa / mở khóa (Timeline) */}
            <AccountHistory history={drawerAccount.history} />
          </div>

          {/* Drawer Footer Actions */}
          <div className="p-5 sm:p-6 border-t border-[#DDE5D9] bg-[#F6F9F4]">
            {drawerAccount.status === 'ACTIVE' ? (
              <Button
                type="button"
                variant="danger"
                size="md"
                onClick={() => {
                  setLockModalAccount(drawerAccount);
                  setLockReason('');
                  setLockError('');
                }}
                className="w-full min-h-[42px] gap-2"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-base">lock</span>
                <span>Khóa tài khoản này</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={unlockingId === drawerAccount.id}
                onClick={() => handleUnlockAccount(drawerAccount)}
                disabled={unlockingId === drawerAccount.id}
                className="w-full min-h-[42px] gap-2"
              >
                {unlockingId !== drawerAccount.id && (
                  <span aria-hidden="true" className="material-symbols-outlined text-base">lock_open</span>
                )}
                <span>{unlockingId === drawerAccount.id ? 'Đang mở khóa...' : 'Mở khóa tài khoản'}</span>
              </Button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : drawer;
}

function LockAccountModal({
  lockModalAccount, lockReason, lockError, isLocking,
  setLockModalAccount, setLockReason, setLockError, handleConfirmLock,
}) {
  const panelRef = useRef(null);
  const textareaRef = useRef(null);
  const titleId = useId();
  const reasonId = useId();
  const errorId = useId();

  const roleMeta = getRoleMeta(lockModalAccount?.role);
  const isOrgAccount = roleMeta.key === 'organizer';
  const [banPreview, setBanPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    textareaRef.current?.focus?.();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !isLocking) {
        setLockModalAccount(null);
        return;
      }
      if (event.key === 'Tab' && panelRef.current) {
        const focusable = [...panelRef.current.querySelectorAll(FOCUSABLE_SELECTOR)];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first) {
          event.preventDefault();
          panelRef.current.focus();
        } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocus?.focus?.();
    };
  }, [isLocking, setLockModalAccount]);

  useEffect(() => {
    if (!lockModalAccount?.id) {
      setBanPreview(null);
      return undefined;
    }
    let cancelled = false;
    setPreviewLoading(true);
    Promise.resolve(adminApi.getBanPreview(lockModalAccount.id))
      .then((res) => {
        if (!cancelled) setBanPreview(res);
      })
      .catch(() => {
        if (!cancelled) setBanPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lockModalAccount?.id]);

  const previewEffects = Array.isArray(banPreview?.effects) ? banPreview.effects : [];
  const previewMessage =
    banPreview?.message || (banPreview?.canBan === false ? 'Không thể khóa tài khoản này.' : '');
  const hasPreviewBody = Boolean(previewMessage || previewEffects.length > 0);

  const modalNode = (
    <div
      className="fixed inset-0 !m-0 !mt-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isLocking) {
          setLockModalAccount(null);
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-2xl border border-[#DDE5D9] shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-[#DDE5D9] flex items-start gap-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-[#FEE2E2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <span aria-hidden="true" className="material-symbols-outlined text-2xl">
              shield_lock
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <h3 id={titleId} className="text-base font-bold text-[#1F2A37] font-heading">
              Khóa tài khoản này?
            </h3>
            <p className="text-xs sm:text-sm text-[#5B6776] mt-1 leading-relaxed">
              Tài khoản{' '}
              <span className="font-semibold text-[#1F2A37] break-words">
                {lockModalAccount.name}
              </span>{' '}
              sẽ không thể đăng nhập và sử dụng hệ thống ReHome cho
              đến khi được ban quản trị mở khóa thủ công.
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            disabled={isLocking}
            onClick={() => setLockModalAccount(null)}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/30 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {/* Target Account Info Badge */}
          <div className="p-3.5 bg-[#F6F9F4] rounded-xl border border-[#DDE5D9] flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#E9F0E5] text-[#1F2A37] flex items-center justify-center font-bold text-xs shrink-0">
                {lockModalAccount.initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-[#1F2A37] truncate" title={lockModalAccount.name}>
                  {lockModalAccount.name}
                </p>
                <p className="text-xs text-[#5B6776] truncate" title={lockModalAccount.email}>
                  {lockModalAccount.email}
                </p>
              </div>
            </div>
            <span className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold shrink-0 ${roleMeta.badge}`}>
              {roleMeta.label}
            </span>
          </div>

          {(previewLoading || hasPreviewBody || (!banPreview && isOrgAccount)) && (
            <div
              className={`p-3.5 rounded-xl border text-xs sm:text-sm leading-relaxed ${
                banPreview?.canBan === false
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              }`}
            >
              {previewLoading ? (
                <span>
                  {isOrgAccount
                    ? 'Đang kiểm tra báo cáo và lượt quyên góp liên quan...'
                    : 'Đang kiểm tra tác động của thao tác khóa...'}
                </span>
              ) : banPreview ? (
                <div className="space-y-1.5">
                  {previewMessage && <p className="font-semibold">{previewMessage}</p>}
                  {previewEffects.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {previewEffects.map((effect) => (
                        <li key={effect}>{effect}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <span>
                  Các báo cáo đang chờ liên quan đến tổ chức sẽ được đóng tự động và các lượt quyên góp chờ lấy sẽ chuyển sang trạng thái tạm giữ.
                </span>
              )}
            </div>
          )}

          {/* Textarea Reason */}
          <div>
            <div className="flex items-center justify-between text-xs sm:text-sm mb-1.5">
              <label htmlFor={reasonId} className="font-semibold text-[#1F2A37]">
                Lý do khóa <span className="text-[#B91C1C]">*</span>
              </label>
              <span className="text-xs text-[#5B6776] tabular-nums">
                {lockReason.length} / 300
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id={reasonId}
              rows="4"
              maxLength={300}
              value={lockReason}
              aria-invalid={Boolean(lockError)}
              aria-describedby={lockError ? errorId : undefined}
              onChange={(e) => {
                setLockReason(e.target.value);
                if (lockError) setLockError('');
              }}
              placeholder="Nhập lý do khóa tài khoản chi tiết..."
              className={`w-full p-3 text-base sm:text-sm rounded-xl border outline-none transition-all ${
                lockError
                  ? 'border-[#B91C1C] bg-[#FFF5F5] focus:ring-2 focus:ring-[#B91C1C]/20'
                  : 'border-[#76857D] bg-white hover:border-[#006B2C] focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20'
              }`}
            />
            {lockError && (
              <p
                id={errorId}
                role="alert"
                className="text-xs sm:text-sm text-[#B91C1C] mt-1.5 flex items-center gap-1 font-medium"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-base">error</span>
                <span>{lockError}</span>
              </p>
            )}
          </div>

          {/* Notice Footer */}
          <div className="p-3 bg-[#FFF3E0] border border-[#FFE0B2] text-[#855300] rounded-xl text-xs flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-base text-[#B45309] shrink-0">
              info
            </span>
            <span>
              Thông tin này sẽ được lưu vào nhật ký kiểm toán hệ thống.
            </span>
          </div>
        </div>

        {/* Sticky Modal Footer Actions */}
        <div className="px-5 py-4 sm:px-6 border-t border-[#DDE5D9] bg-[#FAFBF9] flex items-center justify-end gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => setLockModalAccount(null)}
            disabled={isLocking}
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            loading={isLocking}
            onClick={() => {
              if (!previewLoading && banPreview?.canBan !== false) handleConfirmLock();
            }}
            disabled={isLocking || previewLoading || banPreview?.canBan === false}
            className="gap-1.5"
          >
            {isLocking ? (
              <span>Đang khóa...</span>
            ) : (
              <>
                <span aria-hidden="true" className="material-symbols-outlined text-base">lock</span>
                <span>Xác nhận khóa</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
