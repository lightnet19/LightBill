/** The bot is quiet while staff handle a chat, and returns when they stop answering. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { sockets, makeSock, ocr } = vi.hoisted(() => {
  type H = (...a: unknown[]) => unknown;
  const sockets: Array<{ emit: (e: string, ...a: unknown[]) => Promise<void>; sent: string[] }> = [];
  const makeSock = () => {
    const handlers: Record<string, H[]> = {};
    const s = { emit: async (e: string, ...a: unknown[]) => { for (const f of handlers[e] ?? []) await f(...a); }, sent: [] as string[] };
    sockets.push(s);
    return {
      ev: { on: (e: string, f: H) => { (handlers[e] ??= []).push(f); } },
      end: () => {}, logout: async () => {}, user: { id: '628111@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (_: string, c: { text: string }) => { s.sent.push(c.text); return {}; },
      signalRepository: { lidMapping: { getPNForLID: async () => null } },
    };
  };
  return { sockets, makeSock, ocr: { amount: null as number | null } };
});
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  default: makeSock,
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: () => {} }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
  downloadContentFromMessage: async () => (async function* () { yield Buffer.from('x'); })(),
  delay: async () => {},
}));
vi.mock('@/lib/ocr', async (orig) => ({ ...(await orig<typeof import('@/lib/ocr')>()), performOcr: async () => ({ text: '', amount: ocr.amount }) }));
vi.mock('@/lib/receipt-storage', async (orig) => ({ ...(await orig<typeof import('@/lib/receipt-storage')>()), saveReceiptImage: async () => ({ url: '/api/receipts/hold.jpg', jpeg: Buffer.from('x') }) }));

import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { startWhatsAppEngine, getWaEngine } from '@/lib/whatsapp-engine';
import { agentReply, setAiProviderFactoryForTests } from '@/lib/ai/whatsapp-agent';
import * as clientChat from '@/app/api/client/chat/route';
import * as conv from '@/app/api/chat/[conversationId]/route';
import * as clientAuth from '@/app/api/client/auth/route';
import { noticeRecipients } from '@/lib/incident-notices';
import { phonesMatch } from '@/lib/phone';
import { runTool } from '@/lib/ai/tools';
import * as waApi from '@/app/api/whatsapp/route';

const wa = getWaEngine(FX.tenantId);
const ID = 'cust-hold';

beforeEach(async () => {
  sockets.length = 0;
  ocr.amount = null;
  Object.assign(wa, { sock: null, status: 'disconnected', gatewayMode: 'local', settingsLoaded: true, botEnabled: true });
  await prisma.customer.create({ data: { id: ID, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Tunggu', phone: '085955556666', status: 'active' } });
  await startWhatsAppEngine(FX.tenantId);
  Object.assign(wa, { status: 'connected' });
});
afterEach(async () => {
  Object.assign(wa, { sock: null, status: 'disconnected' });
  setAiProviderFactoryForTests(null);
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { staffHoldMinutes: 60, aiAgentEnabled: false, aiApiKey: null, aiModel: null } });
  await prisma.invoice.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
});

const incoming = async (message: unknown) => {
  sockets[0].sent.length = 0;
  await sockets[0].emit('messages.upsert', { type: 'notify', messages: [{ key: { fromMe: false, id: 'm', remoteJid: '6285955556666@s.whatsapp.net' }, message }] });
  return sockets[0].sent;
};
const says = (conversation: string) => incoming({ conversation });
const open = () => prisma.chatConversation.findFirstOrThrow({ where: { customerId: ID }, orderBy: { createdAt: 'desc' } });
const staff = async (method: 'POST' | 'PUT', body: unknown) => {
  const { id } = await open();
  const res = await call(conv[method], `/api/chat/${id}`, { method, token: await staffToken('admin'), body, params: { conversationId: id } });
  // The forward to WhatsApp is not awaited by the route.
  if (method === 'POST') await vi.waitFor(() => expect(sockets[0].sent).toContain((body as { content: string }).content));
  return res;
};
const lastStaffReply = async (minutesAgo: number) => prisma.chatConversation.update({ where: { id: (await open()).id }, data: { staffActiveAt: new Date(Date.now() - minutesAgo * 60_000) } });

describe('while staff handle a chat', () => {
  beforeEach(async () => {
    expect((await says('halo')).join()).toContain('ASISTEN TEST ISP');
    await staff('POST', { content: 'Halo, saya bantu ya' });
  });
  it('the bot is quiet once staff reply', async () => {
    expect(await says('tagihan saya berapa')).toEqual([]);
    await lastStaffReply(59);
    expect(await says('halo?')).toEqual([]);
  });
  it('the bot answers again after an hour without a staff reply, and says so', async () => {
    await lastStaffReply(61);
    const sent = await says('tagihan saya berapa');
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('dilanjutkan oleh asisten otomatis');
    // and only once
    expect(await says('tagihan')).toHaveLength(1);
  });
  it('a new staff reply starts the wait again', async () => {
    await lastStaffReply(61);
    await staff('POST', { content: 'Maaf menunggu' });
    expect(await says('oke')).toEqual([]);
  });
  it('the bot answers again after staff close the chat', async () => {
    await staff('PUT', { action: 'resolve' });
    expect((await says('halo')).join()).toContain('ASISTEN TEST ISP');
  });
  it('the customer can ask for the bot, and for staff', async () => {
    expect((await says('!menu')).join()).toContain('ASISTEN TEST ISP');
    expect((await says('chat')).join()).toContain('LIVE CHAT');
    expect(await says('halo')).toEqual([]);
  });
  it('the ISP chooses the wait; 0 means until closed', async () => {
    const save = async (staffHoldMinutes: unknown) => (await call(waApi.POST, '/api/whatsapp', { method: 'POST', token: await staffToken('admin'), body: { action: 'save_settings', settings: { staffHoldMinutes } } })).status;
    expect(await save(0)).toBe(200);
    await lastStaffReply(5000);
    expect(await says('halo')).toEqual([]);
    expect(await save(15)).toBe(200);
    await lastStaffReply(16);
    expect(await says('halo')).toHaveLength(2);
    for (const bad of [-1, 1.5, 1441, 'x', null]) expect(await save(bad)).toBe(400);
  });
  it('a receipt still joins the queue, other photos get no bot answer', async () => {
    const photo = { imageMessage: { mimetype: 'image/jpeg' } };
    await incoming(photo);
    await vi.waitFor(async () => expect(await prisma.chatMessage.count({ where: { conversation: { customerId: ID }, contentType: 'image' } })).toBe(1));
    ocr.amount = 150000;
    await incoming(photo);
    await vi.waitFor(() => expect(sockets[0].sent.join()).toContain('BUKTI PEMBAYARAN DITERIMA'));
    expect(await prisma.manualPaymentVerification.count({ where: { customerId: ID } })).toBe(1);
  });
  it('a reply to a closed chat reopens it, unless the customer has a newer one', async () => {
    const old = (await open()).id;
    await staff('PUT', { action: 'resolve' });
    await staff('POST', { content: 'Satu lagi, Kak' });
    expect(await says('oke')).toEqual([]);
    expect((await open()).id).toBe(old);
    await staff('PUT', { action: 'resolve' });
    await says('halo lagi');
    const res = await call(conv.POST, `/api/chat/${old}`, { method: 'POST', token: await staffToken('admin'), body: { content: 'x' }, params: { conversationId: old } });
    expect(res.status).toBe(409);
  });
  it('the portal follows the same rule', async () => {
    const portal = async (content: string) => {
      const before = await prisma.chatMessage.count({ where: { conversation: { customerId: ID }, senderType: 'bot' } });
      await call(clientChat.POST, '/api/client/chat', { method: 'POST', token: await clientToken(ID), body: { content } });
      return (await prisma.chatMessage.count({ where: { conversation: { customerId: ID }, senderType: 'bot' } })) - before;
    };
    expect(await portal('halo')).toBe(0);
    await lastStaffReply(61);
    expect(await portal('halo')).toBe(2);
  });
});

it('drops an AI answer when staff replied while it was being written', async () => {
  await says('halo');
  const { id } = await open();
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { aiAgentEnabled: true, aiApiKey: 'k', aiModel: 'm' } });
  const reply = async () => { await staff('POST', { content: 'Saya jawab langsung' }); return { text: 'Jawaban AI', toolCalls: [] }; };
  setAiProviderFactoryForTests((() => new Proxy({}, { get: () => reply })) as never);
  const out = await agentReply({ id: ID, tenantId: FX.tenantId, name: 'P' }, id, 'halo');
  expect(out).toMatchObject({ handled: true, reply: '' });
  expect(await prisma.chatMessage.count({ where: { conversationId: id, content: 'Jawaban AI' } })).toBe(0);
});

describe('before staff reply', () => {
  it('taking a chat over silences the bot', async () => {
    await says('halo');
    await staff('PUT', { action: 'assign' });
    expect(await says('halo')).toEqual([]);
  });
  it('staff see in Live Chat what the bot answered', async () => {
    const [menu] = await says('halo');
    ocr.amount = 150000;
    await incoming({ imageMessage: { mimetype: 'image/jpeg' } });
    await vi.waitFor(async () => {
      const bot = (await prisma.chatMessage.findMany({ where: { conversation: { customerId: ID }, senderType: 'bot' }, orderBy: { createdAt: 'asc' } })).map((m) => m.content);
      expect(bot).toHaveLength(2);
      expect(bot[0]).toBe(menu);
      expect(bot[1]).toContain('BUKTI PEMBAYARAN DITERIMA');
    });
  });
});

describe('a customer with two numbers in one field', () => {
  beforeEach(() => prisma.customer.update({ where: { id: ID }, data: { phone: '0859-5555-6666 / 0813-7777-8888' } }));
  it.each(['085955556666', '081377778888'])('logs in to the portal with %s', async (phone) => {
    const res = await call(clientAuth.POST, '/api/client/auth', { method: 'POST', body: { identifier: ID, phone }, headers: { 'x-forwarded-for': `203.0.113.${phone.slice(-2)}` } });
    expect(res.status).toBe(200);
  });
  it('is told about an outage, and nobody gets in with a third number', async () => {
    const { recipients } = await noticeRecipients(FX.tenantId, { scope: 'router', routerId: FX.routerId, odcId: null, odpId: null });
    expect(recipients.find((r) => r.customerId === ID)?.phone).toBe('6285955556666');
    expect(phonesMatch('081377770000', '0859-5555-6666 / 0813-7777-8888', 'ID')).toBe(false);
  });
});

it('the AI agent does not call an abandoned voucher order a bill', async () => {
  await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: ID, period: '2026-01', amount: 5000, totalAmount: 5000, status: 'terbit', dueDate: new Date(), notes: 'HOTSPOT_VOUCHER:x' } });
  const ctx = { tenantId: FX.tenantId, customerId: ID, timezone: 'Asia/Jakarta', currency: 'IDR', baseUrl: 'https://x.example', paymentGateway: 'midtrans' };
  expect(JSON.parse((await runTool(ctx, 'lihat_tagihan', {})).result).belum_dibayar).toEqual([]);
  expect((await runTool(ctx, 'buat_link_bayar', {})).result).toContain('Tidak ada tagihan');
});
