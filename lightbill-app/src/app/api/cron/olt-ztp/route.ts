import { say, intlLocale } from '@/lib/i18n';
import { zoneOf, localeOf } from '@/lib/tenant-zone';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import type { OltClient } from '@/lib/olt/types';
import { isNumberTaken } from '@/lib/olt/cli';
import { getRouterClient } from '@/lib/mikrotik';
import { sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import { sendTelegramMessage } from '@/lib/telegram-engine';

import { verifyCronRequest } from '@/lib/cron-auth';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';
import { alertPhones } from '@/lib/phone';
import { generatePppoePassword } from '@/lib/pppoe-generator';

export const dynamic = 'force-dynamic';

/** ONU IDs per PON port on GPON OLTs (ZTE/Huawei) run from 1 to 128. */
const MAX_ONU_ID = 128;

async function runJob(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;

  const startTime = Date.now();
  const summary: Record<string, unknown>[] = [];
  let totalProcessed = 0;
  let totalSuccess = 0;

  try {
    // 1. Get all active OLT devices
    const olts = await prisma.oltDevice.findMany({
      where: { isActive: true },
      include: {
        tenant: true,
      },
    });

    for (const olt of olts) {
      // Inside the try: one OLT with unusable settings must not stop the others.
      let client: OltClient | null = null;
      
      try {
        client = getOltClient(olt);
        await client.connect();
        
        const unconfigured = await client.getUnconfiguredOnts();
        
        for (const ont of unconfigured) {
          totalProcessed++;
          
          // Check if this ONT SN is already registered in DB
          const existingOnt = await prisma.ontDevice.findFirst({
            where: { sn: ont.sn, olt: { tenantId: olt.tenantId } },
          });
          
          if (existingOnt) {
            summary.push({
              sn: ont.sn,
              status: 'SKIPPED',
              reason: 'ONT serial number already registered in database.',
            });
            continue;
          }

          // Fetch ZTP Profiles for this OLT
          const profiles = await prisma.oltZtpProfile.findMany({
            where: { oltId: olt.id, isEnabled: true },
            include: {
              router: true,
              package: true,
            },
          });

          // Match by PON port specifically, or fallback to 'ALL'
          const profile = profiles.find((p) => p.ponPort === ont.ponPort) || 
                          profiles.find((p) => p.ponPort === 'ALL');

          if (!profile) {
            summary.push({
              sn: ont.sn,
              status: 'SKIPPED',
              reason: `No active ZTP profile matching PON port ${ont.ponPort} or 'ALL'.`,
            });
            continue;
          }

          // Allocate ONU ID on this PON port (1-128 range, first available)
          const registeredOnPon = await prisma.ontDevice.findMany({
            where: { oltId: olt.id, ponPort: ont.ponPort },
            select: { onuId: true },
          });
          const usedOnuIds = new Set(registeredOnPon.map((o) => o.onuId).filter((id) => id !== null));
          let nextOnuId = 1;
          while (usedOnuIds.has(nextOnuId)) {
            nextOnuId++;
          }
          if (nextOnuId > MAX_ONU_ID) {
            summary.push({ sn: ont.sn, status: 'SKIPPED', reason: `PON ${ont.ponPort} is full (${MAX_ONU_ID} ONUs).` });
            continue;
          }

          // Generate PPPoE Credentials
          const pppoeUser = `ztp_${ont.sn.toLowerCase()}`;
          const pppoePass = generatePppoePassword();

          // We will attempt ZTP registration.
          // Since we want database and physical network components to be in sync,
          // we use try/catch to clean up if any steps fail.
          let createdCustomer: { id: string; name: string } | null = null;
          let createdOntDevice: { id: string } | null = null;
          let createdMikrotikSecret = false;
          let addedToOlt = false;

          try {
            // Step A: Create Customer record in 'pending_ztp' status
            createdCustomer = await prisma.customer.create({
              data: {
                tenantId: profile.tenantId,
                routerId: profile.routerId,
                packageId: profile.packageId,
                name: `ZTP-${ont.sn}`,
                pppoeUser,
                pppoePass,
                status: 'pending_ztp',
                billingMode: 'FIXED_DATE',
                billingDayFixed: 1,
                paymentType: 'pascabayar',
                notes: `ZTP Auto-provisioned on OLT ${olt.name} PON ${ont.ponPort}`,
              },
            });

            // Step B: Create OntDevice record in database
            createdOntDevice = await prisma.ontDevice.create({
              data: {
                oltId: olt.id,
                customerId: createdCustomer.id,
                sn: ont.sn,
                ponPort: ont.ponPort,
                onuId: nextOnuId,
                onuType: 'F609', // Default type
                vlan: profile.vlanId,
                lineProfile: profile.lineProfile,
                srvProfile: profile.srvProfile,
                status: 'online',
              },
            });

            // Step C: Provision PPPoE Secret on MikroTik Router
            const routerClient = getRouterClient(profile.router);
            // RADIUS routers check the database; they hold no accounts.
            const usesRadius = profile.router.authMode === 'radius';
            const routerSuccess = usesRadius || await routerClient.createPPPoESecret({
              name: pppoeUser,
              password: pppoePass,
              service: 'pppoe',
              profile: profile.package.profileName || 'default',
              comment: `ZTP for ${createdCustomer.name}`,
              disabled: false,
            });

            if (!routerSuccess) {
              throw new Error(`Failed to create PPPoE secret on router ${profile.router.name}`);
            }
            createdMikrotikSecret = !usesRadius;

            // Step D: Register and configure physical ONT on the OLT. The OLT
            // can hold ONUs that were registered outside this application, so
            // a number that is free here may be taken there: try the next one.
            for (;;) {
              try {
                await client.registerOnt({
                  sn: ont.sn,
                  ponPort: ont.ponPort,
                  onuId: nextOnuId,
                  onuType: 'F609',
                  vlan: profile.vlanId,
                  lineProfile: profile.lineProfile,
                  srvProfile: profile.srvProfile,
                  omciMode: profile.omciMode as 'router' | 'bridge',
                  pppoeUser,
                  pppoePass,
                  enableHotspot: profile.enableHotspot,
                  hotspotVlan: profile.hotspotVlanId || undefined,
                  hotspotSsid: profile.hotspotSsid || undefined,
                }, () => { addedToOlt = true; });
                break;
              } catch (err) {
                if (addedToOlt || !isNumberTaken(err)) throw err;
                do nextOnuId++; while (usedOnuIds.has(nextOnuId));
                if (nextOnuId > MAX_ONU_ID) throw err;
              }
            }
            await prisma.ontDevice.update({ where: { id: createdOntDevice.id }, data: { onuId: nextOnuId } });

            totalSuccess++;
            summary.push({
              sn: ont.sn,
              status: 'PROVISIONED',
              onuId: nextOnuId,
              pppoeUser,
              router: profile.router.name,
            });

            // Step E: Send Notifications to Admins
            const lang = localeOf(olt.tenant).language;
            const timestampStr = new Date().toLocaleString(intlLocale(lang), {
              timeZone: zoneOf(olt.tenant),
              dateStyle: 'medium',
              timeStyle: 'medium',
            });

            const alertText = say(lang,
              `🌐 *ZTP ENGINE: REGISTERED ONT* 🌐\n\nONT baru telah berhasil didaftarkan secara otomatis!\n\n• *Serial Number:* \`${ont.sn}\`\n• *OLT:* *${olt.name}*\n• *Port PON:* \`${ont.ponPort}\`\n• *ONU ID:* \`${nextOnuId}\`\n• *PPPoE User:* \`${pppoeUser}\`\n• *VLAN:* \`${profile.vlanId}\`\n• *Hotspot:* ${profile.enableHotspot ? `🟢 Aktif (${profile.hotspotSsid}, VLAN ${profile.hotspotVlanId})` : '🔴 Nonaktif'}\n• *Waktu:* ${timestampStr}\n\nPendaftaran di MikroTik router *${profile.router.name}* sukses. Silakan lakukan aktivasi pelanggan melalui dashboard.`,
              `🌐 *ZTP ENGINE: ONT REGISTERED* 🌐\n\nA new ONT was registered automatically!\n\n• *Serial number:* \`${ont.sn}\`\n• *OLT:* *${olt.name}*\n• *PON port:* \`${ont.ponPort}\`\n• *ONU ID:* \`${nextOnuId}\`\n• *PPPoE user:* \`${pppoeUser}\`\n• *VLAN:* \`${profile.vlanId}\`\n• *Hotspot:* ${profile.enableHotspot ? `🟢 On (${profile.hotspotSsid}, VLAN ${profile.hotspotVlanId})` : '🔴 Off'}\n• *Time:* ${timestampStr}\n\nRegistration on MikroTik router *${profile.router.name}* succeeded. Please activate the customer in the dashboard.`);

            // WhatsApp notifications
            const phones = alertPhones(olt.tenant);

            for (const phone of phones) {
              try {
                await sendWhatsAppMessage(olt.tenant.id, phone, alertText);
              } catch (waErr) {
                console.error(`[ZTP Cron] WA alert failed for ${phone}:`, errorMessage(waErr));
              }
            }

            // Telegram notifications
            const telegramChatId = process.env.TELEGRAM_NOC_CHAT_ID || process.env.TELEGRAM_CHAT_ID;
            if (telegramChatId && olt.tenant.telegramBotToken) {
              try {
                await sendTelegramMessage(olt.tenant.id, telegramChatId, alertText);
              } catch (tgErr) {
                console.error(`[ZTP Cron] Telegram alert failed:`, errorMessage(tgErr));
              }
            }

            // Log activity
            await prisma.activityLog.create({
              data: {
                tenantId: olt.tenantId,
                action: 'olt_ztp_success',
                detail: `ONT ${ont.sn} registered on OLT ${olt.name} (PON ${ont.ponPort}, ONU ${nextOnuId})`,
              },
            });

          } catch (provError) {
            console.error(`[ZTP Cron] Provisioning failed for ONT ${ont.sn}:`, provError);
            
            // Rollback/cleanup, newest step first. Only an ONU this run added is
            // removed: the number may belong to someone else's ONU otherwise.
            if (addedToOlt) {
              try {
                await client.deleteOnt(ont.ponPort, nextOnuId);
              } catch (cleanErr) {
                console.error(`[ZTP Cleanup] Failed to remove ONT ${ont.sn} from the OLT; remove it manually:`, errorMessage(cleanErr));
              }
            }
            if (createdMikrotikSecret) {
              try {
                const routerClient = getRouterClient(profile.router);
                await routerClient.deletePPPoESecret(pppoeUser);
              } catch (cleanErr) {
                console.error(`[ZTP Cleanup] Failed to delete PPPoE secret:`, errorMessage(cleanErr));
              }
            }
            if (createdOntDevice) {
              try {
                await prisma.ontDevice.delete({ where: { id: createdOntDevice.id } });
              } catch (cleanErr) {
                console.error(`[ZTP Cleanup] Failed to delete OntDevice:`, errorMessage(cleanErr));
              }
            }
            if (createdCustomer) {
              try {
                await prisma.customer.delete({ where: { id: createdCustomer.id } });
              } catch (cleanErr) {
                console.error(`[ZTP Cleanup] Failed to delete Customer:`, errorMessage(cleanErr));
              }
            }

            summary.push({
              sn: ont.sn,
              status: 'FAILED',
              reason: errorMessage(provError) || provError,
            });
          }
        }

      } catch (oltError) {
        console.error(`[ZTP Cron] Failed processing OLT ${olt.name}:`, errorMessage(oltError));
        summary.push({
          olt: olt.name,
          status: 'ERROR',
          reason: errorMessage(oltError),
        });
      } finally {
        await client?.disconnect().catch(() => {});
      }
    }

    const duration = Date.now() - startTime;
    const summaryMessage = `Processed ${totalProcessed} ONTs on active OLTs. Successfully provisioned: ${totalSuccess}.`;

    // Log the Cron Job run
    await prisma.cronLog.create({
      data: {
        jobName: 'olt-ztp',
        status: 'SUCCESS',
        message: summaryMessage,
        durationMs: duration,
      },
    });

    return NextResponse.json({
      success: true,
      durationMs: duration,
      processed: totalProcessed,
      successCount: totalSuccess,
      summary,
    });

  } catch (err) {
    console.error('[OLT ZTP Cron Error]', err);
    
    // Log failed Cron Job run
    try {
      await prisma.cronLog.create({
        data: {
          jobName: 'olt-ztp',
          status: 'FAILED',
          message: errorMessage(err) || 'Unknown main loop error',
          durationMs: Date.now() - startTime,
        },
      });
    } catch {}

    return serverError(err, 'api/cron/olt-ztp');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:olt-ztp', 3000000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
