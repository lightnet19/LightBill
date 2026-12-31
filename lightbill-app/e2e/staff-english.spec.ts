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

test('customers, billing, payment proofs and registrations read in English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.getByRole('button', { name: 'English' }).click();
  // A bill to show, whatever other tests have left behind.
  await page.goto('/dashboard/billing');
  for (const [url, expected] of [['/dashboard/pelanggan', 'Total customers'], ['/dashboard/billing', 'Total outstanding'], ['/dashboard/finance/verifikasi', 'Manual payment proof checks'], ['/dashboard/registrasi', 'Registration form']]) {
    await page.goto(url);
    await expect(page.getByText(expected).first()).toBeVisible();
    await expect(page.getByText(/Memuat/)).toHaveCount(0);
    const text = await page.locator('main').innerText();
    // Names, addresses and notes are shown as they were typed.
    expect(text.match(/\b(Tagihan|Semua|Tunggakan|Gagal|Memuat|Hapus|Simpan|Pendaftaran|Verifikasi)\b/g), url).toBeNull();
    expect((await auditPage(page, url)).issues, url).toEqual([]);
  }
  await page.goto('/dashboard/billing');
  // The lines of a bill, on the list and on the printed receipt.
  await expect(page.getByText(/Harga Paket|Tagihan Tambahan|Biaya Admin|Diskon|Termasuk PPN/)).toHaveCount(0);
});

test('the customer cards keep counting everyone while the list is filtered', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/pelanggan');
  const total = page.locator('.kpi-card', { hasText: 'Total Pelanggan' }).locator('.kpi-value');
  await expect(total).not.toHaveText('0');
  const before = await total.innerText();
  await page.getByPlaceholder('Cari nama, PPPoE username, nomor telepon...').fill('tidak-ada-orangnya');
  await expect(page.getByText('Tidak ada data pelanggan yang cocok.')).toBeVisible();
  await expect(total).toHaveText(before);
});

test('tickets, live chat, WhatsApp and templates read in English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.getByRole('button', { name: 'English' }).click();
  for (const [url, expected] of [['/dashboard/tickets', 'Choose a ticket'], ['/dashboard/livechat', 'Choose a chat'], ['/dashboard/whatsapp', 'WhatsApp gateway manager'], ['/dashboard/templates', 'Add new template']]) {
    await page.goto(url);
    await expect(page.getByText(expected).first()).toBeVisible();
    await expect(page.getByText(/Memuat/)).toHaveCount(0);
    expect((await auditPage(page, url)).issues, url).toEqual([]);
  }
  await page.goto('/dashboard/whatsapp');
  const main = page.locator('main');
  for (const tab of ['Message templates', 'Bot chat simulator', 'Bot console log', 'AI agent', 'WhatsApp blast']) {
    await main.getByRole('button', { name: tab, exact: true }).first().click();
    if (tab === 'AI agent') await expect(main.getByRole('button', { name: 'Save AI agent settings' })).toBeVisible();
    // The log quotes what was written when it happened; templates are the ISP's own words.
    if (tab === 'Bot console log' || tab === 'Message templates') continue;
    // The template list in the form holds titles the ISP typed.
    await main.locator('select option').evaluateAll((all) => all.forEach((o) => { if ((o as HTMLOptionElement).value.length > 15) o.textContent = ''; }));
    const text = await main.innerText();
    expect(text.match(/\b(Pelanggan|Tagihan|Semua|Gagal|Memuat|Hapus|Simpan|Pilih|Kirim|Pesan)\b/g), tab).toBeNull();
  }
});

test('the network pages read in English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.getByRole('button', { name: 'English' }).click();
  const main = page.locator('main');
  for (const [url, expected] of [['/dashboard/monitor', 'PPPoE active connection monitor'], ['/dashboard/monitor/traffic', 'Interface traffic & top users'], ['/dashboard/monitor/radius-sessions', 'RADIUS live session monitor'], ['/dashboard/routers', 'MikroTik routers'], ['/dashboard/olt', 'OLT monitoring'], ['/dashboard/paket', 'Total plans'], ['/dashboard/hotspot', 'Voucher batches'], ['/dashboard/network', 'Network & ODP map'], ['/dashboard/gangguan', 'Record a new outage']]) {
    await page.goto(url);
    await expect(main.getByText(expected).first(), url).toBeVisible();
    await expect(main.getByText(/Memuat/), url).toHaveCount(0);
    // Options and table cells hold names staff typed.
    await main.locator('option, td').evaluateAll((all) => all.forEach((e) => { e.textContent = ''; }));
    const words = (await main.innerText()).match(/\b(Pelanggan|Tagihan|Semua|Gagal|Memuat|Hapus|Simpan|Pilih|Belum|Tambah|Daftar|Sinkron)\b/g);
    expect(words, url).toBeNull();
    expect((await auditPage(page, url)).issues, url).toEqual([]);
  }
});

test('the finance, staff and settings pages read in English', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.getByRole('button', { name: 'English' }).click();
  const main = page.locator('main');
  for (const [url, expected] of [['/dashboard/finance', 'Cash book & profit and loss'], ['/dashboard/finance/laporan', 'Financial reports & analytics'], ['/dashboard/payroll', 'HR, payroll & incentives'], ['/dashboard/inventory', 'Total devices'], ['/dashboard/staff', 'Staff & field assignments'], ['/dashboard/logs', 'Activity logs'], ['/dashboard/logs/router', 'Live router syslog'], ['/dashboard/security', 'Two-step verification'], ['/dashboard/analytics', 'Churn risk prediction'], ['/dashboard/settings', 'ISP profile'], ['/dashboard/settings/backup', 'Backup & restore'], ['/dashboard/settings/setup-guide', 'Script parameters'], ['/dashboard/settings/changelog', 'Latest version']]) {
    await page.goto(url);
    await expect(main.getByText(expected).first(), url).toBeVisible();
    await expect(main.getByText(/^Memuat/), url).toHaveCount(0);
    // Options, table cells, logs and release notes hold what people typed or what was recorded.
    await main.locator('option, td, pre, code, li').evaluateAll((all) => all.forEach((e) => { e.textContent = ''; }));
    const words = (await main.innerText()).match(/\b(Pelanggan|Tagihan|Semua|Gagal|Memuat|Hapus|Simpan|Pilih|Belum|Tambah|Daftar|Karyawan|Gaji|Pengaturan|Laporan)\b/g);
    expect(words, url).toBeNull();
    expect((await auditPage(page, url)).issues, url).toEqual([]);
  }
});
