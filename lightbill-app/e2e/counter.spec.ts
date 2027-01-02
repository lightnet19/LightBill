import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test('a cashier takes a payment at the counter', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'kasir', 'kasir123');
  const bill = { id: 'b1', code: 'INV-LOKET001', period: '2026-11', total: 166500, dueDate: '2026-11-20T00:00:00Z', overdue: true };
  const customer = { id: 'c1', name: 'Pelanggan Loket', phone: '081234567890', pppoeUser: 'loket', status: 'isolir', bills: [bill], total: 166500 };
  const receipt = { customer: customer.name, bills: [{ id: 'b1', code: bill.code, period: bill.period, total: 166500, lines: [] }], total: 166500, method: 'tunai', paidAt: '2026-11-21T03:00:00Z', cashier: 'Kasir' };
  let posted: unknown;
  await page.route(/\/api\/loket/, (route) => {
    if (route.request().method() === 'POST') {
      posted = route.request().postDataJSON();
      return route.fulfill({ json: { success: true, receipt, change: 33500, received: 200000, alreadyPaid: 0, sent: 'whatsapp' } });
    }
    return route.fulfill({ json: { customers: [customer], more: false, today: { totals: { tunai: 300000 }, receipts: [] } } });
  });

  if (info.project.name === 'phone') await page.getByRole('navigation', { name: 'Menu cepat' }).getByRole('button', { name: /Bayar/ }).click();
  else await page.goto('/dashboard/loket');
  await expect(page.getByText('Rp 300.000')).toBeVisible();
  await page.getByRole('button', { name: /Pelanggan Loket/ }).click();
  await page.getByRole('button', { name: 'Rp 200.000' }).click();
  await expect(page.getByText('Rp 33.500')).toBeVisible();
  const shot = process.env.SHOT_DIR && `${process.env.SHOT_DIR}/loket-${info.project.name}`;
  if (shot) await page.screenshot({ path: `${shot}-bayar.png` });
  await page.getByRole('button', { name: 'Terima Tunai Rp 166.500' }).click();

  await expect(page.getByText('Pembayaran diterima', { exact: true })).toBeVisible();
  expect(posted).toMatchObject({ customerId: 'c1', invoiceIds: ['b1'], total: 166500, method: 'tunai', received: 200000 });
  if (shot) await page.screenshot({ path: `${shot}-struk.png`, fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-area').getByText(bill.code)).toBeVisible();
  await expect(page.locator('.sidebar, .main-header, .mobile-nav, .no-print').filter({ visible: true })).toHaveCount(0);
  await page.emulateMedia({ media: null });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the owner cancels a wrongly recorded payment from the bill list', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run is enough: it changes data');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'ownere2e', 'owner-e2e-pass');
  await page.goto('/dashboard/billing');
  const button = page.getByRole('button', { name: /Batalkan Pembayaran/ });
  await expect(button.first()).toBeVisible();
  const before = await button.count();
  await button.first().click();
  const dialog = page.getByRole('dialog', { name: 'Batalkan Pembayaran' });
  await expect(dialog.getByRole('button', { name: 'Batalkan Pembayaran' })).toBeDisabled();
  await dialog.getByLabel('Alasan pembatalan').fill('salah pelanggan (uji)');
  await dialog.getByRole('button', { name: 'Batalkan Pembayaran' }).click();
  await expect(button).toHaveCount(before - 1);
});
