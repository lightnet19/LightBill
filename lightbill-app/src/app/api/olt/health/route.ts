import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { pollTenantOnts } from '@/lib/olt/poll';
import { classifyOnt } from '@/lib/olt/classify';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId }
  });

  if (!tenant) {
    return NextResponse.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });
  }

  const onts = await prisma.ontDevice.findMany({
    where: {
      olt: {
        tenantId: user.tenantId,
        isActive: true
      }
    },
    include: {
      customer: true,
      olt: true
    }
  });

  const warn = tenant.oltAlertThresholdWarn;
  const crit = tenant.oltAlertThresholdCrit;

  const total = onts.length;
  let online = 0;
  let warning = 0;
  let critical = 0;
  let offline = 0;

  const problematicOnts: Record<string, unknown>[] = [];

  for (const ont of onts) {
    const level = classifyOnt(ont.status, ont.rxPower, warn, crit);
    if (level === 'offline') offline++;
    else if (level === 'critical') critical++;
    else if (level === 'warning') warning++;
    else online++;

    if (level !== 'online') {
      problematicOnts.push({
        id: ont.id,
        oltId: ont.oltId,
        oltName: ont.olt.name,
        customerName: ont.customer?.name || 'Tanpa Pelanggan',
        pppoeUser: ont.customer?.pppoeUser || null,
        sn: ont.sn,
        ponPort: ont.ponPort,
        onuId: ont.onuId,
        status: ont.status,
        rxPower: ont.rxPower,
        txPower: ont.txPower,
        lastPolled: ont.lastPolled,
        level,
        lastAlertLevel: ont.lastAlertLevel,
        lastAlertAt: ont.lastAlertAt
      });
    }
  }

  return NextResponse.json({
    summary: {
      total,
      online,
      warning,
      critical,
      offline
    },
    problematicOnts
  });
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId }
  });

  if (!tenant) {
    return NextResponse.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });
  }

  const { polledCount, errorCount } = await pollTenantOnts(tenant);
  return NextResponse.json({ success: true, polledCount, errorCount });
}
