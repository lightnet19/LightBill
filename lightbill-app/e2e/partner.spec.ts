import { test, expect } from '@playwright/test';
import { auditPage, newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('a partner switches the portal to English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'reseller', 'reseller123');
  await page.getByRole('button', { name: 'English' }).click();
  for (const url of ['/reseller', '/reseller/vouchers', '/reseller/deposit', '/reseller/referral']) {
    expect((await auditPage(page, url)).issues, url).toEqual([]);
    const text = await page.locator('body').innerText();
    expect(text.match(/\b(Anda|Saldo|Voucher Aktif|Belum|Riwayat|Komisi|Kirim|Kembali|dengan|untuk|yang|Memuat)\b/g), url).toBeNull();
  }
  await page.getByRole('button', { name: 'Bahasa Indonesia' }).click();
  await expect(page.getByText('Link Referral & Promosi Anda')).toBeVisible();
});

test('the router and plan chosen for a voucher batch survive a purchase', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.route('**/api/reseller/dashboard', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.mitra.balance = 1_000_000;
    await route.fulfill({ response: res, json: data });
  });
  await page.route('**/api/reseller/purchase-voucher', (route) => route.fulfill({
    json: route.request().method() === 'POST' ? { success: true, message: 'ok' } : {
      success: true, batches: [],
      routers: [{ id: 'r1', name: 'Router Satu' }, { id: 'r2', name: 'Router Dua' }],
      hotspotPackages: [{ id: 'p1', name: 'Satu Jam', price: 2000, speed: '1M/1M' }, { id: 'p2', name: 'Satu Hari', price: 5000, speed: '2M/2M' }],
    },
  }));
  await staffLogin(page, 'reseller', 'reseller123');
  await page.goto('/reseller/vouchers');
  const open = page.getByRole('button', { name: 'Beli Batch Voucher Baru' });
  await open.click();
  const modal = page.locator('.modal');
  await modal.locator('select').nth(0).selectOption('r2');
  await modal.locator('select').nth(1).selectOption('p2');
  await modal.getByPlaceholder('Contoh: Batch-KiosSiti-1').fill('Uji');
  const reload = page.waitForResponse((r) => r.url().endsWith('/api/reseller/purchase-voucher') && r.request().method() === 'GET');
  await modal.getByRole('button', { name: 'Beli & Potong Saldo' }).click();
  await reload;
  await open.click();
  await expect(modal.locator('select').nth(0)).toHaveValue('r2');
  await expect(modal.locator('select').nth(1)).toHaveValue('p2');
});

test('a partner of an English-speaking ISP gets English right after signing in', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'partner-abroad', 'partner-abroad-pass');
  await expect(page.getByText('Reseller menu')).toBeAttached();
  await expect(page.getByText('Your balance', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
