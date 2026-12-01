import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { sendOltAlert, AlertLevel } from '@/lib/olt/alert';
import { verifyCronRequest } from '@/lib/cron-auth';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';

export const dynamic = 'force-dynamic';


async function runJob(request: NextRequest) {
  try {
    const authError = verifyCronRequest(request);
    if (authError) return authError;

    const tenants = await prisma.tenant.findMany({});
    const now = new Date();

    for (const tenant of tenants) {
      // 1. Auto purge old history based on tenant's retention days setting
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
        console.error(`Failed to purge old history for tenant ${tenant.id}`, e);
      }

      // 2. Poll ONTs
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
      } catch (e) {
        // Fallback if parsing fails
      }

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
              } catch (e: any) {
                // If it fails to fetch status for a single ONT, mark as offline/loss
                statusInfo = {
                  status: 'offline',
                  rxPower: null,
                  txPower: null,
                  uptime: null
                } as any;
              }

              // Determine current level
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

              // Update ONT Device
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

              // Create History Record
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

              // Send Alert if Enabled and Level Changed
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

            } catch (ontErr) {
              console.error(`Failed to process ONT ${ont.id}`, ontErr);
            }
          }

          await client.disconnect();
        } catch (oltErr) {
          console.error(`Failed to poll OLT ${olt.id}`, oltErr);
        }
      }
    }

    return NextResponse.json({ success: true, timestamp: now });
  } catch (error: any) {
    console.error('ONT Health Cron Error:', error);
    return serverError(error, 'api/cron/ont-health');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:ont-health', 540000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
