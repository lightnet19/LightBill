import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createHash, createHmac } from 'crypto';
import prisma from '@/lib/prisma';
import { midtransSignature } from '@/lib/payment/verify';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';
import * as gatewayWebhook from '@/app/api/payment/webhook/route';
import * as tripayWebhook from '@/app/api/payment/tripay/webhook/route';
import * as duitkuWebhook from '@/app/api/payment/duitku/webhook/route';
import * as simulatorWebhook from '@/app/api/payment/simulator/webhook/route';
import { NextRequest } from 'next/server';

const SERVER_KEY = 'midtrans-server-key';
const XENDIT_TOKEN = 'xendit-callback-token';
const TRIPAY_PRIVATE = 'tripay-private-key';
const DUITKU_KEY = 'duitku-api-key';

let seq = 0;
async function invoiceWith(externalId: string, total = 100000) {
  seq++;
  return prisma.invoice.create({
    data: {
      tenantId: FX.tenantId, customerId: FX.customerActive, period: `2031-${seq}`,
      amount: total, totalAmount: total, status: 'terbit', dueDate: new Date(), externalId,
    },
  });
}
const statusOf = async (id: string) => (await prisma.invoice.findUnique({ where: { id } }))?.status;
const mockFetch = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))));

beforeAll(async () => {
  await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: {
      midtransServerKey: SERVER_KEY, xenditApiKey: 'xnd_test', xenditCallbackToken: XENDIT_TOKEN,
      tripayPrivateKey: TRIPAY_PRIVATE, duitkuApiKey: DUITKU_KEY,
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SIMULATOR_SECRET;
});

describe('P2-2 Midtrans', () => {
  const notify = (orderId: string, gross: string, signature?: string) =>
    call(gatewayWebhook.POST, '/api/payment/webhook', {
      headers: { 'x-forwarded-for': '203.0.113.200' },
      body: {
        order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement',
        signature_key: signature ?? midtransSignature(orderId, '200', gross, SERVER_KEY),
      },
    });

  it('rejects a forged signature', async () => {
    const inv = await invoiceWith('MID-1');
    const r = await notify('MID-1', '100000.00', 'f'.repeat(128));
    expect(r.status).toBe(401);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('settles when signature and gateway status agree', async () => {
    const inv = await invoiceWith('MID-2');
    mockFetch({ order_id: 'MID-2', transaction_status: 'settlement', fraud_status: 'accept', gross_amount: '100000.00' });
    expect((await notify('MID-2', '100000.00')).status).toBe(200);
    expect(await statusOf(inv.id)).toBe('lunas');
  });
  it('does not settle an underpaid order', async () => {
    const inv = await invoiceWith('MID-3', 250000);
    mockFetch({ order_id: 'MID-3', transaction_status: 'settlement', gross_amount: '1000.00' });
    expect((await notify('MID-3', '1000.00')).status).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('does not settle when the gateway reports another order', async () => {
    const inv = await invoiceWith('MID-4');
    mockFetch({ order_id: 'OTHER', transaction_status: 'settlement', gross_amount: '100000.00' });
    expect((await notify('MID-4', '100000.00')).status).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
});

describe('P2-3 Xendit', () => {
  const notify = (externalId: string, token?: string, extra: Record<string, unknown> = {}) =>
    call(gatewayWebhook.POST, '/api/payment/webhook', {
      headers: { 'x-forwarded-for': '203.0.113.201', ...(token ? { 'x-callback-token': token } : {}) },
      body: { external_id: externalId, status: 'PAID', id: 'body-supplied-id', ...extra },
    });

  it('rejects a missing or wrong callback token', async () => {
    const inv = await invoiceWith('XND-1');
    expect((await notify('XND-1')).status).toBe(401);
    expect((await notify('XND-1', 'wrong')).status).toBe(401);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('verifies by our external id, ignoring ids from the body (replay of another paid invoice)', async () => {
    const inv = await invoiceWith('XND-2');
    // The gateway has a PAID invoice for a different order only.
    mockFetch([{ id: 'body-supplied-id', external_id: 'SOMEONE-ELSE', status: 'PAID', paid_amount: 100000 }]);
    expect((await notify('XND-2', XENDIT_TOKEN)).status).toBe(200);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('asks Xendit to send it again when the check itself fails', async () => {
    const inv = await invoiceWith('XND-4');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error_code: 'INVALID_API_KEY' }), { status: 401 })));
    expect((await notify('XND-4', XENDIT_TOKEN)).status).toBe(502);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('settles a genuinely paid invoice', async () => {
    const inv = await invoiceWith('XND-3');
    mockFetch([{ id: 'x1', external_id: 'XND-3', status: 'PAID', paid_amount: 100000 }]);
    expect((await notify('XND-3', XENDIT_TOKEN)).status).toBe(200);
    expect(await statusOf(inv.id)).toBe('lunas');
  });
});

describe('P2-4 Tripay & Duitku', () => {
  async function tx(gateway: string, ref: string, total = 100000) {
    const inv = await invoiceWith(ref, total);
    await prisma.paymentTransaction.create({
      data: { tenantId: FX.tenantId, invoiceId: inv.id, gateway, externalRef: ref, amount: total, fee: 0, totalPaid: total, status: 'pending' },
    });
    return inv;
  }
  const tripay = (payload: object, signature?: string) => {
    const raw = JSON.stringify(payload);
    const sig = signature ?? createHmac('sha256', TRIPAY_PRIVATE).update(raw).digest('hex');
    return tripayWebhook.POST(new NextRequest('http://test.local/api/payment/tripay/webhook', {
      method: 'POST', body: raw, headers: { 'x-callback-signature': sig, 'x-callback-event': 'payment_status' },
    }));
  };

  it('Tripay rejects a forged signature', async () => {
    const inv = await tx('tripay', 'TRP-1');
    const r = await tripay({ merchant_ref: 'TRP-1', status: 'PAID', total_amount: 100000 }, 'a'.repeat(64));
    expect(r.status).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('Tripay does not settle an underpaid callback', async () => {
    const inv = await tx('tripay', 'TRP-2', 200000);
    const r = await tripay({ merchant_ref: 'TRP-2', status: 'PAID', total_amount: 5000 });
    expect(r.status).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('Tripay settles a valid callback', async () => {
    const inv = await tx('tripay', 'TRP-3');
    expect((await tripay({ merchant_ref: 'TRP-3', status: 'PAID', total_amount: 100000 })).status).toBe(200);
    expect(await statusOf(inv.id)).toBe('lunas');
  });
  it('Tripay ignores transactions of another gateway', async () => {
    const inv = await tx('duitku', 'TRP-4');
    expect((await tripay({ merchant_ref: 'TRP-4', status: 'PAID', total_amount: 100000 })).status).toBe(404);
    expect(await statusOf(inv.id)).toBe('terbit');
  });
  it('Duitku settles a correctly signed callback and rejects a forged one', async () => {
    const inv = await tx('duitku', 'DTK-1');
    const sig = (amount: string) => createHash('md5').update('M001' + amount + 'DTK-1' + DUITKU_KEY).digest('hex');
    const send = (amount: string, signature: string) => call(duitkuWebhook.POST, '/api/payment/duitku/webhook', {
      body: { merchantCode: 'M001', amount, merchantOrderId: 'DTK-1', resultCode: '00', signature },
    });
    expect((await send('100000', 'b'.repeat(32))).status).toBe(400);
    expect(await statusOf(inv.id)).toBe('terbit');
    expect((await send('100000', sig('100000'))).status).toBe(200);
    expect(await statusOf(inv.id)).toBe('lunas');
  });
});

describe('P2-5 simulator signature', () => {
  it('requires a valid HMAC when SIMULATOR_SECRET is set', async () => {
    process.env.SIMULATOR_SECRET = 'sim-secret';
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'simulator' } });
    try {
      const inv = await invoiceWith('SIM-1');
      await prisma.paymentTransaction.create({
        data: { tenantId: FX.tenantId, invoiceId: inv.id, gateway: 'simulator', externalRef: 'SIM-1', amount: 100000, fee: 0, totalPaid: 100000, status: 'pending' },
      });
      const raw = JSON.stringify({ externalRef: 'SIM-1', status: 'paid' });
      const send = (sig: string) => simulatorWebhook.POST(new NextRequest('http://test.local/api/payment/simulator/webhook', {
        method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-simulator-signature': sig },
      }));
      expect((await send('c'.repeat(64))).status).toBe(401);
      expect(await statusOf(inv.id)).toBe('terbit');
      expect((await send(createHmac('sha256', 'sim-secret').update(raw).digest('hex'))).status).toBe(200);
      expect(await statusOf(inv.id)).toBe('lunas');
    } finally {
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'none' } });
    }
  });
});

describe('transaction-based gateways settle by PaymentTransaction reference', () => {
  it('settles an invoice whose own externalId differs from the transaction ref (real invoice-page flow)', async () => {
    process.env.SIMULATOR_SECRET = 'sim-secret';
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'simulator' } });
    try {
      const inv = await invoiceWith('HOT-order-id-from-checkout');
      await prisma.paymentTransaction.create({
        data: { tenantId: FX.tenantId, invoiceId: inv.id, gateway: 'simulator', externalRef: 'SIM-real-flow', amount: 100000, fee: 0, totalPaid: 100000, status: 'pending' },
      });
      const raw = JSON.stringify({ externalRef: 'SIM-real-flow', status: 'paid' });
      const res = await simulatorWebhook.POST(new NextRequest('http://test.local/api/payment/simulator/webhook', {
        method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-simulator-signature': createHmac('sha256', 'sim-secret').update(raw).digest('hex') },
      }));
      expect(res.status).toBe(200);
      expect(await statusOf(inv.id)).toBe('lunas');
      // The invoice keeps its own id, so a hotspot buyer can still poll by it.
      expect((await prisma.invoice.findUnique({ where: { id: inv.id } }))?.externalId).toBe('HOT-order-id-from-checkout');
    } finally {
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'none' } });
    }
  });
});
