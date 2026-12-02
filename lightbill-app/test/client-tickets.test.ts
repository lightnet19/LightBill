/**
 * Customer tickets: a customer sees and answers only their own tickets, input
 * is bounded, and the helpdesk cannot be flooded.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as ticketsApi from '@/app/api/client/tickets/route';
import * as messagesApi from '@/app/api/client/tickets/[id]/messages/route';

const clean = async () => {
  const ids = (await prisma.ticket.findMany({ where: { customerId: { in: [FX.customerActive, FX.customerIsolir] }, subject: { startsWith: 'TIX ' } }, select: { id: true } })).map((t) => t.id);
  await prisma.ticketMessage.deleteMany({ where: { ticketId: { in: ids } } });
  await prisma.ticket.deleteMany({ where: { id: { in: ids } } });
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'client-ticket' } } });
};
beforeEach(clean);
afterAll(clean);

const open = async (body: Record<string, unknown>, customer = FX.customerActive) =>
  call(ticketsApi.POST, '/api/client/tickets', { token: await clientToken(customer), body });

describe('customer tickets', () => {
  it('opens a ticket with its first message', async () => {
    const res = await open({ subject: 'TIX Internet lambat', message: 'Sejak pagi lambat', category: 'gangguan' });
    expect(res.status).toBe(200);
    const t = await prisma.ticket.findFirst({ where: { subject: 'TIX Internet lambat' }, include: { messages: true } });
    expect(t).toMatchObject({ tenantId: FX.tenantId, customerId: FX.customerActive, category: 'GANGGUAN' });
    expect(t!.messages.map((m) => m.message)).toEqual(['Sejak pagi lambat']);
  });

  it('rejects malformed or oversized input instead of crashing', async () => {
    expect((await open({ subject: 'TIX x', message: 'y', category: 5 })).status).toBe(400);
    expect((await open({ subject: 'TIX x', message: 'y'.repeat(5001) })).status).toBe(400);
    expect((await open({ subject: 'TIX ' + 'x'.repeat(300), message: 'y' })).status).toBe(400);
  });

  it('a customer cannot write into another customer\'s ticket', async () => {
    const t = await prisma.ticket.create({ data: { tenantId: FX.tenantId, customerId: FX.customerIsolir, subject: 'TIX milik orang lain' } });
    const res = await call(messagesApi.POST, `/api/client/tickets/${t.id}/messages`, { params: { id: t.id }, token: await clientToken(), body: { message: 'halo' } });
    expect(res.status).toBe(404);
    expect(await prisma.ticketMessage.count({ where: { ticketId: t.id } })).toBe(0);
  });

  it('stops a customer who opens too many tickets', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await open({ subject: `TIX spam ${i}`, message: 'x' }, FX.customerIsolir)).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
