/** Answers that arrive late, or not at all, must not be shown as belonging to what is selected now. */
import { test, expect, type Page, type Route } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Answers `slow` only after everything else was answered. */
const slowFor = (slow: (url: string) => boolean, json: (url: string) => unknown) => async (route: Route) => {
  const url = route.request().url();
  if (slow(url)) await later(1500);
  await route.fulfill({ json: json(url) }).catch(() => {});
};

async function admin(browser: Parameters<typeof newContext>[0], info: Parameters<typeof newContext>[1]): Promise<Page> {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  return page;
}

test('payroll shows the month that is selected', async ({ browser }, info) => {
  const page = await admin(browser, info);
  const slip = (period: string) => ({ id: period, staffId: 's', period, baseSalary: 1, totalAllowance: 0, totalIncentive: 0, totalDeduction: 0, netSalary: 1, status: 'DRAFT', createdAt: '2030-01-01T00:00:00Z', staff: { name: `Slip ${period}`, role: 'teknisi' } });
  await page.route('**/api/hr/payrolls/generate?*', slowFor((u) => u.includes('2030-01'), (u) => [slip(new URL(u).searchParams.get('period')!)]));
  await page.goto('/dashboard/payroll');
  const month = page.locator('input[type="month"]').first();
  await month.fill('2030-01');
  await later(300);
  await month.fill('2030-02');
  await expect(page.getByText('Slip 2030-02')).toBeVisible();
  await later(1800);
  await expect(page.getByText('Slip 2030-02')).toBeVisible();
  await expect(page.getByText('Slip 2030-01')).toHaveCount(0);
});

test('payroll does not keep the previous month when the next one fails to load', async ({ browser }, info) => {
  const page = await admin(browser, info);
  await page.route('**/api/hr/payrolls/generate?*', (r) => (r.request().url().includes('2030-02')
    ? r.fulfill({ status: 500, json: { error: 'gagal' } })
    : r.fulfill({ json: [{ id: 'a', staffId: 's', period: '2030-01', baseSalary: 1, totalAllowance: 0, totalIncentive: 0, totalDeduction: 0, netSalary: 1, status: 'DRAFT', createdAt: '2030-01-01T00:00:00Z', staff: { name: 'Slip lama', role: 'teknisi' } }] })));
  await page.goto('/dashboard/payroll');
  const month = page.locator('input[type="month"]').first();
  await month.fill('2030-01');
  await expect(page.getByText('Slip lama')).toBeVisible();
  await month.fill('2030-02');
  await expect(page.getByText('Slip lama')).toHaveCount(0);
  await expect(page.getByText('Data gaji periode 2030-02 gagal dimuat')).toBeVisible();
});

test('an ONT whose history cannot be loaded does not show the graph of another', async ({ browser }, info) => {
  const page = await admin(browser, info);
  const ont = (n: number) => ({ id: `ont${n}`, sn: `ZTEG0000000${n}`, ponPort: '1/1/1', onuId: n, onuType: 'F660', status: 'online', rxPower: -20, txPower: 2, lastPolled: '2030-01-01T00:00:00Z', customer: null });
  await page.route('**/api/olt/olt1', (r) => r.fulfill({ json: { id: 'olt1', name: 'OLT Uji', vendor: 'zte', protocol: 'telnet', port: 23, host: '10.0.0.1', isOnline: true, model: 'C320' } }));
  await page.route('**/api/olt/olt1/ont', (r) => r.fulfill({ json: [ont(1), ont(2)] }));
  await page.route('**/api/olt/olt1/ont/*/history', (r) => (r.request().url().includes('ont2')
    ? r.fulfill({ status: 500, json: { error: 'gagal' } })
    : r.fulfill({ json: { history: [{ recordedAt: '2030-01-01T00:00:00Z', rxPower: -17.77, txPower: 2 }], thresholds: { warn: -25, crit: -27 } } })));
  await page.goto('/dashboard/olt/olt1');
  await page.getByRole('button', { name: /Histori/ }).first().click();
  const pick = page.locator('select').filter({ hasText: 'Pilih ONT' });
  await pick.selectOption('ont1');
  await expect(page.getByText('-17.77 dBm')).toBeVisible();
  await pick.selectOption('ont2');
  await later(500);
  await expect(page.getByText('-17.77 dBm')).toHaveCount(0);
});

test('top consumers and router logs are those of the selected router', async ({ browser }, info) => {
  const page = await admin(browser, info);
  await page.route('**/api/routers', (r) => r.fulfill({ json: [{ id: 'r1', name: 'Router Satu', host: 'a', isOnline: true }, { id: 'r2', name: 'Router Dua', host: 'b', isOnline: true }] }));
  const of = (u: string) => (u.includes('/r1/') ? 'satu' : 'dua');
  await page.route('**/api/routers/*/top-consumers', slowFor((u) => u.includes('/r1/'), (u) => ({ success: true, topConsumers: [{ id: of(u), customerId: 'c', customerName: `Pemakai ${of(u)}`, pppoeUser: 'x', packageName: 'P', downloadGiB: 1, uploadGiB: 1, totalGiB: 2 }] })));
  await page.route('**/api/routers/*/syslog*', slowFor((u) => u.includes('/r1/'), (u) => ({ success: true, logs: [{ id: of(u), time: '10:00', topics: 'info', message: `log ${of(u)}` }] })));
  await page.goto('/dashboard/monitor/traffic');
  await page.locator('select').filter({ hasText: 'Router Dua' }).selectOption('r2');
  await expect(page.getByText('Pemakai dua')).toBeVisible();
  await later(1800);
  await expect(page.getByText('Pemakai satu')).toHaveCount(0);

  await page.goto('/dashboard/logs/router');
  await page.locator('select').filter({ hasText: 'Router Dua' }).selectOption('r2');
  await expect(page.getByText('log dua')).toBeVisible();
  await later(1800);
  await expect(page.getByText('log satu')).toHaveCount(0);
});

test('a connection check answers for the customer that is open', async ({ browser }, info) => {
  const page = await admin(browser, info);
  let asked = '';
  await page.route('**/api/customers/*/connection', async (route) => {
    asked = route.request().url();
    await later(1500);
    await route.fulfill({ json: { connected: true, address: '10.9.9.9', mac: 'AA', uptime: '1h' } }).catch(() => {});
  });
  await page.goto('/dashboard/pelanggan');
  const names = page.locator('tbody tr td:nth-child(2)');
  const check = page.getByRole('button', { name: /Cek Koneksi/ });
  await names.nth(0).click();
  if (!(await check.isVisible())) await page.locator('.modal').getByRole('button', { name: /Sesi/ }).click();
  await check.click();
  await expect.poll(() => asked).not.toBe('');
  await page.locator('.modal .modal-close').first().click();
  await names.nth(1).click();
  await later(2000);
  await expect(page.getByText('10.9.9.9')).toHaveCount(0);
});

test('an approval the router did not take is not announced as active', async ({ browser }, info) => {
  const page = await admin(browser, info);
  page.on('dialog', (d) => d.accept());
  const reg = {
    id: 'e2e-reg', nameKtp: 'Budi Santoso', nickname: 'budi', phone: '081200000001', address: 'Jl. Uji', lat: null, lng: null, idType: 'KTP', idNumber: '3509123456789001',
    notes: null, odpId: null, odpPort: null, pppoeUser: 'budi12345678', pppoePass: 'rahasia', billingMode: 'FIXED_DATE', billingDayFixed: 1, paymentType: 'pascabayar',
    status: 'pending', rejectionReason: null, createdAt: '2030-01-01T00:00:00Z', reviewedAt: null,
    package: { id: 'p', name: 'Paket', price: 150000, speed: '20 Mbps' }, router: { id: 'r', name: 'R1' }, submitter: { id: 's', name: 'Teknisi' }, reviewer: null, customer: null,
  };
  await page.route('**/api/field-registration?*', (r) => r.fulfill({ json: [reg] }));
  await page.route('**/api/field-registration/e2e-reg/approve', (r) => r.fulfill({
    json: { success: true, routerProvisioned: false, message: 'Router belum menerima akun.', customer: { name: 'Budi Santoso' }, registration: reg, activationText: 'teks', invoice: { totalAmount: 150000, dueDate: '2030-01-10T00:00:00Z' } },
  }));
  await page.goto('/dashboard/registrasi');
  await page.getByRole('button', { name: /Setujui/ }).first().click();
  await expect(page.getByRole('button', { name: /Salin Teks/ })).toBeVisible();
  await expect(page.getByText(/telah disinkronkan ke router/)).toHaveCount(0);
  await expect(page.getByText(/otomatis menjadwalkan notifikasi/)).toHaveCount(0);
});

test('the dashboard survives a server error', async ({ browser }, info) => {
  const page = await admin(browser, info);
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await page.route('**/api/dashboard', (r) => r.fulfill({ status: 500, json: { error: 'gagal' } }));
  await page.goto('/dashboard');
  await expect(page.getByText('Gagal memuat data')).toBeVisible();
  expect(crashes).toEqual([]);
});

test('saving a note on a device does not send the status it had when the form opened', async ({ browser }, info) => {
  const page = await admin(browser, info);
  const dev = { id: 'd1', category: 'ONT', brand: 'ZTE', model: 'F609', sn: 'SN-1', macAddress: null, status: 'AVAILABLE', supplier: null, purchaseDate: null, warrantyExpiry: null, notes: null, staff: null, customer: null, createdAt: '2030-01-01T00:00:00Z' };
  let sent: Record<string, unknown> | null = null;
  await page.route('**/api/inventory/devices', (r) => r.fulfill({ json: [dev] }));
  await page.route('**/api/inventory/devices/d1', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: dev }); });
  await page.goto('/dashboard/inventory');
  await page.getByTitle('Edit Detail').click();
  await page.locator('.modal textarea').fill('adaptor diganti');
  await page.locator('.modal-footer .btn-primary').click();
  await expect.poll(() => sent).not.toBeNull();
  expect(sent).toMatchObject({ notes: 'adaptor diganti' });
  expect(sent).not.toHaveProperty('status');
});
