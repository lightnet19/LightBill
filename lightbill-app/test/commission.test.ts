/** A partner's commission follows the basis the ISP chose, and the portal says which. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@/lib/notification-service', () => ({ sendNotification: vi.fn(async () => {}), sendDirectNotification: vi.fn(async () => {}) }));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { approveRegistration } from '@/lib/field-registration-service';
import { createMonthlyInvoice, billingOptions } from '@/lib/monthly-invoice';
import * as invoices from '@/app/api/invoices/route';
import * as tenantApi from '@/app/api/tenant/route';
import * as portal from '@/app/api/reseller/dashboard/route';

const PKG = 'pkg-commission';
let token: string;
const setBasis = (commissionBasis: string) => call(tenantApi.PUT, '/x', { method: 'PUT', token, body: { commissionBasis } });
const earned = async () => (await prisma.mitraTransaction.findMany({ where: { mitraId: FX.mitraId, type: 'commission', refKey: { not: null } } })).map((t) => t.amount);

/** Installed on 30 January for Rp 310.000 a month: the first bill is Rp 20.000. */
async function newCustomer() {
  const { slug } = await prisma.mitra.findUniqueOrThrow({ where: { id: FX.mitraId } });
  const reg = await prisma.customerRegistration.create({
    data: {
      tenantId: FX.tenantId, status: 'pending', referralCode: slug!.toUpperCase(), nameKtp: 'Pelanggan Komisi', nickname: 'komisi', phone: '081230000030', address: 'x',
      idNumber: '3509000000000030', packageId: PKG, routerId: FX.routerId, pppoeUser: 'user-komisi', pppoePass: 'x',
    },
  });
  await approveRegistration(reg.id, FX.staffId('admin'), FX.tenantId);
  await prisma.customerRegistration.update({ where: { id: reg.id }, data: { status: 'approved' } });
  return prisma.customer.findFirstOrThrow({ where: { pppoeUser: 'user-komisi' }, include: { package: true, tenant: true } });
}
async function pay(customerId: string, period: string) {
  const bill = await prisma.invoice.findFirstOrThrow({ where: { customerId, period } });
  expect((await call(invoices.PUT, '/x', { method: 'PUT', token, body: { id: bill.id, status: 'lunas' } })).status).toBe(200);
  return (await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } })).paidAmount;
}

async function clean() {
  const ids = (await prisma.customer.findMany({ where: { pppoeUser: 'user-komisi' } })).map((c) => c.id);
  await prisma.customerRegistration.deleteMany({ where: { pppoeUser: 'user-komisi' } });
  await prisma.invoice.deleteMany({ where: { customerId: { in: ids } } });
  await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  const paid = (await earned()).reduce((a, b) => a + b, 0);
  await prisma.mitraTransaction.deleteMany({ where: { mitraId: FX.mitraId, type: 'commission', refKey: { not: null } } });
  await prisma.mitra.update({ where: { id: FX.mitraId }, data: { balance: { decrement: paid } } });
  await prisma.package.deleteMany({ where: { id: PKG } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { commissionBasis: 'bill', enablePPN: false } });
}
beforeEach(async () => {
  await clean();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2035-01-30T05:00:00Z'));
  token = await staffToken('admin');
  await prisma.mitra.update({ where: { id: FX.mitraId }, data: { staffId: FX.staffId('reseller') } });
  await prisma.package.create({ data: { id: PKG, tenantId: FX.tenantId, name: 'P', price: 310000, speed: '10M', profileName: 'default' } });
});
afterEach(async () => { vi.useRealTimers(); await clean(); });

/** Pay the two-day January bill, then the full February one. */
async function twoMonths() {
  const c = await newCustomer();
  const first = await pay(c.id, '2035-01');
  const afterFirst = await earned();
  vi.setSystemTime(new Date('2035-02-28T05:00:00Z'));
  token = await staffToken('admin');
  await createMonthlyInvoice(c, '2035-02', new Date('2035-03-05'), c.activatedAt!, billingOptions(c.tenant));
  await pay(c.id, '2035-02');
  return { first, afterFirst, afterSecond: await earned() };
}

describe('commission basis', () => {
  it('bill: a share of what the first bill brought in', async () => {
    expect(await twoMonths()).toEqual({ first: 20000, afterFirst: [2000], afterSecond: [2000] });
  });

  it('bill: tax is left out', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { enablePPN: true, ppnRate: 11, ppnType: 'exclusive' } });
    const c = await newCustomer();
    expect(await pay(c.id, '2035-01')).toBe(22200);
    expect(await earned()).toEqual([2000]);
  });

  it('full_month: waits for the first bill for a whole month, once', async () => {
    expect((await setBasis('full_month')).status).toBe(200);
    expect(await twoMonths()).toEqual({ first: 20000, afterFirst: [], afterSecond: [31000] });
  });

  it('package: the full price at the first payment', async () => {
    await setBasis('package');
    expect(await twoMonths()).toEqual({ first: 20000, afterFirst: [31000], afterSecond: [31000] });
  });

  it('is saved, refuses unknown values, and reaches the partner portal', async () => {
    await setBasis('full_month');
    await setBasis('nonsense');
    expect((await call(tenantApi.GET, '/x', { token })).json.commissionBasis).toBe('full_month');
    expect((await call(portal.GET, '/x', { token: await staffToken('reseller') })).json.mitra.tenant.commissionBasis).toBe('full_month');
  });

  it('the upgrade keeps the old rule for an ISP that exists already', () => {
    for (const dir of ['prisma/migrations', 'prisma/postgresql/migrations']) {
      const sql = fs.readFileSync(path.join(dir, '0024_commission_basis', 'migration.sql'), 'utf8');
      expect(sql).toMatch(/DEFAULT 'bill'/);
      expect(sql).toMatch(/UPDATE "Tenant" SET "commissionBasis" = 'package'/);
    }
  });
});
