import { createHmac } from 'crypto';
import { test, expect } from '@playwright/test';
import { hotp, currentStep } from '../src/lib/totp';
import { BASE_URL, SERVER_ENV } from './env';
import { IDS, newContext, staffLogin } from './helpers';

// Flows that touch shared state run on one viewport only.
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'flow tests run once');
});

test('staff session lives only in an HttpOnly cookie and cross-site writes are refused', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  const state = await page.evaluate(() => ({ ls: localStorage.getItem('lnb_token'), cookie: document.cookie.includes('lnb_token') }));
  expect(state).toEqual({ ls: null, cookie: false });

  const sameOrigin = await page.evaluate(async () => (await fetch('/api/expenses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status);
  expect(sameOrigin).not.toBe(401);

  const token = (await ctx.cookies()).find((c) => c.name === 'lnb_token')!.value;
  const crossSite = await fetch(`${BASE_URL}/api/expenses`, {
    method: 'POST',
    headers: { cookie: `lnb_token=${token}`, origin: 'https://evil.example', 'content-type': 'application/json' },
    body: '{}',
  });
  expect(crossSite.status).toBe(401);

  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  await ctx.close();
});

test('pages are served with a nonce-based CSP', async ({ request }) => {
  const res = await request.get('/login');
  const csp = res.headers()['content-security-policy'];
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(res.headers()['x-frame-options']).toBe('DENY');
});

test('hotspot voucher purchase: checkout, simulator payment, voucher shown to the buyer', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await page.goto('/hotspot/buy');
  await page.fill('#phone', `8129${String(Date.now()).slice(-7)}`);
  const [invoiceTab] = await Promise.all([ctx.waitForEvent('page'), page.click('button[type="submit"]')]);
  await invoiceTab.waitForLoadState();
  await expect(page.getByText('Menunggu pembayaran')).toBeVisible();

  await invoiceTab.getByText('Simulator BNI Virtual Account').click();
  await invoiceTab.getByText('Lanjutkan Pembayaran').click();
  await invoiceTab.waitForURL(/ref=SIM-/);
  const ref = new URL(invoiceTab.url()).searchParams.get('ref')!;

  const body = JSON.stringify({ externalRef: ref, status: 'paid' });
  const signature = createHmac('sha256', SERVER_ENV.SIMULATOR_SECRET).update(body).digest('hex');
  const webhook = await fetch(`${BASE_URL}/api/payment/simulator/webhook`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-simulator-signature': signature }, body,
  });
  expect(webhook.status).toBe(200);

  await expect(page.getByText('Pembayaran berhasil')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[class*="code"]').first()).not.toBeEmpty();
  await ctx.close();
});

test('staff 2FA: enable with the authenticator, then sign in with a code', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin2fa', 'admin2fa-pass');
  await page.goto('/dashboard/security');
  await page.getByRole('button', { name: 'Aktifkan 2FA' }).click();
  const secret = (await page.locator('code').first().textContent())!.replace(/\s/g, '');
  await page.fill('#totp-code', hotp(secret, currentStep()));
  await page.getByRole('button', { name: 'Verifikasi & Aktifkan' }).click();
  await expect(page.locator('.keep-grid span')).toHaveCount(10);
  await ctx.close();

  const ctx2 = await newContext(browser, info);
  const p2 = await ctx2.newPage();
  await p2.goto('/login');
  await p2.fill('input[type="text"]', 'admin2fa');
  await p2.fill('input[type="password"]', 'admin2fa-pass');
  await p2.click('button[type="submit"]');
  await expect(p2.locator('#totp-code')).toBeVisible();
  // The enable step consumed the current time step; the next one is still valid.
  await p2.fill('#totp-code', hotp(secret, currentStep() + 1));
  await Promise.all([p2.waitForURL(/\/dashboard$/), p2.getByRole('button', { name: 'Verifikasi & Masuk' }).click()]);
  await ctx2.close();
});

test('paying two unpaid months at once: one code for both, then a receipt', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  const receipt = `/bayar/${IDS.tenantSlug}/sukses?customerId=${IDS.debtorId}&invoiceIds=${IDS.debts.slice(0, 2).join(',')}`;
  await page.goto(receipt);
  await expect(page.getByRole('heading', { name: 'Menunggu Pembayaran', exact: true })).toBeVisible();
  await expect(page.getByText('KUITANSI LUNAS')).toHaveCount(0);

  await page.goto(`/invoice/${IDS.debts[0]}?bills=2`);
  await expect(page.getByText('Bulan lain (1 bulan):')).toBeVisible();
  await page.goto(`/bayar/${IDS.tenantSlug}`);
  await page.locator('form input').first().fill('debtor-e2e');
  await page.locator('form input').nth(1).fill('0042');
  await page.locator('form button[type="submit"]').click();
  await page.getByText('Periode Februari 2025').click();
  await page.getByRole('button', { name: /Bayar/ }).click();
  await page.waitForURL(/bills=2/);
  await page.getByText('Simulator BNI Virtual Account').click();
  await page.getByText('Lanjutkan Pembayaran').click();
  await page.waitForURL(/ref=SIM-/);
  await expect(page.getByText('Rp 200.000').first()).toBeVisible();

  const body = JSON.stringify({ externalRef: new URL(page.url()).searchParams.get('ref'), status: 'paid' });
  const signature = createHmac('sha256', SERVER_ENV.SIMULATOR_SECRET).update(body).digest('hex');
  const webhook = await fetch(`${BASE_URL}/api/payment/simulator/webhook`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-simulator-signature': signature }, body,
  });
  expect(webhook.status).toBe(200);
  await page.goto(receipt);
  await expect(page.getByText('KUITANSI LUNAS')).toBeVisible();
  await ctx.close();
});

test('the owner can open payroll, and the dashboard polls at its interval', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'ownere2e', 'owner-e2e-pass');
  await page.goto('/dashboard/payroll');
  await expect(page.getByText('Batas SLA Tiket Gangguan').or(page.getByRole('button', { name: /Pengaturan/ })).first()).toBeVisible();
  let polls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/finance/verifikasi')) polls++; });
  await page.goto('/dashboard');
  await page.waitForTimeout(6000);
  expect(polls).toBeGreaterThan(0);
  expect(polls).toBeLessThanOrEqual(4);
  await ctx.close();
});
