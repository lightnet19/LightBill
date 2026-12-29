import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

// Resending the whole record would undo a payment or isolation that happened
// while the form was open.
test('editing a customer sends only what was changed', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  let sent: Record<string, unknown> = {};
  await page.route('**/api/customers', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { success: true } });
  });
  await page.goto('/dashboard/pelanggan');
  await page.getByTitle('Edit').first().click();
  await page.getByPlaceholder('Contoh: Budi Santoso').fill('Nama Baru E2E');
  await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect.poll(() => Object.keys(sent).sort()).toEqual(['id', 'name']);
  expect(sent.name).toBe('Nama Baru E2E');
  await ctx.close();
});
