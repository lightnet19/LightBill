import { localeOf } from '@/lib/tenant-zone';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { voucherPage } from '@/lib/payment/hotspot-order';
import { limitByIp } from '@/lib/rate-limit';
import { createMockTransaction } from '@/lib/payment/simulator-engine';
import { createTripayTransaction } from '@/lib/payment/tripay-engine';
import { createDuitkuTransaction } from '@/lib/payment/duitku-engine';
import { createSumopodPayment } from '@/lib/payment/sumopod-engine';
import { getServerBaseUrl } from '@/lib/server-url';
import { buildPaymentInstructions } from '@/lib/payment/instructions';
import QRCode from 'qrcode';
import { PAYABLE_STATUSES, invoiceTotal } from '@/lib/payment/settle-invoice';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import { recordGatewayOrder, setOrderInvoices } from '@/lib/payment/orders';
import { parseAdvanceMonths, quoteAdvance } from '@/lib/payment/advance';

/** Gateways whose payment code or QR is shown on this page (the others redirect). */
const CHANNEL_GATEWAYS = ['tripay', 'duitku', 'simulator'];
/** Gateways that can charge several of the oldest bills in one payment. */
const MULTI_BILL_GATEWAYS = [...CHANNEL_GATEWAYS, 'sumopod'];

/**
 * The customer's `count` oldest unpaid bills, paid as one. Null unless `id` is
 * the oldest: older months must be paid first, as on the pay page.
 */
async function oldestBills(invoice: { id: string; tenantId: string; customerId: string }, count: number) {
  const bills = await prisma.invoice.findMany({
    where: { tenantId: invoice.tenantId, customerId: invoice.customerId, status: { in: [...PAYABLE_STATUSES] } },
    orderBy: { period: 'asc' },
    take: count,
  });
  return bills.length === count && bills[0].id === invoice.id ? bills : null;
}

/** Where the payer returns to: the invoice, or for a voucher the page that shows its code. */
const paidPage = (req: NextRequest, invoice: { id: string; externalId: string | null; tenant: { slug: string; lnbServerUrl: string | null } }) => {
  const base = getServerBaseUrl(req, invoice.tenant);
  return invoice.externalId?.startsWith('HOT-') ? voucherPage(base, invoice.tenant.slug, invoice.externalId) : `${base}/invoice/${invoice.id}?kembali=1`;
};

const parseBills = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 1 && n <= 60 ? n : 1;
};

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
            status: true,
            suspendType: true,
            package: { select: { price: true } }
          }
        },
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            paymentGateway: true,
            phone: true,
            manualTransferInfo: true,
            chargeFeeToCustomer: true,
            midtransClientKey: true,
            midtransIsProduction: true,
            timezone: true, country: true, currency: true, language: true,
            enablePPN: true, ppnRate: true, ppnType: true,
            enableAdminFee: true, adminFeeType: true, adminFeeValue: true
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
        where: { invoiceId: id, externalRef: ref, gateway: { in: CHANNEL_GATEWAYS } }
      });
    } else {
      transaction = await prisma.paymentTransaction.findFirst({
        where: { invoiceId: id, gateway: { in: CHANNEL_GATEWAYS } },
        orderBy: { createdAt: 'desc' }
      });
    }

    let mappedTransaction = null;
    if (transaction) {
      const channel = transaction.paymentChannel || '';
      const vaNumber = transaction.vaNumber || '';
      const { paymentName, intro, steps } = buildPaymentInstructions(channel, transaction.gateway, vaNumber, transaction.totalPaid);
      // QR rendered locally: the payment payload is never sent to a third-party QR service.
      const qrDataUrl = transaction.qrString
        ? await QRCode.toDataURL(transaction.qrString, { width: 250, margin: 1, errorCorrectionLevel: 'M' }).catch(() => null)
        : null;

      mappedTransaction = {
        id: transaction.id,
        externalRef: transaction.externalRef,
        amount: transaction.amount,
        fee: transaction.fee,
        netAmount: transaction.totalPaid,
        paymentChannel: channel,
        paymentName,
        paymentCode: vaNumber || transaction.externalRef,
        qrUrl: qrDataUrl,
        instructions: steps.length ? { intro: intro ?? null, steps } : null,
        // Gateways do not always report expiry; an expired code must not be shown as payable.
        status: transaction.status === 'pending' && transaction.expiredAt && transaction.expiredAt < new Date() ? 'expired' : transaction.status,
        expiredAt: transaction.expiredAt ? transaction.expiredAt.toISOString() : null
      };
    }

    const months = parseAdvanceMonths(searchParams.get('advance'));
    const count = parseBills(searchParams.get('bills'));
    let combined: { count: number; total: number } | null = null;
    if (PAYABLE_STATUSES.includes(invoice.status)) {
      if (months > 0) combined = await quoteAdvance(invoice, months, invoice.customer.package.price, invoice.tenant);
      else if (count > 1) {
        const bills = await oldestBills(invoice, count);
        if (bills) combined = { count, total: bills.reduce((sum, inv) => sum + invoiceTotal(inv), 0) };
      }
    }
    const { id: customerId, name, status: customerStatus, suspendType } = invoice.customer;
    const t = invoice.tenant;

    return Response.json({
      success: true,
      combined,
      invoice: {
        id: invoice.id,
        period: invoice.period,
        amount: invoice.amount,
        taxRate: invoice.taxRate,
        taxAmount: invoice.taxAmount,
        taxType: invoice.taxType,
        adminFee: invoice.adminFee,
        discountAmount: invoice.discountAmount,
        prorataFactor: invoice.prorataFactor,
        prorataNote: invoice.prorataNote,
        totalAmount: invoice.totalAmount ?? invoice.amount + (invoice.taxAmount ?? 0) + (invoice.adminFee ?? 0),
        status: invoice.status,
        isPayable: PAYABLE_STATUSES.includes(invoice.status),
        dueDate: invoice.dueDate,
        paidDate: invoice.paidDate
      },
      customer: { id: customerId, name, status: customerStatus, suspendType },
      tenant: {
        id: t.id, name: t.name, slug: t.slug, ...localeOf(t), phone: t.phone, manualTransferInfo: t.manualTransferInfo, paymentGateway: t.paymentGateway, chargeFeeToCustomer: t.chargeFeeToCustomer,
        midtransClientKey: t.midtransClientKey, midtransIsProduction: t.midtransIsProduction
      },
      transaction: mappedTransaction
    });
  } catch (err) {
    console.error('[Public Get Invoice Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const limited = await limitByIp(req, 'public_invoice_checkout', 10, 60000);
  if (limited) return limited;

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

    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      return Response.json({ error: invoice.status === 'lunas' ? 'Invoice sudah dibayar.' : 'Invoice ini tidak dapat dibayar.' }, { status: 400 });
    }

    const tenant = invoice.tenant;
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online tidak aktif.' }, { status: 400 });
    }

    const count = MULTI_BILL_GATEWAYS.includes(tenant.paymentGateway) ? parseBills(body.bills) : 1;
    const bills = count > 1 ? await oldestBills(invoice, count) : [invoice];
    if (!bills) {
      return Response.json({ error: 'Tagihan yang dipilih sudah berubah. Kembali ke halaman tagihan dan pilih ulang.' }, { status: 409 });
    }
    const amount = bills.reduce((sum, inv) => sum + invoiceTotal(inv), 0);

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
        amount,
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
          isProduction: tenant.tripayIsProduction
        },
        invoiceId: invoice.id,
        tenantId: tenant.id,
        amount,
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
          isProduction: tenant.duitkuIsProduction
        },
        invoiceId: invoice.id,
        tenantId: tenant.id,
        amount,
        paymentChannel,
        chargeFeeToCustomer: tenant.chargeFeeToCustomer,
        customerName: invoice.customer.name,
        customerPhone: invoice.customer.phone || undefined,
        customerEmail: invoice.customer.email || undefined,
        callbackUrl: `${serverUrl}/api/payment/duitku/webhook`,
        returnUrl: `${serverUrl}/invoice/${invoice.id}?kembali=1`
      });

      paymentUrl = tx.paymentUrl || `/invoice/${invoice.id}?ref=${tx.externalRef}`;
      paymentToken = tx.externalRef;
      transactionData = tx;
    }
    else if (tenant.paymentGateway === 'sumopod') {
      if (!tenant.sumopodApiKey) {
        return Response.json({ error: 'Konfigurasi SumoPod tidak lengkap.' }, { status: 500 });
      }
      const page = `${getServerBaseUrl(req, tenant)}/invoice/${invoice.id}`;
      const created = await createSumopodPayment({
        config: { apiKey: tenant.sumopodApiKey, isProduction: tenant.sumopodIsProduction },
        tenantId: tenant.id,
        orderId: uniqueOrderId,
        invoiceIds: bills.map((inv) => inv.id),
        amount,
        returnUrl: paidPage(req, invoice),
        cancelUrl: page,
      });
      if (!created) return Response.json({ error: 'Gagal menghubungi server SumoPod.' }, { status: 502 });
      return Response.json({ success: true, gateway: 'sumopod', paymentUrl: created.paymentUrl });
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
        signal: AbortSignal.timeout(15_000),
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
              name: `Tagihan Internet Periode ${formatPeriodIndonesian(invoice.period)}`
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
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${authHeader}`
        },
        body: JSON.stringify({
          external_id: uniqueOrderId,
          amount: invoice.totalAmount ?? invoice.amount,
          description: `Tagihan Internet - ${invoice.customer.name}`,
          customer: {
            given_names: invoice.customer.name,
            mobile_number: invoice.customer.phone || undefined
          },
          success_redirect_url: paidPage(req, invoice),
          failure_redirect_url: `${getServerBaseUrl(req, tenant)}/invoice/${invoice.id}`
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

    if (transactionData && bills.length > 1) {
      await setOrderInvoices(transactionData.externalRef, bills.map((inv) => inv.id));
    }

    if (tenant.paymentGateway === 'midtrans' || tenant.paymentGateway === 'xendit') {
      await recordGatewayOrder({
        tenantId: tenant.id, gateway: tenant.paymentGateway, externalRef: uniqueOrderId,
        invoiceIds: [invoice.id], amount: invoice.totalAmount ?? invoice.amount,
      });
    }

    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        paymentUrl,
        paymentToken,
        // Transaction-based gateways settle through their PaymentTransaction
        // reference; keep the invoice's own id (a hotspot order id, for one).
        ...(transactionData ? {} : { externalId: uniqueOrderId }),
      }
    });

    return Response.json({
      success: true,
      gateway: tenant.paymentGateway,
      token: paymentToken,
      paymentUrl,
      transaction: transactionData
    });
  } catch (err) {
    console.error('[Public Invoice Checkout Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
