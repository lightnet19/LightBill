import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { zonedParts } from '@/lib/time';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: routerId } = await params;
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  // Same month as the bandwidth cron books usage to (APP_TIMEZONE, default WIB).
  const { month, year } = zonedParts(new Date());

  try {
    const usages = await prisma.monthlyUsage.findMany({
      where: {
        tenantId: user.tenantId,
        month,
        year,
        customer: {
          routerId: routerId,
        },
      },
      include: {
        customer: {
          select: {
            name: true,
            pppoeUser: true,
            package: {
              select: {
                name: true,
              }
            }
          }
        }
      },
    });

    const formatted = usages.map((u) => {
      const bytesIn = Number(u.totalBytesIn);
      const bytesOut = Number(u.totalBytesOut);
      const totalGiB = parseFloat(((bytesIn + bytesOut) / (1024 * 1024 * 1024)).toFixed(2));
      const downloadGiB = parseFloat((bytesIn / (1024 * 1024 * 1024)).toFixed(2));
      const uploadGiB = parseFloat((bytesOut / (1024 * 1024 * 1024)).toFixed(2));
      return {
        id: u.id,
        customerId: u.customerId,
        customerName: u.customer?.name || 'Unknown',
        pppoeUser: u.customer?.pppoeUser || '-',
        packageName: u.customer?.package?.name || 'No Package',
        downloadGiB,
        uploadGiB,
        totalGiB,
      };
    });

    formatted.sort((a, b) => b.totalGiB - a.totalGiB);

    return Response.json({
      success: true,
      topConsumers: formatted.slice(0, 10),
    });
  } catch (error) {
    console.error('[Top Consumers API Error]', error);
    return serverError(error, 'api/routers/[id]/top-consumers', 'Gagal mengambil data top konsumen.');
  }
}
