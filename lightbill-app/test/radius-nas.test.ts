/**
 * RADIUS knows a router only by its NAS address, across all ISPs. Two routers
 * with the same one cannot be told apart, so the second is refused.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import * as routers from '@/app/api/routers/route';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';

const A = 'tenant-nas-a', B = 'tenant-nas-b', NAS = '10.99.0.1';
const wipe = async () => {
  for (const model of ['activityLog', 'customer', 'package', 'router', 'staff'] as const) {
    await (prisma[model] as unknown as { deleteMany: (a: object) => Promise<unknown> }).deleteMany({ where: { tenantId: { in: [A, B] } } });
  }
  await prisma.tenant.deleteMany({ where: { id: { in: [A, B] } } });
};
beforeEach(async () => {
  await wipe();
  for (const t of [A, B]) {
    await prisma.tenant.create({ data: { id: t, name: t, slug: t } });
    await prisma.staff.create({ data: { id: `${t}-owner`, tenantId: t, name: 'o', username: `${t}-owner`, passwordHash: 'x', role: 'owner' } });
  }
});
afterAll(async () => { await wipe(); });

const save = async (tenant: string, body: Record<string, unknown>, method: 'POST' | 'PUT' = 'POST') => {
  const token = await signToken({ id: `${tenant}-owner`, username: `${tenant}-owner`, role: 'owner', tenantId: tenant, type: 'staff' }, '1h');
  return call(method === 'POST' ? routers.POST : routers.PUT, '/api/routers', { method, token, body: { name: 'R', host: '192.0.2.60', username: 'u', password: 'p', authMode: 'radius', nasIpAddress: NAS, ...body } });
};

describe('RADIUS router addresses', () => {
  it('refuses an address another RADIUS router already has, also of another ISP', async () => {
    expect((await save(A, {})).status).toBe(201);
    expect((await save(B, {})).status).toBe(409);
    expect((await save(A, { nasIpAddress: ` ${NAS} ` })).status).toBe(409);
  });

  it('works in either order', async () => {
    expect((await save(B, {})).status).toBe(201);
    expect((await save(A, {})).status).toBe(409);
  });

  it('refuses taking it over by editing, and allows saving the same router again', async () => {
    await save(A, {});
    const other = await save(B, { nasIpAddress: '10.99.0.2' });
    const id = (other.json as { id: string }).id;
    expect((await save(B, { id, nasIpAddress: NAS }, 'PUT')).status).toBe(409);
    expect((await save(B, { id, nasIpAddress: '10.99.0.2', name: 'Baru' }, 'PUT')).status).toBe(200);
  });

  it('ignores routers that do not use RADIUS', async () => {
    expect((await save(A, { authMode: 'local' })).status).toBe(201);
    expect((await save(B, {})).status).toBe(201);
  });
});
