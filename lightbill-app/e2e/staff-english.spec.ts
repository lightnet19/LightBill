import { test, expect } from '@playwright/test';
import { auditPage, newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('staff sign in, read the menu and the home page in English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.fill('input[type="text"]', 'admin');
  await page.fill('input[type="password"]', 'salah-sekali');
  await page.click('button[type="submit"]');
  await expect(page.getByText('Wrong username or password.')).toBeVisible();
  await page.fill('input[type="password"]', 'admin123');
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard');
  await expect(page.getByText('Total customers')).toBeVisible();
  const text = await page.locator('.sidebar, main, header').allInnerTexts();
  // The activity feed quotes the log as it was written.
  const home = text.join('\n').split('Recent activity')[0] + (await page.locator('.sidebar').innerText());
  expect(home.match(/\b(Pelanggan|Tagihan|Jaringan|Laporan|Pengaturan|Tunggakan|Gagal|Memuat|Keluar)\b/g)).toBeNull();
  expect((await auditPage(page, '/dashboard')).issues).toEqual([]);
});

test('only the page that is open is highlighted in the menu', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  for (const [url, name] of [['/dashboard/finance/verifikasi', 'Verifikasi Bukti Bayar'], ['/dashboard/settings/changelog', 'Changelog Sistem'], ['/dashboard/finance/laporan', 'Pembukuan Kas']]) {
    await page.goto(url);
    await expect(page.locator('.sidebar-link.active'), url).toHaveCount(1);
    await expect(page.locator('.sidebar-link.active'), url).toContainText(name);
  }
});

test('a technician sees no activity feed', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'teknisi', 'teknisi123');
  await expect(page.getByText('Distribusi Pelanggan per Paket')).toBeVisible();
  await expect(page.getByText('Aktivitas Terbaru')).toHaveCount(0);
});
