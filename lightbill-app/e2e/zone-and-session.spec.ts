import { test, expect } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'once'); });

test('a bill keeps its due date on a phone set to WITA', async ({ browser }) => {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Makassar', extraHTTPHeaders: { 'x-e2e-client': '10.251.0.1' } });
  const page = await ctx.newPage();
  await page.route(`**/api/public/invoice/${IDS.unpaidInvoiceId}*`, async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.invoice.dueDate = '2031-05-20T16:59:59.999Z'; // the end of 20 May in Jakarta
    await route.fulfill({ response: res, json: data });
  });
  await page.goto(`/invoice/${IDS.unpaidInvoiceId}`);
  await expect(page.getByText('20 Mei 2031')).toBeVisible();
});

test('a partner whose session has ended is sent to the login page', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const first = await ctx.newPage();
  await staffLogin(first, 'reseller', 'reseller123');
  await first.waitForLoadState('networkidle'); // the first page's own requests
  const session = await ctx.storageState();
  for (const path of ['/reseller', '/reseller/vouchers', '/reseller/deposit', '/reseller/referral']) {
    const signedIn = await browser.newContext({ storageState: session });
    const page = await signedIn.newPage();
    await page.route('**/api/reseller/**', async (route) => {
      await signedIn.clearCookies();
      await route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
    });
    await page.goto(path, { waitUntil: 'commit' }); // it moves on before it has loaded
    await expect(page).toHaveURL(/\/login/);
    await signedIn.close();
  }
});

test('an ISP elsewhere in the world picks its timezone and every page follows', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  const zone = page.locator('html');
  await page.goto('/dashboard/settings');
  await expect(page.getByLabel('Zona Waktu ISP')).toHaveValue('Asia/Jakarta');
  expect(await page.getByLabel('Zona Waktu ISP').locator('option').count()).toBeGreaterThan(400);
  const choose = async (tz: string) => {
    await page.goto('/dashboard/settings');
    await expect(page.getByLabel('Zona Waktu ISP')).not.toHaveValue('');
    await page.getByLabel('Zona Waktu ISP').selectOption(tz);
    await page.getByRole('button', { name: /simpan/i }).first().click();
    await expect(zone).toHaveAttribute('data-tz', tz);
  };
  const due = async () => (await (await ctx.request.get(`/api/public/invoice/${IDS.unpaidInvoiceId}`)).json()).invoice.dueDate as string;
  const before = await due();
  try {
    await choose('America/New_York');
    await page.goto('/dashboard/billing'); // rendered by the server for this ISP
    await expect(zone).toHaveAttribute('data-tz', 'America/New_York');
    const visitor = await (await browser.newContext()).newPage(); // not signed in
    await visitor.goto(`/invoice/${IDS.unpaidInvoiceId}`);
    await expect(visitor.locator('html')).toHaveAttribute('data-tz', 'America/New_York');
  } finally {
    await choose('Asia/Jakarta');
  }
  expect(await due()).toBe(before);
});
