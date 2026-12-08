import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page, Card, ResourceState, Status, date } from '../components/WarehouseUi.jsx';
import Button from '../../../components/common/Button.jsx';
import { ConfirmDialog } from '../../../components/common/index.js';
import { usePhase2, useResource } from '../hooks/warehouseHooks.jsx';
import { listItems } from '../models/warehouseModel.js';
import { skuLabelService } from '../services/warehouseApi.js';
import { MAX_LABEL_BATCH_SIZE, downloadLabelPdf } from '../services/skuLabelApi.js';
import { formatWarehouseDisplayName } from '../../../utils/formatters.js';

const LABELS_PER_A4_PAGE = 15; // 3 cột × 5 hàng theo SkuLabelPdfServiceImpl.generateA4

export default function ConsignmentPrintQueuePage() {
  const [searchParams] = useSearchParams();
  const focusedSku = searchParams.get('sku');
  const { signal, cache, warehouse } = usePhase2();
  const resource = useResource(
    (options) => skuLabelService.list({ ...options, sku: focusedSku }),
    [focusedSku],
    { cacheKey: `print-queue:list:${focusedSku || ''}` },
  );
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [downloadedSkus, setDownloadedSkus] = useState([]);
  const [busy, setBusy] = useState(false);
  const [markingBusy, setMarkingBusy] = useState(false);
  const [confirmPrintOpen, setConfirmPrintOpen] = useState(false);
  const lock = useRef(false);
  const activeRequest = useRef(null);
  const [feedback, setFeedback] = useState(null);
  const focusRef = useRef(null);

  const items = listItems(resource.data).map((item) => ({
    ...item,
    sku: item.sku || item.productSku || item.id,
  }));
  const filtered = items.filter((item) =>
    [item.sku, item.name || item.productName, item.categoryName, item.brandName].some((value) =>
      String(value || '').toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')),
    ),
  );
  const chosen = selected.filter((sku) => items.some((item) => item.sku === sku));
  const pendingConfirmSkus = downloadedSkus.filter((sku) => items.some((item) => item.sku === sku));
  const preview =
    items.find((item) => item.sku === chosen[0]) ||
    items.find((item) => item.sku === focusedSku) ||
    filtered[0];
  const allSelected =
    filtered.length > 0 &&
    filtered.slice(0, MAX_LABEL_BATCH_SIZE).every((item) => chosen.includes(item.sku));

  useEffect(() => {
    if (!resource.loading) focusRef.current?.scrollIntoView?.({ block: 'center' });
  }, [resource.loading, focusedSku]);

  // Món vừa nhập kho (mở từ bước nhập kho qua ?sku=) được chọn sẵn để in ngay
  const focusedReady = !!focusedSku && items.some((item) => item.sku === focusedSku);
  useEffect(() => {
    if (focusedReady) setSelected((previous) => (previous.length ? previous : [focusedSku]));
  }, [focusedReady, focusedSku]);

  useEffect(() => () => activeRequest.current?.abort(), []);

  const toggleItem = (sku) => {
    setSelected((previous) => {
      if (previous.includes(sku)) {
        return previous.filter((s) => s !== sku);
      }
      if (previous.length >= MAX_LABEL_BATCH_SIZE) {
        setFeedback({ error: true, message: `Mỗi lô in chỉ hỗ trợ tối đa ${MAX_LABEL_BATCH_SIZE} tem.` });
        return previous;
      }
      return [...previous, sku];
    });
  };

  const toggleAll = () => {
    setSelected((previous) => {
      if (allSelected) {
        return previous.filter((sku) => !filtered.some((item) => item.sku === sku));
      }
      const merged = [...new Set([...previous, ...filtered.map((item) => item.sku)])];
      if (merged.length > MAX_LABEL_BATCH_SIZE) {
        setFeedback({ error: false, message: `Đã chọn tối đa ${MAX_LABEL_BATCH_SIZE} tem đầu tiên trong lô này.` });
      }
      return merged.slice(0, MAX_LABEL_BATCH_SIZE);
    });
  };

  // Bước 1: Tải 1 file PDF A4 gom cả lô (chưa đánh dấu đã in vì người dùng có thể hủy hộp thoại in)
  const handleDownloadPdf = async (explicitSkus = null) => {
    const skus = Array.isArray(explicitSkus) && explicitSkus.length ? explicitSkus : chosen;
    if (lock.current || !skus.length) return;
    if (skus.length > MAX_LABEL_BATCH_SIZE) {
      setFeedback({ error: true, message: `Mỗi lô in tối đa ${MAX_LABEL_BATCH_SIZE} tem.` });
      return;
    }
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    const controller = new AbortController();
    activeRequest.current = controller;
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    try {
      const blob = await skuLabelService.pdf(skus, { signal: controller.signal });
      if (signal.aborted || controller.signal.aborted) return;
      downloadLabelPdf(blob, 'sku-labels-A4.pdf');
      setDownloadedSkus(skus);
      setFeedback({
        error: false,
        message: `Đã tải file PDF A4 gồm ${skus.length} tem. Sau khi in xong, bấm "Xác nhận đã in" để lưu trạng thái và gỡ khỏi hàng đợi.`,
      });
    } catch (error) {
      if (!signal.aborted && !controller.signal.aborted) {
        setFeedback({ error: true, message: error.message || 'Không thể tải file PDF A4. Vui lòng thử lại.' });
      }
    } finally {
      lock.current = false;
      signal.removeEventListener('abort', abort);
      activeRequest.current = null;
      if (!signal.aborted && !controller.signal.aborted) setBusy(false);
    }
  };

  // Bước 2: Người dùng xác nhận đã in xong -> gọi POST /products/sku-labels/printed
  const handleConfirmPrinted = async () => {
    const skus = pendingConfirmSkus.length ? pendingConfirmSkus : chosen;
    if (lock.current || !skus.length) return;
    lock.current = true;
    setMarkingBusy(true);
    setFeedback(null);
    const controller = new AbortController();
    activeRequest.current = controller;
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    try {
      await skuLabelService.markPrinted(skus, { signal: controller.signal });
      if (signal.aborted || controller.signal.aborted) return;
      cache?.invalidate(['print-queue:', 'inventory:', 'history:']);
      setDownloadedSkus([]);
      setSelected((previous) => previous.filter((sku) => !skus.includes(sku)));
      setFeedback({
        error: false,
        message: `Đã xác nhận in xong ${skus.length} tem và cập nhật hàng đợi.`,
      });
      resource.refresh();
    } catch (error) {
      if (!signal.aborted && !controller.signal.aborted) {
        setFeedback({
          error: true,
          message: error.message || 'Chưa cập nhật được trạng thái đã in. Hãy thử lại bước xác nhận.',
        });
      }
    } finally {
      lock.current = false;
      signal.removeEventListener('abort', abort);
      activeRequest.current = null;
      if (!signal.aborted && !controller.signal.aborted) setMarkingBusy(false);
    }
  };

  const anyBusy = busy || markingBusy;
  const activeCount = pendingConfirmSkus.length || chosen.length;

  return (
    <Page
      title="Hàng đợi in tem"
      subtitle="Mọi sản phẩm chưa xác nhận in tem tại điểm ký gửi (gồm cả hàng nhập từ ngày trước) đều được giữ lại ở đây. Tải 1 file PDF A4 gom lô, in xong bấm xác nhận."
      actions={
        <Button variant="outline" disabled={anyBusy} onClick={resource.refresh} className="gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">refresh</span>
          <span>Tải lại</span>
        </Button>
      }
    >
      <ResourceState resource={resource} />
      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={`rounded-xl border p-4 text-sm ${
            feedback.error
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-green-50 border-green-200 text-green-800'
          }`}
        >
          {feedback.message}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card title="Danh sách chờ in tem">
          <input
            aria-label="Tìm tem"
            placeholder="Tìm Mã hàng hóa, tên món..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-xl border border-neutral p-3 text-sm"
          />
          <p className="text-xs text-textSecondary">
            đã chọn {chosen.length} / {items.length} món (tối đa {MAX_LABEL_BATCH_SIZE} tem/lô)
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-neutral">
                  <th className="p-2">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả"
                      disabled={anyBusy || pendingConfirmSkus.length > 0}
                      checked={allSelected}
                      onChange={toggleAll}
                    />
                  </th>
                  <th className="py-2 pr-2">Mã hàng hóa</th>
                  <th className="py-2 pr-2">Sản phẩm</th>
                  <th className="py-2 pr-2">Trạng thái</th>
                  <th className="py-2">Nhập điểm ký gửi lúc</th>
                </tr>
              </thead>
              <tbody>
                {!resource.loading && !resource.error && !filtered.length && (
                  <tr>
                    <td colSpan={5} className="p-5 text-center text-textSecondary">
                      {items.length ? 'Không có tem phù hợp.' : 'Chưa có dữ liệu phù hợp.'}
                    </td>
                  </tr>
                )}
                {filtered.map((item) => (
                  <tr
                    key={item.sku}
                    ref={item.sku === focusedSku ? focusRef : null}
                    className={`border-b border-neutral ${
                      item.sku === focusedSku ? 'bg-green-50 ring-1 ring-inset ring-primary' : ''
                    }`}
                  >
                    <td className="p-2">
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${item.sku}`}
                        checked={chosen.includes(item.sku)}
                        disabled={anyBusy || pendingConfirmSkus.length > 0}
                        onChange={() => toggleItem(item.sku)}
                      />
                    </td>
                    <td className="py-3 pr-2 font-mono font-semibold whitespace-nowrap">
                      {item.sku}
                      {item.sku === focusedSku && <span className="block font-sans text-primary">Vừa nhập điểm ký gửi</span>}
                    </td>
                    <td className="py-3 pr-2">
                      <p className="font-medium text-text">{item.name || item.productName || '—'}</p>
                      {(item.categoryName || item.brandName) && (
                        <p className="text-[11px] text-textSecondary">
                          {[item.categoryName, item.brandName].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-2 whitespace-nowrap">
                      <Status>{item.status || 'ON_SALE'}</Status>
                    </td>
                    <td className="py-3 whitespace-nowrap text-textSecondary">
                      {date(item.stockedAt || item.stockInDate || item.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-textSecondary">
            Tải PDF không tự gỡ hàng đợi. Chỉ khi bấm “Xác nhận đã in” trạng thái mới được lưu lên hệ thống; bạn luôn có thể in lại tại Quản lý sản phẩm.
          </p>
        </Card>
        <div className="space-y-4">
          <Card title="Xem trước một tem · A4 3 cột">
            {preview ? (
              <div
                className="flex min-h-[140px] flex-col justify-center border border-neutral bg-white p-4"
                style={{ aspectRatio: '70 / 37' }}
              >
                <p className="text-[10px] tracking-widest">
                  REHOME · {formatWarehouseDisplayName(preview.warehouseName || warehouse?.name) || 'ĐIỂM KÝ GỬI'}
                </p>
                <p className="my-2 font-mono text-xl font-bold">{preview.sku}</p>
                <p className="border-t border-neutral pt-2 text-sm font-semibold">
                  {preview.name || preview.productName}
                </p>
                {(preview.brandName || preview.size || preview.conditionNote) && (
                  <p className="text-xs text-textSecondary">
                    {[
                      preview.brandName || preview.brand?.name,
                      preview.size ? `Size ${preview.size}` : null,
                      preview.conditionNote || preview.condition,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-textSecondary">Chưa có tem để xem trước.</p>
            )}
          </Card>
          <Card title="Bố cục tờ in A4">
            <div className="grid w-28 grid-cols-3 border border-neutral">
              {Array.from({ length: LABELS_PER_A4_PAGE }, (_, i) => (
                <span
                  key={i}
                  className={`h-6 border border-neutral ${
                    i < Math.min(activeCount, LABELS_PER_A4_PAGE) ? 'bg-primary' : 'bg-white'
                  }`}
                />
              ))}
            </div>
            <p className="text-xs text-textSecondary">
              1 file PDF A4 · 3 cột × 5 hàng = {LABELS_PER_A4_PAGE} tem/trang
            </p>
            {activeCount > LABELS_PER_A4_PAGE && (
              <p className="text-xs font-semibold text-text">
                {Math.ceil(activeCount / LABELS_PER_A4_PAGE)} trang PDF A4
              </p>
            )}
          </Card>

          {pendingConfirmSkus.length > 0 ? (
            <div className="space-y-3 rounded-2xl border border-[#A5D6A7] bg-[#F0F7F2] p-4">
              <p className="text-xs font-semibold text-[#006B2C]">
                Đã tải PDF A4 cho {pendingConfirmSkus.length} tem. Kiểm tra bản in hoặc tải lại bên dưới:
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  loading={busy}
                  disabled={anyBusy}
                  onClick={() => handleDownloadPdf(pendingConfirmSkus)}
                >
                  Tải lại PDF A4
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={anyBusy}
                  onClick={() => {
                    setDownloadedSkus([]);
                    setFeedback(null);
                  }}
                >
                  Chọn lô khác
                </Button>
              </div>
              <div className="space-y-2 border-t border-[#A5D6A7] pt-3">
                <p className="text-xs text-[#414942]">
                  Chỉ xác nhận sau khi máy in đã in đủ tất cả tem trong lô.
                </p>
                <Button
                  type="button"
                  className="w-full"
                  loading={markingBusy}
                  disabled={anyBusy}
                  onClick={() => setConfirmPrintOpen(true)}
                >
                  Xác nhận đã in ({pendingConfirmSkus.length} tem)
                </Button>
              </div>
            </div>
          ) : (
            <Button
              className="w-full"
              loading={busy}
              disabled={!chosen.length || anyBusy || resource.loading || !!resource.error}
              onClick={() => handleDownloadPdf()}
            >
              Tải PDF {chosen.length} tem (A4)
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        isOpen={confirmPrintOpen}
        onClose={() => {
          if (!markingBusy) setConfirmPrintOpen(false);
        }}
        onConfirm={async () => {
          try {
            await handleConfirmPrinted();
          } finally {
            setConfirmPrintOpen(false);
          }
        }}
        title="Xác nhận đã in đủ tem?"
        description={`Đánh dấu ${pendingConfirmSkus.length} tem đã in xong và gỡ khỏi hàng đợi? Hãy chắc chắn máy in đã in đủ tất cả tem trước khi xác nhận.`}
        confirmLabel="Đã in xong"
        variant="primary"
        loading={markingBusy}
      />
    </Page>
  );
}
