/**
 * Ticket actions and installation stock: each stays inside its ISP, a
 * ticket's SLA incentive is credited once, and an installation either
 * takes all its stock or nothing, never more than is in stock.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async () => ({ success: true })),
  sendDirectNotification: vi.fn(async () => ({ success: true })),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';
import * as ticketAction from '@/app/api/tickets/[id]/action/route';
import * as install from '@/app/api/inventory/movement/install/route';

const T = 'tenant-tix';
const ADMIN = `${T}-admin`;
const TEK = `${T}-tek`;
const CUST = `${T}-cust`;

const token = (id: string, role: string, tenantId = T) => signToken({ id, username: id, role, tenantId, type: 'staff' }, '1h');

async function reset() {
  for (const m of ['incentiveLog', 'payrollProfile', 'inventoryLog', 'deviceAsset', 'consumableStock', 'activityLog'] as const) {
    await (prisma[m] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }).deleteMany({ where: { tenantId: T } });
  }
  const tickets = await prisma.ticket.findMany({ where: { tenantId: T }, select: { id: true } });
  await prisma.ticketMessage.deleteMany({ where: { ticketId: { in: tickets.map((t) => t.id) } } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Tiket', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.30', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: CUST, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Pelanggan Tiket', phone: '081244440001', address: 'x', status: 'active' } });
  await prisma.staff.create({ data: { id: ADMIN, tenantId: T, name: 'Admin', username: ADMIN, passwordHash: 'x', role: 'admin' } });
  await prisma.staff.create({ data: { id: TEK, tenantId: T, name: 'Teknisi', username: TEK, passwordHash: 'x', role: 'teknisi' } });
}

beforeEach(reset);
afterAll(reset);

describe('ticket actions', () => {
  it('writes the reason for pending once in the history the customer reads', async () => {
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: CUST, subject: 'x', status: 'OPEN' } });
    const res = await call(ticketAction.POST, '/x', { token: await token(ADMIN, 'admin'), body: { action: 'PENDING', note: 'menunggu kabel' }, params: { id: t.id } });
    expect(res.status).toBe(200);
    const [message] = await prisma.ticketMessage.findMany({ where: { ticketId: t.id } });
    expect(message.message.match(/menunggu kabel/g)).toHaveLength(1);
  });

  const act = async (ticketId: string, body: Record<string, unknown>, tok?: string) =>
    call(ticketAction.POST, `/api/tickets/${ticketId}/action`, { params: { id: ticketId }, token: tok ?? await token(ADMIN, 'admin'), body });

  it('credits the SLA incentive once, also when two people resolve at the same time', async () => {
    await prisma.payrollProfile.create({ data: { tenantId: T, staffId: TEK, ticketIncentive: 20000 } });
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: CUST, staffId: TEK, subject: 'Internet mati', status: 'IN_PROGRESS' } });
    const results = await Promise.all([act(t.id, { action: 'RESOLVE' }), act(t.id, { action: 'RESOLVE' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.incentiveLog.count({ where: { tenantId: T, referenceId: t.id } })).toBe(1);
  });

  it('does not resolve a ticket that is already resolved or closed', async () => {
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: CUST, subject: 'x', status: 'CLOSED' } });
    expect((await act(t.id, { action: 'RESOLVE' })).status).toBe(409);
    expect((await prisma.ticket.findUnique({ where: { id: t.id } }))!.status).toBe('CLOSED');
  });

  it('staff of another ISP cannot act on the ticket, nor assign it to their own staff', async () => {
    const t = await prisma.ticket.create({ data: { tenantId: T, customerId: CUST, subject: 'x' } });
    expect((await act(t.id, { action: 'CLOSE' }, await token(FX.staffId('admin'), 'admin', FX.tenantId))).status).toBe(404);
    expect((await act(t.id, { action: 'ASSIGN', staffId: FX.staffId('admin') })).status).toBe(404);
    expect((await prisma.ticket.findUnique({ where: { id: t.id } }))).toMatchObject({ status: 'OPEN', staffId: null });
  });
});

describe('installation stock', () => {
  const doInstall = async (body: Record<string, unknown>, tok?: string) =>
    call(install.POST, '/api/inventory/movement/install', { token: tok ?? await token(TEK, 'teknisi'), body: { customerId: CUST, ...body } });
  const stock = (id: string) => prisma.consumableStock.findUnique({ where: { id } }).then((s) => s!.quantity);

  it('never takes more than is in stock, also with two installations at once', async () => {
    const cable = await prisma.consumableStock.create({ data: { tenantId: T, category: 'CABLE', name: 'Dropcore', unit: 'METER', quantity: 100 } });
    const results = await Promise.all([
      doInstall({ consumables: [{ consumableId: cable.id, quantity: 70 }] }),
      doInstall({ consumables: [{ consumableId: cable.id, quantity: 70 }] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await stock(cable.id)).toBe(30);
  });

  it('takes nothing when one item is short', async () => {
    const cable = await prisma.consumableStock.create({ data: { tenantId: T, category: 'CABLE', name: 'Dropcore', unit: 'METER', quantity: 100 } });
    const splitter = await prisma.consumableStock.create({ data: { tenantId: T, category: 'SPLITTER', name: 'Splitter 1:8', unit: 'PCS', quantity: 1 } });
    const ont = await prisma.deviceAsset.create({ data: { tenantId: T, category: 'ONT', brand: 'ZTE', model: 'F609', sn: 'SN-1', status: 'BORROWED', staffId: TEK } });
    const res = await doInstall({ deviceId: ont.id, consumables: [{ consumableId: cable.id, quantity: 50 }, { consumableId: splitter.id, quantity: 2 }] });
    expect(res.status).toBe(400);
    expect(await stock(cable.id)).toBe(100);
    expect((await prisma.deviceAsset.findUnique({ where: { id: ont.id } }))!.status).toBe('BORROWED');
    expect(await prisma.inventoryLog.count({ where: { tenantId: T } })).toBe(0);
  });

  it('installs a device once, also when submitted twice at the same time', async () => {
    const ont = await prisma.deviceAsset.create({ data: { tenantId: T, category: 'ONT', brand: 'ZTE', model: 'F609', sn: 'SN-2', status: 'BORROWED', staffId: TEK } });
    const results = await Promise.all([doInstall({ deviceId: ont.id }), doInstall({ deviceId: ont.id })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await prisma.inventoryLog.count({ where: { tenantId: T, deviceAssetId: ont.id, action: 'INSTALLED' } })).toBe(1);
  });

  it('rejects an item that does not exist in this ISP instead of skipping it', async () => {
    const res = await doInstall({ consumables: [{ consumableId: 'tidak-ada', quantity: 1 }] });
    expect(res.status).toBe(404);
  });

  it('a technician cannot install a device lent to someone else', async () => {
    const ont = await prisma.deviceAsset.create({ data: { tenantId: T, category: 'ONT', brand: 'ZTE', model: 'F609', sn: 'SN-3', status: 'BORROWED', staffId: ADMIN } });
    expect((await doInstall({ deviceId: ont.id })).status).toBe(403);
  });
});
