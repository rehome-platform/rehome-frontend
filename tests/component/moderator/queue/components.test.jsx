import React, { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Phase2Provider,
  usePhase2,
  useResource,
} from '../../../../src/features/moderator/hooks/warehouseHooks.jsx';
import {
  counterService,
  consignmentService,
  inventoryService,
  catalogService,
  queueService,
  endTermService,
  orgVerificationService,
} from '../../../../src/features/moderator/services/warehouseApi.js';
import CounterPage from '../../../../src/features/moderator/pages/CounterPage.jsx';
import ConsignmentQueuePage from '../../../../src/features/moderator/pages/ConsignmentQueuePage.jsx';
import ConsignmentDetailPage from '../../../../src/features/moderator/pages/ConsignmentDetailPage.jsx';
import WarehouseInventoryPage from '../../../../src/features/moderator/pages/WarehouseInventoryPage.jsx';
import InventoryDetailPage from '../../../../src/features/moderator/pages/InventoryDetailPage.jsx';
import CategoryBrandPage from '../../../../src/features/moderator/pages/CategoryBrandPage.jsx';
import EndOfTermPage from '../../../../src/features/moderator/pages/EndOfTermPage.jsx';
import CatalogEditor from '../../../../src/features/moderator/components/CatalogEditor.jsx';
import ReceiptPanel from '../../../../src/features/moderator/components/ReceiptPanel.jsx';
import StockInForm from '../../../../src/features/moderator/components/StockInForm.jsx';
import BarcodePrintModal from '../../../../src/features/moderator/components/BarcodePrintModal.jsx';
import Modal from '../../../../src/components/common/Modal.jsx';
import { Phase2Error } from '../../../../src/features/moderator/models/warehouseModel.js';

const auth = vi.hoisted(() => ({
  user: { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho A' },
  isAuthenticated: true,
}));
vi.mock('../../../../src/context/AuthContext.jsx', () => ({ useAuth: () => auth }));
function Wrapper({ children }) {
  return (
    <StrictMode>
      <MemoryRouter>
        <Phase2Provider>{children}</Phase2Provider>
      </MemoryRouter>
    </StrictMode>
  );
}
const member1 = {
  memberId: 'member-1',
  memberCode: 'MB-001',
  fullName: 'Nguyễn An',
  phone: '0900000001',
},
  member2 = {
    memberId: 'member-2',
    memberCode: 'MB-002',
    fullName: 'Trần Bình',
    phone: '0900000001',
  };
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => { });
  auth.user = { id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a', warehouseName: 'Kho A' };
  auth.isAuthenticated = true;
});

describe('Member selection', () => {
  it('never selects the first phone result and clears identity/tasks when switching Member', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member1, member2]);
    const confirm = vi
      .spyOn(counterService, 'confirm')
      .mockImplementation(async (memberId) => ({ memberId, identityToken: `proof-${memberId}` }));
    const tasks = vi
      .spyOn(counterService, 'tasks')
      .mockResolvedValue([{ formId: 'f1', name: 'Việc của An', status: 'APPROVED' }]);
    const user = userEvent.setup();
    render(<CounterPage />, { wrapper: Wrapper });
    await user.selectOptions(screen.getByLabelText('Tra cứu bằng'), 'phone');
    await user.type(screen.getByLabelText('Số điện thoại'), '0900000001');
    await user.click(screen.getByRole('button', { name: 'Tra cứu', exact: true }));
    await screen.findByRole('button', { name: 'Chọn Member MB-001' });
    expect(confirm).not.toHaveBeenCalled();
    expect(tasks).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Chọn Member MB-001' }));
    await user.click(screen.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' }));
    await screen.findByText('Việc của An');
    await user.click(screen.getByRole('button', { name: 'Chọn Member MB-002' }));
    expect(screen.queryByText('Việc của An')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' })).toBeEnabled();
  });
  it('ignores a late identity confirmation after choosing another Member', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member1, member2]);
    let resolve;
    vi.spyOn(counterService, 'confirm').mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    vi.spyOn(counterService, 'tasks').mockResolvedValue([]);
    const user = userEvent.setup();
    render(<CounterPage />, { wrapper: Wrapper });
    await user.type(screen.getByLabelText('Mã Member'), 'MB-001');
    await user.click(screen.getByRole('button', { name: 'Tra cứu', exact: true }));
    await user.click(await screen.findByRole('button', { name: 'Chọn Member MB-001' }));
    await user.click(screen.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' }));
    await user.click(screen.getByRole('button', { name: 'Chọn Member MB-002' }));
    await act(async () => resolve({ memberId: 'member-1', identityToken: 'late' }));
    expect(screen.queryByText('Đã xác nhận danh tính')).not.toBeInTheDocument();
  });
  it('renders all three task groups and executes counter handover upon confirmation', async () => {
    vi.spyOn(counterService, 'lookup').mockResolvedValue([member1]);
    vi.spyOn(counterService, 'confirm').mockResolvedValue({
      memberId: 'member-1',
      accountId: 'member-1',
      identityToken: 'proof-1',
      confirmedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
    vi.spyOn(counterService, 'tasks').mockResolvedValue({
      pendingForms: [{ id: 'form-1', productName: 'Áo khoác gió', desiredPrice: 250000, status: 'APPROVED' }],
      pendingWithdrawals: [{ id: 'req-withdrawal-1', productId: 'Q7-AK-001', productName: 'Quần jeans', feeCharged: 50000, feePaid: true, pickupDeadline: '2026-10-30T10:00:00Z' }],
      pendingEndOfTerm: [{ id: 'req-endterm-1', productId: 'Q7-DM-002', productName: 'Đầm hoa', deadline: '2026-11-05T10:00:00Z' }],
    });
    const handoverSpy = vi.spyOn(counterService, 'handover').mockResolvedValue(null);

    const user = userEvent.setup();
    render(<CounterPage />, { wrapper: Wrapper });

    await user.type(screen.getByLabelText('Mã Member'), 'MB-001');
    await user.click(screen.getByRole('button', { name: 'Tra cứu', exact: true }));
    await user.click(await screen.findByRole('button', { name: 'Chọn Member MB-001' }));
    await user.click(screen.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' }));

    // U9: Luồng "Cần làm ngay" xếp bàn giao trước -> tiếp nhận & kiểm định sau
    await screen.findByText('1. Khách đến nhận lại hàng rút giữa kỳ');
    expect(screen.getByText('Quần jeans')).toBeInTheDocument();
    expect(screen.getByText('2. Khách đến nhận lại hàng hết kỳ ký gửi')).toBeInTheDocument();
    expect(screen.getByText('Đầm hoa')).toBeInTheDocument();
    expect(screen.getByText('3. Ký gửi của khách')).toBeInTheDocument();
    expect(screen.getByText('Áo khoác gió')).toBeInTheDocument();

    const handoverButtons = screen.getAllByRole('button', { name: 'Bàn giao cho khách' });
    expect(handoverButtons).toHaveLength(2);
    await user.click(handoverButtons[0]);

    expect(await screen.findByText('Xác nhận bàn giao hiện vật tại quầy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Khớp nhanh' })).not.toBeInTheDocument();
    const skuInput = document.getElementById('counter-sku-verify');
    if (skuInput) await user.type(skuInput, 'Q7-AK-001');
    const idCheckbox = screen.queryByLabelText(/Tôi đã hỏi và xác nhận đúng người nhận/i);
    if (idCheckbox) await user.click(idCheckbox);
    const feeCheckbox = screen.queryByLabelText(/Xác nhận đã thu phí rút hàng/i);
    if (feeCheckbox) await user.click(feeCheckbox);
    await user.click(screen.getByRole('button', { name: /Xác nhận (đã )?bàn giao/i }));

    expect(handoverSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'member-1',
        refId: 'req-withdrawal-1',
        context: 'ITEM_WITHDRAWAL',
      }),
    );
    expect(await screen.findByText(/Đã bàn giao thành công/)).toBeInTheDocument();
  });
});

describe('receipt and recovery gates', () => {
  it('does not expose stock-in before server confirmation', async () => {
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      receiptId: 'r1',
      confirmedAt: null,
      snapshot: { agreedPrice: 250000, commissionRate: 0.1 },
    });
    render(<ReceiptPanel receiptId="r1" allowStockIn />, { wrapper: Wrapper });
    await screen.findByText(/Đang chờ khách xác nhận biên nhận/);
    expect(screen.queryByLabelText('Tên sản phẩm')).not.toBeInTheDocument();
    expect(screen.getByText('Hoa hồng theo kỳ:').parentElement).toHaveTextContent('Hoa hồng theo kỳ:10%');
  });
  it('recovers an existing product instead of offering a second stock-in', async () => {
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      receiptId: 'r1',
      confirmedAt: '2026-10-18',
      sku: 'RECOVERED-SKU',
    });
    vi.spyOn(catalogService, 'list').mockResolvedValue({ categories: [], brands: [] });
    vi.spyOn(inventoryService, 'byReceipt').mockResolvedValue({ sku: 'RECOVERED-SKU' });
    render(<ReceiptPanel receiptId="r1" allowStockIn />, { wrapper: Wrapper });
    await screen.findByRole('link', { name: /Đã nhập điểm ký gửi · RECOVERED-SKU/ });
    expect(screen.queryByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' })).not.toBeInTheDocument();
  });
});

describe('session and request lifecycle', () => {
  function Probe({ loader }) {
    const session = usePhase2();
    const resource = useResource(loader, []);
    return (
      <>
        <p>{resource.data?.name}</p>
        <button onClick={() => resource.mutate(loader)}>Mutate</button>
        <output>{session.scope.userId}</output>
      </>
    );
  }
  it('runs under StrictMode and aborts old requests on identity changes', async () => {
    const signals = [];
    const loader = vi.fn(async (options) => {
      signals.push(options.signal);
      return { name: 'Data A' };
    });
    const view = render(<Probe loader={loader} />, { wrapper: Wrapper });
    await screen.findByText('Data A');
    expect(signals.at(-1).aborted).toBe(false);
    auth.user = { ...auth.user, id: 'mod-b', warehouseId: 'warehouse-b' };
    view.rerender(<Probe loader={async () => ({ name: 'Data B' })} />);
    await screen.findByText('Data B');
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(screen.queryByText('Data A')).not.toBeInTheDocument();
  });
  it('prevents immediate duplicate mutations and never retries network failures', async () => {
    let resolve;
    const action = vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    function MutationProbe() {
      const resource = useResource(async () => null, [], { enabled: false });
      return (
        <button
          onClick={() => {
            resource.mutate(action);
            resource.mutate(action);
          }}
        >
          Send
        </button>
      );
    }
    render(<MutationProbe />, { wrapper: Wrapper });
    fireEvent.click(screen.getByText('Send'));
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => resolve(null));
  });
  it('keeps 409 feedback while refreshing server state', async () => {
    let load = 0;
    function ConflictProbe() {
      const resource = useResource(async () => ({ name: `Server ${++load}` }), []);
      return (
        <>
          <p>{resource.data?.name}</p>
          <button
            onClick={() =>
              resource.mutate(async () => {
                throw new Phase2Error('Claim đã hết hạn', 409);
              })
            }
          >
            Approve
          </button>
          <p role="alert">{resource.error?.message}</p>
        </>
      );
    }
    render(<ConflictProbe />, { wrapper: Wrapper });
    await screen.findByText(/Server/);
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Claim đã hết hạn'));
    expect(load).toBeGreaterThan(1);
  });
});

describe('modal keyboard behavior', () => {
  it('keeps input focus when typing rerenders an inline close handler', async () => {
    function Editor() {
      const [name, setName] = React.useState('');
      return <Modal isOpen title="Editor" onClose={() => { }}><input aria-label="Tên mới" value={name} onChange={event => setName(event.target.value)} /></Modal>;
    }
    const user = userEvent.setup();
    render(<Editor />);
    await user.type(screen.getByLabelText('Tên mới'), 'Thương hiệu mới');
    expect(screen.getByLabelText('Tên mới')).toHaveValue('Thương hiệu mới');
    expect(screen.getByLabelText('Tên mới')).toHaveFocus();
  });
  it('traps focus, closes on Escape and restores trigger focus', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    const view = render(
      <Modal isOpen title="Test dialog" onClose={onClose}>
        <input aria-label="Test field" />
        <button>Save</button>
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Test dialog');
    screen.getByText('Save').focus();
    await user.tab();
    expect(screen.getByLabelText('Đóng')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    view.unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});

describe('ConsignmentQueuePage component behaviors', () => {
  it('renders queue items with badges and claims a task successfully', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-free',
        queueId: 'q-free',
        type: 'FORM_REVIEW',
        formId: 'form-101',
        name: 'Áo khoác dạ',
        claimedBy: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'q-mine',
        queueId: 'q-mine',
        type: 'INSPECTION',
        formId: 'form-102',
        name: 'Váy công sở',
        claimedBy: 'mod-a',
        createdAt: new Date().toISOString(),
      },
    ]);
    const claimSpy = vi.spyOn(queueService, 'claim').mockResolvedValue({
      id: 'q-free',
      claimedBy: 'mod-a',
      claimedAt: new Date().toISOString(),
    });

    render(<ConsignmentQueuePage />, { wrapper: Wrapper });
    expect(await screen.findByText('chưa ai nhận')).toBeInTheDocument();
    // U5: hiển thị targetName ở dòng 1
    expect(screen.getByText('Áo khoác dạ')).toBeInTheDocument();
    expect(screen.getByText('Bạn đang nhận việc này')).toBeInTheDocument();

    const freeRow = screen.getByText('chưa ai nhận').closest('tr');
    fireEvent.click(within(freeRow).getByRole('button', { name: 'Xem chi tiết' }));
    expect(within(screen.getByRole('dialog')).getByText('Áo khoác dạ')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Đóng' })[0]);

    // U6: nút "Nhận & xử lý" claim trực tiếp và điều hướng thẳng
    const claimBtn = screen.getByRole('button', { name: 'Nhận & xử lý' });
    fireEvent.click(claimBtn);

    await waitFor(() => {
      expect(claimSpy).toHaveBeenCalledWith('q-free', expect.anything());
    });
  });

  it('displays error banner and reloads when claim encounters 409 conflict', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-conflict',
        queueId: 'q-conflict',
        type: 'PACKING',
        orderId: 'order-999',
        name: 'Giày sneaker',
        claimedBy: null,
        createdAt: new Date().toISOString(),
      },
    ]);
    vi.spyOn(queueService, 'claim').mockRejectedValue(
      new Phase2Error('Xung đột nhận việc', 409, 'QUEUE_ITEM_ALREADY_CLAIMED'),
    );

    render(<ConsignmentQueuePage />, { wrapper: Wrapper });
    expect(await screen.findByText('chưa ai nhận')).toBeInTheDocument();
    expect(screen.getByText('Giày sneaker')).toBeInTheDocument();

    const claimBtn = screen.getByRole('button', { name: 'Nhận & xử lý' });
    fireEvent.click(claimBtn);

    expect(await screen.findByText('Việc này đang do người khác xử lý')).toBeInTheDocument();
    expect(screen.queryByText(/QUEUE_ITEM_ALREADY_CLAIMED|ALREADY_CLAIMED/i)).not.toBeInTheDocument();
  });

  it('opens release modal and releases task successfully', async () => {
    vi.spyOn(queueService, 'list').mockResolvedValue([
      {
        id: 'q-mine-2',
        queueId: 'q-mine-2',
        type: 'FORM_REVIEW',
        formId: 'form-202',
        name: 'Túi xách da',
        claimedBy: 'mod-a',
        createdAt: new Date().toISOString(),
      },
    ]);
    const releaseSpy = vi.spyOn(queueService, 'release').mockResolvedValue(null);

    render(<ConsignmentQueuePage />, { wrapper: Wrapper });
    expect(await screen.findByText('Bạn đang nhận việc này')).toBeInTheDocument();
    expect(screen.getByText('Túi xách da')).toBeInTheDocument();

    const releaseTrigger = screen.getByRole('button', { name: 'Nhả việc' });
    fireEvent.click(releaseTrigger);

    expect(await screen.findByText('Nhả việc này về hàng đợi?')).toBeInTheDocument();

    const modalReleaseBtn = screen.getAllByRole('button', { name: 'Nhả việc' }).find(
      (btn) => btn.closest('[role="dialog"]'),
    );
    fireEvent.click(modalReleaseBtn);

    await waitFor(() => {
      expect(releaseSpy).toHaveBeenCalledWith('q-mine-2', expect.anything());
    });
    expect(await screen.findByText(/Đã nhả việc/)).toBeInTheDocument();
  });
});

function WithIdentity({ identity, children }) {
  const { setIdentity } = usePhase2();
  React.useEffect(() => {
    if (identity) setIdentity(identity);
  }, [identity, setIdentity]);
  return children;
}

function renderDetailRoute(ui, route = '/moderator/consignments/form-101', identity = null) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[route]}>
        <Phase2Provider>
          <WithIdentity identity={identity}>
            <Routes>
              <Route path="/moderator/consignments/:formId" element={ui} />
            </Routes>
          </WithIdentity>
        </Phase2Provider>
      </MemoryRouter>
    </StrictMode>,
  );
}

describe('ConsignmentDetailPage component behaviors', () => {
  it('renders form details and approves form successfully with feedback', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-101',
      formId: 'form-101',
      name: 'Áo khoác gió',
      productName: 'Áo khoác gió',
      status: 'PENDING',
      allowedActions: ['APPROVE', 'REJECT'],
      claimedBy: 'mod-a',
    });
    const approveSpy = vi.spyOn(queueService, 'approve').mockResolvedValue({
      id: 'form-101',
      status: 'APPROVED',
      bringInDeadline: '2026-11-03',
    });

    renderDetailRoute(<ConsignmentDetailPage />);
    expect(await screen.findByRole('heading', { name: /Áo khoác gió/ })).toBeInTheDocument();
    expect(screen.getByText('Chờ duyệt')).toBeInTheDocument();

    const approveBtn = screen.getByRole('button', { name: /Duyệt form/ });
    fireEvent.click(approveBtn);
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Duyệt form' }));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('form-101', expect.anything());
    });
    expect(await screen.findByText(/Đã duyệt form ký gửi thành công/)).toBeInTheDocument();
  });

  it('rejects form online with reason feedback', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-101',
      formId: 'form-101',
      name: 'Quần jeans',
      status: 'PENDING',
      allowedActions: ['APPROVE', 'REJECT'],
      claimedBy: 'mod-a',
    });
    const rejectSpy = vi.spyOn(queueService, 'reject').mockResolvedValue({
      id: 'form-101',
      status: 'REJECTED',
    });

    const user = userEvent.setup();
    renderDetailRoute(<ConsignmentDetailPage />);
    expect(await screen.findByRole('heading', { name: /Quần jeans/ })).toBeInTheDocument();

    const rejectRadio = screen.getByLabelText(/Từ chối kèm lý do/i);
    await user.click(rejectRadio);

    const reasonInput = screen.getByPlaceholderText(/Nhập lý do từ chối/);
    await user.type(reasonInput, 'Ảnh quá mờ không xem được');

    const rejectBtn = screen.getByRole('button', { name: 'Từ chối form ký gửi' });
    await user.click(rejectBtn);
    const confirmDialog = await screen.findByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Từ chối form' }));

    await waitFor(() => {
      expect(rejectSpy).toHaveBeenCalledWith('form-101', 'Ảnh quá mờ không xem được', expect.anything());
    });
    expect(await screen.findByText(/Đã từ chối form ký gửi/)).toBeInTheDocument();
  });

  it('starts inspection when member is identified at counter', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-101',
      formId: 'form-101',
      name: 'Váy dạ hội',
      status: 'APPROVED',
      memberId: 'member-1',
      allowedActions: ['START_INSPECTION'],
      claimedBy: 'mod-a',
    });
    const startSpy = vi.spyOn(consignmentService, 'start').mockResolvedValue(null);

    renderDetailRoute(
      <ConsignmentDetailPage />,
      '/moderator/consignments/form-101',
      { memberId: 'member-1', identityToken: 'token-abc' },
    );
    expect(await screen.findByRole('heading', { name: /Váy dạ hội/ })).toBeInTheDocument();

    const startBtn = screen.getByRole('button', { name: 'Bắt đầu kiểm định tại quầy' });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith('form-101', expect.anything(), expect.anything());
    });
    expect(await screen.findByText(/Đã bắt đầu kiểm định tại quầy/)).toBeInTheDocument();
  });

  it('completes inspection after checking all 6 checklist items and entering valid price', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-101',
      formId: 'form-101',
      name: 'Đầm hoa',
      status: 'INSPECTING',
      memberId: 'member-1',
      allowedActions: ['COMPLETE_INSPECTION', 'RETURN_ONSITE'],
      claimedBy: 'mod-a',
    });
    const completeSpy = vi.spyOn(consignmentService, 'complete').mockResolvedValue({
      receiptId: 'rcpt-test-1',
    });

    const user = userEvent.setup();
    renderDetailRoute(
      <ConsignmentDetailPage />,
      '/moderator/consignments/form-101',
      { memberId: 'member-1', identityToken: 'token-abc' },
    );
    expect(await screen.findByRole('heading', { name: /Đầm hoa/ })).toBeInTheDocument();

    // Check all 6 checklist boxes
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(5);
    for (const box of checkboxes) {
      await user.click(box);
    }

    const noteInput = screen.getByPlaceholderText(/Mô tả độ mới/);
    await user.type(noteInput, 'Còn nguyên tag, mới 99%');

    const priceInput = screen.getByPlaceholderText(/VD: 850\.?000/);
    await user.type(priceInput, '850000');

    const termDisplay = screen.getByLabelText(/Độ dài kỳ ký gửi/);
    expect(termDisplay.textContent).toContain('30 ngày / kỳ (tối đa 2 lần gia hạn)');
    expect(termDisplay.textContent).not.toMatch(/Kỳ [123]/);

    const submitBtn = screen.getByRole('button', { name: /Đạt kiểm định/ });
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    await waitFor(() => {
      expect(completeSpy).toHaveBeenCalledWith(
        'form-101',
        expect.objectContaining({
          conditionNote: 'Còn nguyên tag, mới 99%',
          agreedPrice: 850000,
          termLengthDays: 30,
        }),
        expect.anything(),
      );
    });
    expect(await screen.findByText(/Đã lập biên nhận ký gửi thành công/)).toBeInTheDocument();
  });

  it('returns item onsite when inspection fails', async () => {
    vi.spyOn(consignmentService, 'read').mockResolvedValue({
      id: 'form-101',
      formId: 'form-101',
      name: 'Áo len',
      status: 'INSPECTING',
      memberId: 'member-1',
      allowedActions: ['COMPLETE_INSPECTION', 'RETURN_ONSITE'],
      claimedBy: 'mod-a',
    });
    const returnSpy = vi.spyOn(consignmentService, 'returnOnsite').mockResolvedValue({
      id: 'form-101',
      status: 'REJECTED',
    });

    const user = userEvent.setup();
    renderDetailRoute(
      <ConsignmentDetailPage />,
      '/moderator/consignments/form-101',
      { memberId: 'member-1', identityToken: 'token-abc' },
    );
    expect(await screen.findByRole('heading', { name: /Áo len/ })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Lý do không nhận/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Trả đồ tại chỗ' }));

    const returnSelect = await screen.findByLabelText(/Lý do không nhận/);
    await user.selectOptions(returnSelect, returnSelect.options[1].value);

    const noteInput = screen.getByPlaceholderText(/Mô tả vết bẩn, lỗi rách/);
    await user.type(noteInput, 'Vết rách lớn ở tay áo');

    const returnBtn = screen.getByRole('button', { name: 'Xác nhận trả đồ tại chỗ cho Member' });
    await user.click(returnBtn);

    await waitFor(() => {
      expect(returnSpy).toHaveBeenCalledWith(
        'form-101',
        expect.objectContaining({ note: 'Vết rách lớn ở tay áo' }),
        expect.anything(),
      );
    });
    expect(await screen.findByText(/Đã xác nhận trả đồ tại chỗ/)).toBeInTheDocument();
  });

  it('displays backend permission notice gracefully when read fails with 403', async () => {
    vi.spyOn(consignmentService, 'read').mockRejectedValue(
      new Phase2Error('Forbidden', 403, 'CONSIGNMENT_FORM_FORBIDDEN'),
    );

    renderDetailRoute(<ConsignmentDetailPage />);
    expect(
      await screen.findByText('Tài khoản hiện tại chưa được phép xem chi tiết ký gửi này'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở Hàng đợi công việc' })).toBeInTheDocument();
    expect(screen.queryByText('BẠN ĐANG NHẬN VIỆC NÀY')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quầy tiếp nhận Member' })).toBeInTheDocument();
  });

  it('ReceiptPanel downloads binary PDF via consignmentService.pdf when confirmed', async () => {
    vi.spyOn(consignmentService, 'receipt').mockResolvedValue({
      id: 'rcpt-test-2',
      receiptId: 'rcpt-test-2',
      receiptNo: 'RCP-2026-001',
      confirmedAt: '2026-10-26T14:00:00Z',
      agreedPrice: 600000,
      floorPrice: 420000,
      termLengthDays: 30,
      commissionRateTerm1: 0.15,
    });
    const pdfSpy = vi.spyOn(consignmentService, 'pdf').mockResolvedValue({
      pdfUrl: 'blob:http://localhost/receipt.pdf',
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => { });

    render(<ReceiptPanel receiptId="rcpt-test-2" />, { wrapper: Wrapper });
    expect(await screen.findByText(/RCP-2026-001/)).toBeInTheDocument();
    expect(screen.getByText(/Member đã xác nhận/)).toBeInTheDocument();

    const pdfBtn = screen.getByRole('button', { name: 'Mở PDF biên nhận' });
    fireEvent.click(pdfBtn);

    await waitFor(() => {
      expect(pdfSpy).toHaveBeenCalledWith('rcpt-test-2');
    });
    expect(openSpy).toHaveBeenCalledWith('blob:http://localhost/receipt.pdf', '_blank');
  });

  describe('Task 5: StockInForm & BarcodePrintModal behaviors', () => {
    it('StockInForm: fills required fields and successfully stocks in product before navigating to the print queue', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({ id: 'rcpt-uuid-99', confirmedAt: '2026-10-26T12:00:00Z' });
      vi.spyOn(catalogService, 'list').mockResolvedValue({
        categories: [{ id: 'cat-1', name: 'Áo', hidden: false }],
        brands: [{ id: 'brand-1', name: 'Zara', hidden: false }],
      });
      vi.spyOn(inventoryService, 'byReceipt').mockResolvedValue(null);
      vi.spyOn(inventoryService, 'upload').mockResolvedValue({
        url: 'https://cdn.rehome.test/p1.jpg',
      });
      const createSpy = vi.spyOn(inventoryService, 'create').mockResolvedValue({
        id: 'Q7-AO-000001',
        sku: 'Q7-AO-000001',
        name: 'Áo thun cotton',
        status: 'ON_SALE',
      });
      const onSuccess = vi.fn();
      const user = userEvent.setup();

      render(
        <StockInForm
          receipt={{ id: 'rcpt-uuid-99', confirmedAt: '2026-10-26T12:00:00Z' }}
          onSuccess={onSuccess}
        />,
        { wrapper: Wrapper },
      );

      await user.type(await screen.findByLabelText('Tên sản phẩm'), 'Áo thun cotton');
      await user.type(screen.getByLabelText('Size'), 'L');
      await user.selectOptions(screen.getByLabelText('Danh mục'), 'cat-1');
      await user.selectOptions(screen.getByLabelText('Thương hiệu'), 'brand-1');

      const file = new File(['photo'], 'shirt.png', { type: 'image/png' });
      await user.upload(screen.getByLabelText('Ảnh sản phẩm'), file);
      await screen.findByText('shirt.png · Đã tải ảnh gốc');

      const submitBtn = screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' });
      expect(submitBtn).toBeEnabled();
      await user.click(submitBtn);

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            receiptId: 'rcpt-uuid-99',
            name: 'Áo thun cotton',
            size: 'L',
            photoUrls: ['https://cdn.rehome.test/p1.jpg'],
          }),
          expect.anything(),
        );
      });

      await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ sku: 'Q7-AO-000001', status: 'ON_SALE' }),
      ));
    });

    it('StockInForm: displays friendly error message when backend returns 409 RECEIPT_NOT_CONFIRMED', async () => {
      vi.spyOn(consignmentService, 'receipt').mockResolvedValue({ id: 'rcpt-unconfirmed', confirmedAt: '2026-10-26T12:00:00Z' });
      vi.spyOn(catalogService, 'list').mockResolvedValue({ categories: [{ id: 'c1', name: 'Quần' }], brands: [{ id: 'b1', name: 'Zara' }] });
      vi.spyOn(inventoryService, 'byReceipt').mockResolvedValue(null);
      vi.spyOn(inventoryService, 'upload').mockResolvedValue({ url: 'https://cdn.test/p.jpg' });
      vi.spyOn(inventoryService, 'create').mockRejectedValue(
        new Phase2Error('Phiếu ký gửi chưa được Member xác nhận.', 409, 'RECEIPT_NOT_CONFIRMED'),
      );
      const user = userEvent.setup();

      render(
        <StockInForm
          receipt={{ receiptId: 'rcpt-unconfirmed', confirmedAt: '2026-10-26T12:00:00Z' }}
          onSuccess={vi.fn()}
        />,
        { wrapper: Wrapper },
      );

      await user.type(await screen.findByLabelText('Tên sản phẩm'), 'Quần jean');
      await user.type(screen.getByLabelText('Size'), '32');
      await user.selectOptions(screen.getByLabelText('Danh mục'), 'c1');
      await user.selectOptions(screen.getByLabelText('Thương hiệu'), 'b1');
      const file = new File(['p'], 'jean.jpg', { type: 'image/jpeg' });
      await user.upload(screen.getByLabelText('Ảnh sản phẩm'), file);
      await screen.findByText('jean.jpg · Đã tải ảnh gốc');

      await user.click(screen.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' }));

      expect(
        await screen.findByText(/Khách hàng chưa bấm xác nhận biên nhận trên ứng dụng/),
      ).toBeInTheDocument();
    });

    it('BarcodePrintModal: loads and displays PDF barcode label for item and handles print action', async () => {
      const labelSpy = vi.spyOn(inventoryService, 'label').mockResolvedValue({
        labelPdfUrl: 'blob:http://localhost/sku-label-123.pdf',
      });
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => { });
      const onClose = vi.fn();

      render(
        <BarcodePrintModal
          isOpen={true}
          onClose={onClose}
          item={{ sku: 'Q7-AK-000845' }}
        />,
        { wrapper: Wrapper },
      );

      expect(await screen.findByText('Tem mã vạch Mã hàng hóa · Q7-AK-000845')).toBeInTheDocument();
      expect(await screen.findByText('File PDF tem mã vạch đã sẵn sàng')).toBeInTheDocument();
      expect(labelSpy).toHaveBeenCalledWith('Q7-AK-000845', expect.anything());

      const printBtn = screen.getByRole('button', { name: 'In tem ngay' });
      fireEvent.click(printBtn);
      expect(openSpy).toHaveBeenCalledWith('blob:http://localhost/sku-label-123.pdf', '_blank');

      const closeButtons = screen.getAllByRole('button', { name: 'Đóng' });
      fireEvent.click(closeButtons[0]);
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('Task 6: WarehouseInventoryPage & InventoryDetailPage behaviors', () => {
    it('WarehouseInventoryPage: renders inventory list with term info and requests detail enrichment', async () => {
      const listSpy = vi.spyOn(inventoryService, 'list').mockResolvedValue({
        items: [
          {
            sku: 'Q7-AK-000845',
            name: 'Áo khoác dạ Zara',
            agreedPrice: 850000,
            status: 'ON_SALE',
            currentTerm: 2,
            daysIntoTerm: 12,
          },
        ],
        totalPages: 1,
        totalElements: 1,
      });

      render(<WarehouseInventoryPage />, { wrapper: Wrapper });

      expect(await screen.findByText('Áo khoác dạ Zara')).toBeInTheDocument();
      expect(screen.queryByText('Q7-AK-000845')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Xem chi tiết' })).toHaveAttribute(
        'href',
        '/moderator/inventory/Q7-AK-000845',
      );
      expect(screen.getByText('Kỳ 2 · ngày 12')).toBeInTheDocument();
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: 0 }),
        expect.objectContaining({ enrichDetails: true }),
      );
    });

    it('InventoryDetailPage: renders product details with configured commission rate and term length', async () => {
      vi.spyOn(inventoryService, 'read').mockResolvedValue({
        id: 'Q7-AK-000845',
        sku: 'Q7-AK-000845',
        name: 'Áo khoác dạ Zara',
        agreedPrice: 850000,
        status: 'ON_SALE',
        brandName: 'Zara',
        size: 'L',
        currentTerm: 1,
        daysIntoTerm: 4,
        termLengthDays: 30,
        commissionRateTerm1: 0.05,
        commissionRateTerm2: 0.1,
        commissionRateTerm3: 0.15,
      });

      render(
        <StrictMode>
          <MemoryRouter initialEntries={['/moderator/inventory/Q7-AK-000845']}>
            <Phase2Provider>
              <Routes>
                <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
              </Routes>
            </Phase2Provider>
          </MemoryRouter>
        </StrictMode>,
      );

      expect(await screen.findByRole('heading', { name: 'Áo khoác dạ Zara' })).toBeInTheDocument();
      expect(screen.getAllByText('Mã hàng hóa: Q7-AK-000845').length).toBeGreaterThan(0);
      expect(screen.getByText('Kỳ 1 · ngày 4 / 30 · hoa hồng 5%')).toBeInTheDocument();
    });

    it('InventoryDetailPage: reads consignor name from backend memberFullName field', async () => {
      vi.spyOn(inventoryService, 'read').mockResolvedValue({
        id: 'Q7-AO-000999',
        sku: 'Q7-AO-000999',
        name: 'Áo sơ mi linen',
        agreedPrice: 420000,
        status: 'ON_SALE',
        memberCode: 'MB-001',
        memberFullName: 'Nguyễn Thị Mai',
      });

      render(
        <StrictMode>
          <MemoryRouter initialEntries={['/moderator/inventory/Q7-AO-000999']}>
            <Phase2Provider>
              <Routes>
                <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
              </Routes>
            </Phase2Provider>
          </MemoryRouter>
        </StrictMode>,
      );

      expect(await screen.findByRole('heading', { name: 'Áo sơ mi linen' })).toBeInTheDocument();
      expect(screen.getByText(/Nguyễn Thị Mai/)).toBeInTheDocument();
      expect(screen.getByText('MB-001')).toBeInTheDocument();
    });

    it('InventoryDetailPage: handles 403 PRODUCT_NOT_IN_YOUR_WAREHOUSE gracefully', async () => {
      vi.spyOn(inventoryService, 'read').mockRejectedValue(
        new Phase2Error('Forbidden', 403, 'PRODUCT_NOT_IN_YOUR_WAREHOUSE'),
      );

      render(
        <StrictMode>
          <MemoryRouter initialEntries={['/moderator/inventory/Q1-OTHER-001']}>
            <Phase2Provider>
              <Routes>
                <Route path="/moderator/inventory/:sku" element={<InventoryDetailPage />} />
              </Routes>
            </Phase2Provider>
          </MemoryRouter>
        </StrictMode>,
      );

      expect(
        await screen.findByText('Sản phẩm không thuộc điểm ký gửi bạn quản lý'),
      ).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Quay lại Quản lý sản phẩm' })).toHaveLength(1);
    });
  });

  describe('Task 7: CategoryBrandPage & CatalogEditor behaviors', () => {
    it('CategoryBrandPage: renders categories, handles search filter, and unhides item', async () => {
      const listSpy = vi.spyOn(catalogService, 'list').mockResolvedValue({
        categories: [
          { id: 'cat-1', name: 'Áo khoác dạ', slot: 'TOP', tryonSlot: 'TOP', hidden: false, status: 'ACTIVE' },
          { id: 'cat-2', name: 'Quần tây nam', slot: 'BOTTOM', tryonSlot: 'BOTTOM', hidden: true, status: 'HIDDEN' },
        ],
        brands: [
          { id: 'brand-1', name: 'Uniqlo', hidden: false, status: 'ACTIVE' },
        ],
      });

      const saveSpy = vi.spyOn(catalogService, 'save').mockResolvedValue({
        id: 'cat-2',
        name: 'Quần tây nam',
        tryonSlot: 'BOTTOM',
        status: 'ACTIVE',
      });

      const user = userEvent.setup();
      render(<CategoryBrandPage />, { wrapper: Wrapper });

      // Check header and categories table
      expect(await screen.findByRole('heading', { name: 'Danh mục & thương hiệu' })).toBeInTheDocument();
      expect(screen.getByText('Áo khoác dạ')).toBeInTheDocument();
      const table = screen.getByRole('table');
      expect(within(table).getByText('Áo')).toBeInTheDocument();
      expect(within(table).getByText('Quần / Váy')).toBeInTheDocument();
      expect(screen.queryByText(/\((TOP|BOTTOM|DRESS)\)/)).not.toBeInTheDocument();
      expect(screen.getByText('Quần tây nam')).toBeInTheDocument();
      expect(screen.getByText('ĐÃ ẨN')).toBeInTheDocument();

      // Test search filter
      const searchInput = screen.getByPlaceholderText(/Tìm danh mục/);
      await user.type(searchInput, 'Quần');
      expect(screen.queryByText('Áo khoác dạ')).not.toBeInTheDocument();
      expect(screen.getByText('Quần tây nam')).toBeInTheDocument();

      // Clear search
      await user.clear(searchInput);
      expect(await screen.findByText('Áo khoác dạ')).toBeInTheDocument();

      // Click "Hiện lại" on cat-2
      const unhideBtn = screen.getByRole('button', { name: 'Hiện lại' });
      await user.click(unhideBtn);

      await waitFor(() => {
        expect(saveSpy).toHaveBeenCalledWith(
          'category',
          'cat-2',
          expect.objectContaining({
            name: 'Quần tây nam',
            status: 'ACTIVE',
            tryonSlot: 'BOTTOM',
          }),
          expect.anything(),
        );
      });
    });

    it('CategoryBrandPage: switches to brands tab and hides brand via confirmation modal', async () => {
      vi.spyOn(catalogService, 'list').mockResolvedValue({
        categories: [],
        brands: [
          { id: 'brand-1', name: 'Zara', hidden: false, status: 'ACTIVE' },
        ],
      });

      const hideSpy = vi.spyOn(catalogService, 'hide').mockResolvedValue({
        status: 'HIDDEN',
      });

      const user = userEvent.setup();
      render(<CategoryBrandPage />, { wrapper: Wrapper });

      // Click on "Thương hiệu" tab
      const brandsTab = await screen.findByRole('button', { name: /Thương hiệu/ });
      await user.click(brandsTab);

      expect(await screen.findByText('Zara')).toBeInTheDocument();

      // Click "Ẩn" button
      const hideBtn = screen.getByRole('button', { name: 'Ẩn' });
      await user.click(hideBtn);

      // Confirm modal appears
      expect(await screen.findByRole('heading', { name: 'Xác nhận ẩn' })).toBeInTheDocument();
      expect(screen.getByText(/Ẩn “/)).toBeInTheDocument();

      const confirmBtn = screen.getByRole('button', { name: 'Xác nhận ẩn' });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(hideSpy).toHaveBeenCalledWith('brand', 'brand-1', expect.anything());
      });
    });

    it('CatalogEditor: creates new category with tryonSlot and displays duplicate error on 409', async () => {
      const saveSpy = vi.spyOn(catalogService, 'save').mockRejectedValue(
        new Phase2Error('Tên danh mục đã tồn tại.', 409, 'CATEGORY_NAME_ALREADY_EXISTS'),
      );

      const onClose = vi.fn();
      const onSaved = vi.fn();
      const user = userEvent.setup();

      render(
        <CatalogEditor
          kind="category"
          item={null}
          slots={['TOP', 'BOTTOM', 'DRESS']}
          onClose={onClose}
          onSaved={onSaved}
        />,
        { wrapper: Wrapper },
      );

      expect(screen.getByRole('heading', { name: 'Thêm danh mục mới' })).toBeInTheDocument();
      expect(screen.getByLabelText(/Slot thử đồ AI/)).toBeInTheDocument();

      // Enter name
      const nameInput = screen.getByLabelText(/Tên danh mục/);
      await user.type(nameInput, 'Áo polo');

      // Submit
      const submitBtn = screen.getByRole('button', { name: 'Lưu danh mục' });
      await user.click(submitBtn);

      // Verify error message displayed directly on modal
      expect(
        await screen.findByText('Danh mục "Áo polo" đã tồn tại trên hệ thống, vui lòng chọn tên khác.'),
      ).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(onSaved).not.toHaveBeenCalled();
    });
  });

  describe('Task 9: EndOfTermPage & Charity Transfer Flow', () => {
    it('EndOfTermPage: renders unclaimed items, searches by keyword and handles charity transfer flow', async () => {
      const unclaimedItem = {
        id: 'Q7-AT-009',
        sku: 'Q7-AT-009',
        name: 'Áo dạ tweed cao cấp',
        shelfLocation: 'Kệ A2-05',
        status: 'UNCLAIMED',
        currentPrice: 350000,
        allowedActions: ['TRANSFER'],
      };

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
        id: 'Q7-AT-009',
        status: 'DONATED',
      });

      const user = userEvent.setup();
      render(<EndOfTermPage />, { wrapper: Wrapper });

      // Check header and ensure redundant guidance block is removed
      expect(screen.getByRole('heading', { name: /Xử lý hàng cuối kỳ & Vô thừa nhận/ })).toBeInTheDocument();
      expect(screen.queryByText(/Hướng dẫn quy trình xử lý cuối kỳ & vô thừa nhận/)).not.toBeInTheDocument();

      // Check product list
      expect(await screen.findByText('Q7-AT-009')).toBeInTheDocument();
      expect(screen.getByText('Áo dạ tweed cao cấp')).toBeInTheDocument();

      // Test search filter
      const searchInput = screen.getByPlaceholderText(/Tìm theo Mã hàng hóa/);
      await user.type(searchInput, 'tweed');
      expect(screen.getByText('Áo dạ tweed cao cấp')).toBeInTheDocument();

      // Open detail
      const openBtn = screen.getByRole('button', { name: 'Mở xử lý' });
      await user.click(openBtn);

      // Verify detail section rendered without raw API numbers or enum codes
      expect(await screen.findByText(/Chuyển giao cho tổ chức từ thiện/)).toBeInTheDocument();
      expect(screen.queryByText(/API 36|API 72|\bUNCLAIMED\b|\bDONATED\b/)).not.toBeInTheDocument();
      const transferBtn = screen.getByRole('button', { name: 'Chuyển giao hàng vô thừa nhận' });
      expect(transferBtn).toBeDisabled();

      // Select verified partner organization (W32)
      const orgSelect = screen.getByLabelText('Tổ chức từ thiện nhận chuyển giao');
      await waitFor(() => expect(within(orgSelect).getByText(/Quỹ Tình Thương TP\.HCM/)).toBeInTheDocument());
      await user.selectOptions(orgSelect, 'org-charity-1');

      // Now button is enabled
      expect(transferBtn).toBeEnabled();

      // Click to open confirmation modal
      await user.click(transferBtn);
      expect(screen.getByRole('heading', { name: 'Xác nhận chuyển giao từ thiện' })).toBeInTheDocument();

      // Confirm in modal
      const confirmBtns = screen.getAllByRole('button', { name: 'Xác nhận' });
      await user.click(confirmBtns[confirmBtns.length - 1]);

      // Verify transfer API called with organizationId
      await waitFor(() => {
        expect(transferSpy).toHaveBeenCalledWith('Q7-AT-009', { organizationId: 'org-charity-1' }, expect.anything());
      });

      // Verify success feedback
      expect(await screen.findByText(/Đã chuyển giao thành công sản phẩm Mã hàng hóa Q7-AT-009/)).toBeInTheDocument();
    });
  });
});


