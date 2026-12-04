import React, { useEffect, useRef, useState } from "react";
import { Button } from "../../../components/common/index.js";
import { ghnSimulatorService } from "../services/ghnSimulatorApi.js";

// Nhớ bước đã bấm theo từng vận đơn trong phiên trình duyệt, để tải lại trang vẫn không bấm lại được
function readDoneIndex(storageKey) {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    const value = raw == null ? -1 : Number(raw);
    return Number.isInteger(value) ? value : -1;
  } catch {
    return -1;
  }
}

function saveDoneIndex(storageKey, index) {
  try {
    window.sessionStorage.setItem(storageKey, String(index));
  } catch {
    // sessionStorage bị chặn → chỉ nhớ trong lúc trang còn mở
  }
}

/**
 * Khung "Giả lập GHN" dùng chung cho mọi chiều vận chuyển (đơn mua, hàng trả về kho, gửi lại hàng trả).
 * Mỗi nút gửi về BE đúng dữ liệu GHN sẽ gửi qua webhook. Chỉ hiện khi BE bật APP_DEMO_GHN_SIMULATOR.
 *
 * - `steps`: các bước theo thứ tự; bấm một bước thì bước đó và các bước trước nó bị khoá (✓).
 * - `exclusive`: các bước loại trừ nhau (vd "Đã giao" / "Giao thất bại") → bấm một bước là khoá hết.
 * - `active`: vận đơn còn đang chạy; hết chạy thì khoá hết nhưng vẫn hiện nếu đã từng giả lập.
 * - `minDoneIndex`: bước đã xảy ra theo dữ liệu thật (vd người mua tự xác nhận bàn giao).
 */
export function GhnSimulatorBox({
  storageKey,
  title = 'Giả lập GHN',
  trackingCode,
  trackingLabel = 'vận đơn',
  active,
  steps,
  exclusive = false,
  minDoneIndex = -1,
  run,
  onSimulated,
  testId = 'ghn-simulator-panel',
}) {
  const [enabled, setEnabled] = useState(false);
  const [running, setRunning] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const [storedIndex, setStoredIndex] = useState(() => (storageKey ? readDoneIndex(storageKey) : -1));

  useEffect(() => {
    alive.current = true;
    ghnSimulatorService.isEnabled().then((value) => {
      if (alive.current) setEnabled(value);
    });
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (storageKey) setStoredIndex(readDoneIndex(storageKey));
  }, [storageKey]);

  const doneIndex = Math.max(storedIndex, minDoneIndex);
  const simulatedBefore = storedIndex >= 0 || Boolean(result);
  if (!enabled || !storageKey || !trackingCode || (!active && !simulatedBefore)) return null;

  const isDone = (index) =>
    !active || index <= doneIndex || (exclusive && doneIndex >= 0);

  const simulate = async (status, index) => {
    if (running || isDone(index)) return;
    setRunning(status);
    setError('');
    try {
      const response = await run(status);
      saveDoneIndex(storageKey, index);
      if (!alive.current) return;
      setStoredIndex(index);
      setResult(response);
      onSimulated?.(response);
    } catch (err) {
      if (alive.current) setError(err?.message || 'Không giả lập được trạng thái GHN.');
    } finally {
      if (alive.current) setRunning('');
    }
  };

  return (
    <div
      data-testid={testId}
      className="rounded-2xl border-2 border-dashed border-[#F79009] bg-[#FFFAEB] p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#B54708]">{title}</h3>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white text-[#B54708] border border-[#FEDF89]">
          Chỉ dùng khi demo
        </span>
      </div>
      <p className="text-xs text-[#7A2E0E] leading-relaxed">
        Môi trường test của GHN không có shipper thật. Bấm để gửi trạng thái {trackingLabel}{' '}
        <strong className="font-mono">{trackingCode}</strong> giống như GHN gọi về hệ thống.
      </p>

      <div className="flex flex-wrap gap-2">
        {steps.map((step, index) => {
          const done = isDone(index);
          return (
            <Button
              key={step.status}
              type="button"
              variant={step.primary ? 'primary' : 'outline'}
              loading={running === step.status}
              disabled={done || Boolean(running)}
              aria-pressed={done}
              title={done ? 'Đã gửi trạng thái này' : undefined}
              onClick={() => simulate(step.status, index)}
              className={`text-xs font-bold ${done ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {done ? `✓ ${step.label}` : step.label}
            </Button>
          );
        })}
      </div>

      {result && !error && (
        <p role="status" className="text-xs font-semibold text-[#067647] bg-[#ECFDF3] border border-[#ABEFC6] rounded-xl px-3 py-2">
          Đã gửi “{result.ghnStatusLabel || result.ghnStatus}”. Người mua sẽ thấy cập nhật trên app.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-semibold text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-xl px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
}
