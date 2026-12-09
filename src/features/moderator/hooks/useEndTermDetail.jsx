import React, { useState, useMemo } from "react";

import { endTermService } from "../services/warehouseApi.js";
import { orgVerificationService } from "../services/orgVerificationApi.js";
import { phase2Contract, isFixtureMode } from "../config/warehouseContract.js";
import { STATIC_STALE_TIME_MS, usePhase2, useResource } from "./warehouseHooks.jsx";
import { useDebouncedSearch } from "../../../hooks/useDebouncedSearch.js";
import { validateCharityOrganization, canTransferUnclaimed, normalizeUnclaimedItem } from "../models/warehouseModel.js";

import { packingService } from "../services/packingApi.js";
import { handoverPayload } from "../models/packingModel.js";
import { operationReady } from "../config/packingContract.js";

export function useEndTermDetail({ sku, listItem = null, onClose, onChanged }) {
  const { identity, scope } = usePhase2();
  const [now, setNow] = useState(Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const resource = useResource((options) => endTermService.read(sku, options), [sku]);
  const enums = useResource(
    async () =>
      isFixtureMode
        ? (await import('../fixtures/warehouseFixtures.js')).fixtureOptions
        : phase2Contract.options,
    [],
    { cacheKey: 'enums:warehouse', staleTime: STATIC_STALE_TIME_MS },
  );

  const [price, setPrice] = useState('');
  const [term, setTerm] = useState('');
  const [orgSearch, setOrgSearch] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [selectedOrgSnapshot, setSelectedOrgSnapshot] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [receiptId, setReceiptId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const rawData = resource.data;
  const listUnclaimedReason = listItem?.unclaimedReason ?? null;
  const listUnclaimedOrderNo = listItem?.unclaimedOrderNo ?? null;
  const data = useMemo(() => {
    if (!rawData) return null;
    return normalizeUnclaimedItem({
      ...rawData,
      ...(rawData.unclaimedReason == null && listUnclaimedReason
        ? { unclaimedReason: listUnclaimedReason }
        : {}),
      ...(rawData.unclaimedOrderNo == null && listUnclaimedOrderNo
        ? { unclaimedOrderNo: listUnclaimedOrderNo }
        : {}),
    });
  }, [rawData, listUnclaimedReason, listUnclaimedOrderNo]);

  const isDonated = data?.status === 'DONATED';
  const showTransfer = canTransferUnclaimed(data) && !isDonated;

  const { debouncedQuery: debouncedOrgSearch } = useDebouncedSearch(orgSearch, { delay: 350, minLength: 1 });
  const verifiedOrgsResource = useResource(
    async (options) => {
      const res = await orgVerificationService.getExistingOrganizations(
        {
          ...(debouncedOrgSearch ? { search: debouncedOrgSearch } : {}),
          page: 0,
          size: 20,
        },
        options,
      );
      const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      return list
        .filter((org) => {
          const status = String(org?.status || org?.accountStatus || '').toUpperCase();
          const verification = String(org?.verificationStatus || '').toUpperCase();
          return status !== 'BANNED' && (!verification || verification === 'VERIFIED');
        })
        .map((org) => ({
          ...org,
          id: String(org.id || org.accountId || org.organizationId || ''),
          displayName: org.displayName || org.legalName || org.name || 'Tổ chức từ thiện',
        }))
        .filter((org) => Boolean(org.id));
    },
    [debouncedOrgSearch, showTransfer],
    {
      enabled: showTransfer,
      cacheKey: debouncedOrgSearch ? null : 'verifications:verified-orgs:picker',
    },
  );

  const verifiedOrganizations = Array.isArray(verifiedOrgsResource.data) ? verifiedOrgsResource.data : [];
  const selectedOrganization = useMemo(() => {
    if (!selectedOrgId) return null;
    const fromList = verifiedOrganizations.find((org) => org.id === selectedOrgId);
    if (fromList) return fromList;
    if (selectedOrgSnapshot?.id === selectedOrgId) return selectedOrgSnapshot;
    return null;
  }, [selectedOrgId, verifiedOrganizations, selectedOrgSnapshot]);

  const handleSelectOrganization = (nextId) => {
    setSelectedOrgId(nextId);
    const match = verifiedOrganizations.find((org) => org.id === nextId) || null;
    setSelectedOrgSnapshot(match);
  };

  const selectedOrgName = selectedOrganization?.displayName || '';

  const identified = isFixtureMode
    ? !!identity && identity.memberId === data?.memberId
    : operationReady('handover') && !!handoverPayload(data, identity, scope, now);

  const success = (result) => {
    if (result?.receiptId) setReceiptId(result.receiptId);
    if (confirm === 'TRANSFER') {
      setFeedback({
        type: 'success',
        message: `Đã chuyển giao thành công sản phẩm Mã hàng hóa ${sku} cho tổ chức "${selectedOrgName || 'đã chọn'}". Trạng thái sản phẩm đổi sang Đã quyên góp.`,
      });
    }
    setConfirm(null);
    onChanged();
    window.dispatchEvent(new Event('warehouse:changed'));
  };

  const organizationValidation = useMemo(
    () => validateCharityOrganization(selectedOrganization || selectedOrgId),
    [selectedOrganization, selectedOrgId],
  );

  const run = () => {
    if (!data) return;
    if (confirm === 'HANDOVER' && !identified) return;
    if (confirm === 'TRANSFER' && !organizationValidation.valid) return;

    const action =
      confirm === 'HANDOVER'
        ? (options) =>
            isFixtureMode
              ? endTermService.handover(sku, { identityToken: identity.identityToken }, options)
              : packingService.handover(data, identity, options)
        : confirm === 'RE_CONSIGN'
          ? (options) =>
              endTermService.reconsign(
                sku,
                { agreedPrice: Number(price), termLengthDays: Number(term) },
                options,
              )
          : (options) => endTermService.transfer(sku, { organizationId: selectedOrgId }, options);

    resource.mutate(action, { onSuccess: success });
  };

  return {
    resource,
    feedback,
    setFeedback,
    data,
    isDonated,
    showTransfer,
    partner: selectedOrgName,
    selectedOrgId,
    selectedOrganization,
    setSelectedOrgId: handleSelectOrganization,
    orgSearch,
    setOrgSearch,
    verifiedOrganizations,
    verifiedOrgsResource,
    organizationValidation,
    setConfirm,
    identified,
    price,
    setPrice,
    term,
    setTerm,
    enums,
    receiptId,
    confirm,
    run,
    sections: {
      EndTermTransferPanel: {
        selectedOrgId,
        selectedOrganization,
        onSelectOrganization: handleSelectOrganization,
        orgSearch,
        setOrgSearch,
        verifiedOrganizations,
        verifiedOrgsResource,
        organizationValidation,
        resource,
        setConfirm,
      },
      EndTermReconsignPanel: { sku, price, setPrice, resource, term, setTerm, enums, setConfirm },
    },
  };
}
