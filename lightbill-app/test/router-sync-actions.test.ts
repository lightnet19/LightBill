/**
 * Router sync actions: an imported account keeps its real password and the
 * ISP's own package, and a billed customer's account is not deleted from the
 * router behind billing's back.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const ros = vi.hoisted(() => ({ secrets: [] as { name: string; password: string; disabled?: boolean; profile?: string }[], deleted: [] as string[] }));
vi.mock('@/lib/mikrotik', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    getPPPoESecrets: async () => ros.secrets,
    deletePPPoESecret: async (name: string) => { ros.deleted.push(name); return true; },
  }),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';
import * as actions from '@/app/api/routers/[id]/sync/actions/route';

const T = 'tenant-sync';
const R = `${T}-r`;

async function reset() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
}
beforeEach(async () => {
  await reset();
  ros.secrets = [{ name: 'budi-rumah', password: 'RahasiaAsli9' }];
  ros.deleted = [];
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Sync', slug: T } });
  await prisma.router.create({ data: { id: R, tenantId: T, name: 'R', host: '192.0.2.80', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'Admin', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
});
afterAll(reset);

const act = async (action: string, payload: Record<string, unknown>) =>
  call(actions.POST, `/api/routers/${R}/sync/actions`, {
    params: { id: R },
    token: await signToken({ id: `${T}-admin`, username: 'a', role: 'admin', tenantId: T, type: 'staff' }, '1h'),
    body: { action, payload },
  });

describe('import from router', () => {
  it('stores the router\'s real password when none is given, never "12345"', async () => {
    const res = await act('import', { username: 'budi-rumah', name: 'Budi', packageId: `${T}-p` });
    expect(res.status).toBe(200);
    expect((await prisma.customer.findFirst({ where: { tenantId: T } }))!.pppoePass).toBe('RahasiaAsli9');
  });

  it('takes over whether the account is switched off or isolated on the router', async () => {
    ros.secrets = [{ name: 'mati', password: 'x1', disabled: true }, { name: 'terisolir', password: 'x2', profile: 'isolir' }];
    for (const name of ['mati', 'terisolir']) expect((await act('import', { username: name, password: 'x', name, packageId: `${T}-p` })).status).toBe(200);
    const rows = await prisma.customer.findMany({ where: { tenantId: T }, select: { name: true, status: true }, orderBy: { name: 'asc' } });
    expect(rows).toEqual([{ name: 'mati', status: 'nonaktif' }, { name: 'terisolir', status: 'isolir' }]);
  });

  it('refuses an account the router does not have', async () => {
    expect((await act('import', { username: 'tidak-ada', name: 'X', packageId: `${T}-p` })).status).toBe(404);
  });

  it('refuses another ISP\'s package', async () => {
    expect((await act('import', { username: 'budi-rumah', name: 'Budi', packageId: FX.packageId })).status).toBe(400);
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(0);
  });
});

describe('delete on router', () => {
  it('does not delete the account of a billed customer', async () => {
    await prisma.customer.create({ data: { tenantId: T, routerId: R, packageId: `${T}-p`, name: 'Budi', pppoeUser: 'budi-rumah', status: 'active' } });
    expect((await act('delete_mk', { username: 'budi-rumah' })).status).toBe(409);
    expect(ros.deleted).toEqual([]);
  });

  it('deletes a stray account nobody is billed for', async () => {
    expect((await act('delete_mk', { username: 'sisa-lama' })).status).toBe(200);
    expect(ros.deleted).toEqual(['sisa-lama']);
  });
});
