/** An ODP cannot lose ports that are in use, and a new manual bill is not born overdue. */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import * as odpApi from '@/app/api/network/odp/route';
import * as customers from '@/app/api/customers/route';
import { manualDueDate } from '@/lib/api';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';

const T = 'tenant-odp-ports';
let token: string;

async function wipe() {
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.odp.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.odp.create({ data: { id: `${T}-odp`, tenantId: T, name: 'ODP-A', capacity: 8 } });
  await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Sari', odpId: `${T}-odp`, odpPort: 6 } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'a', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  token = await signToken({ id: `${T}-admin`, username: `${T}-admin`, role: 'admin', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

const post = (handler: typeof customers.POST | typeof odpApi.POST, url: string, body: object) => call(handler as typeof customers.POST, url, { method: 'POST', token, body });

describe('ODP ports', () => {
  it('cannot be reduced below a port in use', async () => {
    const res = await post(odpApi.POST, '/api/network/odp', { action: 'update', id: `${T}-odp`, name: 'ODP-A', capacity: 4 });
    expect([res.status, res.json.error]).toEqual([400, 'Port 6 masih dipakai pelanggan. Pindahkan dulu, atau isi kapasitas minimal 6.']);
    const fine = await post(odpApi.POST, '/api/network/odp', { action: 'update', id: `${T}-odp`, name: 'ODP-A', capacity: 6 });
    expect(fine.status).toBe(200);
  });

  it('cannot be assigned beyond the capacity', async () => {
    const res = await post(customers.POST, '/api/customers', { action: 'assign_port', customerId: `${T}-c`, odpId: `${T}-odp`, odpPort: 12 });
    expect([res.status, res.json.error]).toEqual([400, 'Port ODP harus 1 sampai 8.']);
    expect((await prisma.customer.findUnique({ where: { id: `${T}-c` } }))?.odpPort).toBe(6);
  });
});

describe('due date suggested for a manual bill', () => {
  it('is the 20th while that is still ahead', () => {
    expect(manualDueDate(new Date(2030, 0, 5))).toBe('2030-01-20');
  });
  it('is a week ahead once the 20th has come', () => {
    expect(manualDueDate(new Date(2030, 0, 20))).toBe('2030-01-27');
    expect(manualDueDate(new Date(2030, 11, 29))).toBe('2031-01-05');
  });
});
