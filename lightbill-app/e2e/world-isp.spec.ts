import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test('an ISP in another country picks it, and prices are typed in its currency', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await staffLogin(page, 'admin', 'admin123');
  // The test ISP has bills, which lock its currency: answer as a new ISP would.
  let saved: Record<string, unknown> = {};
  await page.route('**/api/tenant', async (route) => {
    if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { success: true } }); }
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), currencyLocked: false, paymentGateway: 'midtrans' } });
  });
  await page.goto('/dashboard/settings');
  await expect(page.getByLabel('Negara')).toHaveValue('ID');
  await expect(page.getByLabel('Mata Uang')).toHaveValue('IDR');
  await page.getByLabel('Negara').selectOption('US');
  await expect(page.getByLabel('Mata Uang')).toHaveValue('USD');
  await expect(page.getByLabel('Zona Waktu ISP')).toHaveValue('America/New_York');
  await page.getByRole('button', { name: /simpan/i }).first().click();
  await expect(page.getByText(/berhasil diperbarui/)).toBeVisible();
  expect(saved).toMatchObject({ country: 'US', currency: 'USD', timezone: 'America/New_York', paymentGateway: 'none' });

  let price: unknown;
  await page.route('**/api/packages', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    price = route.request().postDataJSON().price;
    return route.fulfill({ status: 400, json: { error: 'berhenti di sini' } });
  });
  await page.getByText('Paket Layanan', { exact: true }).first().click();
  await page.getByRole('button', { name: '+ Tambah Paket' }).click();
  const field = page.locator('.form-group', { hasText: 'Harga Bulanan / Tarif (US$)' }).locator('input');
  await field.fill('');
  await field.pressSequentially('29.99');
  await expect(field).toHaveValue('29.99');
  await page.getByPlaceholder('Contoh: Paket Family 20M').fill('Uji USD');
  await page.getByPlaceholder('Contoh: 20 Mbps atau 10M/10M').fill('10M/10M');
  await page.getByPlaceholder('Sesuaikan dengan profile di Winbox').fill('uji');
  await page.locator('.modal-footer .btn-primary').click();
  await expect.poll(() => price).toBe(2999);
  expect(errors).toEqual([]);
  await ctx.close();
});
