import { test, expect, type Page } from '@playwright/test';
import { IDS, auditPage, newContext } from './helpers';

const bill = `/invoice/${IDS.unpaidInvoiceId}`;

/** Changes what the invoice API answers. */
async function withInvoice(page: Page, change: (data: { invoice: Record<string, unknown>; tenant: Record<string, unknown> }) => void) {
  await page.route(`**/api/public/invoice/${IDS.unpaidInvoiceId}*`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    const data = await res.json();
    data.transaction = null;
    change(data);
    await route.fulfill({ response: res, json: data });
  });
}

test('a customer switches to English and it stays, on every customer page', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await page.goto('/client/login');
  await expect(page.getByRole('heading', { name: 'Portal Pelanggan' }).or(page.getByText('Portal Pelanggan')).first()).toBeVisible();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByText('Customer Portal').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.fill('#identifier, input[type="text"]', IDS.customer.identifier);
  await page.locator('input').nth(1).fill(IDS.customer.phone);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/client/dashboard');
  // A phone opens on the bills; the plan is under Connection.
  if (info.project.name === 'phone') await page.getByRole('navigation', { name: 'Quick menu' }).getByRole('button', { name: 'Connection', exact: true }).click();
  await expect(page.getByText('Current plan')).toBeVisible();
  const pages = ['/client/dashboard', bill, '/isolir', `/bayar/${IDS.tenantSlug}`, `/daftar/${IDS.tenantSlug}`, `/hotspot/buy?tenant=${IDS.tenantSlug}`, '/ref/mitra-e2e'];
  for (const url of pages) {
    expect((await auditPage(page, url)).issues, url).toEqual([]);
    const text = await page.locator('body').innerText();
    expect(text.match(/\b(Anda|tagihan|Tagihan|pembayaran|Pembayaran|Nomor|Pilih|Kirim|Silakan|dengan|untuk|yang|Memuat)\b/g), url).toBeNull();
  }
  await page.goto('/client/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('the pages follow the language of the ISP until the visitor chooses', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await withInvoice(page, (d) => { d.tenant.language = 'en'; });
  await page.goto(bill);
  await expect(page.getByText('Bill details')).toBeVisible();
  await page.getByRole('button', { name: 'Bahasa Indonesia' }).click();
  await expect(page.getByText('Detail Tagihan')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Detail Tagihan')).toBeVisible();
});

for (const gateway of ['midtrans', 'xendit']) {
  test(`a bill can be paid through ${gateway}`, async ({ browser }, info) => {
    const page = await (await newContext(browser, info)).newPage();
    await withInvoice(page, (d) => { d.tenant.paymentGateway = gateway; });
    await page.route(`**/api/public/invoice/${IDS.unpaidInvoiceId}`, (route) => (route.request().method() === 'POST'
      ? route.fulfill({ json: { success: true, gateway, paymentUrl: '/isolir?paid=1' } }) : route.fallback()));
    await page.goto(bill);
    await page.getByRole('button', { name: 'Lanjutkan Pembayaran' }).click();
    await expect(page).toHaveURL(/isolir\?paid=1/);
  });
}

test('without a gateway the bill says how to pay', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await withInvoice(page, (d) => { d.tenant.paymentGateway = 'none'; d.tenant.manualTransferInfo = 'BCA 123456 a.n. ISP'; });
  await page.goto(bill);
  await expect(page.getByText('BCA 123456 a.n. ISP')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanjutkan Pembayaran' })).toHaveCount(0);
});

test('a cancelled or unknown bill does not ask for money', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await withInvoice(page, (d) => { d.invoice.isPayable = false; d.invoice.status = 'dibatalkan'; });
  await page.goto(bill);
  await expect(page.getByText('tidak perlu dibayar')).toBeVisible();
  await expect(page.getByText('Belum Bayar')).toHaveCount(0);
  await page.goto('/invoice/tidak-ada');
  await expect(page.getByText('Invoice tidak ditemukan.')).toBeVisible();
  await expect(page.getByText('Rp 0')).toHaveCount(0);
});

test("a referral code saved for one ISP is not filled in for another", async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.goto('/ref/mitra-e2e');
  await expect(page.getByText('Daftar Sekarang')).toBeVisible();
  await page.evaluate(() => { localStorage.setItem('lnb_referral_code', 'KODE-A'); localStorage.setItem('lnb_referral_tenant_slug', 'isp-lain'); });
  await page.goto(`/daftar/${IDS.tenantSlug}`);
  const code = page.getByPlaceholder('Contoh: REF-XXXX-YYYY');
  await expect(code).toHaveValue('');
  await page.evaluate((slug) => localStorage.setItem('lnb_referral_tenant_slug', slug), IDS.tenantSlug);
  await page.reload();
  await expect(code).toHaveValue('KODE-A');
});
