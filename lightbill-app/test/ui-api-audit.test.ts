/**
 * Third bug audit: what the pages show against what the server does. Payment
 * codes for the wrong channel, amount or number of months, expired codes,
 * live traffic that was always zero, and unchecked HR input.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import * as mikrotik from '@/lib/mikrotik';
import * as notify from '@/lib/notification-service';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { calculateDuitkuFee } from '@/lib/payment/duitku-engine';
import { calculateTripayFee } from '@/lib/payment/tripay-engine';
import { checkAndNotifySlaBreaches } from '@/lib/sla-monitor';
import { ticketCode } from '@/lib/codes';
import { toCsv } from '@/lib/csv';
import { waNumber } from '@/lib/phone-format';
import * as invoiceApi from '@/app/api/public/invoice/[id]/route';
import * as publicInvoices from '@/app/api/public/[tenantSlug]/invoices/route';
import * as clientCheckout from '@/app/api/client/payment/checkout/route';
import * as traffic from '@/app/api/client/traffic/route';
import * as connection from '@/app/api/customers/[id]/connection/route';
import * as usage from '@/app/api/customers/[id]/usage/route';
import * as jobs from '@/app/api/jobs/route';
import * as profiles from '@/app/api/hr/payroll-profiles/route';
import * as hrSettings from '@/app/api/hr/settings/route';

const T = 'tenant-uia', C = 'cust-uia';
let R: string, n = 0, admin: string;
let sent: Record<string, unknown>[] = [];

const bill = (month: number, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { tenantId: T, customerId: C, period: `2041-0${month}`, amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2041-01-31'), ...over },
});
const gateway = (paymentGateway: string, over: Record<string, unknown> = {}) => prisma.tenant.update({
  where: { id: T },
  data: { paymentGateway, tripayApiKey: 'k', tripayPrivateKey: 'p', tripayMerchantCode: 'M', duitkuApiKey: 'k', duitkuMerchantCode: 'D', ...over },
});
const open = (id: string, query = '') => call(invoiceApi.GET, `/api/public/invoice/${id}${query}`, { params: { id } });
const pay = (id: string, body: Record<string, unknown>) => call(invoiceApi.POST, `/api/public/invoice/${id}`, { params: { id }, body });
type Page = { combined: { count: number; total: number } | null; transaction: { status: string; netAmount: number; externalRef: string } | null };

async function wipe() {
  const where = { tenantId: T };
  await prisma.ticket.deleteMany({ where });
  await prisma.paymentTransaction.deleteMany({ where });
  await prisma.invoice.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  R = `router-uia-${++n}`;
  sent = [];
  await wipe();
  await prisma.rateLimitBucket.deleteMany({});
  await prisma.tenant.create({ data: { id: T, name: T, slug: T, phone: '081200000000', lnbServerUrl: 'https://isp.example' } });
  await prisma.router.create({ data: { id: R, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: 'pkg-uia', tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p10' } });
  await prisma.staff.create({ data: { id: 'uia-admin', tenantId: T, name: 'A', username: 'uia-admin', passwordHash: 'x', role: 'admin' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: R, packageId: 'pkg-uia', name: C, phone: '081277700055', pppoeUser: 'user-uia' } });
  admin = await signToken({ id: 'uia-admin', username: 'uia-admin', role: 'admin', tenantId: T, tenantSlug: T, type: 'staff' }, '1h');
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? '{}')));
    return new Response(JSON.stringify(String(url).includes('duitku')
      ? { statusCode: '00', vaNumber: '8800123' }
      : { success: true, data: { pay_code: '8800123', expired_time: Math.floor(Date.now() / 1000) + 86400 } }));
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(wipe);

describe('invoice page payments', () => {
  it.each(['BC', 'M2', 'I1', 'BR'])('Duitku gets the bank chosen (%s), not QRIS', async (code) => {
    await gateway('duitku');
    const inv = await bill(1);
    expect((await pay(inv.id, { paymentChannel: code })).status).toBe(200);
    expect(sent[0].paymentMethod).toBe(code);
  });

  it('charges the QRIS fee for the QRIS codes the page sends', () => {
    expect(calculateDuitkuFee('LQ', 1000000)).toBe(calculateDuitkuFee('QRIS', 1000000));
    expect(calculateTripayFee('QRIS2', 1000000)).toBe(calculateTripayFee('QRIS', 1000000));
    expect(calculateTripayFee('QRIS2', 1000000)).not.toBe(calculateTripayFee('BCAVA', 1000000));
  });

  it('an expired code is reported as expired, so another method can be chosen', async () => {
    await gateway('tripay');
    const inv = await bill(1);
    await pay(inv.id, { paymentChannel: 'BCAVA' });
    expect(((await open(inv.id)).json as Page).transaction!.status).toBe('pending');
    await prisma.paymentTransaction.updateMany({ where: { invoiceId: inv.id }, data: { expiredAt: new Date(Date.now() - 1000) } });
    expect(((await open(inv.id)).json as Page).transaction!.status).toBe('expired');
  });

  it('several unpaid months are charged and settled together', async () => {
    await gateway('tripay');
    const [a, b, c] = [await bill(1), await bill(2), await bill(3)];
    expect(((await open(a.id, '?bills=2')).json as Page).combined).toEqual({ count: 2, total: 200000 });
    expect((await pay(a.id, { paymentChannel: 'BCAVA', bills: 2 })).status).toBe(200);
    expect(sent[0].amount).toBe(200000);
    const { externalRef } = ((await open(a.id)).json as Page).transaction!;
    await fulfillPayment({ externalId: externalRef, gateway: 'tripay', paymentType: 'BCAVA', paymentToken: 'x', receivedAmount: 200000 });
    const status = async (id: string) => (await prisma.invoice.findUniqueOrThrow({ where: { id } })).status;
    expect([await status(a.id), await status(b.id), await status(c.id)]).toEqual(['lunas', 'lunas', 'terbit']);
  });

  it('refuses a combined payment that skips an older month or exceeds the open bills', async () => {
    await gateway('tripay');
    const [a, b] = [await bill(1), await bill(2)];
    expect((await pay(b.id, { paymentChannel: 'BCAVA', bills: 2 })).status).toBe(409);
    expect((await pay(a.id, { paymentChannel: 'BCAVA', bills: 3 })).status).toBe(409);
    expect(sent).toHaveLength(0);
  });

  it('quotes paying ahead exactly as checkout charges it, without creating bills', async () => {
    await gateway('tripay', { enableAdminFee: true, adminFeeType: 'flat', adminFeeValue: 2000 });
    const inv = await bill(1);
    await bill(2, { status: 'lunas' });
    const { combined } = (await open(inv.id, '?advance=3')).json as Page;
    expect(combined).toEqual({ count: 3, total: 100000 + 2 * 102000 });
    expect(await prisma.invoice.count({ where: { customerId: C } })).toBe(2);
    const token = await signClientToken(C, T);
    expect((await call(clientCheckout.POST, '/x', { token, body: { invoiceId: inv.id, advanceMonths: 3, paymentChannel: 'BCAVA' } })).status).toBe(200);
    expect(sent[0].amount).toBe(combined!.total);
  });

  it('cancelled and draft bills are not listed on the pay page', async () => {
    await bill(1, { status: 'batal' });
    await bill(2, { status: 'draft' });
    const open = await bill(3);
    const res = await call(publicInvoices.GET, `/api/public/${T}/invoices?customerId=${C}&phone4=0055`, { params: { tenantSlug: T } });
    expect((res.json as { invoices: { id: string }[] }).invoices.map((i) => i.id)).toEqual([open.id]);
  });
});

describe('network information', () => {
  const router = (over: object) => vi.spyOn(mikrotik, 'getRouterClient').mockReturnValue(over as ReturnType<typeof mikrotik.getRouterClient>);

  it("the portal reads the customer's PPPoE interface, with download as rx", async () => {
    const getInterfaceTraffic = vi.fn(async () => ({ rx: 1, tx: 9 }));
    router({ getInterfaceTraffic });
    const res = await call(traffic.GET, '/x', { token: await signClientToken(C, T) });
    expect(getInterfaceTraffic).toHaveBeenCalledWith('<pppoe-user-uia>');
    expect(res.json).toMatchObject({ rx: 9, tx: 1 });
  });

  it('the connection check reports what the router says', async () => {
    const check = () => call(connection.GET, '/x', { token: admin, params: { id: C } });
    router({ getPPPoEActiveConnections: async () => [{ name: 'user-uia', address: '10.0.0.5', uptime: '1h' }] });
    expect((await check()).json).toMatchObject({ connected: true, address: '10.0.0.5' });
    router({ getPPPoEActiveConnections: async () => [] });
    expect((await check()).json).toEqual({ connected: false });
    router({ getPPPoEActiveConnections: async () => { throw new Error('down'); } });
    expect((await check()).status).toBe(502);
  });

  it('usage history shows the latest 12 months', async () => {
    for (let i = 0; i < 14; i++) {
      await prisma.monthlyUsage.create({ data: { tenantId: T, customerId: C, year: 2040 + Math.floor(i / 12), month: (i % 12) + 1, totalBytesIn: BigInt(1), totalBytesOut: BigInt(1) } });
    }
    const res = (await call(usage.GET, '/x', { token: admin, params: { id: C } })).json as { usage: { year: number; month: number }[] };
    expect(res.usage).toHaveLength(12);
    expect(res.usage[0]).toMatchObject({ year: 2040, month: 3 });
    expect(res.usage[11]).toMatchObject({ year: 2041, month: 2 });
  });
});

describe('staff tools', () => {
  it('two simultaneous SLA checks send one alert', async () => {
    const send = vi.spyOn(notify, 'sendDirectNotification').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 50));
      return { success: true } as Awaited<ReturnType<typeof notify.sendDirectNotification>>;
    });
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: C, subject: 'mati', status: 'OPEN', category: 'GANGGUAN', createdAt: new Date(Date.now() - 48 * 3600 * 1000) } });
    await Promise.all([checkAndNotifySlaBreaches(), checkAndNotifySlaBreaches()]);
    expect(send.mock.calls.filter((c) => JSON.stringify(c).includes(ticketCode(t.id)))).toHaveLength(1);
  });

  it('a reopened job is no longer finished, and coordinate 0 is kept', async () => {
    const post = (body: Record<string, unknown>) => call(jobs.POST, '/x', { token: admin, body });
    const made = (await post({ staffId: 'uia-admin', title: 'x', type: 'install', lat: 0, lng: 'abc' })).json as { job: { id: string; lat: number; lng: number | null } };
    expect(made.job).toMatchObject({ lat: 0, lng: null });
    await post({ action: 'update_status', id: made.job.id, status: 'completed' });
    await post({ action: 'update_status', id: made.job.id, status: 'in_progress' });
    expect((await prisma.technicianJob.findUniqueOrThrow({ where: { id: made.job.id } })).completedAt).toBeNull();
  });

  it.each([-1, 1.5, 'abc'])('refuses a salary of %s', async (baseSalary) => {
    expect((await call(profiles.POST, '/x', { token: admin, body: { staffId: 'uia-admin', baseSalary } })).status).toBe(400);
  });

  it('refuses unknown payroll settings', async () => {
    const put = (body: Record<string, unknown>) => call(hrSettings.PUT, '/x', { token: admin, body });
    expect((await put({ payrollTicketSlaHours: -5 })).status).toBe(400);
    expect((await put({ payrollAttendanceMode: 'X' })).status).toBe(400);
    expect((await put({ payrollTicketSlaHours: 12, payrollAttendanceMode: 'IN_AND_OUT', payrollTaxDeduction: 'NONE' })).status).toBe(200);
  });

  it('CSV keeps "#" and quotes and disarms formulas', () => {
    expect(toCsv(['A', 'B'], [['Gang #5 "x"', 10], ['=1+1', -5]])).toBe('\uFEFF"A","B"\r\n"Gang #5 ""x""",10\r\n"\'=1+1",-5\r\n');
  });

  it('wa.me links use the international number', () => {
    expect(waNumber('0812-3456-7890', 'ID')).toBe('6281234567890');
  });
});
