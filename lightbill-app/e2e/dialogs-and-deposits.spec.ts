import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('a deposit reported by a partner reaches the staff', async ({ browser }, info) => {
  const partner = await (await newContext(browser, info)).newPage();
  partner.on('dialog', (d) => d.accept());
  await staffLogin(partner, 'reseller', 'reseller123');
  await partner.goto('/reseller/deposit');
  await partner.getByPlaceholder('Contoh: 100000').fill('123000');
  await partner.getByPlaceholder('Contoh: BCA / Mandiri / Cash').fill('BCA');
  await partner.getByPlaceholder('Contoh: Siti Aminah').fill('Uji Deposit');
  const sent = partner.waitForResponse((r) => r.url().includes('/api/reseller/deposit') && r.request().method() === 'POST');
  await partner.getByRole('button', { name: 'Kirim Konfirmasi' }).click();
  expect((await sent).status()).toBe(200);

  const staff = await (await newContext(browser, info)).newPage();
  staff.on('dialog', (d) => d.accept());
  await staffLogin(staff, 'admin', 'admin123');
  await staff.goto('/dashboard/hotspot');
  await staff.getByRole('button', { name: /Manajemen Mitra.*1 deposit/ }).click();
  await expect(staff.getByText('Konfirmasi Deposit Menunggu (1)')).toBeVisible();
  await staff.getByRole('button', { name: 'Tolak' }).click(); // leaves the balance as it was
  await expect(staff.getByText('Konfirmasi Deposit Menunggu')).toHaveCount(0);
});

test('a cancelled installation leaves nothing for the next device', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  const device = (id: string) => ({ id, category: 'ONT', brand: 'ZTE', model: 'F609', sn: `SN-${id}`, macAddress: null, status: 'AVAILABLE', createdAt: '2026-01-01T00:00:00Z' });
  await page.route('**/api/inventory/devices*', (route) => route.fulfill({ json: [device('satu'), device('dua')] }));
  await page.goto('/dashboard/inventory');
  const install = page.getByRole('button', { name: /Pasang/ });
  await install.nth(0).click();
  const customer = page.locator('.modal select').first();
  await customer.selectOption({ index: 1 });
  await expect(customer).not.toHaveValue('');
  await page.locator('.modal').getByRole('button', { name: 'Batal' }).click();
  await install.nth(1).click();
  await expect(customer).toHaveValue('');
});
