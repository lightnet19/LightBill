/** Vouchers a router missed, and chat answers that claimed more than was done. */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import type { HotspotUserInput } from '@/lib/mikrotik';

const net = vi.hoisted(() => ({ online: false, drop: false, sent: false, users: [] as unknown[] }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: (r: { id: string }) => ({
    ping: async () => r.id === 'router-vrb' && net.online,
    createHotspotUser: async (u: HotspotUserInput) => { if (net.online && u.profile !== 'hilang') net.users.push(u); return net.online && u.profile !== 'hilang'; },
    removePPPoEActiveConnection: async () => net.drop,
  }),
}));
vi.mock('@/lib/whatsapp-engine', async (orig) => ({
  ...(await orig<typeof import('@/lib/whatsapp-engine')>()),
  sendWhatsAppMessage: async () => net.sent,
}));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import { RouterOSv7Client } from '@/lib/mikrotik';
import { signClientToken } from '@/lib/auth-client';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { getOrCreateConversation, handleWebBotReply, sendMessage } from '@/lib/chat-service';
import * as hotspot from '@/app/api/hotspot/route';
import * as pingCron from '@/app/api/cron/network-ping/route';
import * as clientChat from '@/app/api/client/chat/route';

const T = FX.tenantId, R = 'router-vrb', C = 'cust-vrb', P = 'pkg-vrb';
const clean = async () => {
  await prisma.voucherBatch.deleteMany({ where: { routerId: R } });
  await prisma.paymentTransaction.deleteMany({ where: { invoice: { customerId: C } } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.ticket.deleteMany({ where: { customerId: C } });
  await prisma.customer.deleteMany({ where: { id: C } });
  await prisma.package.deleteMany({ where: { id: P } });
  await prisma.router.deleteMany({ where: { id: R } });
};
beforeEach(async () => {
  Object.assign(net, { online: false, drop: false, sent: false, users: [] });
  await clean();
  await prisma.router.create({ data: { id: R, tenantId: T, name: 'R-vrb', host: '10.8.8.8', port: 80, username: 'a', password: 'b', authMode: 'local' } });
  await prisma.package.create({ data: { id: P, tenantId: T, name: 'Harian', type: 'hotspot', speed: '5M/5M', price: 5000, profileName: 'harian', validDays: 1 } });
  await prisma.customer.create({ data: { id: C, tenantId: T, name: 'Budi', phone: '6281200011122', pppoeUser: 'budi-vrb', routerId: R, packageId: P, status: 'active' } });
});
afterAll(clean);

const cron = () => call(pingCron.POST, '/api/cron/network-ping', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
const generate = async (name: string, profileName = 'harian') => call(hotspot.POST, '/api/hotspot', {
  method: 'POST', token: await staffToken('owner'),
  body: { routerId: R, name, profileName, price: 0, qty: 5, timeLimit: '1d', dataLimit: '1GB', comment: 'warung' },
});

describe('vouchers a router missed', () => {
  it('are sent with all their limits once the router answers, and only once', async () => {
    const r = await generate('tertunda');
    expect(r.json.message).toContain('5 voucher belum masuk');
    const list = async () => ((await call(hotspot.GET, '/api/hotspot', { token: await staffToken('owner') })).json.batches as { name: string; routerPending: number }[]).find((b) => b.name === 'tertunda')!;
    expect((await list()).routerPending).toBe(5);
    net.online = true;
    await cron();
    expect(net.users).toHaveLength(5);
    expect(net.users[0]).toMatchObject({ profile: 'harian', comment: 'warung', limitUptime: '1d', limitBytesTotal: 1024 ** 3 });
    expect((await list()).routerPending).toBe(0);
    await cron();
    expect(net.users).toHaveLength(5);
  });

  it('a voucher paid online arrives too, past a batch the router always refuses', async () => {
    await generate('profil-hilang', 'hilang');
    await prisma.invoice.create({ data: { id: 'inv-vrb', tenantId: T, customerId: C, period: '2031-01', amount: 5000, totalAmount: 5000, status: 'terbit', dueDate: new Date(), externalId: 'HOT-vrb-1', notes: `HOTSPOT_VOUCHER:${P}:6281200011122:${R}` } });
    const paid = await fulfillPayment({ externalId: 'HOT-vrb-1', gateway: 'midtrans', paymentType: 'qris', paymentToken: 't', receivedAmount: 5000 });
    expect(paid.success).toBe(true);
    net.online = true;
    await cron();
    expect(net.users).toEqual([expect.objectContaining({ name: paid.voucher, profile: 'harian', limitUptime: '1d' })]);
  });

  it('a RADIUS router still gets the accounts, which carry the limits, but nothing waits for them', async () => {
    await prisma.router.update({ where: { id: R }, data: { authMode: 'radius' } });
    net.online = true;
    expect((await generate('radius')).json.message).not.toContain('PERHATIAN');
    expect(net.users).toHaveLength(5);
    expect(net.users[0]).toMatchObject({ limitBytesTotal: 1024 ** 3 });
    net.online = false;
    expect((await generate('radius-mati')).json.message).not.toContain('PERHATIAN');
    expect(await prisma.voucher.count({ where: { batch: { routerId: R }, routerPending: { not: null } } })).toBe(0);
  });

  it('an account that is already on the router counts as created', async () => {
    const answer = (detail: string) => vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 400, detail }, { status: 400 })));
    const client = new RouterOSv7Client(await prisma.router.findUniqueOrThrow({ where: { id: R } }));
    try {
      answer('failure: already have user with this name for this server');
      expect(await client.createHotspotUser({ name: 'X', profile: 'p' })).toBe(true);
      answer('input does not match any value of profile');
      expect(await client.createHotspotUser({ name: 'X', profile: 'p' })).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('chat answers', () => {
  const ask = async (text: string) => {
    const conv = await getOrCreateConversation(T, C, 'web');
    await handleWebBotReply(T, C, conv.id, text);
    return (await prisma.chatMessage.findFirstOrThrow({ where: { conversationId: conv.id, senderType: 'bot' }, orderBy: { createdAt: 'desc' } })).content;
  };

  it('a restart the router did not do is not called a success', async () => {
    expect(await ask('6')).toContain('GAGAL');
    net.drop = true;
    expect(await ask('6')).toContain('SUKSES');
  });

  it('repeated outage reports join the open ticket', async () => {
    await ask('ada gangguan');
    expect(await ask('masih gangguan')).toContain('masih kami tangani');
    const tickets = await prisma.ticket.findMany({ where: { customerId: C }, include: { messages: true } });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].messages).toHaveLength(2);
    await prisma.ticket.update({ where: { id: tickets[0].id }, data: { status: 'RESOLVED' } });
    await ask('gangguan lagi');
    expect(await prisma.ticket.count({ where: { customerId: C } })).toBe(2);
  });

  it('an inactive customer is not told that all is normal', async () => {
    await prisma.customer.update({ where: { id: C }, data: { status: 'nonaktif' } });
    expect(await ask('1')).toContain('sedang tidak aktif');
  });

  it('staff learn that a WhatsApp reply was not delivered; the customer does not see that note', async () => {
    const conv = await getOrCreateConversation(T, C, 'whatsapp');
    await sendMessage(conv.id, 'staff', FX.staffId('admin'), 'Teknisi berangkat');
    const notes = () => prisma.chatMessage.findMany({ where: { conversationId: conv.id, senderType: 'system' } });
    await vi.waitFor(async () => expect(await notes()).toHaveLength(1));
    const portal = await call(clientChat.GET, '/api/client/chat', { token: await signClientToken(C, T) });
    expect((portal.json.conversation as { messages: { content: string }[] }).messages.map((m) => m.content)).toEqual(['Teknisi berangkat']);
    net.sent = true;
    await sendMessage(conv.id, 'staff', null, 'Sudah sampai');
    await new Promise((r) => setTimeout(r, 100));
    expect(await notes()).toHaveLength(1);
  });
});
