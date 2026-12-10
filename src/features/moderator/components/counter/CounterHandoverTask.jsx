import React, { useState } from 'react';
import Button from '../../../../components/common/Button.jsx';
import ImageLightbox from '../../../../components/common/ImageLightbox.jsx';
import { formatDeadlineWithCountdown, getDeadlineUrgency, money } from '../WarehouseUi.jsx';
import { degradedSourceLabel, normalizeDegradedSource } from '../../models/degradedCaseModel.js';

const STYLES = {
  ITEM_WITHDRAWAL: {
    title: 'Rút hàng giữa kỳ (Chờ nhận lại)',
    deadlineLabel: 'Hạn lấy:',
    groupTitle: 'Khách đến nhận lại hàng rút giữa kỳ',
    defaultSectionNumber: 2,
    badge: 'bg-[#FFFAEB] text-[#B54708] border border-[#FEDF89]',
    badgeLabel: 'Member rút hàng',
  },
  END_OF_TERM_TAKE_BACK: {
    title: 'Hàng cuối kỳ (Đã chọn nhận lại)',
    deadlineLabel: 'Hạn lấy:',
    groupTitle: 'Khách đến nhận lại hàng hết kỳ ký gửi',
    defaultSectionNumber: 3,
    badge: 'bg-[#F4F3FF] text-[#5925DC] border border-[#D9D6FE]',
    badgeLabel: 'Nhận lại cuối kỳ',
  },
  INVALID_RETURN_PICKUP: {
    title: 'Hàng trả không hợp lệ (Khách nhận lại)',
    deadlineLabel: 'Hạn lấy:',
    groupTitle: 'Nhận lại hàng trả không hợp lệ',
    defaultSectionNumber: 4,
    badge: 'bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA]',
    badgeLabel: 'Người mua nhận hàng trả',
  },
  DEGRADED_ITEM_PICKUP: {
    title: 'Hàng xuống cấp (Member chọn nhận lại + đền một phần)',
    deadlineLabel: 'Hạn lấy:',
    groupTitle: 'Khách đến nhận lại hàng xuống cấp',
    defaultSectionNumber: 5,
    badge: 'bg-[#E8F5E9] text-[#006B2C]',
    badgeLabel: 'Đền một phần & nhận lại',
  },
};

function resolveHandoverPhotos(item) {
  if (!item) return [];
  const seen = new Set();
  const urls = [];
  const push = (val) => {
    const url = typeof val === 'string' ? val.trim() : String(val?.url || val?.imageUrl || '').trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  };
  push(item.thumbnailUrl);
  push(item.productPhotoUrl);
  push(item.photoUrl);
  push(item.coverPhoto);
  push(item.imageUrl);
  push(item.product?.thumbnailUrl);
  push(item.product?.photoUrl);
  for (const list of [item.photos, item.photoUrls, item.product?.photos, item.product?.photoUrls]) {
    if (Array.isArray(list)) list.forEach(push);
  }
  return urls;
}

export function CounterHandoverTasks({
  items = [],
  context,
  sectionNumber,
  setConfirmHandover,
  activeRefId = '',
}) {
  const style = STYLES[context] || STYLES.ITEM_WITHDRAWAL;
  const resolvedNumber = sectionNumber ?? style.defaultSectionNumber;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[#191C19]">
          {resolvedNumber}. {style.groupTitle}
        </h4>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${style.badge}`}>{items.length}</span>
      </div>
      {items.map((item) => (
        <CounterHandoverTask
          key={item.id || item.refId}
          item={item}
          context={context}
          setConfirmHandover={setConfirmHandover}
          activeRefId={activeRefId}
        />
      ))}
    </div>
  );
}

export function CounterHandoverTask({ item, context, setConfirmHandover, activeRefId = '' }) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const style = STYLES[context] || STYLES.ITEM_WITHDRAWAL;
  const withdrawal = context === 'ITEM_WITHDRAWAL';
  const degraded = context === 'DEGRADED_ITEM_PICKUP';
  const degradedSource = degraded ? degradedSourceLabel(item) : null;
  const degradedSourceKind = degraded ? normalizeDegradedSource(item) : null;
  const deadlineValue = degraded
    ? item.pickupDeadline
    : (item.pickupDeadline ||
      item.deadline ||
      item.handoverDeadline ||
      item.warehouseDeadline ||
      item.takeBackDeadline ||
      item.consignEndDate);

  const urgency = getDeadlineUrgency(deadlineValue);
  const photos = resolveHandoverPhotos(item);
  const firstPhoto = photos[0] || null;
  const itemTitle = item.productName || item.itemName || item.productId || 'Sản phẩm bàn giao';

  const isMatched = Boolean(
    activeRefId &&
    (String(item.id || '').toUpperCase() === String(activeRefId).toUpperCase() ||
      String(item.refId || '').toUpperCase() === String(activeRefId).toUpperCase() ||
      String(item.productId || '').toUpperCase() === String(activeRefId).toUpperCase() ||
      String(item.sku || '').toUpperCase() === String(activeRefId).toUpperCase())
  );

  const cardBorderClass = isMatched
    ? 'border border-[#006B2C] ring-2 ring-[#006B2C]/25'
    : urgency === 'overdue'
      ? 'border border-[#F04438] ring-1 ring-[#F04438]/15'
      : urgency === 'urgent'
        ? 'border border-[#F79009] ring-1 ring-[#F79009]/15'
        : 'border border-[#DDE5D9] hover:border-[#C5D4BF]';

  const headerSurfaceClass =
    urgency === 'overdue'
      ? 'bg-[#FEF3F2] border-[#FECDCA]'
      : urgency === 'urgent'
        ? 'bg-[#FFFAEB] border-[#FEDF89]'
        : 'bg-[#F6F9F4] border-[#DDE5D9]';

  const headerTitleClass =
    urgency === 'overdue'
      ? 'text-[#B42318]'
      : urgency === 'urgent'
        ? 'text-[#B54708]'
        : 'text-[#344054]';

  const deadlineTextClass =
    urgency === 'overdue'
      ? 'text-[#B42318] font-semibold'
      : urgency === 'urgent'
        ? 'text-[#B54708] font-semibold'
        : 'text-[#5B6776]';

  return (
              <>
                <div
                  data-deadline-urgency={urgency}
                  className={`rounded-2xl ${cardBorderClass} bg-white overflow-hidden shadow-xs transition-colors`}
                >
                  <div className={`${headerSurfaceClass} border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-semibold ${headerTitleClass}`}>{style.title}</span>
                      {degradedSource && (
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                            degradedSourceKind === 'RETURN'
                              ? 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                              : 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]'
                          }`}
                        >
                          {degradedSource}
                        </span>
                      )}
                      {isMatched && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#006B2C] text-white">
                          Khớp từ chi tiết sản phẩm
                        </span>
                      )}
                    </div>
                    {(!degraded || deadlineValue) && (
                      <span className={`text-[11px] ${deadlineTextClass}`}>
                        {style.deadlineLabel} {formatDeadlineWithCountdown(deadlineValue)}
                      </span>
                    )}
                  </div>
                            <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3.5">
                              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                <div className="w-14 h-14 rounded-xl border border-[#DDE5D9] bg-[#F6F9F4] overflow-hidden flex items-center justify-center shrink-0">
                                  {firstPhoto ? (
                                    <button
                                      type="button"
                                      onClick={() => setLightboxOpen(true)}
                                      className="w-full h-full block cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
                                      title="Phóng to ảnh sản phẩm"
                                    >
                                      <img src={firstPhoto} alt={itemTitle} className="w-full h-full object-cover" />
                                    </button>
                                  ) : (
                                    <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-[#8FA092]">
                                      inventory_2
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="font-bold text-sm text-[#191C19] truncate">{itemTitle}</p>
                                  <p className="text-xs text-[#5B6776] mt-0.5">
                                    Mã SP: <span className="font-mono font-bold text-[#191C19]">{item.productId || item.id}</span>
                                    {item.sku && <span className="font-mono font-bold text-[#191C19] ml-1"> · Mã hàng hóa: {item.sku}</span>}
                                    {withdrawal && (
                                      <>
                    {' '}
                                        · Phí rút:{' '}
                                        {Number(item.feeCharged) > 0 ? (
                                          <>
                                            <span className="font-bold text-[#191C19]">{money(item.feeCharged)}</span>
                                            {item.feePaid || item.feePaidAt ? (
                                              <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#E8F5E9] text-[#006B2C]">
                                                ✓ Đã đóng phí
                                              </span>
                                            ) : (
                                              <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FFEBEE] text-[#BA1A1A]">
                                                ⚠ Chưa đóng phí
                                              </span>
                                            )}
                                          </>
                                        ) : (
                      <span className="font-bold text-[#006B2C]">Miễn phí</span>
                                        )}
                                      </>
                )}
                                {degraded && (
                                  <>
                                    {' '}
                                    · Tiền đền:{' '}
                                    <span className="font-bold text-[#006B2C]">
                                      {money(item.paidAmount ?? item.compensationAmount)}
                                    </span>{' '}
                                    (đã vào ví Member)
                                  </>
                                )}
                              </p>
                            </div>
          </div>
                      <Button
                        type="button"
                        className={`${isMatched ? 'bg-[#006B2C] hover:bg-[#005523]' : 'bg-[#2b2b2b] hover:bg-black'
                          } text-white text-xs font-bold py-2 px-3.5 whitespace-nowrap shrink-0`}
                        onClick={() => setConfirmHandover({ item, context })}
                      >
                        Bàn giao cho khách
                      </Button>
                  </div>
                </div>
              {lightboxOpen && photos.length > 0 && (
                <ImageLightbox
                  isOpen={lightboxOpen}
                  onClose={() => setLightboxOpen(false)}
                  images={photos}
                  initialIndex={0}
                  title={itemTitle}
                />
              )}
            </>
          );
}

          export default CounterHandoverTasks;
