/** Staff phones ring through Web Push, each for what their role handles. */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const send = vi.fn(async (_s: { endpoint: string }, _body: string) => ({}));
vi.mock('web-push', async (orig) => {
  const real = (await orig<{ default: typeof import('web-push') }>()).default;
  return { default: { generateVAPIDKeys: real.generateVAPIDKeys, sendNotification: (a: { endpoint: string }, b: string) => send(a, b) } };
});

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import * as api from '@/app/api/push/route';
import { pushKeys, validPushEndpoint } from '@/lib/push';
import { alertAssigned, alertNewTicket } from '@/lib/staff-alerts';

const T = 'tenant-push';
const ROLES = ['admin', 'teknisi', 'kasir'] as const;
const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const KEYS = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
const token = (role: string) => signToken({ id: `${T}-${role}`, username: role, role, tenantId: T, type: 'staff' }, '1h');
const subscribe = async (role: string, url = endpoint(role)) =>
  call(api.POST, '/api/push', { token: await token(role), body: { subscription: { endpoint: url, keys: KEYS } } });
const rang = () => send.mock.calls.map((c) => c[0].endpoint.split('/').pop()).sort();

async function clean() {
  await prisma.pushSubscription.deleteMany({ where: { tenantId: T } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
}

beforeEach(async () => {
  await clean();
  send.mockClear();
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'NetKita', slug: T } });
  for (const role of ROLES) await prisma.staff.create({ data: { id: `${T}-${role}`, tenantId: T, name: role, username: role, passwordHash: 'x', role } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: 'x', username: 'x', password: 'x' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, name: 'Budi', routerId: `${T}-r`, packageId: `${T}-p` } });
});
afterAll(async () => { await clean(); await prisma.tenant.deleteMany({ where: { id: T } }); });

const ticket = (category: string) => prisma.ticket.create({ data: { tenantId: T, customerId: `${T}-c`, subject: 'Internet mati', category } });

describe('web push', () => {
  it('makes one key pair per ISP and keeps the private key encrypted', async () => {
    const [a, b] = await Promise.all([pushKeys(T), pushKeys(T)]);
    expect(a.publicKey).toBe(b.publicKey);
    const raw = await prisma.$queryRaw<{ vapidPrivateKey: string }[]>`SELECT "vapidPrivateKey" FROM "Tenant" WHERE "id" = ${T}`;
    expect(raw[0].vapidPrivateKey).not.toBe(a.privateKey);
  });

  it('only accepts the push services of browsers', async () => {
    expect(validPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://192.168.1.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x']) {
      expect(validPushEndpoint(bad), bad).toBe(false);
    }
    expect((await subscribe('admin', 'https://internal.test/x')).status).toBe(400);
  });

  it('rings the roles a ticket concerns, and the assigned person', async () => {
    for (const role of ROLES) expect((await subscribe(role)).status).toBe(200);
    await alertNewTicket((await ticket('GANGGUAN')).id);
    expect(rang()).toEqual(['admin', 'teknisi']);
    send.mockClear();
    await alertNewTicket((await ticket('TAGIHAN')).id);
    expect(rang()).toEqual(['admin', 'kasir']);
    send.mockClear();
    const t = await ticket('GANGGUAN');
    await alertAssigned(t.id, `${T}-teknisi`);
    expect(rang()).toEqual(['teknisi']);
    expect(JSON.parse(send.mock.calls[0][1])).toMatchObject({ url: '/dashboard/tickets', title: expect.stringContaining('ditugaskan'), body: expect.stringContaining('Budi') });
  });

  it('forgets a device that is gone, skips inactive staff, and moves a shared phone', async () => {
    await subscribe('admin');
    send.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }));
    await alertNewTicket((await ticket('GANGGUAN')).id);
    expect(await prisma.pushSubscription.count({ where: { tenantId: T } })).toBe(0);
    await subscribe('admin', endpoint('hp'));
    await subscribe('teknisi', endpoint('hp'));
    expect(await prisma.pushSubscription.findMany({ where: { tenantId: T } })).toMatchObject([{ staffId: `${T}-teknisi` }]);
    await prisma.staff.update({ where: { id: `${T}-teknisi` }, data: { isActive: false } });
    send.mockClear();
    await alertNewTicket((await ticket('GANGGUAN')).id);
    expect(send).not.toHaveBeenCalled();
  });

  it('only lets a person remove their own device', async () => {
    await subscribe('admin');
    await call(api.DELETE, '/api/push', { method: 'DELETE', token: await token('kasir'), body: { endpoint: endpoint('admin') } });
    expect(await prisma.pushSubscription.count({ where: { tenantId: T } })).toBe(1);
    await call(api.DELETE, '/api/push', { method: 'DELETE', token: await token('admin'), body: { endpoint: endpoint('admin') } });
    expect(await prisma.pushSubscription.count({ where: { tenantId: T } })).toBe(0);
  });
});
