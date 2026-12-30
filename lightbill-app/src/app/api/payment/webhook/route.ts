import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { midtransSignature, parseAmount, safeEqual } from '@/lib/payment/verify';

/** Untyped JSON object from a gateway (fields are validated where used). */
type Json = Record<string, unknown>;
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

/**
 * Payment notifications from Midtrans and Xendit.
 *
 * Each notification is authenticated (Midtrans signature_key / Xendit
 * x-callback-token) and then confirmed against the gateway's API using our
 * own order reference. The amount reported by the gateway is passed on so
 * underpaid transactions are not settled.
 */
export async function POST(req: NextRequest) {
  const limited = await limitByIp(req, 'webhook', 300, 60000);
  if (limited) return limited;

  try {
    const body = (await req.json().catch(() => null)) as Json | null;
    if (!body || typeof body !== 'object') {
      return Response.json({ error: 'Payload webhook tidak dikenal.' }, { status: 400 });
    }
    console.log(`[Payment Webhook] Received webhook payload: keys=[${Object.keys(body).join(',')}]`);

    if (body.order_id && body.transaction_status && body.signature_key) {
      return handleMidtrans(body);
    }
    if (body.external_id && body.status) {
      return handleXendit(req, body);
    }
    return Response.json({ error: 'Payload webhook tidak dikenal.' }, { status: 400 });
  } catch (err) {
    console.error('[Webhook Endpoint Global Exception]', err);
    return Response.json({ error: 'Terjadi kesalahan pemrosesan internal.' }, { status: 500 });
  }
}

async function findTenantForExternalId(externalId: string) {
  const order = await prisma.paymentTransaction.findUnique({ where: { externalRef: externalId }, include: { tenant: true } });
  if (order) return order.tenant;
  const invoice = await prisma.invoice.findFirst({ where: { externalId }, include: { tenant: true } });
  return invoice?.tenant ?? null;
}

async function handleMidtrans(body: Json) {
  const orderId = String(body.order_id);
  const tenant = await findTenantForExternalId(orderId);
  if (!tenant) return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
  if (!tenant.midtransServerKey) return Response.json({ error: 'Server Key Midtrans tidak diatur.' }, { status: 500 });

  // 1. Authenticate the notification itself.
  const expected = midtransSignature(orderId, String(body.status_code ?? ''), String(body.gross_amount ?? ''), tenant.midtransServerKey);
  if (!safeEqual(String(body.signature_key).toLowerCase(), expected)) {
    console.error('[Webhook Spoof Blocked] Signature Midtrans tidak valid.');
    return Response.json({ error: 'Signature tidak valid.' }, { status: 401 });
  }

  // 2. Confirm the status with Midtrans for our order id.
  const base = tenant.midtransIsProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com';
  const auth = Buffer.from(tenant.midtransServerKey + ':').toString('base64');
  let status: Json;
  try {
    const res = await fetch(`${base}/v2/${encodeURIComponent(orderId)}/status`, { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(15_000) });
    status = ((await res.json()) ?? {}) as Json;
  } catch (err) {
    console.error('[Webhook Verification Exception]', err);
    return Response.json({ error: 'Gagal memverifikasi status pembayaran.' }, { status: 502 });
  }
  const paid = (status?.transaction_status === 'settlement' || status?.transaction_status === 'capture')
    && status?.fraud_status !== 'deny' && status?.fraud_status !== 'challenge';
  if (String(status?.order_id) !== orderId) {
    return Response.json({ error: 'Status pembayaran tidak cocok dengan pesanan.' }, { status: 400 });
  }
  if (!paid) {
    return Response.json({ success: true, message: 'Status tidak memerlukan pembaruan.' });
  }
  const amount = parseAmount(status.gross_amount);
  if (amount === null) return Response.json({ error: 'Nominal pembayaran tidak valid.' }, { status: 400 });

  const result = await fulfillPayment({
    externalId: orderId,
    gateway: 'midtrans',
    paymentType: str(status.payment_type) || 'online',
    paymentToken: str(status.transaction_id),
    receivedAmount: amount,
  });
  return result.success ? Response.json(result) : Response.json({ error: result.error }, { status: 400 });
}

async function handleXendit(req: NextRequest, body: Json) {
  const externalId = String(body.external_id);
  const tenant = await findTenantForExternalId(externalId);
  if (!tenant) return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
  if (!tenant.xenditApiKey) return Response.json({ error: 'API Key Xendit tidak diatur.' }, { status: 500 });
  if (!tenant.xenditCallbackToken) {
    console.error('[Xendit Webhook] Callback token belum diatur; webhook ditolak.');
    return Response.json({ error: 'Callback token Xendit belum diatur.' }, { status: 500 });
  }

  // 1. Authenticate the notification itself.
  if (!safeEqual(req.headers.get('x-callback-token'), tenant.xenditCallbackToken)) {
    console.error('[Webhook Spoof Blocked] x-callback-token Xendit tidak valid.');
    return Response.json({ error: 'Callback token tidak valid.' }, { status: 401 });
  }

  // 2. Look the payment up by OUR external id (never by an id from the body).
  const auth = Buffer.from(tenant.xenditApiKey + ':').toString('base64');
  let found: Json[];
  try {
    const res = await fetch(`https://api.xendit.co/v2/invoices?external_id=${encodeURIComponent(externalId)}`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json();
    // An error (expired API key, outage) is not "unpaid": Xendit must send this again.
    if (!res.ok || !Array.isArray(data)) throw new Error(`Xendit menjawab ${res.status}`);
    found = data as Json[];
  } catch (err) {
    console.error('[Webhook Verification Exception]', err);
    return Response.json({ error: 'Gagal memverifikasi status pembayaran.' }, { status: 502 });
  }
  const paid = found.find((inv) => inv?.external_id === externalId && (inv?.status === 'PAID' || inv?.status === 'SETTLED'));
  if (!paid) {
    return Response.json({ success: true, message: 'Status tidak memerlukan pembaruan.' });
  }
  const amount = parseAmount(paid.paid_amount ?? paid.amount);
  if (amount === null) return Response.json({ error: 'Nominal pembayaran tidak valid.' }, { status: 400 });

  const result = await fulfillPayment({
    externalId,
    gateway: 'xendit',
    paymentType: str(paid.payment_method) || 'ewallet',
    paymentToken: str(paid.id),
    receivedAmount: amount,
  });
  return result.success ? Response.json(result) : Response.json({ error: result.error }, { status: 400 });
}
