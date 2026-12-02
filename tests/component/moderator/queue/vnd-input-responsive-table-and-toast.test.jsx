import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatVndDigits, parseVndDigits } from '../../../../src/utils/currencyInput.js';
import { ConsignmentInspectionForm } from '../../../../src/features/moderator/components/consignment/ConsignmentInspectionForm.jsx';
import PlanEditModal from '../../../../src/features/admin/membership/PlanEditModal.jsx';
import { ToastProvider, useToast } from '../../../../src/context/ToastContext.jsx';
import ToastContainer from '../../../../src/components/common/ToastContainer.jsx';
import AuthContext from '../../../../src/context/AuthContext.jsx';
import NotificationContext, {
  NotificationProvider,
  useNotification,
  emitSelfNotificationAction,
} from '../../../../src/context/NotificationContext.jsx';
import NotificationToastContainer from '../../../../src/components/notification/NotificationToastContainer.jsx';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import DonationsPage from '../../../../src/features/moderator/pages/DonationsPage.jsx';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { queueService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { donationService } from '../../../../src/features/moderator/services/donationApi.js';
import baseApi from '../../../../src/services/baseApi.js';

let capturedWsHandler = null;

vi.mock('../../../../src/hooks/useWebSocket.js', () => ({
  useNotificationQueue: (handler) => {
    capturedWsHandler = handler;
  },
  useWebSocket: () => ({ isConnected: true }),
  useConversationTopic: vi.fn(),
}));

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

const modAuthValue = {
  isAuthenticated: true,
  user: {
    id: 'mod-w29-1',
    accountId: 'mod-w29-1',
    role: 'moderator',
    warehouseId: 'wh-1',
    warehouseName: 'Điểm ký gửi Quận 1',
    fullName: 'Moderator Test',
  },
  logout: vi.fn(),
};

describe('W27: VND currency input formatting with thousand separators', () => {
  it('formats and parses VND digits cleanly', () => {
    expect(formatVndDigits('')).toBe('');
    expect(formatVndDigits(null)).toBe('');
    expect(formatVndDigits(0)).toBe('0');
    expect(formatVndDigits('850000')).toBe('850.000');
    expect(formatVndDigits('1250000')).toBe('1.250.000');
    expect(formatVndDigits('350000.00')).toBe('350.000');
    expect(parseVndDigits('1.250.000 đ')).toBe('1250000');
  });

  it('formats agreed price with dots while typing in ConsignmentInspectionForm', () => {
    function Wrapper() {
      const [price, setPrice] = React.useState('');
      const [conditionNote, setCondition] = React.useState('Như mới 99%');
      return (
        <ConsignmentInspectionForm
          price={price}
          setPrice={setPrice}
          term="30"
          setTerm={vi.fn()}
          termOptions={[30]}
          conditionNote={conditionNote}
          setCondition={setCondition}
          declaredCondition="LIKE_NEW"
          allChecked
          resource={{ busy: false, mutate: vi.fn() }}
          formId="form-1"
          proof={{}}
          setFeedback={vi.fn()}
          setReceiptId={vi.fn()}
          errors={{}}
        />
      );
    }

    render(<Wrapper />);
    const input = screen.getByLabelText(/Giá chốt thỏa thuận/i);
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'numeric');

    fireEvent.change(input, { target: { value: '850000' } });
    expect(input).toHaveValue('850.000');
    expect(screen.getByText(/425\.000/)).toBeInTheDocument();
  });

  it('formats monthly and yearly prices with thousand separators in PlanEditModal', () => {
    const plan = {
      id: 'plan-gold',
      tier: 'GOLD',
      name: 'Thành viên Vàng',
      description: 'Gói Vàng',
      pricePerMonth: 59000,
      pricePerYear: 590000,
      sortOrder: 2,
      active: true,
    };

    render(
      <ToastProvider>
        <PlanEditModal isOpen plan={plan} onClose={vi.fn()} onSaved={vi.fn()} />
      </ToastProvider>
    );

    const monthInput = screen.getByLabelText(/Giá \/ tháng/i);
    const yearInput = screen.getByLabelText(/Giá \/ năm/i);
    expect(monthInput).toHaveValue('59.000');
    expect(yearInput).toHaveValue('590.000');

    fireEvent.change(monthInput, { target: { value: '120000' } });
    expect(monthInput).toHaveValue('120.000');
  });
});

describe('W28: Queue and Donations tables avoid fixed desktop min-widths that clip on tablet', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders ConsignmentQueuePage table without rigid min-w-[780px] or w-[300px]', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        queueId: 'q-tab-1',
        type: 'FORM_REVIEW',
        formId: 'form-tab-1',
        targetName: 'Áo khoác linen dài',
        subjectSubtitle: 'Nguyễn Thị Hoa',
        createdAt: '2026-11-28T08:00:00Z',
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/moderator/queue']}>
        <AuthContext.Provider value={modAuthValue}>
          <ToastProvider>
            <Phase2Provider>
              <ConsignmentQueuePage />
            </Phase2Provider>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Nguyễn Thị Hoa')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table.className).not.toContain('min-w-[780px]');
    expect(table.innerHTML).not.toContain('w-[300px]');
    // U17: cột "Tạo lúc" được gộp vào cột "Đã chờ"
    expect(screen.queryByRole('columnheader', { name: 'Tạo lúc' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Đã chờ' })).toBeInTheDocument();
  });

  it('renders DonationsPage tables without rigid min-w-[760px] or min-w-[240px]', async () => {
    vi.spyOn(donationService, 'myWarehouses').mockResolvedValue([{ id: 'wh-1', name: 'Kho Q1' }]);
    vi.spyOn(donationService, 'warehouseCampaigns').mockResolvedValue({
      items: [{ id: 'camp-1', title: 'Áo ấm vùng cao', organizationId: 'org-1', organizationName: 'Quỹ Hy Vọng', status: 'OPEN' }],
      totalElements: 1,
      totalPages: 1,
    });
    vi.spyOn(donationService, 'listDonations').mockImplementation(async (_wh, params = {}) => {
      if (params.status === 'ON_HOLD') {
        return [
          {
            id: 'don-hold-1',
            status: 'ON_HOLD',
            heldAt: '2026-11-25T10:00:00Z',
            holdReason: 'Tạm ẩn chiến dịch',
            campaignId: 'camp-old',
            campaignTitle: 'Chiến dịch cũ',
            organizationName: 'Quỹ Cũ',
            note: 'Áo len',
          },
        ];
      }
      return [
        {
          id: 'don-1',
          status: 'PENDING_PICKUP',
          createdAt: '2026-11-28T09:00:00Z',
          campaignId: 'camp-1',
          campaignTitle: 'Áo ấm vùng cao',
          organizationId: 'org-1',
          organizationName: 'Quỹ Hy Vọng',
          donorName: 'Trần Văn Nam',
          note: '2 túi quần áo mùa đông',
          recordedBy: 'Mod A',
        },
      ];
    });

    render(
      <MemoryRouter initialEntries={['/moderator/donations']}>
        <AuthContext.Provider value={modAuthValue}>
          <ToastProvider>
            <Phase2Provider>
              <DonationsPage />
            </Phase2Provider>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Trần Văn Nam')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table.className).not.toContain('min-w-[760px]');
    expect(table.innerHTML).not.toContain('min-w-[240px]');
  });
});

describe('W29: Deduplicate success toasts and keep self-action WS notifications off forms', () => {
  beforeEach(() => {
    capturedWsHandler = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deduplicates rapid identical success toasts in ToastProvider', () => {
    function Trigger() {
      const toast = useToast();
      return (
        <button
          type="button"
          onClick={() => {
            toast.success('Đã lưu cấu hình');
            toast.success('Đã lưu cấu hình');
          }}
        >
          Trigger duplicate
        </button>
      );
    }

    render(
      <ToastProvider>
        <Trigger />
        <ToastContainer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Trigger duplicate'));
    expect(screen.getAllByText('Đã lưu cấu hình')).toHaveLength(1);
  });

  it('positions NotificationToastContainer at top-20 right-6 z-50 instead of bottom-6', () => {
    render(
      <MemoryRouter>
        <NotificationContext.Provider value={{ activeToasts: [], dismissToast: vi.fn() }}>
          <NotificationToastContainer />
        </NotificationContext.Provider>
      </MemoryRouter>
    );

    const container = screen.getByTestId('notification-toast-container');
    expect(container.className).toContain('top-20');
    expect(container.className).not.toContain('bottom-6');
    expect(container.className).toContain('z-50');
  });

  it('suppresses WS popup toast for self-triggered actions while displaying notifications from other actors', async () => {
    vi.spyOn(baseApi, 'get').mockImplementation(async (url) => {
      if (String(url).includes('unread')) return { data: { result: { count: 0 } } };
      return { data: { result: { content: [], totalPages: 1 } } };
    });

    function Inspector() {
      const ctx = useNotification();
      return (
        <div>
          <span data-testid="active-toast-count">{ctx.activeToasts.length}</span>
          <span data-testid="notif-list-count">{ctx.notifications.length}</span>
        </div>
      );
    }

    render(
      <AuthContext.Provider value={modAuthValue}>
        <NotificationProvider>
          <Inspector />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    await waitFor(() => expect(capturedWsHandler).toBeTypeOf('function'));

    // 1. Self-actor notification -> suppressed from activeToasts
    act(() => {
      capturedWsHandler({
        id: 'ws-self-1',
        title: 'Bạn vừa duyệt form',
        message: 'Form ĐKG-1 đã được duyệt',
        actorId: 'mod-w29-1',
        targetType: 'CONSIGNMENT_FORM',
        targetId: 'form-1',
        isRead: false,
      });
    });
    expect(screen.getByTestId('active-toast-count')).toHaveTextContent('0');
    expect(screen.getByTestId('notif-list-count')).toHaveTextContent('1');

    // 2. Notification matching recent self-action event -> suppressed from activeToasts
    act(() => {
      emitSelfNotificationAction({ targetId: 'form-2', targetType: 'CONSIGNMENT_FORM' });
      capturedWsHandler({
        id: 'ws-self-2',
        title: 'Cập nhật hàng đợi',
        message: 'Form ĐKG-2 vừa chuyển trạng thái',
        targetType: 'CONSIGNMENT_FORM',
        targetId: 'form-2',
        isRead: false,
      });
    });
    expect(screen.getByTestId('active-toast-count')).toHaveTextContent('0');

    // 3. Notification from another user (with different target after window) -> shown in activeToasts
    const realNow = Date.now;
    vi.spyOn(Date, 'now').mockReturnValue(realNow() + 10_000);
    act(() => {
      capturedWsHandler({
        id: 'ws-other-1',
        title: 'Đơn ký gửi mới',
        message: 'Member vừa gửi đơn ĐKG-99',
        actorId: 'member-888',
        targetType: 'CONSIGNMENT_FORM',
        targetId: 'form-99',
        isRead: false,
      });
    });
    expect(screen.getByTestId('active-toast-count')).toHaveTextContent('1');
  });
});
