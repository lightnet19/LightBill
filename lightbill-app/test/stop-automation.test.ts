/** A customer who leaves is billed for the days used; a promise to pay reconnects. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';
import * as tenantRoute from '@/app/api/tenant/route';
import * as cron from '@/app/api/cron/invoices/route';

const C = 'cust-leave';
let token: string;
const on = async (date: string) => { vi.setSystemTime(new Date(`${date}T05:00:00Z`)); token = await staffToken('admin'); };
const make = (over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: 'pkg-leave', name: 'Pelanggan Pergi', status: 'active', billingDayFixed: 1, installDate: new Date('2030-01-01'), ...over },
});
const setStatus = async (status: string) => (await call(customers.PUT, '/x', { method: 'PUT', token, body: { id: C, status } })).json;
const post = (body: object) => call(customers.POST, '/x', { token, body: { customerId: C, ...body } });
const pay = async (period: string) => {
  const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: C, period, status: { not: 'lunas' } } });
  expect((await call(invoices.PUT, '/x', { method: 'PUT', token, body: { id: inv.id, status: 'lunas' } })).status).toBe(200);
};
const runCron = async (date: string) => {
  await on(date);
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  expect((await call(cron.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } })).status).toBe(200);
};
const bills = async () => (await prisma.invoice.findMany({ where: { customerId: C }, orderBy: [{ period: 'asc' }, { createdAt: 'asc' }] })).map((i) => [i.period, i.status, i.totalAmount]);
const status = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status;
const setting = (body: object) => call(tenantRoute.PUT, '/x', { method: 'PUT', token, body });

let othersStatus: { id: string; status: string }[];
let othersBills: { id: string; status: string }[];
beforeEach(async () => {
  othersStatus = await prisma.customer.findMany({ select: { id: true, status: true } });
  othersBills = await prisma.invoice.findMany({ select: { id: true, status: true } });
  await prisma.customer.updateMany({ data: { status: 'nonaktif' } });
  vi.useFakeTimers({ toFake: ['Date'] });
  await on('2035-01-01');
  await prisma.package.create({ data: { id: 'pkg-leave', tenantId: FX.tenantId, name: 'P', price: 310000, speed: '10M', profileName: 'default' } });
});
afterEach(async () => {
  vi.useRealTimers();
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { billUsageOnStop: true, graceReconnects: true } });
  await prisma.invoice.deleteMany({ where: { id: { notIn: othersBills.map((i) => i.id) } } });
  await prisma.customer.deleteMany({ where: { id: C } });
  for (const { id, status } of othersStatus) await prisma.customer.updateMany({ where: { id }, data: { status } });
  for (const { id, status } of othersBills) await prisma.invoice.updateMany({ where: { id }, data: { status } });
  await prisma.package.deleteMany({ where: { id: 'pkg-leave' } });
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  await prisma.activityLog.deleteMany({ where: { detail: { contains: 'Pelanggan Pergi' } } });
});

describe('making a customer inactive', () => {
  it('postpaid: bills every month not billed yet, the last one for the days used', async () => {
    await make({ billingDayFixed: 20 });
    await on('2035-01-10'); // December would come on the 20th
    expect((await setStatus('nonaktif')).finalBills).toEqual(['2034-12', '2035-01']);
    expect(await bills()).toEqual([['2034-12', 'terbit', 310000], ['2035-01', 'terbit', 100000]]);
    await runCron('2035-02-20');
    expect(await bills()).toHaveLength(2);
  });

  it('prepaid: nothing more for a month already billed, the used days before its billing day', async () => {
    await make({ paymentType: 'prabayar' });
    await runCron('2035-01-01');
    await on('2035-01-10');
    expect((await setStatus('nonaktif')).finalBills).toBeUndefined();
    expect(await bills()).toEqual([['2035-01', 'terbit', 310000]]);
    await prisma.invoice.deleteMany({ where: { customerId: C } });
    await prisma.customer.update({ where: { id: C }, data: { status: 'active', billingDayFixed: 15, suspensions: null } });
    await setStatus('nonaktif');
    expect(await bills()).toEqual([['2035-01', 'terbit', 100000]]);
  });

  it('does not count days before the installation, and shrinks an open first bill', async () => {
    await make({ installDate: new Date('2035-01-05T05:00:00Z'), activatedAt: new Date('2035-01-05T05:00:00Z') });
    await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2035-01', periodKey: '2035-01', amount: 310000, totalAmount: 270000, status: 'terbit', dueDate: new Date('2035-01-10') } });
    await on('2035-01-10');
    await setStatus('nonaktif');
    expect(await bills()).toEqual([['2035-01', 'terbit', 60000]]); // the 5th to the 10th
    await on('2035-01-20');
    await setStatus('active');
    expect(await bills()).toEqual([['2035-01', 'isolir', 60000]]); // waits for the rest of the month
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'terbit', 180000]]); // and the 20th to the 31st
  });

  it('from a temporary stop: only the days before the stop', async () => {
    await make({ paymentType: 'prabayar' });
    await runCron('2035-01-01');
    await on('2035-01-10');
    await post({ action: 'suspend_temporary' });
    await on('2035-02-20');
    expect((await setStatus('nonaktif')).finalBills).toEqual(['2035-01']);
    expect(await bills()).toEqual([['2035-01', 'terbit', 100000]]);
  });

  it('bills nothing for a customer entered by mistake the same day', async () => {
    await make({ installDate: new Date(), activatedAt: new Date() });
    await setStatus('nonaktif');
    expect(await bills()).toEqual([]);
  });

  it('can be switched off', async () => {
    await setting({ billUsageOnStop: false });
    await make();
    await on('2035-01-10');
    expect((await setStatus('nonaktif')).finalBills).toBeUndefined();
    expect(await bills()).toEqual([]);
  });
});

describe('back in the same month', () => {
  it('unpaid: one bill for the active days of the whole month', async () => {
    await make();
    await runCron('2035-01-01');
    await on('2035-01-10');
    await setStatus('nonaktif');
    await setStatus('active'); // a mistake, undone at once
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2034-12', 'jatuh_tempo', 310000], ['2035-01', 'terbit', 310000]]);
  });

  it('paid: the rest of the month is billed once, however often they come and go', async () => {
    await make();
    await on('2035-01-10');
    await setStatus('nonaktif');
    await pay('2035-01');
    await on('2035-01-22');
    await setStatus('active');
    await setStatus('nonaktif');
    await setStatus('active');
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'lunas', 100000], ['2035-01', 'terbit', 100000]]);
  });

  it('and gone again: only the days used, although the month is billed in parts', async () => {
    await make();
    await on('2035-01-10');
    await setStatus('nonaktif');
    await pay('2035-01');
    await on('2035-01-20');
    await setStatus('active');
    await on('2035-01-22');
    await setStatus('nonaktif');
    await runCron('2035-02-01');
    expect(await bills()).toEqual([['2035-01', 'lunas', 100000], ['2035-01', 'terbit', 30000]]);
  });

  it('in a later month: nothing for the time away', async () => {
    await make();
    await on('2035-01-10');
    await setStatus('nonaktif');
    await pay('2035-01');
    await on('2035-03-22');
    await setStatus('active');
    await runCron('2035-04-01');
    expect(await bills()).toEqual([['2035-01', 'lunas', 100000], ['2035-03', 'terbit', 100000]]);
  });
});

describe('a grace period for someone already isolated', () => {
  const debt = () => prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2034-11', periodKey: '2034-11', amount: 310000, totalAmount: 310000, status: 'jatuh_tempo', dueDate: new Date('2034-12-05') } });
  const grace = (gracePeriodUntil: string) => post({ action: 'set_grace_period', gracePeriodUntil, gracePeriodReason: 'janji' });

  it('reconnects until the promised day, then isolates again by itself', async () => {
    await make({ status: 'isolir', paymentType: 'prabayar', billingDayFixed: 28 });
    await debt();
    expect((await grace('2035-01-05')).json.customer.status).toBe('active');
    await runCron('2035-01-05');
    expect(await status()).toBe('active');
    await runCron('2035-01-06');
    expect(await status()).toBe('isolir');
  });

  it('leaves a temporary stop, a past date, and a switched-off setting alone', async () => {
    await make({ status: 'isolir' });
    await debt();
    await grace('2034-12-30');
    expect(await status()).toBe('isolir');
    await setting({ graceReconnects: false });
    await grace('2035-01-05');
    expect(await status()).toBe('isolir');
    await setting({ graceReconnects: true });
    await prisma.customer.update({ where: { id: C }, data: { suspendType: 'sementara' } });
    await grace('2035-01-05');
    expect(await status()).toBe('isolir');
  });
});
