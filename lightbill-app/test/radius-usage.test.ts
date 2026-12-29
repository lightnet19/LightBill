/** Monthly RADIUS usage and the FUP limit, over sessions that last longer than a month. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const router = vi.hoisted(() => ({ queue: true, online: true, speeds: [] as string[], kicks: 0 }));
vi.mock('@/lib/mikrotik', async (original) => ({
  ...(await original<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    changeSimpleQueueSpeed: async (_: string, rate: string) => { if (!router.queue || !router.online) return false; router.speeds.push(rate); return true; },
    removePPPoEActiveConnection: async () => { if (!router.online) return false; router.kicks++; return true; },
    removeHotspotActiveConnection: async () => false,
    ping: async () => true,
    getPPPoEActiveConnections: async () => [{ id: '*1', name: 'usage-user', bytesIn: BigInt(5), bytesOut: BigInt(7) }],
  }),
}));

import prisma from '@/lib/prisma';
import { signClientToken } from '@/lib/auth-client';
import { call } from './helpers/request';
import { TEST_CRON_SECRET } from './setup/constants';
import * as acctApi from '@/app/api/radius/acct/route';
import * as authApi from '@/app/api/radius/auth/route';
import * as usageApi from '@/app/api/client/usage/route';
import * as bandwidth from '@/app/api/cron/bandwidth/route';

const T = 'tenant-usage', C = `${T}-c`, NAS = '10.98.0.1', GB = 1024 ** 3;
const wipe = async () => {
  await prisma.radiusSession.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
  await prisma.cronLock.deleteMany({ where: { name: { contains: 'bandwidth' } } });
};
const on = (iso: string) => vi.setSystemTime(new Date(iso));
const acct = (type: string, gb = 0, over: object = {}) => call(acctApi.POST, '/x', {
  body: { 'User-Name': 'usage-user', 'Acct-Session-Id': 'U-1', 'Acct-Status-Type': type, 'NAS-IP-Address': NAS, 'Calling-Station-Id': 'AA:00', 'Acct-Input-Octets': '0', 'Acct-Output-Octets': String((gb % 4) * GB), 'Acct-Output-Gigawords': String(Math.floor(gb / 4)), ...over },
});
const login = async () => (await call(authApi.POST, '/x', { body: { 'User-Name': 'usage-user', 'User-Password': 'pw', 'NAS-IP-Address': NAS } })).json['Mikrotik-Rate-Limit'];
const session = (sessionId = 'U-1') => prisma.radiusSession.findUniqueOrThrow({ where: { sessionId } });

beforeEach(async () => {
  await wipe();
  Object.assign(router, { queue: true, online: true, speeds: [], kicks: 0 });
  vi.useFakeTimers({ toFake: ['Date'] });
  on('2035-01-10T05:00:00Z');
  await prisma.tenant.create({ data: { id: T, name: T, slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.70', username: 'u', password: 'p', authMode: 'radius', nasIpAddress: NAS } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '20M/20M', profileName: 'p', fupLimit: 100, fupRateLimit: '2M/2M' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Usage', status: 'active', pppoeUser: 'usage-user', pppoePass: 'pw' } });
});
afterEach(async () => { vi.useRealTimers(); await wipe(); });

describe('a session that runs into the next month', () => {
  it('still counts towards the limit of the new month', async () => {
    await acct('Start');
    await acct('Interim-Update', 60);
    on('2035-02-01T05:00:00Z');
    await acct('Interim-Update', 61);
    on('2035-02-20T05:00:00Z');
    await acct('Interim-Update', 150); // 90 GB in February
    expect(router.speeds).toEqual([]);
    await acct('Interim-Update', 170);
    expect(router.speeds).toEqual(['2M/2M']);
    expect(await login()).toBe('2M/2M');
  });

  it('gets its speed back when the new month begins', async () => {
    await acct('Start');
    await acct('Interim-Update', 120);
    expect((await session()).isFupEnforced).toBe(true);
    on('2035-02-01T05:00:00Z');
    await acct('Interim-Update', 121);
    expect(router.speeds).toEqual(['2M/2M', '20M/20M']);
    expect((await session()).isFupEnforced).toBe(false);
  });

  it('tries again when the router did not answer at the turn of the month', async () => {
    await acct('Start');
    await acct('Interim-Update', 120);
    on('2035-02-01T05:00:00Z');
    router.online = false;
    await acct('Interim-Update', 121);
    router.online = true;
    on('2035-02-01T05:10:00Z');
    await acct('Interim-Update', 122);
    expect(router.speeds.at(-1)).toBe('20M/20M');
    expect((await session()).isFupEnforced).toBe(false);
  });

  it('does not speed up a customer who is isolated', async () => {
    await acct('Start');
    await acct('Interim-Update', 120);
    await prisma.customer.update({ where: { id: C }, data: { status: 'isolir' } });
    on('2035-02-01T05:00:00Z');
    await acct('Interim-Update', 121);
    await acct('Interim-Update', 260);
    expect(router.speeds).toEqual(['2M/2M']);
    expect(router.kicks).toBe(0);
  });
});

describe('the FUP limit', () => {
  it('disconnects once, not on every report, when the queue cannot be changed', async () => {
    router.queue = false;
    await acct('Start');
    await acct('Interim-Update', 101);
    expect(router.kicks).toBe(1);
    await acct('Stop', 101);
    expect(await login()).toBe('2M/2M');
    await acct('Start', 0, { 'Acct-Session-Id': 'U-2' });
    await acct('Interim-Update', 1, { 'Acct-Session-Id': 'U-2' });
    await acct('Interim-Update', 2, { 'Acct-Session-Id': 'U-2' });
    expect(router.kicks).toBe(1);
    expect((await session('U-2')).isFupEnforced).toBe(true);
  });

  it('is applied later when the router did not answer', async () => {
    router.online = false;
    await acct('Start');
    await acct('Interim-Update', 101);
    expect((await session()).isFupEnforced).toBe(false);
    router.online = true;
    await acct('Interim-Update', 102);
    expect(router.speeds).toEqual(['2M/2M']);
  });
});

describe('sessions whose end was never reported', () => {
  it('are closed when the same device logs in again', async () => {
    await acct('Start');
    await acct('Interim-Update', 3);
    await acct('Start', 0, { 'Acct-Session-Id': 'U-2' });
    await acct('Start', 0, { 'Acct-Session-Id': 'U-3', 'Calling-Station-Id': 'BB:00' });
    expect((await session()).status).toBe('closed');
    expect((await session('U-2')).status).toBe('active');
  });

  it('are closed when the router reports a restart', async () => {
    await acct('Start');
    const res = await call(acctApi.POST, '/x', { body: { 'Acct-Status-Type': 'Accounting-On', 'Acct-Session-Id': '0', 'NAS-IP-Address': NAS } });
    expect(res.status).toBe(200);
    expect((await session()).status).toBe('closed');
  });

  it('keep their usage when the router reuses the number', async () => {
    await acct('Start');
    await acct('Interim-Update', 60);
    await acct('Start');
    await acct('Interim-Update', 45);
    expect(router.speeds).toEqual(['2M/2M']);
  });
});

describe('a Start that the router sends again', () => {
  it('does not count the usage twice, nor open a session that has ended', async () => {
    await acct('Start');
    on('2035-01-10T05:01:00Z');
    await acct('Interim-Update', 60);
    await acct('Start', 0, { 'Acct-Delay-Time': '60' });
    await acct('Interim-Update', 61);
    expect(router.speeds).toEqual([]);
    expect(await prisma.radiusSession.count({ where: { tenantId: T } })).toBe(1);
    await acct('Stop', 61);
    on('2035-01-10T05:02:00Z');
    await acct('Start', 0, { 'Acct-Delay-Time': '120' });
    expect((await session()).status).toBe('closed');
  });
});

describe('usage shown to the customer', () => {
  const shown = async () => (await call(usageApi.GET, '/x', { token: await signClientToken(C, T) })).json;
  it('comes from RADIUS, per month, and is not counted again by the bandwidth job', async () => {
    await acct('Start');
    await acct('Interim-Update', 6, { 'Acct-Input-Octets': String(GB) });
    const res = await call(bandwidth.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
    expect(res.status).toBe(200);
    expect(await shown()).toMatchObject({ downloadGiB: 6, uploadGiB: 1, totalGiB: 7 });
    const usage = await prisma.monthlyUsage.findFirstOrThrow({ where: { customerId: C } });
    expect(usage.totalBytesIn).toBe(BigInt(6 * GB));
    on('2035-02-01T05:00:00Z');
    await acct('Interim-Update', 8, { 'Acct-Input-Octets': String(GB) });
    expect(await shown()).toMatchObject({ downloadGiB: 2, uploadGiB: 0 });
  });
});
