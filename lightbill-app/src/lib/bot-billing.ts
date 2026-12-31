/**
 * Which bill a customer is told about, and how. Shared by the WhatsApp blast,
 * the WhatsApp menu bot, the live-chat bot and the bot simulator, so that they
 * cannot disagree on the invoice, the amount or the date.
 *
 * The bill is always the OLDEST unpaid one: customers must pay in order (see
 * computeInvoicePriority). Drafts and cancelled invoices are never shown.
 */
import { formatMoney } from '@/lib/money';
import { tenantLocale } from '@/lib/tenant-zone';
import { prisma } from '@/lib/prisma';
import { ispName } from '@/lib/isp-name';
import { notVoucherOrderWhere } from '@/lib/hotspot-customer';
import { formatPeriod, say, type Language } from '@/lib/i18n';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { getServerBaseUrl } from '@/lib/server-url';
import { formatLongDate } from '@/lib/time';

/** Prisma args selecting a customer's unpaid bills (no voucher orders), oldest first. */
export const unpaidInvoicesArgs = () => ({
  where: { status: { in: [...PAYABLE_STATUSES] }, ...notVoucherOrderWhere },
  orderBy: { period: 'asc' as const },
});

type BotCustomer = { id: string; name: string; tenantId: string };

const unpaidOf = (customerId: string) => {
  const args = unpaidInvoicesArgs();
  return prisma.invoice.findMany({ where: { customerId, ...args.where }, orderBy: args.orderBy });
};

/** The invoice a payment without further details belongs to. */
export async function oldestUnpaidInvoice(customerId: string) {
  return (await unpaidOf(customerId))[0] ?? null;
}

/** One line on the total when more than one month is open. */
function arrearsLine(unpaid: { totalAmount: number | null; amount: number }[], currency: string, lang: Language): string {
  if (unpaid.length < 2) return '';
  const total = formatMoney(unpaid.reduce((sum, i) => sum + invoiceTotal(i), 0), currency, lang);
  return say(lang,
    `• Total Tunggakan: *${total}* (${unpaid.length} tagihan, dibayar mulai dari yang terlama)\n`,
    `• Total outstanding: *${total}* (${unpaid.length} bills, paid from the oldest first)\n`);
}

/** Menu 2: the bill to pay now, else the last paid one. */
export async function billReply(customer: BotCustomer): Promise<string> {
  const unpaid = await unpaidOf(customer.id);
  const inv = unpaid[0] ?? (await prisma.invoice.findFirst({
    where: { customerId: customer.id, status: 'lunas' },
    orderBy: { period: 'desc' },
  }));
  const { timezone, currency, language: lang } = await tenantLocale(customer.tenantId);
  if (!inv) return say(lang,
    `Halo Kak *${customer.name}*, saat ini belum ada tagihan terdaftar di sistem untuk akun Anda.`,
    `Hello *${customer.name}*, there is no bill on your account yet.`);

  const paid = inv.status === 'lunas';
  const isp = (await ispName(customer.tenantId)).toUpperCase();
  const overdue = inv.status === 'jatuh_tempo';
  const period = formatPeriod(inv.period, lang);
  const total = formatMoney(invoiceTotal(inv), currency, lang);
  const due = formatLongDate(inv.dueDate, timezone, lang);
  return say(lang,
    `📢 *INFO TAGIHAN ${isp}*\n\nHalo Kak *${customer.name}*,\n\n• ID Pelanggan: *${customer.id}*\n• Periode Tagihan: *${period}*\n• Total Tagihan: *${total}*\n• Status Pembayaran: *${paid ? '✅ LUNAS' : overdue ? '❌ BELUM BAYAR (lewat jatuh tempo)' : '❌ BELUM BAYAR'}*\n• Tanggal Jatuh Tempo: *${due}*\n${arrearsLine(unpaid, currency, lang)}\n${paid ? 'Terima kasih banyak! Semua tagihan Anda sudah lunas.' : 'Silakan ketik *3* atau *!bayar* untuk link pembayaran instan.'}`,
    `📢 *YOUR BILL FROM ${isp}*\n\nHello *${customer.name}*,\n\n• Customer ID: *${customer.id}*\n• Billing period: *${period}*\n• Amount: *${total}*\n• Payment status: *${paid ? '✅ PAID' : overdue ? '❌ UNPAID (overdue)' : '❌ UNPAID'}*\n• Due date: *${due}*\n${arrearsLine(unpaid, currency, lang)}\n${paid ? 'Thank you! All your bills are paid.' : 'Type *3* or *!pay* for a payment link.'}`);
}

/** Menu 3: how to pay the oldest unpaid bill. `channel` says where a transfer receipt goes. */
export async function payReply(customer: BotCustomer, channel: 'whatsapp' | 'web'): Promise<string> {
  const unpaid = await unpaidOf(customer.id);
  const inv = unpaid[0];
  const { currency, language: lang } = await tenantLocale(customer.tenantId);
  if (!inv) {
    return say(lang,
      `Halo Kak *${customer.name}*,\n\nSemua tagihan Anda telah *Lunas*! Tidak ada pembayaran tertunda saat ini.\nTerima kasih telah berlangganan.`,
      `Hello *${customer.name}*,\n\nAll your bills are *paid*. Nothing is due right now.\nThank you for being our customer.`);
  }
  // Never the stored gateway link: those expire within a day. The invoice page
  // starts a new payment with whichever gateway the ISP uses.
  const tenant = await prisma.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true, lnbServerUrl: true, manualTransferInfo: true } });
  const payUrl = `${getServerBaseUrl(null, tenant)}/invoice/${inv.id}`;
  const isp = (tenant?.name ?? '').toUpperCase();
  const period = formatPeriod(inv.period, lang);
  const total = formatMoney(invoiceTotal(inv), currency, lang);
  const note = channel === 'whatsapp'
    ? say(lang,
      'Catatan: Jika membayar via transfer manual bank non-VA, silakan kirim foto/screenshot bukti transfer ke nomor WhatsApp ini agar diverifikasi.',
      'Note: if you pay by manual bank transfer, send a photo or screenshot of the receipt to this WhatsApp number so it can be checked.')
    : say(lang,
      'Catatan: Anda juga dapat melakukan transfer manual bank non-VA, silakan kirim foto/screenshot bukti transfer ke WhatsApp admin agar diverifikasi.',
      'Note: you can also pay by manual bank transfer; send a photo or screenshot of the receipt to our WhatsApp so it can be checked.');
  const account = tenant?.manualTransferInfo ? `*${say(lang, 'Rekening transfer manual', 'Account for manual transfer')}:*\n${tenant.manualTransferInfo}\n\n` : '';
  return say(lang,
    `💳 *METODE PEMBAYARAN ${isp}*\n\nHalo Kak *${customer.name}*,\n\nBerikut tagihan aktif Anda:\n• Periode: *${period}*\n• Total: *${total}*\n${arrearsLine(unpaid, currency, lang)}\n🔗 *Link Pembayaran Instan:* ${payUrl}\n\n*PANDUAN PEMBAYARAN:*\n1. Klik link di atas.\n2. Pilih metode pembayaran: *QRIS* atau *Virtual Account*.\n3. Lakukan transfer sesuai instruksi.\n4. Setelah sukses transfer, sistem akan mengaktifkan koneksi Anda secara otomatis dalam 1 menit!\n\n${account}_${note}_`,
    `💳 *HOW TO PAY ${isp}*\n\nHello *${customer.name}*,\n\nYour current bill:\n• Period: *${period}*\n• Amount: *${total}*\n${arrearsLine(unpaid, currency, lang)}\n🔗 *Payment link:* ${payUrl}\n\n*HOW IT WORKS:*\n1. Open the link above.\n2. Choose a payment method.\n3. Pay as instructed.\n4. Once the payment is confirmed, your connection is restored automatically.\n\n${account}_${note}_`);
}
