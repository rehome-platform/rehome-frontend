import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ViolationReportsPage from '../../../../src/features/moderator/pages/ViolationReportsPage.jsx';
import { violationReportService } from '../../../../src/features/moderator/services/violationReportApi.js';

vi.mock('../../../../src/features/moderator/services/violationReportApi.js', () => ({
  violationReportService: {
    list: vi.fn(),
    getDetail: vi.fn(),
    resolveViolation: vi.fn(),
    dismissViolation: vi.fn(),
  },
}));

// Mock ModeratorLayout to render children directly
vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

describe('ViolationReportsPage UI & Design Tokens', () => {
  const mockReports = [
    {
      id: 'REP-01',
      targetType: 'POST',
      targetId: 'POST-98765432-ABCD',
      reportCount: 5, // isHighPriority >= 3
      sampleReason: 'Spam / Lừa đảo quảng cáo đánh bạc',
      oldestReportedAt: '2026-11-01T08:00:00Z',
      latestReportedAt: '2026-11-01T10:00:00Z',
    },
    {
      id: 'REP-02',
      targetType: 'CAMPAIGN',
      targetId: 'CAMP-12345678-EFGH',
      reportCount: 1, // normal priority
      sampleReason: 'Nghi ngờ thông tin chiến dịch không minh bạch',
      oldestReportedAt: '2026-11-02T09:00:00Z',
      latestReportedAt: '2026-11-02T09:00:00Z',
    },
  ];

  const mockDetail = {
    id: 'REP-01',
    targetType: 'POST',
    targetId: 'POST-98765432-ABCD',
    status: 'PENDING',
    reason: 'Quảng cáo cờ bạc trá hình',
    createdAt: '2026-11-01T08:00:00Z',
    targetSnapshot: {
      targetType: 'POST',
      targetId: 'POST-98765432-ABCD',
      organizationId: 'ORG-001',
      organizationDisplayName: 'Mái ấm Tình Thương Q7',
      postContent: 'Bài viết quảng cáo đánh bạc trái phép',
      postPhotoUrls: ['https://example.com/photo1.jpg'],
      postStatus: 'VISIBLE',
    },
    otherReports: [
      {
        id: 'REP-01-B',
        reporterId: 'MB-101-UUID',
        reason: 'Nội dung gây hiểu nhầm cho cộng đồng',
        status: 'PENDING',
        createdAt: '2026-11-01T10:00:00Z',
      },
    ],
    organizationViolationHistory: {
      organizationId: 'ORG-001',
      totalViolationCount: 1,
      actions: [
        {
          targetType: 'POST',
          targetId: 'POST-OLD-01',
          action: 'REMOVE_POST',
          reason: 'Vi phạm quy chuẩn cộng đồng',
          date: '2026-10-15T09:00:00Z',
        },
      ],
    },
  };

  it('renders table with Design Tokens styling and high priority badge', async () => {
    vi.mocked(violationReportService.list).mockResolvedValueOnce({
      data: mockReports,
      total: 2,
    });

    render(
      <MemoryRouter>
        <ViolationReportsPage />
      </MemoryRouter>
    );

    // Wait for data load
    await waitFor(() => {
      expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    });

    // Redundant group count pill, callout, and sampleReason column removed per FE-13
    expect(screen.queryByText('2 nhóm')).not.toBeInTheDocument();
    expect(screen.queryByText(/Hệ thống tự động gom các báo cáo trùng/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Spam \/ Lừa đảo quảng cáo đánh bạc/i)).not.toBeInTheDocument();

    // High priority badge (reportCount = 5) has bg-error, rounded-full
    const highPriorityBadge = screen.getByText('5 báo cáo');
    expect(highPriorityBadge.className).toContain('bg-error');
    expect(highPriorityBadge.className).toContain('rounded-full');

    // Normal priority badge (reportCount = 1) has neutral styling
    const normalPriorityBadge = screen.getByText('1 báo cáo');
    expect(normalPriorityBadge.className).toContain('rounded-full');
    expect(normalPriorityBadge.className).toContain('border-neutral');

    // Detail action buttons rendered per FE-13
    expect(screen.getAllByRole('button', { name: 'Xem chi tiết' })).toHaveLength(2);

    // Filter buttons rendered
    expect(screen.getByRole('button', { name: 'Chờ xử lý' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đã xử lý' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bác bỏ' })).toBeInTheDocument();
  });

  it('navigates to detail view with standardized Design Tokens on click', async () => {
    vi.mocked(violationReportService.list).mockResolvedValue({
      data: mockReports,
      total: 2,
    });
    vi.mocked(violationReportService.getDetail).mockImplementation(async (id) =>
      id === 'REP-01' ? mockDetail : null,
    );

    render(
      <MemoryRouter>
        <ViolationReportsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    });

    // Click on row of REP-01 ("5 báo cáo") to open detail
    fireEvent.click(screen.getByText('5 báo cáo').closest('tr'));

    // Detail view elements
    await waitFor(() => {
      expect(screen.getByText(/Chi tiết báo cáo & quyết định/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Chờ xử lý')).toBeInTheDocument();
    expect(screen.queryByText(/\b(PENDING|RESOLVED|DISMISSED)\b/)).not.toBeInTheDocument();
    expect(screen.getByText(/Nội dung bị báo cáo \(Bài viết\)/i)).toBeInTheDocument();
    expect(screen.getByText('Bài viết quảng cáo đánh bạc trái phép')).toBeInTheDocument();
    expect(screen.getByText(/Danh sách các lượt báo cáo từ Member \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1 lần vi phạm trước đây/i)).toBeInTheDocument();

    // Initially no destructive action is pre-selected -> submit button is disabled
    const idleBtn = screen.getByRole('button', { name: /Chọn quyết định xử lý/i });
    expect(idleBtn).toBeDisabled();
    expect(idleBtn.className).toContain('rounded-xl');

    // Selecting destructive action switches submit button to danger red with explicit label
    fireEvent.click(screen.getByRole('radio', { name: /Gỡ bài viết/i }));
    const submitBtn = screen.getByRole('button', { name: /Gỡ bài viết vi phạm/i });
    expect(submitBtn).toBeEnabled();
    expect(submitBtn.className).toContain('bg-[#D92D20]');
    expect(submitBtn.className).toContain('rounded-xl');

    // Back button guards unsaved selection with confirm dialog before returning to queue
    const backBtn = screen.getByTitle('Quay lại danh sách hàng đợi');
    fireEvent.click(backBtn);
    expect(await screen.findByText(/Thoát khỏi báo cáo đang xử lý\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thoát' }));
    await waitFor(() => {
      expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    });
  });

  it('enriches VP-01 queue rows with targetSnapshot organization name while keeping content preview in detail view', async () => {
    vi.mocked(violationReportService.list).mockResolvedValueOnce({
      data: [mockReports[0]],
      total: 1,
    });
    vi.mocked(violationReportService.getDetail).mockImplementation(async (id) =>
      id === 'REP-01' ? mockDetail : null,
    );

    render(
      <MemoryRouter>
        <ViolationReportsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Mái ấm Tình Thương Q7')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Bài viết quảng cáo đánh bạc trái phép/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(await screen.findByText(/Bài viết quảng cáo đánh bạc trái phép/i)).toBeInTheDocument();
  });

  it('renders only a single back button in RESOLVED detail view without duplicate bottom button', async () => {
    vi.mocked(violationReportService.list).mockResolvedValue({
      data: [mockReports[0]],
      total: 1,
    });
    vi.mocked(violationReportService.getDetail).mockResolvedValue({
      ...mockDetail,
      status: 'RESOLVED',
      resolutionReason: 'Đã gỡ bài viết vi phạm',
    });

    render(
      <MemoryRouter>
        <ViolationReportsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('5 báo cáo').closest('tr'));

    await waitFor(() => {
      expect(screen.getByText(/Đối tượng này đã được quyết định xử lý xong/i)).toBeInTheDocument();
    });

    const backButtons = screen.getAllByRole('button', { name: 'Quay lại danh sách hàng đợi' });
    expect(backButtons).toHaveLength(1);
    fireEvent.click(backButtons[0]);

    await waitFor(() => {
      expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    });
  });

  it('filters violation reports via search input and handles 409 claim conflict without ReferenceError', async () => {
    vi.mocked(violationReportService.list).mockResolvedValue({
      data: mockReports,
      total: 2,
    });
    vi.mocked(violationReportService.getDetail).mockImplementation(async (id) =>
      id === 'REP-01' ? mockDetail : null,
    );
    const conflictErr = new Error('QUEUE_ITEM_ALREADY_CLAIMED');
    conflictErr.status = 409;
    conflictErr.code = 'QUEUE_ITEM_ALREADY_CLAIMED';
    vi.mocked(violationReportService.resolveViolation).mockRejectedValueOnce(conflictErr);

    render(
      <MemoryRouter>
        <ViolationReportsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Mái ấm Tình Thương Q7')).toBeInTheDocument();
    });

    const searchInput = screen.getByLabelText('Tìm kiếm báo cáo vi phạm');
    fireEvent.change(searchInput, { target: { value: 'Tình Thương' } });
    expect(screen.getByText('5 báo cáo')).toBeInTheDocument();
    expect(screen.queryByText('1 báo cáo')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    await waitFor(() => {
      expect(screen.getByText(/Chi tiết báo cáo & quyết định/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /Bác bỏ/i }));
    const listCallsBefore = vi.mocked(violationReportService.list).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Bác bỏ báo cáo/i }));

    await waitFor(() => {
      expect(violationReportService.resolveViolation).toHaveBeenCalledWith('REP-01', 'DISMISS', '');
      expect(vi.mocked(violationReportService.list).mock.calls.length).toBeGreaterThan(listCallsBefore);
    });
  });
});

