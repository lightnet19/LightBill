/**
 * The simulated router (connectionMode "simulation", used for demos) loads its
 * PPPoE secrets from the database once per process. A customer added to the
 * router afterwards must still be found, as on a real router that has the
 * account, instead of every update being reported as "rejected".
 */
import { describe, it, expect, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { getRouterClient } from '@/lib/mikrotik';
import { FX } from './setup/fixtures';

const created: string[] = [];
afterAll(async () => { await prisma.customer.deleteMany({ where: { id: { in: created } } }); });

describe('simulated router', () => {
  it('finds a customer added after it loaded its secrets', async () => {
    const router = (await prisma.router.findUnique({ where: { id: FX.routerId } }))!;
    const client = getRouterClient(router);
    await client.getPPPoESecrets(); // load now, before the customer exists
    const c = await prisma.customer.create({ data: { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Sim Baru', pppoeUser: `sim-baru-${Date.now()}`, pppoePass: 'pw', status: 'isolir' } });
    created.push(c.id);
    expect(await client.updatePPPoESecret(c.pppoeUser!, { disabled: false })).toBe(true);
    const secret = (await client.getPPPoESecrets()).find((s) => s.name === c.pppoeUser);
    expect(secret).toMatchObject({ disabled: false, password: 'pw' });
  });

  it('still reports an account that exists nowhere', async () => {
    const router = (await prisma.router.findUnique({ where: { id: FX.routerId } }))!;
    expect(await getRouterClient(router).updatePPPoESecret('tidak-ada-di-mana-pun', { disabled: true })).toBe(false);
  });
});
