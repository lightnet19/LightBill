/** Staff answers go where the customer writes from, a closed chat stays readable, and a blast reaches only its cohort. */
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
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  default: makeSock,
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: () => {} }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
  delay: async () => {},
}));

import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { startWhatsAppEngine, getWaEngine, sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import * as clientChat from '@/app/api/client/chat/route';
import * as conv from '@/app/api/chat/[conversationId]/route';
import * as waApi from '@/app/api/whatsapp/route';

const wa = getWaEngine(FX.tenantId);
const ID = 'cust-channel';
const jid = '6285944445555@s.whatsapp.net';
const base = { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId };

beforeEach(async () => {
  sockets.length = 0;
  Object.assign(wa, { sock: null, status: 'disconnected', manualStop: false, gatewayMode: 'local', settingsLoaded: true, botEnabled: true, blastJob: null });
  await prisma.customer.createMany({ data: [
    { ...base, id: ID, name: 'Pelanggan Kanal', phone: '085944445555', status: 'active' },
    { ...base, id: `${ID}-stop`, name: 'Kanal Berhenti', phone: '085944445556', status: 'isolir', suspendType: 'sementara' },
    { ...base, id: `${ID}-iso`, name: 'Kanal Isolir', phone: '085944445557', status: 'isolir' },
    { ...base, id: `${ID}-off`, name: 'Kanal Nonaktif', phone: '085944445558', status: 'nonaktif' },
    { ...base, id: `${ID}-hs`, name: 'Kanal Voucher', phone: '085944445559', status: 'active', pppoeUser: 'hotspot-6285944445559' },
  ] });
});
afterEach(async () => {
  Object.assign(wa, { sock: null, status: 'disconnected', blastJob: null });
  await prisma.customer.deleteMany({ where: { id: { startsWith: ID } } });
});

const receive = (text: string) => sockets[0].emit('messages.upsert', { type: 'notify', messages: [{ key: { fromMe: false, id: 'm', remoteJid: jid }, message: { conversation: text } }] });
const portalSays = async (content: string) => call(clientChat.POST, '/api/client/chat', { method: 'POST', token: await clientToken(ID), body: { content } });
const portalSees = async () => {
  const res = await call(clientChat.GET, '/api/client/chat', { token: await clientToken(ID) });
  return (res.json.conversation.messages as { content: string }[]).map((m) => m.content).join('\n');
};
const open = () => prisma.chatConversation.findFirstOrThrow({ where: { customerId: ID }, orderBy: { createdAt: 'desc' } });
const staff = async (method: 'POST' | 'PUT', id: string, body: unknown) =>
  call(conv[method], `/api/chat/${id}`, { method, token: await staffToken('admin'), body, params: { conversationId: id } });

describe('live chat', () => {
  it('answers on WhatsApp when a portal chat continues there', async () => {
    await startWhatsAppEngine(FX.tenantId);
    Object.assign(wa, { status: 'connected' });
    await portalSays('5');
    await receive('halo, masih mati');
    await staff('POST', (await open()).id, { content: 'Teknisi segera datang' });
    await vi.waitFor(() => expect(sockets[0].sent).toContainEqual({ to: jid, text: 'Teknisi segera datang' }), { timeout: 3000 });
  });
  it('shows the last answer after staff close the chat', async () => {
    await portalSays('5');
    const { id } = await open();
    await staff('POST', id, { content: 'Sudah kami perbaiki' });
    await staff('PUT', id, { action: 'resolve' });
    expect(await portalSees()).toContain('Sudah kami perbaiki');
  });
  it('shows the menu after leaving live chat', async () => {
    await portalSays('5');
    await portalSays('!menu');
    expect(await portalSees()).toContain('Cek Status Koneksi Internet');
  });
});

describe('sending', () => {
  it('uses the first of two numbers', async () => {
    await startWhatsAppEngine(FX.tenantId);
    Object.assign(wa, { status: 'connected' });
    await sendWhatsAppMessage(FX.tenantId, '0859-4444-5555 / 0813-0000-1111', 'tes');
    expect(sockets[0].sent[0].to).toBe(jid);
  });
  const targets = async (cohort: string) => {
    await call(waApi.POST, '/api/whatsapp', { method: 'POST', token: await staffToken('admin'), body: { action: 'send_blast', cohort, customText: 'Halo' } });
    return (wa.blastJob?.queue ?? []).map((q) => q.customerName).filter((n) => n?.includes('Kanal'));
  };
  it('does not tell those on a temporary stop that they are cut off', async () => {
    expect(await targets('isolir')).toEqual(['Kanal Isolir']);
  });
  it('leaves former customers and one-time voucher buyers out of "all customers"', async () => {
    expect((await targets('all')).sort()).toEqual(['Kanal Berhenti', 'Kanal Isolir', 'Pelanggan Kanal']);
  });
});
