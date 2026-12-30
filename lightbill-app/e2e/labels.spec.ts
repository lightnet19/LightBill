import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('a technician sees no revenue on the home page, the administrator does', async ({ browser }, info) => {
  for (const [user, password, shown] of [['teknisi', 'teknisi123', 0], ['admin', 'admin123', 1]] as const) {
    const page = await (await newContext(browser, info)).newPage();
    await staffLogin(page, user, password);
    await page.goto('/dashboard');
    await expect(page.getByText('Router Online')).toBeVisible();
    await expect(page.getByText('Pendapatan Bulan Ini')).toHaveCount(shown);
    await expect(page.locator('.kpi-label', { hasText: 'Tunggakan' })).toHaveCount(shown);
  }
});

test('attendance of another day can be chosen', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route('**/api/attendance?*', (route) => {
    const day = new URL(route.request().url()).searchParams.get('date');
    return route.fulfill({ json: { attendances: [{ id: 'x', type: 'in', createdAt: '2026-03-02T01:00:00Z', address: null, staff: { id: 's', name: day ? 'Orang Kemarin' : 'Orang Hari Ini', role: 'teknisi' } }] } });
  });
  await page.goto('/dashboard/staff');
  await page.locator('.tab-btn', { hasText: /Absensi/i }).click();
  await expect(page.getByText('Orang Hari Ini')).toBeVisible();
  await page.getByLabel('Tanggal absensi').fill('2026-03-02');
  await expect(page.getByText('Orang Kemarin')).toBeVisible();
  await expect(page.getByText('Orang Hari Ini')).toHaveCount(0);
  await expect(page.getByText(/Riwayat Absensi 2 Mar/)).toBeVisible();
});
