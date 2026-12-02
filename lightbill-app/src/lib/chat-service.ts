import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import { getRouterClient } from './mikrotik';
import { errorMessage } from '@/lib/errors';

/** Sends a live-chat reply to a WhatsApp customer through whichever gateway the ISP uses. */
export async function forwardToWhatsApp(phone: string, text: string): Promise<boolean> {
  try {
    return await sendWhatsAppMessage(phone, text);
  } catch (err) {
    console.error('Error sending WhatsApp message in live chat forward:', err);
    return false;
  }
}

// One open conversation per customer: concurrent first messages wait for each other.
const conversationLocks = new Map<string, Promise<unknown>>();

export async function getOrCreateConversation(tenantId: string, customerId: string, channel: string = 'web') {
  const key = `${tenantId}:${customerId}`;
  const prev = conversationLocks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(() => findOrCreateConversation(tenantId, customerId, channel));
  conversationLocks.set(key, run);
  try {
    return await run;
  } finally {
    if (conversationLocks.get(key) === run) conversationLocks.delete(key);
  }
}

async function findOrCreateConversation(tenantId: string, customerId: string, channel: string) {
  const existing = await prisma.chatConversation.findFirst({
    where: {
      tenantId,
      customerId,
      status: 'open',
    },
    include: {
      customer: true,
      staff: true,
    }
  });

  if (existing) {
    // If channel changed, update it
    if (existing.channel !== channel) {
      return await prisma.chatConversation.update({
        where: { id: existing.id },
        data: { channel },
        include: { customer: true, staff: true }
      });
    }
    return existing;
  }

  return await prisma.chatConversation.create({
    data: {
      tenantId,
      customerId,
      channel,
      status: 'open',
    },
    include: {
      customer: true,
      staff: true,
    }
  });
}

export async function sendMessage(
  conversationId: string,
  senderType: 'customer' | 'staff' | 'bot' | 'system',
  senderId: string | null,
  content: string,
  contentType: string = 'text',
  metadata?: string
) {
  const conversation = await prisma.chatConversation.findUnique({
    where: { id: conversationId },
    include: { customer: true }
  });

  if (!conversation) throw new Error("Conversation not found");

  let senderName: string = senderType;
  if (senderType === 'staff' && senderId) {
    const staff = await prisma.staff.findUnique({ where: { id: senderId } });
    senderName = staff?.name || 'Staff';
  } else if (senderType === 'customer') {
    senderName = conversation.customer.name;
  }

  const message = await prisma.chatMessage.create({
    data: {
      conversationId,
      senderType,
      senderId,
      senderName,
      content,
      contentType,
      metadata,
    }
  });

  const updateData: Prisma.ChatConversationUpdateInput = {
    lastMessageAt: new Date(),
  };

  if (senderType === 'customer') {
    updateData.unreadByStaff = { increment: 1 };
  } else if (senderType === 'staff' || senderType === 'bot') {
    updateData.unreadByCustomer = { increment: 1 };
  }

  await prisma.chatConversation.update({
    where: { id: conversationId },
    data: updateData
  });

  // Forward staff replies to WhatsApp if the channel is whatsapp
  if (senderType === 'staff' && conversation.channel === 'whatsapp' && conversation.customer.phone) {
    forwardToWhatsApp(conversation.customer.phone, content).catch(err => {
      console.error("Failed to forward live chat reply to WhatsApp:", err);
    });
  }

  return message;
}

export async function markAsRead(conversationId: string, readerType: 'staff' | 'customer') {
  const updateData: Prisma.ChatConversationUpdateInput = {};
  if (readerType === 'staff') {
    updateData.unreadByStaff = 0;
  } else {
    updateData.unreadByCustomer = 0;
  }

  await prisma.chatConversation.update({
    where: { id: conversationId },
    data: updateData
  });

  await prisma.chatMessage.updateMany({
    where: {
      conversationId,
      senderType: readerType === 'staff' ? 'customer' : { in: ['staff', 'bot'] },
      isRead: false
    },
    data: { isRead: true }
  });
}

export async function getUnreadCountForStaff(tenantId: string): Promise<number> {
  const result = await prisma.chatConversation.aggregate({
    where: {
      tenantId,
      status: 'open',
    },
    _sum: {
      unreadByStaff: true
    }
  });
  return result._sum.unreadByStaff || 0;
}

export async function closeConversation(conversationId: string, staffId: string) {
  return await prisma.chatConversation.update({
    where: { id: conversationId },
    data: {
      status: 'resolved',
      assignedTo: staffId,
    }
  });
}

export async function handleWebBotReply(
  tenantId: string,
  customerId: string,
  conversationId: string,
  incomingText: string
) {
  const msgText = incomingText.trim().toLowerCase();
  
  const matchedCust = await prisma.customer.findUnique({
    where: { id: customerId },
    include: { package: true }
  });

  if (!matchedCust) return;

  const custName = matchedCust.name;
  const pppoeUser = matchedCust.pppoeUser ?? '-';
  let reply = '';

  if (msgText === '1' || msgText.includes('!status') || msgText.includes('status') || msgText.includes('koneksi')) {
    const st = matchedCust.status === 'active' ? '🟢 AKTIF' : matchedCust.status === 'isolir' ? '🔴 ISOLIR' : '⚪ NONAKTIF';
    reply = `📡 *STATUS LAYANAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\n• PPPoE Username: *${pppoeUser}*\n• Paket Layanan: *${matchedCust.package?.name ?? '-'}*\n• Kecepatan Paket: *${matchedCust.package?.speed ?? '-'} Mbps*\n• Status Internet: *${st}*\n• Redaman ONU: *${matchedCust.attenuation ?? '-'} dBm*\n\n${matchedCust.status === 'isolir' ? '⚠️ Layanan terisolir karena keterlambatan pembayaran. Silakan pilih menu *3* atau ketik *3* untuk info pembayaran.' : 'Koneksi Anda terpantau normal. Terima kasih atas kepercayaan Anda!'}`;

  } else if (msgText === '2' || msgText.includes('!tagihan') || msgText.includes('tagihan') || msgText.includes('invoice')) {
    const inv = await prisma.invoice.findFirst({
      where: { customerId: matchedCust.id },
      orderBy: { period: 'desc' }
    });
    if (inv) {
      const lunas = inv.status === 'lunas';
      reply = `📢 *INFO TAGIHAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\n• ID Pelanggan: *${matchedCust.id}*\n• Periode Tagihan: *${inv.period}*\n• Total Tagihan: *Rp ${(inv.totalAmount ?? inv.amount).toLocaleString('id-ID')}*\n• Status Pembayaran: *${lunas ? '✅ LUNAS' : '❌ BELUM BAYAR'}*\n• Tanggal Jatuh Tempo: *${inv.dueDate.toLocaleDateString('id-ID')}*\n\n${lunas ? 'Terima kasih banyak! Pembayaran Anda sudah kami terima dan layanan aktif.' : 'Silakan melakukan pembayaran dengan memilih menu *3* atau ketik *3* untuk link pembayaran instan.'}`;
    } else {
      reply = `Halo Kak *${custName}*, saat ini belum ada tagihan terdaftar di sistem untuk akun Anda.`;
    }

  } else if (msgText === '3' || msgText.includes('!bayar') || msgText.includes('bayar') || msgText.includes('pembayaran')) {
    const inv = await prisma.invoice.findFirst({
      where: { customerId: matchedCust.id, status: { in: ['terbit', 'jatuh_tempo'] } },
      orderBy: { period: 'desc' }
    });

    if (!inv) {
      reply = `Halo Kak *${custName}*,\n\nSemua tagihan Anda telah *Lunas*! Tidak ada pembayaran tertunda saat ini.\nTerima kasih telah berlangganan.`;
    } else {
      // The gateway's own link, else the invoice page (which offers every payment method).
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
      const payUrl = inv.paymentUrl || `${appUrl}/invoice/${inv.id}`;
      
      reply = `💳 *METODE PEMBAYARAN INSTAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\nBerikut tagihan aktif Anda:\n• Periode: *${inv.period}*\n• Total: *Rp ${(inv.totalAmount ?? inv.amount).toLocaleString('id-ID')}*\n\n🔗 *Link Pembayaran Instan:* ${payUrl}\n\n*PANDUAN PEMBAYARAN:*\n1. Klik link di atas.\n2. Pilih metode pembayaran: *QRIS* atau *Virtual Account*.\n3. Lakukan transfer sesuai instruksi.\n4. Setelah sukses transfer, sistem akan mengaktifkan koneksi Anda secara otomatis dalam 1 menit!\n\n_Catatan: Anda juga dapat melakukan transfer manual bank non-VA, silakan kirim foto/screenshot bukti transfer ke WhatsApp admin agar diverifikasi._`;
    }

  } else if (msgText === '4' || msgText.includes('!gangguan') || msgText.includes('gangguan') || msgText.includes('lapor')) {
    const ticket = await prisma.ticket.create({
      data: {
        tenantId: matchedCust.tenantId,
        customerId: matchedCust.id,
        subject: `Laporan Gangguan via Web Chat: "${incomingText.slice(0, 50)}"`,
        status: 'open',
        priority: 'normal',
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    });
    reply = `🛠️ *LAPORAN GANGGUAN DITERIMA*\n\nHalo Kak *${custName}*,\n\nLaporan Anda telah berhasil kami daftarkan:\n• *Nomor Tiket:* #${ticket.id}\n• *Status:* 🟡 OPEN (Menunggu Antrean)\n\nTeknisi kami akan segera memeriksa jaringan di area Anda dan menghubungi Anda kembali.`;
    try {
      await prisma.activityLog.create({ data: { tenantId: matchedCust.tenantId, action: 'ticket_create', detail: `Tiket #${ticket.id} via Web Chat` } });
    } catch { /* ignore */ }

  } else if (msgText === '5' || msgText.includes('!chat') || msgText === 'chat') {
    await prisma.chatConversation.update({
      where: { id: conversationId },
      data: { subject: 'livechat' }
    });
    reply = `💬 *ESKALASI KE LIVE CHAT CS/TEKNISI*\n\nHalo Kak *${custName}*,\n\nAnda telah terhubung ke *Live Chat Portal Pelanggan*.\n\nSilakan ketik pesan Anda langsung di bawah. Tim customer service atau teknisi kami akan segera membaca dan membalas di sini.\n\n_Ketik *!menu* kapan saja untuk mengakhiri live chat dan kembali ke menu bot otomatis._`;

  } else if (msgText === '6' || msgText.includes('!restart') || msgText === 'restart') {
    reply = `🔄 *RESTART KONEKSI PPPOE*\n\nHalo Kak *${custName}*,\n\nSedang memproses restart koneksi PPPoE Anda...`;
    await sendMessage(conversationId, 'bot', null, reply);
    
    let restartSuccess = false;
    if (matchedCust.pppoeUser) {
      try {
        const custWithRouter = await prisma.customer.findUnique({
          where: { id: matchedCust.id },
          include: { router: true }
        });
        
        if (custWithRouter && custWithRouter.router && custWithRouter.pppoeUser) {
          const client = getRouterClient(custWithRouter.router);
          await client.removePPPoEActiveConnection(custWithRouter.pppoeUser);
          restartSuccess = true;
        }
      } catch (err) {
        console.error('[WEB BOT RESTART ERROR]', err);
      }
    }

    if (restartSuccess) {
      reply = `✅ *RESTART KONEKSI SUKSES*\n\nHalo Kak *${custName}*,\n\nSesi koneksi PPPoE *${pppoeUser}* berhasil di-restart di router MikroTik.\n\nONU/Modem Anda akan otomatis dial-in ulang dalam 10-30 detik. Silakan coba berselancar kembali.`;
    } else {
      reply = `❌ *RESTART KONEKSI GAGAL*\n\nHalo Kak *${custName}*,\n\nMohon maaf, kami gagal melakukan restart otomatis koneksi PPPoE Anda dari sistem.\n\nSilakan cabut adaptor modem/ONU selama 10 detik lalu pasang kembali untuk restart manual, atau ketik *5* untuk chat dengan CS/Teknisi kami.`;
    }

  } else if (msgText === '7' || msgText.includes('!voucher') || msgText === 'voucher') {
    try {
      const pkgs = await prisma.package.findMany({
        where: { tenantId: matchedCust.tenantId, type: 'hotspot', isActive: true },
        orderBy: { price: 'asc' }
      });
      
      if (pkgs.length === 0) {
        reply = `🎟️ *VOUCHER HOTSPOT*\n\nMohon maaf, saat ini belum ada paket voucher hotspot aktif yang terdaftar di sistem.`;
      } else {
        reply = `🎟️ *BELI VOUCHER HOTSPOT LIGHT.BILL*\n\nSilakan hubungi WhatsApp Admin / gunakan menu pembelian hotspot di halaman login untuk membeli voucher hotspot otomatis secara instan.`;
      }
    } catch (err) {
      reply = `Gagal memuat paket hotspot: ${errorMessage(err)}`;
    }

  } else {
    reply = `🤖 *ASISTEN OTOMATIS LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\nAda yang bisa kami bantu? Silakan balas dengan memilih nomor menu di bawah ini:\n\n*1.* Cek Status Koneksi Internet\n*2.* Info Tagihan Terakhir\n*3.* Panduan Cara Pembayaran\n*4.* Lapor Gangguan Internet\n*5.* Hubungi CS / Live Chat Staf\n*6.* Restart Koneksi PPPoE (Modem/ONU)\n*7.* Info Pembelian Voucher Hotspot\n\nKetik nomor menu pilihan Anda (contoh: *1* atau *5*). Terima kasih!`;
  }

  await sendMessage(conversationId, 'bot', null, reply);
}
