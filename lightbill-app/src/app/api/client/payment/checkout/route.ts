import { gatewayItemName } from '@/lib/gateway-item';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { createMockTransaction } from '@/lib/payment/simulator-engine';
import { createTripayTransaction } from '@/lib/payment/tripay-engine';
import { createDuitkuTransaction } from '@/lib/payment/duitku-engine';
import { createSumopodPayment } from '@/lib/payment/sumopod-engine';
import { getServerBaseUrl } from '@/lib/server-url';
import { invoicesWithAdvance, parseAdvanceMonths } from '@/lib/payment/advance';
import { recordGatewayOrder, setOrderInvoices } from '@/lib/payment/orders';
import { serverError } from '@/lib/http';
import { PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const body = await req.json().catch(() => ({}));
    const { invoiceId, paymentChannel, advanceMonths } = body;
    if (!invoiceId) {
      return Response.json({ error: 'ID tagihan (invoiceId) diperlukan.' }, { status: 400 });
    }

    const monthsToAdvance = parseAdvanceMonths(advanceMonths);

    // Fetch invoice with customer and tenant details, ensuring it belongs to the logged-in client
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, customerId: client.id, tenantId: client.tenantId },
      include: {
        customer: { include: { package: true } },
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

    const { invoices: invoicesToPay, total: totalGrossAmount } =
      await invoicesWithAdvance(invoice, monthsToAdvance, invoice.customer.package.price, tenant);
    const uniqueOrderId = `INV-${invoice.id}-BLK-${Date.now()}`;
    const invoiceIdsToPay = invoicesToPay.map(inv => inv.id);

    const description = invoicesToPay.length > 1 
      ? (tenant.language === 'en' ? `Internet bill (${invoicesToPay.length} months)` : `Tagihan Internet (Advance ${invoicesToPay.length} Bulan)`)
      : gatewayItemName(tenant, invoice.period);

    // ==========================================
    // SUMOPOD GATEWAY (QRIS)
    // ==========================================
    if (tenant.paymentGateway === 'sumopod') {
      if (!tenant.sumopodApiKey) {
        return Response.json({ error: 'Konfigurasi SumoPod tidak lengkap.' }, { status: 500 });
      }
      const page = `${getServerBaseUrl(req, tenant)}/invoice/${invoice.id}`;
      const created = await createSumopodPayment({
        config: { apiKey: tenant.sumopodApiKey, isProduction: tenant.sumopodIsProduction },
        tenantId: tenant.id,
        orderId: uniqueOrderId,
        invoiceIds: invoiceIdsToPay,
        amount: totalGrossAmount,
        returnUrl: `${page}?kembali=1`,
        cancelUrl: page,
      });
      if (!created) return Response.json({ error: 'Gagal menghubungi server SumoPod.' }, { status: 502 });
      return Response.json({ success: true, gateway: 'sumopod', paymentUrl: created.paymentUrl });
    }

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
        signal: AbortSignal.timeout(15_000),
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

      await recordGatewayOrder({ tenantId: tenant.id, gateway: 'midtrans', externalRef: uniqueOrderId, invoiceIds: invoiceIdsToPay, amount: totalGrossAmount });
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
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${authHeader}`
        },
        body: JSON.stringify({
          external_id: uniqueOrderId,
          amount: totalGrossAmount,
          description: description,
          customer: {
            given_names: invoice.customer.name,
            mobile_number: invoice.customer.phone || undefined
          },
          success_redirect_url: `${getServerBaseUrl(req, tenant)}/client/dashboard`,
          failure_redirect_url: `${getServerBaseUrl(req, tenant)}/client/dashboard`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Client Checkout Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

      await recordGatewayOrder({ tenantId: tenant.id, gateway: 'xendit', externalRef: uniqueOrderId, invoiceIds: invoiceIdsToPay, amount: totalGrossAmount });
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

      await setOrderInvoices(tx.externalRef, invoiceIdsToPay);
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

        await setOrderInvoices(tx.externalRef, invoiceIdsToPay);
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

        await setOrderInvoices(tx.externalRef, invoiceIdsToPay);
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
