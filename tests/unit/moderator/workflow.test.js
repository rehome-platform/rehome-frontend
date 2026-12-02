import { beforeEach, describe, expect, it } from 'vitest';
import {
  confirmFixtureReceipt,
  fixtureRequest,
  resetFixtures,
} from '../../../src/features/moderator/fixtures/warehouseFixtures.js';
const scope = { userId: 'moderator-a', warehouseId: 'warehouse-a' };
const call = (operation, options = {}) => fixtureRequest(operation, { scope, ...options });
beforeEach(resetFixtures);
describe('view-model workflow fixtures (not live backend evidence)', () => {
  it('requires explicit selection for a shared phone number', async () => {
    const members = await call('memberLookup', { params: { phone: '0900000001' } });
    expect(members).toHaveLength(2);
    expect(members[0].memberId).not.toBe(members[1].memberId);
  });
  it('allows only one owner to claim a queue ID', async () => {
    await call('queueClaim', { ids: { queueId: 'queue-review' } });
    await expect(
      call('queueClaim', {
        ids: { queueId: 'queue-review' },
        scope: { ...scope, userId: 'other' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      call('formApprove', { ids: { formId: 'form-review' }, scope: { ...scope, userId: 'other' } }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('rejects resources from another warehouse', async () => {
    await expect(
      call('formRead', {
        ids: { formId: 'form-review' },
        scope: { ...scope, warehouseId: 'warehouse-b' },
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('requires rejection reason and identity before inspection', async () => {
    await call('queueClaim', { ids: { queueId: 'queue-review' } });
    await expect(
      call('formReject', { ids: { formId: 'form-review' }, data: { reason: ' ' } }),
    ).rejects.toMatchObject({ status: 422 });
    await call('queueClaim', { ids: { queueId: 'queue-inspect' } });
    await expect(
      call('inspectionStart', { ids: { formId: 'form-inspect' } }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('gates stock-in on mobile confirmation and prevents a second SKU', async () => {
    const proof = await call('identityConfirm', { data: { memberId: 'member-1' } });
    await call('queueClaim', { ids: { queueId: 'queue-inspect' } });
    await call('inspectionStart', { ids: { formId: 'form-inspect' }, data: proof });
    const { receiptId } = await call('inspectionComplete', {
      ids: { formId: 'form-inspect' },
      data: { ...proof, agreedPrice: 250000, conditionNote: 'Tốt', termLengthDays: 30 },
    });
    const data = { receiptId, name: 'Quần', size: 'M', shelfLocation: 'A2', photoUrls: [] };
    await expect(call('productCreate', { data })).rejects.toMatchObject({ status: 409 });
    confirmFixtureReceipt(receiptId);
    const product = await call('productCreate', { data });
    expect(product.status).toBe('ON_SALE');
    await expect(call('productCreate', { data })).rejects.toMatchObject({ status: 409 });
    const recovered = await call('productByReceipt', { ids: { receiptId } });
    expect(recovered.sku).toBe(product.sku);
  });
  it('keeps history references when catalog is hidden and rejects duplicate names', async () => {
    await call('brandHide', { ids: { id: 'brand-1' } });
    const catalog = await call('catalogList');
    expect(catalog.brands.find((item) => item.id === 'brand-1').hidden).toBe(true);
    await expect(call('brandCreate', { data: { name: 'rehome' } })).rejects.toMatchObject({
      status: 409,
    });
  });
  it('supports all three end-of-term branches without creating another SKU', async () => {
    const proof = await call('identityConfirm', { data: { memberId: 'member-1' } });
    await call('endTermHandover', {
      ids: { sku: 'TEST-SKU-1' },
      data: { ...proof, context: 'END_OF_TERM_TAKE_BACK' },
    });
    const { receiptId } = await call('endTermReconsign', {
      ids: { sku: 'TEST-SKU-2' },
      data: { agreedPrice: 180000, termLengthDays: 30 },
    });
    expect((await call('receiptRead', { ids: { receiptId } })).sku).toBe('TEST-SKU-2');
    confirmFixtureReceipt(receiptId);
    expect((await call('productRead', { ids: { sku: 'TEST-SKU-2' } })).status).toBe('ON_SALE');
    await call('unclaimedTransfer', {
      ids: { sku: 'TEST-SKU-3' },
      data: { partnerName: 'Đối tác thử' },
    });
    await expect(
      call('unclaimedTransfer', {
        ids: { sku: 'TEST-SKU-3' },
        data: { partnerName: 'Đối tác thử' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await call('inventoryList')).totalElements).toBe(10);
    expect((await call('productRead', { ids: { sku: 'TEST-SKU-3' } })).status).toBe('DONATED');
  });

  it('persists degraded case evidence and deadline and hides a fixture product after opening', async () => {
    const degradedScope = { userId: 'mod-1', warehouseId: 'warehouse-degraded' };
    const created = await fixtureRequest('degradedCaseCreate', {
      scope: degradedScope,
      data: { productId: 'RH-DG-ONSALE', notes: 'Damage note', photos: ['https://photos.test/damage'] },
    });
    expect(created.productId).toBe('RH-DG-ONSALE');
    expect(created.id).not.toBe(created.productId);
    expect(created.photos).toEqual(['https://photos.test/damage']);
    expect(created.moderatorNote).toBe('Damage note');
    expect(Date.parse(created.decisionDeadline) - Date.parse(created.receivedAt)).toBe(30 * 86400000);
    expect(created.pickupDeadline).toBeNull();
    expect((await fixtureRequest('productRead', { scope: degradedScope, ids: { sku: created.productId } })).status).toBe('WAREHOUSE');
    expect((await fixtureRequest('degradedCaseRead', { scope: degradedScope, ids: { id: created.id } })).id).toBe(created.id);
    expect(await fixtureRequest('degradedCaseList', { scope: degradedScope })).toEqual(expect.arrayContaining([created]));
    await expect(fixtureRequest('degradedCaseCreate', { scope: degradedScope, data: { productId: created.productId } })).rejects.toThrow();
  });

  it('uses distinct decision and receipt IDs for end-of-term re-consignment, then reflects the new lifecycle', async () => {
    const endTermScope = { userId: 'mod-1', warehouseId: 'warehouse-a' };
    const pending = await fixtureRequest('endTermPendingPricing', { scope: endTermScope });
    const request = pending.find((row) => row.productId === 'RH-M4T19B');
    expect(request.decisionId).not.toBe(request.productId);
    const result = await fixtureRequest('endTermReconsignTerms', {
      scope: endTermScope,
      ids: { decisionId: request.decisionId },
      data: { agreedPrice: 300000 },
    });
    expect(result.newReceiptId).toBeTruthy();
    expect(result.newReceiptId).not.toMatch(/^KG-/);
    expect(await fixtureRequest('endTermPendingPricing', { scope: endTermScope })).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ productId: 'RH-M4T19B' })]),
    );
    await fixtureRequest('endTermConfirmReceipt', { scope: endTermScope, ids: { receiptId: result.newReceiptId } });
    const product = await fixtureRequest('productRead', { scope: endTermScope, ids: { sku: 'RH-M4T19B' } });
    expect(product).toMatchObject({
      status: 'ON_SALE',
      currentTerm: 1,
      currentPrice: 300000,
      receiptId: result.newReceiptId,
      decisionId: null,
    });
    expect(Date.parse(product.endOfTermDeadline) - Date.parse(product.termStartedAt)).toBe(90 * 86400000);
    expect(product.allowedActions).not.toContain('RE_CONSIGN');
  });
});
