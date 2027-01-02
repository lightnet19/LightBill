/** Line status in the portal, photos in tickets, and who keeps dropping. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';

const active = vi.hoisted(() => vi.fn(async () => [{ name: 'p4-line' }]));
vi.mock('@/lib/mikrotik', async (load) => ({ ...(await load<typeof import('@/lib/mikrotik')>()), getRouterClient: () => ({ getPPPoEActiveConnections: active }) }));
vi.mock('@/lib/notification-service', () => ({ sendNotification: vi.fn(async () => ({ success: true })), sendDirectNotification: vi.fn() }));

import prisma from '@/lib/prisma';
import * as connection from '@/app/api/client/connection/route';
import * as unstable from '@/app/api/monitor/unstable/route';
import * as staffReply from '@/app/api/tickets/[id]/messages/route';
import * as clientReply from '@/app/api/client/tickets/[id]/messages/route';
import * as staffPhoto from '@/app/api/tickets/[id]/photos/[messageId]/route';
import * as clientPhoto from '@/app/api/client/tickets/[id]/photos/[messageId]/route';
import { call } from './helpers/request';
import { clientToken, staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';

const ID = 'cust-p4';
const TICKET = 'ticket-p4';
const ROUTER = 'router-p4';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-photos-'));
process.env.TICKET_PHOTO_DIR = dir;

async function clean() {
  await prisma.customerSessionHistory.deleteMany({ where: { customerId: ID } });
  await prisma.ticket.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
  await prisma.router.deleteMany({ where: { id: ROUTER } });
}
beforeEach(async () => {
  await clean();
  // Its own router: other files change the shared one.
  await prisma.router.create({ data: { id: ROUTER, tenantId: FX.tenantId, name: 'R-P4', host: '192.0.2.40', username: 'a', password: 'b', authMode: 'local' } });
  await prisma.customer.create({ data: { id: ID, tenantId: FX.tenantId, packageId: FX.packageId, routerId: ROUTER, name: 'Pipit', pppoeUser: 'p4-line', status: 'active' } });
  await prisma.ticket.create({ data: { id: TICKET, tenantId: FX.tenantId, customerId: ID, subject: 'Kabel putus' } });
});
afterAll(async () => { await clean(); fs.rmSync(dir, { recursive: true, force: true }); });

const line = async () => (await call(connection.GET, '/x', { token: await clientToken(ID) })).json.state;

describe('line status in the portal', () => {
  it('says isolated before asking any router, then whether the session is up', async () => {
    await prisma.customer.update({ where: { id: ID }, data: { status: 'isolir' } });
    expect(await line()).toBe('isolir');
    expect(active).not.toHaveBeenCalled();
    await prisma.customer.update({ where: { id: ID }, data: { status: 'active' } });
    expect(await line()).toBe('online');
    await prisma.customer.update({ where: { id: ID }, data: { pppoeUser: 'p4-gone' } });
    expect(await line()).toBe('offline');
    // The router is asked once for all of them.
    expect(active).toHaveBeenCalledTimes(1);
  });
});

describe('ticket photos', () => {
  const picture = async () => new File([new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f00' } }).png().toBuffer())], 'a.png', { type: 'image/png' });
  const send = async (handler: typeof staffReply.POST, token: string, file: File) => {
    const form = new FormData();
    form.append('photo', file);
    return call(handler, '/x', { method: 'POST', token, form, params: { id: TICKET } });
  };

  it('takes a photo from either side and shows it only to those involved', async () => {
    const [noc, mine, other] = await Promise.all([staffToken('teknisi'), clientToken(ID), clientToken(FX.customerActive)]);
    const sent = await send(clientReply.POST, mine, await picture());
    expect(sent.status).toBe(200);
    expect(sent.json.message.message).toBe('📷 Foto');
    const params = { id: TICKET, messageId: sent.json.message.id };
    expect((await call(clientPhoto.GET, '/x', { token: mine, params })).headers.get('content-type')).toBe('image/jpeg');
    expect((await call(clientPhoto.GET, '/x', { token: other, params })).status).toBe(404);
    expect((await call(staffPhoto.GET, '/x', { token: noc, params })).status).toBe(200);
    expect((await send(staffReply.POST, noc, await picture())).status).toBe(200);
  });

  it('refuses what is not a picture', async () => {
    const r = await send(clientReply.POST, await clientToken(ID), new File(['<svg/>'], 'a.png', { type: 'image/png' }));
    expect(r.status).toBe(400);
    expect(await prisma.ticketMessage.count({ where: { ticketId: TICKET } })).toBe(0);
  });
});

describe('often disconnected', () => {
  it('lists those who dropped at least as often as asked', async () => {
    const drop = (daysAgo: number) => prisma.customerSessionHistory.create({ data: { tenantId: FX.tenantId, customerId: ID, routerId: ROUTER, connectedAt: new Date(Date.now() - daysAgo * 86_400_000 - 1000), disconnectedAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    for (const daysAgo of [0, 1, 2, 10]) await drop(daysAgo);
    const ask = async (q: string) => (await call(unstable.GET, `/x?${q}`, { token: await staffToken('noc') })).json;
    expect((await ask('days=7&min=3')).customers).toMatchObject([{ id: ID, drops: 3 }]);
    expect((await ask('days=7&min=4')).customers).toEqual([]);
    expect((await ask('days=30&min=4')).customers).toMatchObject([{ drops: 4 }]);
  });
});
