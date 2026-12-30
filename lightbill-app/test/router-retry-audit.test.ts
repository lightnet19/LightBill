/**
 * Fourth bug audit: account changes a router missed, billing days the server
 * missed, partner deposits and referrals, RADIUS session ids, and staff tools
 * that never worked (manual ping, activity log filter).
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';

const ros = vi.hoisted(() => ({
  online: true,
  accounts: new Map<string, { name?: string; profile?: string; password?: string }>(),
  vouchers: [] as Record<string, unknown>[],
}));
vi.mock('@/lib/mikrotik', async (original) => ({
  ...(await original<typeof import('@/lib/mikrotik')>()),
  getRouterClient: (router: { tenantId: string }) => {
    const up = () => { if (!ros.online) throw new Error('router offline'); };
    return {
      ping: async () => router.tenantId !== 'tenant-rra' || ros.online,
      updatePPPoESecret: async (name: string, f: object) => {
        up();
        if (!ros.accounts.has(name)) return false;
        ros.accounts.set(name, { ...ros.accounts.get(name), ...f });
        return true;
      },
      createPPPoESecret: async (f: { name: string }) => { up(); ros.accounts.set(f.name, f); return true; },
      removePPPoEActiveConnection: async () => { up(); return true; },
      createHotspotUser: async (u: Record<string, unknown>) => { ros.vouchers.push(u); return true; },
      getInterfaceTraffic: async () => ({ rx: 1, tx: 1 }),
      getPPPoEActiveConnections: async () => [],
    };
  },
}));
vi.mock('@/lib/whatsapp-engine', async (original) => ({
  ...(await original<typeof import('@/lib/whatsapp-engine')>()),
  sendWhatsAppMessage: async () => true,
}));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import { TEST_CRON_SECRET } from './setup/constants';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import * as monthly from '@/lib/monthly-invoice';
import * as pingCron from '@/app/api/cron/network-ping/route';
import * as invoiceCron from '@/app/api/cron/invoices/route';
import * as pingNow from '@/app/api/routers/ping/route';
import * as routerTraffic from '@/app/api/routers/[id]/traffic/route';
import * as pppoeTraffic from '@/app/api/routers/[id]/pppoe-traffic/route';
import * as logs from '@/app/api/logs/route';
import * as hotspotApi from '@/app/api/hotspot/route';
import * as mitraApi from '@/app/api/mitra/route';
import * as deposit from '@/app/api/reseller/deposit/route';
import * as resellerDash from '@/app/api/reseller/dashboard/route';
import * as slugApi from '@/app/api/reseller/referral-link/route';
import * as buy from '@/app/api/reseller/purchase-voucher/route';
import * as radiusAuth from '@/app/api/radius/auth/route';
import * as radiusAcct from '@/app/api/radius/acct/route';

const T = 'tenant-rra', C = 'cust-rra', R = 'router-rra', P = 'pkg-rra', M = 'mitra-rra', NAS = '198.51.100.44';
let admin: string, reseller: string;
// The cron jobs run for every ISP in the shared database: put the others back.
let others: { bills: { id: string; status: string }[]; customers: { id: string; status: string }[]; routers: { id: string; isOnline: boolean }[] };
const snapshot = async () => ({
  bills: await prisma.invoice.findMany({ select: { id: true, status: true } }),
  customers: await prisma.customer.findMany({ select: { id: true, status: true } }),
  routers: await prisma.router.findMany({ select: { id: true, isOnline: true } }),
});
async function restoreOthers() {
  await prisma.invoice.deleteMany({ where: { id: { notIn: others.bills.map((i) => i.id) } } });
  for (const { id, status } of others.bills) await prisma.invoice.updateMany({ where: { id }, data: { status } });
  for (const { id, status } of others.customers) await prisma.customer.updateMany({ where: { id }, data: { status } });
  for (const { id, isOnline } of others.routers) await prisma.router.updateMany({ where: { id }, data: { isOnline } });
  await prisma.routerPingLog.deleteMany({ where: { routerId: { in: others.routers.map((x) => x.id) }, createdAt: { gte: startedAt } } });
}
let startedAt: Date;
const cron = { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } };
const customer = (id: string, over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id, tenantId: T, routerId: R, packageId: P, name: id, pppoeUser: id, pppoePass: 'rahasia', status: 'active', installDate: new Date('2030-01-01'), ...over },
});
const pending = async (id = C) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).routerSyncPending;

async function wipe() {
  const where = { tenantId: T };
  await prisma.radiusSession.deleteMany({ where });
  await prisma.customerRegistration.deleteMany({ where });
  await prisma.invoice.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.voucherBatch.deleteMany({ where });
  await prisma.mitra.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
  await prisma.cronLock.deleteMany({ where: { name: { startsWith: 'cron:' } } });
}

beforeEach(async () => {
  ros.online = true; ros.accounts.clear(); ros.vouchers = [];
  process.env.RADIUS_API_SECRET = 'radius-secret-rra';
  await wipe();
  others = await snapshot();
  startedAt = new Date();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T, phone: '081200000000' } });
  await prisma.router.create({ data: { id: R, tenantId: T, name: 'R', host: '192.0.2.44', username: 'u', password: 'p', nasIpAddress: NAS } });
  await prisma.package.create({ data: { id: P, tenantId: T, name: 'P', price: 10000, speed: '10M', profileName: 'p10', type: 'hotspot', validDays: 3 } });
  const a = await prisma.staff.create({ data: { tenantId: T, name: 'A', username: 'a', passwordHash: 'x', role: 'admin' } });
  const r = await prisma.staff.create({ data: { tenantId: T, name: 'M', username: 'm', passwordHash: 'x', role: 'reseller' } });
  await prisma.mitra.create({ data: { id: M, tenantId: T, name: 'Mitra', staffId: r.id, slug: 'mitra-rra', balance: 100000 } });
  const token = (s: { id: string; role: string }) => signToken({ id: s.id, username: s.id, role: s.role, tenantId: T, tenantSlug: T, type: 'staff' }, '1h');
  admin = await token(a); reseller = await token(r);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await wipe();
  await restoreOthers();
});
afterAll(async () => { delete process.env.RADIUS_API_SECRET; await wipe(); });

describe('account changes while the router is offline', () => {
  it('a customer who paid is reconnected once the router is back', async () => {
    await customer(C, { status: 'isolir' });
    ros.accounts.set(C, { profile: 'isolir', password: 'lama' });
    const inv = await prisma.invoice.create({ data: { tenantId: T, customerId: C, period: '2030-02', amount: 1000, status: 'jatuh_tempo', dueDate: new Date('2030-02-10') } });
    ros.online = false;
    await settleInvoices({ tenantId: T, invoiceIds: [inv.id], source: 'manual', method: 'tunai' });
    expect(await pending()).toBe('state');
    await call(pingCron.POST, '/api/cron/network-ping', cron);
    expect(ros.accounts.get(C)?.profile).toBe('isolir');
    ros.online = true;
    await call(pingCron.POST, '/api/cron/network-ping', cron);
    // The password on the router is left alone.
    expect(ros.accounts.get(C)).toMatchObject({ profile: 'p10', password: 'lama' });
    expect(await pending()).toBeNull();
    expect(await prisma.activityLog.count({ where: { tenantId: T, action: 'router_sync_retry' } })).toBe(1);
  });

  it('an overdue customer is isolated later, and a missing account is still created', async () => {
    await customer(C);
    await customer('new-rra', { routerSyncPending: 'full' });
    ros.accounts.set(C, { profile: 'p10' });
    await prisma.invoice.create({ data: { tenantId: T, customerId: C, period: '2020-02', amount: 1000, status: 'terbit', dueDate: new Date('2020-02-10') } });
    ros.online = false;
    await call(invoiceCron.POST, '/api/cron/invoices', cron);
    ros.online = true;
    await call(pingCron.POST, '/api/cron/network-ping', cron);
    expect(ros.accounts.get(C)?.profile).toBe('isolir');
    expect(ros.accounts.get('new-rra')).toMatchObject({ password: 'rahasia', profile: 'p10' });
  });
});

describe('monthly billing job', () => {
  const at = async (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
    return call(invoiceCron.POST, '/api/cron/invoices', cron);
  };
  const periods = async (id = C) => (await prisma.invoice.findMany({ where: { customerId: id }, orderBy: { period: 'asc' } })).map((i) => i.period);

  it('bills the days the server was down, once, and not deleted bills of other days', async () => {
    await customer(C, { billingDayFixed: 10 });
    await at('2031-03-08T03:00:00Z');
    await at('2031-03-13T03:00:00Z');
    expect(await periods()).toEqual(['2031-02']);
    await prisma.invoice.deleteMany({ where: { customerId: C } });
    await at('2031-03-14T03:00:00Z');
    expect(await periods()).toEqual([]);
  });

  it('one failing customer does not leave the others unbilled', async () => {
    await customer('a-rra', { billingDayFixed: 10 });
    await customer('b-rra', { billingDayFixed: 10 });
    const real = monthly.createMonthlyInvoice;
    const spy = vi.spyOn(monthly, 'createMonthlyInvoice').mockImplementation(async (c, ...rest) => {
      if (c.id === 'a-rra') throw new Error('rusak');
      return real(c, ...rest);
    });
    const res = await at('2031-03-10T03:00:00Z');
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(await periods('b-rra')).toEqual(['2031-02']);
    const log = await prisma.activityLog.findFirst({ where: { tenantId: T, action: 'cron_invoice_and_isolir' } });
    expect(log?.detail).toContain('GAGAL membuat tagihan untuk: a-rra');
  });
});

describe('partners', () => {
  const ask = () => call(deposit.POST, '/api/reseller/deposit', { token: reseller, body: { amount: 50000, senderBank: 'BCA Konfirmasi Rp 9.000.000 via', senderName: 'S' } });
  // From the route the Hotspot page loads, not only from /api/mitra.
  const list = async () => (await call(hotspotApi.GET, '/api/hotspot', { token: admin })).json.depositRequests as { id: string; amount: number }[];
  const answer = (action: string, id: string) => call(mitraApi.POST, '/api/mitra', { token: admin, body: { action, id } });
  const balance = async () => (await prisma.mitra.findUniqueOrThrow({ where: { id: M } })).balance;

  it('a reported transfer can be approved once, for the reported amount, or rejected', async () => {
    await ask();
    const [r] = await list();
    expect(r.amount).toBe(50000);
    const both = await Promise.all([answer('approve_deposit', r.id), answer('approve_deposit', r.id)]);
    expect(both.filter((x) => x.status === 200)).toHaveLength(1);
    expect(await balance()).toBe(150000);
    await ask();
    expect((await answer('reject_deposit', (await list())[0].id)).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await balance()).toBe(150000);
  });

  it('counts referred customers, also after the link is renamed', async () => {
    const c = await customer(C);
    await prisma.customerRegistration.create({
      data: { tenantId: T, nameKtp: 'x', nickname: 'x', phone: '0812', address: 'x', idNumber: '1', packageId: P, routerId: R, pppoeUser: 'x', pppoePass: 'x', status: 'approved', referralCode: 'MITRA-RRA', customerId: c.id },
    });
    const count = async () => (await call(resellerDash.GET, '/api/reseller/dashboard', { token: reseller })).json.stats.referralCount;
    expect(await count()).toBe(1);
    expect((await call(slugApi.POST, '/api/reseller/referral-link', { token: reseller, body: { slug: '---' } })).status).toBe(400);
    expect((await call(slugApi.POST, '/api/reseller/referral-link', { token: reseller, body: { slug: 'nama-baru-rra' } })).status).toBe(200);
    expect(await count()).toBe(1);
    const inv = await prisma.invoice.create({ data: { tenantId: T, customerId: C, period: '2030-02', amount: 100000, status: 'terbit', dueDate: new Date('2030-02-10') } });
    await settleInvoices({ tenantId: T, invoiceIds: [inv.id], source: 'manual', method: 'tunai' });
    expect(await balance()).toBe(110000);
  });

  it('vouchers they buy carry the package validity', async () => {
    expect((await call(buy.POST, '/api/reseller/purchase-voucher', { token: reseller, body: { routerId: R, packageId: P, name: 'B', qty: 1 } })).status).toBe(200);
    expect(ros.vouchers[0].limitUptime).toBe('3d');
  });
});

describe('RADIUS', () => {
  const headers = { authorization: `Basic ${Buffer.from('radius:radius-secret-rra').toString('base64')}` };
  const acct = (user: string, type: string, bytes: string, nas = NAS) => call(radiusAcct.POST, '/api/radius/acct', {
    headers, body: { 'User-Name': user, 'Acct-Session-Id': '81000001', 'Acct-Status-Type': type, 'NAS-IP-Address': nas, 'Acct-Input-Octets': bytes },
  });
  beforeEach(async () => { await prisma.router.update({ where: { id: R }, data: { authMode: 'radius' } }); });

  it('a session id used again after a reboot or on another router is a new session', async () => {
    await prisma.router.create({ data: { tenantId: T, name: 'R2', host: '192.0.2.45', username: 'u', password: 'p', authMode: 'radius', nasIpAddress: '198.51.100.45' } });
    await customer('a-rra'); await customer('b-rra');
    await acct('a-rra', 'Start', '0');
    await acct('a-rra', 'Stop', '500');
    expect((await acct('b-rra', 'Start', '0')).status).toBe(200);
    expect((await acct('b-rra', 'Interim-Update', '700')).status).toBe(200);
    expect((await acct('a-rra', 'Start', '0', '198.51.100.45')).status).toBe(200);
    const rows = await prisma.radiusSession.findMany({ where: { tenantId: T }, orderBy: { bytesIn: 'asc' } });
    expect(rows.map((s) => [s.customerId, Number(s.bytesIn)])).toEqual([['a-rra', 0], ['a-rra', 500], ['b-rra', 700]]);
  });

  it('a voucher without a package can log in again the same day', async () => {
    await prisma.voucherBatch.create({ data: { tenantId: T, routerId: R, name: 'B', profileName: 'p', qty: 1, price: 0, vouchers: { create: { tenantId: T, username: 'VRRA', password: 'VRRA', status: 'active' } } } });
    const login = () => call(radiusAuth.POST, '/api/radius/auth', { headers, body: { 'User-Name': 'VRRA', 'User-Password': 'VRRA', 'NAS-IP-Address': NAS, 'Calling-Station-Id': 'AA' } });
    expect((await login()).status).toBe(200);
    expect((await login()).status).toBe(200);
  });
});

describe('NOC tools', () => {
  it('staff can check their routers now, without touching the outage counter', async () => {
    const res = await call(pingNow.POST, '/api/routers/ping', { token: admin });
    expect(res.json).toMatchObject({ online: 1, total: 1 });
    expect(await prisma.routerPingLog.count({ where: { routerId: R } })).toBe(0);
    expect((await prisma.router.findUniqueOrThrow({ where: { id: R } })).isOnline).toBe(true);
  });

  it('live traffic is never stored by a shared cache', async () => {
    for (const [handler, path] of [[routerTraffic.GET, 'traffic'], [pppoeTraffic.GET, 'pppoe-traffic']] as const) {
      const res = await call(handler as never, `/api/routers/${R}/${path}`, { token: admin, params: { id: R } });
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    }
  });

  it('the activity log offers the actions that exist', async () => {
    await prisma.activityLog.create({ data: { tenantId: T, action: 'invoice_settled', detail: 'x' } });
    const res = await call(logs.GET, '/api/logs', { token: admin });
    expect(res.json.actions).toContain('invoice_settled');
  });
});
