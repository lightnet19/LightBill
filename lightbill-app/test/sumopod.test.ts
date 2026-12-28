/**
 * SumoPod has no status check, so the signed webhook alone decides that money
 * arrived: it must be verified per ISP, match the order and settle once.
 */
import crypto from 'crypto';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { resetRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/client-ip';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';
import * as clientCheckout from '@/app/api/client/payment/checkout/route';
import * as staffCheckout from '@/app/api/payment/checkout/route';
import * as webhook from '@/app/api/payment/sumopod/webhook/route';
import * as tenantRoute from '@/app/api/tenant/route';
import * as hotspotStatus from '@/app/api/payment/hotspot/status/route';
import { createHotspotOrder } from '@/lib/payment/hotspot-order';

const C = 'cust-sumopod';
const SECRET = `whsec_${Buffer.from('rahasia-webhook-sumopod-uji').toString('base64')}`;
let sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
let reply: () => Response;
let slug = '';

function stubSumopod() {
  reply = () => new Response(JSON.stringify({ payment_id: 'pay-1', payment_link_url: 'https://pay.sumopod.example/pay-1' }));
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes('sumopod')) {
      sent.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return reply();
    }
    return new Response('{}');
  }));
}

const bill = (period: string, over: Record<string, unknown> = {}) =>
  prisma.invoice.create({
    data: {
      tenantId: FX.tenantId, customerId: C, period, periodKey: period, amount: 100000, baseAmount: 100000,
      totalAmount: 113000, status: 'terbit', dueDate: new Date('2036-01-10'), ...over,
    },
  });

const pay = (invoiceId: string, body: Record<string, unknown> = { paymentChannel: 'QRIS' }) =>
  call(publicInvoice.POST, `/api/public/invoice/${invoiceId}`, { method: 'POST', body, params: { id: invoiceId } });

/** A notification as SumoPod sends it, signed like Svix. */
async function notify(event: string, orderId: string, amount: number, opts: { secret?: string; tenant?: string; signature?: string } = {}) {
  const raw = JSON.stringify({ event_type: event, data: { payment_id: 'pay-1', order_id: orderId, amount, payment_method: 'qris' } });
  const key = Buffer.from((opts.secret ?? SECRET).replace('whsec_', ''), 'base64');
  const signature = opts.signature ?? `v1,${crypto.createHmac('sha256', key).update(`msg_1.1700000000.${raw}`).digest('base64')}`;
  const res = await webhook.POST(new NextRequest(`http://localhost/api/payment/sumopod/webhook?tenant=${opts.tenant ?? slug}`, {
    method: 'POST',
    headers: { 'svix-id': 'msg_1', 'svix-timestamp': '1700000000', 'svix-signature': signature },
    body: raw,
  }));
  return res.status;
}

const statusOf = async (id: string) => (await prisma.invoice.findUniqueOrThrow({ where: { id } })).status;
const orderId = () => sent.at(-1)!.body.order_id as string;

beforeEach(async () => {
  sent = [];
  stubSumopod();
  // Every test calls from the same address; the checkout allows 10 a minute.
  await resetRateLimit(`public_invoice_checkout:ip:${getClientIp(new Request('http://test.local'))}`);
  await prisma.paymentTransaction.deleteMany({ where: { gateway: 'sumopod' } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.upsert({
    where: { id: C }, update: {},
    create: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan SumoPod', phone: '081266660099', address: 'x', status: 'active' },
  });
  ({ slug } = await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: { paymentGateway: 'sumopod', sumopodApiKey: 'sk-sandbox-uji', sumopodWebhookSecret: SECRET, sumopodIsProduction: false },
  }));
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await prisma.paymentTransaction.deleteMany({ where: { gateway: 'sumopod' } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.invoice.deleteMany({ where: { notes: { startsWith: 'HOTSPOT_VOUCHER:' }, customer: { phone: '6281299990000' } } });
  await prisma.customer.deleteMany({ where: { OR: [{ id: C }, { phone: '6281299990000' }] } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'none', sumopodApiKey: null, sumopodWebhookSecret: null } });
});

describe('SumoPod checkout', () => {
  it('asks the sandbox for the invoice total and sends the customer there', async () => {
    const inv = await bill('2036-01');
    const res = await pay(inv.id);
    expect(res.json).toMatchObject({ gateway: 'sumopod', paymentUrl: 'https://pay.sumopod.example/pay-1' });
    expect(sent[0].url).toBe('https://api-pay-sandbox.sumopod.com/api/v1/payments');
    expect(sent[0].headers['X-Api-Key']).toBe('sk-sandbox-uji');
    expect(sent[0].body).toMatchObject({ amount: 113000, currency: 'IDR', payment_method_type_code: 'QRIS' });
  });

  it('uses the live server when the ISP switched it on', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { sumopodIsProduction: true } });
    await pay((await bill('2036-01')).id);
    expect(sent[0].url).toBe('https://api-pay.sumopod.com/api/v1/payments');
  });

  it('charges the chosen oldest months as one order', async () => {
    const [a, b] = [await bill('2036-01'), await bill('2036-02')];
    await pay(a.id, { bills: 2 });
    expect(sent[0].body.amount).toBe(226000);
    expect(await notify('payment.completed', orderId(), 226000)).toBe(200);
    expect([await statusOf(a.id), await statusOf(b.id)]).toEqual(['lunas', 'lunas']);
  });

  it('works from the customer portal and keeps a staff link on our invoice page', async () => {
    const inv = await bill('2036-01');
    const portal = await call(clientCheckout.POST, '/api/client/payment/checkout', {
      method: 'POST', token: await clientToken(C), body: { invoiceId: inv.id },
    });
    expect(portal.json.paymentUrl).toBe('https://pay.sumopod.example/pay-1');
    const staff = await call(staffCheckout.POST, '/api/payment/checkout', {
      method: 'POST', token: await staffToken('owner'), body: { invoiceId: inv.id },
    });
    expect(staff.json.paymentUrl).toMatch(new RegExp(`/invoice/${inv.id}$`));
  });

  it('reports a refusal and records no order', async () => {
    reply = () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
    const res = await pay((await bill('2036-01')).id);
    expect(res.status).toBe(502);
    expect(await prisma.paymentTransaction.count({ where: { gateway: 'sumopod' } })).toBe(0);
  });

  it('sells a hotspot voucher and still finds it by the buyer token', async () => {
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId } });
    const pkg = await prisma.package.findUniqueOrThrow({ where: { id: FX.packageId } });
    const order = await createHotspotOrder({ tenant, pkg, routerId: FX.routerId, phone: '6281299990000' });
    if (!order.ok) throw new Error(order.error);
    await pay(order.invoiceId);
    expect(sent[0].body.success_return_url).toMatch(`/hotspot/buy?token=${order.token}`);
    expect(await notify('payment.completed', orderId(), pkg.price)).toBe(200);
    const status = await call(hotspotStatus.GET, `/api/payment/hotspot/status?token=${order.token}`);
    expect(status.json.status).toBe('PAID');
  });
});

describe('SumoPod webhook', () => {
  async function ordered() {
    const inv = await bill('2036-01');
    await pay(inv.id);
    return { inv, order: orderId() };
  }

  it('settles once, and a resent notification changes nothing', async () => {
    const { inv, order } = await ordered();
    expect(await notify('payment.completed', order, 113000)).toBe(200);
    expect(await notify('payment.completed', order, 113000)).toBe(200);
    expect(await statusOf(inv.id)).toBe('lunas');
    expect(await prisma.paymentTransaction.findUniqueOrThrow({ where: { externalRef: order } })).toMatchObject({ status: 'paid' });
  });

  it.each([
    ['a forged signature', { signature: 'v1,AAAA' }],
    ['another secret', { secret: `whsec_${Buffer.from('bukan-rahasianya').toString('base64')}` }],
    ['an unknown ISP', { tenant: 'tidak-ada' }],
  ])('refuses %s', async (_name, opts) => {
    const { inv, order } = await ordered();
    expect(await notify('payment.completed', order, 113000, opts)).toBe(401);
    expect(await statusOf(inv.id)).toBe('terbit');
  });

  it('refuses everything until the ISP has saved its signing secret', async () => {
    const { inv, order } = await ordered();
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { sumopodWebhookSecret: null } });
    expect(await notify('payment.completed', order, 113000)).toBe(401);
    expect(await statusOf(inv.id)).toBe('terbit');
    // "Save & Test" comes before the secret exists.
    expect(await notify('payment.test', order, 0, { signature: 'none' })).toBe(200);
    expect(await statusOf(inv.id)).toBe('terbit');
  });

  it('refuses a payment smaller than the bill', async () => {
    const { inv, order } = await ordered();
    expect(await notify('payment.completed', order, 100000)).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
  });

  it('does not let one ISP settle the order of another', async () => {
    const { inv, order } = await ordered();
    const other = await prisma.tenant.upsert({
      where: { id: 'tenant-sumopod-lain' }, update: { sumopodWebhookSecret: SECRET },
      create: { id: 'tenant-sumopod-lain', name: 'ISP Lain', slug: 'isp-sumopod-lain', sumopodWebhookSecret: SECRET },
    });
    expect(await notify('payment.completed', order, 113000, { tenant: other.slug })).toBe(404);
    expect(await statusOf(inv.id)).toBe('terbit');
    await prisma.tenant.delete({ where: { id: other.id } });
  });

  it('records an expired link without touching the bill', async () => {
    const { inv, order } = await ordered();
    expect(await notify('payment.expired', order, 113000)).toBe(200);
    expect(await statusOf(inv.id)).toBe('terbit');
    expect(await prisma.paymentTransaction.findUniqueOrThrow({ where: { externalRef: order } })).toMatchObject({ status: 'expired' });
  });
});

describe('SumoPod settings', () => {
  it('stores the keys encrypted and never sends them back', async () => {
    const token = await staffToken('owner');
    const put = await call(tenantRoute.PUT, '/api/tenant', { method: 'PUT', token, body: { sumopodApiKey: ' sk-baru ', sumopodWebhookSecret: SECRET } });
    expect(put.status).toBe(200);
    const [raw] = await prisma.$queryRawUnsafe<{ sumopodApiKey: string; sumopodWebhookSecret: string }[]>(
      `SELECT "sumopodApiKey", "sumopodWebhookSecret" FROM "Tenant" WHERE id = '${FX.tenantId}'`,
    );
    expect(`${raw.sumopodApiKey} ${raw.sumopodWebhookSecret}`).not.toContain('sk-baru');
    expect(raw.sumopodWebhookSecret).not.toContain('whsec_');
    const get = await call(tenantRoute.GET, '/api/tenant', { token });
    expect(get.text).not.toContain('sk-baru');
    expect(get.text).not.toContain('whsec_');
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId } })).sumopodApiKey).toBe('sk-baru');
  });

  it('lets only the owner change them', async () => {
    const res = await call(tenantRoute.PUT, '/api/tenant', { method: 'PUT', token: await staffToken('admin'), body: { sumopodWebhookSecret: 'whsec_Zm9v' } });
    expect(res.status).toBe(403);
  });
});
