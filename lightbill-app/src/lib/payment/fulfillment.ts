import { speedLabel } from '@/lib/rate-limit-format';
import { say, formatPeriod } from '@/lib/i18n';
import { tenantLocale, localeOf } from '@/lib/tenant-zone';
import { formatMoney } from '@/lib/money';
import prisma from '../prisma';
import { ispName } from '@/lib/isp-name';
import { pendingFor, pushBatch } from '../voucher-push';
import { sendNotification, sendDirectNotification } from '../notification-service';
import { settleInvoices, reactivationNote, SettlementError, invoiceTotal } from './settle-invoice';
import { parseInvoiceIds } from './orders';
import { uniqueVoucherCodes } from '@/lib/voucher-codes';
import { isUniqueViolation } from '@/lib/prisma-errors';

export interface FulfillPaymentParams {
  externalId: string;
  gateway: string;
  paymentType: string;
  paymentToken: string;
  /**
   * Amount the gateway reports as paid, already verified by the caller.
   * Settlement is refused when it is lower than what the invoices owe.
   */
  receivedAmount?: number;
}

export interface FulfillPaymentResult {
  success: boolean;
  error?: string;
  message?: string;
  mikrotik?: string;
  voucher?: string;
}

/**
 * Settle the invoice(s) behind a verified gateway payment and run the
 * follow-up actions (reactivation, receipt, hotspot voucher). Idempotent:
 * a repeated or concurrent callback for the same payment is a no-op.
 */
export async function fulfillPayment(params: FulfillPaymentParams): Promise<FulfillPaymentResult> {
  const { externalId, gateway, paymentType, receivedAmount } = params;

  // The order's own record says which invoices it pays, even after the invoice
  // got a newer order. Orders from before that list existed are found by the
  // invoice's externalId, or by the one invoice on the transaction.
  const include = { customer: true, tenant: true } as const;
  const order = await prisma.paymentTransaction.findUnique({ where: { externalRef: externalId }, select: { invoiceId: true, invoiceIds: true, amount: true, status: true } });
  const orderInvoiceIds = parseInvoiceIds(order?.invoiceIds);
  let invoices = await prisma.invoice.findMany({
    where: orderInvoiceIds.length > 0 ? { id: { in: orderInvoiceIds } } : { externalId },
    include,
  });
  if (invoices.length === 0 && order) {
    invoices = await prisma.invoice.findMany({ where: { id: order.invoiceId }, include });
  }
  if (invoices.length === 0) {
    console.warn(`[Payment Fulfillment Warn] Tagihan dengan external ID "${externalId}" tidak ditemukan.`);
    return { success: false, error: 'Tagihan tidak ditemukan.' };
  }
  const invoice = invoices[0];
  const tenant = invoice.tenant;

  const hotspot = parseHotspotPurchase(invoice.notes);

  let settled: string[];
  let reactivation: Record<string, string> = {};
  try {
    const result = await settleInvoices({
      tenantId: tenant.id,
      invoiceIds: invoices.map((inv: { id: string }) => inv.id),
      source: 'gateway',
      gateway,
      method: paymentType,
      receivedAmount,
      // Kept: the note says which voucher is owed, should issuing it fail now.
      notes: hotspot ? invoice.notes ?? undefined : undefined,
      skipReactivation: !!hotspot,
    });
    settled = result.settledIds;
    reactivation = result.reactivation;
  } catch (err) {
    if (err instanceof SettlementError) {
      console.error(`[Payment Fulfillment] ${externalId}: ${err.message}`);
      // The money has arrived all the same. Gateways repeat the callback: log it once.
      const action = 'payment_short';
      if (!(await prisma.activityLog.findFirst({ where: { tenantId: tenant.id, action, detail: { contains: `(ref ${externalId})` } } }))) {
        await prisma.activityLog.create({
          data: { tenantId: tenant.id, action, detail: `PEMBAYARAN KURANG: ${invoice.customer.name} membayar lewat ${gateway.toUpperCase()} (ref ${externalId}). ${err.message} Tagihan belum dilunasi; periksa dan catat manual atau kembalikan dananya.` },
        });
      }
      return { success: false, error: err.message };
    }
    throw err;
  }

  // Mark the gateway transaction paid once the invoices are settled.
  const marked = await prisma.paymentTransaction.updateMany({
    where: { externalRef: externalId, status: { not: 'paid' } },
    data: { status: 'paid', paidAt: new Date() },
  });

  // Also on a repeated callback: the first one may have stopped halfway.
  if (hotspot) {
    const voucher = await issueHotspotVoucher(invoice.id, tenant.id, hotspot, gateway);
    if (voucher) return voucher;
  }

  // Bills in this order that were already paid some other way: the customer
  // paid them twice and the ISP owes that money back. (A repeated callback
  // arrives within moments of the settlement and is not one.)
  const paidTwice = invoices.filter((inv) => !settled.includes(inv.id) && inv.paidDate && Date.now() - inv.paidDate.getTime() > 60_000);
  if (marked.count === 1 && paidTwice.length > 0) {
    const excess = settled.length === 0 && receivedAmount ? receivedAmount : paidTwice.reduce((sum, inv) => sum + invoiceTotal(inv), 0);
    await prisma.activityLog.create({
      data: {
        tenantId: tenant.id,
        action: 'payment_duplicate',
        detail: `PEMBAYARAN GANDA: ${invoice.customer.name} membayar lagi lewat ${gateway.toUpperCase()} (ref ${externalId}, ${formatMoney(excess, tenant.currency)}) untuk tagihan ${paidTwice.map((inv) => inv.period).join(', ')} yang sudah lunas. Periksa dan kembalikan dananya.`,
      },
    });
  }

  // The bill became cheaper after the order was made (the customer stopped partway through the month).
  const excess = (order?.amount ?? 0) - invoices.reduce((sum, inv) => sum + invoiceTotal(inv), 0);
  if (marked.count === 1 && settled.length > 0 && excess > 0) {
    await prisma.activityLog.create({
      data: {
        tenantId: tenant.id,
        action: 'payment_excess',
        detail: `KELEBIHAN BAYAR: ${invoice.customer.name} membayar lewat ${gateway.toUpperCase()} (ref ${externalId}) ${formatMoney(excess, tenant.currency)} lebih dari tagihan ${invoices.map((inv) => inv.period).join(', ')}. Periksa dan kembalikan dananya.`,
      },
    });
  }

  if (settled.length === 0) {
    return { success: true, message: 'Tagihan sudah berstatus lunas sebelumnya.' };
  }

  // Receipt to the customer
  const customer = invoice.customer;
  const mikrotik = reactivation[customer.id] ?? 'skipped_not_isolir';
  {
    const lang = localeOf(tenant).language;
    const paidInvoices = invoices.filter((inv: { id: string }) => settled.includes(inv.id));
    const periodNames = paidInvoices.map((inv: { period: string }) => formatPeriod(inv.period, lang)).join(', ');
    const totalAmountPaid = paidInvoices.reduce((sum: number, inv: { totalAmount: number | null; amount: number }) => sum + invoiceTotal(inv), 0);
    const paidText = formatMoney(totalAmountPaid, tenant.currency, lang);
    const note = reactivationNote(mikrotik as never, lang);
    const waMessage = say(lang,
      `📢 *TANDA TERIMA PEMBAYARAN ${tenant.name.toUpperCase()}*\n\nHalo Kak *${customer.name}*,\n\nTerima kasih! Pembayaran online Anda telah terverifikasi sukses secara otomatis.\n\nBerikut adalah rincian kwitansi pembayaran Anda:\n\n• *Periode:* ${periodNames}\n• *Jumlah Bayar:* ${paidText}\n• *Metode:* ${gateway.toUpperCase()} (${paymentType})\n• *Status:* *LUNAS*\n\n${note}\n\nTerima kasih telah menjadi pelanggan setia kami!\n*${tenant.name}*`,
      `📢 *PAYMENT RECEIPT FROM ${tenant.name.toUpperCase()}*\n\nHello *${customer.name}*,\n\nThank you! Your online payment has been confirmed.\n\n• *Period:* ${periodNames}\n• *Amount paid:* ${paidText}\n• *Method:* ${gateway.toUpperCase()} (${paymentType})\n• *Status:* *PAID*\n\n${note}\n\nThank you for being our customer!\n*${tenant.name}*`);
    sendNotification(customer.id, { subject: say(lang, `Tanda terima pembayaran ${tenant.name}`, `Payment receipt from ${tenant.name}`), text: waMessage })
      .catch((err: unknown) => console.error('[Fulfillment Auto-Notification Receipt Error]', err));
  }

  return {
    success: true,
    message: 'Status tagihan diperbarui, MikroTik sinkron, & bukti pembayaran WhatsApp terkirim!',
    mikrotik,
  };
}

interface HotspotPurchase {
  packageId: string;
  phone: string;
  routerId: string;
}

/**
 * Hotspot purchases store their details in the invoice notes as
 * "HOTSPOT_VOUCHER:<packageId>:<phone>:<routerId>". Each field is validated
 * so a crafted value cannot shift the others.
 */
export function parseHotspotPurchase(notes: string | null): HotspotPurchase | null {
  if (!notes || !notes.startsWith('HOTSPOT_VOUCHER:')) return null;
  const parts = notes.split(':');
  if (parts.length !== 4) return null;
  const [, packageId, phone, routerId] = parts;
  if (!/^[\w-]{1,64}$/.test(packageId) || !/^\d{8,15}$/.test(phone) || !/^[\w-]{1,64}$/.test(routerId)) return null;
  return { packageId, phone, routerId };
}

/** Issue the invoice's voucher. Null when it was issued before. */
async function issueHotspotVoucher(invoiceId: string, tenantId: string, purchase: HotspotPurchase, gateway: string): Promise<FulfillPaymentResult | null> {
  if (await prisma.voucherBatch.findFirst({ where: { tenantId, comment: invoiceId }, select: { id: true } })) return null;
  const { packageId, phone, routerId } = purchase;
  const pkg = await prisma.package.findFirst({ where: { id: packageId, tenantId } });
  if (!pkg) {
    console.error('[Fulfillment Hotspot Error] Paket hotspot tidak ditemukan.');
    return { success: false, error: 'Paket hotspot tidak ditemukan.' };
  }
  const router = await prisma.router.findFirst({ where: { id: routerId, tenantId } });

  const [username] = await uniqueVoucherCodes(tenantId, { qty: 1, userLength: 8, prefix: 'LN-', charType: 'mix1' });
  const password = username; // VC mode (user = pass)
  try {
    await prisma.voucherBatch.create({
      data: {
        // One batch per invoice: a concurrent callback fails on this id.
        id: `inv-${invoiceId}`,
        tenantId,
        routerId,
        packageId,
        name: `WA-HOT-${phone}`,
        profileName: pkg.profileName,
        price: pkg.price,
        qty: 1,
        comment: invoiceId,
        vouchers: {
          create: {
            tenantId, username, password, status: 'active',
            routerPending: pendingFor(router, {
              profile: pkg.profileName,
              comment: pkg.macLock ? `macLock: true, ${invoiceId}` : invoiceId,
              limitUptime: pkg.validDays ? `${pkg.validDays}d` : undefined,
            }),
          },
        },
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }

  // RADIUS routers check vouchers against the database; the others need the account.
  let waiting = false;
  if (router) {
    waiting = await pushBatch(router, `inv-${invoiceId}`) > 0 && await pushBatch(router, `inv-${invoiceId}`) > 0;
    if (waiting) {
      await prisma.activityLog.create({
        data: {
          tenantId,
          action: 'hotspot_voucher_router_failed',
          detail: `Voucher ${username} sudah dibayar +${phone.replace('+', '')} tetapi BELUM masuk ke router ${router.name}. Pengirimannya diulang otomatis setiap router menjawab ping. Bila tetap gagal, periksa apakah profil ${pkg.profileName} ada di router.`,
        },
      });
    }
  }

  const isp = await ispName(tenantId);
  const { currency, language: lang } = await tenantLocale(tenantId);
  const price = formatMoney(pkg.price, currency, lang);
  const speed = speedLabel(pkg.speed);
  const validId = pkg.validDays ? `• *Masa Aktif:* ${pkg.validDays} Hari\n` : '';
  const validEn = pkg.validDays ? `• *Valid for:* ${pkg.validDays} ${pkg.validDays === 1 ? 'day' : 'days'}\n` : '';
  const waMessage = say(lang,
    `🎟️ *KODE VOUCHER HOTSPOT ${isp.toUpperCase()}*\n\nHalo Kak,\n\nTerima kasih! Pembayaran online Anda sebesar *${price}* telah berhasil kami terima.\n\nBerikut rincian voucher internet Anda:\n\n• *KODE VOUCHER:* *${username}*\n${validId}• *Kecepatan:* ${speed}\n• *Paket:* ${pkg.name}\n\n_Masukkan kode voucher di atas ke dalam halaman portal masuk hotspot Anda._${waiting ? '\n\n⏳ _Router hotspot sedang sulit dihubungi, jadi kode ini mungkin baru bisa dipakai beberapa menit lagi._' : ''}\n\nSelamat menikmati koneksi internet super cepat!\n*${isp}*`,
    `🎟️ *YOUR HOTSPOT VOUCHER FROM ${isp.toUpperCase()}*\n\nHello,\n\nThank you! We received your payment of *${price}*.\n\n• *VOUCHER CODE:* *${username}*\n${validEn}• *Speed:* ${speed}\n• *Package:* ${pkg.name}\n\n_Enter this code on the hotspot login page._${waiting ? '\n\n⏳ _The hotspot router is hard to reach at the moment, so the code may only work in a few minutes._' : ''}\n\nEnjoy your connection!\n*${isp}*`);
  sendDirectNotification(tenantId, { phone }, { subject: say(lang, `Kode voucher hotspot ${isp}`, `Hotspot voucher from ${isp}`), text: waMessage })
    .catch((err: unknown) => console.error('[Fulfillment Hotspot Notification Receipt Error]', err));

  await prisma.activityLog.create({
    data: {
      tenantId,
      action: 'hotspot_voucher_webhook',
      detail: `Voucher ${username} berhasil diterbitkan via pembayaran ${gateway.toUpperCase()} untuk +${phone}`,
    },
  });

  return {
    success: true,
    message: 'Status tagihan diperbarui, voucher hotspot berhasil diterbitkan, dan dikirim via WhatsApp!',
    voucher: username,
  };
}
