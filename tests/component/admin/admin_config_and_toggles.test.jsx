import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../../../src/context/ToastContext.jsx';
import ConfigPage from '../../../src/features/admin/pages/ConfigPage.jsx';
import ViolationWordsPage from '../../../src/features/admin/pages/ViolationWordsPage.jsx';
import ReceiptClauseTemplatesPage from '../../../src/features/admin/pages/ReceiptClauseTemplatesPage.jsx';
import VoucherTemplatesPage from '../../../src/features/admin/membership/VoucherTemplatesPage.jsx';
import adminApi from '../../../src/features/admin/services/adminApi.js';
import violationWordAdminApi from '../../../src/features/admin/services/violationWordAdminApi.js';
import receiptClauseAdminApi from '../../../src/features/admin/services/receiptClauseAdminApi.js';
import { membershipAdminApi } from '../../../src/features/admin/services/membershipAdminApi.js';

const { onLogAction } = vi.hoisted(() => ({ onLogAction: vi.fn() }));

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({ user: { fullName: 'Quản trị viên' } }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useOutletContext: () => ({ onLogAction }),
  };
});

vi.mock('../../../src/features/admin/services/adminApi.js', () => ({
  default: {
    getConfigs: vi.fn(),
    updateConfig: vi.fn(),
  },
}));

vi.mock('../../../src/features/admin/services/violationWordAdminApi.js', () => ({
  default: {
    search: vi.fn(),
    toggle: vi.fn(),
    remove: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('../../../src/features/admin/services/receiptClauseAdminApi.js', () => ({
  default: {
    list: vi.fn(),
    toggle: vi.fn(),
    remove: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('../../../src/features/admin/services/membershipAdminApi.js', () => ({
  membershipAdminApi: {
    getVoucherTemplates: vi.fn(),
    deactivateVoucherTemplate: vi.fn(),
    activateVoucherTemplate: vi.fn(),
    createVoucherTemplate: vi.fn(),
    updateVoucherTemplate: vi.fn(),
  },
}));

const CONFIG_FIXTURE = [
  { key: 'term_length_days', value: '45', type: 'INT', min: 1, max: 365 },
  { key: 'commission_rate_term1', value: '0.125', type: 'DECIMAL', min: 0, max: 1 },
  { key: 'min_payout_amount', value: '75000', type: 'DECIMAL', min: 1, max: 10000000 },
  { key: 'max_payout_requests_per_day', value: '6', type: 'INT', min: 1, max: 100 },
];

function wrap(ui, initialEntry = '/admin') {
  return (
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>
  );
}

describe('P0.4b Admin Config save/revert safeguards & live switch confirmations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('1. ConfigPage save diff ConfirmDialog, revert ConfirmDialog, and beforeunload guard', () => {
    beforeEach(() => {
      adminApi.getConfigs.mockResolvedValue(CONFIG_FIXTURE);
      adminApi.updateConfig.mockResolvedValue({ ok: true });
    });

    it('opens Old→New diff ConfirmDialog on valid save and only calls updateConfig after confirmation', async () => {
      render(<ConfigPage />);
      const termInput = await screen.findByLabelText(/Độ dài một kỳ/, { selector: 'input' });
      await waitFor(() => expect(termInput).toBeEnabled());

      // Edit termDays (45 -> 60) and commissionTerm1 (12.5% -> 15%)
      fireEvent.change(termInput, { target: { value: '60' } });
      fireEvent.click(screen.getByRole('button', { name: /2\. Giá/ }));
      const commInput = screen.getByLabelText(/Hoa hồng kỳ 1/, { selector: 'input' });
      fireEvent.change(commInput, { target: { value: '15' } });

      // Submit form -> ConfirmDialog opens, API NOT called yet
      fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi tham số/ }));
      expect(adminApi.updateConfig).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Xác nhận áp dụng tham số hệ thống?')).toBeInTheDocument();
      expect(within(dialog).getByText(/Độ dài một kỳ \(ngày\)/)).toBeInTheDocument();
      expect(within(dialog).getByText('45')).toBeInTheDocument();
      expect(within(dialog).getByText('60')).toBeInTheDocument();
      expect(within(dialog).getByText(/Hoa hồng kỳ 1 \(%\)/)).toBeInTheDocument();
      expect(within(dialog).getByText('12,5%')).toBeInTheDocument();
      expect(within(dialog).getByText('15%')).toBeInTheDocument();
      expect(within(dialog).getAllByText(/→/)).toHaveLength(2);

      // Cancel closes dialog without calling API
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(adminApi.updateConfig).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Re-open and confirm -> calls updateConfig for both dirty keys
      fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi tham số/ }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Áp dụng thay đổi' }));

      await waitFor(() => {
        expect(adminApi.updateConfig).toHaveBeenCalledTimes(2);
      });
      expect(adminApi.updateConfig).toHaveBeenCalledWith('term_length_days', '60');
      expect(adminApi.updateConfig).toHaveBeenCalledWith('commission_rate_term1', '0.15');
    });

    it('shows validation error immediately without opening ConfirmDialog when input is invalid', async () => {
      render(<ConfigPage />);
      const termInput = await screen.findByLabelText(/Độ dài một kỳ/, { selector: 'input' });
      await waitFor(() => expect(termInput).toBeEnabled());

      fireEvent.change(termInput, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi tham số/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent('term_length_days');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(adminApi.updateConfig).not.toHaveBeenCalled();
    });

    it('gates "Hoàn tác tất cả" behind ConfirmDialog before reverting changes', async () => {
      render(<ConfigPage />);
      const termInput = await screen.findByLabelText(/Độ dài một kỳ/, { selector: 'input' });
      await waitFor(() => expect(termInput).toBeEnabled());

      fireEvent.change(termInput, { target: { value: '60' } });
      expect(termInput).toHaveValue(60);

      fireEvent.click(screen.getByRole('button', { name: /Hoàn tác tất cả/ }));

      // Value is NOT reverted yet until confirmed
      expect(termInput).toHaveValue(60);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Hoàn tác tất cả thay đổi chưa lưu?')).toBeInTheDocument();

      // Cancel keeps edits
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(termInput).toHaveValue(60);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Confirm reverts to saved value 45
      fireEvent.click(screen.getByRole('button', { name: /Hoàn tác tất cả/ }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Hoàn tác' }));

      await waitFor(() => expect(termInput).toHaveValue(45));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('registers beforeunload guard only when form has unsaved changes', async () => {
      render(<ConfigPage />);
      const termInput = await screen.findByLabelText(/Độ dài một kỳ/, { selector: 'input' });
      await waitFor(() => expect(termInput).toBeEnabled());

      // Clean state: beforeunload is NOT prevented
      const cleanEvent = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(cleanEvent);
      expect(cleanEvent.defaultPrevented).toBe(false);

      // Dirty state: beforeunload IS prevented
      fireEvent.change(termInput, { target: { value: '55' } });
      const dirtyEvent = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(dirtyEvent);
      expect(dirtyEvent.defaultPrevented).toBe(true);

      // Revert back to original value -> beforeunload is cleaned up
      fireEvent.change(termInput, { target: { value: '45' } });
      const afterRevertEvent = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(afterRevertEvent);
      expect(afterRevertEvent.defaultPrevented).toBe(false);
    });
  });

  describe('2. ViolationWordsPage live switch confirmation & in-flight disable', () => {
    const sampleWords = [
      {
        id: 'vw-1',
        word: 'hàng fake',
        category: 'COUNTERFEIT',
        severity: 'BLOCKED',
        action: 'AUTO_REJECT',
        isActive: true,
      },
      {
        id: 'vw-2',
        word: 'vay nóng',
        category: 'SPAM',
        severity: 'WARNING',
        action: 'AUTO_FLAG',
        isActive: false,
      },
    ];

    beforeEach(() => {
      violationWordAdminApi.search.mockResolvedValue({
        content: sampleWords,
        totalPages: 1,
        totalElements: 2,
      });
    });

    it('opens ConfirmDialog on switch click, aborts on cancel, and prevents double-submit while in flight', async () => {
      let resolveToggle;
      violationWordAdminApi.toggle.mockImplementation(
        () => new Promise((resolve) => { resolveToggle = resolve; }),
      );

      render(wrap(<ViolationWordsPage />, '/admin/violation-words'));
      expect(await screen.findByText('hàng fake')).toBeInTheDocument();

      const row = screen.getByText('hàng fake').closest('tr');
      const toggleSwitch = within(row).getByRole('switch');

      // Click switch -> opens ConfirmDialog, API NOT called yet
      fireEvent.click(toggleSwitch);
      expect(violationWordAdminApi.toggle).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: /Tắt từ khóa "hàng fake"\?/ })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Tắt từ khóa' })).toBeInTheDocument();

      // Cancel aborts
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(violationWordAdminApi.toggle).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Re-open and double-click confirm -> only 1 API call and switch is disabled while in-flight
      fireEvent.click(toggleSwitch);
      const dialog2 = await screen.findByRole('dialog');
      const confirmBtn = within(dialog2).getByRole('button', { name: /Tắt/ });
      fireEvent.click(confirmBtn);
      fireEvent.click(confirmBtn);

      expect(violationWordAdminApi.toggle).toHaveBeenCalledTimes(1);
      expect(violationWordAdminApi.toggle).toHaveBeenCalledWith('vw-1');
      expect(confirmBtn).toBeDisabled();
      expect(toggleSwitch).toBeDisabled();

      resolveToggle({ id: 'vw-1', isActive: false });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(toggleSwitch).not.toBeDisabled();
      });
    });
  });

  describe('3. ReceiptClauseTemplatesPage live switch confirmation & in-flight disable', () => {
    const sampleClauses = [
      {
        id: 'cl-1',
        displayOrder: 1,
        title: 'ĐIỀU 5 — GIẢM GIÁ',
        bodyTemplate: 'Giá bán không được thấp hơn {{floorPrice}}.',
        active: true,
      },
      {
        id: 'cl-2',
        displayOrder: 2,
        title: 'ĐIỀU 6 — TẠM ẨN',
        bodyTemplate: 'Nội dung điều khoản phụ.',
        active: false,
      },
    ];

    beforeEach(() => {
      receiptClauseAdminApi.list.mockResolvedValue(sampleClauses);
    });

    it('opens ConfirmDialog on switch click, aborts on cancel, and prevents double-submit while in flight', async () => {
      let resolveToggle;
      receiptClauseAdminApi.toggle.mockImplementation(
        () => new Promise((resolve) => { resolveToggle = resolve; }),
      );

      render(wrap(<ReceiptClauseTemplatesPage />, '/admin/receipt-clause-templates'));
      const matches = await screen.findAllByText('ĐIỀU 5 — GIẢM GIÁ');
      const card = matches[0].closest('div.bg-white');
      const toggleSwitch = within(card).getByRole('switch');

      // Click switch -> opens ConfirmDialog, API NOT called yet
      fireEvent.click(toggleSwitch);
      expect(receiptClauseAdminApi.toggle).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: /Tắt điều khoản "ĐIỀU 5 — GIẢM GIÁ"\?/ })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Tắt điều khoản' })).toBeInTheDocument();

      // Cancel aborts
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(receiptClauseAdminApi.toggle).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Re-open and double-click confirm -> only 1 API call and switch is disabled while in-flight
      fireEvent.click(toggleSwitch);
      const dialog2 = await screen.findByRole('dialog');
      const confirmBtn = within(dialog2).getByRole('button', { name: /Tắt/ });
      fireEvent.click(confirmBtn);
      fireEvent.click(confirmBtn);

      expect(receiptClauseAdminApi.toggle).toHaveBeenCalledTimes(1);
      expect(receiptClauseAdminApi.toggle).toHaveBeenCalledWith('cl-1');
      expect(confirmBtn).toBeDisabled();
      expect(toggleSwitch).toBeDisabled();

      resolveToggle({ ...sampleClauses[0], active: false });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(toggleSwitch).not.toBeDisabled();
      });
    });
  });

  describe('4. VoucherTemplatesPage live switch confirmation & in-flight disable', () => {
    const sampleTemplates = [
      {
        id: 1,
        name: 'Freeship Bạc',
        description: 'Miễn phí vận chuyển tối đa 15k',
        type: 'SHIPPING',
        discountKind: 'FIXED',
        discountValue: 15000,
        maxDiscountAmount: null,
        minOrderAmount: 100000,
        validDays: 30,
        active: true,
        tierRules: [{ tier: 'SILVER', quantityPerMonth: 1 }],
      },
      {
        id: 2,
        name: 'Giảm đơn VIP',
        description: 'Giảm 10% đơn hàng',
        type: 'ORDER_DISCOUNT',
        discountKind: 'PERCENT',
        discountValue: 0.1,
        maxDiscountAmount: 50000,
        minOrderAmount: 200000,
        validDays: 15,
        active: false,
        tierRules: [{ tier: 'GOLD', quantityPerMonth: 2 }],
      },
    ];

    beforeEach(() => {
      membershipAdminApi.getVoucherTemplates.mockResolvedValue(sampleTemplates);
      membershipAdminApi.activateVoucherTemplate.mockResolvedValue({ id: 2, active: true });
    });

    it('opens ConfirmDialog on switch click, aborts on cancel, and prevents double-submit while in flight', async () => {
      let resolveDeactivate;
      membershipAdminApi.deactivateVoucherTemplate.mockImplementation(
        () => new Promise((resolve) => { resolveDeactivate = resolve; }),
      );

      render(wrap(<VoucherTemplatesPage />, '/admin/voucher-templates'));
      expect(await screen.findByText('Freeship Bạc')).toBeInTheDocument();

      const row = screen.getByText('Freeship Bạc').closest('tr');
      const toggleSwitch = within(row).getByRole('switch');

      // Click switch -> opens ConfirmDialog, API NOT called yet
      fireEvent.click(toggleSwitch);
      expect(membershipAdminApi.deactivateVoucherTemplate).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: /Ngừng phát mẫu voucher "Freeship Bạc"\?/ })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Ngừng phát' })).toBeInTheDocument();

      // Cancel aborts
      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(membershipAdminApi.deactivateVoucherTemplate).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Re-open and double-click confirm -> only 1 API call and switch/confirm disabled while in-flight
      fireEvent.click(toggleSwitch);
      const dialog2 = await screen.findByRole('dialog');
      const confirmBtn = within(dialog2).getByRole('button', { name: 'Ngừng phát' });
      fireEvent.click(confirmBtn);
      fireEvent.click(confirmBtn);

      expect(membershipAdminApi.deactivateVoucherTemplate).toHaveBeenCalledTimes(1);
      expect(membershipAdminApi.deactivateVoucherTemplate).toHaveBeenCalledWith(1);
      expect(confirmBtn).toBeDisabled();
      expect(toggleSwitch).toBeDisabled();

      resolveDeactivate({ id: 1, active: false });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(toggleSwitch).not.toBeDisabled();
      });

      // Inactive voucher switch -> opens "Phát lại" ConfirmDialog and calls activateVoucherTemplate on confirm
      const row2 = screen.getByText('Giảm đơn VIP').closest('tr');
      const toggleSwitch2 = within(row2).getByRole('switch');
      fireEvent.click(toggleSwitch2);
      expect(membershipAdminApi.activateVoucherTemplate).not.toHaveBeenCalled();

      const dialog3 = await screen.findByRole('dialog');
      expect(within(dialog3).getByRole('heading', { name: /Phát lại mẫu voucher "Giảm đơn VIP"\?/ })).toBeInTheDocument();
      fireEvent.click(within(dialog3).getByRole('button', { name: 'Phát lại' }));

      await waitFor(() => {
        expect(membershipAdminApi.activateVoucherTemplate).toHaveBeenCalledTimes(1);
        expect(membershipAdminApi.activateVoucherTemplate).toHaveBeenCalledWith(2);
      });
    });
  });
});
