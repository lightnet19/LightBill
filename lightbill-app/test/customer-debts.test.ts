/** The customer list says what each one owes, to those who may see bills. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as customers from '@/app/api/customers/route';

const ID = 'cust-debts';
const row = async (role: Parameters<typeof staffToken>[0]) =>
  (await call(customers.GET, '/x?search=Hutang Uji', { token: await staffToken(role) })).json[0];

async function clean() {
  await prisma.invoice.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
}

beforeAll(async () => {
  await clean();
  await prisma.customer.create({
    data: { id: ID, tenantId: FX.tenantId, packageId: FX.packageId, routerId: FX.routerId, name: 'Hutang Uji', phone: '081200000777', address: 'x', status: 'active' },
  });
  for (const [i, status] of ['terbit', 'jatuh_tempo', 'lunas', 'batal'].entries()) {
    await prisma.invoice.create({
      data: { tenantId: FX.tenantId, customerId: ID, period: `2025-0${i + 1}`, amount: 90000, totalAmount: 100000, status, dueDate: new Date(`2025-0${i + 1}-20`) },
    });
  }
});
afterAll(clean);

describe('customer list debts', () => {
  it('counts only the bills still to be paid', async () => {
    const found = await row('kasir');
    expect(found.unpaid).toEqual({ count: 2, total: 200000 });
    expect(found.invoices).toBeUndefined();
  });

  it('tells a technician nothing about money', async () => {
    const found = await row('teknisi');
    expect(found.name).toBe('Hutang Uji');
    expect(found.unpaid).toBeUndefined();
    expect(found.invoices).toBeUndefined();
  });
});
