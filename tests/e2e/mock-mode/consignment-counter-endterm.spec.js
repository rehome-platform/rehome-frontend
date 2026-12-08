import { test, expect } from '@playwright/test';

// Browser evidence uses explicit fixtures, including simulated Member confirmation.
// It is never reported as a live backend/mobile integration run.
test.beforeEach(async ({ page }) => {
  const token = `e30.${Buffer.from(JSON.stringify({ sub: 'mod-a', exp: 4102444800, roles: ['ROLE_MODERATOR'] })).toString('base64url')}.fixture`;
  await page.addInitScript(
    ({ token }) => {
      localStorage.setItem('rehome_token', token);
      localStorage.setItem(
        'rehome_user',
        JSON.stringify({
          id: 'mod-a',
          accountId: 'mod-a',
          role: 'staff',
          email: 'moderator@example.test',
          warehouseId: 'warehouse-a',
          warehouseName: 'Kho A',
        }),
      );
    },
    { token },
  );
  await page.route('**/api/account/me', (route) =>
    route.fulfill({
      json: {
        email: 'moderator@example.test',
        authorities: ['ROLE_MODERATOR'],
        warehouseId: 'warehouse-a',
        warehouseName: 'Kho A',
      },
    }),
  );
  await page.route('**/members/me', (route) =>
    route.fulfill({ json: { accountId: 'mod-a', fullName: 'Moderator thử nghiệm' } }),
  );
  await page.route('**/api/notifications', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/organizations*', (route) =>
    route.fulfill({
      json: {
        result: [
          {
            id: 'org-charity-1',
            name: 'Quỹ Tình Thương',
            orgType: 'Tổ chức từ thiện',
            verificationStatus: 'VERIFIED',
            status: 'ACTIVE',
          },
        ],
      },
    }),
  );
  await page.route('**/ws/**', (route) => route.fulfill({ status: 404 }));
});

async function nav(page, name) {
  const link = page.getByRole('link', { name }).first();
  const menu = page.getByRole('button', { name: 'Mở menu' });
  if (await menu.isVisible()) await menu.click();
  await link.click();
}

async function identify(page) {
  await page.getByPlaceholder('VD: MB000001 hoặc 0901234567').fill('MB-001');
  await page.getByRole('button', { name: 'Tra cứu', exact: true }).click();
  await page.getByRole('button', { name: 'Chọn Member MB-001' }).click();
  const confirmBtn = page.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' });
  if (await confirmBtn.isVisible().catch(() => false)) {
    await confirmBtn.click();
  }
  await expect(page.getByText(/Đã xác nhận danh tính|Cần làm ngay/).first()).toBeVisible();
}

test('inspect → wait Member → stock-in → SKU → detail (fixtures)', async ({
  page,
  browser,
}, testInfo) => {
  testInfo.annotations.push({ type: 'browser-version', description: browser.version() });
  await page.goto('/moderator/counter');
  await identify(page);

  await nav(page, 'Hàng đợi công việc');
  await page.getByRole('tab', { name: /Ký gửi/ }).click();
  await page.getByRole('button', { name: /Kiểm định/ }).click();
  await page.getByRole('button', { name: 'Nhận & xử lý' }).first().click();

  await page.getByRole('button', { name: 'Bắt đầu kiểm định tại quầy' }).click();
  for (const checkbox of await page.getByRole('checkbox').all()) await checkbox.check();
  await page.getByLabel(/Ghi chú chi tiết tình trạng thực tế/).fill('Đường may nguyên vẹn');
  await page.getByLabel(/Giá chốt thỏa thuận \(VND\)/).fill('250000');
  await page.getByRole('button', { name: 'Đạt kiểm định — Tạo biên nhận ký gửi' }).click();

  await expect(page.getByText(/Đang chờ Member xác nhận/)).toBeVisible();
  await expect(page.getByLabel('Tên sản phẩm')).toHaveCount(0);

  await page.evaluate(async () => {
    const fixtures = await import('/src/features/moderator/fixtures/warehouseFixtures.js');
    fixtures.confirmFixtureReceipt('receipt-1');
  });
  await page.getByRole('button', { name: 'Tải lại biên nhận' }).click();

  await page.getByLabel('Tên sản phẩm').fill('Quần jeans thử nghiệm');
  await page.getByLabel('Size', { exact: true }).fill('M');
  await page.getByLabel('Danh mục', { exact: true }).selectOption('cat-2');
  await page.getByLabel('Thương hiệu', { exact: true }).selectOption('brand-1');
  await page
    .getByLabel('Ảnh sản phẩm', { exact: true })
    .setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  await page.getByRole('button', { name: 'Nhập điểm ký gửi · tạo Mã hàng hóa' }).click();

  // After stock-in, navigate via SPA sidebar (preserving in-memory fixtures) to inventory detail
  await expect(page).toHaveURL(/\/moderator\/(consignments\/print-queue|inventory)/);
  await nav(page, 'Quản lý sản phẩm');
  await page.getByRole('combobox').first().selectOption('ON_SALE');
  await expect(page.getByText('Quần jeans thử nghiệm').first()).toBeVisible();
  const productRow = page.getByRole('row').filter({ hasText: 'Quần jeans thử nghiệm' }).first();
  await productRow.getByRole('link', { name: /Xem chi tiết|Quần jeans thử nghiệm/ }).first().click();
  await expect(page.getByText('Quần jeans thử nghiệm').first()).toBeVisible();
  await page.getByRole('button', { name: 'Mở / In lại tem Mã hàng hóa' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mở PDF tem để xem và in' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: testInfo.outputPath('inventory.png'), fullPage: true });
});

test('shared phone selection, catalog modal and all end-of-term branches (fixtures)', async ({
  page,
}) => {
  await page.goto('/moderator/counter');
  await page.getByPlaceholder('VD: MB000001 hoặc 0901234567').fill('0900000001');
  await page.getByRole('button', { name: 'Tra cứu', exact: true }).click();
  await expect(page.getByRole('button', { name: /Chọn Member MB-/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Chọn Member MB-001' }).click();
  await page.getByRole('button', { name: 'Tôi đã đối chiếu đúng Member' }).click();

  await nav(page, 'Danh mục & thương hiệu');
  await page.getByRole('button', { name: 'Thêm danh mục' }).click();
  await page.getByLabel('Tên danh mục', { exact: true }).fill('Áo mới');
  await page.getByLabel('Slot thử đồ AI (Bắt buộc)', { exact: true }).selectOption('TOP');
  await page.getByRole('button', { name: 'Lưu danh mục', exact: true }).click();
  await expect(page.getByText('Áo mới', { exact: true })).toBeVisible();

  // Navigate to Hàng cuối kỳ via sidebar (U1)
  await nav(page, 'Hàng cuối kỳ');
  await expect(page.getByText('TEST-SKU-1').first()).toBeVisible();

  // Branch 1: TAKE_BACK handover
  const takeBackRow = page.locator('div').filter({ hasText: 'TEST-SKU-1' }).filter({ has: page.getByRole('button', { name: 'Mở xử lý' }) }).last();
  await takeBackRow.getByRole('button', { name: 'Mở xử lý' }).click();
  await page.getByRole('button', { name: 'Bàn giao nhận lại cuối kỳ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();

  // Branch 2: UNCLAIMED charity transfer to verified organization
  const unclaimedRow = page.locator('div').filter({ hasText: 'TEST-SKU-3' }).filter({ has: page.getByRole('button', { name: 'Mở xử lý' }) }).last();
  await unclaimedRow.getByRole('button', { name: 'Mở xử lý' }).click();
  const orgSelect = page.getByLabel('Tổ chức từ thiện nhận chuyển giao');
  await expect(orgSelect).toBeVisible();
  await orgSelect.selectOption('ORG-000102');
  await page.getByRole('button', { name: 'Chuyển giao hàng vô thừa nhận' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(page.getByText(/Đã chuyển giao thành công sản phẩm Mã hàng hóa/)).toBeVisible();
});
