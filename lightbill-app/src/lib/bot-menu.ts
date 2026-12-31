/**
 * The number menu that answers customers when no AI agent does. One place for
 * WhatsApp, the portal's live chat and the dashboard simulator, so that the
 * three cannot answer differently. Words work in Indonesian and English,
 * whatever language the ISP answers in.
 */
import type { Customer, Package } from '@prisma/client';
import prisma from '@/lib/prisma';
import { billReply, payReply } from '@/lib/bot-billing';
import { outageReply, reportOutage, statusNote } from '@/lib/outage-ticket';
import { restartSession } from '@/lib/router-account';
import { createHotspotOrder } from '@/lib/payment/hotspot-order';
import { getServerBaseUrl } from '@/lib/server-url';
import { speedLabel } from '@/lib/rate-limit-format';
import { buyerPhone } from '@/lib/phone-format';
import { tenantLocale } from '@/lib/tenant-zone';
import { ispName } from '@/lib/isp-name';
import { formatMoney } from '@/lib/money';
import { say, type Language } from '@/lib/i18n';
import { errorMessage } from '@/lib/errors';

export type BotChannel = 'whatsapp' | 'web' | 'simulator';

export interface MenuInput {
  customer: Customer & { package: Package | null };
  text: string;
  channel: BotChannel;
  /** WhatsApp number of the sender; a voucher bought in the chat is sent there. */
  senderNumber?: string;
  /** Hand the conversation to staff. */
  toStaff?: () => Promise<unknown>;
  /** A line sent before an action that takes a while. */
  progress?: (line: string) => Promise<unknown>;
  log?: (line: string) => void;
}

export const notRegisteredReply = (isp: string, number: string, lang: Language) => say(lang,
  `🤖 *ASISTEN ${isp}*\n\nHalo Kak, nomor WhatsApp Anda (+${number}) belum terdaftar di sistem kami.\n\nSilakan hubungi Admin untuk melakukan registrasi layanan internet. Terima kasih!`,
  `🤖 *${isp} ASSISTANT*\n\nHello, your WhatsApp number (+${number}) is not registered with us.\n\nPlease contact our staff to sign up for internet service. Thank you!`);

const MENU = /^!?menu$/;
const BUY = /^!?(beli|buy) +/;
const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

/** Which menu entry a message asks for; 0 is the menu itself. */
export function menuChoice(message: string): number | 'buy' {
  const text = message.trim().toLowerCase();
  if (/^[1-7]$/.test(text)) return Number(text);
  if (MENU.test(text)) return 0;
  if (text === 'beli voucher' || text === 'buy voucher') return 7;
  if (BUY.test(text)) return 'buy';
  const bill = has(text, 'tagihan', 'invoice') || /\bbills?\b/.test(text);
  const pay = has(text, 'bayar', 'pembayaran') || /\b(pay|payment)\b/.test(text);
  // "cek status tagihan" asks about the bill, not the connection.
  if (has(text, '!status', 'koneksi', 'connection') || (has(text, 'status') && !bill && !pay)) return 1;
  if (bill) return 2;
  if (pay) return 3;
  if (has(text, 'gangguan', 'lapor', 'outage', 'report')) return 4;
  if (has(text, '!chat') || text === 'chat') return 5;
  if (has(text, '!restart') || text === 'restart') return 6;
  if (has(text, '!voucher') || text === 'voucher') return 7;
  return 0;
}

export async function menuReply(input: MenuInput): Promise<string> {
  const { customer, channel, text: incoming, log = () => {} } = input;
  const tenantId = customer.tenantId;
  const { language: lang, currency } = await tenantLocale(tenantId);
  const isp = (await ispName(tenantId)).toUpperCase();
  const name = customer.name;
  const hello = say(lang, `Halo Kak *${name}*`, `Hello *${name}*`);
  const hotspotPackages = () => prisma.package.findMany({ where: { tenantId, type: 'hotspot', isActive: true }, orderBy: { price: 'asc' } });
  const days = (n: number) => say(lang, `${n} Hari`, `${n} ${n === 1 ? 'day' : 'days'}`);
  const sorry = (err: unknown) => {
    // The cause is for staff: a customer must not read a database or router error.
    log(`[BOT] ${errorMessage(err)}`);
    return say(lang, '❌ Mohon maaf, ada gangguan di sistem kami. Coba lagi nanti atau ketik *5* untuk menghubungi admin.', '❌ Sorry, something went wrong on our side. Please try again later or type *5* to contact our staff.');
  };

  switch (menuChoice(incoming)) {
    case 1: {
      const status = customer.status === 'active' ? say(lang, '🟢 AKTIF', '🟢 ACTIVE')
        : customer.status === 'isolir' ? say(lang, '🔴 ISOLIR', '🔴 SUSPENDED')
        : say(lang, '⚪ NONAKTIF', '⚪ INACTIVE');
      const user = customer.pppoeUser ?? '-';
      const pkg = customer.package?.name ?? '-';
      const speed = speedLabel(customer.package?.speed);
      const signal = customer.attenuation ?? '-';
      return say(lang,
        `📡 *STATUS LAYANAN ${isp}*\n\n${hello},\n\n• PPPoE Username: *${user}*\n• Paket Layanan: *${pkg}*\n• Kecepatan Paket: *${speed}*\n• Status Internet: *${status}*\n• Redaman ONU: *${signal} dBm*\n\n${statusNote(customer.status, lang)}`,
        `📡 *${isp} SERVICE STATUS*\n\n${hello},\n\n• PPPoE username: *${user}*\n• Package: *${pkg}*\n• Package speed: *${speed}*\n• Internet status: *${status}*\n• ONU signal: *${signal} dBm*\n\n${statusNote(customer.status, lang)}`);
    }

    case 2:
      return billReply(customer);

    case 3:
      return payReply(customer, channel === 'web' ? 'web' : 'whatsapp');

    case 4:
      return outageReply(name, await reportOutage(customer, incoming, channel === 'web' ? 'Web Chat' : 'WA Bot'), lang);

    case 5:
      await input.toStaff?.();
      return say(lang,
        `💬 *ESKALASI KE LIVE CHAT CS/TEKNISI*\n\n${hello},\n\nAnda telah terhubung ke *Live Chat Portal Pelanggan*.\n\nSilakan ketik pesan Anda langsung di bawah. Tim customer service, kasir, atau teknisi kami akan segera membaca dan membalas di sini.\n\n_Ketik *!menu* kapan saja untuk mengakhiri live chat dan kembali ke menu bot otomatis._`,
        `💬 *LIVE CHAT WITH OUR STAFF*\n\n${hello},\n\nYou are now in our *live chat*.\n\nType your message below. Our customer service, cashier or technician will read it and reply here.\n\n_Type *!menu* at any time to leave the live chat and return to the menu._`);

    case 6: {
      if (channel === 'simulator') return say(lang, '🔄 Simulator: koneksi pelanggan tidak di-restart sungguhan.', '🔄 Simulator: the customer\'s connection is not really restarted.');
      await input.progress?.(say(lang,
        `🔄 *RESTART KONEKSI PPPOE*\n\n${hello},\n\nSedang memproses restart koneksi PPPoE Anda...`,
        `🔄 *RESTARTING YOUR CONNECTION*\n\n${hello},\n\nWe are restarting your PPPoE connection...`));
      return (await restartSession(customer.id))
        ? say(lang,
          `✅ *RESTART KONEKSI SUKSES*\n\n${hello},\n\nSesi koneksi PPPoE *${customer.pppoeUser ?? '-'}* berhasil di-restart di router MikroTik.\n\nONU/Modem Anda akan otomatis dial-in ulang dalam 10-30 detik. Silakan coba berselancar kembali.`,
          `✅ *CONNECTION RESTARTED*\n\n${hello},\n\nThe PPPoE session *${customer.pppoeUser ?? '-'}* was restarted on the router.\n\nYour modem reconnects by itself within 10-30 seconds. Please try again.`)
        : say(lang,
          `❌ *RESTART KONEKSI GAGAL*\n\n${hello},\n\nMohon maaf, kami gagal melakukan restart otomatis koneksi PPPoE Anda dari sistem.\n\nSilakan cabut adaptor modem/ONU Anda selama 10 detik lalu pasang kembali, atau ketik *5* untuk chat dengan CS/Teknisi kami.`,
          `❌ *RESTART FAILED*\n\n${hello},\n\nSorry, we could not restart your connection.\n\nPlease unplug your modem for 10 seconds and plug it in again, or type *5* to chat with our staff.`);
    }

    case 7:
      try {
        const pkgs = await hotspotPackages();
        if (pkgs.length === 0) return say(lang,
          '🎟️ *VOUCHER HOTSPOT*\n\nMohon maaf, saat ini belum ada paket voucher hotspot aktif yang terdaftar di sistem.',
          '🎟️ *HOTSPOT VOUCHERS*\n\nSorry, there are no hotspot voucher packages on sale right now.');
        // Orders are taken in WhatsApp only, where the code can be sent.
        if (channel === 'web') return say(lang,
          `🎟️ *BELI VOUCHER HOTSPOT ${isp}*\n\nSilakan hubungi WhatsApp Admin / gunakan menu pembelian hotspot di halaman login untuk membeli voucher hotspot otomatis secara instan.`,
          `🎟️ *BUY A HOTSPOT VOUCHER FROM ${isp}*\n\nMessage us on WhatsApp, or use the voucher menu on the hotspot login page.`);
        const list = pkgs.map((p, i) => `*[${i + 1}]* ${p.name} — *${formatMoney(p.price, currency, lang)}* (${days(p.validDays)})\n`).join('');
        return say(lang,
          `🎟️ *BELI VOUCHER HOTSPOT ${isp}*\n\nSilakan pilih paket voucher hotspot di bawah ini:\n\n${list}\nKetik *!beli [nomor]* untuk membeli voucher via QRIS/VA otomatis secara instan.\n\n*Contoh:* \`!beli 2\``,
          `🎟️ *HOTSPOT VOUCHERS FROM ${isp}*\n\nChoose a package:\n\n${list}\nType *!buy [number]* to order one and pay online.\n\n*Example:* \`!buy 2\``);
      } catch (err) {
        return sorry(err);
      }

    case 'buy': {
      if (channel === 'web') break;
      try {
        const pkgs = await hotspotPackages();
        const pkg = pkgs[Number(incoming.trim().split(/ +/)[1]) - 1];
        if (!pkg) return say(lang,
          '❌ Nomor paket tidak valid. Ketik *!voucher* untuk melihat daftar paket hotspot yang tersedia.',
          '❌ There is no package with that number. Type *!voucher* to see the list.');
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        const router = await prisma.router.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
        if (!tenant || !router) return say(lang, '❌ Konfigurasi ISP belum lengkap. Hubungi admin.', '❌ Our setup is not complete yet. Please contact our staff.');
        const phone = buyerPhone((input.senderNumber ?? customer.phone ?? '').replace(/\D/g, ''), tenant.country);
        const order = await createHotspotOrder({ tenant, pkg, routerId: router.id, phone });
        if (!order.ok) {
          log(`[BOT] Pembelian voucher gagal: ${order.error}`);
          return say(lang, '❌ Mohon maaf, pembelian voucher online sedang tidak tersedia. Ketik *5* untuk menghubungi admin.', '❌ Sorry, online voucher sales are not available right now. Type *5* to contact our staff.');
        }
        const url = order.paymentUrl.startsWith('/') ? `${getServerBaseUrl(null, tenant)}${order.paymentUrl}` : order.paymentUrl;
        const price = formatMoney(pkg.price, currency, lang);
        return say(lang,
          `🛒 *PEMBELIAN VOUCHER HOTSPOT*\n\n• *Paket:* ${pkg.name}\n• *Harga:* ${price}\n• *Durasi:* ${days(pkg.validDays)}\n\nSilakan klik link pembayaran aman di bawah ini untuk membayar via QRIS/VA:\n\n🔗 *Link Bayar:* ${url}\n\n_Setelah pembayaran Anda diverifikasi sukses oleh sistem, kode voucher hotspot Anda akan langsung dikirim otomatis ke nomor WhatsApp ini!_`,
          `🛒 *HOTSPOT VOUCHER ORDER*\n\n• *Package:* ${pkg.name}\n• *Price:* ${price}\n• *Valid for:* ${days(pkg.validDays)}\n\nPay securely with this link:\n\n🔗 ${url}\n\n_Once the payment is confirmed, your voucher code is sent to this WhatsApp number._`);
      } catch (err) {
        return sorry(err);
      }
    }
  }

  return say(lang,
    `🤖 *ASISTEN ${isp}*\n\n${hello},\n\nSilakan pilih menu dengan mengetik angka atau perintah di bawah:\n\n*[1]* Cek Status Koneksi Internet & PPPoE\n*[2]* Cek Info Tagihan Terakhir\n*[3]* Pembayaran Instan (QRIS/VA) & Panduan Bayar\n*[4]* Lapor Gangguan Layanan (Buka Tiket)\n*[5]* Mulai Live Chat dengan CS/Teknisi\n*[6]* Restart Koneksi PPPoE Saya (*!restart*)\n*[7]* Beli Voucher Hotspot (*!voucher*)\n\nKetik angka *[1-7]* atau perintah langsung (misal: *!restart*, *!bayar*, *!chat*).\n\n_Bot aktif 24 jam._`,
    `🤖 *${isp} ASSISTANT*\n\n${hello},\n\nChoose by typing a number or a command:\n\n*[1]* Check my connection status\n*[2]* My latest bill\n*[3]* Pay online and payment help\n*[4]* Report a problem (opens a ticket)\n*[5]* Live chat with our staff\n*[6]* Restart my connection (*!restart*)\n*[7]* Buy a hotspot voucher (*!voucher*)\n\nType a number *[1-7]* or a command (for example *!restart*, *!pay*, *!chat*).\n\n_The bot answers around the clock._`);
}
