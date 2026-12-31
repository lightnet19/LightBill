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
  await expect(page.getByText('20/5/2031')).toBeVisible();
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
