import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { StrictMode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import ConsignmentPrintQueuePage from '../../../../src/features/moderator/pages/ConsignmentPrintQueuePage.jsx';
import ReceiptPanel from '../../../../src/features/moderator/components/ReceiptPanel.jsx';
import BrandQuickAddModal from '../../../../src/features/moderator/components/BrandQuickAddModal.jsx';
import StockInForm from '../../../../src/features/moderator/components/StockInForm.jsx';

import { counterService, consignmentService, catalogService, inventoryService, skuLabelService, queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { Phase2Error } from '../../../../src/features/moderator/models/warehouseModel.js';
import * as labelDownload from '../../../../src/features/moderator/services/skuLabelApi.js';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';

const auth = vi.hoisted(() => ({
  user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho A' },
  isAuthenticated: true,
}));
vi.mock('../../../../src/context/AuthContext.jsx', () => ({ useAuth: () => auth }));

function renderWithProviders(ui, initialRoute = '/') {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Phase2Provider>{ui}</Phase2Provider>
      </MemoryRouter>
    </StrictMode>
  );
}

describe('Luồng 2 - Bước 3: Quầy tiếp nhận, Kiểm định tại quầy, Chờ xác nhận, Nhập kho & Hàng đợi in tem', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Quầy tiếp nhận (QT-01, QT-02, QT-03)', () => {
    it('tra cứu Member, xác nhận danh tính và hiển thị nút "Bắt đầu kiểm định" cho form ký gửi đã duyệt', async () => {
      const mockMember = {
        memberId: 'MB-004821',
        memberCode: 'MB-004821',
        fullName: 'Lê Minh C',
        phone: '0901234567',
        isIdentityVerified: true,
      };

      vi.spyOn(counterService, 'lookup').mockResolvedValue([mockMember]);
      vi.spyOn(counterService, 'confirm').mockResolvedValue({
        memberId: 'MB-004821',
        accountId: 'MB-004821',
        identityToken: 'token-mb-4821',
        member: mockMember,
        expiresAt: new Date(Date.now() + 900000).toISOString(),
      });
      vi.spyOn(counterService, 'tasks').mockResolvedValue({
        pendingForms: [
          {
            formId: 'KG-2026-000123',
            name: 'Áo khoác dạ nữ',
            desiredPrice: 1200000,
            status: 'APPROVED',
          },
        ],
        pendingWithdrawals: [],
        endTermItems: [],
      });

      const user = userEvent.setup();
      renderWithProviders(
        <Routes>
          <Route path="/moderator/counter" element={<CounterPage />} />
          <Route path="/moderator/consignments/:formId" element={<div data-testid="detail-page">Trang kiểm định</div>} />
        </Routes>,
        '/moderator/counter'
      );

      // QT-01: Tìm kiếm
      const searchInput = screen.getByRole('textbox', { name: /Mã Member|Số điện thoại/i }) || document.getElementById('lookup-query-input');
      await user.type(searchInput, 'MB-004821');
      const searchBtn = screen.getByRole('button', { name: /^Tra cứu$/i });
      await user.click(searchBtn);

      // QT-02: Chọn và xác nhận người
      const selectBtn = await screen.findByRole('button', { name: /Chọn Member MB-004821/i });
      await user.click(selectBtn);

      const confirmBtn = await screen.findByRole('button', { name: /Tôi đã đối chiếu đúng Member/i });
      await user.click(confirmBtn);

      // QT-03: Danh sách việc tại quầy có nút "Bắt đầu kiểm định"
      const startInspectBtn = await screen.findByRole('button', { name: /Bắt đầu kiểm định/i });
      expect(startInspectBtn).toBeInTheDocument();
      await user.click(startInspectBtn);

      expect(await screen.findByTestId('detail-page')).toBeInTheDocument();
    });

    it('hiển thị đúng trạng thái "Đang bán" cho sản phẩm đã kiểm định và ẩn nút "Bắt đầu kiểm định" cho các status khác APPROVED', async () => {
      const mockMember = {
        memberId: 'MB-004821',
        memberCode: 'MB-004821',
        fullName: 'Lê Minh C',
        phone: '0901234567',
        isIdentityVerified: true,
      };

      vi.spyOn(counterService, 'lookup').mockResolvedValue([mockMember]);
      vi.spyOn(counterService, 'confirm').mockResolvedValue({
        memberId: 'MB-004821',
        accountId: 'MB-004821',
        identityToken: 'token-mb-4821',
        member: mockMember,
        expiresAt: new Date(Date.now() + 900000).toISOString(),
      });
      vi.spyOn(counterService, 'tasks').mockResolvedValue({
        pendingForms: [
          {
            id: '7d1b0f1f-93ef-4d02-89f7-1db3fe46f02b',
            productName: 'Đầm suông Zara hoa nhí',
            desiredPrice: 420000,
            status: 'APPROVED',
            productSku: 'HCM-D-000043',
            productStatus: 'ON_SALE',
            resumeStep: 'COMPLETED',
          },
          {
            id: '36975b24-9999-4f53-a36d-a7cfab71057b',
            productName: 'Áo sơ mi Zara lụa trắng',
            desiredPrice: 450000,
            status: 'PENDING',
          },
          {
            id: '1aff128c-15a1-4022-814f-24aad1cd3059',
            productName: 'Áo len H&M cổ tròn màu be',
            desiredPrice: 240000,
            status: 'APPROVED',
          },
        ],
        pendingWithdrawals: [],
        pendingEndOfTerm: [],
      });

      const user = userEvent.setup();
      renderWithProviders(
        <Routes>
          <Route path="/moderator/counter" element={<CounterPage />} />
        </Routes>,
        '/moderator/counter'
      );

      const searchInput = screen.getByRole('textbox', { name: /Mã Member|Số điện thoại/i });
      await user.type(searchInput, 'MB-004821');
      await user.click(screen.getByRole('button', { name: /^Tra cứu$/i }));

      await user.click(await screen.findByRole('button', { name: /Chọn Member MB-004821/i }));
      await user.click(await screen.findByRole('button', { name: /Tôi đã đối chiếu đúng Member/i }));

      // U9: Món ON_SALE nằm trong "Món khác của khách" (thu gọn sẵn) -> mở rộng để kiểm tra
      expect(await screen.findByRole('button', { name: /Món khác của khách/i })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Món khác của khách/i }));

      expect(await screen.findByText('Đầm suông Zara hoa nhí')).toBeInTheDocument();
      expect(screen.getAllByText('Đang bán').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Chờ duyệt').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText('Đã duyệt')).toBeInTheDocument();

      // Chỉ có đúng 1 nút "Bắt đầu kiểm định" cho sản phẩm có status APPROVED chưa kiểm định
      const startInspectBtns = screen.getAllByRole('button', { name: /Bắt đầu kiểm định/i });
      expect(startInspectBtns).toHaveLength(1);
    });

    it('sử dụng trực tiếp resumeStep, displayStatus, productSku, receiptId, confirmedAt từ API 27 để hiển thị đúng trạng thái và nút bước tiếp theo', async () => {
      const mockMember = {
        memberId: 'MB-009900',
        memberCode: 'MB-009900',
        fullName: 'Phạm Quốc D',
        phone: '0911222333',
        isIdentityVerified: true,
      };

      vi.spyOn(counterService, 'lookup').mockResolvedValue([mockMember]);
      vi.spyOn(counterService, 'confirm').mockResolvedValue({
        memberId: 'MB-009900',
        accountId: 'MB-009900',
        identityToken: 'token-mb-9900',
        member: mockMember,
        expiresAt: new Date(Date.now() + 900000).toISOString(),
      });
      vi.spyOn(counterService, 'tasks').mockResolvedValue({
        pendingForms: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            productName: 'Áo sơ mi đã duyệt chờ kiểm định',
            desiredPrice: 300000,
            status: 'APPROVED',
            receiptId: null,
            confirmedAt: null,
            resumeStep: 'START_INSPECTION',
            productSku: null,
            productStatus: null,
            displayStatus: 'START_INSPECTION',
          },
          {
            id: '22222222-2222-4222-8222-222222222222',
            productName: 'Túi xách chờ Member xác nhận',
            desiredPrice: 800000,
            status: 'INSPECTING',
            receiptId: 'rcpt-await-1',
            confirmedAt: null,
            resumeStep: 'AWAIT_MEMBER_CONFIRM',
            productSku: null,
            productStatus: null,
            displayStatus: 'AWAIT_MEMBER_CONFIRM',
          },
          {
            id: '33333333-3333-4333-8333-333333333333',
            productName: 'Giày thể thao đã xác nhận chờ nhập kho',
            desiredPrice: 950000,
            status: 'INSPECTING',
            receiptId: 'rcpt-stock-2',
            confirmedAt: '2026-11-19T08:00:00Z',
            resumeStep: 'STOCK_IN',
            productSku: null,
            productStatus: null,
            displayStatus: 'STOCK_IN',
          },
          {
            id: '44444444-4444-4444-8444-444444444444',
            productName: 'Váy lụa đã lên sàn',
            desiredPrice: 600000,
            status: 'APPROVED',
            receiptId: 'rcpt-done-3',
            confirmedAt: '2026-11-18T10:00:00Z',
            resumeStep: 'COMPLETED',
            productSku: 'HCM-V-000108',
            productStatus: 'ON_SALE',
            displayStatus: 'ON_SALE',
          },
        ],
        pendingWithdrawals: [],
        pendingEndOfTerm: [],
      });

      const user = userEvent.setup();
      renderWithProviders(
        <Routes>
          <Route path="/moderator/counter" element={<CounterPage />} />
        </Routes>,
        '/moderator/counter'
      );

      const searchInput = screen.getByRole('textbox', { name: /Mã Member|Số điện thoại/i });
      await user.type(searchInput, 'MB-009900');
      await user.click(screen.getByRole('button', { name: /^Tra cứu$/i }));
      await user.click(await screen.findByRole('button', { name: /Chọn Member MB-009900/i }));
      await user.click(await screen.findByRole('button', { name: /Tôi đã đối chiếu đúng Member/i }));

      expect(await screen.findByText('Áo sơ mi đã duyệt chờ kiểm định')).toBeInTheDocument();
      // Không hiển thị raw enum tiếng Anh
      expect(screen.queryByText('START_INSPECTION')).not.toBeInTheDocument();
      expect(screen.queryByText('AWAIT_MEMBER_CONFIRM')).not.toBeInTheDocument();
      expect(screen.queryByText('STOCK_IN')).not.toBeInTheDocument();

      // Hiển thị nhãn tiếng Việt chuẩn cho các việc "Cần làm ngay"
      expect(screen.getByText('Đã duyệt')).toBeInTheDocument();
      expect(screen.getByText('Chờ Member xác nhận')).toBeInTheDocument();
      expect(screen.getByText('Chờ nhập điểm ký gửi')).toBeInTheDocument();

      // U9: Mở rộng "Món khác của khách" để kiểm tra món ON_SALE & mã SKU
      await user.click(screen.getByRole('button', { name: /Món khác của khách/i }));
      expect(screen.getAllByText('Đang bán').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/HCM-V-000108/)).toBeInTheDocument();

      // Nút điều hướng đúng từng resumeStep (thống nhất "điểm ký gửi") & bỏ tiêu đề lặp trạng thái
      expect(screen.getAllByRole('button', { name: /Bắt đầu kiểm định/i })).toHaveLength(1);
      expect(screen.getByRole('button', { name: /Xem biên nhận chờ xác nhận/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Tiếp tục nhận hàng vào điểm ký gửi/i })).toBeInTheDocument();
      expect(screen.queryByText('Đã duyệt online — Tiếp nhận & Kiểm định')).not.toBeInTheDocument();
      expect(screen.queryByText('Member đã xác nhận — Sẵn sàng nhận hàng vào điểm ký gửi')).not.toBeInTheDocument();
    });
  });

  describe('2. Màn hình Chờ Member xác nhận trên mobile', () => {
    it('hiển thị spinner, thông báo chờ xác nhận và chặn nút nhập kho khi chưa xác nhận', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
        receiptId: 'KG-2026-000127',
        receiptNo: 'KG-2026-000127',
        confirmedAt: null, // Chưa xác nhận
        agreedPrice: 850000,
        floorPrice: 425000,
        termLengthDays: 30,
        commissionRateTerm1: 0.1,
      });

      renderWithProviders(<ReceiptPanel receiptId="KG-2026-000127" allowStockIn />);

      expect(await screen.findByText(/Đang chờ khách xác nhận biên nhận/i)).toBeInTheDocument();
      expect(screen.queryByText(/Chưa nhập kho được cho tới khi khách xác nhận/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Đang chờ Member xác nhận trên ứng dụng\. Chưa thể nhập kho\./i)).not.toBeInTheDocument();
      expect(screen.getByText(/Giá bán thỏa thuận:/i)).toBeInTheDocument();
      expect(screen.getByText(/850\.000/)).toBeInTheDocument();
      expect(screen.getByText(/Giá sàn tự tính \(50%\):/i)).toBeInTheDocument();
      expect(screen.getByText(/425\.000/)).toBeInTheDocument();
      expect(screen.getByText('Hoa hồng theo kỳ:')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Nhắn cho khách' })).toHaveAttribute('href', '/moderator/inbox');

      const stockInBtn = screen.getByRole('button', { name: /Nhận hàng vào điểm ký gửi — chờ khách xác nhận/i });
      expect(stockInBtn).toBeDisabled();
    });

    it('hiển thị trạng thái đã xác nhận và mở form nhập kho khi member đã xác nhận', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
        receiptId: 'KG-2026-000127',
        receiptNo: 'KG-2026-000127',
        confirmedAt: '2026-11-01T09:46:00Z',
        agreedPrice: 850000,
        floorPrice: 425000,
        termLengthDays: 30,
      });
      vi.spyOn(catalogService, 'list').mockResolvedValue({ categories: [], brands: [] });
      vi.spyOn(inventoryService, 'byReceipt').mockResolvedValue(null);

      renderWithProviders(<ReceiptPanel receiptId="KG-2026-000127" allowStockIn />);

      const confirmedStatuses = await screen.findAllByText(/xác nhận/i);
      expect(confirmedStatuses.length).toBeGreaterThan(0);
      expect(screen.getByText(/Nhập thông tin sản phẩm và nhập điểm ký gửi/i)).toBeInTheDocument();
    });
  });

  describe('3. Nhập kho & Thêm nhanh thương hiệu ', () => {
    it('không hiển thị UI thử đồ AI hay tách nền trên web khi chọn danh mục (try-on chỉ có trên mobile)', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({ id: 'rcpt-test', confirmedAt: '2026-11-01T10:00:00Z' });
      vi.spyOn(catalogService, 'list').mockResolvedValue({
        categories: [
          { id: 'cat-coat', name: 'Áo khoác', tryonSlot: 'TOP', hidden: false },
          { id: 'cat-bag', name: 'Túi xách', tryonSlot: 'NONE', hidden: false },
        ],
        brands: [{ id: 'b1', name: 'Uniqlo', hidden: false }],
      });
      vi.spyOn(inventoryService, 'byReceipt').mockResolvedValue(null);

      const user = userEvent.setup();
      renderWithProviders(
        <StockInForm
          receipt={{ receiptId: 'rcpt-test', confirmedAt: '2026-11-01T10:00:00Z', agreedPrice: 850000 }}
          onSuccess={vi.fn()}
        />
      );

      const catSelect = await screen.findByLabelText(/Danh mục/i);
      await screen.findByRole('option', { name: 'Áo khoác' });

      // Chọn Áo khoác -> Không hiển thị UI thử đồ AI / tách nền trên web
      await user.selectOptions(catSelect, 'cat-coat');
      expect(screen.queryByText(/Ảnh dùng cho thử đồ AI/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Không cần tách nền/i)).not.toBeInTheDocument();

      // Đổi sang Túi xách -> Vẫn không hiển thị UI thử đồ AI / tách nền
      await user.selectOptions(catSelect, 'cat-bag');
      expect(screen.queryByText(/Ảnh dùng cho thử đồ AI/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Không cần tách nền/i)).not.toBeInTheDocument();
    });

    it('BrandQuickAddModal: phát hiện trùng tên thương hiệu và vô hiệu hóa nút Lưu ', async () => {
      const existingBrands = [{ id: 'b1', name: 'Uniqlo' }, { id: 'b2', name: 'Zara' }];
      const onClose = vi.fn();
      const onCreated = vi.fn();

      const user = userEvent.setup();
      renderWithProviders(
        <BrandQuickAddModal
          isOpen={true}
          existingBrands={existingBrands}
          onClose={onClose}
          onCreated={onCreated}
        />
      );

      const nameInput = screen.getByPlaceholderText(/VD: Uniqlo, Zara/i);
      const submitBtn = screen.getByRole('button', { name: /Lưu thương hiệu/i });

      // Nhập tên trùng "uniqlo" (case-insensitive)
      await user.type(nameInput, 'uniqlo');
      expect(
        await screen.findByText(/Thương hiệu này đã có trong danh mục, chọn "Uniqlo" ở ô Thương hiệu/i)
      ).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();

      // Đổi tên thành thương hiệu mới "Calvin Klein"
      await user.clear(nameInput);
      await user.type(nameInput, 'Calvin Klein');
      expect(
        screen.queryByText(/Thương hiệu này đã có trong danh mục/i)
      ).not.toBeInTheDocument();
      expect(submitBtn).toBeEnabled();
    });
  });

  describe('4. Hàng đợi in tem  ', () => {
    it('hiển thị danh sách tem chờ in, xem trước tem A4, tải PDF gom lô và xác nhận đã in', async () => {
      let items = [{ sku: 'Q7-AK-000846', name: 'Áo khoác', brandName: 'Zara', warehouseName: 'KHO QUẬN 7' }];
      vi.spyOn(skuLabelService, 'list').mockImplementation(async () => items);
      const pdf = vi.spyOn(skuLabelService, 'pdf').mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
      const mark = vi.spyOn(skuLabelService, 'markPrinted').mockImplementation(async () => { items = []; });
      vi.spyOn(labelDownload, 'downloadLabelPdf').mockImplementation(() => { });
      const user = userEvent.setup();
      renderWithProviders(<ConsignmentPrintQueuePage />);

      expect(screen.getByRole('heading', { name: 'Hàng đợi in tem' })).toBeInTheDocument();
      await user.click(await screen.findByRole('checkbox', { name: 'Chọn Q7-AK-000846' }));
      expect(screen.getByText(/đã chọn 1 \/ 1 món/i)).toBeInTheDocument();
      expect(screen.getByText(/Xem trước một tem · A4 3 cột/i)).toBeInTheDocument();
      expect(screen.getByText(/REHOME · (KHO|ĐIỂM KÝ GỬI) QUẬN 7/i)).toBeInTheDocument();
      expect(screen.getByText(/Bố cục tờ in A4/i)).toBeInTheDocument();

      const downloadBtn = screen.getByRole('button', { name: /Tải PDF 1 tem \(A4\)/i });
      await user.click(downloadBtn);

      await waitFor(() => {
        expect(screen.getByText(/Đã tải file PDF A4 gồm 1 tem/i)).toBeInTheDocument();
      }, { timeout: 2000 });
      expect(pdf).toHaveBeenCalledWith(['Q7-AK-000846'], expect.anything());
      expect(mark).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /Xác nhận đã in \(1 tem\)/i }));
      const confirmDialog = await screen.findByRole('dialog');
      await user.click(within(confirmDialog).getByRole('button', { name: 'Đã in xong' }));
      await waitFor(() => {
        expect(screen.getByText(/Đã xác nhận in xong 1 tem và cập nhật hàng đợi/i)).toBeInTheDocument();
      }, { timeout: 2000 });
      expect(mark).toHaveBeenCalledWith(['Q7-AK-000846'], expect.anything());
    });
  });

  describe('5. Gia cố chống nhập kho trùng (stockedIn/productId) & xung đột hàng đợi (409/release)', () => {
    it('StockInForm chặn nhập kho trùng khi biên nhận đã có stockedIn hoặc productId', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
        receiptId: 'rcpt-dup',
        confirmedAt: '2026-11-01T10:00:00Z',
        stockedIn: true,
        productId: 'prod-existing-99',
      });
      vi.spyOn(catalogService, 'list').mockResolvedValue({
        categories: [{ id: 'cat-coat', name: 'Áo khoác', tryonSlot: 'TOP', hidden: false }],
        brands: [{ id: 'b1', name: 'Uniqlo', hidden: false }],
      });
      const createSpy = vi.spyOn(inventoryService, 'create');

      renderWithProviders(
        <StockInForm
          receipt={{ receiptId: 'rcpt-dup', confirmedAt: '2026-11-01T10:00:00Z', agreedPrice: 850000 }}
          onSuccess={vi.fn()}
        />
      );

      expect(await screen.findByText(/Sản phẩm đã tồn tại · prod-existing-99/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Nhập điểm ký gửi · tạo Mã hàng hóa/i })).not.toBeInTheDocument();
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('Hàng đợi: xử lý xung đột 409 khi nhận việc trùng và nhả việc thành công', async () => {
      const unclaimedTask = {
        queueId: 'q-101',
        type: 'INSPECTION',
        formId: 'KG-2026-000999',
        memberName: 'Nguyễn Văn A',
        status: 'PENDING',
        createdAt: new Date(Date.now() - 3600000).toISOString(),
        claimedBy: null,
      };
      const claimedByMeTask = {
        queueId: 'q-102',
        type: 'INSPECTION',
        formId: 'KG-2026-000888',
        memberName: 'Trần Thị B',
        status: 'CLAIMED',
        createdAt: new Date(Date.now() - 3600000).toISOString(),
        claimedBy: 'mod-a',
      };

      const listSpy = vi.spyOn(queueService, 'list').mockResolvedValue([unclaimedTask, claimedByMeTask]);
      vi.spyOn(queueService, 'claim').mockRejectedValue(
        new Phase2Error('Conflict', 409, 'QUEUE_ITEM_ALREADY_CLAIMED')
      );
      const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue({ ok: true });

      const user = userEvent.setup();
      renderWithProviders(<ConsignmentQueuePage />, '/moderator/queue');

      // 1. Bấm "Nhận & xử lý" q-101 -> 409 conflict -> hiện thông báo lỗi + refresh list
      const claimButtons = await screen.findAllByRole('button', { name: /Nhận & xử lý/i });
      await user.click(claimButtons[0]);

      expect(
        await screen.findByText('Việc này đang do người khác xử lý')
      ).toBeInTheDocument();
      expect(screen.queryByText(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED/i)).not.toBeInTheDocument();
      expect(listSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

      // 2. Bấm nhả việc q-102 -> xác nhận modal -> thành công
      const releaseButtons = await screen.findAllByRole('button', { name: /Nhả việc/i });
      await user.click(releaseButtons[0]);

      await screen.findByText('Nhả việc này về hàng đợi?');
      const releaseBtnsInModal = screen.getAllByRole('button', { name: /^Nhả việc$/i });
      await user.click(releaseBtnsInModal[releaseBtnsInModal.length - 1]);

      await waitFor(() => {
        expect(releaseSpy).toHaveBeenCalledWith('q-102', expect.anything());
      });
      expect(await screen.findByText(/Đã nhả việc .* về hàng đợi thành công\./i)).toBeInTheDocument();
    });
  });
});
