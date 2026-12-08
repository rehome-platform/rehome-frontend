import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import ReConsignNegotiationPage from '../../../../src/features/moderator/pages/ReConsignNegotiationPage.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import { inventoryService } from '../../../../src/features/moderator/services/inventoryApi.js';
import { endTermService } from '../../../../src/features/moderator/services/endTermApi.js';
import { consignmentService } from '../../../../src/features/moderator/services/consignmentApi.js';
import {
  RECONSIGN_HISTORY_ACTION_LABELS,
  isCounterResponseOverdue,
} from '../../../../src/features/moderator/models/reConsignModel.js';
import { resolveProductStatusLabel, WAREHOUSE_UNCLASSIFIED_LABEL } from '../../../../src/constants/productStatus.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-1', accountId: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1' },
  }),
}));

function Wrapper({ initialEntries = ['/'], children }) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <Phase2Provider>{children}</Phase2Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(consignmentService, 'receipt').mockResolvedValue(null);
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('W41 – W44: ReConsignNegotiationPage & EndOfTermPage pending-pricing fixes', () => {
  it('W41 & W42a/b/d/e: renders proper status, title "Đề xuất giá mới", photo+condition, "Đã hết kỳ 3", and omits payout when commission is absent', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'Q7-AK-0001',
      sku: 'Q7-AK-0001',
      name: 'Áo khoác dạ tweed',
      brandName: 'Zara',
      size: 'M',
      status: 'WAREHOUSE',
      currentTerm: 3,
      daysIntoTerm: 31,
      currentPrice: 400000,
      floorPrice: 200000,
      conditionNote: 'Tốt 95%, không xù lông',
      photos: ['https://cdn.rehome.test/tweed-1.jpg'],
      memberFullName: 'Nguyễn Minh',
      memberCode: 'MB-009',
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-w41',
        productId: 'Q7-AK-0001',
        productName: 'Áo khoác dạ tweed',
        currentPrice: 400000,
        previousAgreedPrice: 500000,
        reConsignStatus: 'AWAITING_PRICE',
      },
    ]);

    render(
      <Wrapper initialEntries={['/moderator/inventory/Q7-AK-0001/re-consign']}>
        <Routes>
          <Route path="/moderator/inventory/:sku/re-consign" element={<ReConsignNegotiationPage />} />
        </Routes>
      </Wrapper>,
    );

    // W41: shows "Hết kỳ – chờ ký gửi lại", never raw unclassified label, and does NOT alter shared productStatus.js
    expect(await screen.findByText('Hết kỳ – chờ ký gửi lại')).toBeInTheDocument();
    expect(screen.queryByText(WAREHOUSE_UNCLASSIFIED_LABEL)).not.toBeInTheDocument();
    expect(resolveProductStatusLabel({ status: 'WAREHOUSE' })).toBe(WAREHOUSE_UNCLASSIFIED_LABEL);

    // W42a: heading is "Đề xuất giá mới" before proposal is sent (not "Đang thương lượng giá mới")
    expect(screen.getByRole('heading', { name: 'Đề xuất giá mới' })).toBeInTheDocument();
    expect(screen.queryByText('Đang thương lượng giá mới')).not.toBeInTheDocument();

    // W42b: photo and condition displayed inside "Món đang ở điểm ký gửi"
    expect(screen.getByAltText('Áo khoác dạ tweed')).toHaveAttribute('src', 'https://cdn.rehome.test/tweed-1.jpg');
    expect(screen.getByText('Tốt 95%, không xù lông')).toBeInTheDocument();

    // W42e: "Đã hết kỳ 3" instead of "Kỳ 3 · ngày 31"
    expect(screen.getByText('Đã hết kỳ 3')).toBeInTheDocument();
    expect(screen.queryByText(/Kỳ 3 · ngày 31/)).not.toBeInTheDocument();

    // W42d: no new-receipt commission rate available -> payout hint is omitted
    expect(screen.queryByTestId('reconsign-member-payout')).not.toBeInTheDocument();
  });

  it('W42c & W42d: shows confirmation modal with price, floor price, Member deadline & payout before sending proposal; canceling does not submit', async () => {
    localStorage.setItem(
      'rehome_effective_consignment_config',
      JSON.stringify({ commissionTerm1: 15, reConsignConfirmDays: 7, floorPricePercent: 50 }),
    );
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'Q7-AK-0002',
      sku: 'Q7-AK-0002',
      name: 'Đầm dự tiệc lụa',
      status: 'WAREHOUSE',
      currentTerm: 3,
      daysIntoTerm: 31,
      currentPrice: 600000,
      floorPrice: 300000,
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-w42c',
        productId: 'Q7-AK-0002',
        productName: 'Đầm dự tiệc lụa',
        currentPrice: 600000,
        previousAgreedPrice: 800000,
        reConsignStatus: 'AWAITING_PRICE',
      },
    ]);
    const proposeSpy = vi.spyOn(endTermService, 'proposeReConsignPrice').mockResolvedValue({
      decisionId: 'dec-w42c',
      newReceiptId: 'rcpt-new-42',
    });

    render(
      <Wrapper initialEntries={['/moderator/inventory/Q7-AK-0002/re-consign']}>
        <Routes>
          <Route path="/moderator/inventory/:sku/re-consign" element={<ReConsignNegotiationPage />} />
        </Routes>
      </Wrapper>,
    );

    const priceInput = await screen.findByLabelText(/Giá bán đề xuất ký gửi lại/i);
    fireEvent.change(priceInput, { target: { value: '500000' } });

    // W42d: 500,000 * (1 - 0.15) = 425,000
    expect(screen.getByTestId('reconsign-member-payout')).toHaveTextContent(
      /Member nhận khoảng 425\.000.*nếu bán ở kỳ 1/,
    );

    // Click submit -> opens confirmation modal, does NOT call API yet
    fireEvent.click(screen.getByRole('button', { name: 'Gửi đề xuất giá mới cho Member' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Xác nhận gửi đề xuất giá mới/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/500\.000/)).toBeInTheDocument();
    expect(within(dialog).getByText(/250\.000/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Hạn Member trả lời/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/7 ngày/i)).toBeInTheDocument();
    expect(proposeSpy).not.toHaveBeenCalled();

    // Cancel closes modal without submitting
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(proposeSpy).not.toHaveBeenCalled();

    // Re-open and confirm -> submits once
    fireEvent.click(screen.getByRole('button', { name: 'Gửi đề xuất giá mới cho Member' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận gửi đề xuất' }));
    await waitFor(() => {
      expect(proposeSpy).toHaveBeenCalledWith(
        'dec-w42c',
        expect.objectContaining({ agreedPrice: 500000, floorPrice: 250000 }),
        expect.anything(),
      );
    });
  });

  it('W43: RECONSIGN_HISTORY_ACTION_LABELS maps both COUNTER_OFFER and legacy COUNTER to "Member trả giá"', () => {
    expect(RECONSIGN_HISTORY_ACTION_LABELS.COUNTER_OFFER).toBe('Member trả giá');
    expect(RECONSIGN_HISTORY_ACTION_LABELS.COUNTER).toBe('Member trả giá');
  });

  it('W44a/b: isCounterResponseOverdue relies strictly on BE overdue flag (never adds 2 days client-side) and EndOfTermPage shows "ReHome đề xuất:" + moderatorResponseDeadline', async () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString();
    const futureDeadline = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();

    // Even if counteredAt is 5 days ago, when BE says overdue: false (or omits it), FE must NOT flag overdue
    expect(isCounterResponseOverdue({ reConsignStatus: 'COUNTER_OFFERED', counteredAt: fiveDaysAgo, overdue: false })).toBe(false);
    expect(isCounterResponseOverdue({ reConsignStatus: 'COUNTER_OFFERED', counteredAt: fiveDaysAgo })).toBe(false);
    expect(isCounterResponseOverdue({ reConsignStatus: 'COUNTER_OFFERED', counteredAt: fiveDaysAgo, overdue: true })).toBe(true);
    expect(isCounterResponseOverdue({ reConsignStatus: 'AWAITING_PRICE', overdue: true })).toBe(false);

    vi.spyOn(endTermService, 'list').mockResolvedValue({ items: [], content: [], totalElements: 0, totalPages: 0 });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-counter-not-overdue',
        productId: 'SKU-C-1',
        productName: 'Áo blazer kẻ',
        currentPrice: 500000,
        previousAgreedPrice: 420000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 480000,
        counteredAt: fiveDaysAgo,
        moderatorResponseDeadline: futureDeadline,
        overdue: false,
      },
      {
        decisionId: 'dec-await-1',
        productId: 'SKU-A-1',
        productName: 'Quần tây ống suông',
        currentPrice: 300000,
        previousAgreedPrice: 380000,
        reConsignStatus: 'AWAITING_PRICE',
        decidedAt: '2026-11-28T08:00:00Z',
      },
    ]);

    render(
      <Wrapper initialEntries={['/moderator/end-of-term']}>
        <EndOfTermPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Áo blazer kẻ')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('ReHome đề xuất:');
    expect(rows[1]).toHaveTextContent('420.000');
    expect(rows[1]).toHaveTextContent('Hạn phản hồi:');
    expect(rows[1]).not.toHaveTextContent('Quá hạn phản hồi');
    expect(rows[1].className).not.toContain('border-l-[#B42318]');

    expect(rows[2]).toHaveTextContent('Quần tây ống suông');
    expect(rows[2]).toHaveTextContent('Chờ chốt giá');
    expect(rows[2]).toHaveTextContent('Giá cũ:');
  });

  it('W45a-f: counter-offer form has no preselected option, locks submit until chosen, confirms price/floor/action, relabels previousAgreedPrice, gates KEEP "lần cuối", and renders history & deadline from BE', async () => {
    const deadlineIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'HCM-AT-000101',
      sku: 'HCM-AT-000101',
      name: 'Áo thun Uniqlo AIRism xám',
      brandName: 'Uniqlo',
      size: 'M',
      status: 'WAREHOUSE',
      currentTerm: 3,
      daysIntoTerm: 31,
      currentPrice: 160000,
      floorPrice: 80000,
      newReceiptId: 'rcpt-w45',
    });
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      id: 'rcpt-w45',
      agreedPrice: 160000,
      floorPrice: 80000,
      commissionRateTerm1: 0.1,
    });
    const pendingSpy = vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      {
        decisionId: 'dec-w45',
        productId: 'HCM-AT-000101',
        productName: 'Áo thun Uniqlo AIRism xám',
        currentPrice: 160000,
        previousAgreedPrice: 160000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 190000,
        memberCounterNote: 'Món còn mới',
        counteredAt: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
        moderatorResponseDeadline: deadlineIso,
        overdue: false,
        counterRoundsUsed: 1,
        maxCounterRounds: 2,
        newReceiptId: 'rcpt-w45',
        negotiationHistory: [
          {
            actor: 'MODERATOR',
            action: 'PROPOSE',
            price: 160000,
            note: 'Đề xuất vòng 1',
            createdAt: '2026-12-01T07:00:00Z',
          },
          {
            actor: 'MEMBER',
            action: 'COUNTER_OFFER',
            price: 190000,
            note: 'Món còn mới',
            createdAt: '2026-12-01T08:06:49Z',
          },
        ],
      },
    ]);
    const respondSpy = vi.spyOn(endTermService, 'respondToCounterOffer').mockResolvedValue({
      decisionId: 'dec-w45',
      newReceiptId: 'rcpt-w45',
      reConsignStatus: 'PROPOSED',
    });

    const view = render(
      <Wrapper initialEntries={['/moderator/inventory/HCM-AT-000101/re-consign']}>
        <Routes>
          <Route path="/moderator/inventory/:sku/re-consign" element={<ReConsignNegotiationPage />} />
        </Routes>
      </Wrapper>,
    );

    expect(await screen.findByText(/MEMBER ĐỀ XUẤT GIÁ KHÁC/i)).toBeInTheDocument();

    // W45a: no radio pre-selected and submit button is disabled
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    radios.forEach((radio) => expect(radio).not.toBeChecked());
    const submitBtn = screen.getByRole('button', { name: 'Gửi phản hồi cho Member' });
    expect(submitBtn).toBeDisabled();

    // W45c: relabeled to "Giá ReHome đã đề xuất"
    expect(screen.getByText('Giá ReHome đã đề xuất')).toBeInTheDocument();
    expect(screen.queryByText('Giá thỏa thuận biên nhận')).not.toBeInTheDocument();

    // W45d: Member still has rounds (1 / 2) -> KEEP hint must NOT contain "lần cuối"
    expect(
      screen.getByText('Giữ nguyên mức giá ReHome đã đề xuất trước đó để Member quyết định.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/lần cuối/)).not.toBeInTheDocument();

    // W45e: shows Hạn phản hồi from moderatorResponseDeadline and does NOT show overdue when BE overdue=false
    expect(screen.getByText(/Hạn phản hồi:/i)).toBeInTheDocument();
    expect(screen.queryByText(/Đã quá hạn phản hồi/i)).not.toBeInTheDocument();

    // W45f: shows counter rounds and history table with COUNTER_OFFER mapped to "Member trả giá"
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('Lịch sử thương lượng giá')).toBeInTheDocument();
    expect(screen.getByText('Moderator đề xuất giá')).toBeInTheDocument();
    expect(screen.getAllByText('Member trả giá').length).toBeGreaterThanOrEqual(2);

    // W45b: select ACCEPT -> submit enables -> opens confirmation modal showing action, price, floor
    fireEvent.click(screen.getByLabelText(/Chấp nhận giá Member/i));
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Chấp nhận giá Member')).toBeInTheDocument();
    expect(within(dialog).getByText(/190\.000/)).toBeInTheDocument();
    expect(within(dialog).getByText(/95\.000/)).toBeInTheDocument();
    expect(respondSpy).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận gửi phản hồi' }));
    await waitFor(() => {
      expect(respondSpy).toHaveBeenCalledWith('dec-w45', { action: 'ACCEPT', note: undefined }, expect.anything());
    });

    // W45d (exhausted rounds): when counterRoundsUsed === maxCounterRounds (2 / 2), KEEP hint shows "lần cuối"
    view.unmount();
    pendingSpy.mockResolvedValue([
      {
        decisionId: 'dec-w45',
        productId: 'HCM-AT-000101',
        productName: 'Áo thun Uniqlo AIRism xám',
        currentPrice: 160000,
        previousAgreedPrice: 160000,
        reConsignStatus: 'COUNTER_OFFERED',
        memberCounterPrice: 185000,
        moderatorResponseDeadline: deadlineIso,
        overdue: true,
        counterRoundsUsed: 2,
        maxCounterRounds: 2,
        newReceiptId: 'rcpt-w45',
      },
    ]);

    render(
      <Wrapper initialEntries={['/moderator/inventory/HCM-AT-000101/re-consign']}>
        <Routes>
          <Route path="/moderator/inventory/:sku/re-consign" element={<ReConsignNegotiationPage />} />
        </Routes>
      </Wrapper>,
    );

    expect(
      await screen.findByText('Giữ nguyên mức giá ReHome đã đề xuất trước đó để Member quyết định lần cuối.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Đã quá hạn phản hồi đề xuất giá của Member/i)).toBeInTheDocument();
  });

  it('EndOfTermPage renders status filter tabs with live counts and filters bottom table cleanly', async () => {
    const items = [
      { id: 'SKU-1', sku: 'SKU-1', name: 'Quần short Nike đen', status: 'WAREHOUSE', decisionId: 'd-1' },
      { id: 'SKU-2', sku: 'SKU-2', name: 'Áo polo Routine', status: 'WAREHOUSE', pricingEligible: true, reConsignStatus: 'AWAITING_PRICE' },
      { id: 'SKU-3', sku: 'SKU-3', name: 'Áo sơ mi Owen', status: 'WITHDRAWN', decision: 'TAKE_BACK', pendingTakeBack: true, takeBackDeadline: '2027-01-07T08:10:00Z' },
      { id: 'SKU-4', sku: 'SKU-4', name: 'Áo khoác dạ đen', status: 'UNCLAIMED', unclaimedReason: 'END_OF_TERM' },
      { id: 'SKU-5', sku: 'SKU-5', name: 'Áo len Zara', status: 'WITHDRAWN', takenBackAt: '2026-12-01T10:00:00Z', pendingTakeBack: false },
    ];
    vi.spyOn(endTermService, 'list').mockResolvedValue({
      items,
      content: items,
      totalElements: items.length,
      totalPages: 1,
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);

    render(
      <Wrapper initialEntries={['/moderator/end-of-term']}>
        <EndOfTermPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Quần short Nike đen')).toBeInTheDocument();

    const tablist = screen.getByRole('tablist', { name: 'Lọc trạng thái hàng cuối kỳ' });
    expect(within(tablist).getByRole('tab', { name: /Tất cả\s*5/i })).toHaveAttribute('aria-selected', 'true');
    expect(within(tablist).getByRole('tab', { name: /Hết kỳ – chờ xử lý\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Đang thương lượng\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Chờ khách đến nhận lại\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Quá hạn nhận lại\s*1/i })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /Đã hoàn trả người bán\s*1/i })).toBeInTheDocument();

    fireEvent.click(within(tablist).getByRole('tab', { name: /Quá hạn nhận lại/i }));
    expect(screen.getByText('Áo khoác dạ đen')).toBeInTheDocument();
    expect(screen.queryByText('Quần short Nike đen')).not.toBeInTheDocument();
    expect(screen.queryByText('Áo polo Routine')).not.toBeInTheDocument();

    fireEvent.click(within(tablist).getByRole('tab', { name: /Chờ khách đến nhận lại/i }));
    expect(screen.getByText('Áo sơ mi Owen')).toBeInTheDocument();
    expect(screen.queryByText('Áo len Zara')).not.toBeInTheDocument();
  });

  it('EndOfTermPage renders pending-pricing and inventory action buttons without arrow symbols', async () => {
    vi.spyOn(endTermService, 'list').mockResolvedValue({
      items: [
        { id: 'SKU-A', sku: 'SKU-A', name: 'Áo sơ mi Linen', status: 'WAREHOUSE', pricingEligible: true, reConsignStatus: 'AWAITING_PRICE' },
      ],
      totalElements: 1,
      totalPages: 1,
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([
      { decisionId: 'dec-1', productId: 'SKU-1', productName: 'Áo khoác jean', reConsignStatus: 'COUNTER_OFFERED', previousAgreedPrice: 200000, memberCounterPrice: 180000 },
      { decisionId: 'dec-2', productId: 'SKU-2', productName: 'Váy hoa nhí', reConsignStatus: 'AWAITING_PRICE', previousAgreedPrice: 250000 },
      { decisionId: 'dec-3', productId: 'SKU-3', productName: 'Quần kaki be', reConsignStatus: 'PROPOSAL_SENT', previousAgreedPrice: 300000 },
    ]);

    render(
      <Wrapper initialEntries={['/moderator/end-of-term']}>
        <EndOfTermPage />
      </Wrapper>,
    );

    const counterBtn = await screen.findByRole('link', { name: 'Phản hồi trả giá' });
    const priceBtn = screen.getByRole('link', { name: 'Chốt giá mới' });
    const trackBtn = screen.getByRole('link', { name: 'Theo dõi' });
    const negotiateBtn = screen.getByRole('link', { name: 'Đàm phán giá' });

    [counterBtn, priceBtn, trackBtn, negotiateBtn].forEach((el) => {
      expect(el.textContent).not.toMatch(/[→←↗⬇]/);
    });
  });
});
