/** Saving a form that nobody changed must neither fail nor change what bills depend on. */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import * as customers from '@/app/api/customers/route';
import * as tenant from '@/app/api/tenant/route';

const T = 'tenant-edit';
let admin: string;

async function wipe() {
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.router.create({ data: { id: 'router-edit', tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: 'pkg-edit', tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  for (const role of ['owner', 'admin']) await prisma.staff.create({ data: { id: `edit-${role}`, tenantId: T, name: role, username: `edit-${role}`, passwordHash: 'x', role } });
  admin = await signToken({ id: 'edit-admin', username: 'edit-admin', role: 'admin', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

/** An imported subscriber: in service, but with no activation date recorded. */
const imported = (status = 'active') => prisma.customer.create({
  data: { id: 'cust-edit', tenantId: T, routerId: 'router-edit', packageId: 'pkg-edit', name: 'Impor', status, billingMode: 'CYCLE', installDate: new Date('2030-01-05') },
});
const save = async (over: Record<string, unknown>) => {
  const r = await call(customers.PUT, '/x', { method: 'PUT', token: admin, body: { id: 'cust-edit', name: 'Impor', activatedAt: '', ...over } });
  expect(r.status).toBe(200);
  return (await prisma.customer.findUniqueOrThrow({ where: { id: 'cust-edit' } })).activatedAt;
};

describe('editing a customer who has no activation date', () => {
  it('does not move the billing day to today', async () => {
    await imported();
    expect(await save({ status: 'active' })).toBeNull();
  });

  it('does not either when the edit lifts an isolation', async () => {
    await imported('isolir');
    expect(await save({ status: 'active' })).toBeNull();
  });

  it('records the date when an inactive customer is activated', async () => {
    await imported('nonaktif');
    expect(await save({ status: 'active' })).toBeInstanceOf(Date);
  });
});

describe('ISP settings saved by an admin while an owner exists', () => {
  const load = async () => (await call(tenant.GET, '/x', { token: admin })).json;
  const put = (body: Record<string, unknown>) => call(tenant.PUT, '/x', { method: 'PUT', token: admin, body });

  it('accepts the form sent back as it was loaded, plus a changed address', async () => {
    const r = await put({ ...(await load()), address: 'Jl. Baru 1' });
    expect(r.status).toBe(200);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: T } })).address).toBe('Jl. Baru 1');
  });

  it('still refuses a change to where money goes', async () => {
    const r = await put({ ...(await load()), tripayMerchantCode: 'T-ADMIN' });
    expect(r.status).toBe(403);
  });
});
