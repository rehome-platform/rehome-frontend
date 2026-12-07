import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import { counterService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { normalizeMemberTasks } from '../../../../src/features/moderator/models/warehouseModel.js';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="mod-layout">{children}</div>,
}));

const modUser = {
  id: 'mod-a',
  accountId: 'mod-a',
  email: 'ha@rehome.vn',
  role: 'MODERATOR',
  warehouseId: 'wh-1',
};

function renderCounter(initialEntry = '/moderator/counter?memberCode=MB000001') {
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
        <Phase2Provider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/moderator/counter" element={<CounterPage />} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('W50: CounterPage standardization (a, b, c, d, e)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sampleMember = {
    memberId: 'mem-1',
    accountId: 'mem-1',
    memberCode: 'MB000001',
    fullName: 'Nguyễn Văn An',
    phone: '0901234567',
  };

  it('W50b & W50c (unit): deduplicates handover items from section 1 and counts only actionable tasks', () => {
    const groups = normalizeMemberTasks({
      identityConfirmed: true,
      pendingForms: [
        // Actionable form (chờ kiểm định)
        {
          id: 'form-1',
          productName: 'Áo sơ mi mới duyệt',
          desiredPrice: 250000,
          status: 'APPROVED',
          resumeStep: 'START_INSPECTION',
        },
        // Non-actionable: Đang bán (should NOT count in actionableCount)
        {
          id: 'form-2',
          productName: 'Quần jean đang bán',
          desiredPrice: 300000,
          productSku: 'HCM-QJ-000002',
          productStatus: 'ON_SALE',
          resumeStep: 'COMPLETED',
        },
        // Non-actionable: Đã bán (should NOT count in actionableCount)
        {
          id: 'form-3',
          productName: 'Áo khoác đã bán',
          desiredPrice: 400000,
          productSku: 'HCM-AK-000003',
          productStatus: 'SOLD',
          resumeStep: 'COMPLETED',
        },
        // Non-actionable: Đã hoàn trả (should NOT count in actionableCount)
        {
          id: 'form-4',
          productName: 'Váy đã hoàn trả',
          desiredPrice: 350000,
          productSku: 'HCM-VA-000004',
          productStatus: 'RETURNED',
          resumeStep: 'COMPLETED',
        },
        // Duplicate of withdrawal item (section 2) -> MUST be removed from section 1!
        {
          id: 'form-dup-wd',
          productName: 'Áo thun rút giữa kỳ',
          desiredPrice: 150000,
          productSku: 'HCM-AT-000010',
          productStatus: 'WITHDRAWN',
          resumeStep: 'COMPLETED',
        },
        // Duplicate of end-of-term item (section 3) -> MUST be removed from section 1!
        {
          id: 'form-dup-eot',
          productName: 'Áo len hết kỳ',
          desiredPrice: 220000,
          productSku: 'HCM-AL-000011',
          productStatus: 'WITHDRAWN',
          resumeStep: 'COMPLETED',
        },
      ],
      pendingWithdrawals: [
        { id: 'wd-1', productId: 'HCM-AT-000010', productName: 'Áo thun rút giữa kỳ', feeCharged: 0 },
      ],
      pendingEndOfTerm: [
        { id: 'eot-1', productId: 'HCM-AL-000011', productName: 'Áo len hết kỳ' },
      ],
      pendingInvalidReturns: [],
      pendingDegradedItems: [],
    });

    // W50b: duplicates excluded from pendingForms
    expect(groups.pendingForms.map((f) => f.id)).toEqual(['form-1', 'form-2', 'form-3', 'form-4']);
    // W50c: only 1 actionable form + 1 withdrawal + 1 end-of-term = 3 (excludes ON_SALE, SOLD, RETURNED)
    expect(groups.actionableCount).toBe(3);
    expect(groups.totalCount).toBe(6);
  });

  it('W50a/b/c/d/e (UI): hides section 1 on HANDOVER filter, deduplicates, counts actionable only, numbers continuously, and formats stocked prices cleanly', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([sampleMember]);
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      identityConfirmed: true,
      identityExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      pendingForms: [
        // Chưa nhập kho -> vẫn hiện "Giá mong muốn"
        {
          id: 'form-approved',
          productName: 'Áo sơ mi chờ kiểm định',
          desiredPrice: 250000,
          status: 'APPROVED',
          resumeStep: 'START_INSPECTION',
        },
        // Đã nhận vào điểm ký gửi + BE trả về currentPrice -> hiện "Giá bán", bỏ "Giá mong muốn"
        {
          id: 'form-stocked-with-price',
          productName: 'Quần tây có giá bán',
          desiredPrice: 300000,
          currentPrice: 280000,
          productSku: 'HCM-QT-000001',
          productStatus: 'ON_SALE',
          resumeStep: 'COMPLETED',
        },
        // Đã nhận vào điểm ký gửi + BE không trả giá bán -> ẩn dòng giá, không hiện "Giá mong muốn"
        {
          id: 'form-stocked-no-price',
          productName: 'Áo khoác không có giá bán',
          desiredPrice: 450000,
          productSku: 'HCM-AK-000002',
          productStatus: 'SOLD',
          resumeStep: 'COMPLETED',
        },
        // Trùng với mục nhận lại cuối kỳ -> không được lặp lại ở mục 1
        {
          id: 'form-dup-eot',
          productName: 'Áo len hết kỳ',
          desiredPrice: 200000,
          productSku: 'HCM-AL-000099',
          productStatus: 'WITHDRAWN',
          resumeStep: 'COMPLETED',
        },
      ],
      pendingWithdrawals: [], // cố ý trống để test W50d không nhảy từ 1 -> 3 -> 5!
      pendingEndOfTerm: [
        { id: 'eot-99', productId: 'HCM-AL-000099', productName: 'Áo len hết kỳ' },
      ],
      pendingInvalidReturns: [],
      pendingDegradedItems: [
        { id: 'deg-1', productId: 'HCM-DG-000005', productName: 'Váy xuống cấp', paidAmount: 100000 },
      ],
    });

    renderCounter();

    // W50c + U9: 1 actionable form + 1 endOfTerm + 1 degraded = "3 việc đang chờ" (không đếm ON_SALE, SOLD)
    expect(await screen.findByText('3 việc đang chờ')).toBeInTheDocument();
    // Chấm đỏ chỉ hiển thị ở các tab thực sự có việc chờ (HANDOVER, INSPECTING, ALL) và không hiện ở tab trống (STOCK_IN, PENDING)
    expect(screen.getByTestId('counter-filter-dot-HANDOVER')).toBeInTheDocument();
    expect(screen.getByTestId('counter-filter-dot-INSPECTING')).toBeInTheDocument();
    expect(screen.queryByTestId('counter-filter-dot-STOCK_IN')).not.toBeInTheDocument();
    expect(screen.queryByTestId('counter-filter-dot-PENDING')).not.toBeInTheDocument();

    // U9 + W50d: Luồng "Cần làm ngay" xếp bàn giao trước -> ký gửi của khách sau, đánh số liên tục 1, 2, 3
    expect(screen.getByText('1. Khách đến nhận lại hàng hết kỳ ký gửi')).toBeInTheDocument();
    expect(screen.getByText('2. Khách đến nhận lại hàng xuống cấp')).toBeInTheDocument();
    expect(screen.getByText('3. Ký gửi của khách')).toBeInTheDocument();
    expect(screen.queryByText(/5\. Khách đến nhận lại hàng xuống cấp/)).not.toBeInTheDocument();

    // W50b: "Áo len hết kỳ" chỉ xuất hiện 1 lần (ở mục nhận lại cuối kỳ, không lặp ở mục ký gửi)
    expect(screen.getAllByText('Áo len hết kỳ')).toHaveLength(1);

    // W50e + U9:
    // - Món chưa nhận vào điểm ký gửi nằm trong "Cần làm ngay" với "Giá mong muốn"
    expect(screen.getByText(/Giá mong muốn:\s*250\.000/)).toBeInTheDocument();
    // - Các món ON_SALE / SOLD nằm trong "Món khác của khách" (thu gọn sẵn)
    expect(screen.queryByText('Quần tây có giá bán')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Món khác của khách/i }));
    // - Món đã nhập có giá bán -> hiện "Giá bán", không hiện "Giá mong muốn: 300.000"
    expect(screen.getByText(/Giá bán:/)).toBeInTheDocument();
    expect(screen.getByText(/280\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/Giá mong muốn:\s*300\.000/)).not.toBeInTheDocument();
    // - Món đã nhập không có giá bán -> ẩn dòng giá, không hiện "Giá mong muốn: 450.000"
    expect(screen.queryByText(/Giá mong muốn:\s*450\.000/)).not.toBeInTheDocument();

    // W50a + W50d: Khi lọc "Bàn giao / Nhận lại" -> ẩn mục ký gửi của khách và đánh số lại liên tục 1, 2!
    fireEvent.click(screen.getByRole('button', { name: 'Bàn giao / Nhận lại' }));
    expect(screen.queryByText(/Ký gửi của khách/)).not.toBeInTheDocument();
    expect(screen.getByText('1. Khách đến nhận lại hàng hết kỳ ký gửi')).toBeInTheDocument();
    expect(screen.getByText('2. Khách đến nhận lại hàng xuống cấp')).toBeInTheDocument();
  });
});
