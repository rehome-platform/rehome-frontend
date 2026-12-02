import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Spinner, TableActionButton } from '../../../components/common/index.js';
import { formatCurrencyVND } from '../../../utils/formatters.js';
import { useDebouncedSearch } from '../../../hooks/useDebouncedSearch.js';
import membershipAdminApi from '../services/membershipAdminApi.js';
import GrantMembershipModal from './GrantMembershipModal.jsx';
import CancelMembershipModal from './CancelMembershipModal.jsx';
import {
  TIER_ORDER,
  TIER_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from './membershipConstants.js';
import TierBadge from './TierBadge.jsx';
import {
  DEFAULT_STALE_TIME_MS,
  useAdminCache,
  useAdminCacheActions,
} from '../hooks/useAdminQuery.jsx';

// Tài khoản demo/seed nội bộ, không phải thành viên thật -> ẩn khỏi danh sách hiển thị cho Admin
const HIDDEN_MEMBER_EMAILS = ['member8@rehome.com'];
const HIDDEN_MEMBER_CODES = ['MB000008'];

const BILLING_CYCLE_LABELS = {
  MONTHLY: 'Hàng tháng',
  QUARTERLY: 'Hàng quý',
  YEARLY: 'Hàng năm',
};

const STATUS_VARIANTS = {
  ACTIVE: 'success',
  EXPIRED: 'default',
  REPLACED: 'default',
  CANCELLED: 'danger',
  PENDING_PAYMENT: 'warning',
};

const PAGE_SIZE = 20;

function renderDaysRemaining(item) {
  const hasDays = item.daysRemaining !== null && item.daysRemaining !== undefined;
  if (item.status !== 'ACTIVE' || item.tier === 'FREE' || !hasDays) {
    return <span className="text-[#98A2B3]">—</span>;
  }
  const days = Math.max(0, Number(item.daysRemaining));
  if (!Number.isFinite(days)) {
    return <span className="text-[#98A2B3]">—</span>;
  }
  if (days <= 3) {
    return (
      <Badge variant="warning" size="sm" className="tabular-nums">
        {days} ngày
      </Badge>
    );
  }
  return <span className="font-medium text-[#1F2A37] tabular-nums">{days} ngày</span>;
}

export default function MembershipSubscriptionsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const cache = useAdminCache();
  const cacheActions = useAdminCacheActions();

  const tier = searchParams.get('tier') || '';
  const status = searchParams.get('status') || '';
  const q = searchParams.get('q') || '';
  const expiringInDays = searchParams.get('expiringInDays') || '';
  const rawPage = Number(searchParams.get('page') || 0);
  const page = Number.isFinite(rawPage) && rawPage >= 0 ? rawPage : 0;

  const subsCacheKey = `admin:membership:subs:${tier}:${status}:${q}:${expiringInDays}:${page}`;
  const initialCached = cache?.read(subsCacheKey)?.data || null;

  const [searchInput, setSearchInput] = useState(q);
  const {
    debouncedQuery: debouncedQ,
    isTooShort: isSearchTooShort,
    hint: searchHint,
  } = useDebouncedSearch(searchInput);
  const [items, setItems] = useState(() => initialCached?.items ?? []);
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages ?? 0);
  const [totalElements, setTotalElements] = useState(() => initialCached?.totalElements ?? 0);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState('');
  const [isGrantOpen, setIsGrantOpen] = useState(false);
  const [cancellingSubscription, setCancellingSubscription] = useState(null);

  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  // Gõ tới đâu tìm tới đó: chờ đủ tối thiểu 2 ký tự & debounce 400ms rồi mới đổi query param
  useEffect(() => {
    if (debouncedQ === q) return;
    updateParams({ q: debouncedQ }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const fetchSubscriptions = useCallback(async ({ force = false } = {}) => {
    const cachedEntry = cache?.read(subsCacheKey) || null;
    if (!force && cachedEntry && cache.isFresh(cachedEntry, DEFAULT_STALE_TIME_MS)) {
      const payload = cachedEntry.data;
      setItems(payload.items ?? []);
      setTotalPages(payload.totalPages ?? 0);
      setTotalElements(payload.totalElements ?? 0);
      setError('');
      setLoading(false);
      return;
    }

    const seq = ++seqRef.current;
    const hasCached = Boolean(cachedEntry?.data);
    if (hasCached) {
      const payload = cachedEntry.data;
      setItems(payload.items ?? []);
      setTotalPages(payload.totalPages ?? 0);
      setTotalElements(payload.totalElements ?? 0);
      setError('');
      setLoading(false);
    } else {
      setLoading(true);
      setError('');
    }

    try {
      const res = await membershipAdminApi.getSubscriptions({
        tier: tier || undefined,
        status: status || undefined,
        q: q || undefined,
        expiringInDays: expiringInDays ? Number(expiringInDays) : undefined,
        page,
        size: PAGE_SIZE,
      });
      if (!mountedRef.current || seq !== seqRef.current) return;

      const rawList = Array.isArray(res) ? res : res?.content || [];
      // Ẩn tài khoản demo/seed nội bộ khỏi danh sách hiển thị cho Admin
      const hiddenCount = rawList.filter(
        (item) =>
          HIDDEN_MEMBER_EMAILS.includes(item.memberEmail) ||
          HIDDEN_MEMBER_CODES.includes(item.memberCode)
      ).length;
      const list = rawList.filter(
        (item) =>
          !HIDDEN_MEMBER_EMAILS.includes(item.memberEmail) &&
          !HIDDEN_MEMBER_CODES.includes(item.memberCode)
      );
      const nextPayload = {
        items: list,
        totalPages: res?.totalPages ?? (list.length > 0 ? 1 : 0),
        totalElements: Math.max(0, (res?.totalElements ?? rawList.length) - hiddenCount),
      };
      cache?.write(subsCacheKey, nextPayload);
      setItems(nextPayload.items);
      setTotalPages(nextPayload.totalPages);
      setTotalElements(nextPayload.totalElements);
    } catch (err) {
      if (!mountedRef.current || seq !== seqRef.current) return;
      if (!hasCached || force) {
        setError(err?.response?.data?.message || err?.message || 'Không thể tải danh sách thành viên.');
      }
    } finally {
      if (mountedRef.current && seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, [cache, subsCacheKey, tier, status, q, expiringInDays, page]);

  useEffect(() => {
    fetchSubscriptions();
  }, [fetchSubscriptions]);

  const updateParams = (updates, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, val]) => {
      if (val === undefined || val === null || val === '') {
        next.delete(key);
      } else {
        next.set(key, String(val));
      }
    });
    if (resetPage) {
      next.delete('page');
    }
    setSearchParams(next);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setSearchParams(new URLSearchParams());
  };

  return (
    <div className="space-y-4">
      {/* Toolbar + Filters */}
      <div className="bg-white p-5 rounded-xl border border-[#DDE5D9] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3.5 border-b border-[#DDE5D9]">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-sm text-[#5B6776]">
              Theo dõi trạng thái gói thành viên, thời hạn còn lại và cấp/gia hạn thủ công.
            </p>
            {totalElements > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E8F5E9] text-[#006B2C] whitespace-nowrap">
                {totalElements} gói
              </span>
            )}
          </div>
          <Button
            variant="primary"
            onClick={() => setIsGrantOpen(true)}
            className="gap-1.5 shrink-0 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">card_giftcard</span>
            <span>Tặng / gia hạn gói</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="sub-search" className="block text-xs font-semibold text-[#1F2A37] mb-1">
              Tìm kiếm thành viên
            </label>
            <input
              id="sub-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tên, email hoặc mã thành viên..."
              className="w-full px-3 py-2 text-sm bg-white border border-[#DDE5D9] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 focus:border-[#006B2C]"
            />
            {isSearchTooShort && (
              <p className="mt-1 text-[11px] text-[#5f5f5f]">{searchHint}</p>
            )}
          </div>

          <div className="md:col-span-3">
            <label htmlFor="filter-tier" className="block text-xs font-semibold text-[#1F2A37] mb-1">
              Lọc theo hạng
            </label>
            <select
              id="filter-tier"
              aria-label="Lọc theo hạng"
              value={tier}
              onChange={(e) => updateParams({ tier: e.target.value }, true)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#DDE5D9] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 focus:border-[#006B2C]"
            >
              <option value="">Tất cả hạng</option>
              {TIER_ORDER.map((t) => (
                <option key={t} value={t}>
                  {TIER_LABELS[t] || t}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filter-status" className="block text-xs font-semibold text-[#1F2A37] mb-1">
              Trạng thái
            </label>
            <select
              id="filter-status"
              aria-label="Lọc theo trạng thái"
              value={status}
              onChange={(e) => updateParams({ status: e.target.value }, true)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#DDE5D9] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 focus:border-[#006B2C]"
            >
              <option value="">Tất cả trạng thái</option>
              {Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex gap-2 items-end">
            <div className="flex-1">
              <label htmlFor="filter-expiring" className="block text-xs font-semibold text-[#1F2A37] mb-1">
                Sắp hết hạn
              </label>
              <select
                id="filter-expiring"
                aria-label="Lọc sắp hết hạn"
                value={expiringInDays}
                onChange={(e) => updateParams({ expiringInDays: e.target.value }, true)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE5D9] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006B2C]/20 focus:border-[#006B2C]"
              >
                <option value="">Tất cả</option>
                <option value="3">Trong 3 ngày</option>
                <option value="7">Trong 7 ngày</option>
                <option value="30">Trong 30 ngày</option>
              </select>
            </div>
            {(tier || status || q || expiringInDays) && (
              <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
                Xóa lọc
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="p-4 rounded-xl bg-[#FFF5F5] border border-[#D92D20]/30 text-sm text-[#D92D20]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#DDE5D9] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F6F9F4] border-b border-[#DDE5D9] text-xs font-semibold text-[#5B6776]">
                <th className="py-3 px-4 whitespace-nowrap">Thành viên</th>
                <th className="py-3 px-4 whitespace-nowrap">Hạng</th>
                <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                <th className="py-3 px-4 whitespace-nowrap">Chu kỳ</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Giá đã trả</th>
                <th className="py-3 px-4 whitespace-nowrap">Còn lại</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE5D9] text-sm text-[#1F2A37]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[#5B6776]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Spinner size="lg" />
                      <span>Đang tải danh sách thành viên...</span>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[#5B6776]">
                    Không có gói thành viên nào phù hợp.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const isTerminal =
                    item.status === 'CANCELLED' ||
                    item.status === 'EXPIRED' ||
                    item.status === 'REPLACED' ||
                    item.tier === 'FREE';

                  return (
                    <tr
                      key={item.id}
                      onClick={() => navigate(`/admin/membership-subscriptions/${item.id}`)}
                      className="hover:bg-[#F6F9F4] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="text-[#1F2A37]">{item.memberEmail || '—'}</p>
                      </td>
                      <td className="py-3 px-4">
                        <TierBadge tier={item.tier} label={item.tierName || TIER_LABELS[item.tier] || item.tier} />
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={STATUS_VARIANTS[item.status] || 'default'} size="sm">
                          {SUBSCRIPTION_STATUS_LABELS[item.status] || item.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {BILLING_CYCLE_LABELS[item.billingCycle] || item.billingCycle || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-medium tabular-nums whitespace-nowrap">
                        {formatCurrencyVND(item.pricePaid)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {renderDaysRemaining(item)}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-2">
                          <TableActionButton
                            action="view"
                            to={`/admin/membership-subscriptions/${item.id}`}
                          />
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={isTerminal}
                            onClick={(e) => {
                              e.stopPropagation();
                              setCancellingSubscription(item);
                            }}
                          >
                            Hủy gói
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-[#DDE5D9] bg-[#F6F9F4]/50 text-xs text-[#5B6776]">
          <span>
            Trang {page + 1} / {Math.max(totalPages, 1)}
            {totalElements > 0 && <span className="ml-2 font-medium">({totalElements} bản ghi)</span>}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page <= 0 || loading}
              onClick={() => updateParams({ page: page - 1 }, false)}
            >
              Trang trước
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => updateParams({ page: page + 1 }, false)}
            >
              Trang sau
            </Button>
          </div>
        </div>
      </div>

      <GrantMembershipModal
        isOpen={isGrantOpen}
        onClose={() => setIsGrantOpen(false)}
        onSuccess={() => {
          cacheActions?.invalidate([
            'admin:membership:',
            'admin:dashboard:membership-stats:',
            'admin:dashboard:summary:',
            'admin:audit-logs:',
          ]);
          fetchSubscriptions({ force: true });
        }}
      />

      <CancelMembershipModal
        isOpen={Boolean(cancellingSubscription)}
        onClose={() => setCancellingSubscription(null)}
        onSuccess={() => {
          cacheActions?.invalidate([
            'admin:membership:',
            'admin:dashboard:membership-stats:',
            'admin:dashboard:summary:',
            'admin:audit-logs:',
          ]);
          fetchSubscriptions({ force: true });
        }}
        subscription={cancellingSubscription}
      />
    </div>
  );
}
