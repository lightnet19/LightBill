/** Two people acting on the same record: the second is told, not obeyed. */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

vi.mock('@/lib/notification-service', async (orig) => ({
  ...(await orig<typeof import('@/lib/notification-service')>()),
  sendNotification: vi.fn(async () => ({ success: true })),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import * as tickets from '@/app/api/tickets/[id]/action/route';
import * as reject from '@/app/api/field-registration/[id]/reject/route';
import { call } from './helpers/request';

const T = 'tenant-status-race';
const token = (id: string) => signToken({ id: `${T}-${id}`, username: `${T}-${id}`, role: 'admin', tenantId: T, type: 'staff' }, '1h');
const act = async (who: string, body: object) => call(tickets.POST, '/x', { method: 'POST', token: await token(who), body, params: { id: `${T}-ticket` } });
const ticket = () => prisma.ticket.findUniqueOrThrow({ where: { id: `${T}-ticket` } });

async function wipe() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customerRegistration.deleteMany({ where: { tenantId: T } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}
beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  for (const who of ['andi', 'budi']) await prisma.staff.create({ data: { id: `${T}-${who}`, tenantId: T, name: who, username: `${T}-${who}`, passwordHash: 'x', role: 'admin' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.70', username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'c' } });
  await prisma.ticket.create({ data: { id: `${T}-ticket`, tenantId: T, customerId: `${T}-c`, subject: 's' } });
});
afterAll(wipe);

describe('claiming a ticket', () => {
  it('goes to one technician only', async () => {
    const [a, b] = await Promise.all([act('andi', { action: 'CLAIM' }), act('budi', { action: 'CLAIM' })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await ticket()).staffId).toBe(`${T}-${a.status === 200 ? 'andi' : 'budi'}`);
  });

  it('does not reopen a closed one, but still a resolved one', async () => {
    await act('andi', { action: 'CLOSE' });
    expect((await act('budi', { action: 'CLAIM' })).status).toBe(409);
    expect((await ticket()).status).toBe('CLOSED');
    await prisma.ticket.update({ where: { id: `${T}-ticket` }, data: { status: 'RESOLVED', staffId: `${T}-andi` } });
    expect((await act('budi', { action: 'CLAIM' })).status).toBe(200);
  });

  it('can be repeated by its own technician, and reassigned by an assignment', async () => {
    await act('andi', { action: 'CLAIM' });
    expect((await act('andi', { action: 'CLAIM' })).status).toBe(200);
    expect((await act('budi', { action: 'ASSIGN', staffId: `${T}-budi` })).status).toBe(200);
    expect((await ticket()).staffId).toBe(`${T}-budi`);
  });
});

describe('rejecting a registration', () => {
  it('does not overwrite an approval that lands while it is rejecting', async () => {
    const id = `${T}-reg`;
    await prisma.customerRegistration.create({ data: { id, tenantId: T, submittedBy: `${T}-andi`, nameKtp: 'n', nickname: 'n', idType: 'KTP', idNumber: '1234567890123456', phone: '081200000009', address: 'a', packageId: `${T}-p`, routerId: `${T}-r`, pppoeUser: `${T}-u`, pppoePass: 'p', billingMode: 'FIXED_DATE', status: 'pending' } });
    const read = prisma.customerRegistration.findFirst.bind(prisma.customerRegistration);
    const spy = vi.spyOn(prisma.customerRegistration, 'findFirst').mockImplementationOnce((async (args: Parameters<typeof read>[0]) => {
      const found = await read(args);
      // Someone else approves between the check and the write.
      await prisma.customerRegistration.update({ where: { id }, data: { status: 'approved' } });
      return found;
    }) as never);
    const res = await call(reject.POST, '/x', { method: 'POST', token: await token('budi'), body: { reason: 'no' }, params: { id } });
    spy.mockRestore();
    expect(res.status).toBe(404);
    expect((await prisma.customerRegistration.findUniqueOrThrow({ where: { id } })).status).toBe('approved');
  });
});
