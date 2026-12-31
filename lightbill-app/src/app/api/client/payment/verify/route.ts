import { tenantLocale } from '@/lib/tenant-zone';
import { say, formatPeriod } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { performOcr } from '@/lib/ocr';
import { saveReceiptImage, ReceiptError, MAX_RECEIPT_BYTES } from '@/lib/receipt-storage';
import { sendNotification } from '@/lib/notification-service';
import { invoicesWithAdvance, parseAdvanceMonths } from '@/lib/payment/advance';
import { errorMessage } from '@/lib/errors';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  // Each upload stores an image, runs OCR (the ISP's quota) and sends a message.
  const limit = await rateLimit(`client-receipt:${client.id}`, 10, 60 * 60 * 1000);
  if (!limit.success) return tooManyRequests(limit, 'Terlalu banyak unggahan bukti. Coba lagi nanti.');

  try {
    const formData = await req.formData();
    const invoiceId = formData.get('invoiceId') as string;
    const file = formData.get('file');
    const advanceMonths = formData.get('advanceMonths') as string;

    if (!invoiceId) {
      return NextResponse.json({ error: 'ID tagihan (invoiceId) diperlukan.' }, { status: 400 });
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'File bukti transfer harus dilampirkan.' }, { status: 400 });
    }
    if (file.size > MAX_RECEIPT_BYTES) {
      return NextResponse.json({ error: 'Ukuran gambar harus di bawah 5 MB.' }, { status: 413 });
    }

    const monthsToAdvance = parseAdvanceMonths(advanceMonths);

    // Verify invoice exists and belongs to client
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, customerId: client.id, tenantId: client.tenantId },
      include: {
        customer: {
          include: {
            tenant: true,
            package: true
          }
        }
      }
    });

    if (!invoice) {
      return NextResponse.json({ error: 'Tagihan tidak ditemukan atau akses ditolak.' }, { status: 404 });
    }

    if (invoice.status === 'lunas') {
      return NextResponse.json({ error: 'Tagihan ini sudah lunas.' }, { status: 400 });
    }

    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      return NextResponse.json({ error: 'Tagihan ini tidak dapat dibayar.' }, { status: 400 });
    }

    // Validate, sanitize and store the image outside public/ (lib/receipt-storage.ts)
    let relativeUrl: string;
    let buffer: Buffer;
    try {
      const saved = await saveReceiptImage(Buffer.from(await file.arrayBuffer()));
      relativeUrl = saved.url;
      buffer = saved.jpeg;
    } catch (err) {
      if (err instanceof ReceiptError) {
        return NextResponse.json({ error: errorMessage(err) }, { status: 400 });
      }
      throw err;
    }

    // Only once the receipt is accepted: this may create the months paid in advance.
    const { invoices: invoicesToPay, total: totalGrossAmount } =
      await invoicesWithAdvance(invoice, monthsToAdvance, invoice.customer.package.price, invoice.customer.tenant);
    const invoiceIds = JSON.stringify(invoicesToPay.map((inv) => inv.id));

    // Perform OCR
    const ocrApiKey = invoice.customer.tenant.ocrSpaceApiKey;
    let ocrText = '';
    let ocrAmount: number | null = null;
    try {
      const ocrResult = await performOcr(buffer, client.currency, ocrApiKey);
      ocrText = ocrResult.text;
      ocrAmount = ocrResult.amount;
    } catch (ocrErr) {
      console.error('[Client Verify OCR Error]', ocrErr);
    }

    // Check if there is already a pending verification for this invoice
    const existingPending = await prisma.manualPaymentVerification.findFirst({
      where: {
        invoiceId: invoice.id,
        status: 'pending'
      }
    });

    const receipt = {
      invoiceIds,
      imageUrl: relativeUrl,
      senderPhone: client.phone || '',
      extractedText: ocrText,
      amount: ocrAmount || totalGrossAmount,
      status: 'pending',
    };
    // Staff may decide on the earlier receipt meanwhile: replace it only while it waits.
    const replaced = existingPending
      ? (await prisma.manualPaymentVerification.updateMany({ where: { id: existingPending.id, status: 'pending' }, data: receipt })).count === 1
      : false;
    const verification = replaced && existingPending
      ? existingPending
      : await prisma.manualPaymentVerification.create({
          data: { tenantId: client.tenantId, customerId: client.id, invoiceId: invoice.id, ...receipt },
        });

    // Log Activity
    try {
      await prisma.activityLog.create({
        data: {
          tenantId: client.tenantId,
          action: 'manual_payment_pending',
          detail: `Bukti transfer manual diunggah via portal oleh ${client.name} (Tagihan ${invoice.period}). ID Verifikasi: ${verification.id}`
        }
      });
    } catch { /* ignore */ }

    // Send WhatsApp notification to customer if possible
    {
      const { language: lang } = await tenantLocale(client.tenantId);
      const period = formatPeriod(invoice.period, lang);
      const estimate = formatMoney(ocrAmount || totalGrossAmount, client.currency, lang);
      const waMessage = say(lang,
        `📑 *BUKTI PEMBAYARAN DITERIMA VIA PORTAL*\n\nHalo Kak *${client.name}*,\n\nTerima kasih! Bukti transfer manual Anda untuk tagihan periode *${period}* telah kami terima via portal mandiri.\n\n• *Status:* 🟡 PENDING (Sedang Ditinjau)\n• *Est. Nominal:* ${estimate}\n\n_Bukti Anda telah masuk antrean peninjauan oleh Admin dan Kasir. Layanan akan aktif kembali setelah verifikasi selesai._`,
        `📑 *RECEIPT RECEIVED*\n\nHello *${client.name}*,\n\nThank you! We received your transfer receipt for the *${period}* bill through the customer portal.\n\n• *Status:* 🟡 PENDING\n• *Estimated amount:* ${estimate}\n\n_Our staff will check it. Your service is restored once it is approved._`);
      
      sendNotification(client.id, {
        subject: say(lang, 'BUKTI PEMBAYARAN DITERIMA VIA PORTAL', 'RECEIPT RECEIVED'),
        text: waMessage
      }).catch(err => {
        console.error('[Client Verify Notification Error]', err);
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Bukti transfer berhasil diunggah dan masuk antrean verifikasi.',
      amount: ocrAmount || totalGrossAmount
    });

  } catch (err) {
    console.error('[Client Verify Payment API Error]', err);
    return NextResponse.json({ error: 'Gagal mengunggah bukti transfer.' }, { status: 500 });
  }
}
