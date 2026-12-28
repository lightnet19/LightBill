import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { createMockTransaction } from '@/lib/payment/simulator-engine';
import { createTripayTransaction } from '@/lib/payment/tripay-engine';
import { createDuitkuTransaction } from '@/lib/payment/duitku-engine';
import { getServerBaseUrl } from '@/lib/server-url';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { serverError } from '@/lib/http';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const body = await req.json().catch(() => ({}));
    const { invoiceId, paymentChannel, advanceMonths } = body;
    if (!invoiceId) {
      return Response.json({ error: 'ID tagihan (invoiceId) diperlukan.' }, { status: 400 });
    }

    const monthsToAdvance = Math.min(Math.max(Number(advanceMonths) || 0, 0), 12);

    // Fetch invoice with customer and tenant details, ensuring it belongs to the logged-in client
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, customerId: client.id, tenantId: client.tenantId },
      include: {
        customer: true,
        tenant: true
      }
    });

    if (!invoice) {
      return Response.json({ error: 'Tagihan tidak ditemukan atau bukan milik Anda.' }, { status: 404 });
    }

    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      return Response.json({ error: invoice.status === 'lunas' ? 'Tagihan ini sudah lunas.' : 'Tagihan ini tidak dapat dibayar.' }, { status: 400 });
    }

    const tenant = invoice.tenant;

    // Check payment gateway choice
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online belum diaktifkan oleh admin ISP.' }, { status: 400 });
    }

    // --- LOGIKA ADVANCE PAYMENT (MULTI-BULAN) ---
    const invoicesToPay: { id: string, amount: number }[] = [invoice];
    let totalGrossAmount = invoiceTotal(invoice);
    let baseDate = new Date(invoice.dueDate);
    
    if (monthsToAdvance > 0) {
      const [yearStr, monthStr] = invoice.period.split('-');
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

        // Cek apakah invoice bulan depan sudah ada
        let nextInvoice = await prisma.invoice.findFirst({
           where: { tenantId: client.tenantId, customerId: client.id, period: nextPeriod }
        });

        // Jika belum ada, buat baru dengan harga yang dikunci (price lock)
        if (!nextInvoice) {
           try {
             nextInvoice = await prisma.invoice.create({
                data: {
                   tenantId: client.tenantId,
                   customerId: client.id,
                   period: nextPeriod,
                   periodKey: nextPeriod,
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
           } catch (err) {
             // Created concurrently by another request: use that invoice.
             if (!isUniqueViolation(err)) throw err;
             nextInvoice = await prisma.invoice.findFirst({
               where: { tenantId: client.tenantId, customerId: client.id, periodKey: nextPeriod }
             });
           }
        }

        // Hanya tambahkan bulan yang masih bisa dibayar (bukan lunas/batal/draft)
        if (nextInvoice && PAYABLE_STATUSES.includes(nextInvoice.status)) {
           invoicesToPay.push(nextInvoice);
           totalGrossAmount += invoiceTotal(nextInvoice);
        }
      }
    }

    // Generate Single Bulk Transaction ID for grouping
    const uniqueOrderId = `INV-${invoice.id}-BLK-${Date.now()}`;

    // Tag semua invoice dengan bulkTransactionId yang sama
    const invoiceIdsToPay = invoicesToPay.map(inv => inv.id);
    await prisma.invoice.updateMany({
      where: { id: { in: invoiceIdsToPay } },
      data: { bulkTransactionId: uniqueOrderId }
    });
    // --- SELESAI LOGIKA ADVANCE ---

    const description = invoicesToPay.length > 1 
      ? `Tagihan Internet (Advance ${invoicesToPay.length} Bulan)`
      : `Tagihan Internet Periode ${formatPeriodIndonesian(invoice.period)}`;

    // ==========================================
    // MIDTRANS GATEWAY
    // ==========================================
    if (tenant.paymentGateway === 'midtrans') {
      if (!tenant.midtransServerKey) {
        return Response.json({ error: 'Konfigurasi server key Midtrans tidak lengkap.' }, { status: 500 });
      }

      const authHeader = Buffer.from(tenant.midtransServerKey + ':').toString('base64');
      const midtransUrl = tenant.midtransIsProduction
        ? 'https://app.midtrans.com/snap/v1/transactions'
        : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

      const response = await fetch(midtransUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': `Basic ${authHeader}`
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: uniqueOrderId,
            gross_amount: totalGrossAmount
          },
          customer_details: {
            first_name: invoice.customer.name,
            phone: invoice.customer.phone || undefined,
            billing_address: {
              address: invoice.customer.address || undefined
            }
          },
          item_details: [
            {
              id: uniqueOrderId,
              price: totalGrossAmount,
              quantity: 1,
              name: description
            }
          ]
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_messages) {
        console.error('[Client Checkout Midtrans Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Midtrans.' }, { status: 500 });
      }

      await prisma.invoice.updateMany({
        where: { id: { in: invoiceIdsToPay } },
        data: {
          paymentUrl: data.redirect_url,
          paymentToken: data.token,
          externalId: uniqueOrderId
        }
      });

      return Response.json({
        success: true,
        gateway: 'midtrans',
        token: data.token,
        paymentUrl: data.redirect_url
      });
    }

    // ==========================================
    // XENDIT GATEWAY
    // ==========================================
    if (tenant.paymentGateway === 'xendit') {
      if (!tenant.xenditApiKey) {
        return Response.json({ error: 'Konfigurasi API key Xendit tidak lengkap.' }, { status: 500 });
      }

      const authHeader = Buffer.from(tenant.xenditApiKey + ':').toString('base64');

      const response = await fetch('https://api.xendit.co/v2/invoices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${authHeader}`
        },
        body: JSON.stringify({
          external_id: uniqueOrderId,
          amount: totalGrossAmount,
          description: `Light.Bill: ${description}`,
          customer: {
            given_names: invoice.customer.name,
            mobile_number: invoice.customer.phone || undefined
          },
          success_redirect_url: `${req.nextUrl.origin}/client/dashboard`,
          failure_redirect_url: `${req.nextUrl.origin}/client/dashboard`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Client Checkout Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

      await prisma.invoice.updateMany({
        where: { id: { in: invoiceIdsToPay } },
        data: {
          paymentUrl: data.invoice_url,
          paymentToken: data.id,
          externalId: uniqueOrderId
        }
      });

      return Response.json({
        success: true,
        gateway: 'xendit',
        token: data.id,
        paymentUrl: data.invoice_url
      });
    }

    // ==========================================
    // SIMULATOR GATEWAY
    // ==========================================
    if (tenant.paymentGateway === 'simulator') {
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      const tx = await createMockTransaction({
        tenantId: tenant.id,
        invoiceId: invoice.id,
        amount: totalGrossAmount,
        paymentChannel,
        chargeFeeToCustomer: tenant.chargeFeeToCustomer,
        customerPhone: invoice.customer.phone || undefined,
        externalRefOverride: uniqueOrderId
      });

      await prisma.invoice.updateMany({
        where: { id: { in: invoiceIdsToPay } },
        data: {
          paymentUrl: `/invoice/${invoice.id}?ref=${tx.externalRef}`,
          paymentToken: tx.externalRef,
          externalId: tx.externalRef
        }
      });

      return Response.json({
        success: true,
        gateway: 'simulator',
        token: tx.externalRef,
        paymentUrl: `/invoice/${invoice.id}?ref=${tx.externalRef}`,
        transaction: tx
      });
    }

    // ==========================================
    // TRIPAY GATEWAY
    // ==========================================
    if (tenant.paymentGateway === 'tripay') {
      if (!tenant.tripayApiKey || !tenant.tripayPrivateKey || !tenant.tripayMerchantCode) {
        return Response.json({ error: 'Konfigurasi Tripay tidak lengkap.' }, { status: 500 });
      }
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      try {
        const tx = await createTripayTransaction({
          config: {
            apiKey: tenant.tripayApiKey,
            privateKey: tenant.tripayPrivateKey,
            merchantCode: tenant.tripayMerchantCode,
            isProduction: tenant.tripayIsProduction
          },
          invoiceId: invoice.id, // Primary anchor
          tenantId: tenant.id,
          amount: totalGrossAmount, // Use bulk amount
          paymentChannel,
          chargeFeeToCustomer: tenant.chargeFeeToCustomer,
          customerName: invoice.customer.name,
          customerPhone: invoice.customer.phone || undefined,
          customerEmail: invoice.customer.email || undefined,
          externalRefOverride: uniqueOrderId,
          descriptionOverride: description
        });

        await prisma.invoice.updateMany({
          where: { id: { in: invoiceIdsToPay } },
          data: {
            paymentUrl: `/invoice/${invoice.id}?ref=${tx.externalRef}`,
            paymentToken: tx.externalRef,
            externalId: tx.externalRef
          }
        });

        return Response.json({
          success: true,
          gateway: 'tripay',
          token: tx.externalRef,
          paymentUrl: `/invoice/${invoice.id}?ref=${tx.externalRef}`,
          transaction: tx
        });
      } catch (err) {
        return serverError(err, 'api/client/payment/checkout', 'Gagal membuat transaksi Tripay.');
      }
    }

    // ==========================================
    // DUITKU GATEWAY
    // ==========================================
    if (tenant.paymentGateway === 'duitku') {
      if (!tenant.duitkuApiKey || !tenant.duitkuMerchantCode) {
        return Response.json({ error: 'Konfigurasi Duitku tidak lengkap.' }, { status: 500 });
      }
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      try {
        const serverUrl = getServerBaseUrl(req, tenant);
        const tx = await createDuitkuTransaction({
          config: {
            apiKey: tenant.duitkuApiKey,
            merchantCode: tenant.duitkuMerchantCode,
            isProduction: tenant.duitkuIsProduction
          },
          invoiceId: invoice.id,
          tenantId: tenant.id,
          amount: totalGrossAmount, // Bulk amount
          paymentChannel,
          chargeFeeToCustomer: tenant.chargeFeeToCustomer,
          customerName: invoice.customer.name,
          customerPhone: invoice.customer.phone || undefined,
          customerEmail: invoice.customer.email || undefined,
          callbackUrl: `${serverUrl}/api/payment/duitku/webhook`,
          returnUrl: `${serverUrl}/client/dashboard`,
          externalRefOverride: uniqueOrderId,
          descriptionOverride: description
        });

        await prisma.invoice.updateMany({
          where: { id: { in: invoiceIdsToPay } },
          data: {
            paymentUrl: tx.paymentUrl || `/invoice/${invoice.id}?ref=${tx.externalRef}`,
            paymentToken: tx.externalRef,
            externalId: tx.externalRef
          }
        });

        return Response.json({
          success: true,
          gateway: 'duitku',
          token: tx.externalRef,
          paymentUrl: tx.paymentUrl || `/invoice/${invoice.id}?ref=${tx.externalRef}`,
          transaction: tx
        });
      } catch (err) {
        return serverError(err, 'api/client/payment/checkout', 'Gagal membuat transaksi Duitku.');
      }
    }

    return Response.json({ error: 'Konfigurasi gerbang pembayaran tidak dikenal.' }, { status: 400 });

  } catch (err) {
    console.error('[Client Checkout API Global Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
