/**
 * Live chat and the web chat bot: conversations stay inside their ISP, the
 * bot answers from the customer's own data, and staff replies reach a
 * WhatsApp customer whichever gateway the ISP uses.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const wa = vi.hoisted(() => ({ sent: [] as { phone: string; text: string }[] }));
vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  sendWhatsAppMessage: vi.fn(async (_tenantId: string, phone: string, text: string) => { wa.sent.push({ phone, text }); return true; }),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { ticketCode } from '@/lib/codes';
import { getOrCreateConversation, sendMessage, markAsRead, handleWebBotReply } from '@/lib/chat-service';
import * as convApi from '@/app/api/chat/[conversationId]/route';
import * as clientChatApi from '@/app/api/client/chat/route';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';

const OTHER = 'tenant-chat-other';
// A customer of its own, so invoices other test files add to the shared fixtures never change what the bot sees.
const C = 'cust-chat';
const INV = 'inv-chat';

async function reset() {
  const convs = await prisma.chatConversation.findMany({ where: { customerId: C }, select: { id: true } });
  await prisma.chatMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
  await prisma.chatConversation.deleteMany({ where: { customerId: C } });
  await prisma.ticket.deleteMany({ where: { customerId: C } });
  await prisma.activityLog.deleteMany({ where: { detail: { contains: 'via Web Chat' }, tenantId: FX.tenantId } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.upsert({
    where: { id: C }, update: {},
    create: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Chat', phone: '081277770001', address: 'x', pppoeUser: 'chat-user', status: 'active' },
  });
  await prisma.invoice.create({ data: { id: INV, tenantId: FX.tenantId, customerId: C, period: '2026-11', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date('2026-11-10') } });
  await prisma.package.deleteMany({ where: { tenantId: OTHER } });
  await prisma.staff.deleteMany({ where: { tenantId: OTHER } });
  await prisma.tenant.upsert({ where: { id: OTHER }, update: {}, create: { id: OTHER, name: 'ISP Lain', slug: OTHER } });
  await prisma.staff.create({ data: { id: `${OTHER}-admin`, tenantId: OTHER, name: 'Admin Lain', username: `${OTHER}-admin`, passwordHash: 'x', role: 'admin' } });
}

const otherAdmin = () => signToken({ id: `${OTHER}-admin`, username: `${OTHER}-admin`, role: 'admin', tenantId: OTHER, type: 'staff' }, '1h');
const lastBot = async (conversationId: string) =>
  (await prisma.chatMessage.findFirst({ where: { conversationId, senderType: 'bot' }, orderBy: { createdAt: 'desc' } }))!.content;

beforeEach(async () => { await reset(); wa.sent = []; });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await reset();
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customer.deleteMany({ where: { id: C } });
});

describe('conversations stay inside their ISP', () => {
  it('staff of another ISP cannot read, write to or resolve a conversation', async () => {
    const conv = await getOrCreateConversation(FX.tenantId, C);
    const token = await otherAdmin();
    const params = { conversationId: conv.id };
    expect((await call(convApi.GET, `/api/chat/${conv.id}`, { token, params })).status).toBe(404);
    expect((await call(convApi.POST, `/api/chat/${conv.id}`, { token, params, body: { content: 'iklan' } })).status).toBe(404);
    expect((await call(convApi.PUT, `/api/chat/${conv.id}`, { token, params, method: 'PUT', body: { action: 'resolve' } })).status).toBe(404);
    expect(await prisma.chatMessage.count({ where: { conversationId: conv.id } })).toBe(0);
    expect((await prisma.chatConversation.findUnique({ where: { id: conv.id } }))!.status).toBe('open');
  });

  it('own staff can reply and resolve', async () => {
    const conv = await getOrCreateConversation(FX.tenantId, C);
    const token = await staffToken('admin');
    const params = { conversationId: conv.id };
    expect((await call(convApi.POST, `/api/chat/${conv.id}`, { token, params, body: { content: 'Halo' } })).status).toBe(201);
    expect((await call(convApi.PUT, `/api/chat/${conv.id}`, { token, params, method: 'PUT', body: { action: 'resolve' } })).status).toBe(200);
    expect((await prisma.chatConversation.findUnique({ where: { id: conv.id } }))!.status).toBe('resolved');
  });
});

describe('unread counters', () => {
  it('count messages for the other side and clear on read, bot messages included', async () => {
    const conv = await getOrCreateConversation(FX.tenantId, C);
    await sendMessage(conv.id, 'customer', C, 'halo');
    await sendMessage(conv.id, 'bot', null, 'menu');
    await sendMessage(conv.id, 'staff', FX.staffId('admin'), 'ada yang bisa dibantu?');
    let c = (await prisma.chatConversation.findUnique({ where: { id: conv.id } }))!;
    expect([c.unreadByStaff, c.unreadByCustomer]).toEqual([1, 2]);
    await markAsRead(conv.id, 'customer');
    c = (await prisma.chatConversation.findUnique({ where: { id: conv.id } }))!;
    expect(c.unreadByCustomer).toBe(0);
    expect(await prisma.chatMessage.count({ where: { conversationId: conv.id, senderType: { in: ['bot', 'staff'] }, isRead: false } })).toBe(0);
  });

  it('two first messages at once open one conversation', async () => {
    const [a, b] = await Promise.all([getOrCreateConversation(FX.tenantId, C), getOrCreateConversation(FX.tenantId, C)]);
    expect(a.id).toBe(b.id);
    expect(await prisma.chatConversation.count({ where: { customerId: C, status: 'open' } })).toBe(1);
  });
});

describe('staff replies on a WhatsApp conversation', () => {
  it('go out through the WhatsApp gateway (cloud or local)', async () => {
    const conv = await getOrCreateConversation(FX.tenantId, C, 'whatsapp');
    await sendMessage(conv.id, 'staff', FX.staffId('admin'), 'Sudah kami cek');
    await vi.waitFor(() => expect(wa.sent).toHaveLength(1));
    expect(wa.sent[0].text).toBe('Sudah kami cek');
  });

  it('not for web conversations', async () => {
    const conv = await getOrCreateConversation(FX.tenantId, C, 'web');
    await sendMessage(conv.id, 'staff', FX.staffId('admin'), 'x');
    await new Promise((r) => setTimeout(r, 20));
    expect(wa.sent).toHaveLength(0);
  });
});

describe('web chat bot', () => {
  const ask = async (text: string) => {
    const conv = await getOrCreateConversation(FX.tenantId, C);
    await handleWebBotReply(FX.tenantId, C, conv.id, text);
    return lastBot(conv.id);
  };

  it('shows the total due, not the amount before tax and fees', async () => {
    await prisma.invoice.update({ where: { id: INV }, data: { amount: 100000, totalAmount: 113000 } });
    expect(await ask('2')).toContain('Rp 113.000');
    expect(await ask('3')).toContain('Rp 113.000');
  });

  it('does not tell a customer with an overdue invoice that everything is paid', async () => {
    await prisma.invoice.update({ where: { id: INV }, data: { status: 'jatuh_tempo' } });
    const reply = await ask('3');
    expect(reply).not.toMatch(/Lunas/);
    expect(reply).toContain('November 2026');
  });

  it('links the invoice page when there is no gateway link, never a guessed provider URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://isp.example');
    await prisma.invoice.update({ where: { id: INV }, data: { paymentToken: 'snap-token-midtrans' } });
    const reply = await ask('bayar');
    expect(reply).not.toContain('xendit');
    expect(reply).toContain(`https://isp.example/invoice/${INV}`);
  });

  it('never repeats a gateway link, which expires within a day', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://isp.example');
    await prisma.invoice.update({ where: { id: INV }, data: { paymentUrl: 'https://pay.example/abc' } });
    const reply = await ask('3');
    expect(reply).not.toContain('pay.example');
    expect(reply).toContain(`https://isp.example/invoice/${INV}`);
  });

  it('reports a fault as a ticket in the right ISP', async () => {
    const reply = await ask('4');
    const t = await prisma.ticket.findFirst({ where: { customerId: C } });
    expect(t).toMatchObject({ tenantId: FX.tenantId, status: 'OPEN', category: 'GANGGUAN' });
    expect(reply).toContain(ticketCode(t!.id));
  });

  it('looks only at hotspot packages of the customer\'s own ISP', async () => {
    const own = await prisma.package.findMany({ where: { tenantId: FX.tenantId, type: 'hotspot', isActive: true }, select: { id: true } });
    await prisma.package.updateMany({ where: { id: { in: own.map((p) => p.id) } }, data: { isActive: false } });
    try {
      await prisma.package.create({ data: { tenantId: OTHER, name: 'Voucher Lain', price: 5000, speed: '5M', profileName: 'v', type: 'hotspot' } });
      expect(await ask('7')).toMatch(/belum ada paket voucher/);
    } finally {
      await prisma.package.updateMany({ where: { id: { in: own.map((p) => p.id) } }, data: { isActive: true } });
    }
  });

  it('hands over to live chat and back with !menu', async () => {
    const token = await clientToken(C);
    await call(clientChatApi.POST, '/api/client/chat', { token, body: { content: '5' } });
    const conv = (await prisma.chatConversation.findFirst({ where: { customerId: C, status: 'open' } }))!;
    expect(conv.subject).toBe('livechat');
    const before = await prisma.chatMessage.count({ where: { conversationId: conv.id, senderType: 'bot' } });
    await call(clientChatApi.POST, '/api/client/chat', { token, body: { content: 'internet mati' } });
    expect(await prisma.chatMessage.count({ where: { conversationId: conv.id, senderType: 'bot' } })).toBe(before); // a person answers now
    await call(clientChatApi.POST, '/api/client/chat', { token, body: { content: '!menu' } });
    expect((await prisma.chatConversation.findUnique({ where: { id: conv.id } }))!.subject).toBeNull();
  });
});
