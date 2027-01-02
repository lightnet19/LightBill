/** English on the customer pages, and bugs found while translating them. */
import { readFileSync } from 'fs';
import ts from 'typescript';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signToken } from '@/lib/jwt';
import { formatPeriod, isCustomerPage, isTranslatedPage, translate } from '@/lib/i18n';
import { ledgerState, ledgerText } from '@/lib/partner-ledger';
import { formatMoney } from '@/lib/money';
import { billLines } from '@/lib/bill-lines';
import { EN } from '@/lib/en';
import prisma from '@/lib/prisma';
import * as tenantRoute from '@/app/api/tenant/route';
import * as invoiceRoute from '@/app/api/public/invoice/[id]/route';
import * as lookup from '@/app/api/isolir/lookup/route';
import * as referral from '@/app/api/public/referral/[resellerSlug]/route';
import * as hotspotCheckout from '@/app/api/payment/hotspot/checkout/route';
import { call } from './helpers/request';

const FILES = [
  'app/client/login/page.tsx', 'app/client/dashboard/page.tsx', 'app/invoice/[id]/page.tsx', 'app/isolir/page.tsx',
  'app/bayar/[tenantSlug]/page.tsx', 'app/bayar/[tenantSlug]/sukses/page.tsx', 'app/hotspot/buy/page.tsx',
  'app/daftar/[tenantSlug]/page.tsx', 'app/ref/[resellerSlug]/page.tsx',
  'app/reseller/layout.tsx', 'app/reseller/page.tsx', 'app/reseller/vouchers/page.tsx', 'app/reseller/deposit/page.tsx', 'app/reseller/referral/page.tsx',
  'app/login/page.tsx', 'app/dashboard/layout.tsx', 'app/dashboard/page.tsx', 'app/dashboard/loket/page.tsx', 'app/dashboard/setoran/page.tsx', 'components/BottomBar.tsx', 'components/LineStatus.tsx', 'components/TicketPhoto.tsx', 'components/UnstableCustomers.tsx', 'components/MobileNav.tsx', 'components/PushSetting.tsx', 'components/HomeMenu.tsx', 'lib/nav-items.ts',
  'app/dashboard/pelanggan/page.tsx', 'app/dashboard/billing/page.tsx', 'app/dashboard/finance/verifikasi/page.tsx', 'app/dashboard/registrasi/page.tsx',
  'app/dashboard/tickets/page.tsx', 'app/dashboard/livechat/page.tsx', 'app/dashboard/whatsapp/page.tsx', 'app/dashboard/templates/page.tsx',
  'app/dashboard/whatsapp/AiAgentCard.tsx', 'app/dashboard/whatsapp/StaffAlertsCard.tsx', 'app/dashboard/whatsapp/StaffHoldSetting.tsx',
  'app/dashboard/gangguan/page.tsx', 'app/dashboard/hotspot/page.tsx', 'app/dashboard/monitor/page.tsx', 'app/dashboard/monitor/radius-sessions/page.tsx', 'app/dashboard/monitor/traffic/page.tsx', 'app/dashboard/network/page.tsx', 'app/dashboard/olt/[id]/page.tsx', 'app/dashboard/olt/[id]/register-modal.tsx', 'app/dashboard/olt/page.tsx', 'app/dashboard/paket/page.tsx', 'app/dashboard/routers/[id]/sync/page.tsx', 'app/dashboard/routers/page.tsx',
  'app/dashboard/analytics/page.tsx', 'app/dashboard/finance/laporan/components/DailyReportSummary.tsx', 'app/dashboard/finance/laporan/components/MonthlyMatrixReport.tsx', 'app/dashboard/finance/laporan/components/YearlyReport.tsx', 'app/dashboard/finance/laporan/page.tsx', 'app/dashboard/finance/page.tsx', 'app/dashboard/inventory/page.tsx', 'app/dashboard/logs/page.tsx', 'app/dashboard/logs/router/page.tsx', 'app/dashboard/payroll/page.tsx', 'app/dashboard/security/page.tsx', 'app/dashboard/settings/LocaleFields.tsx', 'app/dashboard/settings/TimezoneField.tsx', 'app/dashboard/settings/backup/components/BackupHistory.tsx', 'app/dashboard/settings/backup/components/ExportTab.tsx', 'app/dashboard/settings/backup/components/RestoreTab.tsx', 'app/dashboard/settings/backup/page.tsx', 'app/dashboard/settings/page.tsx', 'app/dashboard/settings/setup-guide/page.tsx', 'app/dashboard/staff/page.tsx', 'app/dashboard/settings/changelog/page.tsx',
  'components/BandwidthVisualizer.tsx', 'components/ThemeSwitcher.tsx', 'components/ManualTransfer.tsx',
];
/** The same in both languages. */
const SAME = new Set(['Light.Bill Logo', '🟢 Reseller', 'PPPoE', 'LN', 'Refresh', 'ID:', 'PPPoE:', 'WA:', 'Direct / LAN', 'Status', 'Status:', 'Transfer', ' • Admin', 'Admin', 'Receipt', 'NORMAL',
  '/start', '(WhatsApp', 'ONLINE', 'OFFLINE', 'LIGHT.BILL ISP', '🤖 Bot', 'Pending', 'Invoice #', 'Password', 'KTP', 'Logo', 'Powered by', 'Light.Bill',
  'Menu', 'Monitor', '💬 WhatsApp', 'Normal (3s)', 'DOWNLOAD (RX)', 'UPLOAD (TX)', 'Download', 'Upload', 'Dashboard', '👤 Ahmad Fauzi (Active)', '🎟️ Voucher', '🔄 Restart PPPoE', 'QRIS', '']);
const missing = (text: string) => !SAME.has(text) && !(text in EN) && translate(text, 'en') === text && !/Virtual Account/.test(text);

describe('every text of a translated page', () => {
  it.each(FILES)('%s is translated', (file) => {
    const sf = ts.createSourceFile(file, readFileSync(`src/${file}`, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const problems: string[] = [];
    const check = (e: ts.Expression) => {
      if (ts.isStringLiteralLike(e)) { if (missing(e.text)) problems.push(`no English: ${e.text}`); }
      else if (ts.isConditionalExpression(e)) { check(e.whenTrue); check(e.whenFalse); }
      else if (ts.isBinaryExpression(e)) { check(e.left); check(e.right); }
    };
    const visit = (n: ts.Node) => {
      if (ts.isJsxText(n) && !SAME.has(n.text.trim()) && /[a-z]{3,}/i.test(n.text.replace(/&\w+;/g, '')) && !/^\s*(GiB|Dl:|Ul:|WhatsApp:)\s*$/.test(n.text)) problems.push(`not in t(): ${n.text.trim()}`);
      if (ts.isJsxAttribute(n) && /^(placeholder|title|aria-label|alt)$/.test(n.name.getText()) && n.initializer && ts.isStringLiteral(n.initializer) && !SAME.has(n.initializer.text)) problems.push(`not in t(): ${n.initializer.text}`);
      // Kept in state or a list, and translated where it is shown.
      if (ts.isPropertyAssignment(n) && /^(label|desc)$/.test(n.name.getText())) check(n.initializer);
      if (ts.isCallExpression(n) && /^(t|set\w*(Error|ErrorMsg|UploadSuccess))$/.test(n.expression.getText()) && n.arguments[0]) check(n.arguments[0]);
      if (/id-ID|toLocale(Date|Time)?String/.test(n.getText()) && ts.isPropertyAccessExpression(n) && /^toLocale/.test(n.name.text)) problems.push(`own format: ${n.getText()}`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
    expect(problems).toEqual([]);
  });

  it('keeps the placeholders', () => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [id, en] of Object.entries(EN)) expect(names(en), id).toEqual(names(id));
  });
});

describe('the wording', () => {
  it('translates fixed and composed texts, and leaves the unknown as it is', () => {
    expect(translate('Aktif {n} hari', 'en', { n: 3 })).toBe('Valid for 3 day(s)');
    expect(translate('Aktif {n} hari', 'id', { n: 3 })).toBe('Aktif 3 hari');
    expect(translate('Masukkan nomor Virtual Account: ', 'en')).toBe('Enter the virtual account number: ');
    expect(translate('Gagal memuat invoice. (ref: ab12)', 'en')).toBe('Could not load the bill. (ref: ab12)');
    expect(translate('Pesan baru', 'en')).toBe('Pesan baru');
  });

  it('writes months, amounts and bill lines', () => {
    expect([formatPeriod('2026-05'), formatPeriod('2026-05', 'en'), formatPeriod('x')]).toEqual(['Mei 2026', 'May 2026', 'x']);
    expect([formatMoney(1234567, 'IDR'), formatMoney(-1234567, 'IDR', 'en')]).toEqual(['Rp 1.234.567', '-Rp 1,234,567']);
    expect(formatMoney(123456, 'USD', 'en')).toBe('US$1,234.56');
    const bill = { amount: 100000, totalAmount: 111000, taxRate: 11, taxAmount: 11000, taxType: 'exclusive', adminFee: 0, discountAmount: 0, prorataFactor: 0.5, prorataNote: null };
    expect(billLines(bill as never, 'IDR', 'en').map((l) => l.label)).toEqual(['Plan price (prorated 50%)', 'VAT (11%)']);
  });

  it('knows where texts follow the reader', () => {
    expect(['/invoice/x', '/client/login', '/isolir', '/ref/a'].every(isCustomerPage)).toBe(true);
    expect(['/invoice/x', '/reseller', '/reseller/deposit', '/login', '/dashboard'].every(isTranslatedPage)).toBe(true);
    expect(['/referral', '/resellers', '/dashboards'].some(isTranslatedPage)).toBe(false);
  });

  it('reads what the server stored about a partner\'s money', () => {
    expect(translate('[PENDING] Konfirmasi Rp 50.000 via BCA a/n Siti. Ket: -', 'en')).toBe('Reported Rp 50.000 via BCA from Siti. Note: -');
    expect(translate(ledgerText('Komisi referral pelanggan baru: Budi (Ref: cust-9)'), 'en')).toBe('Referral commission, new customer: Budi');
    expect(translate('Sukses membeli 5 voucher hotspot. Saldo terpotong: Rp 9.000. PERHATIAN: 2 voucher belum masuk ke router dan belum bisa dipakai. Pengirimannya diulang otomatis; jangan membeli batch pengganti.', 'en'))
      .toBe('Bought 5 hotspot voucher(s) for Rp 9.000. NOTE: 2 are not on the router yet and cannot be used. Sending is retried automatically; do not buy a replacement batch.');
    expect([ledgerState('[PENDING] x'), ledgerState('[DITOLAK] x'), ledgerState('[DISETUJUI] x'), ledgerState(null)]).toEqual(['pending', 'rejected', null, null]);
  });
});

describe('what the pages get from the server', () => {
  const T = 'i18n-isp';
  const clean = () => prisma.tenant.deleteMany({ where: { id: T } });
  const get = async (id: string) => (await call(invoiceRoute.GET, `/api/public/invoice/${id}`, { params: { id } })).json;
  beforeAll(async () => {
    await clean();
    await prisma.tenant.create({ data: { id: T, name: T, slug: T, phone: '0812-3456-7890', manualTransferInfo: 'BCA 123', paymentGateway: 'none' } });
    await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
    await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 5000, speed: '1M/1M', profileName: 'p', type: 'hotspot' } });
    await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 's', username: `${T}-s`, passwordHash: 'x', role: 'owner' } });
    await prisma.mitra.create({ data: { tenantId: T, name: 'M', phone: '0812', slug: `${T}-m` } });
    await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'C', status: 'isolir', suspendType: 'sementara', phone: '081299990001', pppoeUser: `${T}-u` } });
    for (const status of ['terbit', 'dibatalkan']) {
      await prisma.invoice.create({ data: { id: `${T}-${status}`, tenantId: T, customerId: `${T}-c`, period: status === 'terbit' ? '2026-01' : '2026-02', amount: 5000, totalAmount: 5000, status, dueDate: new Date('2026-01-20') } });
    }
  });
  beforeEach(() => { vi.unstubAllGlobals(); });
  afterEach(() => { vi.unstubAllGlobals(); });
  afterAll(clean);

  it('is the language the owner chose', async () => {
    const token = await signToken({ id: `${T}-s`, username: `${T}-s`, role: 'owner', tenantId: T, type: 'staff' }, '1h');
    const put = (language: string) => call(tenantRoute.PUT, '/api/tenant', { method: 'PUT', token, body: { name: T, language } });
    expect((await get(`${T}-terbit`)).tenant.language).toBe('id');
    expect((await put('fr')).status).toBe(400);
    expect((await put('en')).status).toBe(200);
    expect((await get(`${T}-terbit`)).tenant.language).toBe('en');
    expect((await call(tenantRoute.GET, '/api/tenant', { token })).json.language).toBe('en');
    expect((await call(referral.GET, `/api/public/referral/${T}-m`, { params: { resellerSlug: `${T}-m` } })).json).toMatchObject({ language: 'en', currency: 'IDR' });
  });

  it('is how to pay without a gateway, and whether there is anything to pay', async () => {
    const bill = await get(`${T}-terbit`);
    expect(bill).toMatchObject({ invoice: { isPayable: true }, tenant: { manualTransferInfo: 'BCA 123', phone: '0812-3456-7890' } });
    expect((await get(`${T}-dibatalkan`)).invoice.isPayable).toBe(false);
  });

  it('tells a paused customer from one who has not paid', async () => {
    const res = await call(lookup.GET, `/api/isolir/lookup?query=${T}-u&phone4=0001`, { headers: { 'x-forwarded-for': '192.0.2.91' } });
    expect(res.json.customer.paused).toBe(true);
  });

  it('brings a voucher buyer back to the page of the same ISP', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'xendit', xenditApiKey: 'k', lnbServerUrl: 'https://isp.example' } });
    let sent: Record<string, string> = {};
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Response.json({ id: 'x', invoice_url: 'https://pay.example/x' }); });
    const order = await call(hotspotCheckout.POST, '/api/payment/hotspot/checkout', { method: 'POST', body: { tenantId: T, packageId: `${T}-p`, phone: '081299990002' } });
    expect(order.status).toBe(200);
    expect(sent.success_redirect_url).toBe(`https://isp.example/hotspot/buy?tenant=${T}&token=${order.json.token}`);
    const id = order.json.invoiceId;
    await call(invoiceRoute.POST, `/api/public/invoice/${id}`, { method: 'POST', params: { id }, body: {} });
    expect(sent.success_redirect_url).toContain(`/hotspot/buy?tenant=${T}&token=HOT-`);
  });
});
