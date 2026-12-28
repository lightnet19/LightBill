import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { toMikrotikRate } from '@/lib/rate-limit-format';
import { serverError } from '@/lib/http';

/** Drops the user's live connections; false where the router refused or could not be reached. */
async function disconnect(client: ReturnType<typeof getRouterClient>, username: string) {
  const attempt = async (run: () => Promise<boolean>) => {
    try {
      return await run();
    } catch (e) {
      console.warn('[RADIUS Admin] Disconnect failed:', e);
      return false;
    }
  };
  return {
    pppoe: await attempt(() => client.removePPPoEActiveConnection(username)),
    hotspot: await attempt(() => client.removeHotspotActiveConnection(username)),
  };
}

const routerRefused = (what: string) =>
  Response.json({ error: `${what}: router menolak atau tidak dapat dihubungi. Coba lagi setelah router online.` }, { status: 502 });

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const sessions = await prisma.radiusSession.findMany({
    where: {
      tenantId: user.tenantId,
      status: 'active',
    },
    include: {
      customer: {
        select: {
          id: true,
          name: true,
          pppoeUser: true,
          package: {
            select: {
              id: true,
              name: true,
              speed: true,
              fupLimit: true,
              fupRateLimit: true,
            },
          },
        },
      },
      router: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: {
      startTime: 'desc',
    },
  });

  const serializedSessions = sessions.map((s) => ({
    ...s,
    bytesIn: s.bytesIn.toString(),
    bytesOut: s.bytesOut.toString(),
  }));

  return Response.json({ success: true, sessions: serializedSessions });
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const { action, sessionId } = body;

    if (!sessionId || !action) {
      return Response.json({ error: 'Missing sessionId or action' }, { status: 400 });
    }

    const session = await prisma.radiusSession.findFirst({
      where: {
        sessionId: sessionId,
        tenantId: user.tenantId,
      },
      include: {
        customer: {
          include: {
            package: true,
          },
        },
        router: true,
      },
    });

    if (!session) {
      return Response.json({ error: 'Session not found' }, { status: 404 });
    }

    const routerClient = getRouterClient(session.router);
    const username = session.customer.pppoeUser || '';
    // Without a username the router calls would target an empty name.
    if (!username) {
      return Response.json({ error: 'Pelanggan sesi ini tidak memiliki username PPPoE.' }, { status: 400 });
    }

    if (action === 'kick') {
      console.log(`🔌 [RADIUS Admin] Kicking session ${sessionId} for user ${username}`);
      
      // A hotspot login lives in one list of the router, PPPoE in the other;
      // only the customer's own list decides whether the kick worked.
      const tried = await disconnect(routerClient, username);
      if (!(session.customer.package?.type === 'hotspot' ? tried.hotspot : tried.pppoe)) {
        return routerRefused('Sesi belum diputus');
      }

      // Mark session as closed in database
      await prisma.radiusSession.update({
        where: { sessionId: sessionId },
        data: {
          status: 'closed',
          stopTime: new Date(),
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'radius_kick',
          detail: `Memutus paksa sesi RADIUS untuk pelanggan ${session.customer.name}`,
        },
      });

      return Response.json({ success: true, message: 'Session disconnected successfully' });
    }

    if (action === 'enforce-fup') {
      const fupRateLimit = session.customer.package?.fupRateLimit;
      if (!fupRateLimit) {
        return Response.json({ error: 'No FUP rate limit configured for this customer\'s package' }, { status: 400 });
      }

      console.log(`🚨 [RADIUS Admin] Manually enforcing FUP speed (${fupRateLimit}) for ${username}`);

      // Update on MikroTik
      let applied = false;
      try {
        applied = await routerClient.changeSimpleQueueSpeed(username, toMikrotikRate(fupRateLimit) ?? fupRateLimit);
      } catch (e) {
        console.error(`MikroTik change queue speed failed:`, e);
      }

      // Fallback: disconnect so the next login gets the new speed.
      if (!applied) {
        const tried = await disconnect(routerClient, username);
        if (!(session.customer.package?.type === 'hotspot' ? tried.hotspot : tried.pppoe)) {
          return routerRefused('FUP belum diterapkan');
        }
      }

      await prisma.radiusSession.update({
        where: { sessionId: sessionId },
        data: { isFupEnforced: true },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'radius_fup_enforce',
          detail: `Memaksa limitasi FUP pada pelanggan ${session.customer.name}`,
        },
      });

      return Response.json({ success: true, message: applied ? 'FUP speed limit enforced dynamically' : 'Session terminated to force FUP re-auth' });
    }

    if (action === 'reset-fup') {
      const normalSpeed = session.customer.package?.speed;
      if (!normalSpeed) {
        return Response.json({ error: 'No speed limit configured for this customer\'s package' }, { status: 400 });
      }

      console.log(`✅ [RADIUS Admin] Manually resetting FUP speed to normal (${normalSpeed}) for ${username}`);

      // Update on MikroTik
      let restored = false;
      try {
        restored = await routerClient.changeSimpleQueueSpeed(username, toMikrotikRate(normalSpeed) ?? normalSpeed);
      } catch (e) {
        console.error(`MikroTik restore queue speed failed:`, e);
      }

      // Fallback: disconnect so the next login gets the new speed.
      if (!restored) {
        const tried = await disconnect(routerClient, username);
        if (!(session.customer.package?.type === 'hotspot' ? tried.hotspot : tried.pppoe)) {
          return routerRefused('Kecepatan belum dikembalikan');
        }
      }

      await prisma.radiusSession.update({
        where: { sessionId: sessionId },
        data: { isFupEnforced: false },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'radius_fup_reset',
          detail: `Mereset limitasi FUP ke normal untuk pelanggan ${session.customer.name}`,
        },
      });

      return Response.json({ success: true, message: restored ? 'FUP speed limit reset to normal dynamically' : 'Session terminated to force normal speed re-auth' });
    }

    return Response.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    console.error('RADIUS Sessions API error:', err);
    return serverError(err, 'api/radius/sessions', 'Internal Server Error');
  }
}
