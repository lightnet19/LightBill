import { test, expect } from '@playwright/test';
import { auditPage, IDS, newContext, staffLogin } from './helpers';

/**
 * Every page, for every role that can open it, on desktop and phone widths.
 * One test per role; each page is checked with a soft assertion so a run
 * reports every broken page, not only the first.
 */
const ROLES: Record<string, { login?: [string, string]; pages: () => string[] }> = {
  public: {
    pages: () => [
      '/login', '/client/login', `/bayar/${IDS.tenantSlug}`, `/bayar/${IDS.tenantSlug}/sukses`, `/daftar/${IDS.tenantSlug}`,
      '/isolir', '/hotspot/buy', '/ref/mitra-e2e', `/invoice/${IDS.unpaidInvoiceId}`,
    ],
  },
  admin: {
    login: ['admin', 'admin123'],
    pages: () => [
      '/dashboard', '/dashboard/analytics', '/dashboard/billing', '/dashboard/finance', '/dashboard/finance/laporan',
      '/dashboard/finance/verifikasi', '/dashboard/hotspot', '/dashboard/inventory', '/dashboard/livechat', '/dashboard/loket', '/dashboard/logs', '/dashboard/setoran',
      '/dashboard/logs/router', '/dashboard/monitor', '/dashboard/monitor/radius-sessions', '/dashboard/monitor/traffic',
      '/dashboard/network', '/dashboard/olt', '/dashboard/paket', '/dashboard/payroll', '/dashboard/pelanggan',
      '/dashboard/registrasi', '/dashboard/routers', `/dashboard/routers/${IDS.routerId}/sync`, '/dashboard/settings',
      '/dashboard/settings/backup', '/dashboard/settings/changelog', '/dashboard/settings/setup-guide', '/dashboard/staff',
      '/dashboard/templates', '/dashboard/tickets', '/dashboard/whatsapp', '/dashboard/security',
    ],
  },
  kasir: {
    login: ['kasir', 'kasir123'],
    pages: () => ['/dashboard', '/dashboard/loket', '/dashboard/billing', '/dashboard/pelanggan', '/dashboard/finance/verifikasi', '/dashboard/security'],
  },
  teknisi: {
    login: ['teknisi', 'teknisi123'],
    pages: () => ['/dashboard', '/dashboard/tickets', '/dashboard/registrasi', '/dashboard/pelanggan', '/dashboard/security'],
  },
  reseller: {
    login: ['reseller', 'reseller123'],
    pages: () => ['/reseller', '/reseller/vouchers', '/reseller/deposit', '/reseller/referral'],
  },
};

for (const [role, cfg] of Object.entries(ROLES)) {
  test(`${role}: every page renders cleanly`, async ({ browser }, info) => {
    test.setTimeout(30_000 + cfg.pages().length * 8_000);
    const ctx = await newContext(browser, info);
    const page = await ctx.newPage();
    if (cfg.login) await staffLogin(page, ...cfg.login);
    for (const url of cfg.pages()) {
      const { issues } = await auditPage(page, url);
      expect.soft(issues, `${role} ${url}`).toEqual([]);
    }
    await ctx.close();
  });
}

test('customer portal renders cleanly', async ({ browser }, info) => {
  const ctx = await newContext(browser, info);
  const page = await ctx.newPage();
  await page.goto('/client/login');
  await page.fill('input[placeholder^="Contoh: cust"]', IDS.customer.identifier);
  await page.fill('input[placeholder="Contoh: 081234567001"]', IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
  const { issues } = await auditPage(page, '/client/dashboard');
  expect(issues).toEqual([]);
  await ctx.close();
});
