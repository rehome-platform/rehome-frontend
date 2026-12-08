import React from 'react';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { PackingDetail } from '../../../../src/features/moderator/pages/PackingOrdersPage.jsx';
import { PackingQueueItem } from '../../../../src/features/moderator/components/packing/PackingQueueItem.jsx';
import {
  PackingPhotosPanel,
  PackingScanPanel,
} from '../../../../src/features/moderator/components/packing/PackingDetailSections.jsx';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import ReConsignNegotiationPage from '../../../../src/features/moderator/pages/ReConsignNegotiationPage.jsx';
import { DegradedCaseModal } from '../../../../src/features/moderator/components/returns/ReturnSections.jsx';
import { ReturnQueueRow } from '../../../../src/features/moderator/components/returns/ReturnQueueRow.jsx';
import { packingService } from '../../../../src/features/moderator/services/packingApi.js';
import { queueService, counterService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { endTermService } from '../../../../src/features/moderator/services/endTermApi.js';
import { consignmentService } from '../../../../src/features/moderator/services/consignmentApi.js';
import { phase4Contract } from '../../../../src/features/moderator/config/packingContract.js';
import { orderFixture } from '../../../support/fixtures/packing-fixtures.js';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="mod-layout">{children}</div>,
}));

const modUser = {
  id: 'mod-a',
  accountId: 'mod-a',
  email: 'mod-a@rehome.vn',
  role: 'MODERATOR',
  warehouseId: 'warehouse-a',
};

const originalContract = structuredClone(phase4Contract);

function renderWithProviders(ui, { initialEntries = ['/'] } = {}) {
  return render(
    <AuthContext.Provider
      value={{
        user: modUser,
        isAuthenticated: true,
        loading: false,
        logout: vi.fn(),
        hasRole: () => true,
      }}
    >
      <ToastProvider>
        <Phase2Provider scope={{ userId: 'mod-a', warehouseId: 'warehouse-a' }}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('P0.3b Moderator destructive action safeguards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    phase4Contract.revision = 'test-only';
    phase4Contract.gates.scan = true;
    phase4Contract.gates.shipment = true;
    phase4Contract.gates.packingPhotos = true;
  });

  afterAll(() => {
    Object.assign(phase4Contract, originalContract);
  });

  describe('1. PackingQueueItem & PackingDetail release confirmation', () => {
    it('gates "Nhả" in PackingQueueItem behind ConfirmDialog before calling handleRelease', async () => {
      const handleRelease = vi.fn().mockResolvedValue(undefined);
      const item = {
        queueId: 'q-pack-1',
        orderId: 'ord-1',
        orderNo: 'OD-2026-0001',
        buyerName: 'Nguyễn Văn A',
        itemCount: 2,
        claimedBy: 'mod-a',
        status: 'PACKING',
      };

      render(
        <table>
          <tbody>
            <PackingQueueItem
              item={item}
              targetOrderId="ord-1"
              isMine={true}
              setSearch={vi.fn()}
              page={0}
              queue={{ busy: false }}
              handleClaim={vi.fn()}
              handleRelease={handleRelease}
            />
          </tbody>
        </table>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Nhả' }));
      expect(handleRelease).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận nhả đơn đóng gói?')).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Đơn hàng sẽ được trả về hàng chờ chung để nhân viên khác tiếp nhận.',
        ),
      ).toBeInTheDocument();

      // Cancel keeps order claimed
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(handleRelease).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Re-open and confirm
      fireEvent.click(screen.getByRole('button', { name: 'Nhả' }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Nhả việc' }));

      await waitFor(() => expect(handleRelease).toHaveBeenCalledWith('q-pack-1'));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('gates "Nhả việc" in PackingDetail behind ConfirmDialog before calling queueService.release', async () => {
      const order = {
        ...orderFixture(),
        queueId: 'q-pack-detail-1',
        claimedBy: 'mod-a',
      };
      vi.spyOn(packingService, 'read').mockResolvedValue(structuredClone(order));
      const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });

      renderWithProviders(
        <Routes>
          <Route path="/moderator/packing" element={<PackingDetail orderId="o1" onChanged={vi.fn()} />} />
        </Routes>,
        { initialEntries: ['/moderator/packing'] },
      );

      const releaseBtn = await screen.findByRole('button', { name: 'Nhả việc' });
      fireEvent.click(releaseBtn);
      expect(releaseSpy).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận nhả đơn đóng gói?')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(releaseSpy).not.toHaveBeenCalled();

      fireEvent.click(releaseBtn);
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Nhả việc' }));

      await waitFor(() => expect(releaseSpy).toHaveBeenCalledWith('q-pack-detail-1'));
    });
  });

  describe('2. PackingDetailSections photo delete & GHN waybill confirmation', () => {
    it('enlarges photo delete button to at least w-8 h-8 and gates onRemove behind ConfirmDialog', async () => {
      const onRemove = vi.fn().mockResolvedValue(undefined);
      render(
        <PackingPhotosPanel
          photos={[
            'https://storage.rehome.test/order-packing/1.jpg',
            'https://storage.rehome.test/order-packing/2.jpg',
          ]}
          canEdit={true}
          lockedByShipment={false}
          onRemove={onRemove}
        />,
      );

      const deleteBtn = screen.getByRole('button', { name: 'Xóa ảnh đóng gói 1' });
      expect(deleteBtn.className).toContain('w-8');
      expect(deleteBtn.className).toContain('h-8');

      fireEvent.click(deleteBtn);
      expect(onRemove).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận xóa ảnh đóng gói?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Ảnh này sẽ bị xóa khỏi bộ ảnh bằng chứng đóng gói.'),
      ).toBeInTheDocument();

      // Cancel does not delete
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(onRemove).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Confirm deletes exact photo index
      fireEvent.click(deleteBtn);
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Xóa ảnh' }));

      await waitFor(() => expect(onRemove).toHaveBeenCalledWith(0));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('gates "Tạo vận đơn GHN" in PackingScanPanel behind ConfirmDialog', async () => {
      const createSpy = vi.fn().mockResolvedValue(undefined);
      const order = {
        ...orderFixture(),
        scannedProductIds: ['sku-a', 'SKU-B'],
        scannedCount: 2,
        totalCount: 2,
        packingPhotoUrls: ['https://storage.rehome.test/order-packing/1.jpg'],
      };

      render(
        <PackingScanPanel
          totalCount={2}
          order={order}
          scope={{ userId: 'mod-a', warehouseId: 'warehouse-a' }}
          now={Date.now()}
          scan={vi.fn()}
          sku=""
          input={{ current: null }}
          setSku={vi.fn()}
          uncertain={false}
          resource={{ busy: false, loading: false }}
          setCamera={vi.fn()}
          message=""
          create={createSpy}
          packingPhotos={order.packingPhotoUrls}
          packingPhotosBusy={false}
          canEditPhotos={true}
        />,
      );

      const waybillBtn = screen.getByRole('button', { name: 'Tạo vận đơn GHN' });
      expect(waybillBtn).toBeEnabled();

      fireEvent.click(waybillBtn);
      expect(createSpy).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận tạo vận đơn GHN?')).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Sau khi tạo vận đơn, bộ ảnh đóng gói sẽ bị khóa và không thể chỉnh sửa.',
        ),
      ).toBeInTheDocument();

      // Cancel does not create shipment
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(createSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Confirm calls create
      fireEvent.click(waybillBtn);
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Tạo vận đơn' }));

      await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });

  describe('3. CounterPage & CounterSections switch customer safeguard', () => {
    const sampleMember = {
      memberId: 'mem-1',
      accountId: 'mem-1',
      memberCode: 'MB000001',
      fullName: 'Nguyễn Văn An',
      phone: '0901234567',
    };

    it('renders only a single "Đổi khách" button (no duplicate in CounterCollapsedLookup) and resets immediately when identity is NOT confirmed', async () => {
      vi.spyOn(counterService, 'lookup').mockResolvedValue([sampleMember]);
      vi.spyOn(counterService, 'tasks').mockResolvedValue({
        identityConfirmed: false,
        pendingForms: [],
        pendingWithdrawals: [],
        pendingEndOfTerm: [],
        pendingInvalidReturns: [],
        pendingDegradedItems: [],
      });

      renderWithProviders(
        <Routes>
          <Route path="/moderator/counter" element={<CounterPage />} />
        </Routes>,
        { initialEntries: ['/moderator/counter?memberCode=MB000001'] },
      );

      await screen.findByText('Đã tìm thấy một tài khoản');

      const switchButtons = screen.getAllByRole('button', { name: 'Đổi khách' });
      expect(switchButtons).toHaveLength(1);

      // Not confirmed yet -> resets immediately without opening ConfirmDialog
      fireEvent.click(switchButtons[0]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(await screen.findByText('Tra cứu Member tại quầy')).toBeInTheDocument();
    });

    it('gates "Đổi khách" behind ConfirmDialog when identity IS confirmed', async () => {
      vi.spyOn(counterService, 'lookup').mockResolvedValue([sampleMember]);
      vi.spyOn(counterService, 'tasks').mockResolvedValue({
        identityConfirmed: true,
        identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        pendingForms: [],
        pendingWithdrawals: [],
        pendingEndOfTerm: [],
        pendingInvalidReturns: [],
        pendingDegradedItems: [],
      });

      renderWithProviders(
        <Routes>
          <Route path="/moderator/counter" element={<CounterPage />} />
        </Routes>,
        { initialEntries: ['/moderator/counter?memberCode=MB000001'] },
      );

      await screen.findByText('Hồ sơ Member tại quầy');

      const switchButtons = screen.getAllByRole('button', { name: 'Đổi khách' });
      expect(switchButtons).toHaveLength(1);

      fireEvent.click(switchButtons[0]);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận đổi khách hàng?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Phiên đối chiếu danh tính hiện tại sẽ kết thúc.'),
      ).toBeInTheDocument();

      // Cancel keeps session active
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('Hồ sơ Member tại quầy')).toBeInTheDocument();

      // Confirm resets session
      fireEvent.click(screen.getByRole('button', { name: 'Đổi khách' }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Đổi khách' }));

      expect(await screen.findByText('Tra cứu Member tại quầy')).toBeInTheDocument();
    });
  });

  describe('4. ReConsignNegotiationPage release confirmation', () => {
    it('gates "Nhả việc" behind ConfirmDialog before calling queueService.release', async () => {
      vi.spyOn(inventoryService, 'read').mockResolvedValue({
        id: 'SKU-RC-1',
        name: 'Túi xách da Coach',
        status: 'WAREHOUSE',
        currentTerm: 3,
        daysIntoTerm: 30,
        currentPrice: 900000,
        floorPrice: 450000,
        newReceiptId: 'rc-prev-1',
      });
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
        id: 'rc-prev-1',
        agreedPrice: 900000,
        floorPrice: 450000,
        commissionRateTerm1: 0.1,
      });
      vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
        {
          decisionId: 'dec-rc-1',
          productId: 'SKU-RC-1',
          productName: 'Túi xách da Coach',
          currentPrice: 900000,
          previousAgreedPrice: 1200000,
          reConsignStatus: 'COUNTER_OFFERED',
          memberCounterPrice: 1050000,
          queueItemId: 'q-reconsign-1',
          claimedBy: 'mod-a',
          newReceiptId: 'rc-prev-1',
        },
      ]);
      const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });

      renderWithProviders(
        <Routes>
          <Route path="/moderator/inventory/:sku/re-consign" element={<ReConsignNegotiationPage />} />
        </Routes>,
        { initialEntries: ['/moderator/inventory/SKU-RC-1/re-consign'] },
      );

      const releaseBtn = await screen.findByRole('button', { name: 'Nhả việc' });
      fireEvent.click(releaseBtn);
      expect(releaseSpy).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận nhả việc thương lượng?')).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Yêu cầu ký gửi lại sẽ được trả về hàng chờ chung và mọi dữ liệu chưa gửi sẽ bị mất.',
        ),
      ).toBeInTheDocument();

      // Cancel does not release
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(releaseSpy).not.toHaveBeenCalled();

      // Confirm calls queueService.release
      fireEvent.click(releaseBtn);
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Nhả việc' }));

      await waitFor(() =>
        expect(releaseSpy).toHaveBeenCalledWith('q-reconsign-1', expect.anything()),
      );
    });
  });

  describe('5. ReturnSections photo delete & ReturnQueueRow mark-lost visual separation', () => {
    it('enlarges evidence photo delete button to w-7 h-7 and gates removal behind ConfirmDialog in DegradedCaseModal', async () => {
      const removeEvidence = vi.fn();

      render(
        <DegradedCaseModal
          isOpen={true}
          onClose={vi.fn()}
          selectedItem={{
            id: 'ret-1',
            orderNo: 'OD-2026-0099',
            sku: 'SKU-DEG-1',
            itemName: 'Áo khoác dạ',
            packingPhotoUrls: ['https://storage.rehome.test/pack-1.jpg'],
          }}
          degradedNotes="Bị rách"
          setDegradedNotes={vi.fn()}
          handleCreateDegradedCase={vi.fn()}
          evidenceImageUrls={[
            'https://storage.rehome.test/dmg-1.jpg',
            'https://storage.rehome.test/dmg-2.jpg',
          ]}
          removeEvidence={removeEvidence}
        />,
      );

      const deleteBtn = screen.getByRole('button', { name: 'Xóa ảnh hiện trạng 1' });
      expect(deleteBtn.className).toContain('w-7');
      expect(deleteBtn.className).toContain('h-7');

      fireEvent.click(deleteBtn);
      expect(removeEvidence).not.toHaveBeenCalled();

      const dialogs = await screen.findAllByRole('dialog');
      const confirmDialog = dialogs[dialogs.length - 1];
      expect(within(confirmDialog).getByText('Xác nhận xóa ảnh bằng chứng?')).toBeInTheDocument();
      expect(
        within(confirmDialog).getByText('Ảnh bằng chứng này sẽ bị gỡ khỏi danh sách tải lên.'),
      ).toBeInTheDocument();

      // Cancel does not remove
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Hủy' }));
      expect(removeEvidence).not.toHaveBeenCalled();

      // Confirm removes exact photo index
      fireEvent.click(deleteBtn);
      const dialogs2 = await screen.findAllByRole('dialog');
      const confirmDialog2 = dialogs2[dialogs2.length - 1];
      fireEvent.click(within(confirmDialog2).getByRole('button', { name: 'Xóa ảnh' }));

      await waitFor(() => expect(removeEvidence).toHaveBeenCalledWith(0));
    });

    it('visually separates "Báo thất lạc" from "Theo dõi" / "Kiểm tra hàng" in ReturnQueueRow', () => {
      const handleMarkLost = vi.fn();
      const rowItem = {
        id: 'ret-lost-1',
        orderNo: 'OD-2026-0100',
        buyerName: 'Lê Thị B',
        itemCount: 1,
        submittedAt: '01/12/2026',
        waitTime: '2 giờ',
        status: 'RETURNING',
      };

      render(
        <table>
          <tbody>
            <ReturnQueueRow
              r={rowItem}
              isOverdueItem={false}
              handleOpenReview={vi.fn()}
              handleOpenInspect={vi.fn()}
              handleMarkLost={handleMarkLost}
              handleOpenDegradedCaseView={vi.fn()}
              handleOpenOutcomeModal={vi.fn()}
              handleOpenQuickDetail={vi.fn()}
            />
          </tbody>
        </table>,
      );

      const lostBtn = screen.getByRole('button', { name: 'Báo thất lạc' });
      const separatorWrapper = lostBtn.parentElement;
      expect(separatorWrapper.className).toContain('ml-1');
      expect(separatorWrapper.className).toContain('pl-2');
      expect(separatorWrapper.className).toContain('border-l');
      expect(separatorWrapper.className).toContain('border-neutral');

      // handleMarkLost in ReturnProcessingPage opens ReturnMarkLostDialog (already a confirmation modal)
      fireEvent.click(lostBtn);
      expect(handleMarkLost).toHaveBeenCalledWith(rowItem);
    });
  });
});
