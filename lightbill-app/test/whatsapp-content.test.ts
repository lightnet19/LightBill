/** What customers send on WhatsApp besides plain text must reach staff and get an honest answer. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { sockets, makeSock } = vi.hoisted(() => {
  type H = (...a: unknown[]) => unknown;
  const sockets: Array<{ emit: (e: string, ...a: unknown[]) => Promise<void>; sent: { to: string; text: string }[]; lids: Record<string, string> }> = [];
  const makeSock = () => {
    const handlers: Record<string, H[]> = {};
    const s = {
      emit: async (e: string, ...a: unknown[]) => { for (const f of handlers[e] ?? []) await f(...a); },
      sent: [] as { to: string; text: string }[], lids: {} as Record<string, string>,
    };
    sockets.push(s);
    return {
      ev: { on: (e: string, f: H) => { (handlers[e] ??= []).push(f); } },
      end: () => {}, logout: async () => {}, user: { id: '628111@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (to: string, c: { text: string }) => { s.sent.push({ to, text: c.text }); return {}; },
      signalRepository: { lidMapping: { getPNForLID: async (lid: string) => s.lids[lid] ?? null } },
    };
  };
  return { sockets, makeSock };
});
const ocr = vi.hoisted(() => ({ amount: null as number | null }));
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  default: makeSock,
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: () => {} }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
  delay: async () => {},
  downloadContentFromMessage: async function* () { yield Buffer.from('x'); },
}));
vi.mock('@/lib/ocr', async (orig) => ({ ...(await orig<typeof import('@/lib/ocr')>()), performOcr: async () => ({ text: '', amount: ocr.amount }) }));
vi.mock('@/lib/receipt-storage', async (orig) => ({
  ...(await orig<typeof import('@/lib/receipt-storage')>()),
  saveReceiptImage: async () => ({ url: '/api/receipts/tes.jpg', jpeg: Buffer.from('x') }),
}));

import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { startWhatsAppEngine, getWaEngine } from '@/lib/whatsapp-engine';
import * as topology from '@/app/api/network/topology/route';
import * as customers from '@/app/api/customers/route';

const waEngine = getWaEngine(FX.tenantId);
const ID = 'cust-wa-content';
const jid = '6285933334444@s.whatsapp.net';

beforeEach(async () => {
  sockets.length = 0;
  ocr.amount = null;
  Object.assign(waEngine, { sock: null, status: 'disconnected', manualStop: false, gatewayMode: 'local', settingsLoaded: true, botEnabled: true });
  await prisma.customer.create({ data: { id: ID, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Konten', phone: '085933334444', status: 'active' } });
  await startWhatsAppEngine(FX.tenantId);
});
afterEach(async () => {
  waEngine.sock = null;
  waEngine.status = 'disconnected';
  await prisma.manualPaymentVerification.deleteMany({ where: { customerId: ID } });
  await prisma.ticket.deleteMany({ where: { customerId: ID } });
  await prisma.invoice.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
  await prisma.odp.deleteMany({ where: { id: { startsWith: 'odp-content' } } });
});

async function receive(message: Record<string, unknown>) {
  await sockets[0].emit('messages.upsert', { type: 'notify', messages: [{ key: { fromMe: false, id: 'm', remoteJid: jid }, message }] });
  return sockets[0].sent;
}
const answered = () => vi.waitFor(() => { if (sockets[0].sent.length === 0) throw new Error('belum dibalas'); return sockets[0].sent[0].text; }, { timeout: 5000 });
const inbox = async () => (await prisma.chatMessage.findMany({ where: { conversation: { customerId: ID }, senderType: 'customer' }, orderBy: { createdAt: 'asc' } })).map((m) => m.content);

describe('WhatsApp content', () => {
  it('answers in a chat with disappearing messages', async () => {
    const sent = await receive({ ephemeralMessage: { message: { extendedTextMessage: { text: 'menu' } } } });
    expect(sent[0]?.text).toContain('Pelanggan Konten');
    expect(await inbox()).toEqual(['menu']);
  });
  it('takes a receipt from such a chat', async () => {
    ocr.amount = 150000;
    await receive({ ephemeralMessage: { message: { imageMessage: { mimetype: 'image/jpeg' } } } });
    expect(await answered()).toContain('BUKTI PEMBAYARAN DITERIMA');
    expect(await prisma.manualPaymentVerification.count({ where: { customerId: ID } })).toBe(1);
  });
  it('takes a receipt photo sent as a document', async () => {
    ocr.amount = 150000;
    await receive({ documentMessage: { mimetype: 'image/png', fileName: 'bukti.png' } });
    expect(await answered()).toContain('BUKTI PEMBAYARAN DITERIMA');
  });
  it('keeps the text under a photo', async () => {
    waEngine.botEnabled = false;
    await receive({ imageMessage: { mimetype: 'image/jpeg', caption: 'lampu modem merah' } });
    await vi.waitFor(async () => expect(await inbox()).toHaveLength(2));
    expect(await inbox()).toContain('lampu modem merah');
  });
  it('does not call a photo a receipt when nothing is owed and no amount is on it', async () => {
    await receive({ imageMessage: { mimetype: 'image/jpeg' } });
    expect(await answered()).not.toContain('BUKTI PEMBAYARAN DITERIMA');
    expect(await prisma.manualPaymentVerification.count({ where: { customerId: ID } })).toBe(0);
  });
  it('still queues an unreadable photo while a bill is open', async () => {
    await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: ID, period: '2026-01', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date() } });
    await receive({ imageMessage: { mimetype: 'image/jpeg' } });
    expect(await answered()).toContain('BUKTI PEMBAYARAN DITERIMA');
  });
  it('shows staff a PDF, voice note and location, and asks for something readable', async () => {
    const sent = await receive({ documentWithCaptionMessage: { message: { documentMessage: { mimetype: 'application/pdf', fileName: 'bukti.pdf' } } } });
    expect(sent[0]?.text).toContain('foto');
    await receive({ audioMessage: { seconds: 3 } });
    await receive({ locationMessage: { degreesLatitude: -8.1, degreesLongitude: 113.7 } });
    const lines = await inbox();
    expect(lines).toHaveLength(3);
    expect(lines.join()).toContain('bukti.pdf');
    expect(lines.join()).toContain('q=-8.1,113.7');
  });
  it('ignores reactions', async () => {
    expect(await receive({ reactionMessage: { text: '👍' } })).toHaveLength(0);
    expect(await inbox()).toEqual([]);
  });
});

describe('network without an ODC', () => {
  it('shows its ODPs and customers in the topology', async () => {
    await prisma.odp.create({ data: { id: 'odp-content-1', tenantId: FX.tenantId, name: 'ODP Mandiri', capacity: 8 } });
    await prisma.customer.update({ where: { id: ID }, data: { odpId: 'odp-content-1', odpPort: 1 } });
    const res = await call(topology.GET, '/api/network/topology', { token: await staffToken('admin') });
    const tree = JSON.stringify(res.json.topologyTree);
    expect(tree).toContain('ODP Mandiri');
    expect(tree).toContain('Pelanggan Konten');
  });
  it('leaves the port alone when the new customer does not exist', async () => {
    await prisma.odp.create({ data: { id: 'odp-content-2', tenantId: FX.tenantId, name: 'ODP Dua', capacity: 8 } });
    await prisma.customer.update({ where: { id: ID }, data: { odpId: 'odp-content-2', odpPort: 1 } });
    await call(customers.POST, '/api/customers', { method: 'POST', token: await staffToken('admin'), body: { action: 'assign_port', customerId: 'tidak-ada', odpId: 'odp-content-2', odpPort: 1 } }).catch(() => null);
    expect((await prisma.customer.findUnique({ where: { id: ID } }))?.odpPort).toBe(1);
  });
});
