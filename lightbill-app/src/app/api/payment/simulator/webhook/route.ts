import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { fulfillPayment } from '@/lib/payment/fulfillment';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { externalRef, status } = body;

    if (!externalRef || status !== 'paid') {
      return Response.json({ error: 'Payload tidak lengkap atau status bukan paid.' }, { status: 400 });
    }

    const paymentTx = await prisma.paymentTransaction.findFirst({
      where: { externalRef }
    });

    if (!paymentTx) {
      return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    if (paymentTx.status === 'paid') {
      return Response.json({ success: true, message: 'Transaksi sudah dibayar.' });
    }

    const result = await fulfillPayment({
      externalId: externalRef,
      gateway: 'simulator',
      paymentType: paymentTx.paymentChannel || 'simulator',
      paymentToken: externalRef
    });

    if (!result.success) {
      return Response.json({ error: result.error || 'Fulfillment failed.' }, { status: 400 });
    }

    return Response.json(result);
  } catch (err: any) {
    console.error('[Simulator Webhook Error]', err);
    return Response.json({ error: 'Kesalahan internal server.' }, { status: 500 });
  }
}
