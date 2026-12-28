/**
 * Network crons: the NOC is told when a router goes down (after three failed
 * checks) and when it comes back from such an outage, never for a router that
 * merely had one failed check or was just added. Bandwidth usage is booked to
 * the month of the ISP's time zone.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const net = vi.hoisted(() => ({
  online: new Map<string, boolean>(),
  sessions: [] as { id: string; name: string; bytesIn: bigint; bytesOut: bigint }[],
  alerts: [] as string[],
}));
vi.mock('@/lib/mikrotik', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mikrotik')>()),
  getRouterClient: (router: { host: string }) => ({
    ping: async () => net.online.get(router.host) ?? true,
    getPPPoEActiveConnections: async () => (router.host === HOST ? net.sessions : []),
  }),
}));
vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  sendWhatsAppMessage: vi.fn(async (_tenantId: string, _phone: string, text: string) => { net.alerts.push(text); return true; }),
}));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { TEST_CRON_SECRET } from './setup/constants';
import * as pingCron from '@/app/api/cron/network-ping/route';
import * as bandwidthCron from '@/app/api/cron/bandwidth/route';
import * as clientUsage from '@/app/api/client/usage/route';
import { signClientToken } from '@/lib/auth-client';

const T = 'tenant-noc';
const HOST = '192.0.2.77';
const ROUTER = `${T}-r`;

async function reset() {
  await prisma.monthlyUsage.deleteMany({ where: { tenantId: T } });
  await prisma.customerSessionSnapshot.deleteMany({ where: { tenantId: T } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.routerPingLog.deleteMany({ where: { routerId: ROUTER } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP NOC', slug: T, phone: '081233330000' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  await prisma.router.create({ data: { id: ROUTER, tenantId: T, name: 'Router NOC', host: HOST, username: 'a', password: 'b' } });
}

const runPing = () => call(pingCron.POST, '/api/cron/network-ping', { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
const runBandwidth = () => call(bandwidthCron.POST, '/api/cron/bandwidth', { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
const mine = () => net.alerts.filter((a) => a.includes('Router NOC'));
const down = () => mine().filter((a) => a.includes('KONEKSI PUTUS')).length;
const up = () => mine().filter((a) => a.includes('RECOVERY')).length;

async function check(online: boolean) {
  net.online.set(HOST, online);
  expect((await runPing()).status).toBe(200);
}

beforeEach(async () => {
  await reset();
  net.online.clear();
  net.sessions = [];
  net.alerts = [];
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await reset();
  await prisma.router.deleteMany({ where: { tenantId: T } });
});

describe('router down / recovery alerts', () => {
  it('a newly added router coming online is not a "recovery"', async () => {
    await check(true);
    expect(up()).toBe(0);
  });

  it('one failed check is neither an outage nor a recovery', async () => {
    await check(true);
    await check(false);
    await check(true);
    expect([down(), up()]).toEqual([0, 0]);
  });

  it('three failed checks alert once; coming back alerts once', async () => {
    await check(true);
    for (let i = 0; i < 5; i++) await check(false);
    expect(down()).toBe(1);
    await check(true);
    await check(true);
    expect(up()).toBe(1);
  });

  it('the bandwidth cron marking the router offline once does not cause a recovery alert', async () => {
    await check(true);
    net.online.set(HOST, false);
    await runBandwidth();
    await check(true);
    expect(up()).toBe(0);
  });
});

describe('bandwidth usage', () => {
  it('is booked to the WIB month: 1 January 01:00 WIB counts for January', async () => {
    await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: ROUTER, packageId: `${T}-p`, name: 'C', pppoeUser: 'noc-user', status: 'active' } });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-12-31T18:00:00Z')); // 1 January 2031, 01:00 WIB
    net.sessions = [{ id: '*1', name: 'noc-user', bytesIn: BigInt(1000), bytesOut: BigInt(5000) }];
    expect((await runBandwidth()).status).toBe(200);
    const usage = await prisma.monthlyUsage.findMany({ where: { tenantId: T } });
    expect(usage.map((u) => [u.year, u.month, Number(u.totalBytesIn), Number(u.totalBytesOut)])).toEqual([[2031, 1, 5000, 1000]]);
    // ...and the customer portal reads the same month.
    const res = await call(clientUsage.GET, '/api/client/usage', { token: await signClientToken(`${T}-c`, T) });
    expect(res.json).toMatchObject({ year: 2031, month: 1 });
  });
});
