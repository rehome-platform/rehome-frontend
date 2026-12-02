import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Phase2Provider } from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import { ToastProvider } from '../../../../src/context/ToastContext.jsx';
import PhotoUpload from '../../../../src/features/moderator/components/PhotoUpload.jsx';
import ProductEditModal from '../../../../src/features/moderator/components/ProductEditModal.jsx';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import DonationsPage from '../../../../src/features/moderator/pages/DonationsPage.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import { useReturnProcessing } from '../../../../src/features/moderator/hooks/useReturnProcessing.jsx';
import {
  catalogService,
  endTermService,
  inventoryService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import { returnService } from '../../../../src/features/moderator/services/returnApi.js';
import { donationService } from '../../../../src/features/moderator/services/donationApi.js';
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

describe('W38: Upload folder routing (RETURN_REQUESTS / DONATION / default PRODUCTS)', () => {
  it('inventoryService.upload sends folder query param with PRODUCTS default', async () => {
    const requestSpy = vi.spyOn(baseApi, 'request').mockResolvedValue({
      status: 200,
      data: { result: { url: 'https://cdn.rehome.test/ok.jpg' } },
    });
    const file = new File(['img'], 'evidence.jpg', { type: 'image/jpeg' });

    await inventoryService.upload(file);
    expect(requestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: 'post', url: '/uploads?folder=PRODUCTS' }),
    );

    await inventoryService.upload(file, { folder: 'RETURN_REQUESTS' });
    expect(requestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: 'post', url: '/uploads?folder=RETURN_REQUESTS' }),
    );

    await inventoryService.upload(file, { folder: 'DONATION' });
    expect(requestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: 'post', url: '/uploads?folder=DONATION' }),
    );
  });

  it('PhotoUpload passes folder option to inventoryService.upload when provided and omits it by default', async () => {
    const uploadSpy = vi
      .spyOn(inventoryService, 'upload')
      .mockResolvedValue({ url: 'https://cdn.rehome.test/photo.jpg' });
    const file = new File(['img'], 'sample.jpg', { type: 'image/jpeg' });

    const defaultView = render(
      <Wrapper>
        <PhotoUpload onChange={vi.fn()} />
      </Wrapper>,
    );
    fireEvent.change(defaultView.container.querySelector('input[type="file"]'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
    expect(uploadSpy.mock.calls[0][1].folder).toBeUndefined();
    defaultView.unmount();

    const customView = render(
      <Wrapper>
        <PhotoUpload onChange={vi.fn()} folder="DONATION" />
      </Wrapper>,
    );
    fireEvent.change(customView.container.querySelector('input[type="file"]'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(2));
    expect(uploadSpy.mock.calls[1][1]).toEqual(expect.objectContaining({ folder: 'DONATION' }));
  });

  it('useReturnProcessing.uploadEvidence passes folder RETURN_REQUESTS', async () => {
    vi.spyOn(returnService, 'listForWorkspace').mockResolvedValue({ data: [] });
    const uploadSpy = vi
      .spyOn(inventoryService, 'upload')
      .mockResolvedValue({ url: 'https://cdn.rehome.test/return-ev.jpg' });

    const { result } = renderHook(useReturnProcessing, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const file = new File(['ev'], 'return.jpg', { type: 'image/jpeg' });
    await act(async () => {
      await result.current.uploadEvidence([file]);
    });

    expect(uploadSpy).toHaveBeenCalledWith(file, { folder: 'RETURN_REQUESTS' });
  });

  it('InventoryDetailPage degraded evidence PhotoUpload passes folder RETURN_REQUESTS while ADD_PHOTOS keeps default', async () => {
    vi.spyOn(inventoryService, 'read').mockResolvedValue({
      id: 'Q7-AK-000111',
      sku: 'Q7-AK-000111',
      name: 'Áo khoác kaki',
      status: 'ON_SALE',
      currentPrice: 300000,
      allowedActions: ['ADD_PHOTOS'],
    });
    vi.spyOn(inventoryService, 'degradedCases').mockResolvedValue([]);
    vi.spyOn(returnService, 'list').mockResolvedValue({ data: [] });
    const uploadSpy = vi
      .spyOn(inventoryService, 'upload')
      .mockResolvedValue({ url: 'https://cdn.rehome.test/degraded.jpg' });

    render(
      <Wrapper initialEntries={['/moderator/inventory/Q7-AK-000111']}>
        <Routes>
          <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
        </Routes>
      </Wrapper>,
    );

    expect(await screen.findByRole('heading', { name: 'Áo khoác kaki' })).toBeInTheDocument();

    // ADD_PHOTOS upload on detail page keeps default (PRODUCTS)
    const addPhotoInput = document.querySelector('input[type="file"]');
    const productFile = new File(['p'], 'prod.jpg', { type: 'image/jpeg' });
    fireEvent.change(addPhotoInput, { target: { files: [productFile] } });
    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
    expect(uploadSpy.mock.calls[0][1].folder).toBeUndefined();

    // Open degraded modal and upload evidence -> folder=RETURN_REQUESTS
    fireEvent.click(screen.getByRole('button', { name: 'Hàng xuống cấp' }));
    const dialog = await screen.findByRole('dialog');
    const degradedInput = dialog.querySelector('input[type="file"]');
    const degradedFile = new File(['d'], 'degraded.jpg', { type: 'image/jpeg' });
    fireEvent.change(degradedInput, { target: { files: [degradedFile] } });

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(2));
    expect(uploadSpy.mock.calls[1][1]).toEqual(expect.objectContaining({ folder: 'RETURN_REQUESTS' }));
  });

  it('DonationsPage record donation modal PhotoUpload passes folder DONATION', async () => {
    vi.spyOn(donationService, 'myWarehouses').mockResolvedValue([{ id: 'wh-1', name: 'Kho Q7' }]);
    vi.spyOn(donationService, 'warehouseCampaigns').mockResolvedValue({
      items: [
        {
          id: 'camp-1',
          title: 'Chiến dịch mùa đông',
          status: 'OPEN',
          organizationName: 'Quỹ Tình Thương',
          endDate: '2099-12-31T00:00:00Z',
        },
      ],
      totalElements: 1,
      totalPages: 1,
    });
    vi.spyOn(donationService, 'listDonations').mockResolvedValue([]);
    const uploadSpy = vi
      .spyOn(inventoryService, 'upload')
      .mockResolvedValue({ url: 'https://cdn.rehome.test/donation.jpg' });

    render(
      <Wrapper initialEntries={['/moderator/donations?donorName=Nguyen+Van+A']}>
        <DonationsPage />
      </Wrapper>,
    );

    const dialog = await screen.findByRole('dialog');
    const fileInput = dialog.querySelector('input[type="file"]');
    const file = new File(['don'], 'package.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
    expect(uploadSpy.mock.calls[0][1]).toEqual(expect.objectContaining({ folder: 'DONATION' }));
  });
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
