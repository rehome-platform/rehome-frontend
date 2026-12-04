import React from "react";
import { GhnSimulatorBox } from "../GhnSimulatorBox.jsx";
import {
  RETURN_PICKUP_STEPS,
  SHIP_BACK_STEPS,
  ghnSimulatorService,
} from "../../services/ghnSimulatorApi.js";

const PICKUP_IN_TRANSIT = ['APPROVED', 'SHIPPED_BACK'];

/** Hàng trả người mua gửi về điểm ký gửi (mã thu hồi GHN). */
export function ReturnPickupGhnSimulator({ item, onSimulated }) {
  const rawStatus = String(item?.rawStatus || '').toUpperCase();
  return (
    <GhnSimulatorBox
      testId="ghn-simulator-return-pickup"
      title="Giả lập GHN · Hàng trả về điểm ký gửi"
      trackingLabel="mã thu hồi"
      storageKey={item?.id ? `ghn-simulator:done:return-pickup:${item.id}` : ''}
      trackingCode={item?.ghnReturnTrackingCode}
      active={PICKUP_IN_TRANSIT.includes(rawStatus)}
      // Người mua đã tự xác nhận bàn giao (SHIPPED_BACK) → bước "đã lấy hàng" coi như xong
      minDoneIndex={rawStatus === 'SHIPPED_BACK' ? 0 : -1}
      steps={RETURN_PICKUP_STEPS}
      run={(status) => ghnSimulatorService.simulateReturnPickup(item.id, status)}
      onSimulated={onSimulated}
    />
  );
}

/** Gửi lại hàng trả không hợp lệ cho người mua. */
export function ReturnShipBackGhnSimulator({ item, onSimulated }) {
  const rawStatus = String(item?.rawStatus || item?.status || '').toUpperCase();
  const shipBackStatus = String(item?.shipBackStatus || '').toUpperCase();
  return (
    <GhnSimulatorBox
      testId="ghn-simulator-ship-back"
      title="Giả lập GHN · Gửi lại hàng trả cho người mua"
      trackingLabel="vận đơn gửi lại"
      storageKey={item?.id ? `ghn-simulator:done:ship-back:${item.id}` : ''}
      trackingCode={item?.shipBackTrackingCode}
      active={rawStatus === 'INVALID' && shipBackStatus === 'SHIPPING'}
      exclusive
      steps={SHIP_BACK_STEPS}
      run={(status) => ghnSimulatorService.simulateReturnShipBack(item.id, status)}
      onSimulated={onSimulated}
    />
  );
}

/** Cả hai khung; mỗi khung tự ẩn khi không có vận đơn tương ứng. */
export function ReturnGhnSimulatorPanels({ item, onSimulated }) {
  return (
    <>
      <ReturnPickupGhnSimulator item={item} onSimulated={onSimulated} />
      <ReturnShipBackGhnSimulator item={item} onSimulated={onSimulated} />
    </>
  );
}
