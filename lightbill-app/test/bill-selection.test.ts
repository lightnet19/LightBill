/**
 * Every message about a bill names the same one: the oldest unpaid invoice,
 * with its total incl. tax and fees. Paid, cancelled and draft invoices are
 * never presented as something to pay, and an overdue one is never "lunas".
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('@whiskeysockets/baileys', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@whiskeysockets/baileys')>()),
  delay: async () => {}, // no typing pauses
}));
vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  runBlastJob: vi.fn(async () => {}), // keep the queue, send nothing
}));

import prisma from '@/lib/prisma';
import { getWaEngine, answerWithBot } from '@/lib/whatsapp-engine';
import { oldestUnpaidInvoice } from '@/lib/bot-billing';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as waApi from '@/app/api/whatsapp/route';
import * as isolir from '@/app/api/isolir/lookup/route';
import * as verifikasi from '@/app/api/finance/verifikasi/route';
import * as finance from '@/app/api/finance/route';
const waEngine = getWaEngine(FX.tenantId);

const OTHER = 'tenant-bill-other';
const C = 'cust-bill';
const X = 'cust-bill-other';
const PHONE = '081255509911';

const inv = (period: string, status: string, total: number, dueDate = new Date(`${period}-10T16:59:59Z`)) =>
  prisma.invoice.create({ data: { id: `bill-${period}`, tenantId: FX.tenantId, customerId: C, period, amount: total - 13000, totalAmount: total, status, dueDate } });

async function clean() {
  waEngine.blastJob = null;
  await prisma.manualPaymentVerification.deleteMany({ where: { customerId: { in: [C, X] } } });
  await prisma.invoice.deleteMany({ where: { customerId: { in: [C, X] } } });
  await prisma.ticket.deleteMany({ where: { customerId: { in: [C, X] } } });
  await prisma.customer.deleteMany({ where: { id: { in: [C, X] } } });
  await prisma.router.deleteMany({ where: { tenantId: OTHER } });
  await prisma.package.deleteMany({ where: { tenantId: OTHER } });
  await prisma.tenant.deleteMany({ where: { id: OTHER } });
}

beforeEach(async () => {
  await clean();
  vi.stubEnv('NEXTAUTH_URL', 'https://isp.example');
  await prisma.customer.create({ data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Budi Tagihan', phone: PHONE, address: 'x', pppoeUser: 'bill-user', status: 'active' } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(clean);

const post = async (body: Record<string, unknown>) => call(waApi.POST, '/api/whatsapp', { token: await staffToken('admin'), body });
const blast = async (extra: Record<string, unknown>) => {
  waEngine.blastJob = null;
  const res = await post({ action: 'send_blast', customText: '{tagihan}|{periode}|{jatuh_tempo}|{link_bayar}', ...extra });
  return res.status === 200 ? waEngine.blastJob!.queue.find((q) => q.customerId === C)?.message : undefined;
};
const cohorts = [{ cohort: 'all' }, { cohort: 'custom', customCustomerIds: [C] }];

describe('blast variables', () => {
  it('paid, cancelled and draft invoices are not a bill', async () => {
    await inv('2031-03', 'lunas', 113000);
    await inv('2031-04', 'batal', 99000);
    await inv('2031-05', 'draft', 98000);
    for (const c of cohorts) expect(await blast(c)).toBe('-|-|-|-');
  });

  it('uses the oldest unpaid invoice in every cohort', async () => {
    await inv('2031-05', 'terbit', 120000); // created first: insertion order must not matter
    await inv('2031-04', 'jatuh_tempo', 100000);
    await inv('2031-03', 'lunas', 113000);
    const expected = 'Rp 100.000|April 2031|10 April 2031|https://isp.example/invoice/bill-2031-04';
    for (const c of [...cohorts, { cohort: 'unpaid' }]) expect(await blast(c)).toBe(expected);
    await prisma.customer.update({ where: { id: C }, data: { status: 'isolir' } });
    expect(await blast({ cohort: 'isolir' })).toBe(expected);
  });

  it('a due date range includes its last day, in WIB', async () => {
    await inv('2031-05', 'terbit', 120000); // due 10 May 23:59:59 WIB
    expect(await blast({ cohort: 'unpaid', dueDateStart: '2031-05-10', dueDateEnd: '2031-05-10' })).toContain('Mei 2031');
    expect(await blast({ cohort: 'unpaid', dueDateStart: '2031-05-11', dueDateEnd: '2031-05-12' })).toBeUndefined();
  });
});

describe('WhatsApp menu bot', () => {
  const ask = async (text: string) => {
    const sent: string[] = [];
    const sock = { sendPresenceUpdate: async () => {}, sendMessage: async (_j: string, c: { text: string }) => { sent.push(c.text); return {}; } } as unknown as Parameters<typeof answerWithBot>[0];
    const cust = (await prisma.customer.findUnique({ where: { id: C }, include: { package: true } }))!;
    await answerWithBot(sock, 'x@s.whatsapp.net', '6281255509911', text, cust, 'no-conversation');
    return sent.at(-1)!;
  };

  it('never tells a customer with an overdue bill that everything is paid', async () => {
    await inv('2031-04', 'jatuh_tempo', 113000);
    const reply = await ask('3');
    expect(reply).not.toMatch(/lunas/i);
    expect(reply).toContain('Rp 113.000');
    expect(reply).toContain('https://isp.example/invoice/bill-2031-04');
    expect(await ask('2')).toContain('Rp 113.000');
  });

  it('shows the arrears and the bill to pay first; a cancelled one is not owed', async () => {
    await inv('2031-03', 'lunas', 113000);
    await inv('2031-06', 'batal', 99000);
    expect(await ask('2')).toMatch(/Maret 2031[\s\S]*✅ LUNAS/);
    await inv('2031-04', 'jatuh_tempo', 100000);
    await inv('2031-05', 'terbit', 120000);
    const reply = await ask('2');
    expect(reply).toContain('April 2031');
    expect(reply).toContain('Rp 220.000');
  });
});

it('a receipt photo is matched to the oldest unpaid invoice, overdue included', async () => {
  await inv('2031-05', 'terbit', 120000);
  await inv('2031-04', 'jatuh_tempo', 100000);
  expect((await oldestUnpaidInvoice(C))!.id).toBe('bill-2031-04');
});

it('approving a receipt whose amount could not be read records the full total', async () => {
  const i = await inv('2031-04', 'jatuh_tempo', 113000);
  const v = await prisma.manualPaymentVerification.create({ data: { tenantId: FX.tenantId, customerId: C, invoiceId: i.id, imageUrl: '/x.jpg', senderPhone: PHONE, amount: null, status: 'pending' } });
  expect((await call(verifikasi.POST, '/api/finance/verifikasi', { token: await staffToken('kasir'), body: { verificationId: v.id, action: 'approve' } })).status).toBe(200);
  expect((await prisma.invoice.findUnique({ where: { id: i.id } }))!).toMatchObject({ status: 'lunas', paidAmount: 113000 });
});

it('the isolir page shows what is really due and leaves drafts out', async () => {
  await prisma.customer.update({ where: { id: C }, data: { status: 'isolir' } });
  await inv('2031-04', 'jatuh_tempo', 113000);
  await inv('2031-05', 'draft', 98000);
  const res = await call(isolir.GET, '/api/isolir/lookup?query=bill-user&phone4=9911', { headers: { 'x-forwarded-for': '192.0.2.77' } });
  expect(res.json.totalUnpaid).toBe(113000);
  expect(res.json.invoices.map((x: { amount: number }) => x.amount)).toEqual([113000]);
});

it('income on the 1st before 07:00 WIB counts for that month', async () => {
  await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2031-08', amount: 1, totalAmount: 1, paidAmount: 777, status: 'lunas', dueDate: new Date(), paidDate: new Date('2031-07-31T20:00:00Z') } });
  const res = await call(finance.GET, '/api/finance', { token: await staffToken('admin') });
  expect(res.text).toContain('Agu 2031');
  expect(res.text).not.toContain('Jul 2031');
});

it('the bot simulator never answers with a customer of another ISP', async () => {
  await prisma.tenant.create({ data: { id: OTHER, name: 'ISP Lain', slug: OTHER } });
  const router = await prisma.router.findUniqueOrThrow({ where: { id: FX.routerId } });
  const pkg = await prisma.package.findUniqueOrThrow({ where: { id: FX.packageId } });
  await prisma.router.create({ data: { ...router, id: 'r-bill-other', tenantId: OTHER } });
  await prisma.package.create({ data: { ...pkg, id: 'p-bill-other', tenantId: OTHER } });
  await prisma.customer.create({ data: { id: X, tenantId: OTHER, routerId: 'r-bill-other', packageId: 'p-bill-other', name: 'Pelanggan ISP Lain', phone: '081299998888', address: 'x', status: 'active' } });
  const res = await post({ action: 'simulate_message', incomingSender: '081299998888', incomingMessage: '!tagihan' });
  expect(res.status).toBe(200);
  expect(res.text).not.toContain('Pelanggan ISP Lain');
});
