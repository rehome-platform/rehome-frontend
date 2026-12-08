import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import StockInForm, { buildStockInDraftKey } from '../../../../src/features/moderator/components/StockInForm.jsx';
import {
  catalogService,
  consignmentService,
  inventoryService,
} from '../../../../src/features/moderator/services/warehouseApi.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-draft-1', accountId: 'mod-draft-1', role: 'MODERATOR', warehouseId: 'wh-q7' },
  }),
}));

function Wrapper({ children }) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <Phase2Provider>{children}</Phase2Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(catalogService, 'list').mockResolvedValue({
    categories: [{ id: 'cat-1', name: 'Áo khoác', tryonSlot: 'TOP', hidden: false }],
    brands: [{ id: 'brand-1', name: 'Zara', hidden: false }],
  });
  vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
    id: 'rcpt-draft-1',
    confirmedAt: '2026-12-01T08:00:00Z',
    agreedPrice: 450000,
    conditionNote: 'Tốt 95%',
  });
  vi.spyOn(consignmentService, 'read').mockResolvedValue(null);
});

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('StockInForm required-field indicators, missing-field hint, and reload draft persistence', () => {
  it('shows exact missing required fields when submit button is disabled and allows empty Mô tả bán hàng', async () => {
    vi.spyOn(inventoryService, 'upload').mockResolvedValue({
      url: 'https://cdn.rehome.test/jacket.jpg',
    });
    const user = userEvent.setup();

    render(
      <StockInForm receipt={{ id: 'rcpt-draft-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 450000 }} />,
      { wrapper: Wrapper },
    );

    const submitBtn = screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' });
    const reason = await screen.findByTestId('stockin-disabled-reason');
    await waitFor(() => {
      expect(reason).toHaveTextContent(/Tên sản phẩm/);
      expect(reason).toHaveTextContent(/Danh mục/);
      expect(reason).toHaveTextContent(/Thương hiệu/);
      expect(reason).toHaveTextContent(/Ảnh sản phẩm/);
    });
    expect(reason).not.toHaveTextContent(/Mô tả bán hàng/);
    expect(submitBtn).toBeDisabled();

    // Fill name, category, upload photo, leave Mô tả bán hàng empty and Thương hiệu unselected
    await user.type(screen.getByLabelText('Tên sản phẩm'), 'Áo khoác kaki');
    await user.selectOptions(screen.getByLabelText('Danh mục'), 'cat-1');
    const file = new File(['img'], 'jacket.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), file);
    await screen.findByText('jacket.jpg · Đã tải ảnh gốc');

    // Hint now clearly pinpoints ONLY Thương hiệu
    expect(screen.getByTestId('stockin-disabled-reason')).toHaveTextContent(
      'Chưa thể nhập điểm ký gửi — vui lòng bổ sung trường bắt buộc: Thương hiệu.',
    );
    expect(submitBtn).toBeDisabled();

    // Select Thương hiệu -> button enables even with empty Mô tả bán hàng and hint disappears
    await user.selectOptions(screen.getByLabelText('Thương hiệu'), 'brand-1');
    expect(submitBtn).toBeEnabled();
    expect(screen.queryByTestId('stockin-disabled-reason')).not.toBeInTheDocument();
  });

  it('persists form inputs and uploaded photos across reload (unmount/remount) and clears draft after successful stock-in', async () => {
    vi.spyOn(inventoryService, 'upload').mockResolvedValue({
      url: 'https://cdn.rehome.test/restored-jacket.jpg',
    });
    const createSpy = vi.spyOn(inventoryService, 'create').mockResolvedValue({
      id: 'Q7-AK-009999',
      sku: 'Q7-AK-009999',
      name: 'Áo khoác dạ Zara',
      status: 'ON_SALE',
    });
    const user = userEvent.setup();

    const firstRender = render(
      <StockInForm receipt={{ id: 'rcpt-draft-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 450000 }} />,
      { wrapper: Wrapper },
    );

    await user.type(await screen.findByLabelText('Tên sản phẩm'), 'Áo khoác dạ Zara');
    await user.type(screen.getByLabelText('Size'), 'M');
    await user.selectOptions(screen.getByLabelText('Danh mục'), 'cat-1');
    await user.selectOptions(screen.getByLabelText('Thương hiệu'), 'brand-1');
    await user.selectOptions(screen.getByLabelText('Màu sắc'), 'Khác');
    await user.type(screen.getByLabelText('Nhập màu sắc khác'), 'Xanh rêu');
    await user.clear(screen.getByLabelText('Mô tả bán hàng'));
    await user.type(screen.getByLabelText('Mô tả bán hàng'), 'Form rộng, vải dày dặn');

    const file = new File(['img'], 'restored-jacket.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), file);
    await screen.findByText('restored-jacket.jpg · Đã tải ảnh gốc');

    // Simulate browser reload by unmounting and remounting fresh StockInForm
    firstRender.unmount();

    render(
      <StockInForm receipt={{ id: 'rcpt-draft-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 450000 }} />,
      { wrapper: Wrapper },
    );

    expect(await screen.findByTestId('stockin-draft-restored')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Áo khoác dạ Zara');
    expect(screen.getByLabelText('Size')).toHaveValue('M');
    expect(screen.getByLabelText('Danh mục')).toHaveValue('cat-1');
    expect(screen.getByLabelText('Thương hiệu')).toHaveValue('brand-1');
    expect(screen.getByLabelText('Màu sắc')).toHaveValue('Khác');
    expect(screen.getByLabelText('Nhập màu sắc khác')).toHaveValue('Xanh rêu');
    expect(screen.getByLabelText('Mô tả bán hàng')).toHaveValue('Form rộng, vải dày dặn');
    expect(screen.getByAltText('restored-jacket.jpg')).toHaveAttribute(
      'src',
      'https://cdn.rehome.test/restored-jacket.jpg',
    );

    const submitBtn = screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' });
    await waitFor(() => expect(submitBtn).toBeEnabled());
    await user.click(submitBtn);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          receiptId: 'rcpt-draft-1',
          name: 'Áo khoác dạ Zara',
          size: 'M',
          categoryId: 'cat-1',
          brandId: 'brand-1',
          color: 'Xanh rêu',
          description: 'Form rộng, vải dày dặn',
          photoUrls: ['https://cdn.rehome.test/restored-jacket.jpg'],
        }),
        expect.anything(),
      );
    });

    const draftKey = buildStockInDraftKey({ userId: 'mod-draft-1', warehouseId: 'wh-q7' }, 'rcpt-draft-1');
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });

  it('allows clearing a restored draft via "Xóa bản nháp"', async () => {
    const draftKey = buildStockInDraftKey({ userId: 'mod-draft-1', warehouseId: 'wh-q7' }, 'rcpt-draft-1');
    sessionStorage.setItem(
      draftKey,
      JSON.stringify({
        name: 'Bản nháp cũ',
        size: 'L',
        categoryId: 'cat-1',
        slotFilter: 'ALL',
        brandId: 'brand-1',
        colorSelect: 'Đen',
        customColor: '',
        description: 'Ghi chú nháp',
        photos: ['https://cdn.rehome.test/old.jpg'],
      }),
    );

    render(
      <StockInForm receipt={{ id: 'rcpt-draft-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 450000 }} />,
      { wrapper: Wrapper },
    );

    expect(await screen.findByTestId('stockin-draft-restored')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản nháp cũ');
    expect(screen.getByAltText('old.jpg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xóa bản nháp' }));

    expect(screen.queryByTestId('stockin-draft-restored')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('');
    expect(screen.queryByAltText('old.jpg')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });

  it('hydrates full form detail consistently on first load and never resurrects cleared Mô tả bán hàng after reloads & photo uploads', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-seed-1',
      formId: 'form-seed-1',
      productName: 'Áo thun Uniqlo AIRism xám',
      size: 'M',
      categoryId: 'cat-1',
      brandId: 'brand-1',
      description: 'Mới mặc 2 lần, còn rất mới, định ký gửi nhưng chưa chọn điểm ký gửi.',
    });
    vi.spyOn(inventoryService, 'upload')
      .mockResolvedValueOnce({ url: 'https://cdn.rehome.test/p1.jpg' })
      .mockResolvedValueOnce({ url: 'https://cdn.rehome.test/p2.jpg' });
    const user = userEvent.setup();

    // Simulate opening from ConsignmentListPage with summary state (missing categoryId/brandId/description)
    const first = render(
      <StockInForm
        receipt={{ id: 'rcpt-draft-1', formId: 'form-seed-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 160000 }}
        form={{ id: 'form-seed-1', productName: 'Áo thun Uniqlo AIRism xám' }}
      />,
      { wrapper: Wrapper },
    );

    // Untouched fields hydrate consistently once full detail loads (ghép mô tả Member + ghi chú kiểm định)
    await waitFor(() => {
      expect(screen.getByLabelText('Danh mục')).toHaveValue('cat-1');
      expect(screen.getByLabelText('Thương hiệu')).toHaveValue('brand-1');
      expect(screen.getByLabelText('Mô tả bán hàng')).toHaveValue(
        'Mới mặc 2 lần, còn rất mới, định ký gửi nhưng chưa chọn điểm ký gửi.\nTình trạng thực tế: Tốt 95%',
      );
    });

    // Moderator clears Mô tả bán hàng and uploads first photo
    await user.clear(screen.getByLabelText('Mô tả bán hàng'));
    expect(screen.getByLabelText('Mô tả bán hàng')).toHaveValue('');
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), new File(['1'], 'p1.jpg', { type: 'image/jpeg' }));
    await screen.findByText('p1.jpg · Đã tải ảnh gốc');

    // Reload #1 -> Mô tả bán hàng stays empty (never overwritten by form.description) and p1.jpg persists
    first.unmount();
    const second = render(
      <StockInForm
        receipt={{ id: 'rcpt-draft-1', formId: 'form-seed-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 160000 }}
        form={{
          id: 'form-seed-1',
          productName: 'Áo thun Uniqlo AIRism xám',
          categoryId: 'cat-1',
          brandId: 'brand-1',
          description: 'Mới mặc 2 lần, còn rất mới, định ký gửi nhưng chưa chọn điểm ký gửi.',
        }}
      />,
      { wrapper: Wrapper },
    );

    expect(await screen.findByTestId('stockin-draft-restored')).toBeInTheDocument();
    expect(screen.getByLabelText('Mô tả bán hàng')).toHaveValue('');
    expect(screen.getByAltText('p1.jpg')).toHaveAttribute('src', 'https://cdn.rehome.test/p1.jpg');

    // Add a second photo and reload #2 -> description still stays empty and both photos persist
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), new File(['2'], 'p2.jpg', { type: 'image/jpeg' }));
    await screen.findByText('p2.jpg · Đã tải ảnh gốc');

    second.unmount();
    render(
      <StockInForm
        receipt={{ id: 'rcpt-draft-1', formId: 'form-seed-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 160000 }}
        form={{
          id: 'form-seed-1',
          productName: 'Áo thun Uniqlo AIRism xám',
          categoryId: 'cat-1',
          brandId: 'brand-1',
          description: 'Mới mặc 2 lần, còn rất mới, định ký gửi nhưng chưa chọn điểm ký gửi.',
        }}
      />,
      { wrapper: Wrapper },
    );

    expect(await screen.findByTestId('stockin-draft-restored')).toBeInTheDocument();
    expect(screen.getByLabelText('Mô tả bán hàng')).toHaveValue('');
    expect(screen.getByAltText('p1.jpg')).toBeInTheDocument();
    expect(screen.getByAltText('p2.jpg')).toBeInTheDocument();
  });

  it('separates uploading (no warning + loading button), 100% processing label, and failed photo (red border + retry/delete + warning)', async () => {
    let firstProgress;
    let resolveFirst;
    let rejectSecond;
    vi.spyOn(inventoryService, 'upload')
      .mockImplementationOnce(
        (_file, opts) =>
          new Promise((resolve) => {
            firstProgress = opts?.onUploadProgress;
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSecond = reject;
          }),
      );

    const user = userEvent.setup();
    render(
      <StockInForm receipt={{ id: 'rcpt-draft-1', confirmedAt: '2026-12-01T08:00:00Z', agreedPrice: 450000 }} />,
      { wrapper: Wrapper },
    );

    await user.type(await screen.findByLabelText('Tên sản phẩm'), 'Áo kiểu Adidas');
    await user.selectOptions(screen.getByLabelText('Danh mục'), 'cat-1');
    await user.selectOptions(screen.getByLabelText('Thương hiệu'), 'brand-1');

    // 1. Đang tải: không hiện khung cảnh báo, nút chuyển thành "Đang tải ảnh lên..." (disabled)
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), new File(['1'], 'upload1.jpg', { type: 'image/jpeg' }));
    const uploadingBtn = await screen.findByRole('button', { name: 'Đang tải ảnh lên...' });
    expect(uploadingBtn).toBeDisabled();
    expect(screen.queryByTestId('stockin-disabled-reason')).not.toBeInTheDocument();

    // 2. Đã gửi 100% nhưng server chưa trả: hiện "Đang xử lý..." thay vì "100%"
    firstProgress?.({ loaded: 100, total: 100 });
    expect(await screen.findAllByText('Đang xử lý...')).not.toHaveLength(0);
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stockin-disabled-reason')).not.toBeInTheDocument();

    // Hoàn tất tải -> nút sáng lại
    resolveFirst({ url: 'https://cdn.rehome.test/upload1.jpg' });
    await screen.findByText('upload1.jpg · Đã tải ảnh gốc');
    const readyBtn = screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' });
    await waitFor(() => expect(readyBtn).toBeEnabled());

    // 3. Tải ảnh thứ 2 bị lỗi -> viền đỏ + nút "Thử lại" / "Xoá" + khung cảnh báo riêng
    await user.upload(screen.getByLabelText('Ảnh sản phẩm'), new File(['2'], 'broken.jpg', { type: 'image/jpeg' }));
    rejectSecond(new Error('Lỗi mạng'));

    const failedReason = await screen.findByTestId('stockin-disabled-reason');
    expect(failedReason).toHaveTextContent('Có ảnh tải lỗi, thử lại hoặc xoá ảnh đó.');
    const retryBtn = screen.getByRole('button', { name: 'Thử lại' });
    const deleteBtn = screen.getByRole('button', { name: 'Xoá' });
    expect(retryBtn).toBeInTheDocument();
    expect(deleteBtn).toBeInTheDocument();

    const failedCard = retryBtn.closest('[data-photo-status="FAILED"]');
    expect(failedCard).toHaveClass('border-[#D92D20]');
    expect(readyBtn).toBeDisabled();

    // Xoá ảnh lỗi -> cảnh báo biến mất và nút nhập sáng trở lại (vì ảnh 1 đã hợp lệ)
    await user.click(deleteBtn);
    await waitFor(() => {
      expect(screen.queryByTestId('stockin-disabled-reason')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' })).toBeEnabled();
    });
  });
});
