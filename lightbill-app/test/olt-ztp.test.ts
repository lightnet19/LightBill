/**
 * Zero-touch provisioning: a new ONT becomes a customer, an ONT record, a
 * PPPoE account and an OLT registration, or nothing at all, and a ZTP
 * profile can only point at the ISP's own router and package.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const sim = vi.hoisted(() => ({
  unconfigured: [] as { sn: string; ponPort: string }[],
  registered: [] as { sn: string; onuId: number; pppoeUser: string }[],
  deletedOnts: [] as string[],
  secrets: new Map<string, string>(),
  fail: '' as '' | 'router' | 'register' | 'refused',
  taken: [] as number[], // ONU IDs on the OLT that this application does not know
  factoryFails: '',
}));

vi.mock('@/lib/olt/OltClientFactory', () => ({
  getOltClient: (olt: { id: string }) => {
    if (olt.id === sim.factoryFails) throw new Error('Unsupported OLT vendor');
    return ({
    connect: async () => {},
    disconnect: async () => {},
    getUnconfiguredOnts: async () => sim.unconfigured,
    registerOnt: async (p: { sn: string; onuId: number; pppoeUser: string }, onAdded?: () => void) => {
      if (sim.fail === 'refused') throw new OltCommandError('onu', '%Error 20201: ONU type does not exist');
      if (sim.taken.includes(p.onuId)) throw new OltCommandError(`onu ${p.onuId} sn ${p.sn}`, `onu ${p.onuId} sn ${p.sn}\r\n%Error 20202: The ONU ID already exists`);
      onAdded?.();
      if (sim.fail === 'register') throw new Error('OLT menolak perintah');
      sim.registered.push({ sn: p.sn, onuId: p.onuId, pppoeUser: p.pppoeUser });
    },
    deleteOnt: async (port: string, onuId: number) => { sim.deletedOnts.push(`${port}:${onuId}`); },
    });
  },
}));
vi.mock('@/lib/mikrotik', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    createPPPoESecret: async (s: { name: string; password: string }) => {
      if (sim.fail === 'router') return false;
      sim.secrets.set(s.name, s.password);
      return true;
    },
    deletePPPoESecret: async (name: string) => { sim.secrets.delete(name); return true; },
  }),
}));
vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  sendWhatsAppMessage: vi.fn(async () => true),
}));

import prisma from '@/lib/prisma';
import { OltCommandError } from '@/lib/olt/cli';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { TEST_CRON_SECRET } from './setup/constants';
import { FX } from './setup/fixtures';
import * as ztpCron from '@/app/api/cron/olt-ztp/route';
import * as ztpProfile from '@/app/api/olt/[oltId]/ztp/route';

const T = 'tenant-ztp';
const OLT = `${T}-olt`;

async function reset() {
  await prisma.ontDevice.deleteMany({ where: { oltId: OLT } });
  await prisma.oltZtpProfile.deleteMany({ where: { tenantId: T } });
  await prisma.oltDevice.deleteMany({ where: { tenantId: T } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
}

beforeEach(async () => {
  await reset();
  sim.unconfigured = [];
  sim.registered = [];
  sim.deletedOnts = [];
  sim.secrets.clear();
  sim.fail = '';
  sim.taken = [];
  sim.factoryFails = '';
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP ZTP', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R-ZTP', host: '192.0.2.60', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Paket ZTP', price: 1, speed: '10M', profileName: 'ztp-10m' } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'Admin', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  await prisma.oltDevice.create({ data: { id: OLT, tenantId: T, name: 'OLT-ZTP', vendor: 'zte', host: '192.0.2.61', username: 'u', password: 'p' } });
  await prisma.oltZtpProfile.create({ data: { tenantId: T, oltId: OLT, ponPort: 'ALL', routerId: `${T}-r`, packageId: `${T}-p` } });
});
afterAll(reset);

const run = () => call(ztpCron.POST, '/api/cron/olt-ztp', { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });

describe('ZTP provisioning', () => {
  it('turns a new ONT into a customer, ONT record, PPPoE account and OLT registration', async () => {
    sim.unconfigured = [{ sn: 'ZTEGC0FFEE01', ponPort: '1/1/1' }];
    expect((await run()).status).toBe(200);
    const c = await prisma.customer.findFirst({ where: { tenantId: T } });
    expect(c).toMatchObject({ pppoeUser: 'ztp_ztegc0ffee01', status: 'pending_ztp', routerId: `${T}-r` });
    expect(await prisma.ontDevice.findFirst({ where: { oltId: OLT } })).toMatchObject({ sn: 'ZTEGC0FFEE01', onuId: 1, customerId: c!.id });
    expect(sim.secrets.get('ztp_ztegc0ffee01')).toBe(c!.pppoePass);
    expect(c!.pppoePass).toMatch(/^[a-z2-9]{10}$/);
    expect(sim.registered).toEqual([{ sn: 'ZTEGC0FFEE01', onuId: 1, pppoeUser: 'ztp_ztegc0ffee01' }]);
  });

  it('uses the first free ONU ID on the port and skips ONTs already known', async () => {
    const other = await prisma.customer.create({ data: { tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Lama', status: 'active' } });
    await prisma.ontDevice.create({ data: { oltId: OLT, customerId: other.id, sn: 'OLD1', ponPort: '1/1/1', onuId: 1 } });
    sim.unconfigured = [{ sn: 'OLD1', ponPort: '1/1/1' }, { sn: 'NEW2', ponPort: '1/1/1' }];
    await run();
    expect(sim.registered.map((r) => [r.sn, r.onuId])).toEqual([['NEW2', 2]]);
  });

  it.each(['router', 'register'] as const)('leaves nothing behind when the %s step fails', async (step) => {
    sim.fail = step;
    sim.unconfigured = [{ sn: 'FAIL1', ponPort: '1/1/2' }];
    await run();
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(0);
    expect(await prisma.ontDevice.count({ where: { oltId: OLT } })).toBe(0);
    expect(sim.secrets.size).toBe(0);
    // A registration that failed halfway is removed from the OLT too.
    expect(sim.deletedOnts).toEqual(step === 'register' ? ['1/1/2:1'] : []);
  });

  it('never removes an ONU it did not add, and takes the next number when one is in use on the OLT', async () => {
    sim.unconfigured = [{ sn: 'NEW3', ponPort: '1/1/1' }];
    sim.fail = 'refused';
    await run();
    expect(sim.deletedOnts).toEqual([]);
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(0);

    sim.fail = '';
    sim.taken = [1, 2];
    await run();
    expect(sim.deletedOnts).toEqual([]);
    expect(sim.registered.map((r) => r.onuId)).toEqual([3]);
    expect(await prisma.ontDevice.findFirst({ where: { oltId: OLT } })).toMatchObject({ sn: 'NEW3', onuId: 3 });
  });

  it('goes on with the other OLTs when one has unusable settings', async () => {
    await prisma.oltDevice.create({ data: { id: `${T}-olt0`, tenantId: T, name: 'A-rusak', vendor: 'lain', host: '192.0.2.62', username: 'u', password: 'p', createdAt: new Date(0) } });
    sim.factoryFails = `${T}-olt0`;
    sim.unconfigured = [{ sn: 'NEW4', ponPort: '1/1/1' }];
    expect((await run()).status).toBe(200);
    expect(sim.registered.map((r) => r.sn)).toContain('NEW4');
  });

  it('skips a full PON port instead of trying ONU ID 129', async () => {
    const owner = await prisma.customer.create({ data: { tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Isi', status: 'active' } });
    await prisma.ontDevice.createMany({ data: Array.from({ length: 128 }, (_, i) => ({ oltId: OLT, sn: `F${i}`, ponPort: '1/1/3', onuId: i + 1, customerId: i === 0 ? owner.id : null })) });
    sim.unconfigured = [{ sn: 'OVER', ponPort: '1/1/3' }];
    const res = await run();
    expect(sim.registered).toHaveLength(0);
    expect(JSON.stringify(res.json.summary)).toMatch(/full/);
  });
});

describe('ZTP profile', () => {
  const save = async (body: Record<string, unknown>) =>
    call(ztpProfile.POST, `/api/olt/${OLT}/ztp`, {
      params: { oltId: OLT },
      token: await signToken({ id: `${T}-admin`, username: 'a', role: 'admin', tenantId: T, type: 'staff' }, '1h'),
      body: { ponPort: '1/1/4', vlanId: 100, ...body },
    });

  it('accepts only the ISP\'s own router and package', async () => {
    expect((await save({ routerId: FX.routerId, packageId: `${T}-p` })).status).toBe(400);
    expect((await save({ routerId: `${T}-r`, packageId: FX.packageId })).status).toBe(400);
    expect((await save({ routerId: `${T}-r`, packageId: `${T}-p` })).status).toBe(200);
  });

  it('explains that a port already has a profile instead of failing', async () => {
    const own = { routerId: `${T}-r`, packageId: `${T}-p` };
    const { profile } = (await save({ ...own, ponPort: '1/1/5' })).json;
    expect((await save({ ...own, id: profile.id, ponPort: 'ALL' })).status).toBe(409);
    expect((await save({ ...own, id: 'tidak-ada' })).status).toBe(404);
    expect((await save({ ...own, id: profile.id, ponPort: '1/1/6' })).status).toBe(200);
  });
});
