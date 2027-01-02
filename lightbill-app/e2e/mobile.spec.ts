import { test, expect, type Page } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

/**
 * Phones come first for cashiers and technicians: the page name is readable,
 * what is tapped is large enough for a thumb, and the bar below offers the
 * role's own shortcuts.
 */
const ROLES = [
  { user: 'kasir', bar: ['Beranda', 'Pelanggan', 'Bayar', 'Tagihan', 'Menu'], pages: ['/dashboard/loket', '/dashboard/setoran', '/dashboard/pelanggan', '/dashboard/billing', '/dashboard/finance/verifikasi'] },
  { user: 'teknisi', bar: ['Beranda', 'Tiket', 'Registrasi', 'Pelanggan', 'Menu'], pages: ['/dashboard/tickets', '/dashboard/registrasi', '/dashboard/pelanggan', '/dashboard/staff'] },
  { user: 'admin', bar: ['Beranda', 'Pelanggan', 'Bayar', 'Tagihan', 'Menu'], pages: ['/dashboard/routers', '/dashboard/olt', '/dashboard/network', '/dashboard/paket', '/dashboard/settings', '/dashboard/whatsapp', '/dashboard/inventory'] },
];

/** Buttons and fields of the page that are too small to hit reliably. */
const tooSmall = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.page-content :is(button, a.btn, select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden]))')]
  .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43; })
  .map((e) => `${e.tagName.toLowerCase()}.${(e.getAttribute('class') || '').slice(0, 40)} "${(e.textContent || e.getAttribute('placeholder') || '').trim().slice(0, 30)}" ${Math.round(e.getBoundingClientRect().height)}px`));

for (const { user, bar, pages } of ROLES) {
  test(`${user}: usable with a thumb`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'phone', 'phone only');
    test.setTimeout(30_000 + pages.length * 10_000);
    const page = await (await newContext(browser, info)).newPage();
    await staffLogin(page, user, `${user}123`);
    const nav = page.getByRole('navigation', { name: 'Menu cepat' });
    await expect(nav.getByRole('button')).toHaveText(bar.map((label) => new RegExp(`${label}$`)));

    for (const url of pages) {
      await page.goto(url);
      await page.waitForLoadState('networkidle').catch(() => {});
      expect.soft(await tooSmall(page), url).toEqual([]);
      // A list never has to be dragged sideways to be read.
      const dragged = await page.evaluate(() => [...document.querySelectorAll('.page-content table.stack-table')].filter((t) => [...t.querySelectorAll('td, button')].some((e) => e.getBoundingClientRect().right > window.innerWidth)).length);
      expect.soft(dragged, `list wider than the screen on ${url}`).toBe(0);
      const title = await page.locator('.main-header h2').evaluate((h) => ({ text: h.textContent, cut: h.scrollWidth > h.clientWidth }));
      expect.soft(title.cut, `title cut off: ${title.text}`).toBe(false);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll ${url}`).toBe(true);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${user}${url.replace(/\//g, '-')}.png` });
    }
  });
}

test('buttons in a scrolling row are not squeezed under their text', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto(`/dashboard/routers/${IDS.routerId}/sync`);
  await expect(page.getByRole('button', { name: /Tersinkron/ })).toBeVisible();
  const squeezed = await page.locator('.page-content button').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 2).map((b) => b.textContent));
  expect(squeezed).toEqual([]);
});

test('home menu, reaching a customer, and installing', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'kasir', 'kasir123');
  await page.goto('/dashboard');
  const menu = page.getByRole('navigation', { name: 'Semua menu' });
  await expect(menu.getByRole('link', { name: 'Loket Kasir' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Router Manager' })).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/home.png` });

  await page.goto('/dashboard/pelanggan');
  await expect(page.getByRole('link', { name: /Telepon/ }).first()).toHaveAttribute('href', /^tel:\+62/);
  await expect(page.getByRole('link', { name: /WhatsApp/ }).first()).toHaveAttribute('href', /wa\.me\/62/);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/contacts.png` });
  await page.getByRole('link', { name: /tagihan belum dibayar/ }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/loket\?q=/);
  await expect(page.getByRole('searchbox').or(page.locator('.page-content input').first())).not.toHaveValue('');

  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).status(), icon.src).toBe(200);
});

test('a customer moves through the portal from the bar below', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await page.goto('/client/login');
  await page.locator('form input').nth(0).fill(IDS.customer.identifier);
  await page.locator('form input').nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);

  const bar = page.getByRole('navigation', { name: 'Menu cepat' });
  await expect(bar.getByRole('button')).toHaveCount(5);
  for (const tab of ['Tagihan', 'Tiket', 'Koneksi', 'Akun']) {
    await bar.getByRole('button', { name: tab, exact: true }).click();
    await expect(bar.getByRole('button', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), tab).toBeLessThanOrEqual(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/portal-${tab}.png` });
  }
  // The middle button opens the payment of the oldest bill from any tab.
  await bar.getByRole('button', { name: 'Bayar', exact: true }).click();
  await expect(page.locator('.modal')).toBeVisible();
});

test('a partner gets the bar and readable lists', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'reseller', 'reseller123');
  await page.goto('/reseller');
  const bar = page.getByRole('navigation', { name: 'Menu cepat' });
  await bar.getByRole('button', { name: 'Voucher' }).click();
  await expect(page).toHaveURL(/\/reseller\/vouchers/);
  await bar.getByRole('button', { name: 'Top-Up' }).click();
  await expect(page).toHaveURL(/\/reseller\/deposit/);
});

test('staff tables become cards, and a money role is not shown routers', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  for (const url of ['/dashboard/paket', '/dashboard/finance', '/dashboard/logs']) {
    await page.goto(url);
    const table = page.locator('.page-content table[data-cards]').first();
    await expect(table, url).toBeVisible();
    expect(await table.evaluate((t) => t.scrollWidth - t.clientWidth), url).toBeLessThanOrEqual(1);
  }
  const cashier = await (await newContext(browser, info)).newPage();
  await staffLogin(cashier, 'kasir', 'kasir123');
  await cashier.goto('/dashboard');
  await expect(cashier.getByRole('navigation', { name: 'Semua menu' })).toBeVisible();
  await expect(cashier.getByText('Router Online')).toHaveCount(0);
});

test('a narrow phone keeps receipts, forms and the chat readable', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const page = await (await newContext(browser, info)).newPage();
  await page.setViewportSize({ width: 320, height: 740 });
  await staffLogin(page, 'ownere2e', 'owner-e2e-pass');

  // A receipt is a document: its table is not turned into cards (which hid the amounts).
  await page.goto('/dashboard/billing');
  await page.getByRole('button', { name: /Struk|Cetak|Kwitansi|🖨/ }).first().click();
  const receipt = page.locator('.modal .print-area');
  await expect(receipt.locator('thead')).toBeVisible();
  await expect(receipt.locator('table[data-cards]')).toHaveCount(0);

  // The two security settings stand one under the other, each with room for its text.
  await page.goto('/dashboard/settings');
  const otp = await page.locator('label[for="clientLoginOtp"]').boundingBox();
  const totp = await page.locator('label[for="requireAdminTotp"]').boundingBox();
  expect(totp!.y).toBeGreaterThan(otp!.y + otp!.height);
  expect(totp!.width).toBeGreaterThan(150);

  const customer = await (await newContext(browser, info)).newPage();
  await customer.setViewportSize({ width: 320, height: 740 });
  await customer.goto('/client/login');
  await customer.locator('form input').nth(0).fill(IDS.customer.identifier);
  await customer.locator('form input').nth(1).fill(IDS.customer.phone);
  await Promise.all([customer.waitForURL(/\/client\/dashboard/), customer.click('button[type="submit"]')]);
  const bar = customer.getByRole('navigation', { name: 'Menu cepat' });
  await bar.getByRole('button', { name: 'Tiket', exact: true }).click();
  await customer.getByRole('button', { name: 'Buat Laporan Baru' }).click();
  await expect(customer.locator('.portal-chat')).toBeHidden();
  await customer.getByRole('button', { name: 'Batal' }).click();
  await customer.getByTitle(/Live Chat/).click();
  const send = await customer.locator('.portal-chat-window button[type="submit"]').boundingBox();
  expect(send!.x + send!.width).toBeLessThanOrEqual(320);
});

test('a technician reads outages without being offered to record one; the pay badge fits', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const tech = await (await newContext(browser, info)).newPage();
  await staffLogin(tech, 'teknisi', 'teknisi123');
  await tech.goto('/dashboard/gangguan');
  await expect(tech.getByText('Gangguan aktif')).toBeVisible();
  await expect(tech.getByRole('button', { name: /^Catat/ })).toHaveCount(0);

  const customer = await (await newContext(browser, info)).newPage();
  await customer.setViewportSize({ width: 320, height: 740 });
  await customer.goto('/client/login');
  await customer.locator('form input').nth(0).fill('debtor-e2e');
  await customer.locator('form input').nth(1).fill('081288880042');
  await Promise.all([customer.waitForURL(/\/client\/dashboard/), customer.click('button[type="submit"]')]);
  await customer.getByRole('navigation', { name: 'Menu cepat' }).getByRole('button', { name: 'Bayar', exact: true }).click();
  const pay = customer.getByRole('button', { name: /Bayar Instan/ });
  const badge = await pay.getByText('OTOMATIS').boundingBox();
  const button = await pay.boundingBox();
  expect(badge!.x + badge!.width).toBeLessThanOrEqual(button!.x + button!.width);
});
