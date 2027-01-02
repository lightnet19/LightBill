import { say, intlLocale } from '@/lib/i18n';
import { zoneOf, localeOf } from '@/lib/tenant-zone';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRouterClient } from '@/lib/mikrotik';
import { retryPendingAccounts } from '@/lib/router-account';
import { retryPendingVouchers } from '@/lib/voucher-push';
import { sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import { sendTelegramMessage } from '@/lib/telegram-engine';

import { checkAndNotifySlaBreaches } from '@/lib/sla-monitor';
import { verifyCronRequest } from '@/lib/cron-auth';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';
import { alertPhones } from '@/lib/phone';
import { escalateWaiting } from '@/lib/staff-alerts';

export const dynamic = 'force-dynamic';

const PING_LOG_DAYS = 30; // statistics look back 7 days

async function runJob(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;

  const startTime = Date.now();
  const summary: Record<string, unknown>[] = [];

  try {
    // 1. Get all routers
    const routers = await prisma.router.findMany({
      include: {
        tenant: true,
      },
    });

    for (const router of routers) {
      // One router's trouble must not stop the checks of the others.
      try {
      const pingStart = Date.now();
      let routerOnline = false;
      let latency = 0;
      
      try {
        const routerClient = getRouterClient(router);
        // Execute ping check
        routerOnline = await routerClient.ping();
        latency = routerOnline ? (Date.now() - pingStart) : 0;
      } catch (err) {
        console.error(`[Network Ping Cron] Failed to ping router ${router.name}:`, errorMessage(err));
        routerOnline = false;
      }

      // Determine status
      let status = 'offline';
      let packetLoss = 100.0;

      if (routerOnline) {
        packetLoss = 0.0;
        if (latency > 150) {
          status = 'degraded';
        } else {
          status = 'online';
        }
      }

      // 2. Save ping log
      await prisma.routerPingLog.create({
        data: {
          routerId: router.id,
          status,
          latency,
          packetLoss,
        },
      });

      // 3. Fetch recent logs to evaluate state machine transitions
      const recentLogs = await prisma.routerPingLog.findMany({
        where: { routerId: router.id },
        orderBy: { createdAt: 'desc' },
        take: 4,
      });

      const isThreeConsecutiveOffline = recentLogs.length >= 3 && recentLogs.slice(0, 3).every((l) => l.status === 'offline');
      
      // We only alert on the 3rd consecutive check failing, so we check if the 4th one (if exists) was NOT offline
      const isTransitionToOffline = isThreeConsecutiveOffline && 
        (recentLogs.length < 4 || recentLogs[3].status !== 'offline');

      // Recovery only ends an outage that was alerted: the three checks before
      // this one all failed. (router.isOnline is no guide: it is false for a
      // new router and after a single failed check, also one by the bandwidth cron.)
      const isRecovery = (status === 'online' || status === 'degraded') &&
        recentLogs.length >= 4 && recentLogs.slice(1, 4).every((l) => l.status === 'offline');

      const lang = localeOf(router.tenant).language;
      const timestampStr = new Date().toLocaleString(intlLocale(lang), {
        timeZone: zoneOf(router.tenant),
        dateStyle: 'medium',
        timeStyle: 'medium',
      });

      // Assemble recipient phones (Tenant primary + OLT Alert Admin Phones JSON)
      const tenant = router.tenant;
      const phones = alertPhones(tenant);

      const telegramChatId = process.env.TELEGRAM_NOC_CHAT_ID || process.env.TELEGRAM_CHAT_ID;

      if (isTransitionToOffline) {
        // Send Offline Alert
        const alertText = say(lang,
          `🚨 *PEMANTAUAN NOC: KONEKSI PUTUS* 🚨\n\nRouter *${router.name}* terdeteksi OFFLINE!\n\n• *Host:* \`${router.host}\`\n• *Status:* 🔴 DOWN (3x pemeriksaan gagal)\n• *Waktu:* ${timestampStr}\n• *Rata-rata Latensi:* -\n• *Packet Loss:* 100%\n\nMohon segera memeriksa pasokan listrik atau koneksi internet pada router tersebut.`,
          `🚨 *NOC MONITOR: CONNECTION LOST* 🚨\n\nRouter *${router.name}* is OFFLINE!\n\n• *Host:* \`${router.host}\`\n• *Status:* 🔴 DOWN (3 checks failed)\n• *Time:* ${timestampStr}\n• *Average latency:* -\n• *Packet loss:* 100%\n\nPlease check the router's power and internet connection.`);
        
        // WhatsApp alert
        for (const phone of phones) {
          try {
            await sendWhatsAppMessage(tenant.id, phone, alertText);
          } catch (waErr) {
            console.error(`[Network Ping Cron] WA Alert failed for ${phone}:`, errorMessage(waErr));
          }
        }

        // Telegram alert
        if (telegramChatId && tenant.telegramBotToken) {
          try {
            await sendTelegramMessage(tenant.id, telegramChatId, alertText);
          } catch (tgErr) {
            console.error(`[Network Ping Cron] Telegram Alert failed:`, errorMessage(tgErr));
          }
        }

        // Log action
        await prisma.activityLog.create({
          data: {
            tenantId: tenant.id,
            action: 'noc_router_down',
            detail: `Router ${router.name} is down. Alerts sent.`,
          },
        });
      } else if (isRecovery) {
        // Send Recovery Alert
        const recoveryText = say(lang,
          `🟢 *PEMANTAUAN NOC: RECOVERY* 🟢\n\nRouter *${router.name}* telah kembali ONLINE!\n\n• *Host:* \`${router.host}\`\n• *Status:* 🟢 UP (Normal)\n• *Waktu:* ${timestampStr}\n• *Rata-rata Latensi:* ${latency}ms\n• *Packet Loss:* 0%\n\nLayanan router telah pulih dan berjalan kembali.`,
          `🟢 *NOC MONITOR: RECOVERY* 🟢\n\nRouter *${router.name}* is back ONLINE!\n\n• *Host:* \`${router.host}\`\n• *Status:* 🟢 UP (normal)\n• *Time:* ${timestampStr}\n• *Average latency:* ${latency}ms\n• *Packet loss:* 0%\n\nThe router is working again.`);

        // WhatsApp recovery
        for (const phone of phones) {
          try {
            await sendWhatsAppMessage(tenant.id, phone, recoveryText);
          } catch (waErr) {
            console.error(`[Network Ping Cron] WA Recovery failed for ${phone}:`, errorMessage(waErr));
          }
        }

        // Telegram recovery
        if (telegramChatId && tenant.telegramBotToken) {
          try {
            await sendTelegramMessage(tenant.id, telegramChatId, recoveryText);
          } catch (tgErr) {
            console.error(`[Network Ping Cron] Telegram Recovery failed:`, errorMessage(tgErr));
          }
        }

        // Log action
        await prisma.activityLog.create({
          data: {
            tenantId: tenant.id,
            action: 'noc_router_recovery',
            detail: `Router ${router.name} recovered. Alerts sent.`,
          },
        });
      }

      // 4. Update Router status in DB
      await prisma.router.update({
        where: { id: router.id },
        data: {
          isOnline: status === 'online' || status === 'degraded',
          lastCheck: new Date(),
        },
      });

      summary.push({
        routerId: router.id,
        routerName: router.name,
        online: routerOnline,
        latency,
        status,
        notifiedOffline: isTransitionToOffline,
        notifiedRecovery: isRecovery,
      });

      // Isolations and reactivations it missed while it was unreachable.
      if (routerOnline) {
        await retryPendingAccounts(router.id);
        await retryPendingVouchers(router);
      }
      } catch (err) {
        console.error(`[Network Ping Cron] Router ${router.name}:`, err);
        summary.push({ routerId: router.id, routerName: router.name, error: errorMessage(err) });
      }
    }

    // Overdue tickets must raise an alert even when nobody opens the ticket board.
    await checkAndNotifySlaBreaches();
    await withCronLock('staff-escalation', 5 * 60 * 1000, () => escalateWaiting().then(() => {}));

    // This job runs every few minutes and is the only writer of ping logs, so
    // it also clears what nothing reads any more.
    const daysAgo = (days: number) => new Date(startTime - days * 24 * 60 * 60 * 1000);
    await prisma.routerPingLog.deleteMany({ where: { createdAt: { lt: daysAgo(PING_LOG_DAYS) } } });
    await prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lt: daysAgo(1) } } });
    await prisma.clientLoginOtp.deleteMany({ where: { expiresAt: { lt: daysAgo(1) } } });

    const duration = Date.now() - startTime;
    return NextResponse.json({
      success: true,
      durationMs: duration,
      summary,
    });
  } catch (err) {
    console.error('[Network Ping Cron Error]', err);
    return serverError(err, 'api/cron/network-ping');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:network-ping', 240000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
