import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test('the billing automation settings are on by default and are saved', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  let sent: Record<string, unknown> = {};
  await page.route('**/api/tenant', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { success: true } });
  });
  await page.goto('/dashboard/settings');
  const usage = page.getByLabel('Tagih Hari Terpakai Saat Pelanggan Berhenti');
  await expect(usage).toBeChecked();
  await expect(page.getByLabel('Nyalakan Internet Saat Penangguhan Diberikan')).toBeChecked();
  await usage.uncheck();
  const basis = page.getByLabel('Dasar Komisi Mitra untuk Pelanggan Baru');
  await basis.selectOption({ label: 'Tagihan bulan penuh pertama' });
  await expect(page.getByText('Komisi menunggu sampai pelanggan melunasi tagihan untuk satu bulan penuh.')).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/set-${info.project.name}.png` });
  await page.getByRole('button', { name: /Simpan/ }).first().click();
  await expect.poll(() => [sent.billUsageOnStop, sent.graceReconnects, sent.commissionBasis]).toEqual([false, true, 'full_month']);
  await ctx.close();
});
