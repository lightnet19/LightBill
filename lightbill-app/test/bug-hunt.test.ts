/**
 * Router accounts follow the database, records stay inside one ISP, and
 * money, voucher and usage figures are right.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import { getRouterClient } from '@/lib/mikrotik';
import { startOfZonedDay, zonedParts } from '@/lib/time';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';
import * as packages from '@/app/api/packages/route';
import * as routers from '@/app/api/routers/route';
import * as sync from '@/app/api/routers/[id]/sync/route';
import * as purchase from '@/app/api/reseller/purchase-voucher/route';
import * as deposit from '@/app/api/reseller/deposit/route';
import * as hotspot from '@/app/api/hotspot/route';
import * as dashboard from '@/app/api/dashboard/route';
import * as finance from '@/app/api/finance/route';
import * as clientAuth from '@/app/api/client/auth/route';
import * as radiusAcct from '@/app/api/radius/acct/route';
import * as radiusAuth from '@/app/api/radius/auth/route';

const T = 'tenant-hunt', O = 'tenant-hunt-other';
let admin: string, reseller: string, R: string, n = 0;

const token = (id: string, role: string) => signToken({ id, username: id, role, tenantId: T, type: 'staff' }, '1h');
const router = () => prisma.router.findUniqueOrThrow({ where: { id: R } });
const secret = async (name: string) => (await getRouterClient(await router()).getPPPoESecrets()).find((s) => s.name === name);
const body = (over: Record<string, unknown> = {}) => ({ name: 'Budi', routerId: R, packageId: 'pkg-hunt', pppoeUser: 'budi-hunt', pppoePass: 'rahasia-1', status: 'active', ...over });
const create = (over = {}) => call(customers.POST, '/x', { token: admin, body: body(over) });
const put = (id: string, over = {}) => call(customers.PUT, '/x', { method: 'PUT', token: admin, body: body({ id, ...over }) });
const bill = (customerId: string, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { tenantId: T, customerId, period: '2039-01', periodKey: '2039-01', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2020-01-31'), ...over },
});

async function wipe() {
  const where = { tenantId: { in: [T, O] } };
  await prisma.radiusSession.deleteMany({ where });
  await prisma.invoice.deleteMany({ where });
  await prisma.voucher.deleteMany({ where });
  await prisma.voucherBatch.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: { in: [T, O] } } });
}

beforeEach(async () => {
  R = `router-hunt-${++n}`; // the simulated router remembers accounts per id
  await wipe();
  for (const id of [T, O]) {
    const s = id === T ? '' : '-o';
    await prisma.tenant.create({ data: { id, name: id, slug: id, phone: '081200000000' } });
    await prisma.router.create({ data: { id: `${R}${s}`, tenantId: id, name: 'R', host: '192.0.2.9', username: 'root-hunt', password: 'pw-hunt', connectionMode: 'simulation', syncToken: `sync-hunt${s}`, radiusSecret: 'radius-hunt' } });
    await prisma.package.create({ data: { id: `pkg-hunt${s}`, tenantId: id, name: 'P', price: 100000, speed: '10 Mbps', profileName: 'p10' } });
  }
  await prisma.package.create({ data: { id: 'hs-hunt', tenantId: T, name: 'H', price: 5000, speed: '5M', profileName: 'hs', type: 'hotspot' } });
  for (const role of ['admin', 'reseller']) await prisma.staff.create({ data: { id: `hunt-${role}`, tenantId: T, name: role, username: `hunt-${role}`, passwordHash: 'x', role } });
  await prisma.mitra.create({ data: { id: 'mitra-hunt', tenantId: T, name: 'M', staffId: 'hunt-reseller', balance: 100000 } });
  [admin, reseller] = await Promise.all(['admin', 'reseller'].map((r) => token(`hunt-${r}`, r)));
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(wipe);

describe('router account follows the customer', () => {
  it('is created, isolated, disabled, renamed and removed with the customer', async () => {
    const made = await create();
    expect(made.status).toBe(201);
    const id = (made.json as { id: string }).id;
    expect(await secret('budi-hunt')).toMatchObject({ profile: 'p10', disabled: false, password: 'rahasia-1' });
    await put(id, { status: 'isolir' });
    expect(await secret('budi-hunt')).toMatchObject({ profile: 'isolir', disabled: false });
    await put(id, { status: 'nonaktif' });
    expect(await secret('budi-hunt')).toMatchObject({ disabled: true });
    await put(id, { pppoeUser: 'budi-baru' });
    expect(await secret('budi-hunt')).toBeUndefined();
    expect(await secret('budi-baru')).toMatchObject({ profile: 'p10', disabled: false });
    expect((await call(customers.DELETE, '/x', { method: 'DELETE', token: admin, body: { id } })).status).toBe(200);
    expect(await secret('budi-baru')).toBeUndefined();
  });

  it('an isolated customer is not reported as out of step by router sync', async () => {
    const id = ((await create()).json as { id: string }).id;
    await put(id, { status: 'isolir' });
    const r = await call(sync.GET, '/x', { token: admin, params: { id: R } });
    expect((r.json as { summary: { mismatched: number } }).summary.mismatched).toBe(0);
  });

  it('a customer with bills, and a router or package in use, give a clear refusal', async () => {
    const id = ((await create()).json as { id: string }).id;
    await bill(id);
    const del = (h: typeof customers.DELETE, what: string) => call(h, '/x', { method: 'DELETE', token: admin, body: { id: what } });
    expect((await del(customers.DELETE, id)).status).toBe(409);
    expect((await del(packages.DELETE, 'pkg-hunt')).status).toBe(409);
    expect((await del(routers.DELETE, R)).status).toBe(409);
  });
});

describe('records of another ISP', () => {
  it('cannot be attached to a customer or voucher batch', async () => {
    expect((await create({ routerId: `${R}-o` })).status).toBe(400);
    expect((await create({ packageId: 'pkg-hunt-o' })).status).toBe(400);
    const id = ((await create()).json as { id: string }).id;
    expect((await put(id, { routerId: `${R}-o` })).status).toBe(400);
    const gen = (over: object) => call(hotspot.POST, '/x', { token: admin, body: { routerId: R, name: 'B', profileName: 'hs', qty: 1, price: 1000, ...over } });
    expect((await gen({ packageId: 'pkg-hunt-o' })).status).toBe(404);
    expect((await gen({ mitraId: 'nobody' })).status).toBe(404);
    expect((await gen({ mitraId: 'mitra-hunt', price: -1000 })).status).toBe(400);
  });

  it('do not block login when both ISPs use the same PPPoE username', async () => {
    const same = { name: 'S', status: 'active', pppoeUser: 'kembar-hunt' };
    await prisma.customer.create({ data: { ...same, id: 'hunt-a', tenantId: O, routerId: `${R}-o`, packageId: 'pkg-hunt-o', phone: '081211112222' } });
    await prisma.customer.create({ data: { ...same, id: 'hunt-b', tenantId: T, routerId: R, packageId: 'pkg-hunt', phone: '081233334444' } });
    for (const [phone, id] of [['081211112222', 'hunt-a'], ['081233334444', 'hunt-b']]) {
      const r = await call(clientAuth.POST, '/x', { body: { identifier: 'kembar-hunt', phone }, headers: { 'x-forwarded-for': `203.0.113.${100 + ++n}` } });
      expect((r.json as { customer?: { id: string } }).customer?.id).toBe(id);
    }
  });
});

describe('reseller', () => {
  it('never receives router credentials or invented bank accounts', async () => {
    await call(purchase.POST, '/x', { token: reseller, body: { routerId: R, packageId: 'hs-hunt', name: 'B', qty: 1 } });
    const seen = JSON.stringify((await call(purchase.GET, '/x', { token: reseller })).json) + JSON.stringify((await call(deposit.GET, '/x', { token: reseller })).json);
    expect(seen).toContain(R);
    for (const leak of ['sync-hunt', 'radius-hunt', 'root-hunt', '8415', '137-00']) expect(seen).not.toContain(leak);
  });

  it('staff cannot generate vouchers beyond the mitra balance, even at the same time', async () => {
    const gen = (over = {}) => call(hotspot.POST, '/x', { token: admin, body: { routerId: R, name: 'B', profileName: 'hs', qty: 1, price: 10000, mitraId: 'mitra-hunt', ...over } });
    await prisma.mitra.update({ where: { id: 'mitra-hunt' }, data: { balance: 27000, commissionRate: 0.1 } }); // 9.000 each
    const counts = async () => [await prisma.voucherBatch.count({ where: { tenantId: T } }), await prisma.voucher.count({ where: { tenantId: T } }), await prisma.mitraTransaction.count({ where: { mitraId: 'mitra-hunt' } })];
    const results = await Promise.all(Array.from({ length: 6 }, () => gen()));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 400)).toHaveLength(3);
    expect((await prisma.mitra.findUniqueOrThrow({ where: { id: 'mitra-hunt' } })).balance).toBe(0);
    expect(await counts()).toEqual([3, 3, 3]);
    expect((await gen({ price: 0 })).status).toBe(200); // free vouchers need no balance
    expect((await gen({ mitraId: undefined })).status).toBe(200);
  });

  it('voucher codes never repeat an existing voucher', async () => {
    const { uniqueVoucherCodes } = await import('@/lib/voucher-codes');
    const batch = await prisma.voucherBatch.create({ data: { tenantId: T, routerId: R, name: 'Old', profileName: 'hs', price: 1, qty: 1 } });
    await prisma.voucher.create({ data: { tenantId: T, batchId: batch.id, username: 'AAAA', password: 'AAAA' } });
    const seq = ['AAAA', 'BBBB', 'BBBB', 'CCCC'];
    const opts = { qty: 2, userLength: 4, prefix: '', charType: 'mix' } as Parameters<typeof uniqueVoucherCodes>[1];
    expect((await uniqueVoucherCodes(T, opts, () => seq.shift() ?? 'DDDD')).sort()).toEqual(['BBBB', 'CCCC']);
  });
});

describe('money', () => {
  const add = (tok: string, customerId: string, over = {}) => call(invoices.POST, '/x', {
    token: tok, body: { customerId, period: '2039-02', amount: 50000, dueDate: '2039-02-20', ...over },
  });
  it('a bill entered as paid is a recorded payment; bad input is refused', async () => {
    const id = ((await create()).json as { id: string }).id;
    expect((await add(admin, id, { amount: -5 })).status).toBe(400);
    expect((await add(admin, id, { status: 'gratis' })).status).toBe(400);
    expect((await add(admin, id, { status: 'lunas' })).status).toBeLessThan(300);
    const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: id, period: '2039-02' } });
    expect(inv).toMatchObject({ status: 'lunas' });
    expect(inv.paidDate).not.toBeNull();
  });

  it('arrears include tax and the chart is in month order', async () => {
    const id = ((await create()).json as { id: string }).id;
    await bill(id, { totalAmount: 113000 });
    const d = await call(dashboard.GET, '/x', { token: admin });
    expect(JSON.stringify(d.json)).toContain('"tunggakan":113000');
    for (const [p, day] of [['2038-12', '2038-12-10'], ['2038-05', '2038-05-10'], ['2038-08', '2038-08-10']]) {
      await bill(id, { period: p, periodKey: p, status: 'lunas', paidDate: new Date(day) });
    }
    const f = await call(finance.GET, '/x', { token: admin });
    const names = (f.json as { chartData: { name: string }[] }).chartData.map((c) => c.name.slice(0, 3));
    expect(names).toEqual(['Mei', 'Agu', 'Des']);
  });
});

describe('postpaid billing', () => {
  it('does not bill the month before the customer was installed', async () => {
    const { createMonthlyInvoice, billingOptions } = await import('@/lib/monthly-invoice');
    const cust = await prisma.customer.create({
      data: { tenantId: T, routerId: R, packageId: 'pkg-hunt', name: 'Baru', status: 'active', paymentType: 'pascabayar', installDate: new Date('2038-03-05'), activatedAt: new Date('2038-03-05') },
      include: { package: true },
    });
    const opts = billingOptions(await prisma.tenant.findUniqueOrThrow({ where: { id: T } }));
    const run = (period: string) => createMonthlyInvoice(cust, period, new Date('2038-04-10'), cust.installDate, opts);
    expect(await run('2038-02')).toBe(false);
    expect(await run('2038-03')).toBe(true);
  });
});

describe('RADIUS usage', () => {
  it('counts past 4 GB, over the whole month, and sends a rate RouterOS accepts', async () => {
    await prisma.router.update({ where: { id: R }, data: { authMode: 'radius', nasIpAddress: '192.0.2.88' } });
    await prisma.package.update({ where: { id: 'pkg-hunt' }, data: { fupLimit: 10, fupRateLimit: '2 Mbps' } });
    const id = ((await create()).json as { id: string }).id;
    const GB = BigInt(1024 ** 3);
    const acct = (over: object) => call(radiusAcct.POST, '/x', { body: { 'User-Name': 'budi-hunt', 'Acct-Session-Id': `S-${R}`, 'Acct-Status-Type': 'Interim-Update', 'NAS-IP-Address': '192.0.2.88', 'Acct-Input-Octets': '0', 'Acct-Output-Octets': '0', ...over } });
    const login = async () => JSON.stringify((await call(radiusAuth.POST, '/x', { body: { 'User-Name': 'budi-hunt', 'User-Password': 'rahasia-1', 'NAS-IP-Address': '192.0.2.88' } })).json);
    expect(await login()).toContain('10M/10M');
    expect((await acct({ 'Acct-Output-Gigawords': '1' })).status).toBe(200);
    const s = await prisma.radiusSession.findUniqueOrThrow({ where: { sessionId: `S-${R}` } });
    expect(s.bytesOut).toBe(BigInt(4) * GB);
    const { year, month } = zonedParts(new Date(), 'Asia/Jakarta');
    await prisma.radiusSession.create({ data: { sessionId: `old-${R}`, tenantId: T, customerId: id, routerId: R, status: 'closed', bytesIn: BigInt(7) * GB, bytesOut: BigInt(0), startTime: startOfZonedDay({ year, month, day: 1 }, 'Asia/Jakarta') } });
    await acct({ 'Acct-Output-Gigawords': '1' });
    expect((await prisma.radiusSession.findUniqueOrThrow({ where: { sessionId: `S-${R}` } })).isFupEnforced).toBe(true);
    expect(await login()).toContain('2M/2M');
  });
});
