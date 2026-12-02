import { test, expect } from '@playwright/test';

function createAdminToken() {
  const payload = Buffer.from(
    JSON.stringify({ sub: 'admin-1', exp: 4102444800, roles: ['ROLE_ADMIN'] }),
  ).toString('base64url');
  return `e30.${payload}.fixture`;
}

test.beforeEach(async ({ page }) => {
  const token = createAdminToken();
  await page.addInitScript(
    ({ token }) => {
      localStorage.setItem('rehome_token', token);
      localStorage.setItem(
        'rehome_user',
        JSON.stringify({
          id: 'admin-1',
          accountId: 'admin-1',
          role: 'admin',
          email: 'admin@example.test',
        }),
      );
      localStorage.removeItem('rehome_admin_estimated_ai_cost');
    },
    { token },
  );

  await page.route('**/api/account/me', (route) =>
    route.fulfill({
      json: {
        email: 'admin@example.test',
        authorities: ['ROLE_ADMIN'],
      },
    }),
  );
  await page.route('**/api/notifications', (route) => route.fulfill({ json: [] }));
  await page.route('**/ws/**', (route) => route.fulfill({ status: 404 }));
});

test('W-01: MembershipPlansPage shows 4 tiers, FREE has no price/active toggle, null is Không giới hạn, edit persists on reload', async ({
  page,
}) => {
  let plansState = [
    {
      id: 'plan-free',
      tier: 'FREE',
      name: 'Gói Miễn Phí',
      description: 'Gói mặc định',
      pricePerMonth: 0,
      pricePerYear: null,
      liveTryonPerDay: 2,
      liveTryonPerMonth: 20,
      liveTryonMaxSeconds: 15,
      aiTryonPerDay: 3,
      aiTryonPerMonth: 30,
      featuredListing: false,
      maxPendingConsignmentForms: 2,
      active: true,
      sortOrder: 1,
      activeSubscriberCount: 120,
    },
    {
      id: 'plan-silver',
      tier: 'SILVER',
      name: 'Gói Bạc',
      description: 'Gói cơ bản',
      pricePerMonth: 49000,
      pricePerYear: 490000,
      liveTryonPerDay: 10,
      liveTryonPerMonth: 100,
      liveTryonMaxSeconds: 30,
      aiTryonPerDay: 15,
      aiTryonPerMonth: 150,
      featuredListing: false,
      maxPendingConsignmentForms: 5,
      active: true,
      sortOrder: 2,
      activeSubscriberCount: 34,
    },
    {
      id: 'plan-gold',
      tier: 'GOLD',
      name: 'Gói Vàng',
      description: 'Gói nâng cao',
      pricePerMonth: 99000,
      pricePerYear: 990000,
      liveTryonPerDay: 25,
      liveTryonPerMonth: 300,
      liveTryonMaxSeconds: 60,
      aiTryonPerDay: 30,
      aiTryonPerMonth: 400,
      featuredListing: true,
      maxPendingConsignmentForms: 10,
      active: true,
      sortOrder: 3,
      activeSubscriberCount: 18,
    },
    {
      id: 'plan-diamond',
      tier: 'DIAMOND',
      name: 'Gói Kim Cương',
      description: 'Không giới hạn quyền lợi',
      pricePerMonth: 199000,
      pricePerYear: 1990000,
      liveTryonPerDay: null,
      liveTryonPerMonth: null,
      liveTryonMaxSeconds: 120,
      aiTryonPerDay: null,
      aiTryonPerMonth: null,
      featuredListing: true,
      maxPendingConsignmentForms: 20,
      active: true,
      sortOrder: 4,
      activeSubscriberCount: 7,
    },
  ];

  await page.route('**/api/admin/membership-plans', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { result: plansState } });
      return;
    }
    await route.fallback();
  });

  await page.route('**/api/admin/membership-plans/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const id = route.request().url().split('/').pop();
      const body = route.request().postDataJSON();
      plansState = plansState.map((p) => (p.id === id ? { ...p, ...body } : p));
      const updated = plansState.find((p) => p.id === id);
      await route.fulfill({ json: { result: updated } });
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/membership-plans');

  await expect(page.getByText('Thành viên thường')).toBeVisible();
  await expect(page.getByText('Thành viên Bạc')).toBeVisible();
  await expect(page.getByText('Thành viên Vàng')).toBeVisible();
  await expect(page.getByText('Thành viên Kim cương')).toBeVisible();

  // Null quota displays as "Không giới hạn" inside plan detail modal
  await page.getByRole('button', { name: 'Xem chi tiết gói DIAMOND' }).click();
  await expect(page.getByRole('dialog').getByText('Không giới hạn').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // FREE plan modal should not have price inputs or active toggle
  await page.getByRole('button', { name: 'Sửa gói FREE' }).click();
  await expect(page.locator('#plan-price-month')).toHaveCount(0);
  await expect(page.locator('#plan-price-year')).toHaveCount(0);
  await expect(page.getByRole('dialog').getByText('Đang bán')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();

  // Edit SILVER plan and verify persistence after reload
  await page.getByRole('button', { name: 'Sửa gói SILVER' }).click();
  await page.locator('#plan-name').fill('Gói Bạc Nâng Cấp');
  await page.locator('#plan-price-month').fill('59000');

  const updatePromise = page.waitForResponse(
    (res) =>
      res.url().includes('/api/admin/membership-plans/plan-silver') &&
      res.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await updatePromise;

  await expect(page.getByText(/59\.000/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/59\.000/)).toBeVisible();
  await page.getByRole('button', { name: 'Xem chi tiết gói SILVER' }).click();
  await expect(page.getByRole('dialog').getByText('Gói Bạc Nâng Cấp')).toBeVisible();
});

test('W-02 & W-03: Subscriptions filter syncs to URL, detail shows effectiveLimits, Grant/Cancel validation', async ({
  page,
}) => {
  const subscriptions = [
    {
      id: 'sub-1',
      memberId: 'mem-1',
      memberName: 'Nguyễn Văn An',
      memberEmail: 'an@example.test',
      memberCode: 'MB-101',
      tier: 'GOLD',
      tierName: 'Gói Vàng',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      pricePaid: 99000,
      startedAt: '2026-11-01T00:00:00Z',
      expiresAt: '2026-12-01T00:00:00Z',
      daysRemaining: 18,
      grantedByAdmin: false,
    },
  ];

  const subscriptionDetail = {
    ...subscriptions[0],
    effectiveLimits: {
      liveTryonDailyLimit: 25,
      aiTryonDailyLimit: null,
      maxPendingConsignmentForms: 10,
    },
    quotaUsage: {
      liveTryonUsedToday: 3,
      liveTryonUsedThisMonth: 12,
      aiTryonUsedToday: 1,
      aiTryonUsedThisMonth: 8,
    },
    payments: [],
    vouchers: [],
  };

  await page.route('**/api/admin/membership-subscriptions?*', (route) =>
    route.fulfill({
      json: {
        result: {
          content: subscriptions,
          totalElements: subscriptions.length,
          totalPages: 1,
        },
      },
    }),
  );

  await page.route('**/api/admin/membership-subscriptions/sub-1', (route) =>
    route.fulfill({ json: { result: subscriptionDetail } }),
  );

  await page.goto('/admin/membership-subscriptions');
  await expect(page.getByText('an@example.test')).toBeVisible();

  // Filter syncs to URL
  await page.getByLabel('Lọc theo hạng').selectOption('GOLD');
  await expect(page).toHaveURL(/tier=GOLD/);
  await page.getByLabel('Lọc theo trạng thái').selectOption('ACTIVE');
  await expect(page).toHaveURL(/status=ACTIVE/);

  // Test Grant validation on list page (no member selected)
  await page.getByRole('button', { name: 'Tặng / gia hạn gói' }).click();
  await page.getByRole('dialog').locator('button[type="submit"]').click();
  await expect(page.getByText('Vui lòng chọn thành viên.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();

  // Navigate to detail page
  await page.getByText('an@example.test').click();
  await expect(page).toHaveURL(/\/admin\/membership-subscriptions\/sub-1$/);

  // Verify member info & mobile quota usage section
  await expect(page.getByText('Nguyễn Văn An').first()).toBeVisible();
  await expect(page.getByText('Hạn mức đã dùng trên mobile')).toBeVisible();
  await expect(page.getByText('Thử đồ ảo hôm nay')).toBeVisible();
  await expect(page.getByText('Phối đồ hôm nay')).toBeVisible();

  // Test Grant validation with pre-filled member (invalid months & missing reason)
  await page.getByRole('button', { name: 'Gia hạn / tặng thêm' }).click();
  await page.getByLabel(/Số tháng/).fill('0');
  await page.getByRole('dialog').locator('button[type="submit"]').click();
  await expect(page.getByText('Số tháng phải là số nguyên từ 1 đến 24.')).toBeVisible();

  await page.getByLabel(/Số tháng/).fill('3');
  await page.getByRole('dialog').locator('button[type="submit"]').click();
  await expect(page.getByText('Vui lòng nhập lý do tặng / gia hạn.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();

  // Test Cancel validation (requires reason AND confirmation checkbox)
  await page.getByRole('button', { name: 'Hủy gói' }).click();
  const confirmCancelBtn = page.getByRole('button', { name: 'Xác nhận hủy gói' });
  await expect(confirmCancelBtn).toBeDisabled();

  await page.locator('#cancel-reason').fill('Thành viên yêu cầu hủy');
  await expect(confirmCancelBtn).toBeDisabled();

  await page.getByRole('dialog').getByRole('checkbox').check();
  await expect(confirmCancelBtn).toBeEnabled();
});

test('W-04: VoucherTemplatesPage locks PERCENT for ORDER_DISCOUNT, converts 10% <-> 0.1, deactivates without delete', async ({
  page,
}) => {
  let templatesState = [
    {
      id: 'vt-1',
      name: 'Giảm 10% đơn hàng',
      description: 'Áp dụng đơn từ 200k',
      type: 'ORDER_DISCOUNT',
      discountKind: 'PERCENT',
      discountValue: 0.1,
      maxDiscountAmount: 50000,
      minOrderAmount: 200000,
      validDays: 30,
      active: true,
      tierRules: [{ tier: 'GOLD', quantityPerMonth: 2 }],
    },
  ];

  let capturedPostPayload = null;

  await page.route('**/api/admin/voucher-templates', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({ json: { result: templatesState } });
      return;
    }
    if (method === 'POST') {
      capturedPostPayload = route.request().postDataJSON();
      const created = { id: 'vt-2', ...capturedPostPayload };
      templatesState = [...templatesState, created];
      await route.fulfill({ json: { result: created } });
      return;
    }
    await route.fallback();
  });

  await page.route('**/api/admin/voucher-templates/*/deactivate', async (route) => {
    if (route.request().method() === 'POST') {
      const parts = route.request().url().split('/');
      const id = parts[parts.length - 2];
      templatesState = templatesState.map((t) => (t.id === id ? { ...t, active: false } : t));
      await route.fulfill({ json: { result: templatesState.find((t) => t.id === id) } });
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/voucher-templates');
  await expect(page.getByText('Giảm 10% đơn hàng')).toBeVisible();

  // Discount display is shown inside "Xem chi tiết" modal
  await page.getByRole('button', { name: 'Xem chi tiết' }).first().click();
  await expect(page.getByRole('dialog').getByText('10% (tối đa 50.000đ)')).toBeVisible();
  await page.keyboard.press('Escape');

  // Verify edit loads 0.1 as 10 in input
  await page.getByRole('button', { name: 'Sửa' }).first().click();
  await expect(page.locator('#voucher-discount-kind')).toBeDisabled();
  await expect(page.locator('#voucher-discount-kind')).toHaveValue('PERCENT');
  await expect(page.locator('#voucher-discount-value')).toHaveValue('10');
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();

  // Create new ORDER_DISCOUNT template with 10% -> sends 0.1
  await page.getByRole('button', { name: 'Tạo mẫu voucher' }).click();
  await page.locator('#voucher-name').fill('Voucher Vàng 10%');
  await page.locator('#voucher-type').selectOption('ORDER_DISCOUNT');
  await expect(page.locator('#voucher-discount-kind')).toBeDisabled();
  await expect(page.locator('#voucher-discount-kind')).toHaveValue('PERCENT');

  await page.getByRole('button', { name: 'Sửa: Mức giảm (%)' }).click();
  await page.locator('#voucher-discount-value').fill('10');
  await page.getByRole('button', { name: 'Sửa: Giảm tối đa (đ)' }).click();
  await page.locator('#voucher-max-discount').fill('40000');
  await page.locator('#tier-check-SILVER').check();

  const postPromise = page.waitForResponse(
    (res) => res.url().endsWith('/api/admin/voucher-templates') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Lưu mẫu voucher' }).click();
  await postPromise;

  expect(capturedPostPayload.discountKind).toBe('PERCENT');
  expect(capturedPostPayload.discountValue).toBe(0.1);

  // Deactivate via status switch without delete button
  await expect(page.getByRole('button', { name: /Xóa/i })).toHaveCount(0);
  await page.getByRole('switch').first().click();
  await expect(
    page.getByText(/sẽ ngừng phát cho thành viên mới\. Mã đã phát trước đó vẫn dùng được tới hết hạn\./),
  ).toBeVisible();

  const deactivatePromise = page.waitForResponse(
    (res) => res.url().includes('/deactivate') && res.request().method() === 'POST',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Ngừng phát' }).click();
  await deactivatePromise;

  await expect(page.getByRole('switch').first()).toHaveAttribute('aria-checked', 'false');
});

test('W-05: AdminDashboard shows membership revenue summary and MembershipSubscriptionDetailPage renders payment history', async ({
  page,
}) => {
  // Fallback for auxiliary AdminDashboard APIs so unmocked endpoints do not proxy to live backend (401)
  await page.route('**/api/admin/**', (route) =>
    route.fulfill({ json: { result: {} } }),
  );

  await page.route('**/api/admin/dashboard*', (route) =>
    route.fulfill({
      json: {
        result: {
          totalRevenue: 15000000,
          commissionRevenue: 10000000,
          membershipRevenue: 5000000,
          totalUsers: 200,
        },
      },
    }),
  );

  await page.route('**/api/admin/membership-stats*', (route) =>
    route.fulfill({
      json: {
        result: {
          totalRevenue: 5000000,
          activeSubscribers: 42,
          revenueByTier: [{ tier: 'GOLD', revenue: 3000000, count: 30 }],
          revenueByMonth: [{ month: '2026-11', revenue: 5000000 }],
        },
      },
    }),
  );

  await page.route('**/api/admin/membership-plans*', (route) =>
    route.fulfill({
      json: {
        result: [
          { id: 'plan-silver', tier: 'SILVER', name: 'Gói Bạc', activeSubscriberCount: 12, active: true },
          { id: 'plan-gold', tier: 'GOLD', name: 'Gói Vàng', activeSubscriberCount: 30, active: true },
        ],
      },
    }),
  );

  await page.route('**/api/admin/revenue*', (route) =>
    route.fulfill({ json: { result: { totalRevenue: 15000000, points: [] } } }),
  );

  await page.route('**/api/admin/membership-subscriptions/sub-pay-1', (route) =>
    route.fulfill({
      json: {
        result: {
          id: 'sub-pay-1',
          memberId: 'mem-2',
          memberName: 'Trần Kim Cương',
          memberEmail: 'kc@example.test',
          memberCode: 'MB-202',
          tier: 'DIAMOND',
          tierName: 'Thành viên Kim cương',
          status: 'ACTIVE',
          billingCycle: 'MONTHLY',
          pricePaid: 199000,
          startedAt: '2026-11-10T10:00:00Z',
          expiresAt: '2026-12-10T10:00:00Z',
          daysRemaining: 20,
          payments: [
            {
              id: 'pay-2',
              transactionNo: 'MOMO-20261110-01',
              method: 'MOMO',
              amount: 199000,
              status: 'PAID',
              paidAt: '2026-11-10T10:00:00Z',
            },
          ],
          vouchers: [],
        },
      },
    }),
  );

  await page.goto('/admin');
  await expect(page.getByText('Doanh thu gói thành viên').first()).toBeVisible();
  await expect(page.getByText(/5\.000\.000/).first()).toBeVisible();

  await page.goto('/admin/membership-subscriptions/sub-pay-1');
  await expect(page.getByText('Lịch sử thanh toán')).toBeVisible();
  await expect(page.getByText('MOMO-20261110-01')).toBeVisible();
  await expect(page.getByText(/199\.000/).first()).toBeVisible();
});
