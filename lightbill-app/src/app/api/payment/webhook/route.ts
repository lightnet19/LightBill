import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';
import { fulfillPayment } from '@/lib/payment/fulfillment';

function generateRandomString(length: number): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export async function POST(req: NextRequest) {
  const rateLimitKey = getRateLimitKey(req, 'webhook');
  const rateLimitResult = checkRateLimit(rateLimitKey, 100, 60000); // 100 requests per minute limit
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
    if (process.env.NODE_ENV !== 'production') {
      console.log('[Payment Webhook Received]', body);
    } else {
      console.log(`[Payment Webhook] Received webhook payload: keys=[${Object.keys(body || {}).join(',')}]`);
    }

    // Identify which gateway triggered this webhook
    let gateway: 'midtrans' | 'xendit' | null = null;
    let externalId = '';
    let isSuccess = false;
    let paymentType = 'transfer';
    let paymentToken = '';

    // 1. Check for Midtrans Webhook structure
    if (body.order_id && body.transaction_status && body.signature_key) {
      gateway = 'midtrans';
      externalId = body.order_id;
      paymentToken = body.transaction_id || '';
      paymentType = body.payment_type || 'online';
      
      const status = body.transaction_status;
      if (status === 'settlement' || status === 'capture') {
        isSuccess = true;
      }
    } 
    // 2. Check for Xendit Webhook structure
    else if (body.external_id && body.status && body.id) {
      gateway = 'xendit';
      externalId = body.external_id;
      paymentToken = body.id;
      paymentType = body.payment_method || 'ewallet';
      
      if (body.status === 'PAID') {
        isSuccess = true;
      }
    }

    if (!gateway) {
      return Response.json({ error: 'Payload webhook tidak dikenal.' }, { status: 400 });
    }

    // Find all invoices in our database by externalId
    const invoices = await prisma.invoice.findMany({
      where: { externalId },
      include: {
        customer: {
          include: {
            router: true,
            package: true
          }
        },
        tenant: true
      }
    });

    if (invoices.length === 0) {
      console.warn(`[Payment Webhook Warn] Tagihan dengan external ID "${externalId}" tidak ditemukan di database.`);
      return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
    }

    const invoice = invoices[0];

    const tenant = invoice.tenant;

    // SECURE SIGNATURE / STATUS DOUBLE-VERIFICATION (CLOSED-LOOP PULL VALIDATION)
    // To prevent any callback spoofing, we fetch the status directly from the gateway's secure API.
    if (gateway === 'midtrans') {
      if (!tenant.midtransServerKey) {
        return Response.json({ error: 'Server Key Midtrans tidak diatur.' }, { status: 500 });
      }
      
      const authHeader = Buffer.from(tenant.midtransServerKey + ':').toString('base64');
      const midtransStatusUrl = tenant.midtransIsProduction
        ? `https://api.midtrans.com/v2/${externalId}/status`
        : `https://api.sandbox.midtrans.com/v2/${externalId}/status`;

      try {
        const verifyRes = await fetch(midtransStatusUrl, {
          headers: { 'Authorization': `Basic ${authHeader}` }
        });
        const verifyData = await verifyRes.json();
        const verifyStatus = verifyData.transaction_status;
        
        if (verifyStatus !== 'settlement' && verifyStatus !== 'capture') {
          console.error('[Webhook Spoof Blocked] Validasi status Midtrans gagal:', verifyData);
          return Response.json({ error: 'Status pembayaran tidak valid di Midtrans.' }, { status: 400 });
        }
      } catch (err) {
        console.error('[Webhook Verification Exception]', err);
        return Response.json({ error: 'Gagal memverifikasi status pembayaran.' }, { status: 500 });
      }
    } 
    else if (gateway === 'xendit') {
      if (!tenant.xenditApiKey) {
        return Response.json({ error: 'API Key Xendit tidak diatur.' }, { status: 500 });
      }
      
      const authHeader = Buffer.from(tenant.xenditApiKey + ':').toString('base64');
      
      try {
        const verifyRes = await fetch(`https://api.xendit.co/v2/invoices/${paymentToken}`, {
          headers: { 'Authorization': `Basic ${authHeader}` }
        });
        const verifyData = await verifyRes.json();
        
        if (verifyData.status !== 'PAID') {
          console.error('[Webhook Spoof Blocked] Validasi status Xendit gagal:', verifyData);
          return Response.json({ error: 'Status pembayaran tidak valid di Xendit.' }, { status: 400 });
        }
      } catch (err) {
        console.error('[Webhook Verification Exception]', err);
        return Response.json({ error: 'Gagal memverifikasi status pembayaran.' }, { status: 500 });
      }
    }

    // Only process successful payments
    if (!isSuccess) {
      console.log(`[Payment Webhook Info] Pembayaran untuk tagihan ${invoice.id} statusnya bukan settlement/PAID.`);
      return Response.json({ success: true, message: 'Status tidak memerlukan pembaruan.' });
    }

    const result = await fulfillPayment({
      externalId,
      gateway,
      paymentType,
      paymentToken
    });

    if (!result.success) {
      return Response.json({ error: result.error || 'Fulfillment error' }, { status: 400 });
    }

    return Response.json(result);

  } catch (err: any) {
    console.error('[Webhook Endpoint Global Exception]', err);
    return Response.json({ error: 'Terjadi kesalahan pemrosesan internal.' }, { status: 500 });
  }
}
