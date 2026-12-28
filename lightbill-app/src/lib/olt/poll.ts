/**
 * Read every ONT of an ISP, store the result and alert on a changed level.
 * Used by the health cron and by the "refresh" button of the OLT dashboard.
 */
import type { Tenant } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getOltClient } from './OltClientFactory';
import { sendOltAlert, type AlertLevel } from './alert';

const DAY_MS = 24 * 60 * 60 * 1000;

function phoneList(raw: string | null): string[] {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && !!p) : [];
  } catch {
    return [];
  }
}

function levelOf(status: string, rxPower: number | null, previous: AlertLevel, tenant: Tenant): AlertLevel {
  if (status === 'offline' || status === 'los') return 'offline';
  // Online without a reading says nothing about the optical power: a weak
  // signal has not recovered because one measurement is missing.
  if (rxPower === null) return previous === 'offline' ? 'normal' : previous;
  if (rxPower <= tenant.oltAlertThresholdCrit) return 'critical';
  if (rxPower <= tenant.oltAlertThresholdWarn) return 'warning';
  return 'normal';
}

export async function pollTenantOnts(tenant: Tenant): Promise<{ polledCount: number; errorCount: number }> {
  const now = new Date();
  let polledCount = 0;
  let errorCount = 0;

  const retentionDays = tenant.oltHistoryRetentionDays > 0 ? tenant.oltHistoryRetentionDays : 30;
  try {
    await prisma.ontStatusHistory.deleteMany({
      where: { tenantId: tenant.id, recordedAt: { lt: new Date(now.getTime() - retentionDays * DAY_MS) } },
    });
  } catch (err) {
    console.error(`[ONT Poll] Riwayat lama ${tenant.id} gagal dihapus:`, err);
  }

  const adminPhones = phoneList(tenant.oltAlertAdminPhones);
  const techPhones = phoneList(tenant.oltAlertTechPhones);
  const olts = await prisma.oltDevice.findMany({
    where: { tenantId: tenant.id, isActive: true },
    include: { ontDevices: { include: { customer: { select: { name: true } } } } },
  });

  for (const olt of olts) {
    if (olt.ontDevices.length === 0) continue;
    try {
      const client = getOltClient(olt);
      try {
        await client.connect();
        for (const ont of olt.ontDevices) {
          try {
            // A failed read (timeout, unexpected answer) is not an outage: keep
            // the last known state and try again next time.
            const { status, rxPower, txPower } = await client.getOntStatus(ont.ponPort, ont.onuId || 0);
            const previous = (ont.lastAlertLevel as AlertLevel) || 'normal';
            const level = levelOf(status, rxPower, previous, tenant);
            const changed = level !== previous;

            await prisma.ontDevice.update({
              where: { id: ont.id },
              data: { status, rxPower, txPower, lastPolled: now, lastAlertLevel: level, lastAlertAt: changed ? now : ont.lastAlertAt },
            });
            await prisma.ontStatusHistory.create({
              data: { tenantId: tenant.id, ontId: ont.id, oltId: olt.id, status, rxPower, txPower, recordedAt: now },
            });
            if (tenant.oltAlertEnabled && changed) {
              await sendOltAlert(tenant.id, olt.name, ont.sn || '', ont.ponPort, ont.customer?.name || null, previous, level, rxPower, txPower, adminPhones, techPhones);
            }
            polledCount++;
          } catch (err) {
            console.error(`[ONT Poll] ONT ${ont.id} gagal dibaca:`, err);
            errorCount++;
          }
        }
      } finally {
        await client.disconnect().catch(() => {});
      }
    } catch (err) {
      console.error(`[ONT Poll] OLT ${olt.id} gagal dibaca:`, err);
      errorCount++;
    }
  }
  return { polledCount, errorCount };
}
