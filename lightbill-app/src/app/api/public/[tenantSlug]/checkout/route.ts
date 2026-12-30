import { getServerBaseUrl } from '@/lib/server-url';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';
import { recordGatewayOrder } from '@/lib/payment/orders';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  const limited = await limitByIp(req, 'public_checkout', 10, 60000);
  if (limited) return limited;

  try {
    const { customerId, invoiceIds } = await req.json();

    if (typeof customerId !== 'string' || !customerId || !invoiceIds || !Array.isArray(invoiceIds) || invoiceIds.length === 0) {
      return Response.json({ error: 'ID Pelanggan dan daftar tagihan (invoiceIds) diperlukan.' }, { status: 400 });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug }
    });

    if (!tenant) {
      return Response.json({ error: 'ISP (Tenant) tidak ditemukan.' }, { status: 404 });
    }

    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online belum diaktifkan oleh admin ISP.' }, { status: 400 });
    }

    // Find customer within this tenant
    const customer = await prisma.customer.findFirst({
      where: {
        tenantId: tenant.id,
        id: customerId
      }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    // Fetch all unpaid invoices of this customer to validate sequential payment rules
    const allUnpaidInvoices = await prisma.invoice.findMany({
      where: {
        customerId: customer.id,
        tenantId: tenant.id,
        status: { in: ['terbit', 'jatuh_tempo'] }
      },
      orderBy: {
        period: 'asc'
      }
    });

    if (allUnpaidInvoices.length === 0) {
      return Response.json({ error: 'Tidak ada tagihan aktif yang perlu dibayar.' }, { status: 400 });
    }

    // Validate that the selection matches the sequential order
    // Specifically, if they select N invoices, it MUST be the oldest N unpaid invoices.
    const selectedIdsSet = new Set(invoiceIds);
    const expectedUnpaidCount = invoiceIds.length;
    
    // Take the oldest expectedUnpaidCount invoices from allUnpaidInvoices
    const expectedInvoicesToPay = allUnpaidInvoices.slice(0, expectedUnpaidCount);
    const expectedIds = expectedInvoicesToPay.map((inv) => inv.id);

    const isValidSequence = expectedIds.every((id) => selectedIdsSet.has(id));
    if (!isValidSequence) {
      return Response.json({ 
        error: 'Urutan pembayaran tidak valid. Anda harus membayar tagihan bulan sebelumnya terlebih dahulu.' 
      }, { status: 400 });
    }

    // Fetch the actual details of selected invoices
    const selectedInvoices = allUnpaidInvoices.filter((inv) => selectedIdsSet.has(inv.id));
    
    // Double check that we found all of them
    if (selectedInvoices.length !== invoiceIds.length) {
      return Response.json({ error: 'Beberapa tagihan terpilih tidak valid atau sudah dibayar.' }, { status: 400 });
    }

    // Calculate total amount
    const totalAmount = selectedInvoices.reduce((sum: number, inv) => sum + (inv.totalAmount ?? inv.amount), 0);
    const uniqueOrderId = `INV-G-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    let paymentUrl = '';
    let paymentToken = '';

    // Midtrans Integration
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
            gross_amount: totalAmount
          },
          customer_details: {
            first_name: customer.name,
            phone: customer.phone || undefined,
            billing_address: {
              address: customer.address || undefined
            }
          },
          item_details: selectedInvoices.map((inv) => ({
            id: inv.id,
            price: inv.totalAmount ?? inv.amount,
            quantity: 1,
            name: `Tagihan Internet Periode ${formatPeriodIndonesian(inv.period)}`
          }))
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_messages) {
        console.error('[Checkout Midtrans Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Midtrans.' }, { status: 500 });
      }

      paymentUrl = data.redirect_url;
      paymentToken = data.token;
    } 
    // Xendit Integration
    else if (tenant.paymentGateway === 'xendit') {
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
          amount: totalAmount,
          description: `Tagihan Internet ${tenant.name} - ${customer.name}`,
          customer: {
            given_names: customer.name,
            mobile_number: customer.phone || undefined
          },
          success_redirect_url: `${getServerBaseUrl(req, tenant)}/bayar/${tenantSlug}/sukses?customerId=${customer.id}&invoiceIds=${selectedInvoices.map((i) => i.id).join(',')}`,
          failure_redirect_url: `${getServerBaseUrl(req, tenant)}/bayar/${tenantSlug}?customerId=${customer.id}`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Checkout Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

      paymentUrl = data.invoice_url;
      paymentToken = data.id;
    } else if (['tripay', 'duitku', 'sumopod', 'simulator'].includes(tenant.paymentGateway)) {
      // These gateways take one invoice per transaction and let the customer
      // pick a channel on the invoice page.
      if (selectedInvoices.length !== 1) {
        return Response.json({ error: 'Pilih satu tagihan untuk dibayar, lalu lanjutkan tagihan berikutnya.' }, { status: 400 });
      }
      return Response.json({
        success: true,
        gateway: tenant.paymentGateway,
        paymentUrl: `/invoice/${selectedInvoices[0].id}`,
        totalAmount,
      });
    } else {
      return Response.json({ error: 'Konfigurasi gerbang pembayaran tidak dikenal.' }, { status: 400 });
    }

    await recordGatewayOrder({
      tenantId: tenant.id,
      gateway: tenant.paymentGateway as 'midtrans' | 'xendit',
      externalRef: uniqueOrderId,
      invoiceIds: selectedInvoices.map((inv) => inv.id),
      amount: totalAmount,
    });
    // Save token & URL to all selected invoices
    await prisma.invoice.updateMany({
      where: {
        id: { in: invoiceIds },
        tenantId: tenant.id
      },
      data: {
        paymentUrl,
        paymentToken,
        externalId: uniqueOrderId
      }
    });

    return Response.json({
      success: true,
      gateway: tenant.paymentGateway,
      token: paymentToken,
      paymentUrl,
      totalAmount
    });

  } catch (err) {
    console.error('[Public Checkout API Global Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
