import { test, expect } from '@playwright/test';
import { IDS, newContext } from './helpers';

// The portal once showed a sample bank account to every customer.
test('manual transfer shows the account of the ISP, or tells the customer to ask', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  let account: string | null = 'Bank Desa 123\nAtas nama Desa Net';
  await page.route('**/api/client/dashboard', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.customer.tenant.manualTransferInfo = account;
    const bill = { id: 'e2e-bill', period: '2035-01', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: '2035-01-10T00:00:00Z', paidDate: null, isPayable: true, isSkipped: false, lockedReason: null };
    await route.fulfill({ response: res, json: { ...data, invoices: [bill] } });
  });
  const openTransfer = async () => {
    await page.locator('td .btn-primary.btn-sm').first().click();
    await page.getByText('Konfirmasi Transfer Manual').click();
  };

  await page.goto('/client/login');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill(IDS.customer.identifier);
  await inputs.nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
  await openTransfer();
  await expect(page.getByText('Bank Desa 123')).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/transfer-on.png` });

  account = null;
  await page.reload();
  await openTransfer();
  await expect(page.getByText('Tanyakan nomor rekening tujuan')).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/transfer-off.png` });
  await ctx.close();
});
