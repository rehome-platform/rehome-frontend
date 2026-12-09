import { EndTermInventoryRow } from '../components/endTerm/EndTermInventoryRow.jsx';
import { useEndTermDetail } from '../hooks/useEndTermDetail.jsx';

import {
  EndTermConfirmDialog,
  EndTermReconsignPanel,
  EndTermTransferPanel,
  EndTermProductSummary,
} from '../components/endTerm/EndTermSections.jsx';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Button, { getButtonClasses } from '../../../components/common/Button.jsx';

import { endTermService } from '../services/warehouseApi.js';

import { usePhase2, useResource } from "../hooks/warehouseHooks.jsx";
import {
  listItems,
  normalizeUnclaimedItem,
  filterUnclaimedItems,
  hasNoEndTermActions,
  isInvalidReturnUnclaimed,
  ownsClaim,
} from "../models/warehouseModel.js";
import { Page, Card, ResourceState, MemberSummary, Pager, date, formatDeadlineWithCountdown, money } from "../components/WarehouseUi.jsx";
import ReceiptPanel from '../components/ReceiptPanel.jsx';
import { productStatusKey } from '../../../constants/productStatus.js';
import {
  RECONSIGN_STATUS,
  RECONSIGN_STATUS_META,
  counterResponseTimestamp,
  isCounterResponseOverdue,
  normalizeReConsignStatus,
  sortPendingPricingRows,
} from '../models/reConsignModel.js';

const END_TERM_STATUS_TABS = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'TERM_EXPIRED', label: 'Hết kỳ – chờ xử lý' },
  { value: 'NEGOTIATING', label: 'Đang thương lượng' },
  { value: 'PENDING_TAKE_BACK', label: 'Chờ khách đến nhận lại' },
  { value: 'UNCLAIMED', label: 'Quá hạn nhận lại' },
  { value: 'WITHDRAWN', label: 'Đã hoàn trả người bán' },
];

function endTermTabBucket(item) {
  const key = productStatusKey(item);
  if (key === 'WAREHOUSE_NEGOTIATING') return 'NEGOTIATING';
  if (key === 'WAREHOUSE_TERM_EXPIRED' || key === 'WAREHOUSE') return 'TERM_EXPIRED';
  if (key === 'PENDING_TAKE_BACK') return 'PENDING_TAKE_BACK';
  if (key === 'UNCLAIMED') return 'UNCLAIMED';
  if (key === 'WITHDRAWN') return 'WITHDRAWN';
  if (key === 'DONATED') return 'DONATED';
  return 'OTHER';
}

function EndTermDetail({ sku, listItem, onClose, onChanged }) {
  const model = useEndTermDetail({ sku, listItem, onClose, onChanged });
  return (
    <Card>
      <div className="flex flex-wrap justify-between items-center gap-2 border-b border-neutral pb-3">
        <h2 className="text-base sm:text-lg font-semibold text-text tracking-tight">
          Xử lý chi tiết: <span className="font-mono text-primary">{sku}</span>
        </h2>
        {onClose && (
          <Button variant="outline" size="sm" onClick={onClose}>
            Đóng chi tiết
          </Button>
        )}
      </div>

      <ResourceState resource={model.resource} />

      {model.feedback && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-800 flex justify-between items-center"
        >
          <span>{model.feedback.message}</span>
          <button
            type="button"
            className="text-emerald-700 hover:text-emerald-900 font-semibold ml-3"
            onClick={() => model.setFeedback(null)}
          >
            Đóng
          </button>
        </div>
      )}

      {model.data && (() => {
        const hideConsignorAsOwner = isInvalidReturnUnclaimed(model.data);
        const resolvedMember = hideConsignorAsOwner
          ? null
          : model.data.member || (
              (model.data.memberFullName || model.data.memberName || model.data.memberCode)
                ? {
                    fullName: model.data.memberFullName || model.data.memberName || null,
                    memberCode: model.data.memberCode || null,
                  }
                : null
            );
        return (
        <div className="space-y-4">
          {resolvedMember && <MemberSummary member={resolvedMember} />}

          <EndTermProductSummary data={model.data} />

          {/* Trường hợp sản phẩm đã chuyển giao từ thiện */}
          {model.isDonated && (
            <div className="rounded-xl border border-neutral bg-background p-4 text-text text-sm">
              <p className="font-semibold">Sản phẩm đã được chuyển giao từ thiện</p>
              <p className="mt-1 text-xs text-textSecondary">
                Sản phẩm này đã hoàn tất thủ tục bàn giao tổ chức đối tác và ghi nhận vào nhật ký hệ thống. Không còn thao tác khả dụng.
              </p>
            </div>
          )}

          {/* Form chuyển giao cho tổ chức từ thiện */}
          {model.showTransfer && (
            <EndTermTransferPanel {...model.sections.EndTermTransferPanel} />
          )}

          {/* Bàn giao nhận lại cuối kỳ */}
          {model.data.allowedActions?.includes('HANDOVER') && !model.isDonated && (
            <div className="space-y-3 rounded-xl border border-neutral p-4 bg-background">
              <h3 className="text-sm font-semibold text-text">Bàn giao nhận lại cuối kỳ tại quầy</h3>
              {!model.identified && (
                <div className="text-sm">
                  <p className="text-textSecondary">
                    Yêu cầu kiểm tra danh tính Member trước khi bàn giao sản phẩm:
                  </p>
                  <Link
                    className="text-primary font-medium underline inline-block mt-1"
                    to={
                      resolvedMember?.memberCode
                        ? `/moderator/counter?memberCode=${encodeURIComponent(resolvedMember.memberCode)}&refId=${encodeURIComponent(sku)}`
                        : '/moderator/counter'
                    }
                  >
                    Chuyển sang Quầy tiếp nhận để xác nhận CCCD/SĐT
                  </Link>
                </div>
              )}
              <Button disabled={!model.identified} onClick={() => model.setConfirm('HANDOVER')}>
                Bàn giao nhận lại cuối kỳ
              </Button>
            </div>
          )}

          {/* Tái ký gửi tại quầy */}
          {model.data.allowedActions?.includes('RE_CONSIGN') && !model.isDonated && (
            <EndTermReconsignPanel {...model.sections.EndTermReconsignPanel} />
          )}

          {(model.data.newReceiptId || model.receiptId) && (
            <ReceiptPanel receiptId={model.data.newReceiptId || model.receiptId} />
          )}

          {hasNoEndTermActions(model.data, { showTransfer: model.showTransfer, isDonated: model.isDonated, receiptId: model.receiptId }) && (
              <p className="text-textSecondary text-sm">Không có thao tác khả dụng ở trạng thái hiện tại.</p>
            )}
        </div>
        );
      })()}

      {/* Modal xác nhận */}
      <EndTermConfirmDialog
        confirm={model.confirm}
        resource={model.resource}
        setConfirm={model.setConfirm}
        sku={sku}
        price={model.price}
        data={model.data}
        partner={model.partner}
        run={model.run}
      />
    </Card>
  );
}

export default function EndOfTermPage() {
  const session = usePhase2();
  const currentUserId = session?.scope?.userId || session?.user?.accountId || session?.user?.id || null;
  const [search, setSearch] = useSearchParams();
  const page = Math.max(0, Number(search.get('page')) || 0);
  const sku = search.get('sku');
  const [keyword, setKeyword] = useState('');
  const rawTab = String(search.get('tab') || 'ALL').toUpperCase();
  const validTabValues = new Set([...END_TERM_STATUS_TABS.map((t) => t.value), 'DONATED']);
  const statusTab = validTabValues.has(rawTab) ? rawTab : 'ALL';
  const setStatusTab = (nextTab) => {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (!nextTab || nextTab === 'ALL') {
          next.delete('tab');
        } else {
          next.set('tab', nextTab);
        }
        return next;
      },
      { replace: true },
    );
  };
  const detailSectionRef = useRef(null);

  useEffect(() => {
    if (sku && detailSectionRef.current) {
      detailSectionRef.current.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [sku]);

  const list = useResource((options) => endTermService.list({ page }, options), [page], {
    cacheKey: `end-of-term:list:${page}`,
  });
  const pendingPricing = useResource((options) => endTermService.pendingPricing(options), [], {
    cacheKey: 'end-of-term:pending-pricing',
  });
  const sortedPendingPricing = useMemo(
    () => sortPendingPricingRows(Array.isArray(pendingPricing.data) ? pendingPricing.data : []),
    [pendingPricing.data],
  );
  const filteredPendingPricing = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    if (!term) return sortedPendingPricing;
    return sortedPendingPricing.filter((row) => {
      const id = String(row.productId || row.sku || '').toLowerCase();
      const name = String(row.productName || '').toLowerCase();
      return id.includes(term) || name.includes(term);
    });
  }, [sortedPendingPricing, keyword]);
  const rawItems = listItems(list.data);
  const normalizedItems = useMemo(
    () => rawItems.map(normalizeUnclaimedItem).filter(Boolean),
    [rawItems],
  );

  const filteredItems = useMemo(
    () => filterUnclaimedItems(normalizedItems, keyword),
    [normalizedItems, keyword],
  );
  const statusCounts = useMemo(() => {
    const counts = {
      ALL: filteredItems.length,
      TERM_EXPIRED: 0,
      NEGOTIATING: 0,
      PENDING_TAKE_BACK: 0,
      UNCLAIMED: 0,
      WITHDRAWN: 0,
      DONATED: 0,
    };
    for (const item of filteredItems) {
      const bucket = endTermTabBucket(item);
      if (bucket in counts) counts[bucket] += 1;
    }
    return counts;
  }, [filteredItems]);
  const visibleStatusTabs = useMemo(() => {
    const tabs = [...END_TERM_STATUS_TABS];
    if (statusCounts.DONATED > 0) {
      tabs.push({ value: 'DONATED', label: 'Đã quyên góp' });
    }
    return tabs;
  }, [statusCounts.DONATED]);
  const tabFilteredItems = useMemo(() => {
    if (statusTab === 'ALL') return filteredItems;
    return filteredItems.filter((item) => endTermTabBucket(item) === statusTab);
  }, [filteredItems, statusTab]);
  const totalEndTermCount = keyword.trim()
    ? filteredItems.length
    : (list.data?.totalElements ?? filteredItems.length);
  const selectedListItem = useMemo(
    () => (sku ? normalizedItems.find((item) => item.sku === sku) || null : null),
    [normalizedItems, sku],
  );

  const change = (key, value) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value == null) {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
      return next;
    });

  return (
    <Page
      apiColors={true}
      title="Xử lý hàng cuối kỳ & Vô thừa nhận"
      subtitle="Quản lý sản phẩm quá hạn nhận lại, xác nhận chuyển giao từ thiện cho đối tác và hỗ trợ bàn giao tại quầy."
      actions={
        <div className="flex gap-2">
          <Link
            to="/moderator/counter"
            className={getButtonClasses({ variant: 'outline', className: 'whitespace-nowrap' })}
          >
            Quầy tiếp nhận
          </Link>
          <Button
            variant="outline"
            onClick={() => {
              list.refresh();
              pendingPricing.refresh();
            }}
            className="gap-1.5 whitespace-nowrap"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">refresh</span>
            <span>Tải lại</span>
          </Button>
        </div>
      }
    >
      {/* Thanh tìm kiếm và bộ lọc */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral/80 bg-white px-4 py-3 shadow-card min-w-0">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[240px]">
          <span
            aria-hidden="true"
            className="material-symbols-outlined text-textSecondary text-base absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          >
            search
          </span>
          <input
            id="end-of-term-search"
            name="endOfTermSearch"
            type="search"
            aria-label="Tìm theo Mã hàng hóa hoặc tên sản phẩm"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo Mã hàng hóa hoặc tên sản phẩm..."
            className="w-full rounded-xl border border-neutral bg-white pl-9 pr-8 py-1.5 text-xs text-text placeholder:text-textSecondary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {keyword && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setKeyword('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-textSecondary hover:text-text font-bold px-1 cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>
        <div className="text-xs text-textSecondary leading-relaxed break-words">
          {filteredPendingPricing.length > 0 ? (
            <>
              Chờ chốt giá: <span className="font-semibold text-text">{filteredPendingPricing.length}</span>
              {' · '}Cuối kỳ &amp; vô thừa nhận: <span className="font-semibold text-text">{totalEndTermCount}</span> món
            </>
          ) : (
            <>
              Tổng số: <span className="font-semibold text-text">{totalEndTermCount}</span> món chờ xử lý
            </>
          )}
        </div>
      </div>

      <ResourceState resource={list} empty={!filteredItems.length && !filteredPendingPricing.length} />

      {pendingPricing.error && !list.error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-xs text-[#B42318] flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Không tải được danh sách ký gửi lại chờ chốt giá: {pendingPricing.error.message || 'Vui lòng thử lại.'}
          </span>
          <Button variant="outline" size="sm" onClick={() => pendingPricing.refresh()}>
            Thử lại
          </Button>
        </div>
      )}

      {/* Danh sách ký gửi lại – chờ chốt giá mới (GET /end-of-term-decisions/pending-pricing) */}
      {filteredPendingPricing.length > 0 && (
        <Card
          title="Danh sách ký gửi lại – chờ chốt giá mới"
          actions={
            <span className="text-xs font-semibold text-textSecondary">
              {filteredPendingPricing.length} yêu cầu
            </span>
          }
        >
          <div className="overflow-x-auto rounded-xl border border-neutral/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-neutral bg-background text-[11px] font-semibold text-textSecondary">
                  <th className="py-2.5 px-3 w-[32%] min-w-[180px]">Sản phẩm</th>
                  <th className="py-2.5 px-3 w-[18%] text-left whitespace-nowrap">Giá hiện tại / Đề xuất</th>
                  <th className="py-2.5 px-3 w-[16%] whitespace-nowrap">Trạng thái</th>
                  <th className="py-2.5 px-3 w-[20%]">Cập nhật / Hạn phản hồi</th>
                  <th className="py-2.5 px-3 w-[14%] text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral/80 bg-white">
                {filteredPendingPricing.map((row) => {
                  const status = normalizeReConsignStatus(row.reConsignStatus, { hasDecision: Boolean(row.decisionId) });
                  const meta = RECONSIGN_STATUS_META[status] || RECONSIGN_STATUS_META.AWAITING_PRICE;
                  const overdue = isCounterResponseOverdue(row);
                  const ts = status === RECONSIGN_STATUS.COUNTER_OFFERED ? counterResponseTimestamp(row) : row.decidedAt;
                  const isCounterRow = status === RECONSIGN_STATUS.COUNTER_OFFERED;
                  return (
                    <tr
                      key={row.decisionId || row.productId}
                      className={
                        overdue
                          ? 'border-l-4 border-l-[#B42318] bg-[#FEF3F2]/60'
                          : 'hover:bg-[#F6F9F4]/60 transition-colors'
                      }
                    >
                      <td className="py-2.5 px-3 align-middle">
                        <p className="text-xs font-semibold text-text leading-snug break-words line-clamp-2">{row.productName || '—'}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-textSecondary whitespace-nowrap">{row.productId}</p>
                      </td>
                      <td className="py-2.5 px-3 text-left whitespace-nowrap align-middle">
                        <p className="text-xs font-semibold text-text tabular-nums">
                          {row.currentPrice != null ? money(row.currentPrice) : '—'}
                        </p>
                        {row.previousAgreedPrice != null && (
                          <p className="mt-0.5 text-[11px] text-textSecondary tabular-nums">
                            {isCounterRow ? 'ReHome đề xuất' : 'Giá cũ'}: {money(row.previousAgreedPrice)}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          {isCounterRow && row.memberCounterPrice != null && (
                            <span className="text-[11px] font-semibold text-[#B42318] tabular-nums whitespace-nowrap">
                              Member trả: {money(row.memberCounterPrice)}
                            </span>
                          )}
                          {overdue && (
                            <span className="text-[11px] font-semibold text-[#B42318] whitespace-nowrap">
                              Quá hạn phản hồi
                            </span>
                          )}
                          {isCounterRow && row.claimedBy && (() => {
                            const isMine =
                              ownsClaim(row, currentUserId) || ownsClaim(row, session?.user?.email);
                            return (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold border whitespace-nowrap ${
                                  isMine
                                    ? 'bg-[#ECFDF3] text-[#067647] border-[#ABEFC6]'
                                    : 'bg-[#F2F4F7] text-[#344054] border-[#D0D5DD]'
                                }`}
                              >
                                {isMine
                                  ? 'Bạn đang phụ trách'
                                  : row.claimedByName
                                    ? `Moderator khác đang giữ (${row.claimedByName})`
                                    : 'Moderator khác đang giữ'}
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] leading-snug text-textSecondary align-middle">
                        {isCounterRow && row.moderatorResponseDeadline ? (
                          <div className="space-y-0.5">
                            <p className={`font-semibold ${overdue ? 'text-[#B42318]' : 'text-text'}`}>
                              Hạn phản hồi: {formatDeadlineWithCountdown(row.moderatorResponseDeadline)}
                            </p>
                            {ts && <p className="text-textSecondary">Gửi lúc: {date(ts)}</p>}
                          </div>
                        ) : (
                          ts ? date(ts) : '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap align-middle">
                        <Link
                          to={`/moderator/inventory/${encodeURIComponent(row.productId)}/re-consign`}
                          className={getButtonClasses({
                            variant: 'primary',
                            size: 'sm',
                            className: 'whitespace-nowrap',
                          })}
                        >
                          {status === RECONSIGN_STATUS.COUNTER_OFFERED
                            ? 'Phản hồi trả giá'
                            : status === RECONSIGN_STATUS.AWAITING_PRICE
                              ? 'Chốt giá mới'
                              : 'Theo dõi'}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Danh sách sản phẩm */}
      {filteredItems.length > 0 && (
        <Card
          title="Danh sách sản phẩm cuối kỳ & vô thừa nhận"
          actions={
            <span className="text-xs font-semibold text-textSecondary">
              {tabFilteredItems.length} sản phẩm
            </span>
          }
        >
          {/* Hàng tab lọc trạng thái giống Quản lý sản phẩm */}
          <div
            role="tablist"
            aria-label="Lọc trạng thái hàng cuối kỳ"
            className="flex flex-wrap items-center gap-2 pb-3 border-b border-neutral/70"
          >
            {visibleStatusTabs.map((tab) => {
              const isActive = statusTab === tab.value;
              const count = statusCounts[tab.value] ?? 0;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setStatusTab(tab.value)}
                  className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl border font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#006B2C] text-white border-[#006B2C] shadow-xs'
                      : 'bg-white text-textSecondary border-neutral hover:bg-[#F6F9F4] hover:text-text'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
                      isActive ? 'bg-white/20 text-white' : 'bg-background text-textSecondary'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {tabFilteredItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral bg-background/50 p-6 text-center text-xs text-textSecondary space-y-2">
              <p>Không có sản phẩm nào trong mục trạng thái này.</p>
              <button
                type="button"
                onClick={() => setStatusTab('ALL')}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                Xem tất cả ({filteredItems.length})
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral/80 overflow-hidden bg-white">
              <div className="hidden md:grid md:grid-cols-[minmax(0,1.65fr)_minmax(175px,1fr)_minmax(0,1.4fr)_minmax(140px,auto)] md:items-center md:gap-3 border-b border-neutral bg-background px-3.5 py-2.5 text-[11px] font-semibold text-textSecondary">
                <span>Sản phẩm</span>
                <span>Trạng thái</span>
                <span>Ghi chú / Thời hạn</span>
                <span className="text-right">Thao tác</span>
              </div>
              <div className="divide-y divide-neutral/80">
                {tabFilteredItems.map((item) => (
                  <EndTermInventoryRow key={item.sku} item={item} sku={sku} change={change} />
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Phân trang */}
      {!!list.data && (
        <Pager
          page={page}
          totalPages={list.data.totalPages}
          onChange={(value) => change('page', value)}
        />
      )}

      {/* Khối xử lý chi tiết sản phẩm */}
      {sku && (
        <div id="end-term-detail-section" ref={detailSectionRef} className="scroll-mt-4">
          <EndTermDetail
            key={sku}
            sku={sku}
            listItem={selectedListItem}
            onClose={() => change('sku', null)}
            onChanged={list.refresh}
          />
        </div>
      )}
    </Page>
  );
}
