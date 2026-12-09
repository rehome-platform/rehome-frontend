import React from "react";
import { Link } from 'react-router-dom';

import Button, { getButtonClasses } from "../../../../components/common/Button.jsx";

import { Status, date, formatDeadlineWithCountdown } from "../WarehouseUi.jsx";
import { isCounterResponseOverdue } from "../../models/reConsignModel.js";
import {
  UNCLAIMED_REASON,
  formatUnclaimedSourceLabel,
  normalizeUnclaimedReason,
} from "../../models/endTermModel.js";
import { productStatusKey, resolveProductStatusLabel } from "../../../../constants/productStatus.js";

export function EndTermInventoryRow({ item, sku, change }) {
  const isProposed = item.reConsignStatus === 'PROPOSAL_SENT' || item.reConsignStatus === 'PROPOSED';
  const isCountered = item.reConsignStatus === 'COUNTER_OFFERED';
  const counterOverdue = isCounterResponseOverdue(item);
  const isPendingTakeBack = Boolean(
    item.status === 'WITHDRAWN' &&
      (item.pendingTakeBack === true ||
        (item.decision === 'TAKE_BACK' && !item.takenBackAt && item.pendingTakeBack !== false)),
  );
  const takeBackDeadline = item.takeBackDeadline || item.pickupDeadline || null;
  const isSelected = sku === item.sku;
  const warehouseNote =
    item.status === 'WAREHOUSE'
      ? isCountered
        ? counterOverdue
          ? 'Member trả giá (Quá hạn phản hồi)'
          : 'Member trả giá'
        : isProposed
          ? 'Chờ Member xác nhận biên nhận'
          : item.pricingEligible
            ? 'Chờ thương lượng giá'
            : 'Chờ Member chọn phương án'
      : null;
  const hasSecondaryInfo = Boolean(
    warehouseNote || (isPendingTakeBack && takeBackDeadline) || item.deadline || item.status === 'UNCLAIMED',
  );
  const unclaimedReason = item.status === 'UNCLAIMED' ? normalizeUnclaimedReason(item.unclaimedReason) : null;
  const unclaimedSourceLabel = formatUnclaimedSourceLabel(item);
  const unclaimedBadgeClass =
    unclaimedReason === UNCLAIMED_REASON.INVALID_RETURN_NOT_COLLECTED
      ? 'border-rose-200 bg-rose-50 text-rose-800'
      : unclaimedReason === UNCLAIMED_REASON.DEGRADED_NO_DECISION
        ? 'border-orange-200 bg-orange-50 text-orange-800'
        : 'border-amber-200 bg-amber-50 text-amber-800';

  return (
    <div
      className={`grid grid-cols-1 gap-2 px-3.5 py-2.5 transition-colors md:grid-cols-[minmax(0,1.65fr)_minmax(175px,1fr)_minmax(0,1.4fr)_minmax(140px,auto)] md:items-center md:gap-3 ${
        counterOverdue
          ? 'border-l-4 border-l-[#B42318] bg-[#FEF3F2]/60'
          : isSelected
            ? 'bg-primary/5'
            : 'hover:bg-[#F6F9F4]/60'
      }`}
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold text-text leading-snug break-words line-clamp-2">{item.name}</p>
        <p className="mt-0.5 font-mono text-[11px] text-textSecondary whitespace-nowrap">{item.sku}</p>
      </div>

      <div className="flex items-center">
        <Status label={resolveProductStatusLabel(item)} className="text-[11px] py-0.5">
          {productStatusKey(item)}
        </Status>
      </div>

      <div className="flex flex-col items-start gap-1 text-[11px] leading-snug text-textSecondary min-w-0">
        {warehouseNote && (
          <span className={counterOverdue ? 'font-semibold text-[#B42318]' : 'text-textSecondary'}>
            {warehouseNote}
          </span>
        )}
        {isPendingTakeBack && takeBackDeadline && (
          <span className="font-semibold text-[#B54708]">
            Hạn lấy: {formatDeadlineWithCountdown(takeBackDeadline)}
          </span>
        )}
        {item.deadline && (
          <span>
            Hạn: <span className="font-medium text-text">{date(item.deadline)}</span>
          </span>
        )}
        {item.status === 'UNCLAIMED' && (
          <span
            data-testid="unclaimed-source-label"
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium leading-snug ${unclaimedBadgeClass}`}
          >
            {unclaimedSourceLabel || 'Đã quá hạn xử lý'}
          </span>
        )}
        {!hasSecondaryInfo && <span className="hidden md:inline text-textSecondary">—</span>}
      </div>

      <div className="flex items-center md:justify-end">
        {item.pricingEligible || isProposed || isCountered ? (
          <Link
            className={getButtonClasses({ variant: 'primary', size: 'sm', className: 'whitespace-nowrap' })}
            to={`/moderator/inventory/${encodeURIComponent(item.sku)}/re-consign`}
          >
            {isCountered ? 'Phản hồi trả giá' : isProposed ? 'Theo dõi xác nhận' : 'Đàm phán giá'}
          </Link>
        ) : (
          <Button
            size="sm"
            variant={isSelected ? 'primary' : 'outline'}
            className="whitespace-nowrap"
            onClick={() => change('sku', item.sku)}
          >
            {isSelected ? 'Đang mở' : 'Mở xử lý'}
          </Button>
        )}
      </div>
    </div>
  );
}
