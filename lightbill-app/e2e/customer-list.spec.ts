import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('a ticked customer hidden by the search is no longer selected', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/pelanggan');
  await page.locator('tbody input[type="checkbox"]').first().check();
  await expect(page.getByText('1 Pelanggan terpilih')).toBeVisible();
  await page.getByPlaceholder(/Cari nama, PPPoE/).fill('tidak-ada-pelanggan-ini');
  await expect(page.locator('tbody input[type="checkbox"]')).toHaveCount(0);
  await expect(page.getByText('Pelanggan terpilih')).toHaveCount(0);
});

test('a late answer to an earlier search does not replace the newest one', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/pelanggan');
  await expect(page.locator('tbody input[type="checkbox"]').first()).toBeVisible();
  const rows = await page.locator('tbody input[type="checkbox"]').count();
  let late = false;
  await page.route('**/api/customers?*search=zzz', async (route) => { // finds nobody, answers last
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
    late = true;
  });
  const box = page.getByPlaceholder(/Cari nama, PPPoE/);
  await box.fill('zzz');
  await page.waitForTimeout(200);
  await box.fill('');
  await expect.poll(() => late).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('tbody input[type="checkbox"]')).toHaveCount(rows);
});

test('a temporary stop the router did not take is reported', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route('**/api/customers', (route) => route.request().method() === 'POST'
    ? route.fulfill({ json: { success: true, customer: { status: 'isolir', suspendType: 'sementara' }, routerError: 'timeout' } }) : route.continue());
  const said: string[] = [];
  page.on('dialog', (d) => { said.push(d.message()); return d.accept(); });
  await page.goto('/dashboard/pelanggan');
  await page.locator('tbody tr', { hasText: 'active' }).first().locator('td').nth(1).click();
  await page.getByRole('button', { name: /Berhentikan Sementara/i }).click();
  await expect.poll(() => said.join('|')).toContain('Router belum berubah: timeout');
});
