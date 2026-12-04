// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  canCompleteInspection,
  canStockIn,
  canTransferUnclaimed,
  extractReceiptId,
  filterCatalogItems,
  filterUnclaimedItems,
  formatUnclaimedSourceLabel,
  isInvalidReturnUnclaimed,
  normalizeUnclaimedReason,
  UNCLAIMED_REASON,
  formatTryOnSlot,
  listItems,
  lookupParams,
  normalizeConsignmentForm,
  normalizeError,
  normalizeMemberTasks,
  normalizeProductResponse,
  normalizeUnclaimedItem,
  ownsClaim,
  resolveInventoryTermAndRates,
  safeDocumentUrl,
  SUPPORTED_TRYON_SLOTS,
  TRYON_SLOT_CONFIG,
  unwrap,
  validateCatalogInput,
  validatePartnerName,
  validMoney,
} from '../../../src/features/moderator/models/warehouseModel.js';

describe('Phase 2 boundary rules', () => {
  it('accepts empty 204 and both supported envelopes without losing false values', () => {
    expect(unwrap({ status: 204 })).toBeNull();
    expect(unwrap({ status: 200, data: { data: false } })).toBe(false);
    expect(unwrap({ status: 200, data: { result: [] } })).toEqual([]);
  });
  it.each(['0', '-1', '1', '500', '999', '1.5', '1e3', 'Infinity', '9007199254740992'])(
    'rejects invalid VND %s',
    (value) => expect(validMoney(value)).toBe(false),
  );
  it('accepts integer VND >= 1000 and gates stock-in on server confirmation and existing SKU', () => {
    expect(validMoney('1000')).toBe(true);
    expect(validMoney('250000')).toBe(true);
    expect(canStockIn({ confirmedAt: null })).toBe(false);
    expect(canStockIn({ confirmedAt: '2026-10-18', productSku: 'SKU' })).toBe(false);
    expect(canStockIn({ confirmedAt: '2026-10-18' })).toBe(true);
  });
  it('sends exactly one lookup input and distinguishes claims', () => {
    expect(lookupParams('phone', ' 0900000001 ')).toEqual({ phone: '0900000001' });
    expect(() => lookupParams('q', 'test')).toThrow();
    expect(ownsClaim({ claimedBy: 'other' }, 'me')).toBe(false);
    expect(ownsClaim({ claimedBy: 'me' }, 'me')).toBe(true);
    expect(ownsClaim({ claimedBy: 'MOD-001' }, 'mod-001')).toBe(true);
    expect(ownsClaim({ claimedBy: { id: 'mod-001' } }, 'MOD-001')).toBe(true);
    expect(ownsClaim({ claimedBy: { accountId: 'mod-002' } }, 'mod-002')).toBe(true);
    expect(ownsClaim(null, 'me')).toBe(false);
    expect(ownsClaim({ claimedBy: null }, 'me')).toBe(false);
    expect(ownsClaim({ claimedBy: 'me' }, null)).toBe(false);
  });
  it('preserves field errors and rejects executable document links', () => {
    const error = normalizeError({
      response: { status: 422, data: { code: 'INVALID', fieldErrors: { name: 'Required' } } },
    });
    expect(error.fields.name).toBe('Required');
    expect(error.code).toBe('INVALID');
    expect(safeDocumentUrl('javascript:alert(1)')).toBeNull();
    expect(safeDocumentUrl('https://example.test/receipt.pdf')).toBe(
      'https://example.test/receipt.pdf',
    );
  });
  it('normalizes member tasks and flattens task groups with listItems', () => {
    expect(normalizeMemberTasks(null)).toEqual({
      pendingForms: [],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
      pendingInvalidReturns: [],
      pendingDegradedItems: [],
      actionableCount: 0,
      totalCount: 0,
    });
    const legacyArray = [{ formId: 'f1', name: 'Áo thun', status: 'PENDING' }];
    expect(normalizeMemberTasks(legacyArray)).toEqual({
      pendingForms: [{ formId: 'f1', id: 'f1', name: 'Áo thun', productName: 'Áo thun', status: 'PENDING' }],
      pendingWithdrawals: [],
      pendingEndOfTerm: [],
      pendingInvalidReturns: [],
      pendingDegradedItems: [],
      actionableCount: 1,
      totalCount: 1,
    });
    const backendData = {
      pendingForms: [{ id: 'f2', productName: 'Váy', desiredPrice: 200000, status: 'APPROVED' }],
      pendingWithdrawals: [{ id: 'w1', productId: 'Q7-AK-001', productName: 'Áo khoác', feeCharged: 50000 }],
      pendingEndOfTerm: [{ id: 'e1', productId: 'Q7-DM-002', productName: 'Đầm dạ hội' }],
    };
    const normalized = normalizeMemberTasks(backendData);
    expect(normalized.actionableCount).toBe(3);
    expect(normalized.totalCount).toBe(3);
    expect(normalized.pendingForms[0].formId).toBe('f2');
    expect(normalized.pendingWithdrawals[0].refId).toBe('w1');
    expect(normalized.pendingEndOfTerm[0].refId).toBe('e1');
    expect(listItems(backendData)).toHaveLength(3);
  });
  it('normalizes consignment form and derives allowedActions based on status', () => {
    expect(normalizeConsignmentForm(null)).toBeNull();
    const pending = normalizeConsignmentForm({ id: 'form-1', productName: 'Áo gió', status: 'PENDING' }, 'mod-1');
    expect(pending.name).toBe('Áo gió');
    expect(pending.allowedActions).toEqual(['APPROVE', 'REJECT']);
    expect(pending.claimedBy).toBeNull();
    expect(normalizeConsignmentForm({ id: 'assigned', claimedBy: 'mod-2' }, 'mod-1').claimedBy).toBe('mod-2');

    const approved = normalizeConsignmentForm({ id: 'form-2', status: 'APPROVED', bringInDeadline: '2026-11-01' });
    expect(approved.allowedActions).toEqual(['START_INSPECTION']);
    expect(approved.bringDeadline).toBe('2026-11-01');

    const inspecting = normalizeConsignmentForm({ id: 'form-3', status: 'INSPECTING', photoUrls: ['https://img.test/1.jpg'] });
    expect(inspecting.allowedActions).toEqual(['COMPLETE_INSPECTION', 'RETURN_ONSITE']);
    expect(inspecting.photos).toEqual([{ url: 'https://img.test/1.jpg' }]);

    const rejected = normalizeConsignmentForm({ id: 'form-4', status: 'REJECTED' });
    expect(rejected.allowedActions).toEqual([]);
  });
  it('validates canCompleteInspection conditions accurately', () => {
    const checklist6 = { 0: true, 1: true, 2: true, 3: true, 4: true, 5: true };
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '850000', term: '30', conditionNote: 'Hàng tốt' })).toBe(true);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '1000', term: '30', conditionNote: 'Hàng tốt' })).toBe(true);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '999', term: '30', conditionNote: 'Hàng tốt' })).toBe(false);
    expect(canCompleteInspection({ checklist: { ...checklist6, 5: false }, totalRequired: 6, price: '850000', term: '30', conditionNote: 'Hàng tốt' })).toBe(false);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '0', term: '30', conditionNote: 'Hàng tốt' })).toBe(false);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '-100', term: '30', conditionNote: 'Hàng tốt' })).toBe(false);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '850000', term: '', conditionNote: 'Hàng tốt' })).toBe(false);
    expect(canCompleteInspection({ checklist: checklist6, totalRequired: 6, price: '850000', term: '30', conditionNote: '   ' })).toBe(false);
  });
  it('extracts receipt ID and normalizes product response safely', () => {
    expect(extractReceiptId(null)).toBeNull();
    expect(extractReceiptId({ receiptId: 'rc-1' })).toBe('rc-1');
    expect(extractReceiptId({ id: 'rc-2' })).toBe('rc-2');
    expect(extractReceiptId({ id: 'rc-3', receiptId: 'rc-4' })).toBe('rc-4');

    expect(canStockIn({ confirmedAt: '2026-10-18', sku: 'EXISTING-SKU' })).toBe(false);
    expect(canStockIn({ confirmedAt: '2026-10-18', productSku: 'EXISTING-SKU' })).toBe(false);
    expect(canStockIn({ confirmedAt: '2026-10-18' })).toBe(true);

    expect(normalizeProductResponse(null)).toBeNull();
    const created = normalizeProductResponse({ id: 'Q7-AO-000001', name: 'Áo lụa', status: 'ON_SALE' });
    expect(created.sku).toBe('Q7-AO-000001');
    expect(created.id).toBe('Q7-AO-000001');
    expect(created.name).toBe('Áo lụa');
    expect(created.status).toBe('ON_SALE');
  });

  it('resolveInventoryTermAndRates prefers product snapshot rates, then effective config, then defaults', () => {
    const fromProduct = resolveInventoryTermAndRates(
      {
        currentTerm: 2,
        daysIntoTerm: 14,
        termLengthDays: 45,
        commissionRateTerm1: 0.05,
        commissionRateTerm2: 0.1,
        commissionRateTerm3: 0.15,
        agreedPrice: 500000,
        floorPriceRatio: 0.3,
      },
      { termLengthDays: 20, commissionTerm2: 18, floorPricePercent: 40 },
    );
    expect(fromProduct).toMatchObject({
      currentTerm: 2,
      daysIntoTerm: 14,
      termLengthDays: 45,
      commissionPercent: 10,
      floorPrice: 150000,
    });

    const fromEffectiveConfig = resolveInventoryTermAndRates(
      { currentTerm: 1, daysIntoTerm: 3, agreedPrice: 500000 },
      { termLengthDays: 25, commissionTerm1: 5, commissionTerm2: 10, commissionTerm3: 15, floorPricePercent: 30 },
    );
    expect(fromEffectiveConfig).toMatchObject({
      currentTerm: 1,
      daysIntoTerm: 3,
      termLengthDays: 25,
      commissionPercent: 5,
      floorPrice: 150000,
    });

    const fromDefaults = resolveInventoryTermAndRates({ currentTerm: 3 }, null);
    expect(fromDefaults).toMatchObject({
      currentTerm: 3,
      daysIntoTerm: 1,
      termLengthDays: 30,
      commissionPercent: 20,
      floorPrice: null,
    });
  });

  describe('Task 7: Category & Brand models and helpers', () => {
    it('formatTryOnSlot: maps slots to localized labels and badges', () => {
      expect(formatTryOnSlot(null).label).toBe('Không xác định');
      expect(formatTryOnSlot('').label).toBe('Không xác định');

      const top = formatTryOnSlot('TOP');
      expect(top.code).toBe('TOP');
      expect(top.label).toBe('Áo');
      expect(top.badgeClass).toContain('bg-[#EFF8FF]');

      const bottom = formatTryOnSlot('bottom');
      expect(bottom.code).toBe('BOTTOM');
      expect(bottom.label).toBe('Quần / Váy');
      expect(bottom.badgeClass).toContain('bg-[#F4F3FF]');

      const dress = formatTryOnSlot('DRESS');
      expect(dress.code).toBe('DRESS');
      expect(dress.label).toBe('Đầm / Liền thân');
      expect(dress.badgeClass).toContain('bg-[#FFFAEB]');

      const custom = formatTryOnSlot('CUSTOM_SLOT');
      expect(custom.label).toBe('Slot CUSTOM_SLOT');
    });

    it('validateCatalogInput: validates Category name and tryonSlot', () => {
      // Empty name
      expect(validateCatalogInput('category', { name: '', tryonSlot: 'TOP' }).valid).toBe(false);
      expect(validateCatalogInput('category', { name: '   ', tryonSlot: 'TOP' }).valid).toBe(false);

      // Name too long
      expect(validateCatalogInput('category', { name: 'A'.repeat(256), tryonSlot: 'TOP' }).valid).toBe(false);

      // Invalid or empty tryonSlot
      expect(validateCatalogInput('category', { name: 'Áo khoác', tryonSlot: '' }).valid).toBe(false);
      expect(validateCatalogInput('category', { name: 'Áo khoác', tryonSlot: 'INVALID' }).valid).toBe(false);

      // Valid category
      const res = validateCatalogInput('category', { name: '  Áo  khoác   dạ  ', tryonSlot: 'top' });
      expect(res.valid).toBe(true);
      expect(res.value).toEqual({ name: 'Áo khoác dạ', tryonSlot: 'TOP' });
    });

    it('validateCatalogInput: validates Brand name', () => {
      expect(validateCatalogInput('brand', { name: '' }).valid).toBe(false);
      expect(validateCatalogInput('brand', { name: '   ' }).valid).toBe(false);
      expect(validateCatalogInput('brand', { name: 'Z'.repeat(256) }).valid).toBe(false);

      const res = validateCatalogInput('brand', { name: '  Zara   Vietnam  ' });
      expect(res.valid).toBe(true);
      expect(res.value).toEqual({ name: 'Zara Vietnam' });
    });

    it('filterCatalogItems: filters categories and brands by keyword', () => {
      const list = [
        { id: '1', name: 'Áo khoác dạ', slot: 'TOP' },
        { id: '2', name: 'Quần jeans', slot: 'BOTTOM' },
        { id: '3', name: 'Đầm dạ hội', slot: 'DRESS' },
      ];

      expect(filterCatalogItems(list, '')).toHaveLength(3);
      expect(filterCatalogItems(list, 'khoác')).toHaveLength(1);
      expect(filterCatalogItems(list, 'khoác')[0].name).toBe('Áo khoác dạ');
      expect(filterCatalogItems(list, 'DRESS')).toHaveLength(1);
      expect(filterCatalogItems(list, 'nonexistent')).toHaveLength(0);
    });
  });

  describe('Task 9: Unclaimed products & Charity transfer model rules', () => {
    it('validatePartnerName: validates charity partner organization name', () => {
      expect(validatePartnerName(null).valid).toBe(false);
      expect(validatePartnerName(123).valid).toBe(false);
      expect(validatePartnerName('').valid).toBe(false);
      expect(validatePartnerName('   ').valid).toBe(false);
      expect(validatePartnerName('A'.repeat(256)).valid).toBe(false);

      const res = validatePartnerName('  Quỹ Tình Thương TP.HCM  ');
      expect(res.valid).toBe(true);
      expect(res.value).toBe('Quỹ Tình Thương TP.HCM');
    });

    it('canTransferUnclaimed: checks eligibility for charity transfer', () => {
      expect(canTransferUnclaimed(null)).toBe(false);
      expect(canTransferUnclaimed({ status: 'ON_SALE' })).toBe(false);
      expect(canTransferUnclaimed({ status: 'DONATED' })).toBe(false);
      expect(canTransferUnclaimed({ status: 'UNCLAIMED', allowedActions: ['HANDOVER'] })).toBe(false);

      expect(canTransferUnclaimed({ status: 'UNCLAIMED' })).toBe(true);
      expect(canTransferUnclaimed({ status: 'UNCLAIMED', allowedActions: ['TRANSFER'] })).toBe(true);
      expect(canTransferUnclaimed({ status: 'UNCLAIMED', allowedActions: ['TRANSFER', 'RE_CONSIGN'] })).toBe(true);
    });

    it('normalizeUnclaimedItem: formats raw product item into view model with defaults', () => {
      expect(normalizeUnclaimedItem(null)).toBeNull();

      const item = normalizeUnclaimedItem({
        id: 'SKU-001',
        name: 'Áo dạ tweed',
        shelfLocation: 'B2-01',
        status: 'UNCLAIMED',
      });

      expect(item).toMatchObject({
        id: 'SKU-001',
        sku: 'SKU-001',
        name: 'Áo dạ tweed',
        status: 'UNCLAIMED',
        allowedActions: ['TRANSFER'],
      });
      expect(item).not.toHaveProperty('shelfLocation');

      // Item missing optional fields
      const minimal = normalizeUnclaimedItem({ sku: 'SKU-002' });
      expect(minimal.name).toBe('Sản phẩm chưa đặt tên');
      expect(minimal).not.toHaveProperty('shelfLocation');
      expect(minimal.status).toBe('UNCLAIMED');
      expect(minimal.allowedActions).toEqual(['TRANSFER']);
    });

    it('filterUnclaimedItems: filters unclaimed products by SKU or name', () => {
      const items = [
        { sku: 'Q7-AK-001', name: 'Áo khoác dạ' },
        { sku: 'Q7-QJ-002', name: 'Quần jeans rách' },
        { sku: 'Q7-DH-003', name: 'Đầm hoa nhí' },
      ];

      expect(filterUnclaimedItems(items, '')).toHaveLength(3);
      expect(filterUnclaimedItems(items, '  ')).toHaveLength(3);
      expect(filterUnclaimedItems(items, 'ak-001')).toHaveLength(1);
      expect(filterUnclaimedItems(items, 'jeans')).toHaveLength(1);
      expect(filterUnclaimedItems(items, 'khong-ton-tai')).toHaveLength(0);
    });

    it('U66: formats unclaimed source labels by unclaimedReason and preserves legacy fallback', () => {
      expect(normalizeUnclaimedReason('end_of_term')).toBe(UNCLAIMED_REASON.END_OF_TERM);
      expect(normalizeUnclaimedReason('DEGRADED_NO_DECISION')).toBe(UNCLAIMED_REASON.DEGRADED_NO_DECISION);
      expect(normalizeUnclaimedReason('INVALID_RETURN_NOT_COLLECTED')).toBe(UNCLAIMED_REASON.INVALID_RETURN_NOT_COLLECTED);
      expect(normalizeUnclaimedReason('UNKNOWN_REASON')).toBeNull();
      expect(normalizeUnclaimedReason(null)).toBeNull();

      expect(
        formatUnclaimedSourceLabel({ status: 'UNCLAIMED', unclaimedReason: 'END_OF_TERM' }),
      ).toBe('Hết kỳ ký gửi, người ký gửi không nhận lại');

      expect(
        formatUnclaimedSourceLabel({ status: 'UNCLAIMED', unclaimedReason: 'DEGRADED_NO_DECISION' }),
      ).toBe('Hàng xuống cấp, người ký gửi không chọn phương án');

      expect(
        formatUnclaimedSourceLabel({
          status: 'UNCLAIMED',
          unclaimedReason: 'INVALID_RETURN_NOT_COLLECTED',
          unclaimedOrderNo: 'ORD-2026-0048',
        }),
      ).toBe('Hàng trả không hợp lệ, người mua không nhận lại · Đơn ORD-2026-0048');

      expect(
        formatUnclaimedSourceLabel({
          status: 'UNCLAIMED',
          unclaimedReason: 'INVALID_RETURN_NOT_COLLECTED',
        }),
      ).toBe('Hàng trả không hợp lệ, người mua không nhận lại');

      // Legacy data without unclaimedReason returns null so UI keeps current display
      expect(formatUnclaimedSourceLabel({ status: 'UNCLAIMED' })).toBeNull();
      expect(formatUnclaimedSourceLabel({ status: 'UNCLAIMED', unclaimedReason: '' })).toBeNull();
      expect(formatUnclaimedSourceLabel({ status: 'WAREHOUSE', unclaimedReason: 'END_OF_TERM' })).toBeNull();

      expect(isInvalidReturnUnclaimed({ status: 'UNCLAIMED', unclaimedReason: 'INVALID_RETURN_NOT_COLLECTED' })).toBe(true);
      expect(isInvalidReturnUnclaimed({ status: 'UNCLAIMED', unclaimedReason: 'END_OF_TERM' })).toBe(false);
      expect(isInvalidReturnUnclaimed({ status: 'UNCLAIMED' })).toBe(false);

      const normalized = normalizeUnclaimedItem({
        id: 'Q7-AT-480',
        name: 'Áo sơ mi trả sai',
        status: 'UNCLAIMED',
        unclaimedReason: 'invalid_return_not_collected',
        unclaimedOrderNo: ' ORD-2026-0048 ',
      });
      expect(normalized.unclaimedReason).toBe('INVALID_RETURN_NOT_COLLECTED');
      expect(normalized.unclaimedOrderNo).toBe('ORD-2026-0048');
      expect(filterUnclaimedItems([normalized], 'ord-2026-0048')).toHaveLength(1);
    });
  });

  describe('warehouseTime formatting', () => {
    it('formats server timestamps in Vietnam even when the browser timezone differs', async () => {
      const { warehouseDateTime } = await import('../../../src/features/moderator/models/warehouseTime.js');
      const value = warehouseDateTime('2026-11-14T01:05:00Z');
      expect(value).toContain('08:05');
      expect(value).toContain('14/11/26');
    });

    it('preserves zero and uses a missing state instead of sample waiting times', async () => {
      const { warehouseDateTime, waitingDuration } = await import('../../../src/features/moderator/models/warehouseTime.js');
      expect(waitingDuration(0)).toBe('0 phút');
      expect(waitingDuration(125)).toBe('2 giờ 5 phút');
      expect(waitingDuration(null)).toBe('Chưa có thông tin');
      expect(warehouseDateTime('invalid')).toBe('Chưa có thông tin');
    });
  });
});


