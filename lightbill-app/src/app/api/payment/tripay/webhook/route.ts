import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyTripayCallbackSignature } from '@/lib/payment/tripay-engine';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { parseAmount } from '@/lib/payment/verify';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const headersList = req.headers;
    const signature = headersList.get('x-callback-signature');
    const event = headersList.get('x-callback-event');

    if (!signature || event !== 'payment_status') {
      return Response.json({ error: 'Signature header tidak valid atau event salah.' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);
    const { merchant_ref, status, payment_method, reference, total_amount } = payload;

    if (!merchant_ref) {
      return Response.json({ error: 'Payload tidak memiliki merchant_ref.' }, { status: 400 });
    }

    const tx = await prisma.paymentTransaction.findFirst({
      where: { externalRef: merchant_ref, gateway: 'tripay' },
      include: { tenant: true }
    });

    if (!tx) {
      console.warn(`[Tripay Webhook Warn] Transaksi dengan Ref ${merchant_ref} tidak ditemukan.`);
      return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    const tenant = tx.tenant;
    if (!tenant || !tenant.tripayPrivateKey) {
      return Response.json({ error: 'Konfigurasi Tripay Tenant tidak ditemukan.' }, { status: 500 });
    }

    const isSignatureValid = verifyTripayCallbackSignature(
      rawBody,
      tenant.tripayPrivateKey,
      signature
    );

    if (!isSignatureValid) {
      console.error('[Tripay Webhook Error] Signature verification failed.');
      return Response.json({ error: 'Verifikasi signature gagal.' }, { status: 400 });
    }

    if (status !== 'PAID') {
      console.log(`[Tripay Webhook Info] Status transaksi ${merchant_ref} adalah ${status}, tidak memerlukan pembaruan.`);
      return Response.json({ success: true, message: `Status ${status} diabaikan.` });
    }

    const result = await fulfillPayment({
      externalId: merchant_ref,
      gateway: 'tripay',
      paymentType: payment_method || tx.paymentChannel || 'tripay',
      paymentToken: reference || merchant_ref,
      // Amount the customer paid (signed callback body).
      receivedAmount: parseAmount(total_amount) ?? 0,
    });

    if (!result.success) {
      return Response.json({ error: result.error || 'Gagal reaktivasi/pemrosesan.' }, { status: 400 });
    }

    return Response.json(result);
  } catch (err: any) {
    console.error('[Tripay Webhook Global Exception]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
