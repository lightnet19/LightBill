import { getServerBaseUrl } from '@/lib/server-url';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { limitByIp } from '@/lib/rate-limit';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { recordGatewayOrder } from '@/lib/payment/orders';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';

export async function POST(req: NextRequest) {
  const limited = await limitByIp(req, 'checkout', 10, 60000);
  if (limited) return limited;

  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const { invoiceId } = await req.json();
    if (!invoiceId) {
      return Response.json({ error: 'ID tagihan (invoiceId) diperlukan.' }, { status: 400 });
    }

    // Fetch invoice with customer and tenant details
    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId, tenantId: user.tenantId },
      include: {
        customer: true,
        tenant: true
      }
    });

    if (!invoice) {
      return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
    }

    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      return Response.json({ error: invoice.status === 'lunas' ? 'Tagihan ini sudah lunas.' : 'Tagihan ini tidak dapat dibayar.' }, { status: 400 });
    }

    const tenant = invoice.tenant;

    // Check payment gateway choice
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online belum diaktifkan oleh admin ISP.' }, { status: 400 });
    }

    const uniqueOrderId = `INV-${invoice.id}-${Date.now()}`;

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
            gross_amount: invoiceTotal(invoice)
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
              id: invoice.id,
              price: invoiceTotal(invoice),
              quantity: 1,
              name: `Tagihan Internet Periode ${formatPeriodIndonesian(invoice.period)}`
            }
          ]
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_messages) {
        console.error('[Checkout Midtrans Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Midtrans.' }, { status: 500 });
      }

      await recordGatewayOrder({ tenantId: tenant.id, gateway: 'midtrans', externalRef: uniqueOrderId, invoiceIds: [invoice.id], amount: invoiceTotal(invoice) });
      // Save token & URL to database
      await prisma.invoice.update({
        where: { id: invoice.id },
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
          amount: invoiceTotal(invoice),
          description: `Tagihan Internet Periode ${formatPeriodIndonesian(invoice.period)}`,
          customer: {
            given_names: invoice.customer.name,
            mobile_number: invoice.customer.phone || undefined
          },
          success_redirect_url: `${getServerBaseUrl(req, tenant)}/dashboard`,
          failure_redirect_url: `${getServerBaseUrl(req, tenant)}/dashboard`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Checkout Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

      await recordGatewayOrder({ tenantId: tenant.id, gateway: 'xendit', externalRef: uniqueOrderId, invoiceIds: [invoice.id], amount: invoiceTotal(invoice) });
      // Save Invoice ID & URL to database
      await prisma.invoice.update({
        where: { id: invoice.id },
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

    if (['tripay', 'duitku', 'sumopod', 'simulator'].includes(tenant.paymentGateway)) {
      const origin = getServerBaseUrl(req, tenant);
      const paymentUrl = `${origin}/invoice/${invoice.id}`;
      
      // Save payment URL and temporary token to database
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          paymentUrl,
          paymentToken: `LNB-${invoice.id}`,
          externalId: uniqueOrderId
        }
      });

      return Response.json({
        success: true,
        gateway: tenant.paymentGateway,
        token: `LNB-${invoice.id}`,
        paymentUrl
      });
    }

    return Response.json({ error: 'Konfigurasi gerbang pembayaran tidak dikenal.' }, { status: 400 });

  } catch (err) {
    console.error('[Checkout API Global Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
