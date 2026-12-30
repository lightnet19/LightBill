import { test, expect } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

test('the map shows ODPs of a network without ODC, and names as plain text', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  const customer = { id: 'c', name: '<b id="injected">Budi</b>', status: 'active', lat: -8.1722, lng: 113.7004, address: '<i id="injected2">x</i>', odpPort: 1, attenuation: null, pppoeUser: 'budi', package: { name: 'P' } };
  await page.route('**/api/network/odc', (route) => route.fulfill({ json: { success: true, odcs: [] } }));
  await page.route('**/api/network/odp', (route) => route.fulfill({ json: { success: true, odps: [{ id: 'p', name: 'ODP-UJI', odcId: null, odc: null, location: null, notes: null, capacity: 8, lat: -8.1721, lng: 113.7003, customers: [customer] }] } }));
  await page.goto('/dashboard/network');
  await expect(page.locator('.marker-label', { hasText: 'ODP-UJI' })).toBeVisible();
  await expect(page.locator('.marker-label', { hasText: '<b id="injected">Budi</b>' })).toBeVisible();
  await expect(page.locator('#injected')).toHaveCount(0);
});

test('a new voucher batch starts with the time limit of its package', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.route('**/api/hotspot', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const data = await res.json();
    const pkg = { ...data.hotspotPackages[0], id: 'pk', name: 'Tujuh Hari', profileName: 'p7', price: 20000, validDays: 7 };
    await route.fulfill({ response: res, json: { ...data, hotspotPackages: [pkg] } });
  });
  await page.goto('/dashboard/hotspot');
  await page.getByRole('button', { name: /Generate|Buat Voucher/i }).first().click();
  await expect(page.getByPlaceholder('misal: 1d, 12h, 30m')).toHaveValue('7d');
});
