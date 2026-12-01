import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const { id: routerId } = await params;

    // Check if router exists
    const router = await prisma.router.findFirst({
      where: { id: routerId, tenantId: user.tenantId },
    });

    if (!router) {
      return NextResponse.json({ error: 'Router tidak ditemukan' }, { status: 404 });
    }

    const now = new Date();
    const cutoff24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const cutoff7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // 1. Calculate 24h SLA
    const total24h = await prisma.routerPingLog.count({
      where: {
        routerId,
        createdAt: { gte: cutoff24h },
      },
    });

    const offline24h = await prisma.routerPingLog.count({
      where: {
        routerId,
        createdAt: { gte: cutoff24h },
        status: 'offline',
      },
    });

    const sla24h = total24h > 0 ? ((total24h - offline24h) / total24h) * 100 : 100;

    // 2. Calculate 7d SLA
    const total7d = await prisma.routerPingLog.count({
      where: {
        routerId,
        createdAt: { gte: cutoff7d },
      },
    });

    const offline7d = await prisma.routerPingLog.count({
      where: {
        routerId,
        createdAt: { gte: cutoff7d },
        status: 'offline',
      },
    });

    const sla7d = total7d > 0 ? ((total7d - offline7d) / total7d) * 100 : 100;

    // 3. Fetch 24h chart logs (select only necessary fields to reduce payload)
    const logs24h = await prisma.routerPingLog.findMany({
      where: {
        routerId,
        createdAt: { gte: cutoff24h },
      },
      select: {
        id: true,
        status: true,
        latency: true,
        packetLoss: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    // 4. Calculate average latency and packet loss for last 24h
    let avgLatency = 0;
    let avgPacketLoss = 0;

    if (logs24h.length > 0) {
      const activeLogs = logs24h.filter((l: any) => l.status !== 'offline');
      const sumLatency = activeLogs.reduce((acc: number, curr: any) => acc + curr.latency, 0);
      avgLatency = activeLogs.length > 0 ? Math.round(sumLatency / activeLogs.length) : 0;
      
      const sumLoss = logs24h.reduce((acc: number, curr: any) => acc + curr.packetLoss, 0);
      avgPacketLoss = Math.round((sumLoss / logs24h.length) * 100) / 100;
    }

    return NextResponse.json({
      success: true,
      routerName: router.name,
      sla24h: Math.round(sla24h * 100) / 100,
      sla7d: Math.round(sla7d * 100) / 100,
      avgLatency24h: avgLatency,
      avgPacketLoss24h: avgPacketLoss,
      logs: logs24h,
    });
  } catch (error: any) {
    console.error('[Router Ping Stats API Error]', error);
    return serverError(error, 'api/routers/[id]/ping-stats');
  }
}
