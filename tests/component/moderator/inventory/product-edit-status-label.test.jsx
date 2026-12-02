import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import ProductEditModal from '../../../../src/features/moderator/components/ProductEditModal.jsx';
import { catalogService } from '../../../../src/features/moderator/services/warehouseApi.js';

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

describe('W39: ProductEditModal status label localized in Vietnamese', () => {
  it('displays "Đang bán" for ON_SALE, "Đã bán" for SOLD, and "—" when missing', () => {
    vi.spyOn(catalogService, 'list').mockResolvedValue({ categories: [], brands: [] });

    const { rerender } = render(
      <Wrapper>
        <ProductEditModal
          isOpen
          item={{ id: 'Q7-AK-1', sku: 'Q7-AK-1', name: 'Áo sơ mi', status: 'ON_SALE', photos: [] }}
          onClose={vi.fn()}
          onUpdated={vi.fn()}
        />
      </Wrapper>,
    );

    expect(screen.getByLabelText(/Trạng thái/i)).toHaveValue('Đang bán');

    rerender(
      <Wrapper>
        <ProductEditModal
          isOpen
          item={{ id: 'Q7-AK-1', sku: 'Q7-AK-1', name: 'Áo sơ mi', status: 'SOLD', photos: [] }}
          onClose={vi.fn()}
          onUpdated={vi.fn()}
        />
      </Wrapper>,
    );
    expect(screen.getByLabelText(/Trạng thái/i)).toHaveValue('Đã bán');

    rerender(
      <Wrapper>
        <ProductEditModal
          isOpen
          item={{ id: 'Q7-AK-1', sku: 'Q7-AK-1', name: 'Áo sơ mi', status: '', photos: [] }}
          onClose={vi.fn()}
          onUpdated={vi.fn()}
        />
      </Wrapper>,
    );
    expect(screen.getByLabelText(/Trạng thái/i)).toHaveValue('—');
  });
});
