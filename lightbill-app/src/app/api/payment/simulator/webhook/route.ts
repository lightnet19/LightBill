import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { signSimulatorPayload } from '@/lib/payment/simulator-engine';
import { safeEqual } from '@/lib/payment/verify';

/**
 * The payment simulator is a development/demo tool. It is disabled in
 * production unless explicitly enabled with ENABLE_PAYMENT_SIMULATOR=true,
 * and can be switched off elsewhere with ENABLE_PAYMENT_SIMULATOR=false.
 */
function isSimulatorEnabled(): boolean {
  const flag = process.env.ENABLE_PAYMENT_SIMULATOR;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

export async function POST(req: NextRequest) {
  if (!isSimulatorEnabled()) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  // Signed callbacks: required in production and whenever SIMULATOR_SECRET is set.
  const rawBody = await req.text();
  const mustSign = process.env.NODE_ENV === 'production' || !!process.env.SIMULATOR_SECRET;
  if (mustSign) {
    const expected = signSimulatorPayload(rawBody);
    if (!expected || !safeEqual(req.headers.get('x-simulator-signature'), expected)) {
      return Response.json({ error: 'Signature simulator tidak valid.' }, { status: 401 });
    }
  }

  try {
    let body: { externalRef?: unknown; status?: unknown } = {};
    try { body = JSON.parse(rawBody); } catch { /* handled below */ }
    const { externalRef, status } = body;

    if (typeof externalRef !== 'string' || !externalRef || status !== 'paid') {
      return Response.json({ error: 'Payload tidak lengkap atau status bukan paid.' }, { status: 400 });
    }

    // Only simulator transactions may be settled through this endpoint,
    // and only while the tenant actually uses the simulator gateway.
    const paymentTx = await prisma.paymentTransaction.findFirst({
      where: { externalRef, gateway: 'simulator' },
      include: { tenant: true },
    });

    if (!paymentTx) {
      return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    if (paymentTx.tenant?.paymentGateway !== 'simulator') {
      return Response.json({ error: 'Gateway simulator tidak aktif.' }, { status: 403 });
    }

    if (paymentTx.status === 'paid') {
      return Response.json({ success: true, message: 'Transaksi sudah dibayar.' });
    }

    const result = await fulfillPayment({
      externalId: externalRef,
      gateway: 'simulator',
      paymentType: paymentTx.paymentChannel || 'simulator',
      paymentToken: externalRef,
      receivedAmount: paymentTx.totalPaid,
    });

    if (!result.success) {
      return Response.json({ error: result.error || 'Fulfillment failed.' }, { status: 400 });
    }

    return Response.json(result);
  } catch (err) {
    console.error('[Simulator Webhook Error]', err);
    return Response.json({ error: 'Kesalahan internal server.' }, { status: 500 });
  }
}
