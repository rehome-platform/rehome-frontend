import React, { useId, useState } from 'react';
import '../styles/apiColors.css';
import { Link } from 'react-router-dom';
import ModeratorLayout from '../../../layouts/ModeratorLayout.jsx';
import Button from '../../../components/common/Button.jsx';
import Spinner from '../../../components/common/Spinner.jsx';
import ImageLightbox, { ZoomableImage } from '../../../components/common/ImageLightbox.jsx';
import { safeDocumentUrl } from '../models/warehouseModel.js';
import { isFixtureMode } from '../config/warehouseContract.js';
import { getStatusMeta } from '../config/statusTheme.js';

export const money = (value) => {
  if (value == null || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDeadlineMs(value) {
  if (!value) return Number.NaN;
  if (typeof value === 'string') {
    const match = value.trim().match(DATE_ONLY_RE);
    if (match) {
      const [, y, m, d] = match;
      return new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999).getTime();
    }
  }
  return new Date(value).getTime();
}

export const date = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('vi-VN');
};
export const formatDateOnly = (value) => {
  if (!value) return '—';
  if (typeof value === 'string') {
    const match = value.trim().match(DATE_ONLY_RE);
    if (match) {
      const [, y, m, d] = match;
      return `${d}/${m}/${y}`;
    }
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const formatDateTimeNoSeconds = (value) => {
  if (!value) return '—';
  if (typeof value === 'string') {
    const match = value.trim().match(DATE_ONLY_RE);
    if (match) {
      const [, y, m, d] = match;
      return `${d}/${m}/${y}`;
    }
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const getDeadlineUrgency = (value, now = Date.now(), urgentThresholdMs = 24 * 60 * 60 * 1000) => {
  if (!value) return 'normal';
  const targetMs = parseDeadlineMs(value);
  if (Number.isNaN(targetMs)) return 'normal';
  const diffMs = targetMs - now;
  if (diffMs <= 0) return 'overdue';
  if (diffMs <= urgentThresholdMs) return 'urgent';
  return 'normal';
};
export const formatCountdown = (value, now = Date.now()) => {
  if (!value) return null;
  const targetMs = parseDeadlineMs(value);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - now;
  if (diffMs <= 0) return 'Đã quá hạn';
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return 'còn dưới 1 phút';
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days >= 1) {
    return hours > 0 ? `còn ${days} ngày ${hours} giờ` : `còn ${days} ngày`;
  }
  if (hours >= 1) {
    return minutes > 0 ? `còn ${hours} giờ ${minutes} phút` : `còn ${hours} giờ`;
  }
  return `còn ${minutes} phút`;
};
export const formatDeadlineWithCountdown = (
  value,
  fallback = 'Chưa có thông tin thời hạn',
  now = Date.now()
) => {
  if (!value) return fallback;
  const formattedDate = formatDateTimeNoSeconds(value);
  if (formattedDate === '—') return fallback;
  const countdown = formatCountdown(value, now);
  return countdown ? `${formattedDate} (${countdown})` : formattedDate;
};
export function Page({ title, subtitle, children, actions, apiColors = true }) {
  return (
    <ModeratorLayout apiColors={apiColors && !isFixtureMode}>
      <div className="space-y-5 min-w-0">
        {isFixtureMode && (
          <div role="status" className="rounded-xl border border-secondary bg-amber-50 p-3 text-xs">
            Chế độ dữ liệu thử · không gọi backend, không xác nhận tích hợp thành công. Tải lại
            trang sẽ đặt lại dữ liệu.
          </div>
        )}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-neutral pb-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold font-heading tracking-tight text-text">{title}</h1>
            {subtitle && <p className="mt-1 text-xs text-textSecondary leading-relaxed">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2 items-center shrink-0">{actions}</div>}
        </header>
        {children}
      </div>
    </ModeratorLayout>
  );
}
export function Card({ title, actions, children }) {
  return (
    <section className="rounded-2xl border border-neutral/80 bg-white p-4 sm:p-5 shadow-card space-y-3 min-w-0">
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          {title && <h2 className="text-sm sm:text-base font-bold text-text tracking-tight">{title}</h2>}
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
export function Status({ children, label, showDot = true, className = '' }) {
  const meta = getStatusMeta(children, label);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold border whitespace-nowrap ${meta.badgeClass} ${className}`.trim()}
    >
      {showDot && <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />}
      <span>{meta.label}</span>
    </span>
  );
}
export function ResourceState({ resource, empty = false, emptyText = 'Chưa có dữ liệu phù hợp.', children }) {
  return (
    <>
      {resource.loading && (
        <div role="status" className="flex items-center gap-2.5 py-3 text-sm text-textSecondary">
          <Spinner size="sm" />
          <span>Đang tải dữ liệu…</span>
        </div>
      )}
      {resource.error && (
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-error space-y-2">
          <p>
            {resource.error.code === 'CONTRACT_BLOCKED' ? 'Blocked · ' : ''}
            {resource.error.message}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              resource.clearActionError?.();
              resource.refresh();
            }}
          >
            Tải lại trạng thái
          </Button>
        </div>
      )}
      {resource.pollExpired && (
        <p role="status">
          Đã dừng tự cập nhật sau 10 phút. Dùng nút tải lại để kiểm tra trạng thái.
        </p>
      )}
      {!resource.loading && !resource.error && empty && (
        <p className="p-5 text-textSecondary">{emptyText}</p>
      )}
      {children}
    </>
  );
}
export function Field({ label, error, children, ...props }) {
  const id = useId();
  const isRequired = Boolean(props.required || children?.props?.required);
  const controlClass =
    'w-full min-h-[44px] sm:min-h-[40px] rounded-xl border border-[#76857D] bg-white px-3 py-2 text-base sm:text-sm hover:border-[#006B2C] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors';
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-0.5 text-sm font-medium">
        <label htmlFor={id} className="block">
          {label}
        </label>
        {isRequired && (
          <span aria-hidden="true" className="text-red-600 font-bold">
            *
          </span>
        )}
      </div>
      {children ? (
        React.cloneElement(children, {
          id,
          className: `${controlClass} ${children.props.className || ''}`,
          'aria-invalid': !!error,
          'aria-describedby': error ? `${id}-error` : undefined,
        })
      ) : (
        <input
          id={id}
          className={controlClass}
          {...props}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
        />
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-error">
          {typeof error === 'string' ? error : 'Thông tin chưa hợp lệ.'}
        </p>
      )}
    </div>
  );
}
export function MemberSummary({ member }) {
  if (!member) return null;
  return (
    <div className="flex items-center gap-3 rounded-xl bg-background p-3">
      {member.avatarUrl && (
        <ZoomableImage
          src={member.avatarUrl}
          alt="Ảnh Member"
          className="h-12 w-12 rounded-full overflow-hidden shrink-0"
          imgClassName="h-12 w-12 rounded-full object-cover"
          categoryLabel={member.fullName || 'Ảnh Member'}
          showHoverBadge={false}
        />
      )}
      <div>
        <p className="font-semibold">{member.fullName}</p>
        <p className="text-sm">
          {member.memberCode} · {member.phone}
        </p>
      </div>
    </div>
  );
}
export function Photos({ photos = [], title = 'Ảnh sản phẩm' }) {
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [failedSrcs, setFailedSrcs] = useState(() => new Set());
  const validPhotos = Array.isArray(photos)
    ? photos.filter((photo) => {
      if (!photo) return false;
      const src = typeof photo === 'string' ? photo : photo.url || photo.imageUrl;
      return Boolean(src);
    })
    : [];
  const statusLabelOf = (photo) => {
    if (typeof photo !== 'object' || !photo?.status) return '';
    return photo.status === 'DONE'
      ? 'Đã tách nền'
      : photo.status === 'FAILED'
        ? 'Tách nền thất bại'
        : photo.status === 'PROCESSING'
          ? 'Đang tách nền'
          : 'Ảnh gốc';
  };
  const lightboxItems = validPhotos.map((photo, index) => {
    const src = typeof photo === 'string' ? photo : photo.url || photo.imageUrl;
    return {
      src,
      alt: `Ảnh sản phẩm ${index + 1}`,
      caption: statusLabelOf(photo),
    };
  });

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {validPhotos.map((photo, index) => {
          const src = typeof photo === 'string' ? photo : photo.url || photo.imageUrl;
          const statusLabel = statusLabelOf(photo);
          const isFailed = failedSrcs.has(src);
          return (
            <figure key={(typeof photo === 'object' && photo.photoId) || src || index} className="space-y-1">
              {isFailed ? (
                <div className="h-32 w-28 rounded-xl border border-dashed border-neutral bg-background flex items-center justify-center text-[11px] text-textSecondary px-2 text-center">
                  Không tải được ảnh
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setLightboxIndex(index)}
                  aria-label={`Phóng to ảnh sản phẩm ${index + 1}`}
                  title="Bấm để xem & phóng to ảnh"
                  className="group relative block rounded-xl overflow-hidden border border-neutral cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <img
                    className="h-32 w-28 object-cover transition-transform duration-200 group-hover:scale-105"
                    src={src}
                    alt={`Ảnh sản phẩm ${index + 1}`}
                    loading="lazy"
                    decoding="async"
                    onError={() =>
                      setFailedSrcs((prev) => {
                        const next = new Set(prev);
                        next.add(src);
                        return next;
                      })
                    }
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    Phóng to
                  </span>
                </button>
              )}
              {statusLabel && <figcaption className="text-xs">{statusLabel}</figcaption>}
            </figure>
          );
        })}
      </div>
      {lightboxIndex !== null && (
        <ImageLightbox
          isOpen={lightboxIndex !== null}
          onClose={() => setLightboxIndex(null)}
          images={lightboxItems}
          initialIndex={lightboxIndex ?? 0}
          title={title}
        />
      )}
    </>
  );
}
export function DocumentLink({ url, children = 'Mở PDF' }) {
  const safe = safeDocumentUrl(url);
  return safe ? (
    <a
      className="inline-block text-primary underline font-semibold"
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ) : (
    <p className="text-sm text-textSecondary">
      Chưa có PDF hợp lệ. Hãy tải lại dữ liệu nếu liên kết hết hạn.
    </p>
  );
}
export function Pager({ page, totalPages = 1, onChange }) {
  return (
    <nav aria-label="Phân trang" className="flex justify-end items-center gap-3">
      <Button variant="outline" disabled={page <= 0} onClick={() => onChange(page - 1)}>
        Trước
      </Button>
      <span className="text-sm">
        Trang {page + 1}/{Math.max(1, totalPages)}
      </span>
      <Button
        variant="outline"
        disabled={page + 1 >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        Sau
      </Button>
    </nav>
  );
}
export function DetailLink({ formId, state }) {
  return (
    <Link
      className="text-primary underline"
      to={`/moderator/consignments/${encodeURIComponent(formId)}`}
      state={state}
    >
      Mở chi tiết
    </Link>
  );
}

