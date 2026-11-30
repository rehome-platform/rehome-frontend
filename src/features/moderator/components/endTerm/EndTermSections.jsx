import React from "react";
import { Link } from "react-router-dom";

import Button from "../../../../components/common/Button.jsx";
import Modal from "../../../../components/common/Modal.jsx";

import { validMoney } from "../../models/warehouseModel.js";
import { Field, Status, ResourceState, date, money } from "../WarehouseUi.jsx";

import { CHARITY_PARTNER_SUGGESTIONS } from '../../pages/EndOfTermPage.config.js';

const END_OF_TERM_DECISION_LABELS = {
  TAKE_BACK: 'Nhận lại tại điểm ký gửi',
  RE_CONSIGN: 'Ký gửi lại kỳ mới',
  UNCLAIMED: 'Quá hạn nhận lại (vô thừa nhận)',
  DONATE: 'Quyên góp từ thiện',
  DONATED: 'Đã quyên góp từ thiện',
};

export function EndTermConfirmDialog({ confirm, resource, setConfirm, sku, price, data, partner, run }) {
  return (
    <Modal
      isOpen={!!confirm}
      onClose={() => {
        if (!resource.busy) setConfirm(null);
      }}
      title={
        confirm === 'TRANSFER'
          ? 'Xác nhận chuyển giao từ thiện'
          : confirm === 'HANDOVER'
            ? 'Xác nhận bàn giao tại quầy'
            : 'Xác nhận ký gửi lại'
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-text leading-relaxed">
          {confirm === 'HANDOVER'
            ? `Xác nhận đã bàn giao đúng sản phẩm ${sku} cho Member đã đối chiếu danh tính?`
            : confirm === 'RE_CONSIGN'
              ? `Tạo biên nhận mới cho Mã hàng hóa ${sku} với giá ${money(Number(price))}?`
              : `Xác nhận chuyển giao sản phẩm Mã hàng hóa ${sku} (${data?.name}) cho tổ chức từ thiện "${partner.trim()}"? Thao tác này sẽ đổi trạng thái sản phẩm sang Đã quyên góp và lưu vào nhật ký hệ thống.`}
        </p>
        <ResourceState resource={resource} />
        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="outline"
            disabled={resource.busy}
            onClick={() => setConfirm(null)}
          >
            Hủy
          </Button>
          <Button
            loading={resource.busy}
            variant={confirm === 'TRANSFER' ? 'danger' : 'primary'}
            onClick={run}
          >
            Xác nhận
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function EndTermReconsignPanel({ sku, price, setPrice, resource, term, setTerm, enums, setConfirm }) {
  return (
    <div className="space-y-3 rounded-xl border border-neutral p-4 bg-background">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-text">Tái ký gửi lại cuối kỳ</h3>
        <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 bg-[#006B2C] text-white rounded">
          HẾT KỲ 3
        </span>
      </div>
      <p className="text-xs text-textSecondary leading-relaxed">
        Sản phẩm đã hết hạn 3 kỳ (90 ngày). Member đã lựa chọn phương án ký gửi lại với mức giá mới. Moderator cần đàm phán giá thị trường và gửi đề xuất cho Member duyệt.
      </p>
      <div className="pt-1">
        <Link to={`/moderator/inventory/${encodeURIComponent(sku)}/re-consign`}>
          <Button variant="primary" className="text-xs py-2 px-4 font-bold bg-[#006B2C] hover:bg-[#005523]">
            Mở màn hình đàm phán giá mới →
          </Button>
        </Link>
      </div>
    </div>
  );
}

export function EndTermTransferPanel({ partner, setPartner, partnerValidation, resource, setConfirm }) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
      <h3 className="font-semibold text-amber-900">Chuyển giao cho tổ chức từ thiện</h3>
      <p className="text-xs text-textSecondary">
        Sản phẩm đã ở trạng thái vô thừa nhận sau khi quá hạn xử lý. Vui lòng nhập tên đối tác từ thiện tiếp nhận để chuyển trạng thái sang <span className="font-semibold text-text">Đã quyên góp</span>.
      </p>
    
      <Field
        label="Tên tổ chức đối tác nhận chuyển giao"
        value={partner}
        placeholder="VD: Quỹ Tình Thương TP.HCM, Mái Ấm Hy Vọng..."
        onChange={(event) => setPartner(event.target.value)}
        error={partner && !partnerValidation.valid ? partnerValidation.message : resource.error?.fields?.partnerOrganizationName}
      />
    
      {/* Gợi ý tên đối tác phổ biến */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-xs text-textSecondary">Gợi ý nhanh:</span>
        {CHARITY_PARTNER_SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="text-xs bg-white hover:bg-[#F6F9F4] hover:border-[#006B2C] px-2.5 py-1 rounded-xl border border-neutral transition-colors text-text"
            onClick={() => setPartner(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
    
      <div className="pt-2">
        <Button
          variant="danger"
          disabled={!partnerValidation.valid}
          onClick={() => setConfirm('TRANSFER')}
        >
          Chuyển giao hàng vô thừa nhận
        </Button>
      </div>
    </div>
  );
}

export function EndTermProductSummary({ data }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-background p-4 rounded-xl border border-neutral">
      <div>
        <p className="text-xs text-textSecondary uppercase font-medium">Tên sản phẩm</p>
        <p className="font-semibold text-text">{data.name}</p>
      </div>
      <div>
        <p className="text-xs text-textSecondary uppercase font-medium">Trạng thái điểm ký gửi</p>
        <div className="mt-1">
          <Status>{data.status}</Status>
        </div>
      </div>
      <div>
        <p className="text-xs text-textSecondary uppercase font-medium">Giá thỏa thuận / Niêm yết</p>
        <p className="font-semibold text-text">{money(data.agreedPrice || data.currentPrice)}</p>
      </div>
      {data.deadline && (
        <div>
          <p className="text-xs text-textSecondary uppercase font-medium">Hạn xử lý</p>
          <p className="text-sm text-text">{date(data.deadline)}</p>
        </div>
      )}
      {data.decision && (
        <div>
          <p className="text-xs text-textSecondary uppercase font-medium">Quyết định ban đầu</p>
          <p className="text-sm text-text">
            {END_OF_TERM_DECISION_LABELS[String(data.decision).trim().toUpperCase()] || data.decision}
          </p>
        </div>
      )}
    </div>
  );
}
