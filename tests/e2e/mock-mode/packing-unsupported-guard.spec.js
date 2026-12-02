import { test, expect } from '@playwright/test';

test('PackingOrdersPage renders mock-mode packing workspace with picking checklist and keyboard-accessible queue link', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const encode = (value) => btoa(JSON.stringify(value));
    localStorage.setItem(
      'rehome_token',
      `${encode({ alg: 'none' })}.${encode({ sub: 'mod-a', roles: ['ROLE_MODERATOR'], exp: Math.floor(Date.now() / 1000) + 3600 })}.test`,
    );
    localStorage.setItem(
      'rehome_user',
      JSON.stringify({ id: 'mod-a', role: 'staff', warehouseId: 'warehouse-a' }),
    );
  });
  await page.route('**/api/account/me', (route) =>
    route.fulfill({
      json: {
        email: 'moderator@example.test',
        authorities: ['ROLE_MODERATOR'],
        warehouseId: 'warehouse-a',
      },
    }),
  );
  await page.route('**/members/me', (route) =>
    route.fulfill({ json: { accountId: 'mod-a', fullName: 'Moderator thử nghiệm' } }),
  );
  await page.route('**/api/notifications', (route) => route.fulfill({ json: [] }));
  await page.route('**/ws/**', (route) => route.fulfill({ status: 404 }));

  await page.goto('/moderator/packing?orderId=order-test');
  await expect(page.getByRole('heading', { name: 'Đóng gói đơn hàng', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Công việc' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Phiếu lấy hàng/ })).toBeVisible();
  await expect(page.getByText('Mô phỏng chụp ảnh kiện hàng')).toHaveCount(0);

  const queueLink = page.getByRole('link', { name: /Hàng đợi công việc/ }).first();
  await queueLink.focus();
  await expect(queueLink).toBeFocused();
});
