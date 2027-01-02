/**
 * Staff do not keep the app open: waiting chats and new tickets go to the
 * numbers and chats the ISP chose, and are raised again if nobody answers.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const sentWa = vi.fn(async (_t: string, _to: string, _text: string) => true);
const sentTg = vi.fn(async (_t: string, _to: string, _text: string) => true);
vi.mock('@/lib/whatsapp-engine', async (orig) => ({ ...(await orig<typeof import('@/lib/whatsapp-engine')>()), sendWhatsAppMessage: (a: string, b: string, c: string) => sentWa(a, b, c), listWhatsAppGroups: async () => [] }));
vi.mock('@/lib/telegram-engine', async (orig) => ({ ...(await orig<typeof import('@/lib/telegram-engine')>()), sendTelegramMessage: (a: string, b: string, c: string) => sentTg(a, b, c) }));

import prisma from '@/lib/prisma';
import { alertAssigned, alertChatWaiting, alertNewTicket, escalateWaiting, isStaffNumber, validateStaffAlerts } from '@/lib/staff-alerts';

const T = 'tenant-alerts';
const C = `${T}-c`;
const CONFIG = {
  escalateMinutes: 15,
  recipients: [
    { name: 'Teknisi', channel: 'telegram', to: '-100200300', kinds: ['gangguan'], escalation: false },
    { name: 'Admin', channel: 'whatsapp', to: '081200000001', kinds: ['chat', 'tagihan'], escalation: false },
    { name: 'Owner', channel: 'whatsapp', to: '120363000000000000@g.us', kinds: [], escalation: true },
  ],
};

async function clean() {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'staff-' } } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.chatMessage.deleteMany({ where: { conversation: { tenantId: T } } });
  await prisma.chatConversation.deleteMany({ where: { tenantId: T } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
}

beforeEach(async () => {
  await clean();
  sentWa.mockClear(); sentTg.mockClear();
  const data = { staffAlerts: JSON.stringify(CONFIG), lnbServerUrl: 'https://billing.example', phone: '081299999999' };
  await prisma.tenant.upsert({ where: { id: T }, update: data, create: { id: T, name: 'NetKita', slug: T, ...data } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: 'x', username: 'x', password: 'x' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, name: 'Budi', routerId: `${T}-r`, packageId: `${T}-p`, address: 'Jl. Melati 1' } });
});
afterAll(async () => { await clean(); await prisma.tenant.deleteMany({ where: { id: T } }); });

const ticket = (category: string, createdAt = new Date()) =>
  prisma.ticket.create({ data: { tenantId: T, customerId: C, subject: 'Internet mati', category, createdAt } });
const chat = async (messages: { senderType: string; ago: number }[]) => {
  const c = await prisma.chatConversation.create({ data: { tenantId: T, customerId: C, channel: 'whatsapp', subject: 'livechat', lastMessageAt: new Date() } });
  for (const m of messages) {
    await prisma.chatMessage.create({ data: { conversationId: c.id, senderType: m.senderType, content: 'Tolong', contentType: 'text', createdAt: new Date(Date.now() - m.ago * 60_000) } });
  }
  return c.id;
};

describe('who is told', () => {
  it('sends a ticket to the recipients of its category only', async () => {
    await alertNewTicket((await ticket('GANGGUAN')).id);
    expect(sentTg.mock.calls.map((c) => c[1])).toEqual(['-100200300']);
    expect(sentTg.mock.calls[0][2]).toContain('Budi');
    expect(sentTg.mock.calls[0][2]).toContain('https://billing.example/dashboard/tickets');
    expect(sentWa).not.toHaveBeenCalled();
    await alertNewTicket((await ticket('TAGIHAN')).id);
    expect(sentWa.mock.calls.map((c) => c[1])).toEqual(['081200000001']);
  });

  it('says a customer is waiting once, and not while staff are answering', async () => {
    const id = await chat([{ senderType: 'customer', ago: 1 }]);
    await alertChatWaiting(id, 'Internet mati');
    await alertChatWaiting(id, 'Halo?');
    expect(sentWa).toHaveBeenCalledTimes(1);
    await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'staff-chat:' } } });
    await prisma.chatMessage.create({ data: { conversationId: id, senderType: 'staff', content: 'Siap', contentType: 'text' } });
    await alertChatWaiting(id, 'Terima kasih');
    expect(sentWa).toHaveBeenCalledTimes(1);
  });

  it('tells the assigned technician on their own contacts', async () => {
    const staff = await prisma.staff.create({ data: { tenantId: T, name: 'Andi', username: 'andi', passwordHash: 'x', role: 'teknisi', phone: '081277777777', telegramChatId: '555' } });
    await alertAssigned((await ticket('GANGGUAN')).id, staff.id);
    expect(sentWa.mock.calls.map((c) => c[1])).toEqual(['081277777777']);
    expect(sentTg.mock.calls.map((c) => c[1])).toEqual(['555']);
    expect(sentWa.mock.calls[0][2]).toContain('Jl. Melati 1');
  });

  it('never fails the work that caused it', async () => {
    sentTg.mockRejectedValueOnce(new Error('jaringan'));
    await expect(alertNewTicket((await ticket('GANGGUAN')).id)).resolves.toBeUndefined();
  });

  it('knows a colleague from a stranger', async () => {
    await prisma.staff.create({ data: { tenantId: T, name: 'Andi', username: 'andi', passwordHash: 'x', role: 'teknisi', phone: '0812-7777-7777' } });
    expect(await isStaffNumber(T, '6281277777777')).toBe(true);
    expect(await isStaffNumber(T, '6281200000001')).toBe(true);
    expect(await isStaffNumber(T, '6281300000000')).toBe(false);
  });
});

describe('escalation', () => {
  it('raises an unanswered ticket and chat once, to the escalation recipients', async () => {
    await ticket('GANGGUAN', new Date(Date.now() - 20 * 60_000));
    await chat([{ senderType: 'customer', ago: 20 }]);
    expect(await escalateWaiting()).toBe(2);
    expect(sentWa.mock.calls.every((c) => c[1] === '120363000000000000@g.us')).toBe(true);
    expect(await escalateWaiting()).toBe(0);
  });

  it('leaves what is recent, answered or taken', async () => {
    await ticket('GANGGUAN', new Date(Date.now() - 5 * 60_000));
    const claimed = await ticket('GANGGUAN', new Date(Date.now() - 20 * 60_000));
    await prisma.ticket.update({ where: { id: claimed.id }, data: { status: 'IN_PROGRESS' } });
    await chat([{ senderType: 'customer', ago: 30 }, { senderType: 'staff', ago: 25 }]);
    expect(await escalateWaiting()).toBe(0);
  });

  it('counts the wait from the first message staff have not answered', async () => {
    await chat([{ senderType: 'staff', ago: 60 }, { senderType: 'customer', ago: 20 }, { senderType: 'customer', ago: 1 }]);
    expect(await escalateWaiting()).toBe(1);
  });
});

describe('settings', () => {
  it('refuses what cannot be sent to', () => {
    const one = (r: object) => validateStaffAlerts({ recipients: [{ name: 'A', channel: 'whatsapp', to: '0812000000', kinds: ['chat'], ...r }] });
    expect(typeof one({})).toBe('object');
    expect(one({ to: 'bukan nomor' })).toContain('WhatsApp');
    expect(one({ channel: 'telegram', to: '@grup' })).toContain('Telegram');
    expect(one({ kinds: [] })).toContain('jenis');
    expect(validateStaffAlerts({ escalateMinutes: -1, recipients: [] })).toContain('eskalasi');
  });
});
