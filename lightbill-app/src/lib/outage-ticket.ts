import prisma from './prisma';
import { ticketCode } from './codes';
import { say, type Language } from './i18n';
import { alertNewTicket } from './staff-alerts';

/**
 * A customer's outage report from a chat bot. While an earlier report is still
 * being handled the text joins that ticket: people repeat "masih gangguan", and
 * a ticket per message would bury the technicians in copies.
 */
export async function reportOutage(customer: { id: string; tenantId: string }, text: string, via: 'WA Bot' | 'Web Chat') {
  const existing = await prisma.ticket.findFirst({
    where: { tenantId: customer.tenantId, customerId: customer.id, category: 'GANGGUAN', status: { in: ['OPEN', 'IN_PROGRESS', 'PENDING'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) {
    await prisma.ticketMessage.create({ data: { ticketId: existing.id, sender: 'customer', message: text } });
    await prisma.ticket.update({ where: { id: existing.id }, data: { updatedAt: new Date() } });
    return { id: existing.id, isNew: false };
  }
  const ticket = await prisma.ticket.create({
    data: {
      tenantId: customer.tenantId,
      customerId: customer.id,
      subject: `Laporan Gangguan via ${via}: "${text.slice(0, 50)}"`,
      category: 'GANGGUAN',
      messages: { create: { sender: 'customer', message: text } },
    },
  });
  await prisma.activityLog.create({ data: { tenantId: customer.tenantId, action: 'ticket_create', detail: `Tiket #${ticket.id} via ${via}` } }).catch(() => {});
  void alertNewTicket(ticket.id);
  return { id: ticket.id, isNew: true };
}

/** The bot's answer to such a report. */
export const outageReply = (name: string, t: { id: string; isNew: boolean }, lang: Language) => t.isNew
  ? say(lang,
    `🛠️ *LAPORAN GANGGUAN DITERIMA*\n\nHalo Kak *${name}*,\n\nLaporan Anda telah berhasil kami daftarkan:\n• *Nomor Tiket:* ${ticketCode(t.id)}\n• *Status:* 🟡 OPEN (Menunggu Antrean)\n\nTeknisi kami akan segera memeriksa jaringan di area Anda dan menghubungi Anda kembali.`,
    `🛠️ *OUTAGE REPORT RECEIVED*\n\nHello *${name}*,\n\nYour report has been registered:\n• *Ticket number:* ${ticketCode(t.id)}\n• *Status:* 🟡 OPEN (waiting in line)\n\nOur technicians will check the network in your area and get back to you.`)
  : say(lang,
    `🛠️ *LAPORAN SEDANG DITANGANI*\n\nHalo Kak *${name}*,\n\nLaporan gangguan Anda sebelumnya masih kami tangani, dan pesan ini sudah ditambahkan ke tiket itu:\n• *Nomor Tiket:* ${ticketCode(t.id)}\n\nKetik *5* bila ingin berbicara dengan CS/Teknisi.`,
    `🛠️ *ALREADY BEING HANDLED*\n\nHello *${name}*,\n\nWe are still working on your earlier report, and this message has been added to that ticket:\n• *Ticket number:* ${ticketCode(t.id)}\n\nType *5* to talk to our staff or a technician.`);

/** What the status answer may promise: the database knows the service, not the connection. */
export const statusNote = (status: string, lang: Language) =>
  status === 'isolir' ? say(lang, '⚠️ Layanan terisolir karena keterlambatan pembayaran. Silakan ketik *3* untuk info pembayaran.', '⚠️ Your service is suspended because a payment is late. Type *3* for payment details.')
  : status === 'active' ? say(lang, 'Layanan Anda aktif. Bila internet tetap bermasalah, ketik *4* untuk lapor gangguan.', 'Your service is active. If the internet still has problems, type *4* to report it.')
  : say(lang, 'Layanan Anda sedang tidak aktif. Ketik *5* untuk menghubungi CS.', 'Your service is not active. Type *5* to contact our staff.');
