/** What a customer's own portal shows and does. */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import * as chatApi from '@/app/api/client/chat/route';
import * as dashboardApi from '@/app/api/client/dashboard/route';
import * as replyApi from '@/app/api/client/tickets/[id]/messages/route';
import * as ticketActionApi from '@/app/api/tickets/[id]/action/route';
import { call } from './helpers/request';
import { clientToken, staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';

const C = 'cust-portal';
let token: string;

async function wipe() {
  await prisma.chatConversation.deleteMany({ where: { customerId: C } });
  await prisma.ticket.deleteMany({ where: { customerId: C } });
  await prisma.incentiveLog.deleteMany({ where: { referenceId: 'tk-portal' } });
  await prisma.payrollProfile.deleteMany({ where: { staffId: FX.staffId('teknisi') } });
  await prisma.customer.deleteMany({ where: { id: C } });
}

beforeEach(async () => {
  await wipe();
  const base = await prisma.customer.findFirstOrThrow({ where: { tenantId: FX.tenantId } });
  await prisma.customer.create({ data: { id: C, tenantId: FX.tenantId, routerId: base.routerId, packageId: base.packageId, name: 'Portal', status: 'active' } });
  token = await clientToken(C);
});
afterAll(wipe);

const poll = (query = '') => call(chatApi.GET, `/api/client/chat${query}`, { token }).then((r) => r.json);
const conversations = () => prisma.chatConversation.findMany({ where: { customerId: C } });

describe('portal chat polling', () => {
  it('does not open an empty conversation for someone who only visits', async () => {
    expect((await poll()).conversation.messages).toEqual([]);
    expect(await conversations()).toHaveLength(0);
  });

  it('leaves a WhatsApp conversation on WhatsApp, so staff replies still reach the phone', async () => {
    await prisma.chatConversation.create({ data: { tenantId: FX.tenantId, customerId: C, channel: 'whatsapp', status: 'open', openKey: `${FX.tenantId}:${C}` } });
    await poll();
    await poll('?read=1');
    expect((await conversations())[0].channel).toBe('whatsapp');
  });

  it('keeps the unread badge until the chat is actually opened', async () => {
    await prisma.chatConversation.create({ data: { tenantId: FX.tenantId, customerId: C, channel: 'web', status: 'open', openKey: `${FX.tenantId}:${C}`, unreadByCustomer: 2 } });
    await poll();
    expect((await poll()).conversation.unreadByCustomer).toBe(2);
    await poll('?read=1');
    expect((await conversations())[0].unreadByCustomer).toBe(0);
  });
});

describe('portal bills', () => {
  it('leave out what staff wrote for themselves', async () => {
    const bill = await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2026-01', amount: 1000, status: 'terbit', dueDate: new Date(), notes: 'janji bayar, sering telat' } });
    try {
      const r = await call(dashboardApi.GET, '/x', { token });
      expect(r.json.invoices).toHaveLength(1);
      expect(JSON.stringify(r.json)).not.toContain('sering telat');
    } finally {
      await prisma.invoice.delete({ where: { id: bill.id } });
    }
  });
});

describe('portal tickets', () => {
  const ticket = (status: string) =>
    prisma.ticket.create({ data: { id: 'tk-portal', tenantId: FX.tenantId, customerId: C, staffId: FX.staffId('teknisi'), subject: 'Mati', category: 'GANGGUAN', status, priority: 'NORMAL' } });
  const seen = async () => (await call(dashboardApi.GET, '/x', { token })).json.tickets[0].messages.map((m: { message: string }) => m.message).join('\n');

  it('never shows the customer what a technician is paid for the ticket', async () => {
    await ticket('OPEN');
    await prisma.payrollProfile.create({ data: { tenantId: FX.tenantId, staffId: FX.staffId('teknisi'), ticketIncentive: 25000 } });
    const res = await call(ticketActionApi.POST, '/x', { token: await staffToken('teknisi'), body: { action: 'RESOLVE' }, params: { id: 'tk-portal' } });
    expect(res.status).toBe(200);
    expect(await prisma.incentiveLog.count({ where: { referenceId: 'tk-portal' } })).toBe(1);
    expect(await seen()).toContain('RESOLVED');
    expect(await seen()).not.toMatch(/Insentif|25[.,]000/);
  });

  it('also hides it from history written before this fix', async () => {
    await ticket('RESOLVED');
    await prisma.ticketMessage.create({ data: { ticketId: 'tk-portal', sender: 'Sistem', message: 'Tiket ditandai selesai (RESOLVED) oleh Budi. Insentif SLA Rp25,000 ditambahkan. Info: kabel diganti' } });
    expect(await seen()).toBe('Tiket ditandai selesai (RESOLVED) oleh Budi. Info: kabel diganti');
  });

  it.each(['RESOLVED', 'CLOSED'])('refuses a reply on a %s ticket, where nobody would read it', async (status) => {
    await ticket(status);
    const res = await call(replyApi.POST, '/x', { token, body: { message: 'masih mati' }, params: { id: 'tk-portal' } });
    expect(res.status).toBe(409);
    expect(await prisma.ticketMessage.count({ where: { ticketId: 'tk-portal' } })).toBe(0);
  });
});
