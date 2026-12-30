/**
 * People hear what they should, once: a ticket reply reaches the customer, an
 * alert reaches each admin once, a Telegram bot that is not registered is
 * reported. And records follow who really holds a ticket or a device.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const sent = vi.hoisted(() => ({ customer: [] as { id: string; text: string }[], direct: [] as string[] }));
vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async (id: string, p: { text: string }) => { sent.customer.push({ id, text: p.text }); return { success: true }; }),
  sendDirectNotification: vi.fn(async (_t: string, to: { phone: string }) => { sent.direct.push(to.phone); return { success: true }; }),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { sendOltAlert } from '@/lib/olt/alert';
import { createTripayTransaction } from '@/lib/payment/tripay-engine';
import { call } from './helpers/request';
import * as ticketAction from '@/app/api/tickets/[id]/action/route';
import * as ticketMessages from '@/app/api/tickets/[id]/messages/route';
import * as tenantApi from '@/app/api/tenant/route';
import * as customersApi from '@/app/api/customers/route';
import * as deviceApi from '@/app/api/inventory/devices/[id]/route';
import * as returnApi from '@/app/api/inventory/movement/return/route';

const T = 'tenant-atd';
const staff = (id: string, role: string, isActive = true) =>
  prisma.staff.create({ data: { id: `${T}-${id}`, tenantId: T, name: id, username: `${T}-${id}`, passwordHash: 'x', role, isActive } });
const token = () => signToken({ id: `${T}-admin`, username: `${T}-admin`, role: 'admin', tenantId: T, type: 'staff' }, '1h');

async function clean() {
  const where = { tenantId: T };
  await prisma.inventoryLog.deleteMany({ where });
  await prisma.deviceAsset.deleteMany({ where });
  await prisma.activityLog.deleteMany({ where });
  await prisma.ticketMessage.deleteMany({ where: { ticket: where } });
  await prisma.ticket.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.staff.deleteMany({ where });
  await prisma.package.deleteMany({ where });
  await prisma.router.deleteMany({ where });
}
beforeEach(async () => {
  await clean();
  sent.customer.length = 0; sent.direct.length = 0;
  await prisma.tenant.upsert({ where: { id: T }, update: { telegramBotToken: null, telegramWebhookSecret: null }, create: { id: T, name: 'ISP ATD', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.31', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Siti', phone: '081244440077', status: 'active' } });
  await staff('admin', 'admin');
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => { await clean(); await prisma.tenant.deleteMany({ where: { id: T } }); });

const ticket = (data = {}) => prisma.ticket.create({ data: { tenantId: T, customerId: `${T}-c`, subject: 'Lambat', status: 'OPEN', ...data } });
const act = async (id: string, body: object) => call(ticketAction.POST, '/x', { token: await token(), params: { id }, body });

describe('tickets', () => {
  it('a staff reply is sent to the customer', async () => {
    const t = await ticket();
    const res = await call(ticketMessages.POST, '/x', { token: await token(), params: { id: t.id }, body: { message: 'Besok pagi kami datang' } });
    expect(res.json).toMatchObject({ success: true, notified: true });
    expect(sent.customer).toHaveLength(1);
    expect(sent.customer[0].id).toBe(`${T}-c`);
    expect(sent.customer[0].text).toContain('Besok pagi kami datang');
  });

  it('is not assigned to someone who cannot work on it', async () => {
    const t = await ticket();
    await staff('keluar', 'teknisi', false);
    await staff('mitra', 'reseller');
    await staff('tek', 'teknisi');
    expect((await act(t.id, { action: 'ASSIGN', staffId: `${T}-keluar` })).status).toBe(400);
    expect((await act(t.id, { action: 'ASSIGN', staffId: `${T}-mitra` })).status).toBe(400);
    expect((await act(t.id, { action: 'ASSIGN', staffId: `${T}-tek` })).status).toBe(200);
  });

  it('resolving keeps an assignment a colleague made meanwhile', async () => {
    await staff('a', 'teknisi'); await staff('b', 'teknisi');
    const t = await ticket({ status: 'IN_PROGRESS', staffId: `${T}-a` });
    const read = prisma.ticket.findFirst;
    prisma.ticket.findFirst = (async (args: never) => {
      const row = await read.call(prisma.ticket, args);
      await prisma.ticket.updateMany({ where: { id: t.id }, data: { staffId: `${T}-b` } });
      return row;
    }) as unknown as typeof read;
    await act(t.id, { action: 'RESOLVE' }).finally(() => { prisma.ticket.findFirst = read; });
    expect(await prisma.ticket.findUnique({ where: { id: t.id } })).toMatchObject({ status: 'RESOLVED', staffId: `${T}-b` });
  });
});

it('one number written two ways gets one alert', async () => {
  await sendOltAlert(T, 'OLT', 'SN', '1/1', null, 'normal', 'critical', -29, 2, ['081234500001', '081234500002'], ['6281234500001', '+62 812-3450-0003']);
  expect(sent.direct).toEqual(['081234500001', '081234500002', '+62 812-3450-0003']);
});

it('says so when the Telegram bot could not be registered, and tries again on the next save', async () => {
  await prisma.tenant.update({ where: { id: T }, data: { telegramBotToken: '1:lama', telegramWebhookSecret: 'a'.repeat(64) } });
  const save = async (body: object) => call(tenantApi.PUT, '/api/tenant', { method: 'PUT', token: await token(), body });
  const reply = vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 400 }));
  vi.stubGlobal('fetch', reply);
  const failed = await save({ telegramBotToken: '2:baru' });
  expect(failed.status).toBe(200);
  expect(failed.json.warning).toMatch(/Telegram/);

  reply.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
  const retried = await save({ address: 'Jember' });
  expect(retried.json.warning).toBeUndefined();
  expect(reply).toHaveBeenCalledTimes(2);
  const now = await prisma.tenant.findUniqueOrThrow({ where: { id: T } });
  expect(now.telegramWebhookSecret).toMatch(/^[0-9a-f]{64}$/);
  expect(now.telegramWebhookSecret).not.toBe('a'.repeat(64));
});

it('a grace period for an unknown customer is refused clearly', async () => {
  const res = await call(customersApi.POST, '/api/customers', { token: await token(), body: { action: 'set_grace_period', customerId: 'tidak-ada', gracePeriodUntil: '2031-01-01' } });
  expect(res.status).toBe(404);
});

it('gateway requests do not wait forever', async () => {
  const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ success: false, message: 'x' }), { status: 400 }));
  vi.stubGlobal('fetch', f);
  await expect(createTripayTransaction({ config: { apiKey: 'a', privateKey: 'b', merchantCode: 'c' }, invoiceId: 'i', tenantId: T, amount: 1000, paymentChannel: 'QRIS', chargeFeeToCustomer: false, customerName: 'n' })).rejects.toThrow('x');
  expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
});

describe('devices', () => {
  const device = (data = {}) => prisma.deviceAsset.create({ data: { tenantId: T, category: 'ONT', brand: 'ZTE', model: 'F660', sn: `${T}-sn`, status: 'AVAILABLE', ...data } });
  const remove = async (id: string) => call(deviceApi.DELETE, '/x', { method: 'DELETE', token: await token(), params: { id } });
  const giveBack = async (deviceId: string) => call(returnApi.POST, '/x', { token: await token(), body: { deviceId, targetStatus: 'AVAILABLE' } });

  it('one that is still at a customer is not deleted; back in the warehouse it can be', async () => {
    const d = await device({ status: 'INSTALLED', customerId: `${T}-c` });
    expect((await remove(d.id)).status).toBe(409);
    expect((await giveBack(d.id)).status).toBe(200);
    expect((await remove(d.id)).status).toBe(200);
  });

  it('a second return is refused and not logged', async () => {
    const d = await device({ status: 'BORROWED', staffId: `${T}-admin` });
    expect((await giveBack(d.id)).status).toBe(200);
    expect((await giveBack(d.id)).status).toBe(409);
    expect(await prisma.inventoryLog.count({ where: { deviceAssetId: d.id, action: 'RETURNED' } })).toBe(1);
  });
});
