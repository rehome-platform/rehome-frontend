import React from "react";
import { GhnSimulatorBox } from "../GhnSimulatorBox.jsx";
import { GHN_SIMULATOR_STEPS, ghnSimulatorService } from "../../services/ghnSimulatorApi.js";

const IN_TRANSIT = ['PACKED', 'SHIPPING'];

/**
 * Giả lập GHN cho đơn mua (kho → người mua): đơn đổi trạng thái, người mua nhận thông báo
 * và thấy hành trình trên app như khi giao thật.
 */
export function GhnSimulatorPanel({ order, onSimulated }) {
  const orderId = order?.id || order?.orderId;
  return (
    <GhnSimulatorBox
      storageKey={orderId ? `ghn-simulator:done:${orderId}` : ''}
      trackingCode={order?.ghnTrackingCode}
      active={IN_TRANSIT.includes(order?.status)}
      steps={GHN_SIMULATOR_STEPS}
      run={(status) => ghnSimulatorService.simulate(orderId, status)}
      onSimulated={onSimulated}
    />
  );
}
