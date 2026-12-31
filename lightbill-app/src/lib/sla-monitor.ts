import { zoneOf } from '@/lib/tenant-zone';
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
        
        const dateString = new Date(ticket.createdAt).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: zoneOf(ticket.tenant)
        });

        const alertText = `🚨 *PERINGATAN SLA HELPDEK GANGGUAN*\n\nTiket Gangguan *${ticketCode(ticket.id)}* belum diselesaikan dalam 24 jam!\n\n• *Pelanggan:* ${ticket.customer.name}\n• *PPPoE:* ${ticket.customer.pppoeUser || '-'}\n• *Subjek:* ${ticket.subject}\n• *Tgl Lapor:* ${dateString}\n• *Status:* 🔴 ${ticket.status}\n\nMohon segera assign teknisi atau tindak lanjuti kendala pelanggan.`;

        const sent = await sendDirectNotification(
          ticket.tenantId,
          { phone: adminPhone },
          {
            subject: `Peringatan SLA Tiket ${ticketCode(ticket.id)}`,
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
