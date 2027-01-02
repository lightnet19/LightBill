/** Whether a customer's line is up, in words a customer understands. */
import prisma from '@/lib/prisma';
import { getRouterClient } from '@/lib/mikrotik';
import { activeIncidentsForCustomer } from '@/lib/network-incidents';

export type LineState = 'online' | 'offline' | 'isolir' | 'paused' | 'inactive' | 'unknown';

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; names: Promise<Set<string>> }>();

/** One question to the router serves every customer looking within half a minute. */
function activeNames(router: Parameters<typeof getRouterClient>[0] & { id: string }): Promise<Set<string>> {
  const hit = cache.get(router.id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.names;
  const names = getRouterClient(router).getPPPoEActiveConnections().then((list) => new Set(list.map((c) => c.name)));
  cache.set(router.id, { at: Date.now(), names });
  names.catch(() => cache.delete(router.id));
  return names;
}

export async function connectionStatus(tenantId: string, customerId: string): Promise<{ state: LineState; incident: string | null }> {
  const customer = await prisma.customer.findFirst({ where: { id: customerId, tenantId }, include: { router: true } });
  if (!customer) return { state: 'unknown', incident: null };
  if (customer.status === 'isolir') return { state: customer.suspendType === 'sementara' ? 'paused' : 'isolir', incident: null };
  if (customer.status !== 'active') return { state: 'inactive', incident: null };

  const incident = (await activeIncidentsForCustomer(tenantId, customerId))[0]?.title ?? null;
  if (!customer.pppoeUser || !customer.router) return { state: 'unknown', incident };
  if (customer.router.authMode === 'radius') {
    const open = await prisma.radiusSession.count({ where: { customerId, status: 'active' } });
    return { state: open ? 'online' : 'offline', incident };
  }
  try {
    return { state: (await activeNames(customer.router)).has(customer.pppoeUser) ? 'online' : 'offline', incident };
  } catch {
    return { state: 'unknown', incident };
  }
}
