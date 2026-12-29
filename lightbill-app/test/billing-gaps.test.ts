/** No month falls between two billing schedules, and no one stays cut off without a debt. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';
import * as cron from '@/app/api/cron/invoices/route';
import * as lookup from '@/app/api/isolir/lookup/route';
import { fulfillPayment } from '@/lib/payment/fulfillment';

const C = 'cust-gap';
let token: string;
const on = async (date: string) => {
  vi.setSystemTime(new Date(`${date}T05:00:00Z`));
  token = await staffToken('admin');
};
const make = (over: Record<string, unknown> = {}) => prisma.customer.create({
  data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: 'pkg-gap', name: 'Pelanggan Celah', status: 'active', billingDayFixed: 1, installDate: new Date('2030-01-01'), ...over },
});
const edit = (body: Record<string, unknown>) => call(customers.PUT, '/x', { method: 'PUT', token, body: { id: C, ...body } });
/** Runs the billing job for this customer only, on each of the days. */
const runCron = async (...dates: string[]) => {
  for (const d of dates) {
    await on(d);
    await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
    expect((await call(cron.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } })).status).toBe(200);
  }
};
const periods = async () => (await prisma.invoice.findMany({ where: { customerId: C }, orderBy: { period: 'asc' } })).map((i) => i.period);
const bill = (id: string, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { id, tenantId: FX.tenantId, customerId: C, period: '2034-12', amount: 100000, totalAmount: 100000, status: 'jatuh_tempo', dueDate: new Date('2034-12-05'), ...over },
});
const status = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status;

let othersStatus: { id: string; status: string }[];
let othersBills: { id: string; status: string }[];
beforeEach(async () => {
  othersStatus = await prisma.customer.findMany({ select: { id: true, status: true } });
  othersBills = await prisma.invoice.findMany({ select: { id: true, status: true } });
  // The job runs for everyone; only this test's customer should be looked at.
  await prisma.customer.updateMany({ data: { status: 'nonaktif' } });
  vi.useFakeTimers({ toFake: ['Date'] });
  await on('2035-01-01');
  await prisma.package.create({ data: { id: 'pkg-gap', tenantId: FX.tenantId, name: 'P', price: 100000, speed: '10M', profileName: 'default' } });
});
afterEach(async () => {
  vi.useRealTimers();
  await prisma.paymentTransaction.deleteMany({ where: { externalRef: { startsWith: 'GAP-' } } });
  await prisma.invoice.deleteMany({ where: { id: { notIn: othersBills.map((i) => i.id) } } });
  await prisma.customer.deleteMany({ where: { id: C } });
  for (const { id, status } of othersStatus) await prisma.customer.updateMany({ where: { id }, data: { status } });
  for (const { id, status } of othersBills) await prisma.invoice.updateMany({ where: { id }, data: { status } });
  await prisma.package.deleteMany({ where: { id: 'pkg-gap' } });
  await prisma.cronLock.deleteMany({ where: { name: 'cron:invoices:last-run' } });
  await prisma.activityLog.deleteMany({ where: { detail: { contains: 'Pelanggan Celah' } } });
});

describe('changing how a customer is billed', () => {
  it('postpaid to prepaid does not give the current month away', async () => {
    await make();
    await runCron('2035-01-01');
    await on('2035-01-10');
    expect((await edit({ paymentType: 'prabayar' })).json.billedNow).toEqual(['2035-01']);
    await runCron('2035-02-01');
    expect(await periods()).toEqual(['2034-12', '2035-01', '2035-02']);
  });

  it('an earlier billing day does not skip the month still to be billed', async () => {
    await make({ billingDayFixed: 20 });
    await on('2035-01-10'); // December would have been billed on the 20th
    await edit({ billingDayFixed: 5 });
    await runCron('2035-02-05');
    expect(await periods()).toEqual(['2034-12', '2035-01']);
  });

  it('a billing day moved to today is not lost when the job already ran', async () => {
    await make({ billingDayFixed: 20 });
    await runCron('2035-01-10');
    await edit({ billingDayFixed: 10 });
    await runCron('2035-02-10');
    expect(await periods()).toEqual(['2034-12', '2035-01']);
  });

  it('bills nothing extra when no month is skipped, or for an inactive customer', async () => {
    await make();
    await runCron('2035-01-01');
    await on('2035-01-10');
    expect((await edit({ billingDayFixed: 20, notes: 'x' })).json.billedNow).toBeUndefined();
    expect((await edit({ billingDayFixed: 1 })).json.billedNow).toBeUndefined();
    await prisma.customer.update({ where: { id: C }, data: { status: 'nonaktif' } });
    expect((await edit({ paymentType: 'prabayar' })).json.billedNow).toBeUndefined();
    expect(await periods()).toEqual(['2034-12']);
  });
});

describe('a customer isolated for a bill that is withdrawn', () => {
  const remove = (id: string) => call(invoices.DELETE, '/x', { method: 'DELETE', token, body: { id } });

  it('is connected again when that was the only debt', async () => {
    await make({ status: 'isolir' });
    await bill('gap-1');
    expect((await remove('gap-1')).status).toBe(200);
    expect(await status()).toBe('active');
  });

  it('also when the bill is put back to draft', async () => {
    await make({ status: 'isolir' });
    await bill('gap-1');
    expect((await call(invoices.PUT, '/x', { method: 'PUT', token, body: { id: 'gap-1', status: 'draft' } })).status).toBe(200);
    expect(await status()).toBe('active');
  });

  it('stays isolated with another debt, or when the bill was not overdue', async () => {
    await make({ status: 'isolir' });
    await bill('gap-1');
    await bill('gap-2', { period: '2034-11' });
    await remove('gap-1');
    expect(await status()).toBe('isolir');
    await prisma.invoice.deleteMany({ where: { id: 'gap-2' } });
    await bill('gap-3', { status: 'draft' }); // isolated by hand, for another reason
    await remove('gap-3');
    expect(await status()).toBe('isolir');
  });
});

it('reports the part of an online payment that was already paid in cash', async () => {
  await make();
  await bill('gap-1', { status: 'lunas', paidDate: new Date('2034-12-20'), paidAmount: 100000 });
  await bill('gap-2', { period: '2035-01', status: 'terbit' });
  await prisma.paymentTransaction.create({
    data: { tenantId: FX.tenantId, gateway: 'midtrans', externalRef: 'GAP-1', invoiceId: 'gap-1', invoiceIds: JSON.stringify(['gap-1', 'gap-2']), amount: 200000, totalPaid: 200000 },
  });
  const pay = () => fulfillPayment({ externalId: 'GAP-1', gateway: 'midtrans', paymentType: 'qris', paymentToken: 't', receivedAmount: 200000 });
  expect((await pay()).success).toBe(true);
  await pay(); // a repeated callback reports nothing new
  const logs = await prisma.activityLog.findMany({ where: { action: 'payment_duplicate', detail: { contains: 'Pelanggan Celah' } } });
  expect(logs).toHaveLength(1);
  expect(logs[0].detail).toContain('Rp 100.000');
});

it('the isolation page links to the invoice page, not to an expired gateway link', async () => {
  const before = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId }, select: { paymentGateway: true } });
  await make({ status: 'isolir', pppoeUser: 'celah-user', phone: '081299990001', ipAddress: '10.99.0.7' });
  await bill('gap-1', { paymentUrl: 'https://pay.example/expired' });
  const look = async () => (await call(lookup.GET, `/x?query=celah-user&phone4=0001`, { token })).json;
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'xendit' } });
  try {
    expect((await look()).invoices?.[0].paymentUrl).toBe('/invoice/gap-1');
  } finally {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: before });
  }
});
