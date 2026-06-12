import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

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
    return NextResponse.json({ error: 'ONT not found' }, { status: 404 });
  }

  // Fetch history records
  const history = await prisma.ontStatusHistory.findMany({
    where: {
      ontId,
      tenantId: user.tenantId
    },
    orderBy: {
      recordedAt: 'asc'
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
    history: history.map((h: any) => ({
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
