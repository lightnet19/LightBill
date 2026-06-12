import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const rateLimitKey = getRateLimitKey(req, 'hotspot-checkout');
  const rateLimitResult = checkRateLimit(rateLimitKey, 10, 60000);
  if (!rateLimitResult.success) {
    return Response.json(
      { error: 'Batas request terlampaui. Silakan coba beberapa saat lagi.' },
      { 
        status: 429,
        headers: {
          'Retry-After': Math.ceil((rateLimitResult.reset - Date.now()) / 1000).toString()
        }
      }
    );
  }
  try {
    const body = await req.json();
    let { tenantId, phone, packageId, routerId } = body;

    // Default tenant if not specified
    if (!tenantId) {
      const firstTenant = await prisma.tenant.findFirst();
      tenantId = firstTenant?.id;
    }

    if (!tenantId || !phone || !packageId) {
      return Response.json({ error: 'Tenant, nomor telepon, dan paket wajib ditentukan.' }, { status: 400 });
    }

    // Standardize phone number (must be digits only)
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 9) {
      return Response.json({ error: 'Nomor telepon tidak valid.' }, { status: 400 });
    }

    // Fetch tenant
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId }
    });
    if (!tenant) {
      return Response.json({ error: 'Tenant tidak ditemukan.' }, { status: 404 });
    }

    // Check gateway
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online tidak aktif.' }, { status: 400 });
    }

    // Fetch Package
    const pkg = await prisma.package.findUnique({
      where: { id: packageId, tenantId }
    });
    if (!pkg || pkg.type !== 'hotspot') {
      return Response.json({ error: 'Paket hotspot tidak ditemukan.' }, { status: 404 });
    }

    // If routerId is not provided, fetch the first active router
    if (!routerId) {
      const firstRouter = await prisma.router.findFirst({
        where: { tenantId }
      });
      routerId = firstRouter?.id;
    }

    if (!routerId) {
      return Response.json({ error: 'Tidak ada router aktif terdaftar untuk hotspot.' }, { status: 400 });
    }

    // Fetch or create customer for this phone
    let customer = await prisma.customer.findFirst({
      where: { tenantId, pppoeUser: `hotspot-${cleanPhone}` }
    });
    if (!customer) {
      customer = await prisma.customer.create({
        data: {
          tenantId,
          routerId,
          packageId,
          name: `Pelanggan Hotspot (${cleanPhone})`,
          pppoeUser: `hotspot-${cleanPhone}`,
          pppoePass: Math.random().toString(36).slice(-6),
          status: 'active',
          phone: cleanPhone
        }
      });
    }

    const currentMonth = new Date().toISOString().slice(0, 7);
    const uniqueOrderId = `HOT-${cleanPhone}-${Date.now()}`;

    // Create Invoice for Hotspot Voucher
    const invoice = await prisma.invoice.create({
      data: {
        tenantId,
        customerId: customer.id,
        period: currentMonth,
        amount: pkg.price,
        status: 'terbit',
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
        notes: `HOTSPOT_VOUCHER:${packageId}:${cleanPhone}:${routerId}`
      }
    });

    if (tenant.paymentGateway === 'midtrans') {
      if (!tenant.midtransServerKey) {
        return Response.json({ error: 'Config Midtrans Server Key tidak lengkap.' }, { status: 500 });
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
            gross_amount: invoice.amount
          },
          customer_details: {
            first_name: customer.name,
            phone: cleanPhone
          },
          item_details: [
            {
              id: invoice.id,
              price: invoice.amount,
              quantity: 1,
              name: `Voucher Hotspot ${pkg.name}`
            }
          ]
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_messages) {
        console.error('[Hotspot Midtrans Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Midtrans.' }, { status: 500 });
      }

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
        paymentUrl: data.redirect_url,
        invoiceId: invoice.id
      });
    }

    if (tenant.paymentGateway === 'xendit') {
      if (!tenant.xenditApiKey) {
        return Response.json({ error: 'Config API Key Xendit tidak lengkap.' }, { status: 500 });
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
          amount: invoice.amount,
          description: `Voucher Hotspot Light.Bill: ${pkg.name}`,
          customer: {
            given_names: customer.name,
            mobile_number: cleanPhone
          },
          success_redirect_url: `${req.nextUrl.origin}/hotspot/buy?token=${uniqueOrderId}`,
          failure_redirect_url: `${req.nextUrl.origin}/hotspot/buy`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Hotspot Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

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
        paymentUrl: data.invoice_url,
        invoiceId: invoice.id
      });
    }

    return Response.json({ error: 'Metode pembayaran tidak valid.' }, { status: 400 });

  } catch (err: any) {
    console.error('[Hotspot Checkout Error]', err);
    return Response.json({ error: err.message || 'Kesalahan server internal.' }, { status: 500 });
  }
}
