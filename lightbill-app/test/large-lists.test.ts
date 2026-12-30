/** Lists keep loading after an ISP passes ~1000 rows (999 parameters per SQLite query was the limit). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as tickets from '@/app/api/tickets/route';
import * as churn from '@/app/api/analytics/churn/route';
import * as chat from '@/app/api/chat/route';

const N = 1100;
const ids = Array.from({ length: N }, (_, i) => `large-${i}`);

async function clean() {
  await prisma.ticket.deleteMany({ where: { customerId: { startsWith: 'large-' } } });
  await prisma.chatConversation.deleteMany({ where: { customerId: { startsWith: 'large-' } } });
  await prisma.customer.deleteMany({ where: { id: { startsWith: 'large-' } } });
}

beforeAll(async () => {
  await clean();
  await prisma.customer.createMany({
    data: ids.map((id, i) => ({
      id, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: `Besar ${i}`,
      phone: `0815${String(i).padStart(8, '0')}`, pppoeUser: id, status: 'active', address: 'x',
    })),
  });
  await prisma.ticket.createMany({ data: ids.map((customerId) => ({ tenantId: FX.tenantId, customerId, subject: 'x', category: 'UMUM', status: 'CLOSED' })) });
  await prisma.chatConversation.createMany({ data: ids.map((customerId) => ({ tenantId: FX.tenantId, customerId, status: 'closed' })) });
}, 60_000);
afterAll(clean);

it('the ticket board opens', async () => {
  const res = await call(tickets.GET, '/api/tickets', { token: await staffToken('admin') });
  expect(res.status).toBe(200);
  expect(res.json.tickets.length).toBeGreaterThanOrEqual(N);
});

it('the chat list opens', async () => {
  const res = await call(chat.GET, '/api/chat?status=all', { token: await staffToken('admin') });
  expect(res.status).toBe(200);
  expect(res.json.length).toBeGreaterThanOrEqual(N);
});

it('churn risk is calculated for everyone', async () => {
  const res = await call(churn.POST, '/api/analytics/churn', { token: await staffToken('owner'), body: {} });
  expect(res.status).toBe(200);
  expect(await prisma.customerAnalytics.count({ where: { customerId: { startsWith: 'large-' } } })).toBe(N);
}, 60_000);

it('chosen contacts for a blast can be looked up by id', async () => {
  const found = await prisma.customer.findMany({
    where: { id: { in: ids } }, include: { invoices: { orderBy: { dueDate: 'asc' }, take: 1 } },
  });
  expect(found).toHaveLength(N);
});
