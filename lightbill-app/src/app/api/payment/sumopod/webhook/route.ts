import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { verifySumopodSignature } from '@/lib/payment/sumopod-engine';
import { parseAmount } from '@/lib/payment/verify';

interface SumopodEvent {
  event_type?: string;
  data?: { order_id?: unknown; amount?: unknown; payment_method?: unknown; payment_id?: unknown };
}

/**
 * SumoPod payment notifications. Each ISP registers its own URL
 * (`?tenant=<slug>`) and its own signing secret.
 */
export async function POST(req: NextRequest) {
  const limited = await limitByIp(req, 'webhook', 300, 60000);
  if (limited) return limited;

  try {
    const raw = await req.text();
    let event: SumopodEvent | null = null;
    try {
      event = JSON.parse(raw);
    } catch {
      // handled below
    }
    if (!event || typeof event.event_type !== 'string') {
      return Response.json({ error: 'Payload webhook tidak dikenal.' }, { status: 400 });
    }
    // "Save & Test" runs before SumoPod has generated the signing secret, so
    // it cannot be verified. It is acknowledged and changes nothing.
    if (event.event_type === 'payment.test') return Response.json({ success: true });

    const slug = new URL(req.url).searchParams.get('tenant');
    const tenant = slug ? await prisma.tenant.findUnique({ where: { slug } }) : null;
    if (!tenant?.sumopodWebhookSecret || !verifySumopodSignature(tenant.sumopodWebhookSecret, req.headers, raw)) {
      console.error('[SumoPod Webhook] Signature tidak valid atau Signing Secret belum diisi.');
      return Response.json({ error: 'Signature tidak valid.' }, { status: 401 });
    }

    const orderId = String(event.data?.order_id ?? '');
    const order = await prisma.paymentTransaction.findFirst({ where: { externalRef: orderId, tenantId: tenant.id, gateway: 'sumopod' } });
    if (!order) return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });

    if (event.event_type === 'payment.failed' || event.event_type === 'payment.expired') {
      await prisma.paymentTransaction.updateMany({
        where: { id: order.id, status: 'pending' },
        data: { status: event.event_type === 'payment.failed' ? 'failed' : 'expired' },
      });
      return Response.json({ success: true });
    }
    if (event.event_type !== 'payment.completed') return Response.json({ success: true });

    const amount = parseAmount(event.data?.amount);
    if (amount === null) return Response.json({ error: 'Nominal pembayaran tidak valid.' }, { status: 400 });

    const result = await fulfillPayment({
      externalId: orderId,
      gateway: 'sumopod',
      paymentType: String(event.data?.payment_method ?? 'qris'),
      paymentToken: String(event.data?.payment_id ?? orderId),
      receivedAmount: amount,
    });
    return result.success ? Response.json(result) : Response.json({ error: result.error }, { status: 400 });
  } catch (err) {
    console.error('[SumoPod Webhook Global Exception]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
