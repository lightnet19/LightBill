import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId, ontId } = await params;

  // Verify ownership of the ONT
  const ont = await prisma.ontDevice.findFirst({
    where: {
      id: ontId,
      oltId,
      olt: { tenantId: user.tenantId }
    }
  });

  if (!ont) {
    return NextResponse.json({ error: 'ONT tidak ditemukan.' }, { status: 404 });
  }

  // Fetch history records
  const history = await prisma.ontStatusHistory.findMany({
    where: {
      ontId,
      tenantId: user.tenantId
    },
    orderBy: {
      recordedAt: 'desc'
    },
    take: 100 // Last 100 records
  });

  // Fetch thresholds
  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      oltAlertThresholdWarn: true,
      oltAlertThresholdCrit: true
    }
  });

  return NextResponse.json({
    history: history.reverse().map((h) => ({
      rxPower: h.rxPower,
      txPower: h.txPower,
      status: h.status,
      recordedAt: h.recordedAt
    })),
    thresholds: {
      warn: tenant?.oltAlertThresholdWarn ?? -26.0,
      crit: tenant?.oltAlertThresholdCrit ?? -28.0
    }
  });
}
