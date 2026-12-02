import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../../../components/common/Button.jsx';
import { catalogService, consignmentService, inventoryService } from '../services/warehouseApi.js';
import { STATIC_STALE_TIME_MS, usePhase2, useResource } from '../hooks/warehouseHooks.jsx';
import {
  SUPPORTED_TRYON_SLOTS,
  TRYON_SLOT_CONFIG,
  canStockIn,
  extractReceiptId,
  formatTryOnSlot,
  groupCategoriesBySlot,
  inferTryOnSlotFromName,
  normalizeTryOnSlot,
} from '../models/warehouseModel.js';
import { Card, Field, ResourceState, money } from './WarehouseUi.jsx';
import PhotoUpload from './PhotoUpload.jsx';
import BrandQuickAddModal from './BrandQuickAddModal.jsx';
import { useToast } from '../../../context/ToastContext.jsx';

const SLOT_BUTTONS = [
  { key: 'TOP', label: 'Áo' },
  { key: 'BOTTOM', label: 'Quần / Chân váy' },
  { key: 'DRESS', label: 'Đầm / Váy liền' },
];

const SLOT_DISPLAY_LABELS = {
  TOP: 'Áo',
  BOTTOM: 'Quần / Chân váy',
  DRESS: 'Đầm / Váy liền',
};

const AUTO_STUB_DESC_RE = /^size\s+.+?\s*[·\-–]\s*.+$/i;

function buildDefaultSellingDescription(memberDescription, conditionNote) {
  const rawMember = String(memberDescription || '').trim();
  const cleanMember = rawMember && !AUTO_STUB_DESC_RE.test(rawMember) ? rawMember : '';
  const cleanNote = String(conditionNote || '').trim();
  if (cleanMember && cleanNote) {
    if (cleanMember.toLowerCase().includes(cleanNote.toLowerCase())) return cleanMember;
    return `${cleanMember}\nTình trạng thực tế: ${cleanNote}`;
  }
  return cleanMember || cleanNote || '';
}

function extractFormPhotoUrls(...sources) {
  const seen = new Set();
  const urls = [];
  const push = (val) => {
    const url = typeof val === 'string' ? val.trim() : String(val?.url || val?.imageUrl || '').trim();
    if (url && /^https?:\/\//i.test(url) && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  };
  for (const src of sources) {
    if (!src) continue;
    for (const list of [src.photoUrls, src.photos]) {
      if (Array.isArray(list)) list.forEach(push);
    }
    push(src.thumbnailUrl);
    push(src.coverPhoto);
  }
  return urls;
}

export const COMMON_COLORS = [
  'Đen',
  'Trắng',
  'Xám',
  'Be',
  'Be / Kem',
  'Nâu',
  'Xanh dương',
  'Xanh lá',
  'Đỏ',
  'Hồng',
  'Vàng',
  'Cam',
  'Tím',
  'Nhiều màu',
];

const STOCK_IN_DRAFT_PREFIX = 'rehome:stockin-draft';

export function buildStockInDraftKey(scope, receiptId) {
  if (!receiptId) return null;
  const userId = scope?.userId || 'anon';
  const warehouseId = scope?.warehouseId || 'default';
  return `${STOCK_IN_DRAFT_PREFIX}:${userId}:${warehouseId}:${receiptId}`;
}

function readStockInDraft(key) {
  if (!key || typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const photos = Array.isArray(parsed.photos)
      ? parsed.photos.filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url.trim()))
      : [];
    const slotFilter =
      parsed.slotFilter === 'ALL' || SUPPORTED_TRYON_SLOTS.includes(parsed.slotFilter)
        ? parsed.slotFilter
        : 'ALL';
    const rawColorSelect = typeof parsed.colorSelect === 'string' ? parsed.colorSelect : '';
    const colorSelect =
      rawColorSelect === '' || rawColorSelect === 'Khác' || COMMON_COLORS.includes(rawColorSelect)
        ? rawColorSelect
        : '';
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      size: typeof parsed.size === 'string' ? parsed.size : '',
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId : '',
      slotFilter,
      brandId: typeof parsed.brandId === 'string' ? parsed.brandId : '',
      colorSelect,
      customColor: typeof parsed.customColor === 'string' ? parsed.customColor : '',
      description: typeof parsed.description === 'string' ? parsed.description : '',
      photos,
    };
  } catch {
    return null;
  }
}

function writeStockInDraft(key, draft) {
  if (!key || typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function clearStockInDraft(key) {
  if (!key || typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function firstNonEmpty(...values) {
  for (const val of values) {
    if (typeof val === 'string' && val.trim() !== '') return val;
  }
  return '';
}

function splitColor(rawColor) {
  const trimmed = String(rawColor || '').trim();
  if (!trimmed) return { colorSelect: '', customColor: '' };
  if (COMMON_COLORS.includes(trimmed)) return { colorSelect: trimmed, customColor: '' };
  return { colorSelect: 'Khác', customColor: trimmed };
}

export default function StockInForm({ receipt, form, onSuccess }) {
  const brandSelectId = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const phase2 = usePhase2();
  const receiptId = extractReceiptId(receipt);
  const formId = form?.formId || form?.id || receipt?.formId;
  const draftKey = useMemo(
    () => buildStockInDraftKey(phase2?.scope, receiptId),
    [phase2?.scope?.userId, phase2?.scope?.warehouseId, receiptId],
  );
  const catalog = useResource(options => catalogService.list(options), [], {
    cacheKey: 'catalog:list',
    staleTime: STATIC_STALE_TIME_MS,
  });
  const verification = useResource(async options => {
    const [currentReceipt, currentForm] = await Promise.all([
      consignmentService.receipt(receiptId, options),
      formId ? consignmentService.read(formId, options) : Promise.resolve(null),
    ]);
    if (!currentReceipt) throw new Error('Không kiểm tra được trạng thái biên nhận.');
    const productSku =
      currentReceipt.productSku ||
      currentReceipt.sku ||
      currentForm?.productSku ||
      receipt?.productSku ||
      receipt?.sku ||
      null;
    const productId =
      currentReceipt.productId ||
      currentForm?.productId ||
      receipt?.productId ||
      form?.productId ||
      null;
    const alreadyStockedIn = Boolean(
      productSku ||
      productId ||
      currentReceipt.stockedIn ||
      currentForm?.stockedIn ||
      receipt?.stockedIn ||
      form?.stockedIn
    );
    return { productSku, productId, alreadyStockedIn, currentReceipt, currentForm };
  }, [receiptId, formId]);
  const operation = useResource(async () => null, [], {
    enabled: false,
    invalidatePrefixes: ['consignments:', 'queue:', 'inventory:', 'print-queue:', 'history:'],
  });

  const serverForm = verification.data?.currentForm || null;
  const serverReceipt = verification.data?.currentReceipt || null;
  const resolvedName = firstNonEmpty(
    receipt?.productName,
    serverReceipt?.productName,
    form?.productName,
    form?.name,
    serverForm?.productName,
    serverForm?.name,
  );
  const resolvedSize = firstNonEmpty(receipt?.size, serverReceipt?.size, form?.size, serverForm?.size);
  const resolvedCategoryId = firstNonEmpty(
    receipt?.categoryId,
    serverReceipt?.categoryId,
    form?.categoryId,
    serverForm?.categoryId,
  );
  const resolvedBrandId = firstNonEmpty(
    receipt?.brandId,
    serverReceipt?.brandId,
    form?.brandId,
    serverForm?.brandId,
  );
  const resolvedColorParts = splitColor(
    firstNonEmpty(receipt?.color, serverReceipt?.color, form?.color, serverForm?.color),
  );
  const resolvedConditionNote = firstNonEmpty(receipt?.conditionNote, serverReceipt?.conditionNote);
  const resolvedMemberDescription = firstNonEmpty(form?.description, serverForm?.description);
  const resolvedDescription = buildDefaultSellingDescription(
    resolvedMemberDescription,
    resolvedConditionNote,
  );
  const memberPhotoUrls = useMemo(
    () => extractFormPhotoUrls(serverForm, form),
    [serverForm, form],
  );

  const serverDefaultsRef = useRef({
    name: resolvedName,
    size: resolvedSize,
    categoryId: resolvedCategoryId,
    slotFilter: 'ALL',
    brandId: resolvedBrandId,
    colorSelect: resolvedColorParts.colorSelect,
    customColor: resolvedColorParts.customColor,
    description: resolvedDescription,
  });

  const restoredDraftRef = useRef(undefined);
  if (restoredDraftRef.current === undefined) {
    restoredDraftRef.current = readStockInDraft(draftKey);
  }
  const initialDraft = restoredDraftRef.current;
  const hasRestoredDraftRef = useRef(Boolean(initialDraft));
  const hasUserEditedRef = useRef(Boolean(initialDraft));
  const touchedRef = useRef({
    name: false,
    size: false,
    categoryId: false,
    slotFilter: false,
    brandId: false,
    color: false,
    description: false,
  });

  const [name, setName] = useState(() => (initialDraft ? initialDraft.name : resolvedName));
  const [size, setSize] = useState(() => (initialDraft ? initialDraft.size : resolvedSize));
  const [categoryId, setCategory] = useState(() => (initialDraft ? initialDraft.categoryId : resolvedCategoryId));
  const [slotFilter, setSlotFilter] = useState(() => (initialDraft ? initialDraft.slotFilter : 'ALL'));
  const [brandId, setBrand] = useState(() => (initialDraft ? initialDraft.brandId : resolvedBrandId));
  const [colorSelect, setColorSelect] = useState(() =>
    initialDraft ? initialDraft.colorSelect : resolvedColorParts.colorSelect
  );
  const [customColor, setCustomColor] = useState(() =>
    initialDraft ? initialDraft.customColor : resolvedColorParts.customColor
  );
  const effectiveColor = colorSelect === 'Khác' ? customColor : colorSelect;
  const [description, setDescription] = useState(() =>
    initialDraft ? initialDraft.description : resolvedDescription
  );
  const [quickAdd, setQuickAdd] = useState(false);
  const [addedBrand, setAddedBrand] = useState(null);
  const [initialDraftPhotos, setInitialDraftPhotos] = useState(() => initialDraft?.photos || []);
  const [photoResetKey, setPhotoResetKey] = useState(0);
  const [photos, setPhotos] = useState(() => initialDraft?.photos || []);
  const [photosPending, setPhotosPending] = useState(false);
  const [photoStatus, setPhotoStatus] = useState({ uploading: false, failed: false });
  const [uncertain, setUncertain] = useState(false);
  const [draftRestoredNotice, setDraftRestoredNotice] = useState(() => Boolean(initialDraft));
  const draftClearedOnSuccessRef = useRef(false);
  const hadPhotosRef = useRef((initialDraft?.photos || []).length > 0);
  const onPhotos = useCallback((urls, pending) => {
    if (urls.length > 0 || hadPhotosRef.current) {
      hasUserEditedRef.current = true;
      hadPhotosRef.current = urls.length > 0 || hadPhotosRef.current;
    }
    setPhotos(urls);
    setPhotosPending(pending);
  }, []);
  const onPhotoStatusChange = useCallback((status) => {
    setPhotoStatus((prev) =>
      prev.uploading === Boolean(status?.uploading) && prev.failed === Boolean(status?.failed)
        ? prev
        : { uploading: Boolean(status?.uploading), failed: Boolean(status?.failed) },
    );
  }, []);

  // Hydrate untouched empty fields consistently when full form detail arrives after mount
  // (e.g. navigated from ConsignmentListPage summary state without brandId/categoryId/description),
  // while never overwriting user edits or a restored draft.
  useEffect(() => {
    serverDefaultsRef.current = {
      name: resolvedName,
      size: resolvedSize,
      categoryId: resolvedCategoryId,
      slotFilter: 'ALL',
      brandId: resolvedBrandId,
      colorSelect: resolvedColorParts.colorSelect,
      customColor: resolvedColorParts.customColor,
      description: resolvedDescription,
    };
    if (hasRestoredDraftRef.current) return;
    if (!touchedRef.current.name && resolvedName) {
      setName((prev) => (prev ? prev : resolvedName));
    }
    if (!touchedRef.current.size && resolvedSize) {
      setSize((prev) => (prev ? prev : resolvedSize));
    }
    if (!touchedRef.current.categoryId && resolvedCategoryId) {
      setCategory((prev) => (prev ? prev : resolvedCategoryId));
    }
    if (!touchedRef.current.brandId && resolvedBrandId) {
      setBrand((prev) => (prev ? prev : resolvedBrandId));
    }
    if (!touchedRef.current.color && (resolvedColorParts.colorSelect || resolvedColorParts.customColor)) {
      setColorSelect((prev) => (prev ? prev : resolvedColorParts.colorSelect));
      setCustomColor((prev) => (prev ? prev : resolvedColorParts.customColor));
    }
    if (!touchedRef.current.description && resolvedDescription) {
      setDescription((prev) => (prev ? prev : resolvedDescription));
    }
  }, [
    resolvedName,
    resolvedSize,
    resolvedCategoryId,
    resolvedBrandId,
    resolvedColorParts.colorSelect,
    resolvedColorParts.customColor,
    resolvedDescription,
  ]);

  useEffect(() => {
    if (verification.data?.alreadyStockedIn) {
      clearStockInDraft(draftKey);
      setDraftRestoredNotice(false);
    }
  }, [verification.data?.alreadyStockedIn, draftKey]);

  useEffect(() => {
    if (!draftKey || !hasUserEditedRef.current || draftClearedOnSuccessRef.current || verification.data?.alreadyStockedIn) return;
    const defaults = serverDefaultsRef.current;
    const uploadedUrls = photos.filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url.trim()));
    const isModified =
      name !== defaults.name ||
      size !== defaults.size ||
      categoryId !== defaults.categoryId ||
      slotFilter !== defaults.slotFilter ||
      brandId !== defaults.brandId ||
      colorSelect !== defaults.colorSelect ||
      customColor !== defaults.customColor ||
      description !== defaults.description ||
      uploadedUrls.length > 0;
    if (!isModified) {
      clearStockInDraft(draftKey);
      return;
    }
    writeStockInDraft(draftKey, {
      name,
      size,
      categoryId,
      slotFilter,
      brandId,
      colorSelect,
      customColor,
      description,
      photos: uploadedUrls,
    });
  }, [
    draftKey,
    verification.data?.alreadyStockedIn,
    name,
    size,
    categoryId,
    slotFilter,
    brandId,
    colorSelect,
    customColor,
    description,
    photos,
  ]);

  const handleResetDraft = () => {
    const defaults = serverDefaultsRef.current;
    clearStockInDraft(draftKey);
    hasRestoredDraftRef.current = false;
    hasUserEditedRef.current = false;
    hadPhotosRef.current = false;
    touchedRef.current = {
      name: false,
      size: false,
      categoryId: false,
      slotFilter: false,
      brandId: false,
      color: false,
      description: false,
    };
    setName(defaults.name);
    setSize(defaults.size);
    setCategory(defaults.categoryId);
    setSlotFilter(defaults.slotFilter);
    setBrand(defaults.brandId);
    setColorSelect(defaults.colorSelect);
    setCustomColor(defaults.customColor);
    setDescription(defaults.description);
    setInitialDraftPhotos([]);
    setPhotos([]);
    setPhotosPending(false);
    setPhotoStatus({ uploading: false, failed: false });
    setPhotoResetKey((k) => k + 1);
    setDraftRestoredNotice(false);
  };

  const categories = (catalog.data?.categories || []).filter(
    (item) => !item.hidden || (Boolean(resolvedCategoryId) && item.id === resolvedCategoryId)
  );
  const hasSlotMetadata = categories.some((item) => Boolean(normalizeTryOnSlot(item)));
  const memberDeclaredCategory = categories.find((item) => item.id === resolvedCategoryId) || null;
  const memberDeclaredSlot = normalizeTryOnSlot(memberDeclaredCategory);

  useEffect(() => {
    if (hasRestoredDraftRef.current || touchedRef.current.slotFilter) return;
    if (memberDeclaredSlot) {
      serverDefaultsRef.current.slotFilter = memberDeclaredSlot;
      setSlotFilter((prev) => (prev === 'ALL' ? memberDeclaredSlot : prev));
    }
  }, [memberDeclaredSlot]);

  const visibleCategories =
    slotFilter !== 'ALL' && hasSlotMetadata
      ? categories.filter((item) => normalizeTryOnSlot(item) === slotFilter)
      : categories;
  const groupedCategories =
    slotFilter === 'ALL'
      ? groupCategoriesBySlot(visibleCategories)
      : [{ key: slotFilter, label: null, items: visibleCategories }];
  const selectedCategory = categories.find((item) => item.id === categoryId) || null;
  const effectiveSlot = normalizeTryOnSlot(selectedCategory);
  const effectiveSlotConfig = effectiveSlot ? formatTryOnSlot(effectiveSlot) : null;
  const effectiveSlotLabel = effectiveSlot ? (SLOT_DISPLAY_LABELS[effectiveSlot] || effectiveSlotConfig?.label) : '';
  const inferredNameSlot = inferTryOnSlotFromName(name);
  const hasSlotMismatch =
    Boolean(effectiveSlot) && Boolean(inferredNameSlot) && inferredNameSlot !== effectiveSlot;
  const hasMemberCategoryGroupMismatch = Boolean(
    memberDeclaredCategory &&
    memberDeclaredSlot &&
    ((effectiveSlot && effectiveSlot !== memberDeclaredSlot) ||
      (slotFilter !== 'ALL' && slotFilter !== memberDeclaredSlot) ||
      (selectedCategory && !effectiveSlot)),
  );
  const brands = [...(catalog.data?.brands || []), ...(addedBrand ? [addedBrand] : [])]
    .filter((item, i, all) => !item.hidden && all.findIndex(other => other.id === item.id) === i);
  const allMemberPhotosAdded =
    memberPhotoUrls.length > 0 && memberPhotoUrls.every((url) => photos.includes(url));

  const handleUseMemberPhotos = () => {
    if (!memberPhotoUrls.length) return;
    const nextUrls = [...new Set([...photos, ...memberPhotoUrls])];
    hasUserEditedRef.current = true;
    hadPhotosRef.current = nextUrls.length > 0;
    setInitialDraftPhotos(nextUrls);
    setPhotos(nextUrls);
    setPhotoStatus({ uploading: false, failed: false });
    setPhotoResetKey((k) => k + 1);
  };

  const isPhotoUploading = photoStatus.uploading;
  const hasPhotoFailed = photoStatus.failed;
  const hasValidName = Boolean(name.trim());
  const hasValidCategory = categories.some(item => item.id === categoryId);
  const hasValidBrand = brands.some(item => item.id === brandId);
  const hasValidPhotos = photos.length > 0 && !photosPending && !isPhotoUploading && !hasPhotoFailed;

  const missingFields = [];
  if (!hasValidName) missingFields.push('Tên sản phẩm');
  if (!hasValidCategory) missingFields.push('Danh mục');
  if (!hasValidBrand) missingFields.push('Thương hiệu');
  if (!isPhotoUploading && !hasPhotoFailed && photos.length === 0) {
    missingFields.push('Ảnh sản phẩm (tối thiểu 1 ảnh)');
  }

  const valid = canStockIn(receipt) && verification.data && !verification.data.alreadyStockedIn && !verification.error &&
    !verification.loading && !uncertain && !catalog.error && !catalog.loading &&
    hasValidName && hasValidCategory && hasValidBrand && hasValidPhotos;

  let disabledReason = null;
  if (!canStockIn(receipt)) {
    disabledReason = 'Biên nhận chưa được khách hàng xác nhận.';
  } else if (catalog.loading || verification.loading) {
    disabledReason = 'Đang tải danh mục và kiểm tra trạng thái biên nhận...';
  } else if (catalog.error) {
    disabledReason = 'Chưa tải được danh mục/thương hiệu. Vui lòng thử tải lại.';
  } else if (verification.error) {
    disabledReason = 'Chưa kiểm tra được trạng thái biên nhận. Vui lòng thử tải lại.';
  } else if (uncertain) {
    disabledReason = 'Cần kiểm tra kết quả theo biên nhận trước khi gửi lại.';
  } else if (hasPhotoFailed) {
    disabledReason = missingFields.length > 0
      ? `Có ảnh tải lỗi, thử lại hoặc xoá ảnh đó. Vui lòng bổ sung thêm: ${missingFields.join(', ')}.`
      : 'Có ảnh tải lỗi, thử lại hoặc xoá ảnh đó.';
  } else if (missingFields.length > 0) {
    disabledReason = `Chưa thể nhập điểm ký gửi — vui lòng bổ sung trường bắt buộc: ${missingFields.join(', ')}.`;
  }

  const errors = operation.error?.fields || {};
  const printUrl = sku => `/moderator/consignments/print-queue?sku=${encodeURIComponent(sku)}`;

  const handleSlotFilterChange = (nextSlot) => {
    touchedRef.current.slotFilter = true;
    hasUserEditedRef.current = true;
    setSlotFilter(nextSlot);
    if (nextSlot !== 'ALL' && hasSlotMetadata && selectedCategory && normalizeTryOnSlot(selectedCategory) !== nextSlot) {
      touchedRef.current.categoryId = true;
      setCategory('');
    }
  };

  const handleCategoryChange = (nextCategoryId) => {
    touchedRef.current.categoryId = true;
    hasUserEditedRef.current = true;
    setCategory(nextCategoryId);
    const chosen = categories.find((item) => item.id === nextCategoryId);
    const chosenSlot = normalizeTryOnSlot(chosen);
    if (slotFilter !== 'ALL' && chosenSlot && chosenSlot !== slotFilter) {
      setSlotFilter(chosenSlot);
    }
  };

  return (
    <Card title="Nhập thông tin sản phẩm và nhập kho">
      <ResourceState resource={catalog} />
      <ResourceState resource={verification} />
      <ResourceState resource={{
        ...operation, error: operation.error?.code === 'RECEIPT_NOT_CONFIRMED'
            ? { ...operation.error, message: 'Khách hàng chưa bấm xác nhận biên nhận trên ứng dụng. Vui lòng kiểm tra lại trước khi nhận hàng vào điểm ký gửi.' }
            : operation.error }} />
      {verification.data?.alreadyStockedIn ? (
        <div className="space-y-3">
          <p>Sản phẩm đã tồn tại · {verification.data.productSku || verification.data.productId || 'Đã nhập điểm ký gửi'}</p>
          {verification.data.productSku && (
            <Link className="text-primary underline" to={printUrl(verification.data.productSku)}>Đến hàng đợi in tem</Link>
          )}
        </div>
      ) : (
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          if (!valid || operation.busy) return;
          operation.mutate(options => inventoryService.create({
            receiptId, name: name.trim(), size: size.trim(),
            categoryId, brandId, color: effectiveColor.trim(), description: description.trim(), photoUrls: photos
          }, options), {
            onSuccess: result => {
              const sku = result?.sku || result?.id;
              if (!sku) {
                setUncertain(true);
                return;
              }
              draftClearedOnSuccessRef.current = true;
              clearStockInDraft(draftKey);
              setDraftRestoredNotice(false);
              toast.success(`Đã nhận sản phẩm ${sku} vào điểm ký gửi thành công! Chuyển tới hàng đợi in tem.`);
              onSuccess?.(result);
              navigate(printUrl(sku));
            },
            onUncertain: () => setUncertain(true),
          }).then(success => {
            if (!success) verification.refresh();
          });
        }}>
          <div className="rounded-xl border border-neutral bg-green-50 p-4 text-sm">
            Giá đã chốt với khách: <strong>{money(receipt.agreedPrice ?? receipt.snapshot?.agreedPrice)}</strong>
            <p className="mt-1 text-xs">Giá, giá sàn và điều khoản giữ theo biên nhận đã xác nhận. Mã hàng hóa tự sinh khi lưu.</p>
          </div>
          {draftRestoredNotice && (
            <div
              data-testid="stockin-draft-restored"
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#B7E4C7] bg-[#F2FBF5] px-3.5 py-2.5 text-xs text-[#1B4332]"
            >
              <span>Đã khôi phục nội dung và ảnh đã tải trước khi tải lại trang.</span>
              <button
                type="button"
                onClick={handleResetDraft}
                className="font-semibold text-[#006B2C] underline hover:text-[#004D1F]"
              >
                Xóa bản nháp
              </button>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tên sản phẩm" required value={name} onChange={e => { touchedRef.current.name = true; hasUserEditedRef.current = true; setName(e.target.value); }} error={errors.name} />
            <Field label="Size" value={size} onChange={e => { touchedRef.current.size = true; hasUserEditedRef.current = true; setSize(e.target.value); }} error={errors.size} />

            {/* Slot thử đồ AI (3 nút trước ô Danh mục) */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#191C19]">Slot thử đồ AI</span>
                {slotFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => handleSlotFilterChange('ALL')}
                    className="text-[11px] font-semibold text-[#5B6776] hover:text-[#006B2C] hover:underline cursor-pointer"
                  >
                    Hiện tất cả danh mục
                  </button>
                )}
              </div>
              <div role="group" aria-label="Slot thử đồ AI" className="flex flex-wrap gap-2">
                {SLOT_BUTTONS.map((slotBtn) => {
                  const active = slotFilter === slotBtn.key;
                  return (
                    <button
                      key={slotBtn.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSlotFilterChange(active ? 'ALL' : slotBtn.key)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${active
                          ? 'border-[#006B2C] bg-[#006B2C] text-white shadow-xs'
                          : 'border-[#DDE5D9] bg-white text-[#344054] hover:bg-[#F6F9F4] hover:border-[#006B2C]/40'
                        }`}
                    >
                      {slotBtn.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <Field label="Danh mục" required error={errors.categoryId}>
              <select required value={categoryId} onChange={e => handleCategoryChange(e.target.value)}>
                <option value="">Chọn danh mục</option>
                {groupedCategories.map(group =>
                  group.label ? (
                    <optgroup key={group.key} label={group.label}>
                      {group.items.map(item => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </optgroup>
                  ) : (
                    group.items.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))
                  )
                )}
              </select>
            </Field>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
                <div className="flex items-center gap-0.5">
                  <label htmlFor={brandSelectId} className="block">
                    Thương hiệu
                  </label>
                  <span aria-hidden="true" className="text-red-600 font-bold">*</span>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickAdd(true)}
                  className="text-xs font-semibold text-[#006B2C] hover:underline cursor-pointer"
                >
                  + Thêm nhanh thương hiệu
                </button>
              </div>
              <select
                id={brandSelectId}
                required
                value={brandId}
                onChange={e => { touchedRef.current.brandId = true; hasUserEditedRef.current = true; setBrand(e.target.value); }}
                aria-invalid={!!errors.brandId}
                className="w-full rounded-xl border border-neutral bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Chọn thương hiệu</option>
                {brands.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              {errors.brandId && (
                <p className="text-xs text-error">
                  {typeof errors.brandId === 'string' ? errors.brandId : 'Thông tin chưa hợp lệ.'}
                </p>
              )}
            </div>

            <Field label="Màu sắc" error={errors.color}>
              <select
                value={colorSelect}
                onChange={e => {
                  const val = e.target.value;
                  touchedRef.current.color = true;
                  hasUserEditedRef.current = true;
                  setColorSelect(val);
                  if (val !== 'Khác') {
                    setCustomColor('');
                  }
                }}
              >
                <option value="">Chọn màu sắc</option>
                {COMMON_COLORS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
                <option value="Khác">Khác (nhập tay)</option>
              </select>
            </Field>
            {colorSelect === 'Khác' && (
              <Field
                label="Nhập màu sắc khác"
                value={customColor}
                onChange={e => { touchedRef.current.color = true; hasUserEditedRef.current = true; setCustomColor(e.target.value); }}
                placeholder="Ví dụ: Xanh rêu, Xanh pastel, Bạc ánh kim..."
                error={errors.color}
              />
            )}
          </div>

          {selectedCategory && (
            <div
              data-testid="stockin-tryon-slot-badge"
              className="flex flex-wrap items-center gap-2 rounded-xl border border-[#DDE5D9] bg-[#FAFBF9] px-3.5 py-2 text-xs text-[#3F493E]"
            >
              {effectiveSlotConfig ? (
                <>
                  <span className="font-semibold">Thử đồ AI: ghép vào</span>{' '}
                  <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-bold ${effectiveSlotConfig.badgeClass}`}>
                    {effectiveSlotLabel}
                  </span>{' '}
                  <span className="text-[#5B6776]">theo danh mục {selectedCategory.name}</span>
                </>
              ) : (
                <span className="font-medium text-[#5B6776]">Món này không dùng thử đồ AI</span>
              )}
            </div>
          )}

          {hasMemberCategoryGroupMismatch && (
            <div
              data-testid="stockin-member-category-warning"
              role="status"
              className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-3.5 py-2.5 text-xs font-medium text-[#B54708]"
            >
              Khác với Member khai: <strong>{memberDeclaredCategory.name}</strong>
            </div>
          )}

          {hasSlotMismatch && (
            <div
              data-testid="stockin-slot-mismatch-warning"
              role="status"
              className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-3.5 py-2.5 text-xs font-medium text-[#B54708]"
            >
              Tên sản phẩm có vẻ thuộc <strong>{SLOT_DISPLAY_LABELS[inferredNameSlot] || formatTryOnSlot(inferredNameSlot).label}</strong>, nhưng danh mục{' '}
              <strong>"{selectedCategory?.name}"</strong> đang gắn <strong>{effectiveSlotLabel}</strong>. Vui lòng kiểm tra lại danh mục để tránh nhầm slot thử đồ AI của Member.
            </div>
          )}

          <Field label="Mô tả bán hàng" error={errors.description}>
            <textarea
              value={description}
              onChange={e => { touchedRef.current.description = true; hasUserEditedRef.current = true; setDescription(e.target.value); }}
              rows={3}
              placeholder="Không bắt buộc — mô tả chất liệu, kiểu dáng để hiển thị cho người mua..."
            />
          </Field>
          <p className="text-sm">Ghi chú kiểm định: {resolvedConditionNote || '—'}</p>
          <PhotoUpload
            key={photoResetKey}
            required
            disabled={operation.busy}
            initialPhotos={initialDraftPhotos}
            onChange={onPhotos}
            onStatusChange={onPhotoStatusChange}
            headerAction={
              memberPhotoUrls.length > 0 ? (
                <button
                  type="button"
                  disabled={operation.busy || allMemberPhotosAdded}
                  onClick={handleUseMemberPhotos}
                  className="px-2.5 py-1 rounded-lg border border-[#006B2C] bg-[#ECFDF3] text-[11px] font-semibold text-[#006B2C] hover:bg-[#D1FADF] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {allMemberPhotosAdded
                    ? 'Đã dùng ảnh khách gửi'
                    : `Dùng ảnh khách gửi (${memberPhotoUrls.length})`}
                </button>
              ) : null
            }
          />
          {uncertain && <div role="alert" className="space-y-2 rounded-xl border bg-amber-50 p-4 text-sm">
            <p>Chưa xác định được kết quả nhập kho. Kiểm tra biên nhận và form trước khi gửi lại để tránh tạo trùng Mã hàng hóa.</p>
            <Button type="button" variant="outline" onClick={() => { operation.clearActionError(); setUncertain(false); verification.refresh(); }}>Kiểm tra kết quả theo biên nhận</Button>
          </div>}
          {!valid && !operation.busy && disabledReason && (
            <p
              data-testid="stockin-disabled-reason"
              role={hasPhotoFailed ? 'alert' : 'status'}
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${hasPhotoFailed
                  ? 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
            >
              {disabledReason}
            </p>
          )}
          <Button
            type="submit"
            disabled={!valid || operation.busy}
            loading={operation.busy || isPhotoUploading}
          >
            {isPhotoUploading ? 'Đang tải ảnh lên...' : 'Nhập kho · tạo Mã hàng hóa'}
          </Button>
        </form>
      )}
      {quickAdd && <BrandQuickAddModal isOpen existingBrands={brands} onClose={() => setQuickAdd(false)} onCreated={item => {
        touchedRef.current.brandId = true;
        hasUserEditedRef.current = true;
        setAddedBrand(item); setBrand(item.id); catalog.refresh();
      }} />}
    </Card>
  );
}
