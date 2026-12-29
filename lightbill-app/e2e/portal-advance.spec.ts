import { test, expect } from '@playwright/test';
import { IDS, newContext } from './helpers';

// Some of the months may be paid already or fall in a temporary stop.
test('the portal shows the advance total the server will charge', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await page.route('**/api/client/dashboard', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    const bill = { id: 'e2e-bill', period: '2035-01', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: '2035-01-10T00:00:00Z', paidDate: null, isPayable: true, isSkipped: false, lockedReason: null };
    await route.fulfill({ response: res, json: { ...data, invoices: [bill] } });
  });
  await page.route('**/api/public/invoice/e2e-bill?advance=3', (route) => route.fulfill({ json: { combined: { count: 3, total: 234567 } } }));
  await page.goto('/client/login');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill(IDS.customer.identifier);
  await inputs.nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
  await page.locator('td .btn-primary.btn-sm').first().click();
  await page.getByLabel('Pembayaran di muka').selectOption('3');
  await expect(page.getByText('Rp 234.567')).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/portal.png` });
  await ctx.close();
});
