import { test, expect, type Page } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

// What a person sees when something is refused, and what the pages promise.
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

async function portal(page: Page) {
  await page.goto('/client/login');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill(IDS.customer.identifier);
  await inputs.nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
}

test('a refused email leaves the portal open', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await portal(page);
  await page.getByText('Profil Pelanggan & Detail').click();
  await page.getByRole('button', { name: /^(Tambah|Ubah)$/ }).click();
  await page.locator('input[type="email"]').fill('nama@domain'); // passes the browser, not the server
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Format email tidak valid.')).toBeVisible();
  await expect(page.getByText('Informasi Lengkap Akun')).toBeVisible();
});

test('a chat message that was not sent is given back', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await portal(page);
  await page.route('**/api/client/chat', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 429, json: { error: 'Terlalu banyak pesan. Tunggu sebentar.' } }) : route.continue());
  await page.locator('button', { hasText: '💬' }).last().click();
  const box = page.locator('form input[type="text"]').last();
  await box.fill('internet saya mati');
  await box.press('Enter');
  await expect(page.getByText('Terlalu banyak pesan. Tunggu sebentar.')).toBeVisible();
  await expect(box).toHaveValue('internet saya mati');
});

test('a paid invoice does not claim that an isolated customer is online', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.route(`**/api/public/invoice/${IDS.unpaidInvoiceId}?*`, async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    await route.fulfill({ response: res, json: { ...data, invoice: { ...data.invoice, status: 'lunas' }, customer: { ...data.customer, status: 'isolir' } } });
  });
  await page.goto(`/invoice/${IDS.unpaidInvoiceId}`);
  await expect(page.getByText('Pembayaran Berhasil!')).toBeVisible();
  await expect(page.getByText('masih terisolir')).toBeVisible();
  await expect(page.getByText('telah diaktifkan')).toHaveCount(0);
});

test('the reason of a refused save is inside the dialog', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route('**/api/templates', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 400, json: { error: 'Judul sudah dipakai.' } }) : route.continue());
  await page.goto('/dashboard/templates');
  await page.getByRole('button', { name: /Tambah|Buat/ }).first().click();
  const dialog = page.locator('.modal-overlay');
  await dialog.locator('input[type="text"]').first().fill('Uji');
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog.getByText('Judul sudah dipakai.')).toBeVisible();
});

test('the invitation page makes no promises for the ISP', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.route('**/api/public/referral/*', (route) => route.fulfill({ json: { success: true, resellerName: 'Mitra', tenantName: 'Desa Net', tenantSlug: IDS.tenantSlug, brandColor: '#3b82f6', logo: null } }));
  await page.goto('/ref/mitra');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Desa Net');
  await expect(page.locator('main')).not.toContainText(/serat optik|fiber|unlimited|FUP|24\/7/i);
});

test('the ISP sets when the bot answers again after staff', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/whatsapp');
  const wait = page.getByLabel('Bot aktif lagi setelah staf tidak membalas');
  await expect(wait).toHaveValue('60');
  await wait.selectOption('120');
  await expect(wait).toBeEnabled();
  await page.reload();
  await expect(wait).toHaveValue('120');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
