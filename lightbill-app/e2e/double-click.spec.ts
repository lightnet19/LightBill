import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

// Each batch is paid for by the mitra, so a second click must not send a second one.
test('one voucher batch for a double click', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  let posts = 0;
  await page.route('**/api/hotspot', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await new Promise((r) => setTimeout(r, 2000)); // a router that answers slowly
    await route.continue();
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/dashboard/hotspot');
  await page.getByRole('button', { name: /Generate|Buat Voucher|Generator/ }).first().click();
  await page.getByPlaceholder('misal: Batch 5K - Juni 2026').fill('Batch klik ganda');
  const button = page.locator('form button[type="submit"]').first();
  await button.click();
  await page.waitForTimeout(500);
  await button.click({ force: true });
  await page.waitForTimeout(3500);
  expect(posts).toBe(1);
  await ctx.close();
});

// A second manual bill is a second charge for the customer.
test('one manual bill for a double click', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  let posts = 0;
  await page.route('**/api/invoices', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/dashboard/billing');
  await page.getByRole('button', { name: '+ Tagihan Manual' }).click();
  const modal = page.locator('.modal-footer').last().locator('..');
  await modal.locator('select').first().selectOption({ index: 1 });
  const kind = modal.getByLabel('Jenis Tagihan');
  await expect(kind).toHaveValue('bulanan');
  await modal.locator('input[type="number"]').fill('12345');
  await expect(kind).toHaveValue('tambahan'); // not the package price
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/bill.png` });
  const button = modal.locator('.modal-footer .btn-primary');
  await button.click();
  await page.waitForTimeout(500);
  await button.click({ force: true });
  await page.waitForTimeout(3500);
  expect(posts).toBe(1);
  await ctx.close();
});

test('one package for a double click', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  let posts = 0;
  await page.route('**/api/packages', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/dashboard/paket');
  await page.getByRole('button', { name: /Tambah Paket/ }).first().click();
  const modal = page.locator('.modal-footer').last().locator('..');
  await modal.locator('input[type="text"], input:not([type])').first().fill('Paket klik ganda');
  await modal.locator('input[type="number"]').first().fill('150000');
  const button = modal.locator('.modal-footer .btn-primary');
  await button.click();
  await page.waitForTimeout(500);
  await button.click({ force: true });
  await page.waitForTimeout(3500);
  expect(posts).toBe(1);
  await ctx.close();
});
