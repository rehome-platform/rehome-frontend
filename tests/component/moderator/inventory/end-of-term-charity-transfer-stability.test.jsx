import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import { endTermService } from '../../../../src/features/moderator/services/warehouseApi.js';
import { orgVerificationService } from '../../../../src/features/moderator/services/orgVerificationApi.js';
import baseApi from '../../../../src/services/baseApi.js';

vi.mock('../../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'mod-1', accountId: 'mod-1', role: 'MODERATOR', warehouseId: 'wh-1', warehouseName: 'Kho Q7' },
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
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('W40: EndOfTermPage charity transfer flow stability', () => {
  it('keeps organization selection and confirmation modal open across 1s timer ticks without unmocked requests', async () => {
    const unclaimedItem = {
      id: 'Q7-AT-099',
      sku: 'Q7-AT-099',
      name: 'Áo dạ tweed W40',
      status: 'UNCLAIMED',
      currentPrice: 350000,
      allowedActions: ['TRANSFER'],
    };

    const requestSpy = vi.spyOn(baseApi, 'request');
    vi.spyOn(endTermService, 'list').mockResolvedValue({
      items: [unclaimedItem],
      content: [unclaimedItem],
      totalElements: 1,
      totalPages: 1,
    });
    vi.spyOn(endTermService, 'pendingPricing').mockResolvedValue([]);
    vi.spyOn(endTermService, 'read').mockResolvedValue(unclaimedItem);
    vi.spyOn(orgVerificationService, 'getExistingOrganizations').mockResolvedValue({
      data: [
        {
          id: 'org-charity-1',
          name: 'Quỹ Tình Thương TP.HCM',
          orgType: 'Tổ chức từ thiện',
          verificationStatus: 'VERIFIED',
          status: 'ACTIVE',
        },
      ],
    });
    const transferSpy = vi.spyOn(endTermService, 'transfer').mockResolvedValue({
      id: 'Q7-AT-099',
      status: 'DONATED',
    });

    render(
      <Wrapper initialEntries={['/moderator/end-of-term']}>
        <EndOfTermPage />
      </Wrapper>,
    );

    expect(await screen.findByText('Q7-AT-099')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mở xử lý' }));

    const orgSelect = await screen.findByLabelText('Tổ chức từ thiện nhận chuyển giao');
    await waitFor(() => expect(within(orgSelect).getByText(/Quỹ Tình Thương TP\.HCM/)).toBeInTheDocument());
    fireEvent.change(orgSelect, { target: { value: 'org-charity-1' } });
    expect(orgSelect).toHaveValue('org-charity-1');

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giao hàng vô thừa nhận' }));
    expect(await screen.findByRole('heading', { name: 'Xác nhận chuyển giao từ thiện' })).toBeInTheDocument();

    // Wait past at least one 1000ms timer tick in useEndTermDetail to ensure modal does not auto-close or lose org
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(screen.getByRole('heading', { name: 'Xác nhận chuyển giao từ thiện' })).toBeInTheDocument();
    expect(orgSelect).toHaveValue('org-charity-1');

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(transferSpy).toHaveBeenCalledWith('Q7-AT-099', { organizationId: 'org-charity-1' }, expect.anything());
    });
    expect(requestSpy).not.toHaveBeenCalled();
  });
});
