/**
 * Incoming WhatsApp messages: who sent them. WhatsApp may hide the number
 * behind an "...@lid" address; such customers must still be answered.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { sockets, makeSock } = vi.hoisted(() => {
  type H = (...a: unknown[]) => unknown;
  const sockets: Array<{ emit: (e: string, ...a: unknown[]) => Promise<void>; sent: { to: string; text: string }[]; steps: string[]; lids: Record<string, string> }> = [];
  const makeSock = () => {
    const handlers: Record<string, H[]> = {};
    const s = {
      emit: async (e: string, ...a: unknown[]) => { for (const f of handlers[e] ?? []) await f(...a); },
      sent: [] as { to: string; text: string }[], steps: [] as string[], lids: {} as Record<string, string>,
    };
    sockets.push(s);
    return {
      ev: { on: (e: string, f: H) => { (handlers[e] ??= []).push(f); } },
      end: () => {}, logout: async () => {}, user: { id: '628111@s.whatsapp.net' },
      sendPresenceUpdate: async (state: string) => { s.steps.push(state); },
      presenceSubscribe: async () => {},
      readMessages: async () => { s.steps.push('read'); },
      sendMessage: async (to: string, c: { text: string }) => { s.steps.push('send'); s.sent.push({ to, text: c.text }); return {}; },
      signalRepository: { lidMapping: { getPNForLID: async (lid: string) => s.lids[lid] ?? null } },
    };
  };
  return { sockets, makeSock };
});
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  default: makeSock,
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: () => {} }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
  delay: async () => {},
}));

import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { startWhatsAppEngine, getWaEngine } from '@/lib/whatsapp-engine';
const waEngine = getWaEngine(FX.tenantId);

const LID = '99887766554433@lid';
const other = 'tenant-aaa-first';

beforeEach(async () => {
  sockets.length = 0;
  Object.assign(waEngine, { sock: null, status: 'disconnected', gatewayMode: 'local', settingsLoaded: true, botEnabled: true });
  await prisma.customer.create({
    data: { id: 'cust-lid', tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Lid', phone: '0859-1111-2222', status: 'active' },
  });
  await prisma.tenant.create({ data: { id: other, name: 'ISP Lain', slug: other } });
  await prisma.package.create({ data: { id: 'pkg-other', tenantId: other, name: 'Voucher ISP Lain', price: 1, speed: '1M', profileName: 'x', type: 'hotspot', validDays: 1 } });
  await startWhatsAppEngine(FX.tenantId);
});
afterEach(async () => {
  waEngine.sock = null;
  waEngine.status = 'disconnected';
  await prisma.customer.deleteMany({ where: { OR: [{ id: 'cust-lid' }, { phone: '6285911112222' }] } });
  await prisma.tenant.deleteMany({ where: { id: other } });
});

const receive = async (key: Record<string, unknown>, text: string) => {
  await sockets[0].emit('messages.upsert', { type: 'notify', messages: [{ key: { fromMe: false, id: 'm', ...key }, message: { conversation: text } }] });
  return sockets[0].sent;
};

describe('how the bot answers', () => {
  const from = { remoteJid: '6285911112222@s.whatsapp.net' };

  it('reads the message, then types, then sends', async () => {
    await receive(from, 'menu');
    expect(sockets[0].steps).toEqual(['read', 'available', 'composing', 'composing', 'paused', 'send', 'unavailable']);
  });

  it('leaves a message that waits for staff unread', async () => {
    await receive(from, 'chat');
    sockets[0].steps.length = 0;
    await receive(from, 'halo admin');
    expect(sockets[0].steps).toEqual([]);
  });
});

describe('sender of an incoming message', () => {
  it('answers a customer whose message comes from a @lid address', async () => {
    const sent = await receive({ remoteJid: LID, remoteJidAlt: '6285911112222@s.whatsapp.net' }, 'menu');
    expect(sent[0]).toMatchObject({ to: LID, text: expect.stringContaining('Pelanggan Lid') });
  });
  it('uses the number known from an earlier message when it is not included', async () => {
    sockets[0].lids[LID] = '6285911112222:0@s.whatsapp.net';
    expect((await receive({ remoteJid: LID }, 'menu'))[0].text).toContain('Pelanggan Lid');
  });
  it('ignores groups, and a @lid sender whose number is unknown', async () => {
    expect(await receive({ remoteJid: '123@g.us' }, 'menu')).toHaveLength(0);
    expect(await receive({ remoteJid: LID }, 'menu')).toHaveLength(0);
  });
  it('does not take a stranger with the same last 8 digits for the customer', async () => {
    const sent = await receive({ remoteJid: '6281211112222@s.whatsapp.net' }, 'menu');
    expect(sent[0].text).toContain('belum terdaftar');
  });
  it('sells only the vouchers of the customer\'s own ISP', async () => {
    const sent = await receive({ remoteJid: '6285911112222@s.whatsapp.net' }, '7');
    expect(sent[0].text).toContain('Voucher 1 Hari');
    expect(sent[0].text).not.toContain('Voucher ISP Lain');
  });
});

describe('a reply typed on the ISP phone', () => {
  const peer = '6285911112222@s.whatsapp.net';
  const fromPhone = (type: 'notify' | 'append', text: string) =>
    sockets[0].emit('messages.upsert', { type, messages: [{ key: { fromMe: true, id: text, remoteJid: peer }, message: { conversation: text } }] });
  const chat = () => prisma.chatConversation.findFirst({ where: { customerId: 'cust-lid' }, include: { messages: true } });

  it('is kept in live chat as a staff reply, and the bot stays quiet', async () => {
    await fromPhone('notify', 'Teknisi kami berangkat');
    const c = await chat();
    expect(c).toMatchObject({ subject: 'livechat', unreadByStaff: 0 });
    expect(c!.messages).toMatchObject([{ senderType: 'staff', content: 'Teknisi kami berangkat' }]);
    await receive({ remoteJid: peer }, 'baik, ditunggu');
    expect(sockets[0].sent).toEqual([]);
  });

  it('does not count what the engine itself sent', async () => {
    await fromPhone('append', 'Tagihan Anda terbit');
    expect(await chat()).toBeNull();
  });

  it('can be switched off for a number with automatic messages', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { waPhoneReplies: false } });
    try {
      await fromPhone('notify', 'Kami sedang tutup');
      expect(await chat()).toBeNull();
    } finally {
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { waPhoneReplies: true } });
    }
  });
});
