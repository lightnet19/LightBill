import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { sendOltAlert, AlertLevel } from '@/lib/olt/alert';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId }
  });

  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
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
    const statusLower = ont.status?.toLowerCase();
    const rx = ont.rxPower;

    let level: 'online' | 'warning' | 'critical' | 'offline' = 'online';

    if (statusLower === 'offline' || statusLower === 'los') {
      level = 'offline';
      offline++;
    } else if (rx !== null) {
      if (rx <= crit) {
        level = 'critical';
        critical++;
      } else if (rx <= warn) {
        level = 'warning';
        warning++;
      } else {
        level = 'online';
        online++;
      }
    } else {
      level = 'offline';
      offline++;
    }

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
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  const now = new Date();

  // 1. Purge old history
  const retentionDays = tenant.oltHistoryRetentionDays || 30;
  const retentionDate = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  try {
    await prisma.ontStatusHistory.deleteMany({
      where: {
        tenantId: tenant.id,
        recordedAt: {
          lt: retentionDate
        }
      }
    });
  } catch (e) {
    console.error('Failed to purge history:', e);
  }

  // 2. Poll all active OLT devices for this tenant
  const olts = await prisma.oltDevice.findMany({
    where: { tenantId: tenant.id, isActive: true },
    include: {
      ontDevices: {
        include: { customer: true }
      }
    }
  });

  let adminPhones: string[] = [];
  let techPhones: string[] = [];
  try {
    adminPhones = tenant.oltAlertAdminPhones ? JSON.parse(tenant.oltAlertAdminPhones) : [];
    techPhones = tenant.oltAlertTechPhones ? JSON.parse(tenant.oltAlertTechPhones) : [];
  } catch {}

  let polledCount = 0;
  let errorCount = 0;

  for (const olt of olts) {
    if (!olt.ontDevices.length) continue;

    try {
      const client = getOltClient(olt);
      await client.connect();

      for (const ont of olt.ontDevices) {
        try {
          let statusInfo;
          try {
            statusInfo = await client.getOntStatus(ont.ponPort, ont.onuId || 0);
          } catch {
            statusInfo = {
              status: 'offline',
              rxPower: null,
              txPower: null,
              uptime: null
            };
          }

          let currentLevel: AlertLevel = 'normal';
          if (statusInfo.status === 'offline' || statusInfo.status === 'los') {
            currentLevel = 'offline';
          } else if (statusInfo.rxPower !== null) {
            if (statusInfo.rxPower <= tenant.oltAlertThresholdCrit) {
              currentLevel = 'critical';
            } else if (statusInfo.rxPower <= tenant.oltAlertThresholdWarn) {
              currentLevel = 'warning';
            }
          }

          const previousLevel = (ont.lastAlertLevel as AlertLevel) || 'normal';

          await prisma.ontDevice.update({
            where: { id: ont.id },
            data: {
              status: statusInfo.status,
              rxPower: statusInfo.rxPower,
              txPower: statusInfo.txPower,
              lastPolled: now,
              lastAlertLevel: currentLevel,
              lastAlertAt: currentLevel !== previousLevel ? now : ont.lastAlertAt
            }
          });

          await prisma.ontStatusHistory.create({
            data: {
              tenantId: tenant.id,
              ontId: ont.id,
              oltId: olt.id,
              status: statusInfo.status,
              rxPower: statusInfo.rxPower,
              txPower: statusInfo.txPower,
              recordedAt: now
            }
          });

          if (tenant.oltAlertEnabled && currentLevel !== previousLevel) {
            await sendOltAlert(
              tenant.id,
              olt.name,
              ont.sn || '',
              ont.ponPort,
              ont.customer?.name || null,
              previousLevel,
              currentLevel,
              statusInfo.rxPower,
              statusInfo.txPower,
              adminPhones,
              techPhones
            );
          }

          polledCount++;
        } catch (ontErr) {
          console.error(`Failed to process ONT ${ont.id}:`, ontErr);
          errorCount++;
        }
      }

      await client.disconnect();
    } catch (oltErr) {
      console.error(`Failed to poll OLT ${olt.id}:`, oltErr);
      errorCount++;
    }
  }

  return NextResponse.json({ success: true, polledCount, errorCount });
}
