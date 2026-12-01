import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

const trafficCache = new Map<string, { rx: number; tx: number; timestamp: number }>();

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const router = await prisma.router.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  const { searchParams } = new URL(req.url);
  let interfaceName = searchParams.get('interface');

  if (!interfaceName) {
    // Default fallback to ether1
    interfaceName = 'ether1';
  }

  const cacheKey = `${id}:${interfaceName}`;
  const now = Date.now();
  const cached = trafficCache.get(cacheKey);

  // Cache response locally for 8 seconds to prevent hammering the router
  if (cached && now - cached.timestamp < 8000) {
    return Response.json({
      success: true,
      interface: interfaceName,
      rx: cached.rx,
      tx: cached.tx,
      cached: true,
    }, {
      headers: {
        'Cache-Control': 'public, max-age=8, s-maxage=8, stale-while-revalidate=4',
      }
    });
  }

  try {
    const client = getRouterClient(router);
    const traffic = await client.getInterfaceTraffic(interfaceName);

    trafficCache.set(cacheKey, { rx: traffic.rx, tx: traffic.tx, timestamp: now });

    return Response.json({
      success: true,
      interface: interfaceName,
      rx: traffic.rx,
      tx: traffic.tx,
    }, {
      headers: {
        'Cache-Control': 'public, max-age=8, s-maxage=8, stale-while-revalidate=4',
      }
    });
  } catch (error) {
    console.error(`[Router Traffic API Error] Failed to get interface traffic for router ID: ${id}, interface: ${interfaceName}`);
    console.error(`  Error Message: ${errorMessage(error)}`);
    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal mengambil data monitoring trafik.',
    }, { status: 502 });
  }
}

