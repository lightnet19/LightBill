/** A request that names no record must not act on whichever comes first. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import * as customers from '@/app/api/customers/route';
import * as logs from '@/app/api/logs/route';
import { call } from './helpers/request';

const T = 'tenant-missing-id';
const token = () => signToken({ id: `${T}-admin`, username: `${T}-admin`, role: 'admin', tenantId: T, type: 'staff' }, '1h');

async function wipe() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}
beforeAll(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'a', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.71', username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'c' } });
});
afterAll(wipe);

describe('deleting a customer without saying which', () => {
  it('deletes nobody', async () => {
    for (const body of [{}, { id: null }, { id: '' }, { id: { not: 'x' } }]) {
      const res = await call(customers.DELETE, '/x', { method: 'DELETE', token: await token(), body });
      expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400]);
    }
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(1);
  });
});

describe('activity log paging', () => {
  it('answers bad numbers and dates without failing', async () => {
    for (const q of ['page=-1', 'page=abc&limit=abc', 'limit=-5', 'limit=100000000']) {
      const res = await call(logs.GET, `/x?${q}`, { token: await token() });
      expect([q, res.status]).toEqual([q, 200]);
    }
    for (const q of ['startDate=zz', 'endDate=zz']) {
      const res = await call(logs.GET, `/x?${q}`, { token: await token() });
      expect([q, res.status]).toEqual([q, 400]);
    }
  });
});
