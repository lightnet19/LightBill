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
import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { getServerBaseUrl } from '@/lib/server-url';
import { formatDateIndonesian } from '@/lib/time';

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
function arrearsLine(unpaid: { totalAmount: number | null; amount: number }[], currency: string): string {
  if (unpaid.length < 2) return '';
  return `• Total Tunggakan: *${formatMoney(unpaid.reduce((sum, i) => sum + invoiceTotal(i), 0), currency)}* (${unpaid.length} tagihan, dibayar mulai dari yang terlama)\n`;
}

/** Menu 2: the bill to pay now, else the last paid one. */
export async function billReply(customer: BotCustomer): Promise<string> {
  const unpaid = await unpaidOf(customer.id);
  const inv = unpaid[0] ?? (await prisma.invoice.findFirst({
    where: { customerId: customer.id, status: 'lunas' },
    orderBy: { period: 'desc' },
  }));
  if (!inv) return `Halo Kak *${customer.name}*, saat ini belum ada tagihan terdaftar di sistem untuk akun Anda.`;

  const { timezone, currency } = await tenantLocale(customer.tenantId);
  const paid = inv.status === 'lunas';
  const status = paid ? '✅ LUNAS' : inv.status === 'jatuh_tempo' ? '❌ BELUM BAYAR (lewat jatuh tempo)' : '❌ BELUM BAYAR';
  return `📢 *INFO TAGIHAN ${(await ispName(customer.tenantId)).toUpperCase()}*\n\nHalo Kak *${customer.name}*,\n\n• ID Pelanggan: *${customer.id}*\n• Periode Tagihan: *${formatPeriodIndonesian(inv.period)}*\n• Total Tagihan: *${formatMoney(invoiceTotal(inv), currency)}*\n• Status Pembayaran: *${status}*\n• Tanggal Jatuh Tempo: *${formatDateIndonesian(inv.dueDate, timezone)}*\n${arrearsLine(unpaid, currency)}\n${paid ? 'Terima kasih banyak! Semua tagihan Anda sudah lunas.' : 'Silakan ketik *3* atau *!bayar* untuk link pembayaran instan.'}`;
}

/** Menu 3: how to pay the oldest unpaid bill. */
export async function payReply(customer: BotCustomer, manualTransferNote: string): Promise<string> {
  const unpaid = await unpaidOf(customer.id);
  const inv = unpaid[0];
  if (!inv) {
    return `Halo Kak *${customer.name}*,\n\nSemua tagihan Anda telah *Lunas*! Tidak ada pembayaran tertunda saat ini.\nTerima kasih telah berlangganan.`;
  }
  const { currency } = await tenantLocale(customer.tenantId);
  // Never the stored gateway link: those expire within a day. The invoice page
  // starts a new payment with whichever gateway the ISP uses.
  const tenant = await prisma.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true, lnbServerUrl: true, manualTransferInfo: true } });
  const payUrl = `${getServerBaseUrl(null, tenant)}/invoice/${inv.id}`;
  const account = tenant?.manualTransferInfo ? `*Rekening transfer manual:*\n${tenant.manualTransferInfo}\n\n` : '';
  return `💳 *METODE PEMBAYARAN ${(tenant?.name ?? '').toUpperCase()}*\n\nHalo Kak *${customer.name}*,\n\nBerikut tagihan aktif Anda:\n• Periode: *${formatPeriodIndonesian(inv.period)}*\n• Total: *${formatMoney(invoiceTotal(inv), currency)}*\n${arrearsLine(unpaid, currency)}\n🔗 *Link Pembayaran Instan:* ${payUrl}\n\n*PANDUAN PEMBAYARAN:*\n1. Klik link di atas.\n2. Pilih metode pembayaran: *QRIS* atau *Virtual Account*.\n3. Lakukan transfer sesuai instruksi.\n4. Setelah sukses transfer, sistem akan mengaktifkan koneksi Anda secara otomatis dalam 1 menit!\n\n${account}_${manualTransferNote}_`;
}
