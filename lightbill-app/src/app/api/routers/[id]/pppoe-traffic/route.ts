import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

interface TrafficSample {
  bytesIn: number;  // upload
  bytesOut: number; // download
  timestamp: number;
}

// In-memory cache to compute delta bytes over time for real-time bps
const sessionTrafficCache = new Map<string, TrafficSample>();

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

  try {
    const client = getRouterClient(router);
    const rawActive = await client.getPPPoEActiveConnections();
    const now = Date.now();

    const activeConnections = rawActive.map(conn => {
      const username = conn.name ? conn.name.toLowerCase() : '';
      const cacheKey = `${id}:${username}`;
      const cached = sessionTrafficCache.get(cacheKey);

      const currentBytesIn = conn.bytesIn !== undefined ? Number(conn.bytesIn) : 0;   // upload
      const currentBytesOut = conn.bytesOut !== undefined ? Number(conn.bytesOut) : 0; // download

      let rxBps = 0; // download speed
      let txBps = 0; // upload speed

      if (cached && username) {
        const dt = (now - cached.timestamp) / 1000; // time diff in seconds
        if (dt > 0.5) { // Ensure at least 500ms has passed
          const deltaIn = currentBytesIn - cached.bytesIn;
          const deltaOut = currentBytesOut - cached.bytesOut;

          // Only calculate bps if delta is positive (handles resets or reconnects)
          txBps = deltaIn >= 0 ? Math.round((deltaIn * 8) / dt) : 0;
          rxBps = deltaOut >= 0 ? Math.round((deltaOut * 8) / dt) : 0;
        } else {
          // If polled too quickly, return 0 or keep last known if we wanted to
          rxBps = 0;
          txBps = 0;
        }
      }

      // Update cache
      if (username) {
        sessionTrafficCache.set(cacheKey, {
          bytesIn: currentBytesIn,
          bytesOut: currentBytesOut,
          timestamp: now,
        });
      }

      return {
        id: conn.id,
        name: conn.name,
        service: conn.service,
        callerId: conn['caller-id'] || '',
        'caller-id': conn['caller-id'] || '',
        address: conn.address,
        uptime: conn.uptime,
        bytesIn: currentBytesIn,
        bytesOut: currentBytesOut,
        rxBps, // Download speed
        txBps, // Upload speed
      };
    });

    return Response.json({
      success: true,
      activeConnections,
    }, {
      headers: {
        'Cache-Control': 'public, max-age=8, s-maxage=8, stale-while-revalidate=4',
      }
    });
  } catch (error) {
    console.error(`[PPPoE Traffic API Error] Failed to get active connections traffic for router ID: ${id}`);
    console.error(`  Error Message: ${errorMessage(error)}`);
    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal mengambil data monitoring trafik PPPoE.',
    }, { status: 502 });
  }
}
