/**
 * Second bug audit: payments that got lost, restores that crossed ISPs or
 * dropped columns, secrets shown to the wrong role, tickets nobody saw, and
 * alerts raised by a failed reading.
 */
import { classifyOnt } from '@/lib/olt/classify';
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { hashSync } from 'bcryptjs';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import { encrypt } from '@/lib/crypto';
import { getRouterClient } from '@/lib/mikrotik';
import * as mikrotik from '@/lib/mikrotik';
import * as referral from '@/lib/referral-service';
import * as oltFactory from '@/lib/olt/OltClientFactory';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import { handleWebBotReply } from '@/lib/chat-service';
import { sendTelegramMessage } from '@/lib/telegram-engine';
import { withCronLock } from '@/lib/cron-lock';
import { createBlastJob, runBlastJob, getWaEngine } from '@/lib/whatsapp-engine';
import { approveRegistration } from '@/lib/field-registration-service';
import * as verifikasi from '@/app/api/finance/verifikasi/route';
import * as hotspotCheckout from '@/app/api/payment/hotspot/checkout/route';
import * as hotspotStatus from '@/app/api/payment/hotspot/status/route';
import * as whatsapp from '@/app/api/whatsapp/route';
import * as purchase from '@/app/api/reseller/purchase-voucher/route';
import * as expenses from '@/app/api/expenses/route';
import * as restore from '@/app/api/backup/restore/route';
import * as onts from '@/app/api/olt/[oltId]/ont/route';
import * as oltRoute from '@/app/api/olt/[oltId]/route';
import * as oltHealth from '@/app/api/olt/health/route';
import * as ticketAction from '@/app/api/tickets/[id]/action/route';
import * as login from '@/app/api/auth/login/route';
import * as tenantApi from '@/app/api/tenant/route';
import * as adjust from '@/app/api/inventory/consumables/[id]/adjust/route';
import * as topology from '@/app/api/network/topology/route';
import * as setupGuide from '@/app/api/settings/setup-guide/[routerId]/route';
import * as mitraApi from '@/app/api/mitra/route';
import * as clientDashboard from '@/app/api/client/dashboard/route';
import * as clientChat from '@/app/api/client/chat/route';

const T = 'tenant-deep', O = 'tenant-deep-other';
let R: string, n = 0;
const tok = (role: string) => signToken({ id: `deep-${role}`, username: `deep-${role}`, role, tenantId: T, tenantSlug: T, type: 'staff' }, '1h');
let owner: string, admin: string, noc: string, reseller: string;
type Json = Record<string, unknown>;

const customer = (id: string, over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id, tenantId: T, routerId: R, packageId: 'pkg-deep', name: id, phone: '081277700001', pppoeUser: id, pppoePass: 'pass-deep', ...over },
});
const bill = (customerId: string, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { tenantId: T, customerId, period: '2039-01', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2039-01-31'), ...over },
});
const invoice = (id: string) => prisma.invoice.findUniqueOrThrow({ where: { id } });
const receipt = (customerId: string, over: Record<string, unknown> = {}) => prisma.manualPaymentVerification.create({
  data: { tenantId: T, customerId, imageUrl: '/x.jpg', senderPhone: '081277700001', amount: 100000, ...over },
});
const approve = (verificationId: string) => call(verifikasi.POST, '/x', { token: admin, body: { verificationId, action: 'approve' } });
const pay = (externalId: string, receivedAmount = 5000) => fulfillPayment({ externalId, gateway: 'midtrans', paymentType: 'qris', paymentToken: 'x', receivedAmount });
const hotspotNote = () => `HOTSPOT_VOUCHER:hs-deep:6281277700009:${R}`;

/** Make one Prisma call fail once. (vi.spyOn cannot restore Prisma's proxies.) */
function failOnce(model: object, method: string) {
  const m = model as Record<string, unknown>;
  const real = m[method];
  m[method] = () => { m[method] = real; return Promise.reject(new Error('db')); };
}

async function wipe() {
  const where = { tenantId: { in: [T, O] } };
  await prisma.referralReward.deleteMany({ where });
  await prisma.ticket.deleteMany({ where });
  await prisma.invoice.deleteMany({ where });
  await prisma.voucher.deleteMany({ where });
  await prisma.voucherBatch.deleteMany({ where });
  await prisma.customerRegistration.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: { in: [T, O] } } });
}

beforeEach(async () => {
  R = `router-deep-${++n}`;
  await wipe();
  await prisma.rateLimitBucket.deleteMany({});
  for (const id of [T, O]) {
    const s = id === T ? '' : '-o';
    await prisma.tenant.create({ data: { id, name: id, slug: id, phone: '081200000000', lnbServerUrl: 'https://isp.example' } });
    await prisma.router.create({ data: { id: `${R}${s}`, tenantId: id, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
    await prisma.package.create({ data: { id: `pkg-deep${s}`, tenantId: id, name: 'P', price: 100000, speed: '10M', profileName: 'p10' } });
  }
  await prisma.package.create({ data: { id: 'hs-deep', tenantId: T, name: 'H', price: 5000, speed: '5M', profileName: 'hs', type: 'hotspot' } });
  for (const role of ['owner', 'admin', 'noc', 'reseller']) {
    await prisma.staff.create({ data: { id: `deep-${role}`, tenantId: T, name: role, username: `deep-${role}`, passwordHash: 'x', role } });
  }
  await prisma.mitra.create({ data: { id: 'mitra-deep', tenantId: T, name: 'M', staffId: 'deep-reseller', balance: 100000 } });
  [owner, admin, noc, reseller] = await Promise.all(['owner', 'admin', 'noc', 'reseller'].map(tok));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(wipe);

describe('transfer receipts', () => {
  it('a receipt that names no bill pays the oldest open one', async () => {
    const c = await customer('deep-a');
    const inv = await bill(c.id);
    const v = await receipt(c.id);
    expect((await approve(v.id)).status).toBe(200);
    expect((await invoice(inv.id)).status).toBe('lunas');
  });

  it('is not approved when there is nothing to pay, or the bill was paid already', async () => {
    const c = await customer('deep-a');
    const none = await receipt(c.id);
    expect((await approve(none.id)).status).toBe(409);
    const paid = await bill(c.id, { status: 'lunas', paidDate: new Date() });
    const twice = await receipt(c.id, { invoiceId: paid.id });
    expect((await approve(twice.id)).status).toBe(409);
    const rows = await prisma.manualPaymentVerification.findMany({ where: { customerId: c.id } });
    expect(rows.map((r) => r.status)).toEqual(['pending', 'pending']);
  });

  it('goes back to the queue when settling fails', async () => {
    const c = await customer('deep-a');
    const inv = await bill(c.id);
    const v = await receipt(c.id, { invoiceId: inv.id, invoiceIds: JSON.stringify([inv.id, 'gone']) });
    expect((await approve(v.id)).status).toBe(500);
    expect((await prisma.manualPaymentVerification.findUniqueOrThrow({ where: { id: v.id } })).status).toBe('pending');
  });
});

describe('settlement', () => {
  it('a referral problem does not keep a paying customer isolated', async () => {
    const c = await customer('deep-a', { status: 'isolir' });
    const inv = await bill(c.id);
    failOnce(prisma.referralReward, 'findMany');
    await settleInvoices({ tenantId: T, invoiceIds: [inv.id], source: 'manual', method: 'tunai' }).catch(() => {});
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('active');
  });

  it('no referral discount while the programme is off', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { referralEnabled: false, referralRefereeRewardEnabled: true, referralRefereeRewardType: 'flat', referralRefereeRewardValue: 20000 } });
    await customer('deep-ref', { referralCode: 'LNB-DEEP-1' });
    const c = await customer('deep-new');
    await prisma.$transaction((tx) => referral.processReferral(tx, c.id, 'LNB-DEEP-1'));
    expect(await prisma.referralReward.count({ where: { tenantId: T } })).toBe(0);
  });
});

describe('hotspot vouchers', () => {
  it('a retried callback issues the voucher the first one could not', async () => {
    const c = await customer('hotspot-6281277700009');
    await bill(c.id, { amount: 5000, totalAmount: 5000, externalId: 'HOT-deep-1', notes: hotspotNote() });
    failOnce(prisma.voucherBatch, 'create');
    await pay('HOT-deep-1').catch(() => {});
    expect((await pay('HOT-deep-1')).success).toBe(true);
    await pay('HOT-deep-1');
    expect(await prisma.voucher.count({ where: { tenantId: T } })).toBe(1);
  });

  it('the ISP is told when the router refuses a paid voucher', async () => {
    const c = await customer('hotspot-6281277700009');
    await bill(c.id, { amount: 5000, totalAmount: 5000, externalId: 'HOT-deep-2', notes: hotspotNote() });
    const real = getRouterClient(await prisma.router.findUniqueOrThrow({ where: { id: R } }));
    vi.spyOn(mikrotik, 'getRouterClient').mockReturnValue(Object.assign(Object.create(real), { createHotspotUser: async () => false }));
    await pay('HOT-deep-2');
    expect(await prisma.activityLog.count({ where: { tenantId: T, action: 'hotspot_voucher_router_failed' } })).toBe(1);
  });

  it('the buyer still finds the voucher after the invoice got a newer order', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'midtrans', midtransServerKey: 'SB-key' } });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ token: 'snap-token-deep-0001', redirect_url: 'https://pay.example/1' })));
    const r = await call(hotspotCheckout.POST, '/x', { body: { tenantId: T, phone: '081277700009', packageId: 'hs-deep' } });
    const { token, invoiceId } = r.json as { token: string; invoiceId: string };
    const first = (await invoice(invoiceId)).externalId!;
    await prisma.invoice.update({ where: { id: invoiceId }, data: { externalId: 'INV-newer', paymentToken: 'newer' } });
    expect((await pay(first)).success).toBe(true);
    const s = await call(hotspotStatus.GET, `/x?token=${token}`);
    expect(s.json).toMatchObject({ status: 'PAID', profileName: 'hs' });
  });

  it('leaves no open bill when the gateway cannot be reached', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'xendit', xenditApiKey: 'k' } });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timeout'); }));
    const r = await call(hotspotCheckout.POST, '/x', { body: { tenantId: T, phone: '081277700009', packageId: 'hs-deep' } });
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(await prisma.invoice.count({ where: { tenantId: T } })).toBe(0);
  });

  it('a package taken off sale cannot be bought online or by a reseller', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'simulator' } });
    await prisma.package.update({ where: { id: 'hs-deep' }, data: { isActive: false } });
    expect((await call(hotspotCheckout.POST, '/x', { body: { tenantId: T, phone: '081277700009', packageId: 'hs-deep' } })).status).toBe(404);
    const r = await call(purchase.POST, '/x', { token: reseller, body: { routerId: R, packageId: 'hs-deep', qty: 1 } });
    expect(r.status).toBe(400);
    expect((await prisma.mitra.findUniqueOrThrow({ where: { id: 'mitra-deep' } })).balance).toBe(100000);
  });

  it('the WhatsApp bot sells vouchers with every gateway', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'tripay' } });
    await customer('deep-a');
    const r = await call(whatsapp.POST, '/x', { token: admin, body: { action: 'simulate_message', incomingSender: '081277700001', incomingMessage: '!beli 1' } });
    expect(JSON.stringify(r.json)).toContain('https://isp.example/invoice/');
  });
});

describe('expenses', () => {
  it('refuses amounts that are not positive whole numbers, and keeps the date on edit', async () => {
    const post = (body: Json) => call(expenses.POST, '/x', { token: admin, body });
    for (const amount of [-5000, '12abc', 0]) expect((await post({ category: 'Gaji', amount })).status).toBe(400);
    expect((await post({ category: 'Gaji', amount: 5000, date: 'kemarin' })).status).toBe(400);
    const made = await post({ category: 'Gaji', amount: '5000', date: '2020-01-02' });
    const id = (made.json as { expense: { id: string } }).expense.id;
    await post({ action: 'update', id, category: 'Gaji', amount: 6000 });
    const e = await prisma.expense.findUniqueOrThrow({ where: { id } });
    expect([e.amount, e.date.toISOString().slice(0, 10)]).toEqual([6000, '2020-01-02']);
  });
});

describe('backup restore', () => {
  const run = (name: string, rows: Record<string, string>[], fields: Record<string, string> = {}) => {
    const cols = Object.keys(rows[0]);
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n');
    const f = new FormData();
    f.set('file', new File([csv], name));
    f.set('mode', 'overwrite');
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return call(restore.POST, '/x', { token: owner, form: f });
  };
  const row = (over: Record<string, string> = {}) => ({ id: 'deep-r', routerId: R, packageId: 'pkg-deep', name: 'Restored', pppoeUser: 'deep-r', status: 'active', ...over });

  it('cannot take over or link to records of another ISP', async () => {
    await customer('deep-foreign', { tenantId: O, routerId: `${R}-o`, packageId: 'pkg-deep-o' });
    expect((await run('customers.csv', [row({ id: 'deep-foreign', pppoeUser: 'x1' })])).status).toBe(409);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 'deep-foreign' } })).tenantId).toBe(O);
    expect((await run('customers.csv', [row({ routerId: `${R}-o` })])).status).toBe(409);
    const inv = { id: 'deep-inv', customerId: 'deep-foreign', period: '2039-02', amount: '1', dueDate: '2039-02-01' };
    expect((await run('invoices.csv', [inv])).status).toBe(409);
    expect(await prisma.invoice.count({ where: { id: 'deep-inv' } })).toBe(0);
  });

  it('keeps every exported column, and the portal password that is not exported', async () => {
    await customer('deep-r', { portalPassword: 'hash' });
    await customer('deep-a');
    await run('customers.csv', [row({ email: 'a@b.c', idNumber: '3509', billingMode: 'CYCLE', billingDayFixed: '9', referralCode: 'LNB-R-1', referredById: 'deep-a' })]);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: 'deep-r' } })).toMatchObject({
      email: 'a@b.c', idNumber: '3509', billingMode: 'CYCLE', billingDayFixed: 9, referralCode: 'LNB-R-1', referredById: 'deep-a', portalPassword: 'hash',
    });
    await run('routers.csv', [{ id: R, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation', authMode: 'radius', radiusSecret: 'sec', syncToken: 'tok', coaPort: '3700' }]);
    expect(await prisma.router.findUniqueOrThrow({ where: { id: R } })).toMatchObject({ authMode: 'radius', radiusSecret: 'sec', syncToken: 'tok', coaPort: 3700 });
  });

  it('a reset blocked by other records says so and changes nothing', async () => {
    const c = await customer('deep-r');
    await prisma.ticket.create({ data: { tenantId: T, customerId: c.id, subject: 's' } });
    const r = await run('customers.csv', [row()], { mode: 'reset', confirm: T });
    expect(r.status).toBe(409);
    expect((r.json as { error: string }).error).toContain('Timpa');
    expect(await prisma.customer.count({ where: { id: c.id } })).toBe(1);
  });

  it('drafts for new customers include tax and skip those who are not billed', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { enablePPN: true, ppnRate: 11, ppnType: 'exclusive' } });
    await run('customers.csv', [row(), row({ id: 'deep-off', pppoeUser: 'deep-off', status: 'nonaktif' })], { mode: 'add', autoInvoice: 'true' });
    const made = await prisma.invoice.findMany({ where: { tenantId: T } });
    expect(made.map((i) => [i.customerId, i.status, i.totalAmount])).toEqual([['deep-r', 'draft', 111000]]);
    expect(made[0].periodKey).toBe(made[0].period);
  });
});

describe('OLT', () => {
  const makeOlt = async () => {
    await prisma.oltDevice.create({ data: { id: 'olt-deep', tenantId: T, name: 'OLT', vendor: 'zte', host: '192.0.2.8', username: encrypt('olt-user'), password: encrypt('olt-secret') } });
    const c = await customer('deep-a', { portalPassword: 'portal-hash' });
    await prisma.ontDevice.create({ data: { id: 'ont-deep', oltId: 'olt-deep', customerId: c.id, sn: 'ZTEG00000001', ponPort: '1/1/1', onuId: 1, status: 'online', rxPower: -30, lastAlertLevel: 'critical' } });
  };
  const ont = () => prisma.ontDevice.findUniqueOrThrow({ where: { id: 'ont-deep' } });
  const poll = (getOntStatus: () => Promise<unknown>) => {
    vi.spyOn(oltFactory, 'getOltClient').mockReturnValue({ connect: async () => {}, disconnect: async () => {}, getOntStatus } as never);
    return call(oltHealth.POST, '/x', { method: 'POST', token: admin });
  };

  it('shows neither portal hashes nor device passwords to a role without that right', async () => {
    await makeOlt();
    const list = JSON.stringify((await call(onts.GET, '/x', { token: noc, params: { oltId: 'olt-deep' } })).json);
    expect(list).toContain('ZTEG00000001');
    expect(list).not.toContain('portal-hash');
    const put = await call(oltRoute.PUT, '/x', { method: 'PUT', token: noc, params: { oltId: 'olt-deep' }, body: { name: 'OLT', vendor: 'zte', host: '192.0.2.8' } });
    expect(put.status).toBe(200);
    expect(JSON.stringify(put.json)).not.toContain('olt-secret');
  });

  it('a failed reading is not an outage and a missing one is not a recovery', async () => {
    await makeOlt();
    await poll(async () => { throw new Error('timeout'); });
    expect(await ont()).toMatchObject({ status: 'online', lastAlertLevel: 'critical' });
    await poll(async () => ({ status: 'online', rxPower: null, txPower: null, uptime: null }));
    expect((await ont()).lastAlertLevel).toBe('critical');
    await poll(async () => ({ status: 'offline', rxPower: null, txPower: null, uptime: null }));
    expect((await ont()).lastAlertLevel).toBe('offline');
  });
});

describe('ONT rating', () => {
  it('does not call an online modem offline only because the optical reading is missing', () => {
    expect(classifyOnt('online', null, -26, -28)).toBe('online');
    for (const status of ['offline', 'los', null, undefined]) expect(classifyOnt(status, null, -26, -28)).toBe('offline');
  });
});

describe('tickets', () => {
  it('a fault reported to the chat bot is an ordinary open ticket', async () => {
    const c = await customer('deep-a');
    const conv = await prisma.chatConversation.create({ data: { tenantId: T, customerId: c.id, channel: 'web' } });
    await handleWebBotReply(T, c.id, conv.id, '4');
    const t = await prisma.ticket.findFirstOrThrow({ where: { customerId: c.id }, include: { messages: true } });
    expect(t).toMatchObject({ status: 'OPEN', priority: 'NORMAL', category: 'GANGGUAN' });
    expect(t.messages).toHaveLength(1);
  });

  it('reopening a resolved ticket clears its resolution time', async () => {
    const c = await customer('deep-a');
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: c.id, subject: 's', status: 'RESOLVED', resolvedAt: new Date() } });
    await call(ticketAction.POST, '/x', { token: admin, params: { id: t.id }, body: { action: 'CLAIM' } });
    expect(await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: 'IN_PROGRESS', resolvedAt: null });
  });

  it('customers cannot make the staff page load an address of their choice', async () => {
    const c = await customer('deep-a');
    const token = await signClientToken(c.id, T);
    await call(clientChat.POST, '/x', { token, body: { content: 'https://evil.example/x.png', contentType: 'image' } });
    const m = await prisma.chatMessage.findFirst({ where: { conversation: { customerId: c.id }, senderType: 'customer' } });
    expect(m?.contentType).toBe('text');
  });
});

describe('messaging', () => {
  it('a blast waits when WhatsApp is disconnected', async () => {
    const waEngine = getWaEngine(T);
    const before = { gatewayMode: waEngine.gatewayMode, status: waEngine.status, sock: waEngine.sock, blastJob: waEngine.blastJob, settingsLoaded: waEngine.settingsLoaded };
    try {
      Object.assign(waEngine, { gatewayMode: 'local', status: 'disconnected', sock: null, blastJob: null, settingsLoaded: true });
      const queue = [1, 2].map((i) => ({ phone: `08127770000${i}`, message: 'm' }));
      const job = createBlastJob({ tenantId: T, cohort: 'x', queue, config: { minDelayMs: 0, maxDelayMs: 0 } });
      await runBlastJob(T);
      expect(job).toMatchObject({ status: 'paused', failedCount: 0, processedIndex: 0 });
    } finally {
      Object.assign(waEngine, before);
    }
  });

  it('Telegram text with an unpaired underscore is still delivered', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { telegramBotToken: '1:abc' } });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) =>
      JSON.parse(String(init.body)).parse_mode ? Response.json({ ok: false }, { status: 400 }) : Response.json({ ok: true })));
    expect(await sendTelegramMessage(T, '1', 'user budi_rumah')).toBe(true);
  });
});

describe('login, jobs and settings', () => {
  it('the password decides between two ISPs with the same username, whatever the case', async () => {
    for (const [id, tenantId, pw] of [['deep-l1', T, 'password-satu'], ['deep-l2', O, 'password-dua']]) {
      await prisma.staff.create({ data: { id, tenantId, name: id, username: 'deepkasir', passwordHash: hashSync(pw, 4), role: 'kasir' } });
    }
    const go = (username: string, password: string) => call(login.POST, '/x', { body: { username, password } });
    expect((await go('deepkasir', 'password-satu')).status).toBe(200);
    expect((await go('deepkasir', 'password-dua')).status).toBe(200);
    expect((await go('DeepKasir', 'password-dua')).status).toBe(200);
    expect((await go('deepkasir', 'salah-semua')).status).toBe(401);
  });

  it('a run that overstayed does not release the lock of its successor', async () => {
    await withCronLock('deep-lock', 1, async () => {
      await new Promise((r) => setTimeout(r, 10));
      await prisma.cronLock.updateMany({ where: { name: 'deep-lock' }, data: { lockedUntil: new Date(Date.now() + 60_000) } });
    });
    expect((await withCronLock('deep-lock', 1000, async () => 1)).ran).toBe(false);
    await prisma.cronLock.deleteMany({ where: { name: 'deep-lock' } });
  });

  it('approval creates no router account when RADIUS holds the accounts', async () => {
    await prisma.router.update({ where: { id: R }, data: { authMode: 'radius' } });
    const real = getRouterClient(await prisma.router.findUniqueOrThrow({ where: { id: R } }));
    const create = vi.fn(async () => true);
    vi.spyOn(mikrotik, 'getRouterClient').mockReturnValue(Object.assign(Object.create(real), { createPPPoESecret: create }));
    const reg = await prisma.customerRegistration.create({ data: {
      tenantId: T, submittedBy: 'deep-admin', nameKtp: 'Reg', nickname: 'reg', phone: '081277700005', address: 'a', idNumber: '3509000000000001',
      packageId: 'pkg-deep', routerId: R, pppoeUser: 'deep-reg', pppoePass: 'pass-reg', status: 'pending',
    } });
    expect((await approveRegistration(reg.id, 'deep-admin', T)).routerProvisioned).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses settings that would produce negative bills', async () => {
    const put = (body: Json) => call(tenantApi.PUT, '/x', { method: 'PUT', token: owner, body });
    for (const body of [{ ppnRate: -11 }, { ppnRate: 150 }, { adminFeeValue: -1 }, { oltHistoryRetentionDays: -5 }, { name: ' ' }]) {
      expect((await put(body)).status).toBe(400);
    }
    expect((await put({ ppnRate: 11, oltAlertAdminPhones: null })).status).toBe(200);
  });

  it('the topology page gets no portal hashes', async () => {
    await customer('deep-a', { portalPassword: 'portal-hash' });
    const text = JSON.stringify((await call(topology.GET, '/x', { token: noc })).json);
    expect(text).toContain('deep-a');
    expect(text).not.toContain('portal-hash');
  });

  it('the isolation proxy lets customers reach the own domain of the ISP', async () => {
    const r = await call(setupGuide.GET, '/x', { token: owner, params: { routerId: R } });
    expect(JSON.stringify(r.json)).toContain('dst-host=\\"isp.example\\"');
  });

  it('a partner that cannot be saved leaves no login account behind', async () => {
    const r = await call(mitraApi.POST, '/x', { token: owner, body: { action: 'create', name: 'Mitra X', username: 'DeepMitra', address: { not: 'text' } } });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.staff.count({ where: { tenantId: T, username: { in: ['DeepMitra', 'deepmitra'] } } })).toBe(0);
  });

  it('customers do not see drafts', async () => {
    const c = await customer('deep-a');
    await bill(c.id, { status: 'draft', notes: 'catatan-internal' });
    const r = await call(clientDashboard.GET, '/x', { token: await signClientToken(c.id, T) });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.json)).not.toContain('catatan-internal');
  });

  it('two stock adjustments at once both count', async () => {
    const s = await prisma.consumableStock.create({ data: { tenantId: T, category: 'KABEL', name: 'Dropcore', quantity: 10, unit: 'm', minStockLevel: 0 } });
    const go = (quantityChange: number) => call(adjust.POST, '/x', { token: admin, params: { id: s.id }, body: { quantityChange } });
    await Promise.all([go(-3), go(-3), go(-3)]);
    expect((await prisma.consumableStock.findUniqueOrThrow({ where: { id: s.id } })).quantity).toBe(1);
    expect((await go(-3)).status).toBe(400);
  });
});
