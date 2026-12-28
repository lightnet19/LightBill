/**
 * Online checkout: the gateway must be asked for what the invoice really
 * costs (tax and admin fee included), or settlement later refuses the
 * payment as underpaid, and only payable invoices can be checked out.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import * as clientCheckout from '@/app/api/client/payment/checkout/route';
import * as staffCheckout from '@/app/api/payment/checkout/route';
import * as publicCheckout from '@/app/api/public/[tenantSlug]/checkout/route';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';

const C = 'cust-checkout';
let seq = 0;
let gateway: { url: string; body: Record<string, unknown> }[] = [];

function stubGateways() {
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    gateway.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
    return new Response(JSON.stringify(String(url).includes('xendit')
      ? { id: 'xnd-1', invoice_url: 'https://checkout.xendit.example/1' }
      : { token: 'snap-1', redirect_url: 'https://app.midtrans.example/1' }));
  }));
}

/** Gross amount the gateway was asked to collect. */
const asked = () => {
  const b = gateway.at(-1)!.body;
  return (b.transaction_details as { gross_amount?: number } | undefined)?.gross_amount ?? (b.amount as number);
};

async function invoice(over: Record<string, unknown> = {}) {
  seq++;
  return prisma.invoice.create({
    data: {
      tenantId: FX.tenantId, customerId: C, period: `2031-${String(seq).padStart(2, '0')}`, periodKey: `2031-${String(seq).padStart(2, '0')}`,
      amount: 100000, baseAmount: 100000, taxRate: 0.11, taxAmount: 11000, adminFee: 2000, totalAmount: 113000,
      status: 'terbit', dueDate: new Date('2031-01-10'), ...over,
    },
  });
}

async function setGateway(paymentGateway: string) {
  await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: {
      paymentGateway, midtransServerKey: 'SB-Mid-server-test', xenditApiKey: 'xnd_test',
      enablePPN: true, ppnRate: 11, ppnType: 'exclusive', enableAdminFee: true, adminFeeType: 'flat', adminFeeValue: 2000,
    },
  });
}

beforeEach(async () => {
  seq = 0; // invoices are deleted per test; keeps periods valid (month <= 12) whatever the test order
  gateway = [];
  stubGateways();
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.upsert({
    where: { id: C }, update: {},
    create: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Checkout', phone: '081266660001', address: 'x', status: 'active' },
  });
  await setGateway('midtrans');
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.deleteMany({ where: { id: C } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'none', midtransServerKey: null, xenditApiKey: null, enablePPN: false, enableAdminFee: false } });
});

const payAsClient = async (body: Record<string, unknown>) =>
  call(clientCheckout.POST, '/api/client/payment/checkout', { token: await clientToken(C), body });
const payAsStaff = async (invoiceId: string) =>
  call(staffCheckout.POST, '/api/payment/checkout', { token: await staffToken('admin'), body: { invoiceId } });

describe('customer portal checkout', () => {
  it.each(['midtrans', 'xendit'])('asks %s for the total incl. tax and admin fee', async (gw) => {
    await setGateway(gw);
    const inv = await invoice();
    expect((await payAsClient({ invoiceId: inv.id })).status).toBe(200);
    expect(asked()).toBe(113000);
  });

  it('adds the total of each month paid in advance', async () => {
    const inv = await invoice();
    expect((await payAsClient({ invoiceId: inv.id, advanceMonths: 2 })).status).toBe(200);
    expect(asked()).toBe(3 * 113000);
  });

  it('a payment of the amount asked settles the invoice', async () => {
    const inv = await invoice();
    await payAsClient({ invoiceId: inv.id });
    const res = await settleInvoices({ tenantId: FX.tenantId, invoiceIds: [inv.id], source: 'gateway', gateway: 'midtrans', method: 'qris', receivedAmount: asked() });
    expect(res.settledIds).toEqual([inv.id]);
  });

  it.each(['batal', 'draft', 'lunas'])('refuses a %s invoice', async (status) => {
    const inv = await invoice({ status });
    expect((await payAsClient({ invoiceId: inv.id })).status).toBe(400);
    expect(gateway).toHaveLength(0);
  });

  it('accepts an overdue invoice', async () => {
    const inv = await invoice({ status: 'jatuh_tempo' });
    expect((await payAsClient({ invoiceId: inv.id })).status).toBe(200);
  });

  it('does not add a cancelled month to an advance payment', async () => {
    const inv = await invoice();
    await invoice({ status: 'batal' }); // next month, cancelled
    expect((await payAsClient({ invoiceId: inv.id, advanceMonths: 1 })).status).toBe(200);
    expect(asked()).toBe(113000);
  });

  it('refuses another customer\'s invoice', async () => {
    const inv = await invoice();
    const res = await call(clientCheckout.POST, '/api/client/payment/checkout', { token: await clientToken(FX.customerActive), body: { invoiceId: inv.id } });
    expect(res.status).toBe(404);
  });
});

describe('payment link made by staff', () => {
  it.each(['midtrans', 'xendit'])('asks %s for the total incl. tax and admin fee', async (gw) => {
    await setGateway(gw);
    const inv = await invoice();
    expect((await payAsStaff(inv.id)).status).toBe(200);
    expect(asked()).toBe(113000);
  });

  it.each(['batal', 'draft'])('refuses a %s invoice', async (status) => {
    const inv = await invoice({ status });
    expect((await payAsStaff(inv.id)).status).toBe(400);
    expect(gateway).toHaveLength(0);
  });
});

describe('public pay page checkout', () => {
  it('asks for the total incl. tax and admin fee', async () => {
    const inv = await invoice();
    const t = (await prisma.tenant.findUnique({ where: { id: FX.tenantId } }))!;
    const res = await call(publicCheckout.POST, `/api/public/${t.slug}/checkout`, {
      params: { tenantSlug: t.slug }, body: { customerId: C, invoiceIds: [inv.id] },
    });
    expect(res.status).toBe(200);
    expect(asked()).toBe(113000);
  });
});

describe('invoice page checkout', () => {
  it('asks for the total incl. tax and admin fee', async () => {
    const inv = await invoice();
    expect((await call(publicInvoice.POST, `/api/public/invoice/${inv.id}`, { params: { id: inv.id }, body: {} })).status).toBe(200);
    expect(asked()).toBe(113000);
  });

  it.each(['batal', 'draft'])('refuses a %s invoice', async (status) => {
    const inv = await invoice({ status });
    expect((await call(publicInvoice.POST, `/api/public/invoice/${inv.id}`, { params: { id: inv.id }, body: {} })).status).toBe(400);
    expect(gateway).toHaveLength(0);
  });
});
