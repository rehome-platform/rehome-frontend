import React, { useEffect, useState } from 'react';
import Modal from '../../../components/common/Modal.jsx';
import Button from '../../../components/common/Button.jsx';
import { inventoryService, skuLabelService } from '../services/warehouseApi.js';
import { useResource } from '../hooks/warehouseHooks.jsx';
import { DocumentLink, ResourceState, date } from './WarehouseUi.jsx';

export default function BarcodePrintModal({ isOpen, onClose, item, onMarkedPrinted }) {
  const sku = item?.sku || item?.id || '';
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState('');
  const [markedAt, setMarkedAt] = useState(item?.labelPrintedAt || null);

  useEffect(() => {
    setMarkedAt(item?.labelPrintedAt || null);
    setMarkError('');
  }, [item?.labelPrintedAt, sku, isOpen]);

  const label = useResource(
    (options) => inventoryService.label(sku, options),
    [sku, isOpen],
    { enabled: isOpen && Boolean(sku) },
  );

  useEffect(() => {
    return () => {
      if (label.data?.labelPdfUrl) {
        try {
          URL.revokeObjectURL(label.data.labelPdfUrl);
        } catch {
          // ignore
        }
      }
    };
  }, [label.data?.labelPdfUrl]);

  const handlePrintNow = () => {
    if (label.data?.labelPdfUrl) {
      window.open(label.data.labelPdfUrl, '_blank');
    }
  };

  const handleMarkPrinted = async () => {
    if (!sku || marking) return;
    setMarking(true);
    setMarkError('');
    try {
      const res = await skuLabelService.markPrinted([sku]);
      const first = Array.isArray(res) ? res[0] : res;
      setMarkedAt(first?.labelPrintedAt || new Date().toISOString());
      onMarkedPrinted?.();
    } catch (err) {
      setMarkError(err?.message || 'Không thể lưu trạng thái đã in tem.');
    } finally {
      setMarking(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Tem mã vạch Mã hàng hóa · ${sku}`}>
      <div className="space-y-4">
        <ResourceState resource={label} />

        {label.error?.status === 403 && (
          <p role="alert" className="text-sm text-error bg-red-50 p-3 rounded-lg border border-red-200">
            Sản phẩm không thuộc điểm ký gửi bạn quản lý. Bạn chỉ có thể in tem cho sản phẩm tại điểm ký gửi mình phụ trách.
          </p>
        )}

        {label.data?.labelPdfUrl && (
          <div className="space-y-3 pt-1">
            <div className="p-3 bg-neutral-50 rounded-xl border border-neutral flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-textPrimary">File PDF tem mã vạch đã sẵn sàng</span>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={handlePrintNow} className="text-xs font-bold bg-primary text-white">
                  In tem ngay
                </Button>
                {!markedAt && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={marking}
                    onClick={handleMarkPrinted}
                    className="text-xs font-semibold border-[#006B2C] text-[#006B2C]"
                  >
                    Xác nhận đã in
                  </Button>
                )}
              </div>
            </div>
            {markedAt && (
              <p className="text-xs font-semibold text-[#006B2C]">
                Đã xác nhận in tem lúc {date(markedAt)}
              </p>
            )}
            {markError && (
              <p role="alert" className="text-xs text-error">
                {markError}
              </p>
            )}
            <DocumentLink url={label.data.labelPdfUrl}>Mở PDF tem để xem và in</DocumentLink>
          </div>
        )}

        <p className="text-xs text-textSecondary leading-relaxed">
          Dùng chức năng in của trình xem PDF để in ra máy in mã vạch. Nếu liên kết hết hạn, bấm "Tải lại tem"; không cần nhập điểm ký gửi lại.
        </p>

        <div className="flex justify-end gap-2 pt-2 border-t border-neutral">
          <Button variant="outline" size="sm" onClick={label.refresh} loading={label.loading}>
            Tải lại tem
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </div>
    </Modal>
  );
}
