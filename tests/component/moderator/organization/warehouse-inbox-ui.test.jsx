import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WarehouseInboxPage from '../../../../src/features/moderator/pages/WarehouseInboxPage.jsx';
import { warehouseInboxService } from '../../../../src/features/moderator/services/warehouseInboxApi.js';

vi.mock('../../../../src/features/moderator/services/warehouseInboxApi.js', () => ({
  warehouseInboxService: {
    getConversations: vi.fn(),
    getMessages: vi.fn(),
    sendMessage: vi.fn(),
    uploadImage: vi.fn(),
  },
}));

vi.mock('../../../../src/layouts/ModeratorLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="moderator-layout">{children}</div>,
}));

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({ user: { id: 'mod-1', name: 'Moderator 1', role: 'MODERATOR' } }),
}));

vi.mock('../../../../src/hooks/useWebSocket.js', () => ({
  useConversationTopic: vi.fn(),
}));

describe('WarehouseInboxPage Crash Resistance & Design Tokens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('does NOT crash when selectedConv.messages is undefined (reproduces & fixes issue 228)', async () => {
    // API returns conversation without messages array (e.g. backend ConversationSummaryResponse)
    const mockConvWithoutMessages = [
      {
        id: 'conv-101',
        memberName: 'Trần Văn B',
        memberCode: 'MB-0099',
        status: 'UNANSWERED',
        lastMessage: 'Cho mình hỏi đơn hàng ký gửi',
        waitTime: '5 phút trước',
      },
    ];

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: mockConvWithoutMessages,
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [],
      total: 0,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    // Wait for data load
    await waitFor(() => {
      expect(screen.getByText('Hộp thư điểm ký gửi')).toBeInTheDocument();
      expect(screen.getAllByText('Trần Văn B').length).toBeGreaterThan(0);
    });

    // Verify it rendered empty messages placeholder instead of crashing with TypeError
    await waitFor(() => {
      expect(
        screen.getByText('Chưa có tin nhắn nào trong hội thoại này.')
      ).toBeInTheDocument();
    });
  });

  it('displays friendly Error state and does NOT crash when API returns 500 error', async () => {
    // Simulate 500 Internal Server Error
    vi.mocked(warehouseInboxService.getConversations).mockRejectedValueOnce(
      new Error('Internal Server Error 500')
    );

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    // Wait for error state to display
    await waitFor(() => {
      expect(screen.getByText(/Không thể kết nối đến máy chủ hộp thư/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Tải lại/i })).toBeInTheDocument();
    });

    // Placeholder on right shows 0 waiting conversations
    expect(screen.getByText('Chọn một hội thoại để trả lời')).toBeInTheDocument();
    expect(screen.getByText(/0 hội thoại đang chờ/i)).toBeInTheDocument();
  });

  it('renders messages correctly with Design Tokens when messages array is present', async () => {
    const mockConvWithMessages = [
      {
        id: 'conv-102',
        memberName: 'Lê Thị C',
        memberCode: 'MB-0088',
        status: 'UNANSWERED',
        lastMessage: 'Xin chào shop',
        waitTime: '10 phút trước',
        messages: [
          {
            id: 'm1',
            sender: 'member',
            text: 'Chào shop, áo của mình đã bán được chưa?',
            time: '14:00',
          },
          {
            id: 'm2',
            sender: 'moderator',
            senderName: 'Moderator 1',
            text: 'Dạ ReHome đã nhận và đang trưng bày bạn nhé!',
            time: '14:02',
          },
        ],
      },
    ];

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: mockConvWithMessages,
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: mockConvWithMessages[0].messages,
      total: 2,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Lê Thị C').length).toBeGreaterThan(0);
    });

    await waitFor(() => {
      expect(screen.getByText('Chào shop, áo của mình đã bán được chưa?')).toBeInTheDocument();
      const modBubble = screen.getByText('Dạ ReHome đã nhận và đang trưng bày bạn nhé!');
      expect(modBubble).toBeInTheDocument();
      expect(modBubble.closest('.bg-primary')).not.toBeNull();
      expect(modBubble.closest('.rounded-2xl')).not.toBeNull();
    });
  });

  it('API 112 & API 113: fetches messages on conversation select and sends response message with content and imageUrls', async () => {
    const mockConv = [
      {
        id: 'conv-300',
        memberName: 'Phạm Minh D',
        memberCode: 'MB-0077',
        status: 'UNANSWERED',
        lastMessage: 'Cần hỗ trợ đơn hàng',
        counterpart: { id: 'member-300', displayName: 'Phạm Minh D' },
      },
    ];

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: mockConv,
      total: 1,
    });

    // API 112: getMessages returns content list
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [
        {
          id: 'msg-1',
          senderId: 'member-300',
          content: 'Xin chào kho ReHome!',
          imageUrls: [],
          createdAt: '2026-11-08T10:00:00Z',
          isMine: false,
        },
      ],
      total: 1,
    });

    // API 113: sendMessage response
    vi.mocked(warehouseInboxService.sendMessage).mockResolvedValueOnce({
      id: 'msg-2',
      senderId: 'mod-1',
      content: 'Chào bạn, kho có thể hỗ trợ gì ạ?',
      imageUrls: ['https://res.cloudinary.com/demo/image/upload/v1/sample.jpg'],
      createdAt: '2026-11-08T10:01:00Z',
      isMine: true,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Xin chào kho ReHome!')).toBeInTheDocument();
    });

    expect(warehouseInboxService.getMessages).toHaveBeenCalledWith('conv-300', expect.any(Object));

    // Type text and submit form
    const input = screen.getByPlaceholderText('Nhập câu trả lời…');
    fireEvent.change(input, { target: { value: 'Chào bạn, kho có thể hỗ trợ gì ạ?' } });

    const form = input.closest('form');
    fireEvent.submit(form);

    await waitFor(() => {
      expect(warehouseInboxService.sendMessage).toHaveBeenCalledWith(
        'conv-300',
        {
          content: 'Chào bạn, kho có thể hỗ trợ gì ạ?',
          imageUrls: [],
        },
        'Moderator 1'
      );
    });

    // Verify new message is immediately rendered in chat window
    await waitFor(() => {
      expect(screen.getAllByText('Chào bạn, kho có thể hỗ trợ gì ạ?').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByAltText('Ảnh đính kèm 1')).toHaveAttribute(
        'src',
        'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg'
      );
    });
  });

  it('Issue 2 & 3: opens with default tab "Tất cả" and orders tabs: Tất cả -> Đã xong -> Chưa trả lời', async () => {
    const mockList = [
      {
        id: 'c1',
        status: 'UNANSWERED',
        memberName: 'Member 1',
        phone: '0901234567',
        consignCount: 0,
        shippingCount: 0,
        returnCount: 0,
      },
      {
        id: 'c2',
        status: 'DONE',
        memberName: 'Member 2',
        phone: '0909999888',
        consignCount: 3,
        shippingCount: 1,
        returnCount: 0,
      },
    ];

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: mockList,
      total: 2,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValue({
      data: [],
      total: 0,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    // Wait for load
    await waitFor(() => {
      expect(screen.getAllByText('Member 1').length).toBeGreaterThan(0);
      expect(screen.getByText('Member 2')).toBeInTheDocument();
    });

    // Check tab order: buttons inside tabs container
    const tabButtons = screen.getAllByRole('button').filter((b) =>
      b.textContent?.includes('Tất cả') ||
      b.textContent?.includes('Đã xong') ||
      b.textContent?.includes('Chưa trả lời')
    );

    expect(tabButtons).toHaveLength(3);
    expect(tabButtons[0]).toHaveTextContent('Tất cả');
    expect(tabButtons[1]).toHaveTextContent('Đã xong');
    expect(tabButtons[2]).toHaveTextContent(/Chưa trả lời/);

    // Tab "Tất cả" is active by default (contains active classes)
    expect(tabButtons[0]).toHaveClass('border-primary');
  });

  it('Issue 1: connects real member info and formats counts (e.g. 0 món, 0 đơn instead of —)', async () => {
    const mockConv = [
      {
        id: 'conv-real-data',
        memberName: 'Võ Thị Mai',
        phone: '0987654321',
        consignCount: 0,
        shippingCount: 0,
        returnCount: 0,
        counterpart: {
          id: 'member-999',
          displayName: 'Võ Thị Mai',
        },
      },
    ];

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: mockConv,
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [],
      total: 0,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Võ Thị Mai').length).toBeGreaterThan(0);
      expect(screen.getByText('0987654321')).toBeInTheDocument();
      expect(screen.getByText('0 form')).toBeInTheDocument();
      expect(screen.getByText('0 đơn')).toBeInTheDocument();
      expect(screen.getByText('0 yêu cầu')).toBeInTheDocument();
    });
  });

  it('hides the unsupported Đánh dấu đã xong button in the chat header (C.1 #4)', async () => {
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        {
          id: 'conv-hide-done',
          memberName: 'Trần Văn X',
          memberCode: 'MB-0055',
          status: 'UNANSWERED',
          lastMessage: 'Xin hỏi về đơn hàng',
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [],
      total: 0,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Trần Văn X').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('MB-0055')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đánh dấu đã xong/i })).not.toBeInTheDocument();

    // FE-15: Toggle member info panel visibility to prevent obstruction/overflow
    expect(screen.getByText('Form ký gửi đang hoạt động')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông tin' }));
    expect(screen.queryByText('Form ký gửi đang hoạt động')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thông tin Member' }));
    expect(screen.getByText('Form ký gửi đang hoạt động')).toBeInTheDocument();
  });

  it('ignores stale getMessages response from a previous conversation when switching quickly', async () => {
    let resolveConv1;
    const conv1Promise = new Promise((resolve) => {
      resolveConv1 = resolve;
    });

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        { id: 'conv-1', memberName: 'Khách Một', status: 'UNANSWERED', lastMessage: 'Tin 1' },
        { id: 'conv-2', memberName: 'Khách Hai', status: 'UNANSWERED', lastMessage: 'Tin 2' },
      ],
      total: 2,
    });

    vi.mocked(warehouseInboxService.getMessages).mockImplementation((convId) => {
      if (convId === 'conv-1') return conv1Promise;
      return Promise.resolve({
        data: [{ id: 'm-conv2', sender: 'member', content: 'Tin nhắn của Khách Hai', createdAt: '2026-11-10T10:00:00Z' }],
        total: 1,
      });
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Khách Hai').length).toBeGreaterThan(0);
    });

    // Switch to conv-2 while conv-1 is still loading
    fireEvent.click(screen.getAllByText('Khách Hai')[0]);

    await waitFor(() => {
      expect(screen.getByText('Tin nhắn của Khách Hai')).toBeInTheDocument();
    });

    // Now resolve the slow conv-1 request
    resolveConv1({
      data: [{ id: 'm-conv1', sender: 'member', content: 'Tin nhắn cũ của Khách Một', createdAt: '2026-11-10T09:00:00Z' }],
      total: 1,
    });

    // Active conv-2 messages must NOT be overwritten by stale conv-1 response
    await waitFor(() => {
      expect(screen.getByText('Tin nhắn của Khách Hai')).toBeInTheDocument();
      expect(screen.queryByText('Tin nhắn cũ của Khách Một')).not.toBeInTheDocument();
    });
  });

  it('supports message pagination and deduplicates messages by ID', async () => {
    const page0Messages = Array.from({ length: 50 }, (_, i) => ({
      id: `msg-${i + 1}`,
      sender: 'member',
      content: `Tin nhắn số ${i + 1}`,
      createdAt: new Date(2026, 10, 10, 10, i).toISOString(),
    }));

    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [{ id: 'conv-page', memberName: 'Khách Phân Trang', status: 'UNANSWERED', lastMessage: 'Hi' }],
      total: 1,
    });

    vi.mocked(warehouseInboxService.getMessages)
      .mockResolvedValueOnce({ data: page0Messages, total: 52 })
      .mockResolvedValueOnce({
        data: [
          { id: 'msg-50', sender: 'member', content: 'Tin nhắn số 50', createdAt: new Date(2026, 10, 10, 10, 49).toISOString() },
          { id: 'msg-older', sender: 'member', content: 'Tin nhắn cũ hơn', createdAt: new Date(2026, 10, 10, 9, 0).toISOString() },
        ],
        total: 52,
      });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Tin nhắn số 50')).toBeInTheDocument();
    });

    const loadMoreBtn = screen.getByRole('button', { name: /Tải thêm tin nhắn cũ/i });
    fireEvent.click(loadMoreBtn);

    await waitFor(() => {
      expect(screen.getByText('Tin nhắn cũ hơn')).toBeInTheDocument();
    });
    // msg-50 should be deduplicated (rendered only once)
    expect(screen.getAllByText('Tin nhắn số 50')).toHaveLength(1);
  });

  it('renders masked sensitive words by default with Xem/Ẩn lại toggle and uses masked content in preview', async () => {
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        {
          id: 'conv-mask',
          memberName: 'Nguyễn Minh E',
          status: 'UNANSWERED',
          lastMessage: 'Tin cũ',
          counterpart: { id: 'member-mask', displayName: 'Nguyễn Minh E' },
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [
        {
          id: 'msg-masked-1',
          senderId: 'member-mask',
          content: '** ***, SĐT ***',
          originalContent: 'Đồ ngu, SĐT ***',
          imageUrls: [],
          createdAt: '2026-11-25T10:00:00Z',
          isMine: false,
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.sendMessage).mockResolvedValueOnce({
      id: 'msg-masked-2',
      senderId: 'mod-1',
      content: 'Vui lòng không dùng ** ***',
      originalContent: 'Vui lòng không dùng đồ ngu',
      imageUrls: [],
      createdAt: '2026-11-25T10:01:00Z',
      isMine: true,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('** ***, SĐT ***')).toBeInTheDocument();
    });
    expect(screen.queryByText('Đồ ngu, SĐT ***')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Đã che từ ngữ không phù hợp/i }));
    expect(screen.getByText('Đồ ngu, SĐT ***')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn lại' }));
    expect(screen.getByText('** ***, SĐT ***')).toBeInTheDocument();
    expect(screen.queryByText('Đồ ngu, SĐT ***')).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText('Nhập câu trả lời…');
    fireEvent.change(input, { target: { value: 'Vui lòng không dùng đồ ngu' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() => {
      expect(screen.getAllByText('Vui lòng không dùng ** ***').length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.queryByText('Vui lòng không dùng đồ ngu')).not.toBeInTheDocument();
  });

  it('deduplicates initial conversations and messages fetches under React.StrictMode', async () => {
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        {
          id: 'conv-strict-1',
          memberName: 'Nguyễn Strict',
          status: 'UNANSWERED',
          lastMessage: { content: 'Xin chào', createdAt: '2026-11-27T10:00:00Z' },
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [
        {
          id: 'msg-strict-1',
          senderId: 'member-1',
          content: 'Tin nhắn StrictMode',
          createdAt: '2026-11-27T10:00:00Z',
          isMine: false,
        },
      ],
      total: 1,
    });

    render(
      <React.StrictMode>
        <MemoryRouter>
          <WarehouseInboxPage />
        </MemoryRouter>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByText('Tin nhắn StrictMode')).toBeInTheDocument();
    });

    expect(warehouseInboxService.getConversations).toHaveBeenCalledTimes(1);
    expect(warehouseInboxService.getMessages).toHaveBeenCalledTimes(1);
  });

  it('allows manual reload via "Tải lại" button after an initial 500 error', async () => {
    vi.mocked(warehouseInboxService.getConversations)
      .mockRejectedValueOnce(new Error('Internal Server Error 500'))
      .mockResolvedValueOnce({
        data: [
          {
            id: 'conv-retry-1',
            memberName: 'Khách Retry',
            status: 'UNANSWERED',
            lastMessage: { content: 'Đã tải lại', createdAt: '2026-11-27T10:05:00Z' },
          },
        ],
        total: 1,
      });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [],
      total: 0,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    const reloadBtn = await screen.findByRole('button', { name: /Tải lại/i });
    expect(warehouseInboxService.getConversations).toHaveBeenCalledTimes(1);

    fireEvent.click(reloadBtn);

    await waitFor(() => {
      expect(screen.getAllByText('Khách Retry').length).toBeGreaterThan(0);
    });
    expect(warehouseInboxService.getConversations).toHaveBeenCalledTimes(2);
  });

  it('constrains inbox shell height with vertical scroll in message area while keeping chat header and composer fixed', async () => {
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        {
          id: 'conv-scroll-1',
          memberName: 'Nguyễn Văn An',
          status: 'UNANSWERED',
          lastMessage: { content: 'Tin nhắn mới nhất', createdAt: '2026-12-02T09:00:00Z' },
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [
        { id: 'm1', sender: 'member', content: 'Tin 1', createdAt: '2026-12-02T08:50:00Z' },
        { id: 'm2', sender: 'moderator', content: 'Tin 2', createdAt: '2026-12-02T08:55:00Z' },
      ],
      total: 2,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    const messagesBox = await screen.findByTestId('inbox-messages-scroll');
    const shell = screen.getByTestId('inbox-shell');
    const chatHeader = screen.getByTestId('inbox-chat-header');
    const composerForm = screen.getByPlaceholderText('Nhập câu trả lời…').closest('form');

    expect(shell.className).toContain('lg:h-[calc(100vh-13rem)]');
    expect(shell.className).toContain('overflow-hidden');

    expect(messagesBox.className).toContain('overflow-y-auto');
    expect(messagesBox.className).toContain('min-h-0');
    expect(messagesBox.className).toContain('flex-1');
    expect(messagesBox.parentElement.className).toContain('min-h-0');

    expect(chatHeader.className).toContain('shrink-0');
    expect(composerForm.className).toContain('shrink-0');
  });

  it('balances Messenger-style 3-column layout, bottom-aligned message stack, and consecutive message clustering', async () => {
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({
      data: [
        {
          id: 'conv-layout-1',
          memberName: 'Nguyễn Văn An',
          phone: '0900000011',
          consignCount: 25,
          shippingCount: 1,
          returnCount: 1,
          status: 'UNANSWERED',
          lastMessage: { content: 'Xin chào', createdAt: '2026-12-08T05:40:00Z' },
        },
      ],
      total: 1,
    });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValueOnce({
      data: [
        { id: 'm1', sender: 'member', content: 'Đơn của mình đổi địa chỉ được không ạ?', createdAt: '2026-12-08T05:39:00Z' },
        { id: 'm2', sender: 'member', content: 'Mình gửi lại địa chỉ công ty nhé', createdAt: '2026-12-08T05:40:00Z' },
        { id: 'm3', sender: 'moderator', content: 'Được bạn nhé!', createdAt: '2026-12-08T05:41:00Z' },
      ],
      total: 3,
    });

    render(
      <MemoryRouter>
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    const convCol = await screen.findByTestId('inbox-conversations-col');
    const chatCol = screen.getByTestId('inbox-chat-col');
    const memberInfoCol = screen.getByTestId('inbox-member-info-col');
    const messagesStack = screen.getByTestId('inbox-messages-stack');

    expect(screen.getByRole('heading', { name: 'Hộp thư điểm ký gửi' })).toBeInTheDocument();
    expect(convCol.className).toContain('lg:w-[272px]');
    expect(convCol.className).toContain('xl:w-[clamp(280px,24%,320px)]');
    expect(chatCol.className).toContain('flex-1');
    expect(chatCol.className).toContain('min-w-0');
    expect(memberInfoCol.className).toContain('lg:w-[252px]');
    expect(memberInfoCol.className).toContain('xl:w-[clamp(256px,21%,288px)]');
    expect(memberInfoCol.className).toContain('lg:border-l');
    // Messenger bottom-aligned stack
    expect(messagesStack.className).toContain('mt-auto');
    // Consecutive member messages grouped tightly (mt-0.5), new sender cluster spaced (mt-3)
    expect(screen.getByTestId('inbox-message-row-m2').className).toContain('mt-0.5');
    expect(screen.getByTestId('inbox-message-row-m3').className).toContain('mt-3');
    expect(screen.getByText('25 form')).toBeInTheDocument();
  });

  it('marks conversation as DONE after replying, filters via search box, and auto-selects from location.state', async () => {
    const convs = [
      {
        id: 'conv-a',
        memberId: 'mem-a',
        memberName: 'Nguyễn Văn An',
        phone: '0900000011',
        status: 'DONE',
        unreadCount: 0,
        lastMessage: { content: 'Cảm ơn điểm ký gửi', createdAt: '2026-12-08T05:40:00Z' },
      },
      {
        id: 'conv-b',
        memberId: 'mem-b',
        memberName: 'Trần Thị Bích',
        phone: '0911222333',
        status: 'UNANSWERED',
        unreadCount: 2,
        lastMessage: { content: 'Cho mình hỏi đơn ký gửi', createdAt: '2026-12-08T05:45:00Z' },
      },
    ];
    vi.mocked(warehouseInboxService.getConversations).mockResolvedValueOnce({ data: convs, total: 2 });
    vi.mocked(warehouseInboxService.getMessages).mockResolvedValue({ data: [], total: 0 });
    vi.mocked(warehouseInboxService.sendMessage).mockResolvedValueOnce({
      id: 'msg-reply-1',
      senderId: 'mod-1',
      content: 'Điểm ký gửi đã tiếp nhận hỗ trợ bạn nhé!',
      imageUrls: [],
      createdAt: '2026-12-08T05:50:00Z',
      isMine: true,
    });

    render(
      <MemoryRouter
        initialEntries={[
          { pathname: '/moderator/inbox', state: { memberId: 'mem-b', memberName: 'Trần Thị Bích' } },
        ]}
      >
        <WarehouseInboxPage />
      </MemoryRouter>
    );

    // Auto-selects Trần Thị Bích from location.state
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Trần Thị Bích/i })).toHaveAttribute('aria-current', 'true');
    });

    // Search input filters list
    const searchInput = screen.getByLabelText('Tìm kiếm hội thoại');
    fireEvent.change(searchInput, { target: { value: '0911222333' } });
    expect(screen.getByRole('button', { name: /Trần Thị Bích/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nguyễn Văn An/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Xóa từ khóa tìm kiếm'));
    expect(screen.getByRole('button', { name: /Nguyễn Văn An/i })).toBeInTheDocument();

    // Unanswered tab initially shows 1
    expect(screen.getByRole('button', { name: /Chưa trả lời\s*1/i })).toBeInTheDocument();

    // Replying clears unreadCount & moves conversation out of Chưa trả lời
    const input = screen.getByPlaceholderText('Nhập câu trả lời…');
    fireEvent.change(input, { target: { value: 'Điểm ký gửi đã tiếp nhận hỗ trợ bạn nhé!' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Chưa trả lời\s*0/i })).toBeInTheDocument();
    });
  });
});
