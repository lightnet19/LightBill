/** "Berhenti sementara": the days of the stop are never billed. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';
import * as cron from '@/app/api/cron/invoices/route';
import * as daily from '@/app/api/finance/report/daily/route';

const C = 'cust-stop';
let token: string;
// The billing job runs for every customer, years ahead: put the others back afterwards.
let othersBills: { id: string; status: string }[];
let othersStatus: { id: string; status: string }[];
/** Set the clock to noon WIB on that date. */
const on = (date: string) => vi.setSystemTime(new Date(`${date}T05:00:00Z`));
const act = (action: string) => call(customers.POST, '/x', { token, body: { action, customerId: C } });
const edit = (status: string) => call(customers.PUT, '/x', { method: 'PUT', token, body: { id: C, status } });
const runCron = async (date: string) => {
  on(date);
  expect((await call(cron.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } })).status).toBe(200);
};
const bills = async () =>
  (await prisma.invoice.findMany({ where: { customerId: C }, orderBy: { period: 'asc' } })).map((i) => [i.period, i.status, i.totalAmount]);
const make = (over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: 'pkg-stop', name: 'Pelanggan Cuti', status: 'active', billingDayFixed: 1, installDate: new Date('2030-01-01'), ...over },
});

beforeEach(async () => {
  // When the job last ran in another test is not a gap to catch up on.
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  othersBills = await prisma.invoice.findMany({ select: { id: true, status: true } });
  othersStatus = await prisma.customer.findMany({ select: { id: true, status: true } });
  vi.useFakeTimers({ toFake: ['Date'] });
  on('2035-01-01');
  token = await staffToken('admin');
  await prisma.package.create({ data: { id: 'pkg-stop', tenantId: FX.tenantId, name: 'P', price: 310000, speed: '10M', profileName: 'default' } });
});
afterEach(async () => {
  vi.useRealTimers();
  await prisma.invoice.deleteMany({ where: { id: { notIn: othersBills.map((i) => i.id) } } });
  await prisma.customer.deleteMany({ where: { id: C } });
  for (const { id, status } of othersBills) await prisma.invoice.updateMany({ where: { id, status: { not: status } }, data: { status } });
  for (const { id, status } of othersStatus) await prisma.customer.updateMany({ where: { id, status: { not: status } }, data: { status } });
  await prisma.package.deleteMany({ where: { id: 'pkg-stop' } });
  await prisma.activityLog.deleteMany({ where: { detail: { contains: 'Pelanggan Cuti' } } });
});
const as = async (date: string) => { on(date); token = await staffToken('admin'); };

describe('postpaid', () => {
  it('bills the days before the stop, nothing during it, and the days after the return', async () => {
    await make();
    await as('2035-01-10');
    await act('suspend_temporary');
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 100000]]); // 10 of 31 days
    await runCron('2035-03-01'); // February: stopped entirely
    expect(await bills()).toHaveLength(1);
    await as('2035-03-22');
    await act('reactivate_from_suspend');
    await runCron('2035-04-01');
    // January is an unpaid debt from before the stop; March covers the 22nd to the 31st.
    expect(await bills()).toEqual([['2035-01', 'jatuh_tempo', 100000], ['2035-03', 'terbit', 100000]]);
  });

  it('subtracts every stop within one month', async () => {
    await make();
    for (const [from, to] of [['2035-01-05', '2035-01-10'], ['2035-01-20', '2035-01-22']]) {
      await as(from); await act('suspend_temporary');
      await as(to); await act('reactivate_from_suspend');
    }
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 260000]]); // 4 + 1 days off
  });

  it('dates a stop from before this record existed by the activity log', async () => {
    await make({ status: 'isolir', suspendType: 'sementara' });
    await prisma.activityLog.create({ data: { tenantId: FX.tenantId, action: 'customer_suspend_temporary', detail: 'Menghentikan sementara layanan pelanggan Pelanggan Cuti. Alasan: -', createdAt: new Date('2035-01-10T05:00:00Z') } });
    await runCron('2035-02-01');
    await runCron('2035-03-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 100000]]);
  });

  it('staff "generate" does not bill a stopped month either', async () => {
    await make();
    await as('2035-01-10');
    await act('suspend_temporary');
    await as('2035-03-05');
    await call(invoices.POST, '/x', { token, body: { action: 'generate', period: '2035-02', dueDate: '2035-03-10' } });
    expect(await bills()).toEqual([]);
  });

  it('still bills a customer isolated for arrears', async () => {
    await make({ status: 'isolir' });
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 310000]]);
  });
});

describe('prepaid', () => {
  it('is not billed while away, and pays the rest of the month on return', async () => {
    await make({ paymentType: 'prabayar' });
    await as('2035-01-15');
    await act('suspend_temporary');
    await runCron('2035-02-01');
    await runCron('2035-03-01');
    expect(await bills()).toEqual([]);
    await as('2035-03-22');
    await act('reactivate_from_suspend');
    expect(await bills()).toEqual([['2035-03', 'terbit', 100000]]);
  });

  it('reopens the month waived at the stop for its active days', async () => {
    await make({ paymentType: 'prabayar' });
    await runCron('2035-01-01');
    await as('2035-01-03');
    await act('suspend_temporary');
    expect(await bills()).toEqual([['2035-01', 'isolir', 310000]]);
    await as('2035-01-10');
    await act('reactivate_from_suspend');
    expect(await bills()).toEqual([['2035-01', 'terbit', 250000]]); // 6 days off
  });

  it('leaves the bill to the monthly job when the billing day is still ahead', async () => {
    await make({ paymentType: 'prabayar', billingDayFixed: 28 });
    await as('2035-01-15');
    await act('suspend_temporary');
    await as('2035-03-22');
    await act('reactivate_from_suspend');
    // 15 days used in January, before its billing day came
    expect(await bills()).toEqual([['2035-01', 'terbit', 150000]]);
    await runCron('2035-03-28');
    expect(await bills()).toEqual([['2035-01', 'jatuh_tempo', 150000], ['2035-03', 'terbit', 100000]]);
  });

  it('skips unpaid advance bills for months away, but keeps paid ones', async () => {
    await make({ paymentType: 'prabayar' });
    for (const [period, status] of [['2035-02', 'terbit'], ['2035-03', 'lunas']]) {
      await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period, periodKey: period, amount: 310000, totalAmount: 310000, status, dueDate: new Date('2035-02-05') } });
    }
    await as('2035-01-15');
    await act('suspend_temporary');
    await as('2035-04-01');
    await act('reactivate_from_suspend');
    expect((await bills()).slice(0, 2)).toEqual([['2035-02', 'isolir', 310000], ['2035-03', 'lunas', 310000]]);
  });
});

describe('prepaid back in a later month', () => {
  it('owes the days used in the month the stop began, not the stop', async () => {
    await make({ paymentType: 'prabayar' });
    await runCron('2035-01-01');
    await as('2035-01-20');
    await act('suspend_temporary');
    await as('2035-03-22');
    await act('reactivate_from_suspend');
    expect(await bills()).toEqual([['2035-01', 'terbit', 200000], ['2035-03', 'terbit', 100000]]);
  });

  it('does not reopen months held by an earlier stop', async () => {
    await make({ paymentType: 'prabayar', suspensions: JSON.stringify([{ from: '2034-05-20T05:00:00Z', to: '2034-09-01T05:00:00Z' }]) });
    await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2034-05', periodKey: '2034-05', amount: 310000, totalAmount: 310000, status: 'isolir', dueDate: new Date('2034-05-05') } });
    await as('2035-01-15');
    await act('suspend_temporary');
    await as('2035-03-22');
    await act('reactivate_from_suspend');
    expect((await bills())[0]).toEqual(['2034-05', 'isolir', 310000]);
  });
});

describe('the daily report count of newly isolated customers', () => {
  const counted = async (date: string) => {
    const res = await call(daily.GET, `/api/finance/report/daily?date=${date}`, { method: 'GET', token: await staffToken('owner') });
    return res.json.summary.suspendedCustomersCount as number;
  };

  it('counts customers, not runs of the billing job', async () => {
    await make();
    await runCron('2035-01-01'); // issues the bill, isolates nobody of ours
    const before = await prisma.activityLog.count({ where: { action: 'customer_isolir', detail: { contains: 'Pelanggan Cuti' } } });
    expect(before).toBe(0);
    await runCron('2035-02-01');
    expect(await prisma.activityLog.count({ where: { action: 'customer_isolir', detail: { contains: 'Pelanggan Cuti' } } })).toBe(1);
    const isolatedNow = await prisma.activityLog.count({ where: { tenantId: FX.tenantId, action: 'customer_isolir', createdAt: { gte: new Date('2035-01-31T17:00:00Z'), lte: new Date('2035-02-01T16:59:59Z') } } });
    expect(await counted('2035-02-01')).toBe(isolatedNow);
    expect(await counted('2035-01-15')).toBe(0);
  });

  it('includes an isolation set on the edit form, and not a voluntary stop', async () => {
    await make();
    await as('2035-01-10');
    await edit('isolir');
    expect(await counted('2035-01-10')).toBe(1);
    await edit('active');
    await as('2035-01-11');
    await act('suspend_temporary');
    expect(await counted('2035-01-11')).toBe(0);
  });
});

describe('ending the stop', () => {
  it('through the edit form counts as a return, so billing starts again', async () => {
    await make();
    await as('2035-01-10');
    await act('suspend_temporary');
    await as('2035-03-22');
    expect((await edit('active')).status).toBe(200);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).suspendType).toBeNull();
    await runCron('2035-04-01');
    expect((await bills()).at(-1)).toEqual(['2035-03', 'terbit', 100000]);
  });

  it('stopping twice keeps the first date', async () => {
    await make();
    await as('2035-01-10');
    await act('suspend_temporary');
    await as('2035-01-20');
    await act('suspend_temporary');
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 100000]]);
  });
});
