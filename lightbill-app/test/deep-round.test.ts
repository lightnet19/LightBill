/** Bills around a stop: one-off bills, months opened ahead, and departures from before stops were recorded. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';
import * as cron from '@/app/api/cron/invoices/route';
import { invoicesWithAdvance, quoteAdvance } from '@/lib/payment/advance';
import { fulfillPayment } from '@/lib/payment/fulfillment';

const C = 'cust-deep-round';
let token: string;
const on = async (date: string) => { vi.setSystemTime(new Date(`${date}T05:00:00Z`)); token = await staffToken('admin'); };
const make = (over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: 'pkg-deep-round', name: 'Pelanggan Dalam', status: 'active', billingDayFixed: 1, installDate: new Date('2030-01-01'), activatedAt: new Date('2030-01-01'), ...over },
});
const bill = (period: string, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { tenantId: FX.tenantId, customerId: C, period, periodKey: period, amount: 310000, totalAmount: 310000, status: 'terbit', dueDate: new Date(`${period}-28`), ...over },
});
const setStatus = (status: string) => call(customers.PUT, '/x', { method: 'PUT', token, body: { id: C, status } });
const act = (action: string) => call(customers.POST, '/x', { token, body: { action, customerId: C } });
const runCron = async (date: string) => {
  await on(date);
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  expect((await call(cron.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } })).status).toBe(200);
};
const bills = async () => (await prisma.invoice.findMany({ where: { customerId: C }, orderBy: [{ period: 'asc' }, { createdAt: 'asc' }] })).map((i) => [i.period, i.status, i.totalAmount]);

let othersStatus: { id: string; status: string }[];
let othersBills: { id: string; status: string }[];
beforeEach(async () => {
  othersStatus = await prisma.customer.findMany({ select: { id: true, status: true } });
  othersBills = await prisma.invoice.findMany({ select: { id: true, status: true } });
  await prisma.customer.updateMany({ data: { status: 'nonaktif' } });
  vi.useFakeTimers({ toFake: ['Date'] });
  await on('2035-01-10');
  await prisma.package.create({ data: { id: 'pkg-deep-round', tenantId: FX.tenantId, name: 'P', price: 310000, speed: '10M', profileName: 'default' } });
});
afterEach(async () => {
  vi.useRealTimers();
  await prisma.invoice.deleteMany({ where: { id: { notIn: othersBills.map((i) => i.id) } } });
  await prisma.customer.deleteMany({ where: { id: C } });
  for (const { id, status } of othersStatus) await prisma.customer.updateMany({ where: { id }, data: { status } });
  for (const { id, status } of othersBills) await prisma.invoice.updateMany({ where: { id }, data: { status } });
  await prisma.package.deleteMany({ where: { id: 'pkg-deep-round' } });
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  await prisma.activityLog.deleteMany({ where: { detail: { contains: 'Pelanggan Dalam' } } });
});

describe('a manual bill', () => {
  const manual = (over: object) => call(invoices.POST, '/x', { token, body: { customerId: C, period: '2035-01', amount: 500000, dueDate: '2035-01-20', status: 'terbit', ...over } });

  it('for something extra does not replace the monthly bill', async () => {
    await make();
    expect((await manual({ kind: 'tambahan' })).status).toBe(200);
    await runCron('2035-02-01');
    expect((await bills()).map(([, , total]) => total)).toEqual([500000, 310000]);
  });

  it('for the month itself does, and only once', async () => {
    await make();
    expect((await manual({ kind: 'bulanan', amount: 250000 })).status).toBe(200);
    expect((await manual({ kind: 'bulanan' })).status).toBe(409);
    expect((await manual({ kind: 'lain' })).status).toBe(400);
    await runCron('2035-02-01');
    expect(await bills()).toHaveLength(1);
  });

  it('for something extra does not stand in for a month paid in advance', async () => {
    await make({ paymentType: 'prabayar' });
    const first = await bill('2034-12');
    await manual({ kind: 'tambahan' });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId } });
    expect((await quoteAdvance(first, 1, 310000, tenant)).total).toBe(620000);
    expect((await invoicesWithAdvance(first, 1, 310000, tenant)).total).toBe(620000);
  });
});

describe('a temporary stop', () => {
  it('leaves a one-off bill (installation, equipment) owed', async () => {
    await make({ paymentType: 'prabayar' });
    expect((await call(invoices.POST, '/x', { token, body: { customerId: C, period: '2035-01', amount: 500000, dueDate: '2035-01-20', status: 'terbit' } })).status).toBe(200);
    await bill('2035-01');
    await act('suspend_temporary');
    expect(await bills()).toEqual([['2035-01', 'terbit', 500000], ['2035-01', 'isolir', 310000]]);
    await on('2035-02-10');
    await act('reactivate_from_suspend');
    expect((await bills()).filter(([p]) => p === '2035-01')).toEqual([['2035-01', 'terbit', 500000], ['2035-01', 'terbit', 100000]]);
  });

  it('cannot be started for a customer who has left', async () => {
    await make({ status: 'nonaktif' });
    expect((await act('suspend_temporary')).status).toBe(409);
    expect((await act('reactivate_from_suspend')).status).toBe(409);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status).toBe('nonaktif');
  });
});

describe('paying an old bill and the months after it', () => {
  it('does not charge for the months away', async () => {
    await make({ suspensions: JSON.stringify([{ from: '2034-11-15T05:00:00.000Z', to: '2035-01-06T05:00:00.000Z' }]) });
    const old = await bill('2034-10');
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId } });
    const quote = await quoteAdvance(old, 4, 310000, tenant);
    const made = await invoicesWithAdvance(old, 4, 310000, tenant);
    // November: 15 of 30 days, December: none, January: from the 6th, February: all
    expect(made.invoices.map((i) => [i.period, i.totalAmount])).toEqual([['2034-10', 310000], ['2034-11', 155000], ['2035-01', 260000], ['2035-02', 310000]]);
    expect(quote).toEqual({ count: 4, total: made.total });
  });
});

describe('months opened ahead and never paid', () => {
  it('are not owed by a customer who left, and are charged again after the return', async () => {
    await make({ paymentType: 'prabayar' });
    for (const p of ['2035-01', '2035-02', '2035-03', '2035-04']) await bill(p);
    await setStatus('nonaktif');
    expect(await bills()).toEqual([['2035-01', 'terbit', 310000], ['2035-02', 'isolir', 310000], ['2035-03', 'isolir', 310000], ['2035-04', 'isolir', 310000]]);
    await on('2035-03-22');
    await setStatus('active');
    await runCron('2035-04-01');
    expect(await bills()).toEqual([['2035-01', 'jatuh_tempo', 310000], ['2035-02', 'isolir', 310000], ['2035-03', 'jatuh_tempo', 100000], ['2035-04', 'terbit', 310000]]);
  });
});

describe('a customer who left before departures were recorded', () => {
  it('is not billed for the months away when they return', async () => {
    await make({ status: 'nonaktif', billingDayFixed: 25 });
    await bill('2034-09', { status: 'jatuh_tempo' });
    await on('2035-01-20');
    await setStatus('active');
    await runCron('2035-01-25');
    await runCron('2035-02-25');
    expect(await bills()).toEqual([['2034-09', 'jatuh_tempo', 310000], ['2035-01', 'terbit', 120000]]);
  });
});

describe('an online payment whose bill changed after the order was made', () => {
  const pay = async (ordered: number, owed: number) => {
    await make();
    const inv = await bill('2035-01', { totalAmount: owed });
    await prisma.paymentTransaction.create({ data: { tenantId: FX.tenantId, invoiceId: inv.id, invoiceIds: JSON.stringify([inv.id]), gateway: 'xendit', externalRef: 'deep-ref', amount: ordered, totalPaid: ordered } });
    const send = () => fulfillPayment({ externalId: 'deep-ref', gateway: 'xendit', paymentType: 'qris', paymentToken: 'x', receivedAmount: ordered });
    await send();
    await send(); // gateways repeat their callbacks
    const logs = await prisma.activityLog.findMany({ where: { detail: { contains: 'deep-ref' }, action: { startsWith: 'payment_' } } });
    return { bills: await bills(), logs: logs.map((l) => l.action), detail: logs[0]?.detail };
  };

  it('too little: staff can see that money arrived', async () => {
    const r = await pay(60000, 180000);
    expect(r).toMatchObject({ bills: [['2035-01', 'terbit', 180000]], logs: ['payment_short'] });
    expect(r.detail).toContain('60.000');
  });

  it('too much: paid, and the excess is logged', async () => {
    const r = await pay(310000, 100000);
    expect(r).toMatchObject({ bills: [['2035-01', 'lunas', 100000]], logs: ['payment_excess'] });
    expect(r.detail).toContain('210.000');
  });

  it('the exact amount logs nothing', async () => {
    expect(await pay(310000, 310000)).toMatchObject({ bills: [['2035-01', 'lunas', 310000]], logs: [] });
  });
});

describe('referral credit on a bill that is held', () => {
  const REF = { tenantId: FX.tenantId, referrerId: C, refereeId: FX.customerActive, beneficiaryId: C };
  const credit = async () => (await prisma.referralReward.findMany({ where: { beneficiaryId: C, status: 'REWARDED' } })).reduce((sum, r) => sum + r.amount, 0);
  const withCredit = async (amount: number) => {
    await make({ paymentType: 'prabayar' });
    await prisma.referralReward.create({ data: { ...REF, amount, status: 'REWARDED' } });
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-02', 'terbit', 310000 - amount]]);
  };
  afterEach(() => prisma.referralReward.deleteMany({ where: { beneficiaryId: C } }));

  it('goes to the next bill when the held month is never charged', async () => {
    await withCredit(50000);
    await prisma.customer.update({ where: { id: C }, data: { suspendType: 'sementara', status: 'isolir', suspensions: JSON.stringify([{ from: '2035-01-31T00:00:00.000Z', to: null }]) } });
    await prisma.invoice.updateMany({ where: { customerId: C }, data: { status: 'isolir' } });
    await on('2035-04-01');
    expect((await act('reactivate_from_suspend')).status).toBe(200);
    expect((await bills()).at(-1)).toEqual(['2035-04', 'terbit', 260000]);
    expect(await credit()).toBe(0);
  });

  it('is used once when the bill is reopened for part of the month, and the rest is kept', async () => {
    await withCredit(300000);
    await on('2035-02-03');
    expect((await act('suspend_temporary')).status).toBe(200);
    await on('2035-02-27');
    expect((await act('reactivate_from_suspend')).status).toBe(200);
    const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: C, period: '2035-02' } });
    expect(inv).toMatchObject({ status: 'lunas', totalAmount: 0 });
    expect(inv.discountAmount).toBeLessThan(100000);
    expect(inv.discountAmount + await credit()).toBe(300000);
  });
});

describe('changing the status of a bill', () => {
  it('does not undo a payment that arrives at the same moment', async () => {
    await make();
    const inv = await bill('2035-01');
    // Not vi.spyOn: restoring a spy removes the method from the Prisma client.
    const real = prisma.invoice.findFirst;
    prisma.invoice.findFirst = (async (args: Parameters<typeof real>[0]) => {
      const before = await real(args);
      await prisma.invoice.update({ where: { id: inv.id }, data: { status: 'lunas', paidDate: new Date() } });
      return before;
    }) as unknown as typeof real;
    const res = await call(invoices.PUT, '/x', { method: 'PUT', token, body: { id: inv.id, status: 'jatuh_tempo' } })
      .finally(() => { prisma.invoice.findFirst = real; });
    expect(res.status).toBe(409);
    expect((await bills())[0][1]).toBe('lunas');
  });
});
