/**
 * Tripay and Duitku: an ISP can switch to the live API (migration 0006).
 * Before, both were hard-wired to their sandbox, so no real payment could
 * be taken through them.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as tenantApi from '@/app/api/tenant/route';
import * as clientCheckout from '@/app/api/client/payment/checkout/route';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';

const C = 'cust-gwmode';
let seq = 0;
let urls: string[] = [];

beforeEach(async () => {
  seq = 0; // invoices are deleted per test; keeps periods valid (month <= 12) whatever the test order
  urls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    urls.push(String(url));
    const body = String(url).includes('duitku')
      ? { statusCode: '00', vaNumber: '8800123', paymentUrl: 'https://duitku.example/pay' }
      : { success: true, data: { pay_code: '8800123', expired_time: Math.floor(Date.now() / 1000) + 86400 } };
    return new Response(JSON.stringify(body));
  }));
  await prisma.paymentTransaction.deleteMany({ where: { invoice: { customerId: C } } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.upsert({
    where: { id: C }, update: {},
    create: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Gateway', phone: '081255550001', address: 'x', status: 'active' },
  });
  await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: {
      tripayApiKey: 'tripay-key', tripayPrivateKey: 'tripay-private', tripayMerchantCode: 'T0001', tripayIsProduction: false,
      duitkuApiKey: 'duitku-key', duitkuMerchantCode: 'D0001', duitkuIsProduction: false,
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await prisma.paymentTransaction.deleteMany({ where: { invoice: { customerId: C } } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.deleteMany({ where: { id: C } });
  await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: { paymentGateway: 'none', tripayApiKey: null, tripayPrivateKey: null, tripayMerchantCode: null, tripayIsProduction: false, duitkuApiKey: null, duitkuMerchantCode: null, duitkuIsProduction: false },
  });
});

async function invoice() {
  seq++;
  const period = `2032-${String(seq).padStart(2, '0')}`;
  return prisma.invoice.create({
    data: { tenantId: FX.tenantId, customerId: C, period, periodKey: period, amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2032-01-10') },
  });
}

const saveSettings = async (body: Record<string, unknown>) =>
  call(tenantApi.PUT, '/api/tenant', { method: 'PUT', token: await staffToken('owner'), body });

describe('production mode setting', () => {
  it('is saved and shown for Tripay and Duitku, off by default', async () => {
    let got = await call(tenantApi.GET, '/api/tenant', { token: await staffToken('owner') });
    expect(got.json).toMatchObject({ tripayIsProduction: false, duitkuIsProduction: false });
    expect((await saveSettings({ tripayIsProduction: true, duitkuIsProduction: true })).status).toBe(200);
    got = await call(tenantApi.GET, '/api/tenant', { token: await staffToken('owner') });
    expect(got.json).toMatchObject({ tripayIsProduction: true, duitkuIsProduction: true });
  });
});

describe.each([
  ['tripay', 'tripay.co.id/api/transaction/create', 'tripay.co.id/api-sandbox/'],
  ['duitku', 'passport.duitku.com/', 'sandbox.duitku.com/'],
] as const)('%s', (gw, live, sandbox) => {
  const flag = gw === 'tripay' ? 'tripayIsProduction' : 'duitkuIsProduction';
  const setMode = (production: boolean) =>
    prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: gw, [flag]: production } });

  it('uses the sandbox until production mode is on', async () => {
    await setMode(false);
    const inv = await invoice();
    const res = await call(clientCheckout.POST, '/api/client/payment/checkout', { token: await clientToken(C), body: { invoiceId: inv.id, paymentChannel: 'BCA_VA' } });
    expect(res.status).toBe(200);
    expect(urls.at(-1)).toContain(sandbox);
  });

  it('uses the live API from the customer portal once production mode is on', async () => {
    await setMode(true);
    const inv = await invoice();
    const res = await call(clientCheckout.POST, '/api/client/payment/checkout', { token: await clientToken(C), body: { invoiceId: inv.id, paymentChannel: 'BCA_VA' } });
    expect(res.status).toBe(200);
    expect(urls.at(-1)).toContain(live);
  });

  it('uses the live API from the invoice page once production mode is on', async () => {
    await setMode(true);
    const inv = await invoice();
    const res = await call(publicInvoice.POST, `/api/public/invoice/${inv.id}`, { params: { id: inv.id }, body: { paymentChannel: 'BCA_VA' } });
    expect(res.status).toBe(200);
    expect(urls.at(-1)).toContain(live);
  });
});
