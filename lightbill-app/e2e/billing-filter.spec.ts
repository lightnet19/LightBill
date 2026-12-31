import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test('choosing a period keeps the other periods to choose from', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/billing');
  const select = page.locator('select', { hasText: 'Semua Periode' });
  await expect.poll(() => select.locator('option').count()).toBeGreaterThan(2);
  const before = await select.locator('option').allInnerTexts();
  const loaded = page.waitForResponse('**/api/invoices?period=*');
  await select.selectOption({ index: 1 });
  await loaded;
  await page.waitForTimeout(300);
  expect(await select.locator('option').allInnerTexts()).toEqual(before);
});

test('a late answer to an earlier search does not replace the newest one', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/billing');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  let late = false;
  await page.route('**/api/invoices?*search=zzz', async (route) => { // finds nothing, answers last
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
    late = true;
  });
  const box = page.getByPlaceholder('Cari pelanggan atau no. invoice...');
  await box.fill('zzz');
  await page.waitForTimeout(200);
  await box.fill('');
  await expect.poll(() => late).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('tbody tr').first()).toBeVisible();
});
