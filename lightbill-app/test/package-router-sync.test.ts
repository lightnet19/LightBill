/** Package changes, router sync fixes and partner accounts reach what depends on them. */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as packages from '@/app/api/packages/route';
import * as staffApi from '@/app/api/staff/route';
import * as syncActions from '@/app/api/routers/[id]/sync/actions/route';
import { retryPendingAccounts } from '@/lib/router-account';

const ros = vi.hoisted(() => ({ drop: true, dropped: [] as string[], profiles: [] as string[] }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    updatePPPoESecret: async (name: string, f: { profile: string }) => { ros.profiles.push(`${name}:${f.profile}`); return true; },
    removePPPoEActiveConnection: async (name: string) => { ros.dropped.push(name); return ros.drop; },
  }),
}));

const T = 'zzpkg';
let token: string;
async function wipe() {
  const where = { tenantId: T };
  await prisma.activityLog.deleteMany({ where });
  await prisma.mitra.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.package.deleteMany({ where });
  await prisma.router.deleteMany({ where });
  await prisma.staff.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
}
beforeEach(async () => {
  await wipe();
  Object.assign(ros, { drop: true, dropped: [], profiles: [] });
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-o`, tenantId: T, name: 'o', username: `${T}-o`, passwordHash: 'x', role: 'owner' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p10' } });
  for (const [r, authMode] of [['l', 'local'], ['r', 'radius']]) {
    await prisma.router.create({ data: { id: `${T}-${r}`, tenantId: T, name: r, host: '192.0.2.9', username: 'u', password: 'p', authMode } });
    for (const [c, status, pppoeUser] of [['a', 'active', `${T}-${r}a`], ['i', 'isolir', `${T}-${r}i`], ['v', 'active', `hotspot-08${r}`], ['n', 'active', null]] as const) {
      await prisma.customer.create({ data: { id: `${T}-${r}${c}`, tenantId: T, routerId: `${T}-${r}`, packageId: `${T}-p`, name: r + c, status, pppoeUser, pppoePass: 'x' } });
    }
  }
  token = await signToken({ id: `${T}-o`, username: `${T}-o`, role: 'owner', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

const edit = (body: object) => call(packages.PUT, '/x', { method: 'PUT', token, body: { id: `${T}-p`, ...body } });
const waiting = async () => (await prisma.customer.findMany({ where: { tenantId: T, routerSyncPending: { not: null } } })).map((c) => c.name);

describe('changing a package that customers use', () => {
  it('applies a new profile to active customers on routers that hold the accounts', async () => {
    expect((await edit({ profileName: 'p20' })).json.customersToSync).toBe(1);
    expect(await waiting()).toEqual(['la']);
    expect(await retryPendingAccounts(`${T}-l`)).toBe(1);
    expect(ros).toMatchObject({ profiles: [`${T}-la:p20`], dropped: [`${T}-la`] });
    expect(await waiting()).toEqual([]);
  });

  it('applies a new speed to active customers on RADIUS routers', async () => {
    expect((await edit({ speed: '20M' })).json.customersToSync).toBe(1);
    expect(await waiting()).toEqual(['ra']);
  });

  it('leaves everyone connected when only the name or price changes', async () => {
    expect((await edit({ name: 'Baru', price: 120000, speed: '10M', profileName: 'p10' })).json.customersToSync).toBe(0);
    expect(await waiting()).toEqual([]);
  });

  it('refuses a fraction of a day, and a package that is not there', async () => {
    expect((await edit({ validDays: 1.5 })).status).toBe(400);
    expect((await edit({ id: 'tidak-ada', name: 'x' })).status).toBe(404);
  });
});

describe('the "fix" button of router sync', () => {
  const fix = () => call(syncActions.POST, '/x', { token, params: { id: `${T}-l` }, body: { action: 'fix', payload: { customerId: `${T}-li` } } });

  it('ends the running session, so an isolated customer is really isolated', async () => {
    expect((await fix()).status).toBe(200);
    expect(ros).toMatchObject({ profiles: [`${T}-li:isolir`], dropped: [`${T}-li`] });
  });

  it('says so and tries again later when the session stays', async () => {
    ros.drop = false;
    expect((await fix()).json.message).toContain('belum terputus');
    expect(await waiting()).toEqual(['li']);
  });
});

describe("a partner's login account", () => {
  it('cannot be deleted or given another role', async () => {
    await prisma.staff.create({ data: { id: `${T}-m`, tenantId: T, name: 'Mitra', username: `${T}-m`, passwordHash: 'x', role: 'reseller' } });
    await prisma.mitra.create({ data: { tenantId: T, name: 'Warung Sari', balance: 250000, staffId: `${T}-m` } });
    const removed = await call(staffApi.POST, '/x', { token, body: { action: 'delete', id: `${T}-m` } });
    expect(removed.status).toBe(409);
    expect(removed.json.error).toContain('Warung Sari');
    expect((await call(staffApi.POST, '/x', { token, body: { action: 'update', id: `${T}-m`, name: 'Mitra', username: `${T}-m`, role: 'kasir' } })).status).toBe(409);
    expect((await prisma.mitra.findFirstOrThrow({ where: { tenantId: T } })).staffId).toBe(`${T}-m`);
    expect((await call(staffApi.POST, '/x', { token, body: { action: 'update', id: `${T}-m`, name: 'Mitra', username: `${T}-m`, role: 'reseller', isActive: false } })).status).toBe(200);
  });
});
