import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import CategoryBrandPage from '../../../../src/features/moderator/pages/CategoryBrandPage.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import ToastContainer from '../../../../src/components/common/ToastContainer.jsx';
import { catalogService } from '../../../../src/features/moderator/services/warehouseApi.js';

const auth = vi.hoisted(() => ({
  user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho A' },
  isAuthenticated: true,
}));
vi.mock('../../../../src/context/AuthContext.jsx', () => ({ useAuth: () => auth }));

vi.mock('../../../../src/features/moderator/services/warehouseApi.js', () => ({
  catalogService: {
    list: vi.fn().mockResolvedValue({
      categories: [
        { id: 'cat-new', name: 'Phụ kiện mới', slot: 'NONE', hidden: false, status: 'ACTIVE' },
        { id: 'cat-used', name: 'Áo khoác cũ', slot: 'TOP', hidden: false, status: 'ACTIVE' },
      ],
      brands: [
        { id: 'brand-new', name: 'Brand Mới Chưa Dùng', hidden: false, status: 'ACTIVE' },
      ],
    }),
    save: vi.fn().mockResolvedValue(true),
    hide: vi.fn().mockResolvedValue(true),
    delete: vi.fn(),
  },
}));

function Wrapper({ children }) {
  return (
    <MemoryRouter initialEntries={['/moderator/categories?tab=categories']}>
      <Phase2Provider>
        <ToastProvider>
          {children}
          <ToastContainer />
        </ToastProvider>
      </Phase2Provider>
    </MemoryRouter>
  );
}

describe('CategoryBrandPage - Delete & Soft-Hide Safeguards (DM-01 & F-145)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    catalogService.list.mockResolvedValue({
      categories: [
        { id: 'cat-new', name: 'Phụ kiện mới', slot: 'NONE', hidden: false, status: 'ACTIVE' },
        { id: 'cat-used', name: 'Áo khoác cũ', slot: 'TOP', hidden: false, status: 'ACTIVE' },
      ],
      brands: [
        { id: 'brand-new', name: 'Brand Mới Chưa Dùng', hidden: false, status: 'ACTIVE' },
      ],
    });
  });

  it('permanently deletes a category when it has no referenced products', async () => {
    catalogService.delete.mockResolvedValueOnce(true);

    render(<CategoryBrandPage />, { wrapper: Wrapper });

    expect(await screen.findByText('Phụ kiện mới')).toBeInTheDocument();

    // Click "Xóa" on the first category row
    const deleteBtns = screen.getAllByRole('button', { name: /^Xóa$/i });
    fireEvent.click(deleteBtns[0]);

    // Delete confirmation modal should open
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Xác nhận xóa/i })).toBeInTheDocument();

    // Confirm deletion
    const confirmBtn = screen.getByRole('button', { name: /Xác nhận xóa/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(catalogService.delete).toHaveBeenCalledWith('category', 'cat-new');
    });

    // Success toast should appear
    expect(await screen.findByText(/Đã xóa vĩnh viễn/i)).toBeInTheDocument();
  });

  it('automatically soft-hides and informs moderator when category has historical references (F-145)', async () => {
    // Simulate 409 Conflict from backend
    const conflictError = new Error('CATEGORY_HAS_PRODUCTS');
    conflictError.status = 409;
    catalogService.delete.mockRejectedValueOnce(conflictError);
    catalogService.hide.mockResolvedValueOnce(true);

    render(<CategoryBrandPage />, { wrapper: Wrapper });

    expect(await screen.findByText('Áo khoác cũ')).toBeInTheDocument();

    const deleteBtns = screen.getAllByRole('button', { name: /^Xóa$/i });
    fireEvent.click(deleteBtns[1]);

    expect(screen.getByRole('heading', { name: /Xác nhận xóa/i })).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: /Xác nhận xóa/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(catalogService.delete).toHaveBeenCalledWith('category', 'cat-used');
      expect(catalogService.hide).toHaveBeenCalledWith('category', 'cat-used');
    });

    // Toast informing auto-hide according to F-145
    expect(await screen.findByText(/bảo toàn dữ liệu.*F-145/i)).toBeInTheDocument();
  });

  it('displays clear duplicate-name (409) error in CatalogEditor and clears it when name changes', async () => {
    const dupError = new Error('Category name already exists');
    dupError.status = 409;
    dupError.code = 'CATEGORY_NAME_ALREADY_EXISTS';
    catalogService.save.mockRejectedValueOnce(dupError);

    render(<CategoryBrandPage />, { wrapper: Wrapper });
    expect(await screen.findByText('Áo khoác cũ')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Thêm danh mục/i }));
    const input = screen.getByPlaceholderText(/VD: Áo khoác dạ/i);
    fireEvent.change(input, { target: { value: 'Áo khoác cũ' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu danh mục/i }));

    expect(
      await screen.findByText(/Danh mục "Áo khoác cũ" đã tồn tại trên hệ thống, vui lòng chọn tên khác\./i)
    ).toBeInTheDocument();

    // Editing the name must clear the stale 409 duplicate error
    fireEvent.change(input, { target: { value: 'Áo khoác mới' } });
    await waitFor(() => {
      expect(
        screen.queryByText(/đã tồn tại trên hệ thống, vui lòng chọn tên khác\./i)
      ).not.toBeInTheDocument();
    });
  });
});

describe('CategoryBrandPage - Multi-dimensional Filter (DM-01)', () => {
  const filterCategories = [
    { id: 'c1', name: 'Áo sơ mi', slot: 'TOP', tryonSlot: 'TOP', hidden: false, status: 'ACTIVE' },
    { id: 'c2', name: 'Quần jeans', slot: 'BOTTOM', tryonSlot: 'BOTTOM', hidden: false, status: 'ACTIVE' },
    { id: 'c3', name: 'Đầm dạ hội', slot: 'DRESS', tryonSlot: 'DRESS', hidden: true, status: 'HIDDEN' },
    { id: 'c4', name: 'Áo len', slot: 'TOP', tryonSlot: 'TOP', hidden: true, status: 'HIDDEN' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    catalogService.list.mockResolvedValue({
      categories: filterCategories,
      brands: [{ id: 'b1', name: 'Zara', hidden: false, status: 'ACTIVE' }],
    });
  });

  it('filters categories by TryOn Slot (TOP, BOTTOM, DRESS)', async () => {
    render(<CategoryBrandPage />, { wrapper: Wrapper });

    expect(await screen.findByText('Áo sơ mi')).toBeInTheDocument();
    expect(screen.getByText('Quần jeans')).toBeInTheDocument();
    expect(screen.getByText('Đầm dạ hội')).toBeInTheDocument();
    expect(screen.getByText('Áo len')).toBeInTheDocument();

    const slotSelect = screen.getByLabelText(/Lọc slot thử đồ|Slot thử đồ AI/i);
    fireEvent.change(slotSelect, { target: { value: 'TOP' } });

    expect(screen.getByText('Áo sơ mi')).toBeInTheDocument();
    expect(screen.getByText('Áo len')).toBeInTheDocument();
    expect(screen.queryByText('Quần jeans')).not.toBeInTheDocument();
    expect(screen.queryByText('Đầm dạ hội')).not.toBeInTheDocument();
  });

  it('filters categories by Status (ACTIVE vs HIDDEN)', async () => {
    render(<CategoryBrandPage />, { wrapper: Wrapper });

    await screen.findByText('Áo sơ mi');

    const statusSelect = screen.getByLabelText(/Lọc trạng thái/i);
    fireEvent.change(statusSelect, { target: { value: 'ACTIVE' } });

    expect(screen.getByText('Áo sơ mi')).toBeInTheDocument();
    expect(screen.getByText('Quần jeans')).toBeInTheDocument();
    expect(screen.queryByText('Đầm dạ hội')).not.toBeInTheDocument();
    expect(screen.queryByText('Áo len')).not.toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: 'HIDDEN' } });
    expect(screen.queryByText('Áo sơ mi')).not.toBeInTheDocument();
    expect(screen.queryByText('Quần jeans')).not.toBeInTheDocument();
    expect(screen.getByText('Đầm dạ hội')).toBeInTheDocument();
    expect(screen.getByText('Áo len')).toBeInTheDocument();
  });

  it('filters categories simultaneously by Keyword, Slot, and Status', async () => {
    render(<CategoryBrandPage />, { wrapper: Wrapper });

    await screen.findByText('Áo sơ mi');

    const searchInput = screen.getByPlaceholderText(/Tìm danh mục/i);
    const slotSelect = screen.getByLabelText(/Lọc slot thử đồ|Slot thử đồ AI/i);
    const statusSelect = screen.getByLabelText(/Lọc trạng thái/i);

    fireEvent.change(searchInput, { target: { value: 'Áo' } });
    fireEvent.change(slotSelect, { target: { value: 'TOP' } });
    fireEvent.change(statusSelect, { target: { value: 'HIDDEN' } });

    expect(screen.getByText('Áo len')).toBeInTheDocument();
    expect(screen.queryByText('Áo sơ mi')).not.toBeInTheDocument();
    expect(screen.queryByText('Quần jeans')).not.toBeInTheDocument();
    expect(screen.queryByText('Đầm dạ hội')).not.toBeInTheDocument();
  });

  it('renders bordered search input, filter empty reset, and preserves slot/country on unhide', async () => {
    catalogService.list.mockResolvedValue({
      categories: [
        { id: 'c-none', name: 'Túi vải', slot: 'NONE', tryonSlot: 'NONE', hidden: false, status: 'HIDDEN' },
      ],
      brands: [
        { id: 'b-hidden', name: 'Muji', country: 'Nhật Bản', hidden: true, status: 'HIDDEN' },
      ],
    });

    render(<CategoryBrandPage />, { wrapper: Wrapper });

    await screen.findByText('Túi vải');

    // Search input must have visible border class
    const searchInput = screen.getByPlaceholderText(/Tìm danh mục/i);
    expect(searchInput.className).toContain('border ');

    // Item with status === 'HIDDEN' renders Hiện lại button even if boolean hidden is false
    const unhideBtn = screen.getByRole('button', { name: /Hiện lại/i });
    fireEvent.click(unhideBtn);
    await waitFor(() => {
      expect(catalogService.save).toHaveBeenCalledWith(
        'category',
        'c-none',
        expect.objectContaining({ name: 'Túi vải', tryonSlot: 'NONE', status: 'ACTIVE' }),
        expect.anything()
      );
    });

    // Filtering by slot with 0 matches shows reset filter button
    const slotSelect = screen.getByLabelText(/Lọc slot thử đồ|Slot thử đồ AI/i);
    fireEvent.change(slotSelect, { target: { value: 'DRESS' } });
    expect(screen.getByText(/Không có danh mục nào khớp với bộ lọc hiện tại/i)).toBeInTheDocument();
    const resetBtns = screen.getAllByRole('button', { name: /Đặt lại bộ lọc/i });
    fireEvent.click(resetBtns[resetBtns.length - 1]);
    expect(screen.getByText('Túi vải')).toBeInTheDocument();
  });
});
