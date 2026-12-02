import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import WarehouseHomePage from '../../../../src/features/moderator/pages/WarehouseHomePage.jsx';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import WarehouseInventoryPage from '../../../../src/features/moderator/pages/WarehouseInventoryPage.jsx';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import {
  formatQueueTimestamp,
  formatWaitTime,
  resolveQueueDetailLabels,
  resolveQueueFullName,
  resolveQueueRefCode,
  sortQueueItems,
} from '../../../../src/features/moderator/models/queueModel.js';
import {
  WAREHOUSE_REASON,
  WAREHOUSE_UNCLASSIFIED_LABEL,
  resolveProductStatusLabel,
} from '../../../../src/constants/productStatus.js';
import {
  PRELOAD_RELOAD_KEY,
  registerVitePreloadErrorHandler,
} from '../../../../src/utils/preloadErrorHandler.js';
import {
  endTermService,
  inventoryService,
  queueService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import { AuthContext } from '../../../../src/context/AuthContext.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';

vi.mock('../../../../src/components/notification/index.js', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

const modUser = {
  id: 'mod-a',
  accountId: 'mod-a',
  fullName: 'Phạm Thị Thu Hà',
  email: 'ha@rehome.vn',
  role: 'MODERATOR',
  warehouseId: 'wh-1',
  warehouseName: 'Điểm ký gửi TP.HCM',
};

function renderWithApp(ui, initialEntry = '/moderator/queue') {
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
              <Route path="/moderator" element={ui} />
              <Route path="/moderator/queue" element={ui} />
              <Route path="/moderator/counter" element={ui} />
              <Route path="/moderator/inventory" element={ui} />
              <Route path="/moderator/inventory/:sku" element={ui} />
              <Route path="/moderator/end-of-term" element={ui} />
              <Route path="/moderator/consignments/:id" element={<div>Màn chi tiết ký gửi</div>} />
              <Route path="/moderator/packing" element={<div>Màn đóng gói</div>} />
            </Routes>
          </MemoryRouter>
        </Phase2Provider>
      </ToastProvider>
    </AuthContext.Provider>,
  );
}

describe('Moderator UX Batch 2 (Per-row loading bug, U12-U15, U17-U21, W48)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('Bug fix: clicking "Nhận & xử lý" shows loading spinner ONLY on the clicked row', async () => {
    let resolveClaim;
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'q-row-1',
        refId: 'form-1',
        refCode: 'CF-2026-0001',
        type: 'FORM_REVIEW',
        itemName: 'Áo kiểu Adidas',
        targetName: 'Áo kiểu Adidas',
        fullName: 'Nguyễn Văn An',
        claimedBy: null,
        createdAt: '2026-12-02T05:00:00Z',
      },
      {
        queueId: 'q-row-2',
        refId: 'form-2',
        refCode: 'CF-2026-0002',
        type: 'FORM_REVIEW',
        itemName: 'Áo dài Zara',
        targetName: 'Áo dài Zara',
        fullName: 'Trần Thị Bình',
        claimedBy: null,
        createdAt: '2026-12-02T06:00:00Z',
      },
    ]);
    vi.spyOn(queueService, 'claim').mockImplementation(
      () => new Promise((resolve) => {
        resolveClaim = resolve;
      }),
    );

    renderWithApp(<ConsignmentQueuePage />, '/moderator/queue');

    const row1 = (await screen.findByText('Áo kiểu Adidas')).closest('tr');
    const row2 = screen.getByText('Áo dài Zara').closest('tr');
    const btn1 = within(row1).getByRole('button', { name: 'Nhận & xử lý' });
    const btn2 = within(row2).getByRole('button', { name: 'Nhận & xử lý' });

    fireEvent.click(btn1);

    await waitFor(() => {
      expect(btn1.querySelector('.animate-spin')).not.toBeNull();
    });
    expect(btn2.querySelector('.animate-spin')).toBeNull();
    expect(btn2).toBeDisabled();

    resolveClaim({ ok: true });
    expect(await screen.findByText('Màn chi tiết ký gửi')).toBeInTheDocument();
  });

  it('U13, U17, U18: defaults to Chờ lâu nhất, pins mine on top, applies >48h red and 24-48h yellow, merges Tạo lúc into Đã chờ, and opens popup on row click', async () => {
    const now = new Date(2026, 11, 2, 12, 19, 0).getTime();
    vi.spyOn(Date, 'now').mockReturnValue(now);

    expect(formatQueueTimestamp(new Date(2026, 11, 2, 10, 19, 0))).toBe('10:19 02/12/2026');
    expect(formatWaitTime(120)).toBe('2 giờ');

    const mineNewest = {
      queueId: 'q-mine',
      refId: 'form-mine',
      refCode: 'CF-2026-0003',
      type: 'FORM_REVIEW',
      itemName: 'Áo sơ mi mình giữ',
      fullName: 'Đặng Văn',
      claimedBy: 'mod-a',
      createdAt: new Date(now - 2 * 3600 * 1000).toISOString(),
    };
    const overdueItem = {
      queueId: 'q-overdue',
      refId: 'form-overdue',
      refCode: 'CF-2026-0001',
      type: 'FORM_REVIEW',
      itemName: 'Áo khoác quá hạn 50h',
      fullName: 'Nguyễn Văn An',
      claimedBy: null,
      createdAt: new Date(now - 50 * 3600 * 1000).toISOString(),
    };
    const warningItem = {
      queueId: 'q-warning',
      refId: 'form-warning',
      refCode: 'CF-2026-0002',
      type: 'INSPECTION',
      itemName: 'Áo blazer chờ 30h',
      fullName: 'Lê Hoàng Cường',
      claimedBy: null,
      createdAt: new Date(now - 30 * 3600 * 1000).toISOString(),
    };

    const sorted = sortQueueItems([warningItem, mineNewest, overdueItem], {
      sortOrder: 'oldest',
      pinUserId: 'mod-a',
    });
    expect(sorted.map((i) => i.queueId)).toEqual(['q-mine', 'q-overdue', 'q-warning']);

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(queueService, 'list').mockResolvedValue([warningItem, mineNewest, overdueItem]);

    renderWithApp(<ConsignmentQueuePage />, '/moderator/queue');

    await screen.findByText('Áo sơ mi mình giữ');

    // U17: sort select defaults to "Chờ lâu nhất" and no separate "Tạo lúc" column
    const sortSelect = screen.getByLabelText('Sắp xếp theo ngày');
    expect(sortSelect).toHaveValue('oldest');
    expect(within(sortSelect).getByRole('option', { name: 'Chờ lâu nhất' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Tạo lúc' })).not.toBeInTheDocument();

    // U13 + U17: order is mine -> >48h -> 24-48h
    const bodyRows = screen.getAllByRole('row').slice(1);
    expect(bodyRows[0]).toHaveTextContent('Áo sơ mi mình giữ');
    expect(bodyRows[1]).toHaveTextContent('Áo khoác quá hạn 50h');
    expect(bodyRows[2]).toHaveTextContent('Áo blazer chờ 30h');

    // U13 colors: >48h red, 24-48h yellow
    expect(bodyRows[1].className).toContain('border-l-[#D92D20]');
    expect(bodyRows[2].className).toContain('border-l-[#F79009]');

    // U18: timestamp "10:19 02/12/2026" and "2 giờ" inside Đã chờ cell
    expect(bodyRows[0]).toHaveTextContent('2 giờ');
    expect(bodyRows[0]).toHaveTextContent('10:19 02/12/2026');

    // U17: clicking the row itself opens popup; U18/U19/U20/U21 assertions inside popup
    fireEvent.click(bodyRows[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Mã:')).toBeInTheDocument();
    expect(within(dialog).getByText('CF-2026-0003')).toBeInTheDocument();
    expect(within(dialog).getByText('Món:')).toBeInTheDocument();
    expect(within(dialog).getByText('Người ký gửi:')).toBeInTheDocument();
    expect(within(dialog).getByText('Đặng Văn')).toBeInTheDocument();
    expect(within(dialog).getByText('10:19 02/12/2026 · đã chờ 2 giờ')).toBeInTheDocument();
  });

  it('U19, U20, U21: uses role-specific labels (Người ký gửi / Người mua / Tổ chức), refCode, and exact fullName from BE', async () => {
    expect(resolveQueueDetailLabels('FORM_REVIEW')).toEqual({ itemLabel: 'Món', subjectLabel: 'Người ký gửi' });
    expect(resolveQueueDetailLabels('PACKING')).toEqual({ itemLabel: 'Món', subjectLabel: 'Người mua' });
    expect(resolveQueueDetailLabels('DONATION_PICKUP')).toEqual({ itemLabel: 'Món', subjectLabel: 'Tổ chức' });
    expect(resolveQueueDetailLabels('ORG_VERIFICATION')).toEqual({ itemLabel: 'Tổ chức', subjectLabel: 'Người đại diện' });
    expect(resolveQueueRefCode({ refCode: 'OD-2026-0099', refId: '550e8400-e29b-41d4-a716-446655440000' })).toBe('OD-2026-0099');
    expect(resolveQueueFullName({ fullName: 'Đặng Văn', subjectSubtitle: 'ignored' })).toBe('Đặng Văn');

    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'q-pack-1',
        refId: '550e8400-e29b-41d4-a716-446655440010',
        refCode: 'OD-2026-0099',
        orderNo: 'OD-2026-0099',
        type: 'PACKING',
        itemName: 'Áo sơ mi linen Uniqlo',
        targetName: 'OD-2026-0099',
        fullName: 'Ngô Hải Phong',
        claimedBy: null,
        createdAt: '2026-12-02T03:00:00Z',
      },
    ]);

    renderWithApp(<ConsignmentQueuePage />, '/moderator/queue');
    const row = (await screen.findByText('Áo sơ mi linen Uniqlo')).closest('tr');
    fireEvent.click(row);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Mã:')).toBeInTheDocument();
    expect(within(dialog).getByText('OD-2026-0099')).toBeInTheDocument();
    expect(within(dialog).getByText('Món:')).toBeInTheDocument();
    expect(within(dialog).getByText('Người mua:')).toBeInTheDocument();
    expect(within(dialog).getByText('Ngô Hải Phong')).toBeInTheDocument();
  });

  it('U12: CounterPage right panel displays "Chưa tra cứu" before any lookup is submitted', () => {
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    renderWithApp(<CounterPage />, '/moderator/counter');
    expect(screen.getByText('Chưa tra cứu')).toBeInTheDocument();
  });

  it('U14 & W48: shows updated Vietnamese labels, "Chờ khách đến nhận lại" + hạn lấy, "Chờ khách lấy" filter, and claimedByName on EndOfTermPage', async () => {
    expect(resolveProductStatusLabel({ status: 'WAREHOUSE', warehouseReason: WAREHOUSE_REASON.TERM_EXPIRED })).toBe('Hết kỳ – chờ xử lý');
    expect(resolveProductStatusLabel({ status: 'WAREHOUSE' })).toBe('Đang giữ tại điểm ký gửi');
    expect(WAREHOUSE_UNCLASSIFIED_LABEL).toBe('Đang giữ tại điểm ký gửi');
    expect(resolveProductStatusLabel({ status: 'WITHDRAWN', pendingTakeBack: true })).toBe('Chờ khách đến nhận lại');

    const futureDeadline = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(inventoryService, 'list').mockResolvedValue({
      items: [
        {
          sku: 'HCM-TB-001',
          id: 'HCM-TB-001',
          name: 'Đầm midi chờ khách lấy',
          status: 'WITHDRAWN',
          pendingTakeBack: true,
          takeBackDeadline: futureDeadline,
          currentPrice: 250000,
        },
      ],
      totalElements: 1,
      totalPages: 1,
    });

    const { unmount } = renderWithApp(<WarehouseInventoryPage />, '/moderator/inventory');
    expect(await screen.findByText('Đầm midi chờ khách lấy')).toBeInTheDocument();
    expect(screen.getByText('Chờ khách đến nhận lại')).toBeInTheDocument();
    expect(screen.getByText(/Hạn lấy:/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chờ khách lấy' })).toBeInTheDocument();
    unmount();

    // InventoryDetailPage shows take-back banner with hạn lấy
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      sku: 'HCM-TB-001',
      id: 'HCM-TB-001',
      name: 'Đầm midi chờ khách lấy',
      status: 'WITHDRAWN',
      pendingTakeBack: true,
      takeBackDeadline: futureDeadline,
      memberCode: 'MB000001',
      memberFullName: 'Nguyễn Văn An',
    });
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);
    const detailView = renderWithApp(<InventoryDetailPage />, '/moderator/inventory/HCM-TB-001');
    expect(await screen.findByText('CHỜ KHÁCH ĐẾN NHẬN LẠI')).toBeInTheDocument();
    expect(screen.getByText(/Hạn lấy:/)).toBeInTheDocument();
    detailView.unmount();

    // EndOfTermPage shows other moderator's fullName from BE claimedByName
    vi.spyOn(endTermService, 'list').mockResolvedValue({ items: [], totalElements: 0, totalPages: 0 });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-other-1',
        productId: 'HCM-RC-001',
        productName: 'Áo dạ ký gửi lại',
        currentPrice: 300000,
        previousAgreedPrice: 280000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 320000,
        claimedBy: 'mod-other',
        claimedByName: 'Trần Minh Quang',
      },
    ]);
    renderWithApp(<EndOfTermPage />, '/moderator/end-of-term');
    expect(await screen.findByText('Moderator khác đang giữ (Trần Minh Quang)')).toBeInTheDocument();
  });

  it('U15: catches vite:preloadError and reloads once via sessionStorage without looping', () => {
    const reloadSpy = vi.fn();
    const listeners = {};
    const fakeStorage = new Map();
    const fakeWindow = {
      addEventListener: (name, fn) => {
        listeners[name] = fn;
      },
      removeEventListener: (name) => {
        delete listeners[name];
      },
      sessionStorage: {
        getItem: (k) => (fakeStorage.has(k) ? fakeStorage.get(k) : null),
        setItem: (k, v) => fakeStorage.set(k, String(v)),
      },
      location: { reload: reloadSpy },
    };

    const cleanup = registerVitePreloadErrorHandler(fakeWindow);
    const preventDefault1 = vi.fn();
    listeners['vite:preloadError']({ preventDefault: preventDefault1 });

    expect(preventDefault1).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(fakeStorage.get(PRELOAD_RELOAD_KEY)).toBe('1');

    // Second error in same session must NOT trigger another reload
    const preventDefault2 = vi.fn();
    listeners['vite:preloadError']({ preventDefault: preventDefault2 });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(preventDefault2).not.toHaveBeenCalled();

    cleanup();
    expect(listeners['vite:preloadError']).toBeUndefined();
  });

  it('WarehouseHomePage also spins only the clicked row on Nhận & xử lý', async () => {
    let resolveClaim;
    vi.spyOn(inventoryService, 'list').mockResolvedValue({ items: [], totalElements: 0 });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'home-q-1',
        refId: 'form-h-1',
        type: 'FORM_REVIEW',
        itemName: 'Món trang chủ 1',
        fullName: 'Nguyễn A',
        claimedBy: null,
        createdAt: '2026-12-01T01:00:00Z',
      },
      {
        queueId: 'home-q-2',
        refId: 'form-h-2',
        type: 'FORM_REVIEW',
        itemName: 'Món trang chủ 2',
        fullName: 'Trần B',
        claimedBy: null,
        createdAt: '2026-12-01T02:00:00Z',
      },
    ]);
    vi.spyOn(queueService, 'claim').mockImplementation(
      () => new Promise((resolve) => {
        resolveClaim = resolve;
      }),
    );

    renderWithApp(<WarehouseHomePage />, '/moderator');
    const row1 = (await screen.findByText('Món trang chủ 1')).closest('tr');
    const row2 = screen.getByText('Món trang chủ 2').closest('tr');
    const btn1 = within(row1).getByRole('button', { name: 'Nhận & xử lý' });
    const btn2 = within(row2).getByRole('button', { name: 'Nhận & xử lý' });

    fireEvent.click(btn1);
    await waitFor(() => {
      expect(btn1.querySelector('.animate-spin')).not.toBeNull();
    });
    expect(btn2.querySelector('.animate-spin')).toBeNull();
    expect(btn2).toBeDisabled();

    resolveClaim({ ok: true });
    expect(await screen.findByText('Màn chi tiết ký gửi')).toBeInTheDocument();
  });
});
