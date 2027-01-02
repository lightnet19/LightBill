import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import * as setoran from '@/app/api/setoran/route';
import * as loket from '@/app/api/loket/route';
import * as proofs from '@/app/api/finance/verifikasi/route';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';

const id = 'dep-cust';
let kasir = '';
let owner = '';
const kasirId = () => FX.staffId('kasir');

const send = async (method: 'GET' | 'POST' | 'PUT', token: string, body?: object) => {
  const res = await call(setoran[method], '/api/setoran', { method, token, body });
  return { status: res.status, data: res.json };
};
const take = async (amount: number, period: string, method: string) => {
  const invoice = await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: id, period, amount, totalAmount: amount, status: 'terbit', dueDate: new Date() } });
  const res = await call(loket.POST, '/api/loket', { method: 'POST', token: kasir, body: { customerId: id, invoiceIds: [invoice.id], total: amount, method } });
  expect(res.status).toBe(200);
};

async function reset() {
  // Other test files take payments as this cashier too.
  await prisma.cashEntry.deleteMany({ where: { tenantId: FX.tenantId } });
  await prisma.incentiveLog.deleteMany({ where: { tenantId: FX.tenantId, type: 'COLLECTION' } });
  await prisma.invoice.deleteMany({ where: { customerId: id } });
  await prisma.staff.update({ where: { id: kasirId() }, data: { commissionType: null, commissionValue: 0, commissionPayout: 'payroll' } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { cashMethods: 'tunai' } });
}
const commission = (type: 'flat' | 'percentage', value: number, payout = 'payroll') =>
  send('PUT', owner, { staffId: kasirId(), type, value, payout });
const mine = async () => (await send('GET', kasir)).data.staff[0];

beforeAll(async () => {
  await prisma.invoice.updateMany({ where: { paidById: kasirId() }, data: { paidById: null } });
  await prisma.customer.create({ data: { id, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Dodi Setor', status: 'active' } });
  kasir = await staffToken('kasir');
  owner = await staffToken('owner');
});
beforeEach(reset);

afterAll(async () => {
  await reset();
  await prisma.customer.delete({ where: { id } });
});

describe('cash deposits and collection commission', () => {
  it('lets only those who run payroll set commission or receive money', async () => {
    expect((await send('PUT', kasir, { staffId: kasirId(), type: 'percentage', value: 50 })).status).toBe(403);
    expect((await send('POST', kasir, { staffId: kasirId(), amount: 1 })).status).toBe(403);
    expect((await send('PUT', owner, { staffId: kasirId(), type: 'percentage', value: 101 })).status).toBe(400);
    expect((await send('PUT', owner, { staffId: kasirId(), type: 'percentage', value: 2 })).status).toBe(200);
  });

  it('owes only cash, and pays commission on each bill collected', async () => {
    await commission('percentage', 2);
    await take(100000, '2025-01', 'tunai');
    await take(50000, '2025-02', 'transfer');
    expect((await send('GET', kasir)).data.manage).toBe(false);
    expect(await mine()).toMatchObject({ id: kasirId(), held: 100000, commission: 3000 });
  });

  it('refuses more than is held, and counts what was handed over', async () => {
    await take(100000, '2025-01', 'tunai');
    expect((await send('POST', owner, { staffId: kasirId(), amount: 100001 })).status).toBe(409);
    expect((await send('POST', owner, { staffId: kasirId(), amount: 0 })).status).toBe(400);
    const both = await Promise.all([60000, 60000].map((amount) => send('POST', owner, { staffId: kasirId(), amount })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const all = (await send('GET', owner)).data;
    expect(all.staff.find((s: { id: string }) => s.id === kasirId()).held).toBe(40000);
    expect(all.deposits).toMatchObject([{ amount: 60000, staff: 'Staff kasir', receivedBy: 'Staff owner' }]);
  });

  it('keeps the commission from the cash when so set, and follows the methods handed over', async () => {
    expect((await send('PUT', owner, { methods: ['transfer'] })).status).toBe(200);
    expect((await send('GET', owner)).data.methods).toEqual(['tunai', 'transfer']);
    await commission('flat', 5000, 'potong');
    await take(80000, '2025-03', 'transfer');
    // Goes straight to the ISP, so its commission has nothing to be kept from.
    await take(70000, '2025-04', 'qris');
    expect(await mine()).toMatchObject({ held: 80000 - 5000, commission: 10000 });
    expect(await prisma.incentiveLog.count({ where: { staffId: kasirId(), type: 'COLLECTION' } })).toBe(1);
  });

  it('gives a collector the counter but not the approval of transfer proofs', async () => {
    const token = await staffToken('kolektor');
    expect((await call(loket.GET, '/api/loket?q=Dodi', { token })).status).toBe(200);
    expect((await call(proofs.GET, '/api/finance/verifikasi', { token })).status).toBe(403);
  });
});
