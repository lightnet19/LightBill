/** Values a user can mistype must be refused before they reach billing. */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import * as invoices from '@/app/api/invoices/route';
import * as customers from '@/app/api/customers/route';
import * as packages from '@/app/api/packages/route';
import * as odp from '@/app/api/network/odp/route';

const T = 'tenant-guard';
let token: string;

async function wipe() {
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.router.create({ data: { id: 'router-guard', tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: 'pkg-guard', tenantId: T, name: 'P', price: 300000, speed: '10M', profileName: 'p' } });
  await prisma.staff.create({ data: { id: 'guard-admin', tenantId: T, name: 'a', username: 'guard-admin', passwordHash: 'x', role: 'admin' } });
  await prisma.customer.create({ data: { id: 'cust-guard', tenantId: T, routerId: 'router-guard', packageId: 'pkg-guard', name: 'Sari', status: 'active', installDate: new Date('2030-01-01'), activatedAt: new Date('2030-04-21') } });
  token = await signToken({ id: 'guard-admin', username: 'guard-admin', role: 'admin', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

const generate = (period: string, over = {}) => call(invoices.POST, '/x', { token, body: { action: 'generate', period, dueDate: '2030-04-30', ...over } });
const bills = () => prisma.invoice.findMany({ where: { tenantId: T } });

describe('bulk bill generation', () => {
  it.each(['2030-13', '2030-1', '30-04', 'April 2030'])('refuses the period %j and bills nobody', async (period) => {
    expect((await generate(period)).status).toBe(400);
    expect(await bills()).toHaveLength(0);
  });

  it('treats a period with stray spaces as the same month, so nobody is billed twice', async () => {
    await generate('2030-04');
    await generate('2030-04 ');
    expect((await bills()).map((b) => b.period)).toEqual(['2030-04']);
  });

  it('prorates from the activation date, like the monthly job', async () => {
    await generate('2030-04', { enableProrata: true });
    expect((await bills())[0].baseAmount).toBe(100000); // 10 of 30 days, not the whole month
  });
});

describe('other mistyped values', () => {
  const customer = (over: Record<string, unknown>) => call(customers.POST, '/x', { token, body: { name: 'Baru', routerId: 'router-guard', packageId: 'pkg-guard', ...over } });

  it.each([{ billingDayFixed: 45 }, { billingDayFixed: -3 }, { status: 'xyz' }, { billingMode: 'XYZ' }, { paymentType: 'xyz' }, { installDate: 'abc' }, { activatedAt: 'abc' }])(
    'refuses a customer with %j', async (over) => {
      expect((await customer(over)).status).toBe(400);
    });

  it.each([{ validDays: -1 }, { sharedUsers: -2 }, { fupLimit: -10 }])('refuses a package with %j', async (over) => {
    const r = await call(packages.POST, '/x', { token, body: { name: 'N', price: 1000, speed: '1M', profileName: 'n', ...over } });
    expect(r.status).toBe(400);
  });

  it('refuses a negative ODP capacity', async () => {
    const r = await call(odp.POST, '/x', { token, body: { action: 'create', name: 'O', capacity: -5 } });
    expect(r.status).toBe(400);
  });
});
