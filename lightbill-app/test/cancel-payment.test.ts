/** Undoing a payment recorded by mistake, and what followed from it. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import * as cancel from '@/app/api/invoices/cancel-payment/route';
import * as loket from '@/app/api/loket/route';
import * as invoices from '@/app/api/invoices/route';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';

const ID = 'cust-cancel';
const BILL = 'bill-cancel-0001';
const kasirId = FX.staffId('kasir');
let kasir = '';
let admin = '';
let owner = '';

const undo = (token: string, reason = 'salah pelanggan') => call(cancel.POST, '/x', { method: 'POST', token, body: { id: BILL, reason } });
const held = async () => (await prisma.cashEntry.aggregate({ where: { staffId: kasirId }, _sum: { amount: true } }))._sum.amount ?? 0;
const pay = () => call(loket.POST, '/x', { method: 'POST', token: kasir, body: { customerId: ID, invoiceIds: [BILL], total: 100000, method: 'tunai' } });

async function clean() {
  await prisma.activityLog.deleteMany({ where: { action: 'invoice_payment_cancelled' } });
  await prisma.cashEntry.deleteMany({ where: { tenantId: FX.tenantId } });
  await prisma.incentiveLog.deleteMany({ where: { tenantId: FX.tenantId, type: 'COLLECTION' } });
  await prisma.invoice.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
  await prisma.staff.update({ where: { id: kasirId }, data: { commissionType: null, commissionValue: 0 } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { adminCancelPayment: false } });
}

beforeAll(async () => {
  [kasir, admin, owner] = await Promise.all([staffToken('kasir'), staffToken('admin'), staffToken('owner')]);
});
// Every test starts with one bill just paid at the counter.
beforeEach(async () => {
  await clean();
  await prisma.customer.create({ data: { id: ID, tenantId: FX.tenantId, packageId: FX.packageId, routerId: FX.routerId, name: 'Beni Batal', status: 'active' } });
  await prisma.invoice.create({ data: { id: BILL, tenantId: FX.tenantId, customerId: ID, period: '2025-01', amount: 100000, totalAmount: 100000, status: 'jatuh_tempo', dueDate: new Date('2025-01-20') } });
  await prisma.staff.update({ where: { id: kasirId }, data: { commissionType: 'flat', commissionValue: 3000 } });
  expect((await pay()).status).toBe(200);
});
afterAll(clean);

describe('cancelling a payment', () => {
  it('is for the owner, and for an admin only when the ISP says so', async () => {
    expect((await undo(kasir)).status).toBe(403);
    expect((await undo(admin)).status).toBe(403);
    const seen = async (token: string) => (await call(invoices.GET, '/api/invoices', { token })).json.find((i: { id: string }) => i.id === BILL).cancellable;
    expect([await seen(owner), await seen(admin), await seen(kasir)]).toEqual([true, false, false]);
    expect((await undo(owner, 'x')).status).toBe(400);
  });

  it('reopens the bill and takes back the cash and commission, once', async () => {
    const both = await Promise.all([undo(owner), undo(owner)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.invoice.findUnique({ where: { id: BILL } })).toMatchObject({ status: 'jatuh_tempo', paidAmount: null, paidById: null, method: null });
    expect(await held()).toBe(0);
    const fees = await prisma.incentiveLog.aggregate({ where: { referenceId: BILL }, _sum: { amount: true } });
    expect(fees._sum.amount).toBe(0);
    expect(await prisma.activityLog.count({ where: { action: 'invoice_payment_cancelled', detail: { contains: 'Beni Batal' } } })).toBe(1);
  });

  it('lets the bill be paid and cancelled again', async () => {
    expect((await undo(owner)).status).toBe(200);
    expect((await pay()).status).toBe(200);
    expect(await held()).toBe(100000);
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { adminCancelPayment: true } });
    expect((await undo(admin)).status).toBe(200);
    expect(await held()).toBe(0);
  });

  it('keeps a payment the gateway received', async () => {
    await prisma.paymentTransaction.create({ data: { tenantId: FX.tenantId, invoiceId: BILL, gateway: 'tripay', externalRef: 'cancel-gw-1', amount: 100000, totalPaid: 100000, status: 'paid' } });
    expect((await undo(owner)).status).toBe(409);
  });
});
