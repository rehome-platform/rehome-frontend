import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, ConfirmDialog, Modal, ImageLightbox } from '../../../components/common/index.js';
import { getButtonClasses } from '../../../components/common/Button.jsx';
import ReceiptPanel from '../components/ReceiptPanel.jsx';
import { inventoryService } from '../services/inventoryApi.js';
import { endTermService } from '../services/endTermApi.js';
import { consignmentService } from '../services/consignmentApi.js';
import { queueService } from '../services/warehouseApi.js';
import { pricingForProduct } from '../services/endTermPricingApi.js';
import { usePhase2, useResource } from '../hooks/warehouseHooks.jsx';
import { ownsClaim, resolveInventoryTermAndRates, validMoney } from '../models/warehouseModel.js';
import { formatConditionLabel } from '../models/consignmentModel.js';
import { DEFAULT_SYSTEM_CONFIGS, readEffectiveConsignmentConfig } from '../../../configs/systemParams.config.js';
import { formatVndDigits, parseVndDigits } from '../../../utils/currencyInput.js';
import {
  RECONSIGN_STATUS,
  RECONSIGN_STATUS_META,
  RECONSIGN_HISTORY_ACTION_LABELS,
  RECONSIGN_ACTOR_LABELS,
  normalizeReConsignStatus,
  isCounterResponseOverdue,
  formatReConsignError,
} from '../models/reConsignModel.js';
import { readProposals, rememberProposal, forgetProposal, proposalForProduct } from '../services/reconsignProposalStore.js';
import { Page, Card, ResourceState, Status, date, formatDeadlineWithCountdown, money } from '../components/WarehouseUi.jsx';

const COUNTER_ACTIONS = [
  {
    key: 'ACCEPT',
    label: 'Chấp nhận giá Member',
    hint: 'Tạo biên nhận mới theo đúng mức giá Member đề xuất.',
  },
  {
    key: 'REPROPOSE',
    label: 'Đề xuất giá mới khác',
    hint: 'Đưa ra mức giá bán mới để Member xác nhận (giá sàn tự tính theo tỷ lệ cấu hình).',
  },
  {
    key: 'KEEP',
    label: 'Giữ nguyên giá đã đề xuất',
    hint: 'Giữ nguyên mức giá ReHome đã đề xuất trước đó để Member quyết định lần cuối.',
  },
];

function normalizeCommissionPercent(raw) {
  if (raw == null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num >= 100) return null;
  return num <= 1 ? Number((num * 100).toPrecision(15)) : num;
}

function extractProductPhotos(product) {
  if (!product) return [];
  const rawList =
    Array.isArray(product.photos) && product.photos.length
      ? product.photos
      : Array.isArray(product.photoUrls) && product.photoUrls.length
        ? product.photoUrls
        : [product.thumbnailUrl || product.imageUrl].filter(Boolean);
  return rawList
    .map((entry) => (typeof entry === 'string' ? entry.trim() : String(entry?.url || entry?.imageUrl || '').trim()))
    .filter(Boolean);
}

export default function ReConsignNegotiationPage() {
  const { sku } = useParams();
  return <Negotiation key={sku} sku={sku} />;
}

function Negotiation({ sku }) {
  const session = usePhase2();
  const [proposedPrice, setProposedPrice] = useState('');
  const [moderatorNote, setModeratorNote] = useState('');

  const [counterAction, setCounterAction] = useState('');
  const [reproposePrice, setReproposePrice] = useState('');
  const [counterNote, setCounterNote] = useState('');

  const [receiptId, setReceiptId] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [confirmPayload, setConfirmPayload] = useState(null);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  const wasWaiting = useRef(false);
  const dirty = useRef(false);

  const resource = useResource(async (options) => {
    const [product, pricing] = await Promise.all([
      inventoryService.read(sku, options),
      endTermService.pendingPricing(options),
    ]);
    const request = pricingForProduct(pricing, product.id || sku);
    const proposal = proposalForProduct(readProposals(options), { ...product, id: product.id || sku }, request);
    if (proposal && product.status !== 'WAREHOUSE') forgetProposal(product.id || sku, options);
    return { product, request, proposal };
  }, [sku], {
    invalidatePrefixes: ['inventory:', 'end-of-term:', 'queue:', 'history:'],
  });

  const product = resource.data?.product;
  const request = resource.data?.request;
  const proposal = resource.data?.proposal;
  const decisionObj = product?.endOfTermDecision || null;

  const decisionId = request?.decisionId || decisionObj?.id || null;
  const rawReConsignStatus = request?.reConsignStatus ?? decisionObj?.reConsignStatus ?? product?.reConsignStatus ?? null;
  const reConsignStatus = normalizeReConsignStatus(rawReConsignStatus, {
    productStatus: product?.status,
    currentTerm: product?.currentTerm,
    hasProposal: Boolean(submitted || proposal),
    hasReceipt: Boolean(request?.newReceiptId || decisionObj?.newReceiptId || product?.newReceiptId),
    hasDecision: Boolean(request?.decisionId),
  });

  const statusMeta = reConsignStatus ? RECONSIGN_STATUS_META[reConsignStatus] : null;

  const confirmed = Boolean(
    reConsignStatus === RECONSIGN_STATUS.CONFIRMED ||
    (product?.status === 'ON_SALE' && product.currentTerm === 1 && (wasWaiting.current || proposal)),
  );
  const isDeclinedOrExpired =
    reConsignStatus === RECONSIGN_STATUS.DECLINED ||
    reConsignStatus === RECONSIGN_STATUS.EXPIRED;
  const isCounterOffered = !confirmed && !isDeclinedOrExpired && reConsignStatus === RECONSIGN_STATUS.COUNTER_OFFERED;
  const waiting = !confirmed && !isDeclinedOrExpired && !isCounterOffered &&
    ['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(product?.status) &&
    (submitted || proposal || reConsignStatus === RECONSIGN_STATUS.PROPOSED);
  const eligible = !confirmed && !isDeclinedOrExpired && !isCounterOffered && !waiting &&
    ['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(product?.status) &&
    Boolean(request?.decisionId);

  const activeNewReceiptId =
    receiptId ||
    request?.newReceiptId ||
    decisionObj?.newReceiptId ||
    product?.newReceiptId ||
    proposal?.receiptId ||
    null;

  const newReceiptResource = useResource(
    async (options) => {
      try {
        return await consignmentService.receipt(activeNewReceiptId, options);
      } catch {
        return null;
      }
    },
    [activeNewReceiptId],
    { enabled: Boolean(activeNewReceiptId) },
  );
  const newReceipt = newReceiptResource.data || null;

  const memberCounterPrice =
    request?.memberCounterPrice ?? decisionObj?.memberCounterPrice ?? newReceipt?.memberCounterPrice ?? product?.memberCounterPrice ?? null;
  const memberCounterNote =
    request?.memberCounterNote ?? decisionObj?.memberCounterNote ?? newReceipt?.memberCounterNote ?? product?.memberCounterNote ?? '';
  const counteredAt = request?.counteredAt ?? request?.counterOfferedAt ?? decisionObj?.counteredAt ?? decisionObj?.counterOfferedAt ?? null;
  const moderatorResponseDeadline =
    request?.moderatorResponseDeadline ??
    decisionObj?.moderatorResponseDeadline ??
    product?.moderatorResponseDeadline ??
    null;
  const counterRoundsUsed =
    request?.counterRoundsUsed ?? decisionObj?.counterRoundsUsed ?? newReceipt?.counterRoundsUsed ?? null;
  const maxCounterRounds =
    request?.maxCounterRounds ?? decisionObj?.maxCounterRounds ?? newReceipt?.maxCounterRounds ?? 2;
  const isMemberOutOfCounterRounds =
    counterRoundsUsed != null &&
    maxCounterRounds != null &&
    Number(counterRoundsUsed) >= Number(maxCounterRounds);
  const proposalDeadline =
    request?.proposalDeadline ?? decisionObj?.proposalDeadline ?? newReceipt?.proposalDeadline ?? null;
  const declineReason = request?.declineReason ?? decisionObj?.declineReason ?? null;
  const declinedAt = request?.declinedAt ?? decisionObj?.declinedAt ?? null;
  const pickupDeadline = request?.pickupDeadline ?? decisionObj?.pickupDeadline ?? product?.pickupDeadline ?? null;
  const negotiationHistory =
    (Array.isArray(request?.negotiationHistory) && request.negotiationHistory.length > 0 && request.negotiationHistory) ||
    (Array.isArray(decisionObj?.negotiationHistory) && decisionObj.negotiationHistory.length > 0 && decisionObj.negotiationHistory) ||
    (Array.isArray(newReceipt?.negotiationHistory) && newReceipt.negotiationHistory.length > 0 && newReceipt.negotiationHistory) ||
    (Array.isArray(product?.negotiationHistory) && product.negotiationHistory.length > 0 && product.negotiationHistory) ||
    [];

  const counterOverdue = isCounterOffered && isCounterResponseOverdue({
    reConsignStatus: RECONSIGN_STATUS.COUNTER_OFFERED,
    overdue: request?.overdue ?? decisionObj?.overdue ?? product?.overdue,
    moderatorResponseDeadline,
    counteredAt,
    decidedAt: request?.decidedAt || decisionObj?.decidedAt,
  });

  const counterQueueItemId = request?.queueItemId ?? decisionObj?.queueItemId ?? null;
  const counterClaimedBy = request?.claimedBy ?? decisionObj?.claimedBy ?? null;
  const counterClaimedByName = request?.claimedByName ?? decisionObj?.claimedByName ?? '';
  const currentUserId = session?.scope?.userId || session?.user?.accountId || session?.user?.id || null;
  const isCounterOwnedByMe = Boolean(
    counterClaimedBy &&
    (ownsClaim({ claimedBy: counterClaimedBy }, currentUserId) ||
      ownsClaim({ claimedBy: counterClaimedBy }, session?.user?.email)),
  );
  const isCounterLockedByOther = Boolean(isCounterOffered && counterClaimedBy && !isCounterOwnedByMe);

  const handleClaimCounter = async () => {
    if (!counterQueueItemId || resource.busy) return;
    setActionError('');
    await resource.mutate((options) => queueService.claim(counterQueueItemId, options), {
      onSuccess: () => setFeedback('Đã nhận phụ trách cuộc thương lượng giá này.'),
      onError: (err) => setActionError(formatReConsignError(err)),
    });
  };

  const handleReleaseCounter = async () => {
    if (!counterQueueItemId || resource.busy) return;
    setActionError('');
    await resource.mutate((options) => queueService.release(counterQueueItemId, options), {
      onSuccess: () => setFeedback('Đã nhả cuộc thương lượng giá về hàng đợi để Moderator khác tiếp nhận.'),
      onError: (err) => setActionError(formatReConsignError(err)),
    });
  };

  useEffect(() => {
    if (!product) return;
    if (['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(product.status) && (request?.decisionId || proposal || submitted)) {
      wasWaiting.current = true;
    }
    if (confirmed) {
      wasWaiting.current = true;
      setFeedback('');
    }
    if (['UNCLAIMED', 'DONATED', 'RETURNED', 'DESTROYED', 'SOLD'].includes(product.status)) {
      setFeedback('');
    }
    if (!dirty.current && request?.currentPrice != null) {
      setProposedPrice(String(request.currentPrice));
    }
    if (!dirty.current && proposal?.proposedPrice != null) {
      setProposedPrice(String(proposal.proposedPrice));
    }
    const nextReceiptId = request?.newReceiptId || decisionObj?.newReceiptId || product.newReceiptId || proposal?.receiptId || null;
    if (nextReceiptId) setReceiptId(nextReceiptId);
  }, [product, request, decisionObj, confirmed, proposal, submitted]);

  const isPriceValid = validMoney(proposedPrice);
  const priceError = proposedPrice !== '' && !isPriceValid ? 'Giá tối thiểu phải từ 1.000đ' : null;

  const effectiveConfig = useMemo(() => readEffectiveConsignmentConfig(), [product]);
  const { floorPricePercent, termLengthDays } = resolveInventoryTermAndRates(product || {});
  const reConsignConfirmDays =
    Number(effectiveConfig?.reConsignConfirmDays) || DEFAULT_SYSTEM_CONFIGS.consignment.reConsignConfirmDays;
  const maxTerms =
    (product?.maxRenewals != null
      ? Number(product.maxRenewals)
      : effectiveConfig?.maxRenewals != null
        ? Number(effectiveConfig.maxRenewals)
        : DEFAULT_SYSTEM_CONFIGS.consignment.maxRenewals) + 1;

  // W42d: chỉ tính phần nhận của Member khi có hoa hồng kỳ 1 của biên nhận mới (không có thì bỏ qua).
  const newReceiptCommissionTerm1Percent = normalizeCommissionPercent(
    newReceipt?.commissionRateTerm1 ??
    request?.commissionRateTerm1 ??
    decisionObj?.commissionRateTerm1 ??
    effectiveConfig?.commissionTerm1 ??
    null,
  );
  const estimateMemberPayout = (sellingPrice) => {
    if (newReceiptCommissionTerm1Percent == null) return null;
    const numeric = Number(sellingPrice);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    return Math.round(numeric * (1 - newReceiptCommissionTerm1Percent / 100));
  };

  const productPhotoUrls = useMemo(() => extractProductPhotos(product), [product]);
  const lightboxImages = useMemo(
    () =>
      productPhotoUrls.map((src, idx) => ({
        src,
        alt: `${product?.name || sku} - ảnh ${idx + 1}`,
        caption: `${product?.name || sku} (${idx + 1}/${productPhotoUrls.length})`,
      })),
    [productPhotoUrls, product?.name, sku],
  );
  const conditionDisplay = product?.conditionNote
    ? product.conditionNote
    : product?.condition
      ? formatConditionLabel(product.condition) || product.condition
      : '';

  const isFinalTermEnded = Boolean(
    product &&
    Number(product.currentTerm) >= maxTerms &&
    (Number(product.daysIntoTerm) > termLengthDays ||
      (['WAREHOUSE', 'WAITING_END_OF_TERM'].includes(product.status) &&
        Boolean(decisionId || request?.decisionId || decisionObj?.id || statusMeta))),
  );

  const computedDefaultFloor = isPriceValid ? Math.round(Number(proposedPrice) * (floorPricePercent / 100)) : 0;

  const isReproposePriceValid = counterAction !== 'REPROPOSE' || validMoney(reproposePrice);
  const reproposePriceError = counterAction === 'REPROPOSE' && reproposePrice !== '' && !isReproposePriceValid
    ? 'Giá tối thiểu phải từ 1.000đ'
    : null;
  const computedReproposeFloor = validMoney(reproposePrice)
    ? Math.round(Number(reproposePrice) * (floorPricePercent / 100))
    : 0;
  const isKeepNoteMissing = counterAction === 'KEEP' && !counterNote.trim();

  const keepAgreedPrice =
    newReceipt?.agreedPrice ?? request?.previousAgreedPrice ?? product?.currentPrice ?? null;
  const keepFloorPrice =
    newReceipt?.floorPrice ??
    product?.floorPrice ??
    (keepAgreedPrice != null ? Math.round(Number(keepAgreedPrice) * (floorPricePercent / 100)) : null);

  const executePropose = async (payload) => {
    await resource.mutate(async (options) => {
      const result = await endTermService.proposeReConsignPrice(request.decisionId, {
        agreedPrice: payload.agreedPrice,
        floorPrice: payload.floorPrice,
        termLengthDays,
        conditionNote: product.conditionNote,
        moderatorNote: payload.note || undefined,
      }, options);
      rememberProposal({
        productId: product.id || sku,
        decisionId: request.decisionId,
        receiptId: result?.newReceiptId || result?.receiptId || null,
        proposedPrice: payload.agreedPrice,
      }, options);
      return result;
    }, {
      onSuccess: (result) => {
        setConfirmPayload(null);
        setReceiptId(result?.newReceiptId || result?.receiptId || null);
        setSubmitted(true);
        setFeedback('Đã gửi đề xuất. Đang chờ Member xác nhận biên nhận mới qua app.');
      },
      onError: (err) => {
        setConfirmPayload(null);
        setActionError(formatReConsignError(err));
      },
      onUncertain: () => {
        setConfirmPayload(null);
        setFeedback('Chưa xác định được kết quả gửi đề xuất. Vui lòng tải lại trước khi thử lại.');
      },
    });
  };

  const executeCounterResponse = async (payload) => {
    await resource.mutate(async (options) => {
      const result = await endTermService.respondToCounterOffer(decisionId, {
        action: payload.counterAction,
        ...(payload.counterAction === 'REPROPOSE'
          ? { agreedPrice: payload.agreedPrice, floorPrice: payload.floorPrice }
          : {}),
        note: payload.note || undefined,
      }, options);
      const nextReceipt = result?.newReceiptId || result?.receiptId || receiptId || null;
      if (nextReceipt) {
        rememberProposal({
          productId: product.id || sku,
          decisionId,
          receiptId: nextReceipt,
          proposedPrice: payload.agreedPrice ?? memberCounterPrice ?? Number(proposedPrice || 0),
        }, options);
      }
      return result;
    }, {
      onSuccess: (result) => {
        setConfirmPayload(null);
        const nextReceipt = result?.newReceiptId || result?.receiptId || null;
        if (nextReceipt) setReceiptId(nextReceipt);
        setSubmitted(true);
        setFeedback(
          payload.counterAction === 'ACCEPT'
            ? 'Đã chấp nhận mức giá Member đề xuất và gửi biên nhận mới chờ Member xác nhận.'
            : payload.counterAction === 'REPROPOSE'
              ? 'Đã gửi mức giá đề xuất mới để Member xác nhận qua app.'
              : isMemberOutOfCounterRounds
                ? 'Đã giữ nguyên giá cũ và gửi lại cho Member xác nhận lần cuối.'
                : 'Đã giữ nguyên giá đã đề xuất và gửi lại cho Member xác nhận.',
        );
      },
      onError: (err) => {
        setConfirmPayload(null);
        setActionError(formatReConsignError(err));
        if (err?.code === 'RE_CONSIGN_NOT_COUNTERED') {
          resource.refresh();
        }
      },
    });
  };

const send = (event) => {
  event.preventDefault();
  if (!eligible || resource.busy) return;
  setActionError('');
  if (!validMoney(proposedPrice)) {
    setFeedback('Giá tối thiểu phải từ 1.000đ');
    return;
  }
  const price = Number(proposedPrice);
  const floorPrice = Math.round(price * (floorPricePercent / 100));
  setConfirmPayload({
    mode: 'PROPOSE',
    title: 'Xác nhận gửi đề xuất giá mới',
    actionLabel: 'Gửi đề xuất giá mới cho Member',
    agreedPrice: price,
    floorPrice,
    note: moderatorNote.trim(),
    confirmDays: reConsignConfirmDays,
    estimatedDeadlineIso: new Date(Date.now() + reConsignConfirmDays * 24 * 3600 * 1000).toISOString(),
    confirmButtonLabel: 'Xác nhận gửi đề xuất',
  });
};

  const sendCounterResponse = (event) => {
    event.preventDefault();
    if (!isCounterOffered || isCounterLockedByOther || !decisionId || !counterAction || resource.busy) return;
    setActionError('');

    let agreedPrice;
    let floorPrice;
    if (counterAction === 'REPROPOSE') {
      if (!validMoney(reproposePrice)) {
        setActionError('Giá đề xuất mới tối thiểu phải từ 1.000đ.');
        return;
      }
      agreedPrice = Number(reproposePrice);
      floorPrice = Math.round(agreedPrice * (floorPricePercent / 100));
    } else if (counterAction === 'ACCEPT') {
      agreedPrice = memberCounterPrice != null ? Number(memberCounterPrice) : null;
      floorPrice = agreedPrice != null ? Math.round(agreedPrice * (floorPricePercent / 100)) : null;
    } else {
      agreedPrice = keepAgreedPrice != null ? Number(keepAgreedPrice) : null;
      floorPrice = keepFloorPrice != null ? Number(keepFloorPrice) : null;
    }

    const trimmedCounterNote = counterNote.trim();
    if (counterAction === 'KEEP' && !trimmedCounterNote) {
      setActionError('Vui lòng nhập lý do gửi Member khi chọn giữ nguyên giá.');
      return;
    }

    const actionOption = COUNTER_ACTIONS.find((opt) => opt.key === counterAction);
    setConfirmPayload({
      mode: 'COUNTER_RESPONSE',
      counterAction,
      title: 'Xác nhận gửi phản hồi trả giá',
      actionLabel: actionOption?.label || counterAction,
      agreedPrice,
      floorPrice,
      note: trimmedCounterNote,
      confirmDays: reConsignConfirmDays,
      estimatedDeadlineIso: new Date(Date.now() + reConsignConfirmDays * 24 * 3600 * 1000).toISOString(),
      confirmButtonLabel: 'Xác nhận gửi phản hồi',
    });
  };

  const handleConfirmSubmit = () => {
    if (!confirmPayload || resource.busy) return;
    if (confirmPayload.mode === 'PROPOSE') {
      executePropose(confirmPayload);
    } else {
      executeCounterResponse(confirmPayload);
    }
  };

  return (
    <Page title="Ký gửi lại — chốt giá mới" subtitle={`Mã hàng hóa: ${sku}`} actions={
      <div className="flex gap-2 items-center">
        <Link
          className={getButtonClasses({ variant: 'outline', className: 'gap-1.5 whitespace-nowrap' })}
          to={`/moderator/inventory/${encodeURIComponent(sku)}`}
        >
          <span aria-hidden="true">←</span>
          <span>Chi tiết sản phẩm</span>
        </Link>
        <Button variant="outline" onClick={resource.refresh} className="gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">refresh</span>
          <span>Tải lại</span>
        </Button>
      </div>
    }>
      <ResourceState resource={{ ...resource, error: actionError ? null : resource.error }} />
      {feedback && <p role="status" className="rounded-xl border border-[#ABEFC6] bg-[#ECFDF3] p-4 text-sm text-[#067647] font-medium">{feedback}</p>}
      {actionError && <p role="alert" className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-4 text-sm text-[#B42318] font-semibold">{actionError}</p>}

      {product && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-5">
              <Card title="Món đang ở điểm ký gửi">
                <div className="flex items-start gap-4">
                  {productPhotoUrls.length > 0 && (
                    <div className="shrink-0 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxIndex(0)}
                        className="block w-24 h-24 rounded-xl overflow-hidden border border-neutral bg-[#F0F2EE] cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-primary/40"
                        title="Xem ảnh phóng to"
                      >
                        <img
                          src={productPhotoUrls[0]}
                          alt={product.name || sku}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      {productPhotoUrls.length > 1 && (
                        <div className="flex gap-1">
                          {productPhotoUrls.slice(1, 4).map((url, idx) => (
                            <button
                              key={url}
                              type="button"
                              onClick={() => setLightboxIndex(idx + 1)}
                              className="w-7 h-7 rounded-md overflow-hidden border border-neutral bg-[#F0F2EE] cursor-zoom-in"
                              title={`Xem ảnh ${idx + 2}`}
                            >
                              <img src={url} alt={`${product.name || sku} ${idx + 2}`} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <h2 className="text-lg font-bold">{product.name}</h2>
                        <p className="text-sm">{product.brandName || product.brand || '—'} · Size {product.size || '—'}</p>
                        <p className="font-mono text-primary">{product.id || sku}</p>
                      </div>
                      {statusMeta && (
                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${statusMeta.badgeClass}`}>
                          {statusMeta.label}
                        </span>
                      )}
                    </div>
                    {product.status === 'WAREHOUSE' && (decisionId || statusMeta || product.decisionId) ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border whitespace-nowrap bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]">
                        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#F79009]" />
                        <span>Hết kỳ – chờ ký gửi lại</span>
                      </span>
                    ) : (
                      <Status>{product.status}</Status>
                    )}
                    <p className="text-sm">
                      Tình trạng: <span className="font-medium text-text">{conditionDisplay || '—'}</span>
                    </p>
                    <p className="text-sm">Người ký gửi: {product.memberFullName || product.member?.fullName || product.memberName || '—'} · {product.memberCode || product.member?.memberCode || '—'}</p>
                  </div>
                </div>
              </Card>

              <Card title="Tham khảo khi định giá lại">
                <div className="flex justify-between">
                  <span>{isCounterOffered ? 'Giá ReHome đã đề xuất' : 'Giá thỏa thuận biên nhận'}</span>
                  <strong>{money(request?.previousAgreedPrice ?? product.originalPrice ?? product.agreedPrice)}</strong>
                </div>
                <div className="flex justify-between"><span>Giá đang ghi nhận</span><strong>{money(product.currentPrice)}</strong></div>
                <div className="flex justify-between"><span>Giá sàn</span><strong>{money(product.floorPrice)}</strong></div>
                <p className="text-sm">
                  {isFinalTermEnded
                    ? `Đã hết kỳ ${product.currentTerm}`
                    : `Kỳ ${product.currentTerm ?? '—'} · ngày ${product.daysIntoTerm ?? '—'}`}
                </p>
                {proposalDeadline && (
                  <p className="text-xs text-textSecondary">
                    Hạn Member xác nhận: <strong className="text-text">{formatDeadlineWithCountdown(proposalDeadline)}</strong>
                  </p>
                )}
              </Card>

              <p className="rounded-xl border border-dashed border-neutral p-4 text-sm text-textSecondary">
                Hàng vẫn được lưu tại điểm ký gửi. Khi Member xác nhận biên nhận mới, kỳ ký gửi bắt đầu lại từ kỳ 1 với giá bán mới.
              </p>
            </div>

            {confirmed ? (
              <Card title="MEMBER ĐÃ XÁC NHẬN · ĐÃ CHỐT">
                <p className="text-sm">Giá bán đã chốt</p>
                <strong className="text-3xl text-primary">{money(product.currentPrice)}</strong>
                <p>Sản phẩm đang bán · Kỳ {product.currentTerm} · ngày {product.daysIntoTerm ?? '—'}.</p>
                {receiptId && <Button onClick={() => setShowReceipt(true)}>Xem biên nhận ký gửi lại</Button>}
              </Card>
            ) : isDeclinedOrExpired ? (
              <Card title={reConsignStatus === RECONSIGN_STATUS.EXPIRED ? 'QUÁ HẠN XÁC NHẬN · CHUYỂN NHẬN LẠI HÀNG' : 'MEMBER KHÔNG ĐỒNG Ý · CHUYỂN NHẬN LẠI HÀNG'}>
                <div className="space-y-3 text-sm">
                  <div className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] p-4 text-[#B54708] space-y-1">
                    <p className="font-bold">
                      {reConsignStatus === RECONSIGN_STATUS.EXPIRED
                        ? 'Đã quá hạn Member xác nhận biên nhận ký gửi lại.'
                        : 'Member đã từ chối đề xuất giá ký gửi lại.'}
                    </p>
                    <p className="text-xs">
                      Hệ thống đã chuyển món hàng sang nhận lại miễn phí tại quầy (TAKE_BACK).
                    </p>
                  </div>
                  {declineReason && (
                    <p className="text-xs text-textSecondary">
                      Lý do của Member: <strong className="text-text">{declineReason}</strong>
                    </p>
                  )}
                  {declinedAt && (
                    <p className="text-xs text-textSecondary">Thời điểm: {date(declinedAt)}</p>
                  )}
                  {pickupDeadline && (
                    <p className="text-xs text-textSecondary">
                      Hạn đến nhận lại: <strong className="text-text">{formatDeadlineWithCountdown(pickupDeadline)}</strong>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link to="/moderator/counter">
                      <Button variant="primary" size="sm">Mở Quầy tiếp nhận →</Button>
                    </Link>
                    {receiptId && (
                      <Button variant="outline" size="sm" onClick={() => setShowReceipt(true)}>
                        Xem biên nhận ký gửi lại
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ) : isCounterOffered ? (
              <Card title="MEMBER ĐỀ XUẤT GIÁ KHÁC · CẦN PHẢN HỒI">
                <div className="space-y-4">
                  {counterOverdue && (
                    <div role="note" className="rounded-xl border-2 border-[#B42318] bg-[#FEF3F2] p-3 text-xs font-bold text-[#B42318]">
                      Cảnh báo: Đã quá hạn phản hồi đề xuất giá của Member!
                      {moderatorResponseDeadline && ` (Hạn phản hồi: ${date(moderatorResponseDeadline)})`}
                    </div>
                  )}

                  {(counterClaimedBy || counterQueueItemId) && (
                    <div
                      role={isCounterLockedByOther ? 'note' : 'status'}
                      data-testid="reconsign-claim-banner"
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${isCounterLockedByOther
                        ? 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]'
                        : isCounterOwnedByMe
                          ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]'
                          : 'border-neutral bg-background text-textSecondary'
                        }`}
                    >
                      <span className="font-medium">
                        {isCounterLockedByOther
                          ? `Moderator khác đang phụ trách cuộc thương lượng này${counterClaimedByName ? ` (${counterClaimedByName})` : ''}. Bạn chỉ có thể xem.`
                          : isCounterOwnedByMe
                            ? 'Bạn đang phụ trách cuộc thương lượng này. Nếu bận có thể nhả việc (hệ thống tự nhả sau 48 giờ).'
                            : 'Chưa có ai nhận phụ trách cuộc thương lượng này.'}
                      </span>
                      <div className="flex items-center gap-2">
                        {!counterClaimedBy && counterQueueItemId && (
                          <Button type="button" size="sm" loading={resource.busy} onClick={handleClaimCounter}>
                            Nhận việc
                          </Button>
                        )}
                        {isCounterOwnedByMe && counterQueueItemId && (
                          <Button type="button" size="sm" variant="outline" loading={resource.busy} onClick={() => setConfirmReleaseOpen(true)}>
                            Nhả việc
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-neutral bg-background p-4 space-y-2 text-sm">
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-textSecondary">Giá Member đề xuất:</span>
                      <strong className="text-xl font-extrabold text-[#B42318]">
                        {memberCounterPrice != null ? money(memberCounterPrice) : '—'}
                      </strong>
                    </div>
                    {memberCounterNote && (
                      <p className="text-xs text-textSecondary">
                        Ghi chú của Member: <span className="text-text font-medium">"{memberCounterNote}"</span>
                      </p>
                    )}
                    {counteredAt && (
                      <p className="text-xs text-textSecondary">
                        Gửi lúc: <span className="text-text">{date(counteredAt)}</span>
                      </p>
                    )}
                    {moderatorResponseDeadline && (
                      <p className="text-xs text-textSecondary">
                        Hạn phản hồi: <strong className={counterOverdue ? 'text-[#B42318]' : 'text-text'}>{formatDeadlineWithCountdown(moderatorResponseDeadline)}</strong>
                      </p>
                    )}
                    {counterRoundsUsed != null && (
                      <p className="text-xs text-textSecondary">
                        Lượt thương lượng: <strong className="text-text">{counterRoundsUsed} / {maxCounterRounds}</strong>
                      </p>
                    )}
                  </div>

                  <form onSubmit={sendCounterResponse} className="space-y-4">
                    <div className="space-y-2">
                      <span className="block text-xs font-bold uppercase tracking-wider text-textSecondary">
                        Chọn phương án phản hồi
                      </span>
                      {COUNTER_ACTIONS.map((opt) => {
                        const hintText =
                          opt.key === 'KEEP'
                            ? isMemberOutOfCounterRounds
                              ? 'Giữ nguyên mức giá ReHome đã đề xuất trước đó để Member quyết định lần cuối.'
                              : 'Giữ nguyên mức giá ReHome đã đề xuất trước đó để Member quyết định.'
                            : opt.hint;
                        return (
                          <label
                            key={opt.key}
                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${counterAction === opt.key
                              ? 'border-[#006B2C] bg-[#F6F9F4]'
                              : 'border-neutral bg-white hover:bg-background'
                              }`}
                          >
                            <input
                              type="radio"
                              name="counter-action"
                              value={opt.key}
                              checked={counterAction === opt.key}
                              disabled={resource.busy || isCounterLockedByOther}
                              onChange={() => {
                                setCounterAction(opt.key);
                                setActionError('');
                              }}
                              className="mt-0.5 text-[#006B2C]"
                            />
                            <div>
                              <span className="block text-sm font-bold text-text">{opt.label}</span>
                              <span className="block text-xs text-textSecondary">{hintText}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {counterAction === 'REPROPOSE' && (
                      <div className="space-y-3 rounded-xl border border-neutral bg-background p-3.5">
                        <div>
                          <label htmlFor="reconsign-repropose-price" className="block font-semibold text-sm mb-1.5">
                            Giá đề xuất mới
                          </label>
                          <input
                            id="reconsign-repropose-price"
                            type="text"
                            inputMode="numeric"
                            value={formatVndDigits(reproposePrice)}
                            disabled={resource.busy || isCounterLockedByOther}
                            onChange={(e) => {
                              setReproposePrice(parseVndDigits(e.target.value));
                            }}
                            placeholder="Nhập giá bán mới..."
                            className="w-full text-xl font-mono p-2.5 rounded-xl border border-neutral bg-white"
                          />
                          {reproposePriceError && (
                            <p role="alert" className="mt-1 text-xs font-medium text-[#C62828]">{reproposePriceError}</p>
                          )}
                          {validMoney(reproposePrice) && estimateMemberPayout(reproposePrice) != null && (
                            <p className="mt-1 text-xs text-textSecondary">
                              Member nhận khoảng <strong className="text-text">{money(estimateMemberPayout(reproposePrice))}</strong> nếu bán ở kỳ 1
                            </p>
                          )}
                        </div>
                        <div className="rounded-xl border border-neutral bg-white px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <span className="text-textSecondary">Giá sàn tự tính · {floorPricePercent}% giá mới:</span>
                          <strong data-testid="reconsign-repropose-auto-floor" className="text-sm font-bold font-mono text-text">
                            {validMoney(reproposePrice) ? money(computedReproposeFloor) : '—'}
                          </strong>
                        </div>
                      </div>
                    )}

                    <div>
                      <label htmlFor="reconsign-counter-note" className="block font-semibold mb-1.5">
                        Ghi chú phản hồi gửi Member
                        {counterAction === 'KEEP' && <span aria-hidden="true" className="text-[#C62828] ml-1">*</span>}
                      </label>
                      <textarea
                        id="reconsign-counter-note"
                        rows={3}
                        value={counterNote}
                        disabled={resource.busy || isCounterLockedByOther}
                        onChange={(e) => setCounterNote(e.target.value)}
                        placeholder={
                          counterAction === 'KEEP'
                            ? 'Bắt buộc nhập lý do giữ nguyên giá để gửi Member...'
                            : 'Giải thích lý do chấp nhận / đề xuất giá khác / giữ nguyên giá...'
                        }
                        className="w-full p-3 rounded-xl border border-neutral"
                      />
                      {isKeepNoteMissing && (
                        <p className="mt-1 text-xs font-medium text-[#C62828]">
                          Bắt buộc nhập lý do gửi Member khi giữ nguyên giá.
                        </p>
                      )}
                    </div>

                    {!counterAction && !isCounterLockedByOther && (
                      <p className="text-xs text-textSecondary">
                        Vui lòng chọn một phương án phản hồi trước khi gửi.
                      </p>
                    )}

                    <Button
                      type="submit"
                      loading={resource.busy}
                      disabled={resource.busy || isCounterLockedByOther || !counterAction || !isReproposePriceValid || isKeepNoteMissing}
                    >
                      Gửi phản hồi cho Member
                    </Button>
                  </form>

                  {receiptId && (
                    <Button variant="outline" onClick={() => setShowReceipt(true)}>
                      Xem biên nhận ký gửi lại
                    </Button>
                  )}
                </div>
              </Card>
            ) : (
              <Card title={waiting ? 'ĐÃ GỬI ĐỀ XUẤT · CHỜ MEMBER XÁC NHẬN QUA APP' : 'Đề xuất giá mới'}>
                {!eligible && !waiting && (
                  <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
                    Chưa có yêu cầu đủ điều kiện đề xuất giá. Nếu đã gửi đề xuất, vui lòng chờ Member xác nhận qua app và tải lại.
                  </p>
                )}
                <form onSubmit={send} className="space-y-4">
                  <div>
                    <label htmlFor="reconsign-proposed-price" className="block font-semibold mb-2">
                      Giá bán đề xuất ký gửi lại
                    </label>
                    <input
                      id="reconsign-proposed-price"
                      type="text"
                      inputMode="numeric"
                      value={formatVndDigits(proposedPrice)}
                      disabled={!eligible || resource.busy}
                      onChange={(event) => {
                        dirty.current = true;
                        setProposedPrice(parseVndDigits(event.target.value));
                      }}
                      className="w-full text-2xl font-mono p-3 rounded-xl border border-neutral disabled:bg-background"
                    />
                    {priceError && (
                      <p role="alert" className="mt-1.5 text-xs font-medium text-[#C62828]">
                        {priceError}
                      </p>
                    )}
                    {isPriceValid && estimateMemberPayout(proposedPrice) != null && (
                      <p data-testid="reconsign-member-payout" className="mt-1.5 text-xs text-textSecondary">
                        Member nhận khoảng <strong className="text-text">{money(estimateMemberPayout(proposedPrice))}</strong> nếu bán ở kỳ 1
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl border border-neutral bg-[#F8FAF8] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="text-textSecondary">Giá sàn tự tính · {floorPricePercent}% giá đề xuất:</span>
                    <strong data-testid="reconsign-auto-floor" className="text-sm font-bold font-mono text-text">
                      {isPriceValid ? money(computedDefaultFloor) : '—'}
                    </strong>
                  </div>
                  <div>
                    <label htmlFor="reconsign-moderator-note" className="block font-semibold mb-2">
                      Ghi chú của Moderator gửi Member
                    </label>
                    <textarea
                      id="reconsign-moderator-note"
                      rows={3}
                      value={moderatorNote}
                      disabled={!eligible || resource.busy}
                      onChange={(event) => setModeratorNote(event.target.value)}
                      className="w-full p-3 rounded-xl border border-neutral disabled:bg-background"
                    />
                  </div>
                  {waiting ? (
                    <p className="text-sm text-textSecondary">
                      Đang chờ Member phản hồi qua app. Web tự kiểm tra trạng thái mỗi 30 giây.
                    </p>
                  ) : (
                    <Button type="submit" loading={resource.busy} disabled={!eligible || resource.busy || !isPriceValid}>
                      Gửi đề xuất giá mới cho Member
                    </Button>
                  )}
                </form>
                {receiptId && <Button variant="outline" onClick={() => setShowReceipt(true)}>Xem biên nhận ký gửi lại</Button>}
              </Card>
            )}
          </div>

          {negotiationHistory.length > 0 && (
            <Card title="Lịch sử thương lượng giá">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral bg-background text-textSecondary font-semibold whitespace-nowrap">
                      <th className="py-2.5 px-3">Thời gian</th>
                      <th className="py-2.5 px-3">Bên thực hiện</th>
                      <th className="py-2.5 px-3">Hành động</th>
                      <th className="py-2.5 px-3 text-right">Mức giá</th>
                      <th className="py-2.5 px-3">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral">
                    {negotiationHistory.map((entry, idx) => (
                      <tr key={entry.id || `${entry.action}-${entry.createdAt || idx}`}>
                        <td className="py-2.5 px-3 whitespace-nowrap text-textSecondary">
                          {entry.createdAt ? date(entry.createdAt) : '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-text">
                          {RECONSIGN_ACTOR_LABELS[entry.actor] || entry.actor || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-text">
                          {RECONSIGN_HISTORY_ACTION_LABELS[entry.action] || entry.action || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right font-mono font-bold text-[#006B2C]">
                          {entry.price != null ? money(entry.price) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-textSecondary">
                          {entry.note || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {confirmPayload && (
        <Modal
          isOpen={Boolean(confirmPayload)}
          onClose={() => { if (!resource.busy) setConfirmPayload(null); }}
          title={confirmPayload.title}
          size="md"
        >
          <div className="space-y-4 text-sm">
            <p className="text-xs text-textSecondary">
              Vui lòng kiểm tra kỹ mức giá trước khi gửi tới Member qua ứng dụng:
            </p>
            <div className="rounded-xl border border-neutral bg-[#FAFBF9] p-4 space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-textSecondary">Phương án</span>
                <strong className="text-text text-right">{confirmPayload.actionLabel}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-textSecondary">Giá bán</span>
                <strong className="text-base font-mono text-primary">
                  {confirmPayload.agreedPrice != null ? money(confirmPayload.agreedPrice) : '—'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-textSecondary">Giá sàn</span>
                <strong className="font-mono text-text">
                  {confirmPayload.floorPrice != null ? money(confirmPayload.floorPrice) : '—'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-textSecondary">Hạn Member trả lời</span>
                <strong className="text-text text-right">
                  {confirmPayload.confirmDays} ngày (dự kiến {date(confirmPayload.estimatedDeadlineIso)})
                </strong>
              </div>
              {confirmPayload.agreedPrice != null && estimateMemberPayout(confirmPayload.agreedPrice) != null && (
                <div className="flex justify-between gap-2 pt-1 border-t border-neutral">
                  <span className="text-textSecondary">Dự kiến Member nhận (kỳ 1)</span>
                  <strong className="text-text">
                    Member nhận khoảng {money(estimateMemberPayout(confirmPayload.agreedPrice))} nếu bán ở kỳ 1
                  </strong>
                </div>
              )}
              {confirmPayload.note && (
                <div className="pt-1 border-t border-neutral">
                  <span className="block text-xs text-textSecondary">Ghi chú gửi Member</span>
                  <p className="text-xs text-text mt-0.5 whitespace-pre-wrap">{confirmPayload.note}</p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={resource.busy}
                onClick={() => setConfirmPayload(null)}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={resource.busy}
                onClick={handleConfirmSubmit}
              >
                {confirmPayload.confirmButtonLabel}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {showReceipt && receiptId && (
        <Modal isOpen onClose={() => setShowReceipt(false)} title="Biên nhận ký gửi lại" size="lg">
          <ReceiptPanel receiptId={receiptId} />
        </Modal>
      )}

      {lightboxIndex !== null && lightboxImages.length > 0 && (
        <ImageLightbox
          isOpen={lightboxIndex !== null}
          onClose={() => setLightboxIndex(null)}
          images={lightboxImages}
          initialIndex={lightboxIndex}
          title={product?.name || sku}
        />
      )}

      <ConfirmDialog
        isOpen={confirmReleaseOpen}
        onClose={() => {
          if (!resource.busy) setConfirmReleaseOpen(false);
        }}
        onConfirm={async () => {
          if (resource.busy) return;
          try {
            await handleReleaseCounter();
          } finally {
            setConfirmReleaseOpen(false);
          }
        }}
        variant="danger"
        title="Xác nhận nhả việc thương lượng?"
        description="Yêu cầu ký gửi lại sẽ được trả về hàng chờ chung và mọi dữ liệu chưa gửi sẽ bị mất."
        confirmLabel="Nhả việc"
        loading={resource.busy}
      />
    </Page>
  );
}
