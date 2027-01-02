import { test, expect, type Page } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

/** What a printed page must show, and that nothing around it is printed. */
async function printed(page: Page, name: string, texts: (string | RegExp)[], pages?: number) {
  await page.waitForTimeout(600); // a dialog still fading in prints blank
  await page.emulateMedia({ media: 'print' });
  for (const text of texts) await expect(page.locator('.print-area').getByText(text).first()).toBeVisible();
  await expect(page.locator('.sidebar, .main-header, .modal-footer, .no-print').filter({ visible: true })).toHaveCount(0);
  await page.emulateMedia({ media: null });
  const pdf = await page.pdf({ format: 'A4', path: process.env.SHOT_DIR && `${process.env.SHOT_DIR}/pr-${name}.pdf` });
  if (pages) expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(pages);
}

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop' && !info.title.startsWith('vouchers'), 'once');
});

const bill = {
  id: 'print-bill', period: '2026-11', amount: 100000, baseAmount: 50000, taxRate: 11, taxAmount: 5500, taxType: 'exclusive', adminFee: 2500, discountAmount: 10000,
  totalAmount: 48000, prorataFactor: 0.5, prorataNote: 'Prorata: 15 dari 30 hari', status: 'lunas', dueDate: '2026-11-20T00:00:00Z', paidDate: '2026-11-18T00:00:00Z', method: 'tunai',
  customer: { id: 'c', name: 'Pelanggan Cetak', phone: '0812', pppoeUser: 'cetak', status: 'active', package: { id: 'p', name: 'Paket Cetak', profileName: 'p' } },
};

test('receipts and bills', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route(/\/api\/invoices\?/, (route) => route.fulfill({ json: [
    bill,
    { ...bill, id: 'print-extra', period: '2026-10', amount: 250000, baseAmount: 250000, taxAmount: 0, adminFee: 0, discountAmount: 0, totalAmount: 250000, prorataFactor: 1, prorataNote: 'Tagihan tambahan', status: 'terbit', paidDate: null },
  ] }));
  await page.goto('/dashboard/billing');
  await page.locator('tr', { hasText: 'November 2026' }).getByRole('button', { name: /Kwitansi|Cetak|🖨/ }).first().click();
  await printed(page, 'kwitansi', ['Kwitansi Pembayaran', 'November 2026', 'Diskon:', '-Rp 10.000', 'Rp 50.000', 'Total Pembayaran:'], 1);
  await page.locator('.modal-close').click();
  await page.locator('tr', { hasText: 'Oktober 2026' }).getByRole('button', { name: /Kwitansi|Cetak|🖨/ }).first().click();
  await printed(page, 'tagihan', ['Tagihan (Belum Dibayar)', 'Total Tagihan:'], 1);
  await expect(page.locator('.print-area')).not.toContainText('Paket Cetak');
  await expect(page.locator('.print-area')).not.toContainText('1 Bulan');
});

test('the monthly cash report', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/finance/laporan');
  await page.getByRole('button', { name: /Bulan|Kalender|Matri/i }).first().click();
  await expect(page.getByRole('button', { name: /Cetak/ })).toBeVisible();
  await expect(page.locator('.calendar-cell').first()).toBeVisible();
  await printed(page, 'laporan', [/LAPORAN KAS BULANAN/, 'Total Pendapatan', '28'], 1);
});

test('the receipt on the public pay page', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.route(/\/api\/public\/[^/]+\/invoices/, (route) => route.fulfill({ json: {
    success: true, invoices: [{ ...bill, isPayable: false, isSkipped: false }],
    customer: { id: 'c', name: 'Pelanggan Cetak', status: 'active', packageName: 'Paket Cetak', packageSpeed: '10M' },
    tenant: { name: 'ISP Cetak', slug: IDS.tenantSlug, address: 'Jalan', phone: '08' },
  } }));
  await page.goto(`/bayar/${IDS.tenantSlug}/sukses?customerId=c&invoiceIds=print-bill`);
  await expect(page.getByText('KUITANSI LUNAS')).toBeVisible();
  await printed(page, 'kuitansi-publik', ['ISP Cetak', 'KUITANSI LUNAS', 'TOTAL BAYAR'], 1);
});

test('vouchers stay whole and carry the name of the ISP', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  const vouchers = Array.from({ length: 100 }, (_, i) => ({ id: `v${i}`, username: `V${1000 + i}`, password: `V${1000 + i}`, status: 'active' }));
  await page.route('**/api/hotspot', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    const batch = { id: 'b', name: 'CETAK', profileName: 'prof', price: 5000, qty: 100, comment: null, createdAt: '2026-12-01T00:00:00Z', router: { id: 'r', name: 'R' }, package: null, mitra: null, vouchers, _count: { vouchers: 100 } };
    await route.fulfill({ response: res, json: { ...(await res.json()), batches: [batch] } });
    await page.route('**/api/hotspot/b', (r) => r.fulfill({ json: { batch } }));
  });
  await page.goto('/dashboard/hotspot');
  await page.getByRole('button', { name: /Lihat & Cetak/ }).click();
  await expect(page.locator('#voucher-print-area')).toBeVisible();
  await printed(page, 'voucher', ['V1000', 'V1099'], 6);
  await expect(page.locator('#voucher-print-area')).not.toContainText('Light.Bill Hotspot');
  expect(await page.locator('#voucher-print-area > div').first().evaluate((e) => getComputedStyle(e).breakInside)).toBe('avoid');
  // Was half hidden under the print button.
  await page.getByRole('button', { name: /Thermal/ }).click();
  await printed(page, 'thermal', ['V1000', 'V1099']);
  await expect(page.locator('.print-area.thermal-mode')).toBeVisible();
});
