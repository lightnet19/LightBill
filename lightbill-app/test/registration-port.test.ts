/** An ODP port carries one drop cable: a field registration may not take a used one. */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as api from '@/app/api/field-registration/route';
import { approveRegistration } from '@/lib/field-registration-service';

vi.mock('@/lib/notification-service', async (o) => ({ ...(await o<object>()), sendDirectNotification: vi.fn(async () => ({ success: true })) }));

const T = 'tenant-port';

async function wipe() {
  for (const m of [prisma.activityLog, prisma.invoice, prisma.customerRegistration, prisma.customer, prisma.odp, prisma.package, prisma.router, prisma.staff] as unknown as { deleteMany: (a: object) => Promise<unknown> }[]) {
    await m.deleteMany({ where: { tenantId: T } });
  }
}

beforeAll(async () => {
  await wipe();
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Port', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-t`, tenantId: T, name: 'Teknisi', username: `${T}-t`, passwordHash: 'x', role: 'teknisi' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.11', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.odp.create({ data: { id: `${T}-odp`, tenantId: T, name: 'ODP-1', capacity: 8 } });
  await prisma.customer.create({ data: { id: `${T}-old`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Lama', odpId: `${T}-odp`, odpPort: 1 } });
});
afterAll(wipe);

let n = 0;
const submit = async (over: Record<string, unknown>) => {
  n++;
  return call(api.POST, '/api/field-registration', {
    token: await signToken({ id: `${T}-t`, username: `${T}-t`, role: 'teknisi', tenantId: T, type: 'staff' }, '1h'),
    body: { nameKtp: `Baru ${n}`, nickname: `baru${n}`, phone: `0877111000${n}`, address: 'Jl. A', idNumber: String(n).repeat(16), packageId: `${T}-p`, routerId: `${T}-r`, odpId: `${T}-odp`, ...over },
  });
};

describe('ODP port of a field registration', () => {
  it('refuses a used port and a port the ODP does not have', async () => {
    for (const odpPort of ['1', '9', '0', 'abc']) {
      const res = await submit({ odpPort });
      expect([odpPort, res.status]).toEqual([odpPort, 400]);
    }
  });

  it('refuses a port another pending registration is waiting for', async () => {
    expect((await submit({ odpPort: '2' })).status).toBe(201);
    const res = await submit({ odpPort: '2' });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/Port 2/);
  });

  it('takes a registration from a network without ODPs', async () => {
    const res = await submit({ odpId: '', odpPort: '' });
    expect([res.status, res.json.error]).toEqual([201, undefined]);
    expect(res.json.registration).toMatchObject({ odpId: null, odpPort: null });
  });

  it('does not put two customers on one port when it was taken before approval', async () => {
    const res = await submit({ odpPort: '3' });
    expect([res.status, res.json.error]).toEqual([201, undefined]);
    // Someone else gets the port meanwhile (a new customer: the others' data stays put).
    await prisma.customer.create({ data: { id: `${T}-late`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Menyusul', odpId: `${T}-odp`, odpPort: 3 } });
    const approved = await approveRegistration(res.json.registration.id, `${T}-t`, T);
    expect(approved.customer).toMatchObject({ odpId: `${T}-odp`, odpPort: null });
    expect(approved.customer.notes).toMatch(/Port 3/);
  });
});
