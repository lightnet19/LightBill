/**
 * Sixth bug audit: payment links built from the server's own address or sent as
 * bare paths, and the live-chat API handing out rows it should not.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { payReply } from '@/lib/bot-billing';
import * as checkout from '@/app/api/payment/checkout/route';
import * as chat from '@/app/api/chat/route';

const ISP = 'https://billing.isp-audit.id';
const INVOICE = 'inv-link-audit';
const OTHER = 'tenant-link-audit';
const CUSTOMER = 'cust-link-audit';

async function invoice(paymentUrl: string | null = null) {
  await prisma.customer.create({ data: { id: CUSTOMER, tenantId: FX.tenantId, name: 'Tautan', routerId: FX.routerId, packageId: FX.packageId, pppoeUser: 'tautan-audit', status: 'active' } });
  await prisma.invoice.create({ data: { id: INVOICE, tenantId: FX.tenantId, customerId: CUSTOMER, period: '2026-09', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date(), paymentUrl } });
}

let before: { paymentGateway: string; lnbServerUrl: string | null; xenditApiKey: string | null };
const gateway = async (data: Partial<typeof before>) => {
  before = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId }, select: { paymentGateway: true, lnbServerUrl: true, xenditApiKey: true } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { lnbServerUrl: ISP, ...data } });
};

afterEach(async () => {
  vi.unstubAllGlobals();
  if (before) await prisma.tenant.update({ where: { id: FX.tenantId }, data: before });
  before = undefined as never;
  await prisma.paymentTransaction.deleteMany({ where: { invoiceId: INVOICE } });
  await prisma.invoice.deleteMany({ where: { id: INVOICE } });
  await prisma.chatConversation.deleteMany({ where: { customerId: { in: [CUSTOMER, `${OTHER}-c`] } } });
  await prisma.customer.deleteMany({ where: { id: CUSTOMER } });
  await prisma.tenant.deleteMany({ where: { id: OTHER } });
});

describe('payment links', () => {
  const pay = async () => call(checkout.POST, 'http://localhost:3000/api/payment/checkout', { token: await staffToken('admin'), body: { invoiceId: INVOICE } });

  it("uses the ISP's address, not the server's own", async () => {
    await gateway({ paymentGateway: 'simulator' });
    await invoice();
    expect((await pay()).status).toBe(200);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: INVOICE } })).paymentUrl).toBe(`${ISP}/invoice/${INVOICE}`);
  });

  it('sends the customer back there after a Xendit payment', async () => {
    await gateway({ paymentGateway: 'xendit', xenditApiKey: 'xnd-audit' });
    await invoice();
    let sent: Record<string, string> = {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ id: 'x1', invoice_url: 'https://checkout.xendit.co/x1' }));
    }));
    expect((await pay()).status).toBe(200);
    expect(sent.success_redirect_url).toBe(`${ISP}/dashboard`);
  });

  it('the bot sends the full address of the invoice page, not an earlier payment', async () => {
    await gateway({});
    await invoice(`/invoice/${INVOICE}?ref=T-1`);
    const text = await payReply({ id: CUSTOMER, name: 'Tautan', tenantId: FX.tenantId }, 'whatsapp');
    expect(text).toContain(`${ISP}/invoice/${INVOICE}`);
    expect(text).not.toContain('ref=T-1');
  });

  it('the upgrade clears saved links that point at the server itself', async () => {
    await invoice(`https://localhost:3000/invoice/${INVOICE}`);
    await prisma.$executeRawUnsafe(readFileSync('prisma/migrations/0015_payment_link_host/migration.sql', 'utf8'));
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: INVOICE } })).paymentUrl).toBeNull();
  });
});

describe('live chat', () => {
  const open = async (customerId: string) => call(chat.POST, '/api/chat', { token: await staffToken('admin'), body: { customerId } });

  it("cannot be opened for another ISP's customer", async () => {
    await prisma.tenant.create({ data: { id: OTHER, name: 'ISP Lain', slug: OTHER } });
    await prisma.customer.create({ data: { id: `${OTHER}-c`, tenantId: OTHER, routerId: FX.routerId, packageId: FX.packageId, name: 'Orang Lain', pppoeUser: 'lain', pppoePass: 'rahasia-lain', status: 'active' } });
    const res = await open(`${OTHER}-c`);
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('Orang Lain');
  });

  it('returns no password or 2FA fields of the customer or the assigned staff', async () => {
    await invoice();
    await prisma.chatConversation.create({ data: { tenantId: FX.tenantId, customerId: CUSTOMER, channel: 'web', status: 'open', openKey: `${FX.tenantId}:${CUSTOMER}`, assignedTo: FX.staffId('admin') } });
    const res = await open(CUSTOMER);
    expect(res.status).toBe(201);
    expect(res.text).toContain('"staff":{"id"');
    expect(res.text).not.toMatch(/passwordHash|totpSecret|pppoePass|portalPassword|idNumber/);
  });
});
