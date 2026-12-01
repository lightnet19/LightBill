import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyDuitkuCallbackSignature } from '@/lib/payment/duitku-engine';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { parseAmount } from '@/lib/payment/verify';

export async function POST(req: NextRequest) {
  try {
    let fields: Record<string, string> = {};
    const contentType = req.headers.get('content-type') || '';
    
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await req.formData();
      formData.forEach((value, key) => {
        fields[key] = value.toString();
      });
    } else {
      fields = await req.json().catch(() => ({}));
    }

    const {
      merchantCode,
      amount,
      merchantOrderId,
      paymentCode,
      resultCode,
      signature
    } = fields;

    if (!merchantCode || !amount || !merchantOrderId || !signature) {
      return Response.json({ error: 'Payload callback tidak lengkap.' }, { status: 400 });
    }

    const tx = await prisma.paymentTransaction.findFirst({
      where: { externalRef: merchantOrderId, gateway: 'duitku' },
      include: { tenant: true }
    });

    if (!tx) {
      console.warn(`[Duitku Webhook Warn] Transaksi dengan ID ${merchantOrderId} tidak ditemukan.`);
      return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    const tenant = tx.tenant;
    if (!tenant || !tenant.duitkuApiKey) {
      return Response.json({ error: 'Konfigurasi Duitku Tenant tidak lengkap.' }, { status: 500 });
    }

    const isSignatureValid = verifyDuitkuCallbackSignature({
      merchantCode,
      amount,
      merchantOrderId,
      apiKey: tenant.duitkuApiKey,
      receivedSignature: signature
    });

    if (!isSignatureValid) {
      console.error('[Duitku Webhook Error] Signature verification failed.');
      return Response.json({ error: 'Verifikasi signature gagal.' }, { status: 400 });
    }

    if (resultCode !== '00') {
      console.log(`[Duitku Webhook Info] Status transaksi ${merchantOrderId} gagal / pending (code: ${resultCode})`);
      return Response.json({ success: true, message: `Status code ${resultCode} diabaikan.` });
    }

    const result = await fulfillPayment({
      externalId: merchantOrderId,
      gateway: 'duitku',
      paymentType: paymentCode || tx.paymentChannel || 'duitku',
      paymentToken: merchantOrderId,
      // `amount` is covered by the callback signature.
      receivedAmount: parseAmount(amount) ?? 0,
    });

    if (!result.success) {
      return Response.json({ error: result.error || 'Gagal reaktivasi/pemrosesan.' }, { status: 400 });
    }

    return Response.json(result);
  } catch (err) {
    console.error('[Duitku Webhook Global Exception]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
