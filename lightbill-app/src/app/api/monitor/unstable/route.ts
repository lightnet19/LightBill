import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

const within = (value: string | null, fallback: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
};

/** Customers whose line dropped at least `min` times in the last `days` days. */
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard.user;
  try {
    const query = new URL(req.url).searchParams;
    const days = within(query.get('days'), 7, 90);
    const min = within(query.get('min'), 5, 1000);
    const since = new Date(Date.now() - days * 86_400_000);
    // A router reports drops itself (on-down script); RADIUS records them as stops.
    const [reported, radius] = await Promise.all([
      prisma.customerSessionHistory.groupBy({ by: ['customerId'], where: { tenantId, disconnectedAt: { gte: since } }, _count: true, _max: { disconnectedAt: true } }),
      prisma.radiusSession.groupBy({ by: ['customerId'], where: { tenantId, stopTime: { gte: since } }, _count: true, _max: { stopTime: true } }),
    ]);
    const drops = new Map<string, { count: number; last: Date }>();
    for (const [customerId, count, last] of [
      ...reported.map((r) => [r.customerId, r._count, r._max.disconnectedAt!] as const),
      ...radius.map((r) => [r.customerId, r._count, r._max.stopTime!] as const),
    ]) {
      const had = drops.get(customerId);
      drops.set(customerId, { count: Math.max(had?.count ?? 0, count), last: had && had.last > last ? had.last : last });
    }
    const worst = [...drops].filter(([, d]) => d.count >= min).sort((a, b) => b[1].count - a[1].count).slice(0, 50);
    const customers = await prisma.customer.findMany({
      where: { tenantId, id: { in: worst.map(([id]) => id) } },
      select: { id: true, name: true, pppoeUser: true, phone: true, address: true },
    });
    const byId = new Map(customers.map((c) => [c.id, c]));
    return Response.json({
      // Nothing at all usually means the router does not report its sessions.
      reporting: reported.length + radius.length > 0,
      customers: worst.filter(([id]) => byId.has(id)).map(([id, d]) => ({ ...byId.get(id)!, drops: d.count, last: d.last })),
    });
  } catch (error) {
    return serverError(error, 'api/monitor/unstable');
  }
}
