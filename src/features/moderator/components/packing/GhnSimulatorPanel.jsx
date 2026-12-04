import React, { useEffect, useRef, useState } from "react";
import { Button } from "../../../../components/common/index.js";
import { GHN_SIMULATOR_STEPS, ghnSimulatorService } from "../../services/ghnSimulatorApi.js";

const IN_TRANSIT = ['PACKED', 'SHIPPING'];

/**
 * Khung "Giả lập GHN" cho buổi demo: mỗi nút gửi về BE đúng dữ liệu GHN sẽ gửi qua webhook,
 * nên đơn đổi trạng thái, người mua nhận thông báo và thấy hành trình trên app như khi giao thật.
 * Chỉ hiện khi BE bật APP_DEMO_GHN_SIMULATOR và đơn đã có mã vận đơn, đang ở bước vận chuyển.
 */
export function GhnSimulatorPanel({ order, onSimulated }) {
  const [enabled, setEnabled] = useState(false);
  const [running, setRunning] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    ghnSimulatorService.isEnabled().then((value) => {
      if (alive.current) setEnabled(value);
    });
    return () => { alive.current = false; };
  }, []);

  const orderId = order?.id || order?.orderId;
  const inTransit = IN_TRANSIT.includes(order?.status);
  if (!enabled || !orderId || !order?.ghnTrackingCode || (!inTransit && !result)) return null;

  const simulate = async (status) => {
    if (running) return;
    setRunning(status);
    setError('');
    try {
      const response = await ghnSimulatorService.simulate(orderId, status);
      if (!alive.current) return;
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
      data-testid="ghn-simulator-panel"
      className="rounded-2xl border-2 border-dashed border-[#F79009] bg-[#FFFAEB] p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#B54708]">Giả lập GHN</h3>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white text-[#B54708] border border-[#FEDF89]">
          Chỉ dùng khi demo
        </span>
      </div>
      <p className="text-xs text-[#7A2E0E] leading-relaxed">
        Môi trường test của GHN không có shipper thật. Bấm để gửi trạng thái vận đơn{' '}
        <strong className="font-mono">{order.ghnTrackingCode}</strong> giống như GHN gọi về hệ thống.
      </p>

      {inTransit && (
        <div className="flex flex-wrap gap-2">
          {GHN_SIMULATOR_STEPS.map((step) => (
            <Button
              key={step.status}
              type="button"
              variant={step.status === 'delivered' ? 'primary' : 'outline'}
              loading={running === step.status}
              disabled={Boolean(running)}
              onClick={() => simulate(step.status)}
              className="text-xs font-bold"
            >
              {step.label}
            </Button>
          ))}
        </div>
      )}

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
