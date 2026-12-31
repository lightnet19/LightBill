/**
 * Messages the server sends follow the ISP's language (Settings → Bahasa untuk
 * Pelanggan): the menu bot, live chat, notifications and alerts.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';

const sent = vi.hoisted(() => [] as { to: string; text: string }[]);
const fail = vi.hoisted(() => ({ order: false }));
vi.mock('@/lib/payment/hotspot-order', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/payment/hotspot-order')>();
  return { ...real, createHotspotOrder: (...args: Parameters<typeof real.createHotspotOrder>) => { if (fail.order) throw new Error('SQLITE_BUSY'); return real.createHotspotOrder(...args); } };
});
vi.mock('@whiskeysockets/baileys', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@whiskeysockets/baileys')>()),
  delay: async () => {},
}));
vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  isWhatsAppReady: () => true,
  ensureWhatsAppSettings: async () => {},
  sendWhatsAppMessage: vi.fn(async (_t: string, to: string, text: string) => { sent.push({ to, text }); return true; }),
}));
vi.mock('@/lib/telegram-engine', () => ({
  sendTelegramMessage: vi.fn(async (_t: string, to: string, text: string) => { sent.push({ to: `tg:${to}`, text }); return true; }),
}));

import prisma from '@/lib/prisma';
import { menuReply, menuChoice } from '@/lib/bot-menu';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { sendLoginOtp } from '@/lib/client-otp';
import { sendOltAlert } from '@/lib/olt/alert';
import { noticeMessage } from '@/lib/incident-notices';
import { templateValues } from '@/lib/message-template';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import * as waApi from '@/app/api/whatsapp/route';
import * as ticketReply from '@/app/api/tickets/[id]/messages/route';
import * as ticketAction from '@/app/api/tickets/[id]/action/route';

const T = 'tenant-lang';
const C = `${T}-c`;
const PHONE = '081266600001';
const INDONESIAN = /\b(Kak|Halo|Anda|Tagihan|tagihan|Silakan|silakan|Mohon|Terima kasih|Pelanggan|pelanggan|Pembayaran|pembayaran|Nomor|Hari|Laporan|laporan|Mei|Bulan)\b/;

const english = (text: string) => {
  expect(text.length).toBeGreaterThan(0);
  expect(text).not.toMatch(INDONESIAN);
};
const language = (l: 'id' | 'en') => prisma.tenant.update({ where: { id: T }, data: { language: l } });
const customer = () => prisma.customer.findUniqueOrThrow({ where: { id: C }, include: { package: true } });
const ask = async (text: string, channel: 'whatsapp' | 'web' | 'simulator' = 'whatsapp') => menuReply({ customer: await customer(), text, channel, senderNumber: PHONE });
const admin = () => signToken({ id: `${T}-admin`, tenantId: T, role: 'admin', username: `${T}-admin`, type: 'staff' }, '1h');
const lastSent = async () => {
  for (let i = 0; i < 100 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  return sent.at(-1)!;
};

async function clean() {
  const where = { tenantId: T };
  await prisma.ticketMessage.deleteMany({ where: { ticket: where } });
  for (const model of [prisma.ticket, prisma.paymentTransaction, prisma.invoice, prisma.voucherBatch, prisma.activityLog, prisma.customer, prisma.router, prisma.package, prisma.staff] as unknown as { deleteMany(a: unknown): Promise<unknown> }[]) {
    await model.deleteMany({ where });
  }
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeAll(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: 'Village Net', slug: T, language: 'en', phone: '081200000001', paymentGateway: 'none' } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'Admin', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Home 20', price: 150000, speed: '20M/20M', type: 'pppoe', profileName: 'p20' } });
  await prisma.package.create({ data: { id: `${T}-h`, tenantId: T, name: 'Daily', price: 5000, speed: '', type: 'hotspot', profileName: 'h1', validDays: 1 } });
});
beforeEach(async () => {
  sent.length = 0;
  await language('en');
  await prisma.ticketMessage.deleteMany({ where: { ticket: { tenantId: T } } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.paymentTransaction.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Sam', phone: PHONE, address: 'x', pppoeUser: 'sam', status: 'active' } });
});
afterAll(clean);

const bill = (status = 'terbit') => prisma.invoice.create({ data: { id: `${T}-inv`, tenantId: T, customerId: C, period: '2031-05', amount: 150000, totalAmount: 150000, status, dueDate: new Date('2031-05-10T16:00:00Z') } });

describe('menu bot', () => {
  it('answers every menu entry in English', async () => {
    await bill();
    for (const text of ['menu', '1', '2', '3', '4', '4', '5', '6', '7', '!buy 9']) english(await ask(text, 'whatsapp'));
    for (const text of ['menu', '3', '7']) english(await ask(text, 'web'));
    english(await ask('6', 'simulator'));
  });

  it('writes amounts, months and dates the English way', async () => {
    await bill();
    const reply = await ask('my bill');
    expect(reply).toContain('Rp 150,000');
    expect(reply).toContain('May 2031');
    expect(reply).toContain('10 May 2031');
  });

  it('stays Indonesian for an Indonesian ISP, and understands either language', async () => {
    await language('id');
    await bill();
    expect(await ask('my bill')).toContain('INFO TAGIHAN');
    expect(await ask('pay')).toContain('METODE PEMBAYARAN');
    expect(menuChoice('connection')).toBe(1);
    expect(menuChoice('!buy 2')).toBe('buy');
    expect(menuChoice('beli voucher')).toBe(7);
  });

  it('answers a question about the status of a bill with the bill', () => {
    expect(menuChoice('cek status tagihan')).toBe(2);
    expect(menuChoice('status pembayaran saya')).toBe(3);
    expect(menuChoice('cek status')).toBe(1);
  });

  it('keeps the cause of a failure away from the customer', async () => {
    fail.order = true;
    const lines: string[] = [];
    const reply = await menuReply({ customer: await customer(), text: '!buy 1', channel: 'whatsapp', senderNumber: PHONE, log: (l) => lines.push(l) });
    fail.order = false;
    english(reply);
    expect(reply).not.toContain('SQLITE_BUSY');
    expect(lines.join()).toContain('SQLITE_BUSY'); // staff still see it
  });
});

describe('simulator', () => {
  const simulate = async (incomingSender: string, incomingMessage: string) =>
    (await call(waApi.POST, '/x', { token: await admin(), body: { action: 'simulate_message', incomingSender, incomingMessage } })).json;

  it('answers as the real bot does', async () => {
    await bill();
    expect((await simulate(PHONE, '!tagihan')).reply).toBe(await ask('!tagihan', 'simulator'));
  });

  it('opens no ticket in anyone’s name for an unknown number', async () => {
    const res = await simulate('081299990000', '!gangguan internet mati');
    english(res.reply);
    expect(res.reply).toContain('not registered');
    expect(await prisma.ticket.count({ where: { tenantId: T } })).toBe(0);
  });
});

describe('notifications', () => {
  const pay = async () => {
    await bill();
    await prisma.paymentTransaction.create({ data: { tenantId: T, invoiceId: `${T}-inv`, gateway: 'xendit', externalRef: `${T}-ref`, amount: 150000, fee: 0, totalPaid: 150000, status: 'pending' } });
    expect((await fulfillPayment({ externalId: `${T}-ref`, gateway: 'xendit', paymentType: 'qris', paymentToken: '', receivedAmount: 150000 })).success).toBe(true);
    return lastSent();
  };

  it('a payment receipt is in English', async () => {
    const receipt = await pay();
    english(receipt.text);
    expect(receipt.text).toContain('Rp 150,000');
    expect(receipt.text).toContain('May 2031');
  });

  it('a customer reached only through Telegram still gets the receipt', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { telegramBotToken: 'token' } });
    await prisma.customer.update({ where: { id: C }, data: { phone: null, telegramChatId: '555' } });
    expect((await pay()).to).toBe('tg:555');
  });

  it('a sign-in code, ticket replies and ticket updates are in English', async () => {
    await sendLoginOtp(C, 'Village Net');
    english((await lastSent()).text);

    const ticket = await prisma.ticket.create({ data: { tenantId: T, customerId: C, subject: 'No signal', category: 'GANGGUAN' } });
    for (const run of [
      async () => call(ticketReply.POST, '/x', { token: await admin(), params: { id: ticket.id }, body: { message: 'On our way' } }),
      async () => call(ticketAction.POST, '/x', { token: await admin(), params: { id: ticket.id }, body: { action: 'CLAIM' } }),
      async () => call(ticketAction.POST, '/x', { token: await admin(), params: { id: ticket.id }, body: { action: 'RESOLVE' } }),
    ]) {
      sent.length = 0;
      expect((await run()).status).toBeLessThan(300);
      english((await lastSent()).text);
    }
    // The portal shows these notes to the customer.
    const notes = await prisma.ticketMessage.findMany({ where: { ticketId: ticket.id, sender: 'Sistem' } });
    expect(notes.map((n) => n.message).sort()).toEqual(['Admin marked this ticket as resolved.', 'Admin took this ticket.']);
  });

  it('account details sent by staff, outage notices, template variables and OLT alerts are in English', async () => {
    const res = await call(waApi.POST, '/x', { token: await admin(), body: { action: 'send_credentials', customerId: C } });
    expect(res.status).toBe(200);
    english(sent.at(-1)!.text);
    for (const kind of ['start', 'resolved'] as const) {
      english(noticeMessage(kind, { isp: 'Village Net', timezone: 'Asia/Jakarta', language: 'en', customerName: 'Sam', title: 'Cut cable', estimatedEnd: new Date(Date.now() + 3_600_000) }));
    }
    const values = templateValues({ customerId: C, ispName: 'x', timezone: 'Asia/Jakarta', currency: 'IDR', language: 'en', baseUrl: 'https://z', invoice: { id: 'i', period: '2031-05', amount: 150000, dueDate: new Date('2031-05-10T01:00:00Z') } });
    expect(values).toMatchObject({ periode: 'May 2031', tagihan: 'Rp 150,000', jatuh_tempo: '10 May 2031' });

    sent.length = 0;
    await sendOltAlert(T, 'OLT', 'SN1', '1/1/1', 'Sam', 'normal', 'critical', -30, 2, ['081211110000'], []);
    english((await lastSent()).text.replace('*Sam*', ''));
  });
});
