import { test, expect, type Page } from '@playwright/test';
import { BASE_URL } from './env';
import { auditPage, IDS, newContext, staffLogin } from './helpers';

/** Checks that go over every dashboard page, so that a new page or button cannot be forgotten. */
const PAGES = [
  '/dashboard', '/dashboard/analytics', '/dashboard/billing', '/dashboard/finance', '/dashboard/finance/laporan', '/dashboard/finance/verifikasi',
  '/dashboard/gangguan', '/dashboard/hotspot', '/dashboard/inventory', '/dashboard/livechat', '/dashboard/logs', '/dashboard/logs/router',
  '/dashboard/monitor', '/dashboard/monitor/radius-sessions', '/dashboard/monitor/traffic', '/dashboard/network', '/dashboard/olt', '/dashboard/paket',
  '/dashboard/payroll', '/dashboard/pelanggan', '/dashboard/registrasi', '/dashboard/routers', '/dashboard/security', '/dashboard/settings',
  '/dashboard/settings/backup', '/dashboard/settings/changelog', '/dashboard/settings/setup-guide', '/dashboard/staff', '/dashboard/templates',
  '/dashboard/tickets', '/dashboard/whatsapp',
];
const PARTS = 3;

// A list that failed to load looks like an empty one unless the page says so.
test('every page says so when its data cannot be loaded', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  test.setTimeout(150_000);
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route((u) => u.pathname.startsWith('/api/'), (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, json: { error: 'uji' } }) : r.continue()));
  for (const url of [...PAGES, `/dashboard/routers/${IDS.routerId}/sync`]) {
    if (url.endsWith('/changelog')) continue; // text that is part of the build
    let reads = 0;
    const count = (r: { url(): string }) => { if (/\/api\/(?!tenant\/subscription|finance\/verifikasi|field-registration|chat\/unread)/.test(r.url())) reads++; };
    page.on('request', count);
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(700);
    page.off('request', count);
    if (!reads) continue; // nothing to load here before the user chooses something
    await expect.soft(page.locator('main'), url).toContainText(/gagal|kesalahan|bermasalah/i, { timeout: 3000 });
  }
  await ctx.close();
});

/** Press every button of a page once, each on a freshly opened page. */
async function pressAll(page: Page, url: string): Promise<string[]> {
  const issues: string[] = [];
  const buttons = page.locator('main button:visible');
  let label = '';
  const onError = (e: Error) => issues.push(`${url} "${label}": ${e.message.slice(0, 160)}`);
  const onResponse = (r: { url(): string; status(): number; request(): { method(): string } }) => {
    if (r.url().startsWith(BASE_URL) && r.status() >= 500) issues.push(`${url} "${label}": HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  };
  page.on('pageerror', onError);
  page.on('response', onResponse);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  const labels = await buttons.evaluateAll((all) => all.map((b) => ((b as HTMLElement).innerText || b.getAttribute('title') || b.className).trim()));
  for (const [i, text] of labels.entries()) {
    if (labels.indexOf(text) !== i || /keluar|semua perangkat/i.test(text)) continue;
    label = text.replace(/\s+/g, ' ').slice(0, 40);
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    await buttons.nth(i).click({ timeout: 1500 }).catch(() => {}); // disabled, or not there this time
    await page.waitForTimeout(400);
    const text2 = await page.locator('body').innerText();
    if (/(^|\W)(undefined|NaN|Invalid Date|\[object Object\])(\W|$)/.test(text2)) issues.push(`${url} "${label}": suspicious text`);
  }
  page.off('pageerror', onError);
  page.off('response', onResponse);
  return issues;
}

for (let part = 0; part < PARTS; part++) {
  test(`a new ISP without any data: pages and buttons (${part + 1}/${PARTS})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'once');
    test.setTimeout(240_000);
    const ctx = await newContext(browser, info);
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    await staffLogin(page, 'ownerbaru', 'owner-baru-pass');
    for (const url of PAGES.filter((_, i) => i % PARTS === part)) {
      expect.soft((await auditPage(page, url)).issues, url).toEqual([]);
      expect.soft(await pressAll(page, url), url).toEqual([]);
    }
    await ctx.close();
  });
}

test('copying works without the Clipboard API, which exists on HTTPS only', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.addEventListener('copy', () => { (window as unknown as { copied: string }).copied = (document.activeElement as HTMLTextAreaElement).value; });
  });
  await staffLogin(page, 'reseller', 'reseller123');
  await page.goto('/reseller/referral');
  await page.getByRole('button', { name: 'Salin Link' }).click();
  await expect(page.getByRole('button', { name: /Disalin/ })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toContain('/ref/mitra-e2e');
  await ctx.close();
});

test('a technician sees no customer buttons that the server refuses', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await staffLogin(page, 'teknisi', 'teknisi123');
  await page.goto('/dashboard/pelanggan');
  await expect(page.locator('main button[title="Detail"]').first()).toBeVisible();
  await expect(page.locator('main button[title="Edit"], main button[title="Hapus"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ Pelanggan' })).toHaveCount(0);
  await ctx.close();
});
