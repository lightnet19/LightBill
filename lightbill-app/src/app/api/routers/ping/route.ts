import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { serverError } from '@/lib/http';

/**
 * Check the ISP's own routers now, from the NOC page. No ping log is written:
 * the outage alarm counts consecutive scheduled checks.
 */
export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;

  try {
    const routers = await prisma.router.findMany({ where: { tenantId: guard.user.tenantId } });
    const results = await Promise.all(routers.map(async (router) => {
      let online = false;
      try {
        online = await getRouterClient(router).ping();
      } catch {
        // counted as offline
      }
      await prisma.router.updateMany({ where: { id: router.id }, data: { isOnline: online, lastCheck: new Date() } });
      return { id: router.id, name: router.name, online };
    }));
    return Response.json({ success: true, online: results.filter((r) => r.online).length, total: results.length, routers: results });
  } catch (error) {
    return serverError(error, 'api/routers/ping', 'Gagal memeriksa router.');
  }
}
