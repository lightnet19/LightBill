import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';
import { createMockTransaction } from '@/lib/payment/simulator-engine';
import { createTripayTransaction } from '@/lib/payment/tripay-engine';
import { createDuitkuTransaction } from '@/lib/payment/duitku-engine';
import { getServerBaseUrl } from '@/lib/server-url';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const ref = searchParams.get('ref');

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            address: true,
            email: true,
            status: true
          }
        },
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            paymentGateway: true,
            chargeFeeToCustomer: true,
            midtransClientKey: true,
            midtransIsProduction: true
          }
        }
      }
    });

    if (!invoice) {
      return Response.json({ error: 'Invoice tidak ditemukan.' }, { status: 404 });
    }

    let transaction = null;
    if (ref) {
      transaction = await prisma.paymentTransaction.findFirst({
        where: { invoiceId: id, externalRef: ref }
      });
    } else {
      transaction = await prisma.paymentTransaction.findFirst({
        where: { invoiceId: id },
        orderBy: { createdAt: 'desc' }
      });
    }

    let mappedTransaction = null;
    if (transaction) {
      const channel = transaction.paymentChannel || '';
      let paymentName = channel;
      let instructions = '';
      const totalPaid = transaction.totalPaid;
      const vaNumber = transaction.vaNumber || '';
      const isQris = channel.toUpperCase().includes('QRIS') || channel.toUpperCase() === 'LQ';

      if (channel.includes('BCA')) {
        paymentName = 'BCA Virtual Account';
        instructions = `<ol><li>Buka aplikasi BCA Mobile / KlikBCA / ATM BCA.</li><li>Pilih menu <strong>Transfer</strong> &gt; <strong>BCA Virtual Account</strong>.</li><li>Masukkan nomor Virtual Account: <strong>${vaNumber}</strong>.</li><li>Pastikan jumlah bayar sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Masukkan PIN BCA Anda untuk menyelesaikan transaksi.</li></ol>`;
      } else if (channel.includes('MANDIRI') || channel === 'M2') {
        paymentName = 'Mandiri Virtual Account';
        instructions = `<ol><li>Buka aplikasi Livin' by Mandiri / ATM Mandiri.</li><li>Pilih menu <strong>Bayar</strong> atau <strong>Transfer</strong> &gt; <strong>Virtual Account</strong>.</li><li>Masukkan nomor Virtual Account: <strong>${vaNumber}</strong>.</li><li>Pastikan nominal bayar sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Konfirmasi pembayaran dan masukkan PIN Mandiri Anda.</li></ol>`;
      } else if (channel.includes('BNI') || channel === 'I1') {
        paymentName = 'BNI Virtual Account';
        instructions = `<ol><li>Buka aplikasi BNI Mobile Banking / ATM BNI.</li><li>Pilih menu <strong>Transfer</strong> &gt; <strong>Virtual Account</strong>.</li><li>Masukkan nomor Virtual Account: <strong>${vaNumber}</strong>.</li><li>Pastikan nominal bayar sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Konfirmasi pembayaran dan masukkan PIN BNI Anda.</li></ol>`;
      } else if (channel.includes('BRI') || channel === 'BR') {
        paymentName = 'BRI Virtual Account (BRIVA)';
        instructions = `<ol><li>Buka aplikasi BRImo / ATM BRI.</li><li>Pilih menu <strong>Bayar</strong> / <strong>Pembayaran</strong> &gt; <strong>BRIVA</strong>.</li><li>Masukkan nomor BRIVA: <strong>${vaNumber}</strong>.</li><li>Pastikan nominal bayar sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Konfirmasi pembayaran dan masukkan PIN BRImo Anda.</li></ol>`;
      } else if (channel.includes('PERMATA')) {
        paymentName = 'Permata Virtual Account';
        instructions = `<ol><li>Buka aplikasi PermataMobile X / ATM Permata.</li><li>Pilih menu <strong>Transfer</strong> &gt; <strong>Virtual Account</strong>.</li><li>Masukkan nomor Virtual Account: <strong>${vaNumber}</strong>.</li><li>Pastikan nominal bayar sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Konfirmasi pembayaran dan masukkan PIN Anda.</li></ol>`;
      } else if (isQris) {
        paymentName = 'QRIS Instan';
        instructions = `<ol><li>Pindai (scan) QR Code yang tertera menggunakan aplikasi e-wallet (GoPay, OVO, Dana, LinkAja) atau mobile banking pilihan Anda.</li><li>Pastikan nominal pembayaran sesuai: <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li><li>Konfirmasi pembayaran di aplikasi Anda dan masukkan PIN.</li><li>Pembayaran Anda akan diverifikasi secara otomatis dalam beberapa detik.</li></ol>`;
      } else if (transaction.gateway === 'simulator') {
        paymentName = channel === 'simulator_qris' ? 'Simulator QRIS Instan' : 'Simulator BNI Virtual Account';
        instructions = `<p>Ini adalah pembayaran simulasi.</p><ol><li>Ikuti petunjuk di layar simulator untuk membayar <strong>Rp ${totalPaid.toLocaleString('id-ID')}</strong>.</li></ol>`;
      }

      mappedTransaction = {
        id: transaction.id,
        externalRef: transaction.externalRef,
        amount: transaction.amount,
        fee: transaction.fee,
        netAmount: transaction.totalPaid,
        paymentChannel: channel,
        paymentName,
        paymentCode: vaNumber || transaction.externalRef,
        qrUrl: transaction.qrString ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(transaction.qrString)}` : null,
        instructions,
        status: transaction.status,
        expiredAt: transaction.expiredAt ? transaction.expiredAt.toISOString() : null
      };
    }

    return Response.json({
      success: true,
      invoice: {
        id: invoice.id,
        period: invoice.period,
        amount: invoice.amount,
        taxRate: invoice.taxRate,
        taxAmount: invoice.taxAmount,
        adminFee: invoice.adminFee,
        totalAmount: invoice.totalAmount,
        status: invoice.status,
        dueDate: invoice.dueDate,
        paidDate: invoice.paidDate
      },
      customer: invoice.customer,
      tenant: invoice.tenant,
      transaction: mappedTransaction
    });
  } catch (err: any) {
    console.error('[Public Get Invoice Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const rateLimitKey = getRateLimitKey(req, 'public_invoice_checkout');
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
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const { paymentChannel } = body;

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: true,
        tenant: true
      }
    });

    if (!invoice) {
      return Response.json({ error: 'Invoice tidak ditemukan.' }, { status: 404 });
    }

    if (invoice.status === 'lunas') {
      return Response.json({ error: 'Invoice sudah dibayar.' }, { status: 400 });
    }

    const tenant = invoice.tenant;
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online tidak aktif.' }, { status: 400 });
    }

    const uniqueOrderId = `INV-${invoice.id}-${Date.now()}`;
    let paymentUrl = '';
    let paymentToken = '';
    let transactionData = null;

    if (tenant.paymentGateway === 'simulator') {
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      const tx = await createMockTransaction({
        tenantId: tenant.id,
        invoiceId: invoice.id,
        amount: invoice.totalAmount ?? invoice.amount,
        paymentChannel,
        chargeFeeToCustomer: tenant.chargeFeeToCustomer,
        customerPhone: invoice.customer.phone || undefined
      });

      paymentUrl = `/invoice/${invoice.id}?ref=${tx.externalRef}`;
      paymentToken = tx.externalRef;
      transactionData = tx;
    } 
    else if (tenant.paymentGateway === 'tripay') {
      if (!tenant.tripayApiKey || !tenant.tripayPrivateKey || !tenant.tripayMerchantCode) {
        return Response.json({ error: 'Konfigurasi Tripay tidak lengkap.' }, { status: 500 });
      }
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      const tx = await createTripayTransaction({
        config: {
          apiKey: tenant.tripayApiKey,
          privateKey: tenant.tripayPrivateKey,
          merchantCode: tenant.tripayMerchantCode,
          isProduction: false
        },
        invoiceId: invoice.id,
        tenantId: tenant.id,
        amount: invoice.totalAmount ?? invoice.amount,
        paymentChannel,
        chargeFeeToCustomer: tenant.chargeFeeToCustomer,
        customerName: invoice.customer.name,
        customerPhone: invoice.customer.phone || undefined,
        customerEmail: invoice.customer.email || undefined
      });

      paymentUrl = `/invoice/${invoice.id}?ref=${tx.externalRef}`;
      paymentToken = tx.externalRef;
      transactionData = tx;
    }
    else if (tenant.paymentGateway === 'duitku') {
      if (!tenant.duitkuApiKey || !tenant.duitkuMerchantCode) {
        return Response.json({ error: 'Konfigurasi Duitku tidak lengkap.' }, { status: 500 });
      }
      if (!paymentChannel) {
        return Response.json({ error: 'Metode pembayaran (paymentChannel) wajib dipilih.' }, { status: 400 });
      }

      const serverUrl = getServerBaseUrl(req, tenant);
      const tx = await createDuitkuTransaction({
        config: {
          apiKey: tenant.duitkuApiKey,
          merchantCode: tenant.duitkuMerchantCode,
          isProduction: false
        },
        invoiceId: invoice.id,
        tenantId: tenant.id,
        amount: invoice.totalAmount ?? invoice.amount,
        paymentChannel,
        chargeFeeToCustomer: tenant.chargeFeeToCustomer,
        customerName: invoice.customer.name,
        customerPhone: invoice.customer.phone || undefined,
        customerEmail: invoice.customer.email || undefined,
        callbackUrl: `${serverUrl}/api/payment/duitku/webhook`,
        returnUrl: `${serverUrl}/invoice/${invoice.id}`
      });

      paymentUrl = tx.paymentUrl || `/invoice/${invoice.id}?ref=${tx.externalRef}`;
      paymentToken = tx.externalRef;
      transactionData = tx;
    }
    else if (tenant.paymentGateway === 'midtrans') {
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
            gross_amount: invoice.totalAmount ?? invoice.amount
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
              price: invoice.totalAmount ?? invoice.amount,
              quantity: 1,
              name: `Tagihan Internet Periode ${invoice.period}`
            }
          ]
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_messages) {
        console.error('[Public Invoice Checkout Midtrans Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Midtrans.' }, { status: 500 });
      }

      paymentUrl = data.redirect_url;
      paymentToken = data.token;
    }
    else if (tenant.paymentGateway === 'xendit') {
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
          amount: invoice.totalAmount ?? invoice.amount,
          description: `Tagihan Internet Light.Bill - ${invoice.customer.name}`,
          customer: {
            given_names: invoice.customer.name,
            mobile_number: invoice.customer.phone || undefined
          },
          success_redirect_url: `${req.nextUrl.origin}/invoice/${invoice.id}`,
          failure_redirect_url: `${req.nextUrl.origin}/invoice/${invoice.id}`
        })
      });

      const data = await response.json();
      if (!response.ok || data.error_code) {
        console.error('[Public Invoice Checkout Xendit Error]', data);
        return Response.json({ error: 'Gagal menghubungi server Xendit.' }, { status: 500 });
      }

      paymentUrl = data.invoice_url;
      paymentToken = data.id;
    }

    await prisma.invoice.update({
      where: { id: invoice.id },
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
      transaction: transactionData
    });
  } catch (err: any) {
    console.error('[Public Invoice Checkout Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
