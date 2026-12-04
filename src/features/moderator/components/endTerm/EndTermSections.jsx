import React from "react";
import { Link } from "react-router-dom";

import Button from "../../../../components/common/Button.jsx";
import Modal from "../../../../components/common/Modal.jsx";

import {
  formatUnclaimedSourceLabel,
  isInvalidReturnUnclaimed,
  validMoney,
} from "../../models/warehouseModel.js";
import { Field, Status, ResourceState, date, money } from "../WarehouseUi.jsx";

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
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Tái ký gửi lại cuối kỳ</h3>
        <span className="text-[11px] font-semibold tracking-wider px-2 py-0.5 bg-[#006B2C] text-white rounded-md">
          HẾT KỲ 3
        </span>
      </div>
      <p className="text-xs text-textSecondary leading-relaxed">
        Sản phẩm đã hết hạn 3 kỳ (90 ngày). Member đã lựa chọn phương án ký gửi lại với mức giá mới. Moderator cần đàm phán giá thị trường và gửi đề xuất cho Member duyệt.
      </p>
      <div className="pt-1">
        <Link to={`/moderator/inventory/${encodeURIComponent(sku)}/re-consign`}>
          <Button variant="primary" size="sm">
            Mở màn hình đàm phán giá mới →
          </Button>
        </Link>
      </div>
    </div>
  );
}

export function EndTermTransferPanel({
  selectedOrgId,
  selectedOrganization,
  onSelectOrganization,
  orgSearch,
  setOrgSearch,
  verifiedOrganizations = [],
  verifiedOrgsResource,
  organizationValidation,
  resource,
  setConfirm,
}) {
  const options = React.useMemo(() => {
    if (
      selectedOrganization &&
      !verifiedOrganizations.some((org) => org.id === selectedOrganization.id)
    ) {
      return [selectedOrganization, ...verifiedOrganizations];
    }
    return verifiedOrganizations;
  }, [verifiedOrganizations, selectedOrganization]);

  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
      <h3 className="text-sm font-semibold text-amber-900">Chuyển giao cho tổ chức từ thiện</h3>
      <p className="text-xs text-textSecondary">
        Sản phẩm đã ở trạng thái vô thừa nhận sau khi quá hạn xử lý. Chọn một tổ chức từ thiện đã xác minh để chuyển trạng thái sang{' '}
        <span className="font-semibold text-text">Đã quyên góp</span>.
      </p>

      <Field
        label="Tìm tổ chức đã xác minh"
        value={orgSearch}
        placeholder="Nhập tên tổ chức để lọc danh sách..."
        onChange={(event) => setOrgSearch(event.target.value)}
      />

      <Field
        label="Tổ chức từ thiện nhận chuyển giao"
        error={
          resource?.error?.fields?.organizationId ||
          (verifiedOrgsResource?.error ? 'Không tải được danh sách tổ chức đã xác minh.' : null)
        }
      >
        <select
          aria-label="Tổ chức từ thiện nhận chuyển giao"
          value={selectedOrgId}
          disabled={verifiedOrgsResource?.loading && options.length === 0}
          onChange={(event) => onSelectOrganization(event.target.value)}
          className="text-sm font-medium text-text"
        >
          <option value="">
            {verifiedOrgsResource?.loading
              ? 'Đang tải danh sách tổ chức đã xác minh...'
              : options.length === 0
                ? 'Không có tổ chức đã xác minh phù hợp'
                : 'Chọn tổ chức từ thiện đã xác minh'}
          </option>
          {options.map((org) => (
            <option key={org.id} value={org.id}>
              {org.displayName}
              {org.operationScope ? ` · ${org.operationScope}` : ''}
            </option>
          ))}
        </select>
      </Field>

      {selectedOrganization && (
        <div className="rounded-xl border border-neutral bg-white p-3 text-xs space-y-1">
          <p className="font-bold text-text">{selectedOrganization.displayName}</p>
          {selectedOrganization.orgType && (
            <p className="text-textSecondary">Loại hình: {selectedOrganization.orgType}</p>
          )}
          {selectedOrganization.donationPointAddress && (
            <p className="text-textSecondary">Điểm tiếp nhận: {selectedOrganization.donationPointAddress}</p>
          )}
        </div>
      )}

      <div className="pt-2">
        <Button
          variant="danger"
          disabled={!organizationValidation?.valid || resource?.busy}
          onClick={() => setConfirm('TRANSFER')}
        >
          Chuyển giao hàng vô thừa nhận
        </Button>
      </div>
    </div>
  );
}

export function EndTermProductSummary({ data }) {
  const unclaimedSourceLabel = formatUnclaimedSourceLabel(data);
  const hideInitialDecision = isInvalidReturnUnclaimed(data);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-background p-4 rounded-xl border border-neutral">
      <div>
        <p className="text-xs text-textSecondary font-medium">Tên sản phẩm</p>
        <p className="mt-1 text-sm font-semibold text-text">{data.name}</p>
      </div>
      <div>
        <p className="text-xs text-textSecondary font-medium">Trạng thái điểm ký gửi</p>
        <div className="mt-1">
          <Status>{data.status}</Status>
        </div>
      </div>
      <div>
        <p className="text-xs text-textSecondary font-medium">Giá thỏa thuận / Niêm yết</p>
        <p className="mt-1 text-sm font-semibold text-text tabular-nums">
          {money(data.agreedPrice || data.currentPrice)}
        </p>
      </div>
      {data.deadline && (
        <div>
          <p className="text-xs text-textSecondary font-medium">Hạn xử lý</p>
          <p className="mt-1 text-sm font-medium text-text">{date(data.deadline)}</p>
        </div>
      )}
      {data.decision && !hideInitialDecision && (
        <div>
          <p className="text-xs text-textSecondary font-medium">Quyết định ban đầu</p>
          <p className="mt-1 text-sm font-medium text-text">
            {END_OF_TERM_DECISION_LABELS[String(data.decision).trim().toUpperCase()] || data.decision}
          </p>
        </div>
      )}
      {unclaimedSourceLabel && (
        <div className="md:col-span-2" data-testid="endterm-unclaimed-source">
          <p className="text-xs text-textSecondary font-medium">Nguồn vô thừa nhận</p>
          <p className="mt-1 text-sm font-medium text-text">{unclaimedSourceLabel}</p>
        </div>
      )}
    </div>
  );
}
