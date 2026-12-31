import { tenantZone } from '@/lib/tenant-zone';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRouterClient } from '@/lib/mikrotik';

import { verifyCronRequest } from '@/lib/cron-auth';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';
import { zonedParts } from '@/lib/time';

export const dynamic = 'force-dynamic';

async function runJob(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;

  const startTime = Date.now();
  const summary: Record<string, unknown>[] = [];

  try {
    // 1. Get all routers
    const routers = await prisma.router.findMany();

    for (const router of routers) {
      let routerOnline = false;
      let activeSessionsCount = 0;
      let updatedClientsCount = 0;
      
      try {
        const routerClient = getRouterClient(router);
        
        // Check router connectivity (ping)
        routerOnline = await routerClient.ping();
        
        // Update router online status in DB
        await prisma.router.update({
          where: { id: router.id },
          data: {
            isOnline: routerOnline,
            lastCheck: new Date(),
          },
        });

        // RADIUS routers report usage themselves (api/radius/acct).
        if (routerOnline && router.authMode !== 'radius') {
          // Fetch active connections
          const activeConnections = await routerClient.getPPPoEActiveConnections();
          activeSessionsCount = activeConnections.length;

          // Fetch all customers for this router who have pppoeUser
          const customers = await prisma.customer.findMany({
            where: {
              routerId: router.id,
              pppoeUser: { not: null },
            },
          });

          // Create a lookup for active connections by name/pppoeUser
          const activeMap = new Map<string, (typeof activeConnections)[number]>();
          for (const conn of activeConnections) {
            if (conn.name) {
              activeMap.set(conn.name.toLowerCase(), conn);
            }
          }

          // Usage is booked to the month of the ISP's time zone.
          const now = new Date();
          const { month: currentMonth, year: currentYear } = zonedParts(now, await tenantZone(router.tenantId));

          for (const customer of customers) {
            const username = customer.pppoeUser!.toLowerCase();
            const activeConn = activeMap.get(username);

            if (activeConn) {
              // Current bytes from router
              const currentBytesIn = activeConn.bytesIn || BigInt(0);   // upload
              const currentBytesOut = activeConn.bytesOut || BigInt(0); // download
              const activeSessionId = activeConn.id || '';

              // Get last session snapshot for this customer
              const snapshot = await prisma.customerSessionSnapshot.findUnique({
                where: { customerId: customer.id },
              });

              let deltaIn: bigint = BigInt(0);
              let deltaOut: bigint = BigInt(0);

              if (snapshot && snapshot.sessionId === activeSessionId) {
                // Same session, calculate delta
                deltaIn = BigInt(currentBytesIn) - BigInt(snapshot.bytesIn);
                deltaOut = BigInt(currentBytesOut) - BigInt(snapshot.bytesOut);

                // Handle overflow or reset in the same session
                if (deltaIn < BigInt(0)) deltaIn = BigInt(currentBytesIn);
                if (deltaOut < BigInt(0)) deltaOut = BigInt(currentBytesOut);
              } else {
                // Different session or first snapshot
                deltaIn = BigInt(currentBytesIn);
                deltaOut = BigInt(currentBytesOut);
              }

              // Only accumulate if there is positive delta
              if (deltaIn > BigInt(0) || deltaOut > BigInt(0)) {
                // Update MonthlyUsage
                // totalBytesIn represents Download -> deltaOut (bytesOut)
                // totalBytesOut represents Upload -> deltaIn (bytesIn)
                await prisma.monthlyUsage.upsert({
                  where: {
                    customerId_month_year: {
                      customerId: customer.id,
                      month: currentMonth,
                      year: currentYear,
                    },
                  },
                  create: {
                    customerId: customer.id,
                    tenantId: customer.tenantId,
                    month: currentMonth,
                    year: currentYear,
                    totalBytesIn: deltaOut,
                    totalBytesOut: deltaIn,
                  },
                  update: {
                    totalBytesIn: { increment: deltaOut },
                    totalBytesOut: { increment: deltaIn },
                  },
                });

                updatedClientsCount++;
              }

              // Upsert customer session snapshot
              await prisma.customerSessionSnapshot.upsert({
                where: { customerId: customer.id },
                create: {
                  customerId: customer.id,
                  tenantId: customer.tenantId,
                  sessionId: activeSessionId,
                  bytesIn: currentBytesIn,
                  bytesOut: currentBytesOut,
                  polledAt: now,
                },
                update: {
                  sessionId: activeSessionId,
                  bytesIn: currentBytesIn,
                  bytesOut: currentBytesOut,
                  polledAt: now,
                },
              });
            }
          }
        }
      } catch (err) {
        console.error(`Error processing router ${router.name}:`, err);
      }

      summary.push({
        routerId: router.id,
        routerName: router.name,
        online: routerOnline,
        activeSessions: activeSessionsCount,
        updatedClients: updatedClientsCount,
      });
    }

    const duration = Date.now() - startTime;
    return NextResponse.json({
      success: true,
      durationMs: duration,
      summary,
    });
  } catch (err) {
    console.error('[Cron Bandwidth Error]', err);
    return serverError(err, 'api/cron/bandwidth');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:bandwidth', 240000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
