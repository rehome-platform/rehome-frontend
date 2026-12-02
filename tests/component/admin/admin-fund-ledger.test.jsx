import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminFundLedgerSection from '../../../src/features/admin/components/AdminFundLedgerSection.jsx';
import AdminFundLedgerPage from '../../../src/features/admin/pages/AdminFundLedgerPage.jsx';
import AdminSidebar from '../../../src/features/admin/components/AdminSidebar.jsx';
import AdminHeader from '../../../src/features/admin/components/AdminHeader.jsx';
import adminApi from '../../../src/features/admin/services/adminApi.js';

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    loading: false,
    user: { fullName: 'Quản trị viên', email: 'admin@rehome.vn', role: 'admin' },
    logout: vi.fn(),
  }),
}));

vi.mock('../../../src/features/admin/services/adminApi.js', () => ({
  default: {
    getFundLedger: vi.fn(),
  },
}));

describe('AdminFundLedgerSection', () => {
  const samplePage = {
    content: [
      {
        id: 'tx-1',
        transactionNo: 'FTX-1001',
        type: 'ORDER_PAYOUT',
        amount: -900000,
        balanceAfter: 2100000,
        status: 'SUCCESS',
        note: 'Giải ngân cho người bán',
        createdAt: '2026-11-11T09:00:00Z',
        relatedAccount: { accountId: 'acc-1', email: 'seller@rehome.vn' },
        referenceTransaction: { id: 'mtx-1', transactionNo: 'MTX-9001', type: 'ORDER_PAYOUT', amount: 900000 },
        relatedOrderId: 'ord-1',
        relatedOrderNo: 'ORD-2026-001',
        commissionAmount: 100000,
      },
      {
        id: 'tx-2',
        transactionNo: 'FTX-1000',
        type: 'COMMISSION_REVENUE',
        amount: 100000,
        balanceAfter: 3000000,
        status: 'SUCCESS',
        note: 'Thu hoa hồng',
        createdAt: '2026-11-11T08:30:00Z',
        relatedAccount: null,
        referenceTransaction: null,
        relatedOrderNo: null,
        commissionAmount: null,
      },
    ],
    page: 0,
    size: 10,
    totalElements: 12,
    totalPages: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    adminApi.getFundLedger.mockResolvedValue(samplePage);
  });

  it('renders ledger entries including null legacy counterparts', async () => {
    render(<AdminFundLedgerSection from="2026-11-01" to="2026-11-11" />);

    expect(await screen.findByText('FTX-1001')).toBeInTheDocument();
    expect(screen.getByText('FTX-1000')).toBeInTheDocument();

    const region = screen.getByRole('region', { name: 'Bảng giao dịch' });
    expect(region).toHaveAttribute('tabindex', '0');

    expect(adminApi.getFundLedger).toHaveBeenCalledWith({
      from: '2026-11-01',
      to: '2026-11-11',
      type: undefined,
      page: 0,
      size: 10,
    });
  });

  it('filters by transaction type, paginates, and ignores stale responses', async () => {
    let resolveSlow;
    adminApi.getFundLedger
      .mockResolvedValueOnce(samplePage)
      .mockResolvedValueOnce({
        content: [
          {
            id: 'tx-p2',
            transactionNo: 'FTX-PAGE2',
            type: 'WITHDRAWAL_FEE_REVENUE',
            amount: 25000,
            balanceAfter: 3025000,
            status: 'SUCCESS',
            note: 'Phí rút trang 2',
            createdAt: '2026-11-11T11:00:00Z',
            relatedAccount: null,
            referenceTransaction: null,
          },
        ],
        page: 1,
        size: 10,
        totalElements: 12,
        totalPages: 2,
      })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSlow = resolve; }))
      .mockResolvedValueOnce({
        content: [
          {
            id: 'tx-next',
            transactionNo: 'FTX-FAST',
            type: 'WITHDRAWAL_FEE_REVENUE',
            amount: 25000,
            balanceAfter: 3025000,
            status: 'SUCCESS',
            note: 'Phí rút nhanh',
            createdAt: '2026-11-11T11:00:00Z',
            relatedAccount: null,
            referenceTransaction: null,
          },
        ],
        page: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1,
      });

    render(<AdminFundLedgerSection from="2026-11-01" to="2026-11-11" />);
    await screen.findByText('FTX-1001');

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(await screen.findByText('FTX-PAGE2')).toBeInTheDocument();
    expect(adminApi.getFundLedger).toHaveBeenLastCalledWith({
      from: '2026-11-01',
      to: '2026-11-11',
      type: undefined,
      page: 1,
      size: 10,
    });

    fireEvent.change(screen.getByLabelText('Lọc loại giao dịch'), {
      target: { value: 'ORDER_PAYOUT' },
    });

    await waitFor(() =>
      expect(adminApi.getFundLedger).toHaveBeenLastCalledWith({
        from: '2026-11-01',
        to: '2026-11-11',
        type: 'ORDER_PAYOUT',
        page: 0,
        size: 10,
      })
    );

    fireEvent.change(screen.getByLabelText('Lọc loại giao dịch'), {
      target: { value: 'WITHDRAWAL_FEE_REVENUE' },
    });
    expect(await screen.findByText('FTX-FAST')).toBeInTheDocument();

    resolveSlow({
      content: [
        {
          id: 'tx-stale',
          transactionNo: 'FTX-STALE',
          type: 'REFUND',
          amount: -1000,
          balanceAfter: 0,
          status: 'SUCCESS',
          createdAt: '2026-11-11T07:00:00Z',
        },
      ],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
    });

    await waitFor(() => {
      expect(screen.queryByText('FTX-STALE')).not.toBeInTheDocument();
      expect(screen.getByText('FTX-FAST')).toBeInTheDocument();
    });
  });
});

describe('AdminFundLedgerPage & Admin navigation for Tổng quan and Giao dịch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T12:00:00Z'));
    adminApi.getFundLedger.mockResolvedValue({
      content: [
        {
          id: 'tx-1',
          transactionNo: 'FTX-500',
          type: 'COMMISSION_REVENUE',
          amount: 100000,
          balanceAfter: 3000000,
          status: 'SUCCESS',
          note: 'Thu hoa hồng',
          createdAt: '2026-11-11T09:00:00Z',
          relatedAccount: null,
          referenceTransaction: null,
        },
      ],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the ledger on its own page', async () => {
    render(<AdminFundLedgerPage />);
    expect(await screen.findByText('FTX-500')).toBeInTheDocument();
  });

  it('filters the ledger by the page period (default: this month in Vietnam time)', async () => {
    render(<AdminFundLedgerPage />);
    const period = screen.getByRole('combobox', { name: 'Khoảng thời gian' });
    expect(period).toHaveValue('MONTH');

    await waitFor(() =>
      expect(adminApi.getFundLedger).toHaveBeenLastCalledWith({
        from: '2026-11-01',
        to: '2026-11-11',
        type: undefined,
        page: 0,
        size: 10,
      }),
    );

    fireEvent.change(period, { target: { value: 'ALL' } });
    await waitFor(() =>
      expect(adminApi.getFundLedger).toHaveBeenLastCalledWith({
        from: undefined,
        to: undefined,
        type: undefined,
        page: 0,
        size: 10,
      }),
    );
  });

  it('rejects a reversed custom range without calling the ledger API again', async () => {
    render(<AdminFundLedgerPage />);
    await screen.findByText('FTX-500');

    fireEvent.change(screen.getByRole('combobox', { name: 'Khoảng thời gian' }), {
      target: { value: 'CUSTOM' },
    });
    const callsBefore = adminApi.getFundLedger.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-11-15' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-11-10' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc',
    );
    expect(adminApi.getFundLedger).toHaveBeenCalledTimes(callsBefore);
  });

  it('lists Tổng quan then Giao dịch at the top of the sidebar', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AdminSidebar />
      </MemoryRouter>,
    );

    const links = screen.getAllByRole('link');
    const labels = links.map((a) => a.textContent.trim());
    const overviewIdx = labels.findIndex((t) => t.includes('Tổng quan'));
    const ledgerIdx = labels.findIndex((t) => t.includes('Giao dịch'));
    expect(links[overviewIdx]).toHaveAttribute('href', '/admin');
    expect(links[ledgerIdx]).toHaveAttribute('href', '/admin/fund-ledger');
    expect(ledgerIdx).toBe(overviewIdx + 1);
    expect(labels.some((t) => t.includes('Tổng quan & Quỹ nền tảng'))).toBe(false);
  });

  it('highlights only the current page link', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/admin/fund-ledger']}>
        <AdminSidebar />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Giao dịch/ }).className).toContain('bg-[#006B2C]');
    expect(screen.getByRole('link', { name: /Tổng quan/ }).className).not.toContain('bg-[#006B2C]');

    rerender(
      <MemoryRouter initialEntries={['/admin']} key="overview">
        <AdminSidebar />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Tổng quan/ }).className).toContain('bg-[#006B2C]');
    expect(screen.getByRole('link', { name: /Giao dịch/ }).className).not.toContain('bg-[#006B2C]');
  });

  it.each([
    ['/admin', 'Tổng quan điều hành'],
    ['/admin/fund-ledger', 'Giao dịch'],
  ])('shows header title for %s', (route, title) => {
    render(
      <MemoryRouter initialEntries={[route]}>
        <AdminHeader />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  });
});
