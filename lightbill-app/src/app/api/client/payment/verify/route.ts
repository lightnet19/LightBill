import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { performOcr } from '@/lib/ocr';
import { sendNotification } from '@/lib/notification-service';

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const formData = await req.formData();
    const invoiceId = formData.get('invoiceId') as string;
    const file = formData.get('file') as unknown as File;
    const advanceMonths = formData.get('advanceMonths') as string;

    if (!invoiceId) {
      return NextResponse.json({ error: 'ID tagihan (invoiceId) diperlukan.' }, { status: 400 });
    }

    if (!file) {
      return NextResponse.json({ error: 'File bukti transfer harus dilampirkan.' }, { status: 400 });
    }

    const monthsToAdvance = Math.min(Math.max(Number(advanceMonths) || 0, 0), 12);

    // Verify invoice exists and belongs to client
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, customerId: client.id, tenantId: client.tenantId },
      include: {
        customer: {
          include: {
            tenant: true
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

    // --- LOGIKA ADVANCE PAYMENT ---
    const invoicesToPay: { id: string, amount: number }[] = [invoice];
    let totalGrossAmount = invoice.amount;
    let baseDate = new Date(invoice.dueDate);
    
    if (monthsToAdvance > 0) {
      let [yearStr, monthStr] = invoice.period.split('-');
      let currentYear = parseInt(yearStr);
      let currentMonth = parseInt(monthStr);

      for (let i = 1; i <= monthsToAdvance; i++) {
        currentMonth++;
        if (currentMonth > 12) {
          currentMonth = 1;
          currentYear++;
        }
        const nextPeriod = `${currentYear}-${currentMonth.toString().padStart(2, '0')}`;
        
        const nextDueDate = new Date(baseDate);
        nextDueDate.setMonth(nextDueDate.getMonth() + 1);
        baseDate = nextDueDate;

        let nextInvoice = await prisma.invoice.findFirst({
           where: { tenantId: client.tenantId, customerId: client.id, period: nextPeriod }
        });

        if (!nextInvoice) {
           nextInvoice = await prisma.invoice.create({
              data: {
                 tenantId: client.tenantId,
                 customerId: client.id,
                 period: nextPeriod,
                 amount: invoice.amount,
                 baseAmount: invoice.baseAmount,
                 taxRate: invoice.taxRate,
                 taxAmount: invoice.taxAmount,
                 taxType: invoice.taxType,
                 adminFee: invoice.adminFee,
                 totalAmount: invoice.totalAmount,
                 prorataFactor: invoice.prorataFactor,
                 prorataNote: invoice.prorataNote,
                 status: 'terbit',
                 dueDate: baseDate
              }
           });
        }

        if (nextInvoice.status !== 'lunas') {
           invoicesToPay.push(nextInvoice);
           totalGrossAmount += nextInvoice.amount;
        }
      }
    }

    // Generate Single Bulk Transaction ID for grouping
    const uniqueOrderId = `INV-${invoice.id}-BLK-${Date.now()}`;
    const invoiceIdsToPay = invoicesToPay.map(inv => inv.id);
    await prisma.invoice.updateMany({
      where: { id: { in: invoiceIdsToPay } },
      data: { bulkTransactionId: uniqueOrderId, externalId: uniqueOrderId }
    });
    // --- SELESAI LOGIKA ADVANCE ---

    // Convert file to buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Save image to public/uploads/receipts/[year]/[month]
    const now = new Date();
    const year = now.getFullYear().toString();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    
    const relativeDir = path.join('uploads', 'receipts', year, month);
    const absoluteDir = path.join(process.cwd(), 'public', relativeDir);
    
    if (!fs.existsSync(absoluteDir)) {
      fs.mkdirSync(absoluteDir, { recursive: true });
    }
    
    const fileExt = file.name.split('.').pop() || 'jpg';
    const fileName = `${Date.now()}_client_${client.phone || 'customer'}.${fileExt}`;
    const absolutePath = path.join(absoluteDir, fileName);
    const relativeUrl = `/${relativeDir}/${fileName}`.replace(/\\/g, '/');

    fs.writeFileSync(absolutePath, buffer);

    // Perform OCR
    const ocrApiKey = invoice.customer.tenant.ocrSpaceApiKey;
    let ocrText = '';
    let ocrAmount: number | null = null;
    try {
      const ocrResult = await performOcr(buffer, ocrApiKey);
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

    let verification;
    if (existingPending) {
      verification = await prisma.manualPaymentVerification.update({
        where: { id: existingPending.id },
        data: {
          imageUrl: relativeUrl,
          senderPhone: client.phone || '',
          extractedText: ocrText,
          amount: ocrAmount || totalGrossAmount,
          status: 'pending'
        }
      });
    } else {
      verification = await prisma.manualPaymentVerification.create({
        data: {
          tenantId: client.tenantId,
          customerId: client.id,
          invoiceId: invoice.id,
          imageUrl: relativeUrl,
          senderPhone: client.phone || '',
          extractedText: ocrText,
          amount: ocrAmount || totalGrossAmount,
          status: 'pending'
        }
      });
    }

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
    if (client.phone) {
      const waMessage = `📑 *BUKTI PEMBAYARAN DITERIMA VIA PORTAL*\n\nHalo Kak *${client.name}*,\n\nTerima kasih! Bukti transfer manual Anda untuk tagihan periode *${invoice.period}* telah kami terima via portal mandiri.\n\n• *Status:* 🟡 PENDING (Sedang Ditinjau)\n• *Est. Nominal:* Rp ${(ocrAmount || invoice.amount).toLocaleString('id-ID')}\n\n_Bukti Anda telah masuk antrean peninjauan oleh Admin dan Kasir. Layanan akan aktif kembali setelah verifikasi selesai._`;
      
      sendNotification(client.id, {
        subject: 'BUKTI PEMBAYARAN DITERIMA VIA PORTAL',
        text: waMessage
      }).catch(err => {
        console.error('[Client Verify Notification Error]', err);
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Bukti transfer berhasil diunggah dan masuk antrean verifikasi.',
      amount: ocrAmount || invoice.amount
    });

  } catch (err: any) {
    console.error('[Client Verify Payment API Error]', err);
    return NextResponse.json({ error: 'Gagal mengunggah bukti transfer.' }, { status: 500 });
  }
}
