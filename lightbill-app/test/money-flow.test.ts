/**
 * Bills and payments end to end: what is billed, what a payment settles, and
 * who gets isolated for it.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
vi.mock('@/lib/ocr', () => ({ performOcr: async () => ({ text: '', amount: null }) }));
vi.mock('@/lib/receipt-storage', async (orig) => ({
  ...(await orig<typeof import('@/lib/receipt-storage')>()),
  saveReceiptImage: async (b: Buffer) => {
    if (b.toString() === 'bad') throw new (await import('@/lib/receipt-storage')).ReceiptError('bukan gambar');
    return { url: '/r/x.jpg', jpeg: b };
  },
}));
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { TEST_CRON_SECRET } from './setup/constants';
import { midtransSignature } from '@/lib/payment/verify';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import { findCustomerByPhone } from '@/lib/customer-by-phone';
import * as clientCheckout from '@/app/api/client/payment/checkout/route';
import * as clientVerify from '@/app/api/client/payment/verify/route';
import * as verifikasi from '@/app/api/finance/verifikasi/route';
import * as webhook from '@/app/api/payment/webhook/route';
import * as cron from '@/app/api/cron/invoices/route';
import * as invoicesApi from '@/app/api/invoices/route';
import * as customersApi from '@/app/api/customers/route';

const T = 'tenant-money';
const KEY = 'SB-money';
const C = 'cust-money';
let staff: string;
let orders: { id: string; amount: number }[] = [];
let ip = 0;

async function customer(id: string, over: Record<string, unknown> = {}) {
  return prisma.customer.create({
    data: { id, tenantId: T, routerId: 'router-money', packageId: 'pkg-money', name: id, status: 'active', installDate: new Date('2020-01-01'), ...over },
  });
}
const bill = (period: string, over: Record<string, unknown> = {}) => prisma.invoice.create({
  data: { tenantId: T, customerId: C, period, periodKey: period, amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2040-01-31T16:59:59.999Z'), ...over },
});
const get = (id: string) => prisma.invoice.findUniqueOrThrow({ where: { id } });
const periods = async (status: string) =>
  (await prisma.invoice.findMany({ where: { customerId: C, status }, orderBy: { period: 'asc' } })).map((i) => i.period);

async function checkout(invoiceId: string, advanceMonths = 0) {
  const r = await call(clientCheckout.POST, '/x', { token: await portalToken(), body: { invoiceId, advanceMonths } });
  expect(r.status).toBe(200);
  return orders.at(-1)!;
}
async function portalToken() {
  const { signClientToken } = await import('@/lib/auth-client');
  return signClientToken(C, T);
}
const paid = (order: { id: string; amount: number }) => call(webhook.POST, '/x', {
  headers: { 'x-forwarded-for': `203.0.113.${++ip}` },
  body: { order_id: order.id, transaction_status: 'settlement', status_code: '200', gross_amount: String(order.amount), signature_key: midtransSignature(order.id, '200', String(order.amount), KEY) },
});
async function upload(invoiceId: string, advanceMonths = 0, content = 'ok') {
  const form = new FormData();
  form.set('invoiceId', invoiceId);
  form.set('advanceMonths', String(advanceMonths));
  form.set('file', new File([content], 'a.jpg', { type: 'image/jpeg' }));
  return call(clientVerify.POST, '/x', { token: await portalToken(), form });
}
const approve = (verificationId: string) => call(verifikasi.POST, '/x', { token: staff, body: { verificationId, action: 'approve' } });
const runCron = () => call(cron.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });

beforeEach(async () => {
  orders = [];
  await prisma.tenant.deleteMany({ where: { id: T } });
  await prisma.tenant.create({ data: { id: T, name: 'Money ISP', slug: T, paymentGateway: 'midtrans', midtransServerKey: KEY } });
  await prisma.router.create({ data: { id: 'router-money', tenantId: T, name: 'R', host: '192.0.2.9', username: 'a', password: 'b', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: 'pkg-money', tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'default' } });
  await prisma.staff.create({ data: { id: 'staff-money', tenantId: T, name: 'A', username: 'money-admin', passwordHash: 'x', role: 'admin' } });
  const { signToken } = await import('@/lib/jwt');
  staff = await signToken({ id: 'staff-money', username: 'money-admin', role: 'admin', tenantId: T, type: 'staff' }, '1h');
  await customer(C);
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/status')) {
      const id = decodeURIComponent(u.split('/').at(-2)!);
      return Response.json({ order_id: id, transaction_status: 'settlement', gross_amount: String(orders.find((o) => o.id === id)?.amount) });
    }
    const t = JSON.parse(String(init?.body)).transaction_details;
    orders.push({ id: t.order_id, amount: t.gross_amount });
    return Response.json({ token: 't', redirect_url: 'https://pay.example/' + t.order_id });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
afterAll(async () => { await prisma.tenant.deleteMany({ where: { id: T } }); });

describe('gateway orders', () => {
  it('settles the bill when the customer pays an earlier link after opening a newer one', async () => {
    const inv = await bill('2039-01');
    const first = await checkout(inv.id);
    await new Promise((r) => setTimeout(r, 5));
    await checkout(inv.id);
    expect((await paid(first)).status).toBe(200);
    expect((await get(inv.id)).status).toBe('lunas');
  });

  it('an earlier link for several months settles exactly those months', async () => {
    const inv = await bill('2039-01');
    const three = await checkout(inv.id, 2);
    await new Promise((r) => setTimeout(r, 5));
    await checkout(inv.id);
    await paid(three);
    expect(await periods('lunas')).toEqual(['2039-01', '2039-02', '2039-03']);
  });

  it('reports a second payment for a bill that was already paid', async () => {
    const inv = await bill('2039-01');
    const first = await checkout(inv.id);
    await new Promise((r) => setTimeout(r, 5));
    const second = await checkout(inv.id);
    await paid(first);
    const dup = () => prisma.activityLog.count({ where: { tenantId: T, action: 'payment_duplicate' } });
    await paid(first); // the gateway repeats its callback
    expect(await dup()).toBe(0);
    await prisma.invoice.update({ where: { id: inv.id }, data: { paidDate: new Date(Date.now() - 3600_000) } });
    await paid(second);
    expect(await dup()).toBe(1);
  });
});

describe('advance payment', () => {
  it('charges full months even when the current bill is prorated and discounted', async () => {
    const inv = await bill('2039-01', { totalAmount: 10000, prorataFactor: 0.1, discountAmount: 5000 });
    expect((await checkout(inv.id, 2)).amount).toBe(10000 + 2 * 100000);
  });

  it('keeps the due date inside the month after the 31st', async () => {
    const inv = await bill('2039-01', { dueDate: new Date('2039-01-31T16:59:59.999Z') });
    await checkout(inv.id, 2);
    const due = (await prisma.invoice.findMany({ where: { customerId: C }, orderBy: { period: 'asc' } })).map((i) => i.dueDate.toISOString());
    expect(due).toEqual(['2039-01-31T16:59:59.999Z', '2039-02-28T16:59:59.999Z', '2039-03-31T16:59:59.999Z']);
  });

  it('a receipt for one month does not settle months from an abandoned online checkout', async () => {
    const inv = await bill('2039-01');
    await checkout(inv.id, 3); // never paid
    expect((await upload(inv.id)).status).toBe(200);
    const v = await prisma.manualPaymentVerification.findFirstOrThrow({ where: { customerId: C } });
    expect((await approve(v.id)).status).toBe(200);
    expect(await periods('lunas')).toEqual(['2039-01']);
  });

  it('a WhatsApp receipt after an abandoned online checkout settles one month', async () => {
    const inv = await bill('2039-01');
    await checkout(inv.id, 3);
    const v = await prisma.manualPaymentVerification.create({
      data: { tenantId: T, customerId: C, invoiceId: inv.id, imageUrl: '/x', senderPhone: '6281', status: 'pending', amount: 100000 },
    });
    await approve(v.id);
    expect(await periods('lunas')).toEqual(['2039-01']);
  });

  it('a receipt for several months settles all of them', async () => {
    const inv = await bill('2039-01');
    await upload(inv.id, 2);
    const v = await prisma.manualPaymentVerification.findFirstOrThrow({ where: { customerId: C } });
    await approve(v.id);
    expect(await periods('lunas')).toEqual(['2039-01', '2039-02', '2039-03']);
  });

  it('a rejected image creates no future bills', async () => {
    const inv = await bill('2039-01');
    expect((await upload(inv.id, 3, 'bad')).status).toBe(400);
    expect(await prisma.invoice.count({ where: { customerId: C } })).toBe(1);
  });
});

describe('isolation', () => {
  it('reactivates once the overdue bill is paid, although the new month is open', async () => {
    await prisma.customer.update({ where: { id: C }, data: { status: 'isolir' } });
    const old = await bill('2026-01', { status: 'jatuh_tempo', dueDate: new Date('2026-01-10') });
    await bill('2039-01');
    await settleInvoices({ tenantId: T, invoiceIds: [old.id], source: 'manual', method: 'tunai' });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status).toBe('active');
  });

  it('stays isolated while another bill is past due, even if not marked yet', async () => {
    await prisma.customer.update({ where: { id: C }, data: { status: 'isolir' } });
    const old = await bill('2026-01', { status: 'jatuh_tempo', dueDate: new Date('2026-01-10') });
    await bill('2026-02', { dueDate: new Date('2026-02-10') });
    await settleInvoices({ tenantId: T, invoiceIds: [old.id], source: 'manual', method: 'tunai' });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status).toBe('isolir');
  });

  it('a due date typed by staff lasts the whole day', async () => {
    await call(invoicesApi.POST, '/x', { token: staff, body: { action: 'generate', period: '2039-05', dueDate: '2039-05-20' } });
    expect((await prisma.invoice.findFirstOrThrow({ where: { customerId: C } })).dueDate.toISOString()).toBe('2039-05-20T16:59:59.999Z');
    const bad = await call(invoicesApi.POST, '/x', { token: staff, body: { action: 'generate', period: '2039-06', dueDate: '2039-02-31' } });
    expect(bad.status).toBe(400);
  });

  it('a payment promise lasts through the promised day', async () => {
    await call(customersApi.POST, '/x', { token: staff, body: { action: 'set_grace_period', customerId: C, gracePeriodUntil: '2039-05-20', gracePeriodReason: 'janji' } });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).gracePeriodUntil?.toISOString()).toBe('2039-05-20T16:59:59.999Z');
  });
});

describe('monthly billing job', () => {
  const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };

  it('does not bill or isolate voucher buyers, but bills customers without a PPPoE user', async () => {
    await customer('voucher-money', { pppoeUser: 'hotspot-628123' });
    await bill('2026-02', { customerId: 'voucher-money', periodKey: null, notes: 'HOTSPOT_VOUCHER:a:628123:b', dueDate: new Date('2026-02-20') });
    at('2026-02-28T18:00:00Z'); // 1 March WIB
    expect((await runCron()).status).toBe(200);
    vi.useRealTimers();
    expect(await prisma.invoice.count({ where: { customerId: 'voucher-money' } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 'voucher-money' } })).status).toBe('active');
    expect(await prisma.invoice.count({ where: { customerId: C } })).toBe(1);
  });

  it('a bill fully covered by referral credit is paid, so nobody is isolated for Rp 0', async () => {
    await prisma.referralReward.create({ data: { tenantId: T, referrerId: C, refereeId: C, beneficiaryId: C, status: 'REWARDED', amount: 100000 } });
    at('2026-02-28T18:00:00Z');
    await runCron();
    vi.setSystemTime(new Date('2026-03-19T18:00:00Z'));
    await runCron();
    vi.useRealTimers();
    const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: C } });
    expect([inv.status, inv.totalAmount, inv.paidAmount]).toEqual(['lunas', 0, 0]);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).status).toBe('active');
  });
});

describe('customer behind a WhatsApp number', () => {
  it('needs the whole number, in any notation', async () => {
    await customer('other-area', { phone: '0857-1234-5678' });
    expect(await findCustomerByPhone('6281212345678', T)).toBeNull();
    expect((await findCustomerByPhone('6285712345678', T))?.id).toBe('other-area');
  });
  it('prefers the subscription over a voucher record with the same number', async () => {
    await customer('v', { phone: '6285711112222', pppoeUser: 'hotspot-6285711112222', createdAt: new Date('2020-01-01') });
    await customer('s', { phone: '085711112222' });
    expect((await findCustomerByPhone('6285711112222', T))?.id).toBe('s');
  });
  it('finds either number of a field holding two', async () => {
    await customer('two', { phone: '0857 3333 4444 / 0813 5555 6666' });
    expect((await findCustomerByPhone('6281355556666', T))?.id).toBe('two');
    expect((await findCustomerByPhone('6285733334444', T))?.id).toBe('two');
  });
});

