import React, { useState, useEffect, useCallback, useRef } from 'react';
import adminApi from '../services/adminApi.js';
import AdminPeriodFilter from './AdminPeriodFilter.jsx';
import ComparisonBadge from './ComparisonBadge.jsx';
import useAdminPeriod from '../hooks/useAdminPeriod.js';
import usePreviousTotal from '../hooks/usePreviousTotal.js';
import { Spinner } from '../../../components/common/index.js';
import { DASHBOARD_STALE_TIME_MS, useAdminCache } from '../hooks/useAdminQuery.jsx';
import { pickTrendGranularity } from '../utils/adminDateUtils.js';

const ROLE_OPTIONS = [
  { value: 'ALL', label: 'Tất cả vai trò' },
  { value: 'MEMBER', label: 'Thành viên' },
  { value: 'ORGANIZATION', label: 'Tổ chức' },
  { value: 'MODERATOR', label: 'Nhân viên điểm ký gửi' },
  { value: 'ADMIN', label: 'Quản trị viên' },
];

/**
 * Biểu đồ tăng trưởng đăng ký tài khoản (GET /api/admin/accounts/growth). Dùng cùng kiểu bộ lọc thời gian với
 * khối doanh thu (chọn nhanh hoặc một ngày / tuần / tháng / năm / khoảng ngày) và lọc theo vai trò.
 * Không có "Toàn thời gian" vì API chỉ trả 30 ngày gần nhất khi bỏ trống ngày bắt đầu.
 * Độ chi tiết (ngày, tuần, tháng) tự chọn theo độ dài khoảng.
 */
export default function AdminAccountGrowthChart({ footerNote }) {
  const cache = useAdminCache();
  const filter = useAdminPeriod('LAST30');
  const { activeRange, dateError, previousRange, previousPeriodLabel } = filter;
  const from = activeRange.apiFrom;
  const to = activeRange.apiTo;
  const granularity = pickTrendGranularity(from, to);
  const [role, setRole] = useState('ALL');

  const growthCacheKey = `admin:dashboard:account-growth:${granularity}:${role}:${from || ''}:${to || ''}`;
  const prevGrowthKey = previousRange
    ? `admin:dashboard:prev-account-growth:${role}:${previousRange.apiFrom || ''}:${previousRange.apiTo || ''}`
    : null;

  const fetchPreviousTotal = useCallback(
    (range) => adminApi.getAccountGrowthTotal({ from: range.apiFrom, to: range.apiTo, role: role === 'ALL' ? undefined : role }),
    [role]
  );
  const { previousTotal, loadingPrevious } = usePreviousTotal(
    fetchPreviousTotal,
    previousRange,
    [role],
    prevGrowthKey
  );

  const initialCached = cache?.read(growthCacheKey)?.data || null;
  const [growthData, setGrowthData] = useState(
    () =>
      initialCached || {
        granularity: 'day',
        from,
        to,
        total: 0,
        points: [],
      }
  );
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState(null);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchGrowth = useCallback(async ({ force = false } = {}) => {
    if (dateError) {
      setLoading(false);
      return;
    }

    const cachedEntry = cache?.read(growthCacheKey) || null;
    if (!force && cachedEntry && cache.isFresh(cachedEntry, DASHBOARD_STALE_TIME_MS)) {
      setGrowthData(cachedEntry.data);
      setError(null);
      setLoading(false);
      return;
    }

    const reqId = ++reqSeqRef.current;
    const hasCached = Boolean(cachedEntry?.data);
    if (hasCached) {
      setGrowthData(cachedEntry.data);
      setError(null);
      setLoading(false);
    } else {
      setLoading(true);
      setError(null);
    }

    try {
      const data = await adminApi.getAccountGrowth({
        from,
        to,
        granularity,
        role: role === 'ALL' ? undefined : role,
      });
      if (!mountedRef.current || reqId !== reqSeqRef.current) return;
      if (data) {
        const nextGrowth = {
          granularity: data.granularity || granularity,
          from: data.from || from,
          to: data.to || to,
          total: data.total ?? 0,
          points: Array.isArray(data.points) ? data.points : [],
        };
        cache?.write(growthCacheKey, nextGrowth);
        setGrowthData(nextGrowth);
        setHoveredIdx(null);
      }
    } catch (err) {
      if (mountedRef.current && reqId === reqSeqRef.current) {
        console.error('Lỗi tải dữ liệu tăng trưởng tài khoản:', err);
        if (!hasCached || force) {
          const code = err?.response?.data?.code;
          if (code === 'INVALID_DATE_RANGE') {
            setError('Khoảng thời gian vượt quá 366 kỳ dữ liệu. Vui lòng thu hẹp khoảng thời gian.');
          } else {
            setError('Không thể tải biểu đồ tăng trưởng tài khoản.');
          }
        }
      }
    } finally {
      if (mountedRef.current && reqId === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [cache, growthCacheKey, from, to, granularity, role, dateError]);

  useEffect(() => {
    fetchGrowth();
  }, [fetchGrowth]);

  const points = growthData.points || [];
  const maxCount = Math.max(1, ...points.map((p) => Number(p.count || 0)));
  const yTicks = [...new Set([maxCount, Math.round(maxCount * 0.66), Math.round(maxCount * 0.33), 0])];

  const chartLeft = 48;
  const chartRight = 568;
  const chartTop = 24;
  const chartBottom = 166;
  const chartWidth = chartRight - chartLeft;
  const chartHeight = chartBottom - chartTop;

  const coords = points.map((pt, idx) => {
    const x =
      points.length <= 1
        ? chartLeft + chartWidth / 2
        : chartLeft + (idx / (points.length - 1)) * chartWidth;
    const y = chartBottom - (Number(pt.count || 0) / maxCount) * chartHeight;
    return { x, y, pt };
  });

  const linePath =
    coords.length > 0
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${chartBottom} L ${coords[0].x.toFixed(1)} ${chartBottom} Z`
      : '';

  const activePoint = hoveredIdx !== null && coords[hoveredIdx] ? coords[hoveredIdx].pt : null;
  const labelIndices =
    points.length <= 5
      ? points.map((_, i) => i)
      : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-[#DDE5D9] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-base font-bold text-[#1F2A37] font-heading">
          Tài khoản mới theo chu kỳ
        </h3>
        {!loading && !error && !dateError && (
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-[#1F2A37] font-heading">
              {growthData.total} tài khoản mới
            </span>
            <ComparisonBadge
              current={growthData.total}
              previous={previousTotal}
              loading={loadingPrevious}
              label={previousPeriodLabel}
            />
          </div>
        )}
      </div>

      {/* Bộ lọc riêng của biểu đồ: thời gian + vai trò */}
      <div className="rounded-xl bg-[#F6F9F4] border border-[#DDE5D9] p-3 flex flex-wrap items-end gap-3">
        <AdminPeriodFilter filter={filter} name="tăng trưởng" allowAll={false} />
        <label className="flex flex-col gap-1 text-xs text-[#5B6776]">
          <span>Vai trò</span>
          <select
            aria-label="Lọc vai trò tăng trưởng"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="min-h-[42px] sm:min-h-[38px] rounded-xl border border-[#76857D] bg-white px-3 py-2 text-base sm:text-xs text-[#1F2A37] hover:border-[#006B2C] focus:border-[#006B2C] focus:outline-none focus:ring-2 focus:ring-[#006B2C]/25 transition-colors"
          >
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {dateError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]"
        >
          {dateError}
        </div>
      )}

      {/* Nội dung biểu đồ */}
      {dateError ? null : error ? (
        <div className="p-6 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-center space-y-2 my-auto">
          <p className="text-xs font-semibold text-[#B91C1C]">{error}</p>
          <button
            type="button"
            onClick={() => fetchGrowth({ force: true })}
            className="px-3 py-1.5 rounded-lg bg-[#006B2C] text-white text-xs font-semibold"
          >
            Thử lại
          </button>
        </div>
      ) : loading ? (
        <div className="h-56 flex flex-col items-center justify-center gap-3 rounded-xl bg-[#F6F9F4] border border-[#DDE5D9] text-xs text-[#5B6776]">
          <Spinner size="lg" />
          <span>Đang tải dữ liệu tăng trưởng tài khoản...</span>
        </div>
      ) : points.length === 0 ? (
        <div className="h-56 flex items-center justify-center rounded-xl bg-[#F6F9F4] border border-[#DDE5D9] text-xs text-[#5B6776]">
          Chưa có dữ liệu tăng trưởng trong khoảng thời gian đã chọn.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative w-full overflow-x-auto pt-1">
            <svg
              className="w-full min-w-[440px] h-52 overflow-visible"
              viewBox="0 0 600 195"
              aria-label="Biểu đồ tăng trưởng tài khoản"
            >
              <defs>
                <linearGradient id="greenGrowthAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#006B2C" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#006B2C" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {yTicks.map((tick, idx) => {
                const yVal = chartBottom - (tick / maxCount) * chartHeight;
                return (
                  <g key={idx}>
                    <line
                      x1={chartLeft}
                      y1={yVal}
                      x2={chartRight}
                      y2={yVal}
                      stroke="#E9F0E5"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                    />
                    <text
                      x={chartLeft - 8}
                      y={yVal + 4}
                      fontSize="12"
                      fill="#5B6776"
                      textAnchor="end"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#greenGrowthAreaGrad)" className="chart-fade-in" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#006B2C"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength="1"
                  className="chart-line-draw"
                />
              )}

              {coords.map(({ x, y, pt }, idx) => (
                <g
                  key={pt.label}
                  role="button"
                  tabIndex={0}
                  aria-label={`${pt.label}: ${pt.count} tài khoản`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx((prev) => (prev === idx ? null : idx))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setHoveredIdx((prev) => (prev === idx ? null : idx));
                    }
                  }}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  className="cursor-pointer focus:outline-none chart-fade-in"
                >
                  <circle cx={x} cy={y} r={14} fill="transparent" />
                  <circle
                    cx={x}
                    cy={y}
                    r={hoveredIdx === idx ? 5.5 : 3.5}
                    fill={hoveredIdx === idx ? '#FEA619' : '#006B2C'}
                    stroke={hoveredIdx === idx ? '#006B2C' : '#FFFFFF'}
                    strokeWidth={hoveredIdx === idx ? 2 : 1.5}
                  />
                </g>
              ))}

              {labelIndices.map((idx) => {
                const item = coords[idx];
                if (!item) return null;
                return (
                  <text
                    key={item.pt.label}
                    x={item.x}
                    y={187}
                    fontSize="12"
                    fill="#5B6776"
                    textAnchor="middle"
                  >
                    {item.pt.label}
                  </text>
                );
              })}
            </svg>
          </div>

          <div className="min-h-[2.25rem] flex items-center justify-center">
            {activePoint ? (
              <div className="w-full px-3 py-1.5 rounded-lg bg-[#F6F9F4] border border-[#DDE5D9] text-xs text-[#1F2A37] text-center font-medium">
                {activePoint.label} ({activePoint.periodStart} → {activePoint.periodEnd}): {Number(activePoint.count || 0).toLocaleString('vi-VN')} đăng ký
              </div>
            ) : (
              <p className="text-[11px] text-[#5B6776]">
                Di chuột hoặc chọn mốc trên biểu đồ để xem chi tiết số lượng đăng ký.
              </p>
            )}
          </div>
        </div>
      )}

      {footerNote && (
        <p className="text-[11px] text-[#5B6776] text-center">{footerNote}</p>
      )}
    </div>
  );
}
