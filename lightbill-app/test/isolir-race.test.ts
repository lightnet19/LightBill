/**
 * Auto-isolir walks the overdue list one router call at a time. Whatever
 * happens to a later customer meanwhile must be respected.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

const hooks = vi.hoisted(() => ({ current: '', onPush: null as null | (() => Promise<void>), pushed: [] as { id: string; status: string }[] }));
vi.mock('@/lib/router-account', async (original) => ({
  ...(await original<typeof import('@/lib/router-account')>()),
  pushAccount: vi.fn(async (c: { id: string; status: string }) => {
    hooks.current = c.id;
    const hook = hooks.onPush;
    hooks.onPush = null;
    await hook?.();
    // Recorded when the router call ends: the last one wins on the router.
    hooks.pushed.push({ id: c.id, status: c.status });
    return { ok: true };
  }),
}));

import prisma from '@/lib/prisma';
import * as invoices from '@/app/api/invoices/route';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';

const T = 'tenant-isolir-race';
let token: string;
const ids = ['a', 'b'].map((k) => `${T}-${k}`);

async function wipe() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  hooks.onPush = null;
  hooks.pushed = [];
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.10', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  for (const id of ids) {
    await prisma.customer.create({ data: { id, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: id, pppoeUser: id, status: 'active' } });
    await prisma.invoice.create({ data: { id: `${id}-inv`, tenantId: T, customerId: id, period: '2030-01', amount: 100000, status: 'terbit', dueDate: new Date(Date.now() - 86_400_000) } });
  }
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'a', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  token = await signToken({ id: `${T}-admin`, username: `${T}-admin`, role: 'admin', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

const run = () => call(invoices.POST, '/api/invoices', { method: 'POST', token, body: { action: 'check-isolir' } });
const state = async (id: string) => [
  (await prisma.invoice.findUniqueOrThrow({ where: { id: `${id}-inv` } })).status,
  (await prisma.customer.findUniqueOrThrow({ where: { id } })).status,
];
/** The other customer than the one the router is being told about. */
const other = () => ids.find((id) => id !== hooks.current)!;
const pay = (id: string) => settleInvoices({ tenantId: T, invoiceIds: [`${id}-inv`], source: 'manual', method: 'tunai', notes: 'x', actor: { staffId: `${T}-admin`, label: 'a' } });

describe('payments that arrive while auto-isolir is running', () => {
  it('leaves a customer alone who paid before their turn', async () => {
    let paid = '';
    hooks.onPush = async () => { paid = other(); await pay(paid); };
    expect((await run()).status).toBe(200);
    expect(await state(paid)).toEqual(['lunas', 'active']);
    expect(hooks.pushed.map((p) => p.id)).not.toContain(paid);
  });

  it('puts the router right when the payment lands during that customer own cut-off', async () => {
    let paid = '';
    hooks.onPush = async () => { paid = hooks.current; await pay(paid); };
    await run();
    expect(await state(paid)).toEqual(['lunas', 'active']);
    expect(hooks.pushed.filter((p) => p.id === paid).at(-1)?.status).toBe('active');
  });

  it('respects a grace period given while it runs', async () => {
    let spared = '';
    hooks.onPush = async () => { spared = other(); await prisma.customer.update({ where: { id: spared }, data: { gracePeriodUntil: new Date(Date.now() + 86_400_000) } }); };
    await run();
    expect((await state(spared))[1]).toBe('active');
  });
});
