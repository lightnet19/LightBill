import { say, intlLocale } from '@/lib/i18n';
import { zoneOf, localeOf } from '@/lib/tenant-zone';
import prisma from './prisma';
import { ticketCode } from './codes';
import { sendDirectNotification } from './notification-service';
import { withCronLock } from './cron-lock';

/**
 * Memeriksa seluruh tiket kategori GANGGUAN yang melanggar SLA 24 jam
 * dan mengirimkan notifikasi peringatan WhatsApp ke nomor Admin/Tenant.
 */
export async function checkAndNotifySlaBreaches() {
  // Started by every opening of the ticket board and by the network-ping cron:
  // two runs at once would each send the same alert.
  await withCronLock('sla-check', 5 * 60 * 1000, notifySlaBreaches);
}

async function notifySlaBreaches() {
  try {
    const now = new Date();
    const SLA_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 jam
    const cutoffTime = new Date(now.getTime() - SLA_LIMIT_MS);

    // Ambil tiket GANGGUAN yang belum selesai dan dibuat lebih dari 24 jam yang lalu
    const breachedTickets = await prisma.ticket.findMany({
      where: {
        category: 'GANGGUAN',
        status: {
          notIn: ['RESOLVED', 'CLOSED']
        },
        createdAt: {
          lt: cutoffTime
        }
      },
      include: {
        customer: true,
        tenant: true
      }
    });

    console.log(`[SLA Monitor] Menemukan ${breachedTickets.length} tiket melanggar SLA.`);

    for (const ticket of breachedTickets) {
      const logAction = 'sla_breached_whatsapp';
      const logDetail = `SLA warning sent for Ticket #${ticket.id}`;

      // Cek apakah notifikasi untuk tiket ini sudah pernah dikirim
      const alreadyNotified = await prisma.activityLog.findFirst({
        where: {
          tenantId: ticket.tenantId,
          action: logAction,
          detail: {
            contains: ticket.id
          }
        }
      });

      if (alreadyNotified) {
        // Sudah dikirim sebelumnya, lewati
        continue;
      }

      // Kirim WhatsApp ke nomor Tenant/Admin
      const adminPhone = ticket.tenant.phone;
      if (adminPhone) {
        console.log(`[SLA Monitor] Mengirim notifikasi SLA Breached tiket #${ticket.id} ke ${adminPhone}`);
        
        const lang = localeOf(ticket.tenant).language;
        const dateString = new Date(ticket.createdAt).toLocaleDateString(intlLocale(lang), {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: zoneOf(ticket.tenant)
        });

        const alertText = say(lang,
          `🚨 *PERINGATAN SLA HELPDEK GANGGUAN*\n\nTiket Gangguan *${ticketCode(ticket.id)}* belum diselesaikan dalam 24 jam!\n\n• *Pelanggan:* ${ticket.customer.name}\n• *PPPoE:* ${ticket.customer.pppoeUser || '-'}\n• *Subjek:* ${ticket.subject}\n• *Tgl Lapor:* ${dateString}\n• *Status:* 🔴 ${ticket.status}\n\nMohon segera assign teknisi atau tindak lanjuti kendala pelanggan.`,
          `🚨 *HELPDESK SLA WARNING*\n\nOutage ticket *${ticketCode(ticket.id)}* has not been resolved within 24 hours!\n\n• *Customer:* ${ticket.customer.name}\n• *PPPoE:* ${ticket.customer.pppoeUser || '-'}\n• *Subject:* ${ticket.subject}\n• *Reported:* ${dateString}\n• *Status:* 🔴 ${ticket.status}\n\nPlease assign a technician or follow up with the customer.`);

        const sent = await sendDirectNotification(
          ticket.tenantId,
          { phone: adminPhone },
          {
            subject: say(lang, `Peringatan SLA Tiket ${ticketCode(ticket.id)}`, `SLA warning: ticket ${ticketCode(ticket.id)}`),
            text: alertText
          }
        );

        if (sent.success) {
          // Log agar tidak dikirim ulang
          await prisma.activityLog.create({
            data: {
              tenantId: ticket.tenantId,
              action: logAction,
              detail: logDetail
            }
          });
        }
      } else {
        console.warn(`[SLA Monitor] Tenant ${ticket.tenant.name} tidak memiliki nomor telepon terdaftar.`);
      }
    }
  } catch (error) {
    console.error('[SLA Monitor Error]', error);
  }
}
