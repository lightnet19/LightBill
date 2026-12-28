/**
 * An isolation or removal is only done once the running session is gone.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { pushAccount, removeAccount, retryPendingAccounts } from '@/lib/router-account';

const ros = vi.hoisted(() => ({ drop: true as boolean | 'throw' }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    updatePPPoESecret: async () => true,
    deletePPPoESecret: async () => true,
    removePPPoEActiveConnection: async () => {
      if (ros.drop === 'throw') throw new Error('router offline');
      return ros.drop;
    },
  }),
}));

const R = 'router-drop';
const C = 'cust-drop';

beforeAll(async () => {
  await prisma.router.create({ data: { id: R, tenantId: FX.tenantId, name: 'R-drop', host: '10.8.8.8', port: 80, username: 'a', password: 'b', authMode: 'radius' } });
  await prisma.customer.create({ data: { id: C, tenantId: FX.tenantId, routerId: R, packageId: FX.packageId, name: 'Putus', phone: '081266660088', address: 'x', status: 'isolir', pppoeUser: 'putus01' } });
});
beforeEach(async () => {
  ros.drop = true;
  await prisma.customer.update({ where: { id: C }, data: { routerSyncPending: null } });
});
afterAll(async () => {
  await prisma.activityLog.deleteMany({ where: { action: 'router_sync_retry', detail: { contains: 'R-drop' } } });
  await prisma.customer.delete({ where: { id: C } });
  await prisma.router.delete({ where: { id: R } });
});

const customer = () => prisma.customer.findUniqueOrThrow({ where: { id: C }, include: { router: true, package: true } });

describe.each(['radius', 'local'])('%s router', (authMode) => {
  beforeAll(() => prisma.router.update({ where: { id: R }, data: { authMode } }));

  it.each([false, 'throw'] as const)('keeps an isolation pending when the disconnect fails (%s), then retries it', async (drop) => {
    ros.drop = drop;
    expect((await pushAccount(await customer())).ok).toBe(false);
    expect((await customer()).routerSyncPending).toBe('state');
    ros.drop = true;
    expect(await retryPendingAccounts(R)).toBe(1);
    expect((await customer()).routerSyncPending).toBeNull();
  });

  it('reports a removal that left the session running', async () => {
    ros.drop = false;
    const result = await removeAccount(await customer());
    expect(result).toMatchObject({ ok: false });
    expect(result.error).toContain('belum terputus');
  });
});
