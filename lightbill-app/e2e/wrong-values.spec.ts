/** Pages that showed a value belonging to something else, or crashed on a missing one. */
import { test, expect, type Page } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

const NIK = '3509123456789001';

test('self-registration shows the username the server will create', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.goto(`/daftar/${IDS.tenantSlug}`);
  await page.locator('input[name="nickname"]').fill('Budi 2 Santoso');
  await page.locator('input[name="idNumber"]').fill(NIK);
  await expect(page.getByText('budisantoso12345678')).toBeVisible();
});

test('staff registration previews the username, and no password', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/registrasi');
  await page.locator('.tab-btn').nth(2).click();
  const field = (label: RegExp) => page.locator('.form-group').filter({ hasText: label }).locator('input').first();
  await field(/Nama Panggilan/i).fill('Budi 2');
  await field(/Digit ke 5/).fill(NIK);
  await expect(page.getByText(/^Username PPPoE:/)).toHaveText('Username PPPoE: budi12345678');
  // The password is random; it once was shown as equal to the username.
  await expect(page.getByText(/^Password PPPoE:/)).not.toContainText('budi');
});

test('the copied activation text is the one the customer got', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as unknown as { copied: string }).copied = t; } } });
  });
  page.on('dialog', (d) => d.accept());
  await staffLogin(page, 'admin', 'admin123');
  const reg = {
    id: 'e2e-reg', nameKtp: 'Budi Santoso', nickname: 'budi', phone: '081200000001', address: 'Jl. Uji', lat: null, lng: null, idType: 'KTP', idNumber: NIK,
    notes: null, odpId: null, odpPort: null, pppoeUser: 'budi12345678', pppoePass: 'rahasia', billingMode: 'FIXED_DATE', billingDayFixed: 1, paymentType: 'pascabayar',
    status: 'pending', rejectionReason: null, createdAt: '2030-01-01T00:00:00Z', reviewedAt: null,
    package: { id: 'p', name: 'Paket Keluarga', price: 150000, speed: '20 Mbps' }, router: { id: 'r', name: 'R1' }, submitter: { id: 's', name: 'Teknisi' }, reviewer: null, customer: null,
  };
  await page.route('**/api/field-registration?*', (r) => r.fulfill({ json: [reg] }));
  await page.route('**/api/field-registration/e2e-reg/approve', (r) => r.fulfill({
    json: { success: true, routerProvisioned: true, customer: { name: 'Budi Santoso' }, registration: reg, activationText: 'teks yang sama dengan WhatsApp', invoice: { totalAmount: 150000, dueDate: '2030-01-10T00:00:00Z' } },
  }));
  await page.goto('/dashboard/registrasi');
  await page.getByRole('button', { name: /Setujui/ }).first().click();
  await page.getByRole('button', { name: /Salin Teks/ }).click();
  const text = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(text).toBe('teks yang sama dengan WhatsApp');
});

test('searching the churn list works with a customer without a PPPoE username', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await staffLogin(page, 'admin', 'admin123');
  const row = (id: string, name: string, pppoeUser: string | null) => ({
    id, customerId: id, churnRiskScore: 20, riskFactors: '[]', updatedAt: '2030-01-01T00:00:00Z', lastCalculated: '2030-01-01T00:00:00Z', customer: { name, phone: '0812', pppoeUser, status: 'active' },
  });
  await page.route('**/api/analytics/churn', (r) => r.fulfill({ json: [row('a', 'Tanpa Akun', null), row('b', 'Punya Akun', 'punya-akun')] }));
  await page.goto('/dashboard/analytics');
  await expect(page.getByText('Tanpa Akun')).toBeVisible();
  await page.getByPlaceholder(/Cari/i).first().fill('punya');
  await expect(page.getByText('Punya Akun')).toBeVisible();
  await expect(page.getByText('Tanpa Akun')).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test('a paid hotspot order waits until its voucher exists', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  let asked = 0;
  await page.route('**/api/payment/hotspot/status*', (r) => {
    asked++;
    return r.fulfill({ json: asked < 2 ? { success: true, status: 'PAID' } : { success: true, status: 'PAID', username: 'LN-TEST1234', password: 'LN-TEST1234', price: 5000 } });
  });
  await page.goto(`/hotspot/buy?tenant=${IDS.tenantSlug}&token=HOT-e2e-0000000000000000`);
  await expect(page.getByText('LN-TEST1234')).toBeVisible();
});

test('a live check that could not reach the OLT says so', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  const said: string[] = [];
  page.on('dialog', (d) => { said.push(d.message()); return d.accept(); });
  await staffLogin(page, 'admin', 'admin123');
  const ont = { id: 'ont1', sn: 'ZTEG00000001', ponPort: '1/1/1', onuId: 1, onuType: 'F660', status: 'online', rxPower: -20, txPower: 2, lastPolled: '2030-01-01T00:00:00Z', customer: null };
  await page.route('**/api/olt/olt1', (r) => r.fulfill({ json: { id: 'olt1', name: 'OLT Uji', vendor: 'zte', protocol: 'telnet', port: 23, host: '10.0.0.1', isOnline: true, model: 'C320' } }));
  await page.route('**/api/olt/olt1/ont', (r) => r.fulfill({ json: [ont] }));
  await page.route('**/api/olt/olt1/ont/ont1', (r) => r.fulfill({ json: { ...ont, error: 'Gagal memperbarui status live: timeout' } }));
  await page.goto('/dashboard/olt/olt1');
  await page.getByRole('button', { name: /Live Check/ }).click();
  await expect.poll(() => said.join()).toContain('Gagal memperbarui status live');
});

test('the closing note of one job does not appear in the next', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  const job = (id: string) => ({ id, title: `Tugas ${id}`, description: '', type: 'install', status: 'in_progress', lat: null, lng: null, address: null, notes: null, createdAt: '2030-01-01T00:00:00Z', completedAt: null, staff: { id: 's', name: 'Teknisi', role: 'teknisi' } });
  await page.route('**/api/jobs', (r) => r.fulfill({ json: { success: true, jobs: [job('A'), job('B')] } }));
  await page.goto('/dashboard/staff');
  await page.locator('.tab-btn').nth(2).click();
  await page.getByRole('button', { name: /Tandai Selesai/ }).nth(0).click();
  await page.locator('.modal textarea').fill('ONT rumah A terpasang');
  await page.locator('.modal').getByRole('button', { name: 'Batal' }).click();
  await page.getByRole('button', { name: /Tandai Selesai/ }).nth(1).click();
  await expect(page.locator('.modal textarea')).toHaveValue('');
});

test('a reply being typed in the portal stays with its ticket', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  const ticket = (n: number) => ({ id: `t${n}`, subject: `Keluhan ${n}`, category: 'LAINNYA', status: 'open', priority: 'normal', createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z', messages: [] });
  await page.route('**/api/client/dashboard', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), tickets: [ticket(1), ticket(2)] } });
  });
  await page.goto('/client/login');
  await page.locator('form input').nth(0).fill(IDS.customer.identifier);
  await page.locator('form input').nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
  await page.getByRole('button', { name: /Tiket|Bantuan|Lapor/i }).first().click();
  const reply = page.getByPlaceholder('Ketik balasan Anda...');
  await page.getByRole('button', { name: 'Buka Chat' }).nth(0).click();
  await reply.fill('untuk keluhan satu');
  await page.getByRole('button', { name: 'Buka Chat' }).nth(1).click();
  await expect(reply).toHaveValue('');
  await page.getByRole('button', { name: 'Buka Chat' }).nth(0).click();
  await expect(reply).toHaveValue('untuk keluhan satu');
});

/** Answers the first request late, so that it arrives after the second. */
async function firstAnswerLate(page: Page, url: string, body: (n: number) => unknown) {
  let n = 0;
  await page.route(url, async (route) => {
    const mine = ++n;
    if (mine === 2) await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ json: body(mine) });
  });
}

test('the monthly report keeps the figures of the month on the screen', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'owner', 'owner123').catch(() => staffLogin(page, 'admin', 'admin123'));
  await firstAnswerLate(page, '**/api/finance/report/monthly*', (n) => ({ data: [], summary: { total_income_cash: n * 1000, total_income_transfer: 0, total_expense: 0, total_net: n * 1000 } }));
  await page.goto('/dashboard/finance/laporan');
  await expect(page.getByText(/Tunai: Rp\s1\.000/)).toBeVisible();
  await page.getByRole('button', { name: '‹' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: '‹' }).click();
  await expect(page.getByText(/Tunai: Rp\s3\.000/)).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(page.getByText(/Tunai: Rp\s3\.000/)).toBeVisible();
});
